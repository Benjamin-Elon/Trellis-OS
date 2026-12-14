/** Separate recovery credentials. Opening a backup never creates a login or installs a device. */ // NEW
import { phonePairRequest } from './field-identity.js'; // NEW
const identity = globalThis.TrellisIdentityProtocol;
const fingerprint = identity.fingerprint;

/** Prepare once and persist the signed change before sending. Repeating it returns the same receipt. */ // NEW
export async function prepareRecovery({ account, credentials, serviceKey, previous, passphrase, revoke = false }) {
    const { identityId, deviceId } = account;
    const privateState = await identity.reduceEvents(account.events, identityId);
    const authority = await identity.reduceEvents(account.authorityRecords, identityId);
    if (privateState.pending.length || authority.pending.length || privateState.passwordHeads.length !== 1 ||
        privateState.records.length !== authority.records.length || !authority.devices.some(device => device.id === deviceId) ||
        await fingerprint(privateState.genesis) !== account.genesisHash) throw Error('Sync the current identity before changing recovery.');
    const originals = new Map(privateState.records.map(record => [record.payload.id, record]));
    for (const record of authority.records) {
        const event = originals.get(record.payload.id);
        if (!event || identity.canonical(record.payload) !== identity.canonical(identity.authorityPayload(event, await fingerprint(event))))
            throw Error('Device authority differs from the identity.');
    }
    const service = await fingerprint(serviceKey), anchor = await fingerprint(authority.genesis.payload);
    if (!revoke && (authority.devices.length !== 1 || authority.devices[0].kind !== 'android'))
        throw Error('Recovery enrollment currently requires one approved Android phone.'); // NEW
    if (previous && (previous.payload.service !== service || previous.payload.kind !== 'recovery-registered' || !await identity.verify(previous, serviceKey)))
        throw Error('The pinned recovery service changed.');
    if (!revoke) {
        if (typeof passphrase !== 'string' || passphrase.trim().length < 12) throw Error('Use a separate recovery passphrase of at least 12 characters.');
        const head = privateState.passwordHeads[0].payload;
        const reused = await identity.unlockPassword(head.credential, passphrase, identityId + ':' + head.id).catch(() => null);
        if (reused) { reused.fill(0); throw Error('Choose a different passphrase from your login password.'); }
    }
    const recovery = revoke ? null : await identity.keyPair();
    const request = await identity.sign({ kind: 'recovery-authorization', version: 1, anchor, identityId, author: deviceId,
        service, serviceKey, heads: authority.heads.slice().sort(), revision: (previous?.payload.revision || 0) + 1, previous: previous?.payload.authorization || null, // CHANGE
        history: await fingerprint(authority.records), key: recovery?.publicKey || null }, credentials.privateKey);
    const change = { request, history: authority.records };
    if (revoke) return { change };
    const key = crypto.getRandomValues(new Uint8Array(32));
    const context = 'trellis-recovery-v1:' + await fingerprint(request);
    try {
        const lock = await identity.protectPassword(key, passphrase, context);
        const sealed = await identity.seal({ authorization: request, serviceKey, recoveryKey: recovery.privateKey,
            vaultKey: identity.b64(credentials.vaultKey), genesisHash: account.genesisHash,
            events: privateState.records, history: authority.records, license: account.license,
            homeCity: account.homeCity, profile: account.profile }, key, context);
        return { change, backup: { version: 1, authorization: await fingerprint(request), lock, sealed } };
    } finally { key.fill(0); }
}

/** Authenticate the local file first. Only a fresh nonce signed by the separate recovery key goes to the service. */ // NEW
async function openBackup(backup, passphrase) { // CHANGE
    if (backup?.version !== 1 || !/^[a-f0-9]{64}$/.test(backup.authorization)) throw Error('Unsupported recovery backup.');
    const context = 'trellis-recovery-v1:' + backup.authorization;
    let opened, key;
    try {
        key = await identity.unlockPassword(backup.lock, passphrase, context);
        opened = await identity.open(backup.sealed, key, context);
    } catch { throw Error('Incorrect recovery passphrase or damaged backup.'); }
    finally { key?.fill(0); }
    const { authorization, recoveryKey, serviceKey, events, history } = opened, p = authorization.payload;
    const state = await identity.reduceEvents(history, p.identityId), original = await identity.reduceEvents(events, p.identityId);
    const author = state.devices.find(device => device.id === p.author);
    if (state.pending.length || original.pending.length || !author || await fingerprint(original.genesis) !== opened.genesisHash ||
        await fingerprint(state.genesis.payload) !== p.anchor || await fingerprint(history) !== p.history ||
        await fingerprint(serviceKey) !== p.service || await fingerprint(authorization) !== backup.authorization ||
        !await identity.verify(authorization, author.publicKey)) throw Error('Invalid recovery backup.');
    return opened;
}

async function confirmBackup(opened, submit) { // NEW
    const { authorization, recoveryKey, serviceKey } = opened, p = authorization.payload;
    const nonce = await fingerprint(crypto.randomUUID());
    const request = await identity.sign({ version: 1, kind: 'recovery-check', anchor: p.anchor, authorization: await fingerprint(authorization), nonce }, recoveryKey);
    if (!await identity.verify(request, p.key)) throw Error('Invalid recovery key.');
    let receipt;
    try { receipt = await submit({ request }); }
    catch (error) {
        if (error.status === 403) throw Error('This backup is revoked or superseded.');
        throw Error('Current recovery authority is unavailable. Keep this encrypted file and retry later.');
    }
    const expected = { ...request.payload, kind: 'recovery-confirmed', service: p.service };
    if (!await identity.verify(receipt, serviceKey) || identity.canonical(receipt.payload) !== identity.canonical(expected))
        throw Error('Recovery authority could not be verified. Keep the backup and retry later.');
    return { identityId: p.identityId, revision: p.revision, verified: true };
}

export async function checkRecoveryBackup(backup, passphrase, submit) { // NEW
    return confirmBackup(await openBackup(backup, passphrase), submit);
}

/** The pending approval binds a single new transport even if the service response is lost. */ // NEW
export async function restorePhone({ backup, passphrase, password, db, nativeCall, submit }) {
    const opened = await openBackup(backup, passphrase), { authorization, serviceKey, recoveryKey } = opened;
    const a = authorization.payload, { identityId } = a;
    const source = await identity.reduceEvents(opened.events, identityId);
    if (source.devices.length !== 1 || source.devices[0].kind !== 'android' || source.devices[0].id !== a.author)
        throw Error('This backup needs reconciliation with another approved device.');
    if (!password || password === passphrase || password.length > 1024) throw Error('Choose a separate login password.');
    const key = 'recovery-pending:' + backup.authorization;
    let pending = await db.get(key);
    const installed = await db.get('account:' + identityId);
    if (installed && (!pending || installed.deviceId !== pending.request.payload.device.id)) throw Error('This identity is already installed.');
    if (!pending) {
        await confirmBackup(opened, submit);
        const pair = await phonePairRequest({ db, nativeCall });
        const request = await identity.sign({ version: 1, kind: 'recovery-enroll', anchor: a.anchor, id: crypto.randomUUID(),
            authorization, device: pair.payload.device }, recoveryKey);
        pending = { requestId: pair.payload.requestId, request };
        await db.put(key, pending);
    }
    const { request, requestId } = pending, { device, id } = request.payload;
    const staged = await db.get('request:' + requestId);
    if (!staged || identity.canonical(staged.request.device) !== identity.canonical(device) ||
        identity.canonical(request.payload.authorization) !== identity.canonical(authorization) || !await identity.verify(request, a.key))
        throw Error('The interrupted enrollment cannot be verified.');
    const secrets = JSON.parse((await nativeCall('unprotectPending', staged.protectedKeys)).text);
    let grant;
    try { grant = await submit({ request }); }
    catch (error) {
        if ([403,409].includes(error.status)) throw Error('This recovery authorization was revoked, replaced or used.');
        throw Error('Current recovery authority is unavailable. Keep the encrypted backup and retry on this phone.');
    }
    if (!await identity.verify(grant, serviceKey) || identity.canonical(grant.payload.enrollment) !== identity.canonical(request))
        throw Error('The recovery service did not approve this phone.');
    const vaultKey = identity.un64(opened.vaultKey);
    try {
        const events = [...opened.events], authorityRecords = [...opened.history];
        const append = async payload => {
            const event = await identity.sign({ schema: 1, identityId, author: device.id, time: Date.now(), ...payload }, secrets.signer);
            events.push(event);
            authorityRecords.push(await identity.sign(identity.authorityPayload(event, await fingerprint(event)), secrets.signer));
        };
        await append({ id, kind: 'recover-device', parents: a.heads, deviceId: a.author, device, recovery: { authorization, grant } });
        const passwordId = crypto.randomUUID();
        await append({ id: passwordId, kind: 'password', parents: [id], credential: await identity.protectPassword(vaultKey, password, identityId + ':' + passwordId) });
        for (const history of [events, authorityRecords]) {
            const reduced = await identity.reduceEvents(history, identityId);
            if (reduced.pending.length || reduced.devices.length !== 1 || reduced.devices[0].id !== device.id || !reduced.revoked.includes(a.author))
                throw Error('Device replacement is incomplete.');
        }
        await nativeCall('communityCrypto', { operation: 'adopt', identityId, requestId, deviceId: device.syncthingId,
            publicKey: device.sharingPublicKey, pendingKey: secrets.pendingKey, envelope: secrets.envelope, wrapKey: opened.vaultKey });
        const bootstrapRecords = [];
        for (const [folder, records] of [['events', events], ['authority-events', authorityRecords], ['licenses', [opened.license]],
            ['profiles', [opened.profile]], ['reference-city', [opened.homeCity]]]) {
            for (const value of records.filter(Boolean)) bootstrapRecords.push({ relative: folder + '/' + value.payload.id + '.json', value });
        }
        const account = installed || { identityId, deviceId: device.id, username: source.username, genesisHash: opened.genesisHash,
            events, authorityRecords, authorityBindings: [], license: opened.license, profile: opened.profile, homeCity: opened.homeCity,
            vault: await identity.seal(secrets.signer, vaultKey, identityId + ':' + device.id),
            fieldVault: await identity.seal(secrets.exchange, vaultKey, identityId + ':field:' + device.id),
            pendingTransport: requestId, bootstrapRecords };
        await db.put('account:' + identityId, account);
        await db.put('recovery:' + identityId, { receipt: grant.payload.receipt, consumed: true }); // NEW
        await db.update('accounts', previous => [...new Set([...(previous || []), identityId])]);
        await db.put(key, null);
        await db.put('request:' + requestId, null);
        return account;
    } finally { vaultKey.fill(0); }
}

/** Use the configured HTTPS origin. Files and passphrases never cross this boundary. */ // NEW
export async function recoveryService(nativeCall, input) {
    const response = await nativeCall('communityRequest', { path: '/v1/recovery', method: input ? 'POST' : 'GET',
        ...(input ? { text: JSON.stringify(input) } : {}) });
    if (response.status !== 200) throw Object.assign(Error(response.status === 409 ? 'Recovery changed on another device.' :
        'Recovery service unavailable. Keep your encrypted backup and retry later.'), { status: response.status });
    return JSON.parse(response.text);
}

/** Keep one pending registration until the service returns a matching signed receipt. */ // NEW
export async function changeRecovery({ account, credentials, db, nativeCall, passphrase, revoke, active }) {
    const key = 'recovery:' + account.identityId;
    const previous = await db.get(key) || {};
    const { publicKey, version } = await recoveryService(nativeCall);
    if (version !== 1 || !publicKey) throw Error('Upgrade the recovery service.');
    let pending = previous.pending;
    if (!pending) {
        pending = await prepareRecovery({ account, credentials, serviceKey: publicKey, previous: previous.receipt, passphrase, revoke });
        if (!active()) throw Error('The selected identity changed.');
        await db.put(key, { ...previous, pending });
    }
    if (!active() || await fingerprint(publicKey) !== pending.change.request.payload.service) throw Error('The identity or recovery service changed.');
    const receipt = await recoveryService(nativeCall, pending.change);
    if (receipt?.payload?.kind !== 'recovery-registered' || receipt.payload.service !== pending.change.request.payload.service ||
        receipt.payload.authorization !== await fingerprint(pending.change.request) || receipt.payload.revision !== pending.change.request.payload.revision ||
        !await identity.verify(receipt, publicKey)) throw Error('The recovery approval could not be verified.');
    const saved = { receipt, history: pending.change.request.payload.history, ...(pending.backup ? { backup: pending.backup } : { revoked: true }) }; // CHANGE
    await db.put(key, saved);
    return saved;
}

/** A device or password change invalidates a snapshot. Do not silently enroll an older device set. */ // NEW
export async function reconcileRecovery({ account, credentials, db, nativeCall, active }) {
    const saved = await db.get('recovery:' + account.identityId);
    if (!saved?.backup || !active()) return;
    const history = await identity.reduceEvents(account.authorityRecords, account.identityId);
    if (history.pending.length || !active() || await fingerprint(history.records) === saved.history) return;
    if (saved.pending && saved.pending.backup) throw Error('Complete the pending recovery update in Profile.');
    await changeRecovery({ account, credentials, db, nativeCall, active, revoke: true });
}

/** Bind controls to the current account and DOM. Registration and export can be retried independently. */ // NEW
export async function recoveryControls({ container, node, button, field, account, credentials, db, nativeCall, active }) {
    const saved = await db.get('recovery:' + account.identityId);
    if (!active()) return;
    const info = node('p', 'Save an encrypted identity backup outside this phone. You will need the recovery service and a separate passphrase. Messages, photos and garden permissions are excluded.');
    container.replaceChildren(node('h3', 'Recovery'), info);
    async function download(file) {
        if (!active()) return;
        const result = await nativeCall('exportFile', { text: JSON.stringify(file), filename: 'trellis-recovery-' + file.authorization.slice(0, 8) + '.json' });
        if (active()) info.textContent = result.ok ? 'Backup exported. Keep it separate from your passphrase.' : 'Export canceled. You can save this backup again.';
    }
    const state = await identity.reduceEvents(account.events, account.identityId);
    if (!active()) return;
    const password = field('Recovery passphrase', 'password'), confirm = field('Repeat recovery passphrase', 'password');
    const eligible = state.devices.length === 1 && state.devices[0].id === account.deviceId && state.devices[0].kind === 'android';
    const change = async revoke => {
        if (!active() || container.getAttribute('aria-busy') === 'true') return;
        if (!saved?.pending && !revoke && password.input.value !== confirm.input.value) throw Error('The recovery passphrases differ.');
        if (!saved?.pending && saved?.backup && !window.confirm('This will invalidate your current recovery backup. Continue?')) return;
        const passphrase = password.input.value;
        password.input.value = confirm.input.value = '';
        container.setAttribute('aria-busy', 'true');
        try {
            const result = await changeRecovery({ account, credentials, db, nativeCall, passphrase, revoke, active });
            if (active() && result.backup) await download(result.backup);
        } finally {
            container.removeAttribute('aria-busy');
            if (active()) await recoveryControls({ container, node, button, field, account, credentials, db, nativeCall, active });
        }
    };
    if (saved?.pending) { container.append(button('Retry recovery update', () => change())); return; }
    if (eligible) container.append(password.wrap, confirm.wrap, button(saved?.backup ? 'Rotate recovery key' : 'Create recovery backup', () => change(false)));
    else container.append(node('p', 'Recovery enrollment currently requires one approved Android phone.'));
    if (saved?.backup) container.append(button('Export backup again', () => download(saved.backup)), button('Revoke backup', () => change(true)));
    if (saved?.revoked) container.append(node('p', 'The previous recovery backup is revoked.'));
}
