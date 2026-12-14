/** Local recovery registry. Only signed public identity projections and the current authorization are retained. */ // NEW
import fs from 'node:fs/promises';
import path from 'node:path';
import { acquireHostingLock } from './trellis-hosted-pilot.js';
import { writeAtomic } from './trellis-file-persistence.js';
import { verifyCommunityIdentity } from './trellis-community-membership.js';

const identity = globalThis.TrellisIdentityProtocol;
const fail = (status, message) => { throw Object.assign(Error(message), { status }); };
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const exact = (value, fields) => value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === fields.length && fields.every(key => Object.hasOwn(value, key));
const load = file => fs.readFile(file, 'utf8').then(JSON.parse).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
});

/** Anchor addresses prevent an unrelated identity with a matching username or ID from claiming a record. */ // NEW
export async function createRecoveryAuthority({ root, maxIdentities = 512 }) {
    await fs.mkdir(root, { recursive: true, mode: 0o700 });
    const release = await acquireHostingLock(root);
    const records = path.join(root, 'authorizations'), signerFile = path.join(root, 'service-key.json');
    let signer, count;
    try {
        await fs.mkdir(records, { recursive: true, mode: 0o700 });
        count = (await fs.readdir(records)).filter(name => /^[a-f0-9]{64}\.json$/.test(name)).length;
        signer = await load(signerFile);
        if (!signer) {
            if (count) throw Error('The existing recovery service signing key is unavailable.');
            signer = await identity.keyPair();
            await writeAtomic(signerFile, JSON.stringify(signer));
        }
        if (!await identity.verify(await identity.sign({ version: 1 }, signer.privateKey), signer.publicKey))
            throw Error('Invalid recovery service key.');
    } catch (error) { await release(); throw error; }
    const service = await identity.fingerprint(signer.publicKey);
    let queue = Promise.resolve(), closed = false;

    /** Only registered keys can ask for a fresh receipt. This receipt cannot enroll a device. */ // NEW
    async function confirm(current, request) {
        const p = request.payload, active = current?.authorization.payload;
        if (!exact(p, ['version','kind','anchor','authorization','nonce']) || !hash(p.nonce) ||
            !active?.key || current.grant || current.id !== p.authorization || !await identity.verify(request, active.key))
            fail(403, 'Recovery authorization is unavailable or superseded.');
        return identity.sign({ ...p, kind: 'recovery-confirmed', service }, signer.privateKey);
    }

    async function replace(file, previous, request, history) {
        const p = request.payload;
        if (p.kind !== 'recovery-authorization' || !exact(p, ['kind','version','anchor','identityId','author','previous','revision','history','key','service','serviceKey','heads']) ||
            identity.canonical(p.serviceKey) !== identity.canonical(signer.publicKey) ||
            p.service !== service || !Array.isArray(history) || !history.length || history.length > 4096 ||
            !history.every(record => exact(record, ['payload','signature'])) || await identity.fingerprint(history) !== p.history)
            fail(400, 'Invalid recovery authorization.');
        const id = await identity.fingerprint(request);
        if (previous?.id === id) return previous.receipt; // NEW: idempotent retry after a lost response.
        if (p.previous !== (previous?.id || null) || p.revision !== (previous?.authorization.payload.revision || 0) + 1)
            fail(409, 'The recovery authorization changed.');
        if (!previous && (!p.key || count >= maxIdentities)) fail(409, 'Recovery registration is unavailable.');
        if (p.key !== null) {
            if (!exact(p.key, ['kty','crv','x','y','ext','key_ops']) || p.key.kty !== 'EC' || p.key.crv !== 'P-256' ||
                p.key.ext !== true || JSON.stringify(p.key.key_ops) !== '["verify"]') fail(400, 'Expected a public recovery key.');
            try { await crypto.subtle.importKey('jwk', p.key, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']); }
            catch { fail(400, 'Invalid recovery key.'); }
        }
        let state;
        try {
            const proof = { version: 2, identityId: p.identityId, genesisHash: p.anchor, records: history };
            const binding = verifyCommunityIdentity(proof, previous?.binding);
            state = await identity.reduceEvents(binding.records, p.identityId);
            if (state.pending.length || state.records.length !== history.length || await identity.fingerprint(state.records) !== p.history ||
                identity.canonical(state.heads.slice().sort()) !== identity.canonical(p.heads)) fail(409, 'Incomplete device history.');
            if (previous?.grant && !state.records.some(({ payload }) => payload.kind === 'recover-device' &&
                identity.canonical(payload.recovery.grant) === identity.canonical(previous.grant))) fail(409, 'Missing recovery decision.');
        } catch { fail(403, 'Current verified device history is required.'); }
        const author = state.devices.find(device => device.id === p.author);
        if (!author || !await identity.verify(request, author.publicKey)) fail(403, 'An approved device is required.');
        if (p.key && state.records.some(({ payload }) => payload.device?.publicKey.x === p.key.x))
            fail(400, 'Use a separate recovery key.');
        const receipt = await identity.sign({ version: 1, kind: 'recovery-registered', service, authorization: id, revision: p.revision }, signer.privateKey);
        const binding = { identityId: p.identityId, genesisHash: p.anchor, records: state.records };
        await writeAtomic(file, JSON.stringify({ authorization: request, id, binding, receipt }));
        if (!previous) count++;
        return receipt;
    }
    /** An enrollment consumes the authorization once. Only an identical, signed retry can recover a lost reply. */ // NEW
    async function enroll(file, current, request) {
        const p = request.payload, a = current?.authorization.payload;
        if (!a?.key || !exact(p, ['version','kind','id','anchor','authorization','device']) ||
            !/^[a-zA-Z0-9_-]{1,128}$/.test(p.id) || identity.canonical(p.authorization) !== identity.canonical(current.authorization) ||
            !await identity.verify(request, a.key)) fail(403, 'Recovery authorization is unavailable.');
        if (current.grant) {
            if (identity.canonical(current.grant.payload.enrollment) !== identity.canonical(request)) fail(409, 'Recovery already completed.');
            return current.grant;
        }
        const state = await identity.reduceEvents(current.binding.records, a.identityId);
        const fresh = p.device;
        if (state.devices.length !== 1 || state.devices[0].id !== a.author || state.devices[0].kind !== 'android' ||
            !exact(fresh, ['id','name','kind','publicKey','sharingPublicKey','syncthingId','fieldExchangeKey']) ||
            fresh.kind !== 'android' || fresh.publicKey?.d || fresh.fieldExchangeKey?.d || !fresh.publicKey?.x || !fresh.fieldExchangeKey?.x ||
            typeof fresh.sharingPublicKey !== 'string' || !fresh.sharingPublicKey.startsWith('-----BEGIN PUBLIC KEY-----') ||
            !fresh.syncthingId || !fresh.id || state.records.some(({ payload: event }) => event.device &&
                (event.device.id === fresh.id || event.device.syncthingId === fresh.syncthingId || event.device.sharingPublicKey === fresh.sharingPublicKey ||
                event.device.publicKey.x === fresh.publicKey.x || event.device.fieldExchangeKey?.x === fresh.fieldExchangeKey.x)))
            fail(403, 'A single lost phone and fresh Android credentials are required.');
        const grant = await identity.sign({ kind: 'recovery-enrolled', version: 1, enrollment: request, receipt: current.receipt }, signer.privateKey); // CHANGE: the successor can rotate from the consumed revision.
        await writeAtomic(file, JSON.stringify({ ...current, grant }));
        return grant;
    }
    async function execute(input) {
        const { request, history } = input || {}, p = request?.payload;
        if (!exact(request, ['payload','signature']) || !hash(p?.anchor) || typeof request.signature !== 'string' ||
            !exact(input, p.kind === 'recovery-authorization' ? ['request','history'] : ['request'])) fail(400, 'Invalid recovery request.');
        if (p.version !== 1) fail(426, 'Upgrade Trellis for identity recovery.');
        const file = path.join(records, p.anchor + '.json'), current = await load(file);
        if (current && (!await identity.verify(current.receipt, signer.publicKey) ||
            current.receipt.payload.authorization !== current.id || await identity.fingerprint(current.authorization) !== current.id ||
            current.authorization.payload.anchor !== p.anchor || await identity.fingerprint(current.binding.records) !== current.authorization.payload.history))
            fail(503, 'Recovery authority is unavailable.');
        if (p.kind === 'recovery-enroll') return enroll(file, current, request); // NEW
        return p.kind === 'recovery-check' ? confirm(current, request) : replace(file, current, request, history);
    }
    return {
        publicKey: signer.publicKey,
        submit(input) {
            if (closed) return Promise.reject(Error('Recovery service unavailable.'));
            const task = queue.then(() => execute(input));
            queue = task.catch(() => {});
            return task;
        },
        async stop() { if (closed) return; closed = true; await queue; await release(); }
    };
}
