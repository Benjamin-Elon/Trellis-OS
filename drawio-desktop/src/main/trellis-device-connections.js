/** Device enrollment orchestration. Only public progress and the guest connection link leave the main process. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import { createServiceWork } from './trellis-service-work.js'; // NEW
import { writeAtomic } from './trellis-file-persistence.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-identity-protocol.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-exchange-protocol.js'; // NEW
const p = globalThis.TrellisIdentityProtocol, exchange = globalThis.TrellisExchangeProtocol; // NEW

export function createDeviceConnections({ root, identities, baseUrl, protect, unprotect, fetch, allowLoopback = false, now = Date.now }) { // NEW
    const client = baseUrl ? exchange.client(baseUrl, { ...(fetch ? { fetch } : {}), allowLoopback }) : null; // NEW
    const work = createServiceWork('Device connections'); let queue = Promise.resolve(); // NEW
    const run = action => { const result = work.track(() => queue.then(() => { work.assertActive(); return action(); })); queue = result.catch(() => {}); return result; }; // NEW
    function available() { if (!client) throw Error('The connection service is unavailable. Try again later.'); } // NEW
    function file(id) { if (!/^[A-Za-z0-9_-]{1,160}$/.test(id || '')) throw Error('Invalid connection.'); return path.join(root, id + '.json'); } // NEW
    async function save(value) { // NEW
        work.assertActive(); await fs.mkdir(root, { recursive: true, mode: 0o700 }); // NEW
        const protectedState = await protect(JSON.stringify(value)); // NEW
        if (typeof protectedState !== 'string' || !protectedState.length) throw Error('Secure device storage is unavailable.'); // NEW
        await writeAtomic(file(value.id), JSON.stringify({ version: 1, protectedState }), { directoryMode: 0o700 }); // NEW
    } // NEW
    async function load(id) { const value = JSON.parse(await unprotect(JSON.parse(await fs.readFile(file(id), 'utf8')).protectedState)); if (value.id !== id || value.expiresAt <= now()) throw Error('This connection has expired. Start a new connection.'); return value; } // NEW
    function checkAuthor(value) { const current = identities.session(); if (!current || current.identityId !== value.author?.identityId || current.generation !== value.author.generation) throw Error('Your identity changed. Start a new connection.'); } // NEW
    function progress(value) { return { id: value.id, role: value.role, phase: value.phase, expiresAt: value.expiresAt, code: value.code || null, warning: value.warning || '', device: value.request ? { name: value.request.payload.device.name, kind: value.request.payload.device.kind } : null, ...(value.link ? { link: value.link } : {}) }; } // NEW
    async function publish(value, type, content) { // NEW
        const id = type + '-' + (value.request?.payload.requestId || value.id); // NEW
        value.outgoing ||= {}; // NEW
        if (!value.outgoing[id]) { const envelope = await exchange.seal({ type, ...content }, value.keys.privateKey, value.peer, value.id + ':' + id); value.outgoing[id] = { id, envelope: { exchangeKey: value.keys.publicKey, ...envelope } }; await save(value); } // NEW: retry the identical ciphertext after an uncertain HTTP result.
        work.assertActive(); await client.publish(value.id, value.capability, value.outgoing[id]); // NEW
    } // NEW
    async function confirmation(value) { // NEW
        const authorKey = value.role === 'author' ? value.keys.publicKey : value.peer, requesterKey = value.role === 'requester' ? value.keys.publicKey : value.peer; // NEW
        value.code = await exchange.code({ id: value.id, request: value.request, authorKey, requesterKey }); // NEW
    } // NEW
    function checkRequester(value) { const current = identities.session(), target = value.setup?.payload; if (current && (!target || current.identityId !== target.identityId || current.deviceId !== value.request?.payload?.device.id)) throw Error('The active identity changed. Log out before resuming device setup.'); } // NEW
    async function processMessages(value) { // NEW
        if (value.role === 'requester') checkRequester(value); // NEW
        if (value.phase === 'approved') await publish(value, 'setup', { setup: value.setup }); // NEW: resume an approved response after interrupted publication.
        const incoming = await client.read(value.id, value.capability, value.cursor || 0); // NEW
        for (const message of incoming.messages) { // NEW
            const peer = message.envelope.exchangeKey;
            if (p.canonical(peer) === p.canonical(value.keys.publicKey)) { value.cursor = message.sequence; continue; } // NEW: both directions share one capability mailbox. // NEW
            if (value.peer && p.canonical(peer) !== p.canonical(value.peer)) throw Error('The connection device changed. Start a new connection.'); // NEW
            const content = await exchange.open(message.envelope, value.keys.privateKey, peer, value.id + ':' + message.id); // NEW
            value.peer = peer; // NEW
            if (content.type === 'hello' && value.role === 'requester') { // NEW
                await publish(value, 'request', { request: value.request }); await confirmation(value); value.phase = 'waiting-approval'; // NEW
            } else if (content.type === 'request' && value.role === 'author') { // NEW
                checkAuthor(value); const request = content.request, data = request?.payload; // NEW
                if (data?.kind !== 'identity-request' || data.automatic !== true || data.expiresAt <= now() || !await p.verify(request, data.device.publicKey)) throw Error('Invalid or expired device request.'); // NEW
                if (value.request && p.canonical(value.request) !== p.canonical(request)) throw Error('This connection already belongs to another request.'); // NEW
                value.request = request; await confirmation(value); value.phase = 'review'; // NEW
            } else if (content.type === 'setup' && value.role === 'requester') { // NEW
                if (content.setup?.payload?.requestId !== value.request.payload.requestId) throw Error('Setup belongs to another device request.'); // NEW
                value.setup = content.setup; value.phase = 'installing'; await save(value); // NEW: durable input survives transport or enrollment interruption.
            } else if (content.type === 'connected' && value.role === 'author') { // NEW
                if (content.receipt?.payload?.requestId !== value.request?.payload.requestId || !await p.verify(content.receipt, value.request.payload.device.publicKey)) throw Error('Invalid device enrollment receipt.'); // NEW
                value.phase = 'complete'; // NEW
            } else throw Error('Unexpected connection message.'); // NEW
            value.cursor = message.sequence; await save(value); // NEW
        } // NEW
        if (value.phase === 'installing') { // NEW
            checkRequester(value); work.assertActive(); // NEW
            if (!value.receipt) { const installed = await identities.importSetup({ setup: value.setup, automatic: true }); value.warning = installed.persistenceWarning; value.receipt = await identities.signAction('device-connected', { requestId: value.request.payload.requestId }); await save(value); } // CHANGE
            await publish(value, 'connected', { receipt: value.receipt }); await identities.finishEnrollment?.({ requestId: value.request.payload.requestId }); value.phase = 'complete'; delete value.setup; await save(value); // NEW
        } // NEW
        return progress(value); // NEW
    } // NEW
    const api = { // CHANGE
        stop: options => work.stop(options, () => client?.stop()), // NEW
        status: () => ({ available: !!client }),
        resume: input => run(async () => { await fs.mkdir(root, { recursive: true, mode: 0o700 }); for (const name of (await fs.readdir(root)).sort().reverse()) if (/^[A-Za-z0-9_-]+\.json$/.test(name)) { try { const value = await load(name.slice(0, -5)); if (value.role !== input.role || value.phase === 'complete') continue; if (value.role === 'author') checkAuthor(value); else checkRequester(value); return progress(value); } catch (_) { /* Expired and obsolete author sessions are not resumed. */ } } return null; }), // NEW // NEW
        begin: input => run(async () => { // NEW
            available(); const role = input?.role === 'requester' ? 'requester' : 'author'; // NEW
            if (role === 'author') await identities.requireSession(); else if (identities.session()) throw Error('Log out before connecting another identity.'); // NEW
            const author = role === 'author' ? identities.session() : null, keys = await p.keyPair('ECDH'), session = await client.create('pairing'); // NEW
            const value = { ...session, capability: session.owner, keys, role, author, phase: 'waiting', cursor: 0 }; // NEW
            if (role === 'author') checkAuthor(value); else value.request = (await identities.createPairRequest({ automatic: true, deviceName: 'Desktop' })).request; // NEW
            value.link = exchange.link(session, client.baseUrl, keys.publicKey, role === 'author' ? 'request' : 'approve'); await save(value); return progress(value); // NEW
        }), // NEW
        connect: input => run(async () => { // NEW
            available(); const connection = exchange.parseLink(input.link, client.baseUrl), role = connection.direction === 'approve' ? 'author' : 'requester'; // NEW
            if (connection.kind !== 'pairing') throw Error('Open this invitation in the project or community guide.'); // NEW
            if (role === 'author') await identities.requireSession(); else if (identities.session()) throw Error('Log out before connecting another identity.'); // NEW
            const value = { ...connection, keys: await p.keyPair('ECDH'), peer: connection.exchangeKey, role, author: role === 'author' ? identities.session() : null, cursor: 0, phase: 'waiting' }; // NEW
            if (role === 'requester') { value.request = (await identities.createPairRequest({ automatic: true, deviceName: 'Desktop' })).request; await confirmation(value); } // NEW
            await save(value); if (role === 'author') { checkAuthor(value); await publish(value, 'hello', {}); } else { await publish(value, 'request', { request: value.request }); value.phase = 'waiting-approval'; } // NEW
            await save(value); return progress(value); // NEW
        }), // NEW
        poll: input => run(async () => { available(); const value = await load(input.id); if (value.role === 'author') checkAuthor(value); return value.phase === 'complete' ? progress(value) : processMessages(value); }), // NEW
        approve: input => run(async () => { // NEW
            available(); const value = await load(input.id); checkAuthor(value); // NEW
            if (value.phase !== 'review' || input.code !== value.code) throw Error('Check the matching code on both devices before approving.'); // NEW
            const result = await identities.approvePairRequest({ request: value.request, automatic: true, identityId: value.author.identityId, generation: value.author.generation }); // NEW
            checkAuthor(value); value.setup = result.setup; value.phase = 'approved'; await save(value); // NEW
            await publish(value, 'setup', { setup: value.setup }); return progress(value); // NEW
        }), // NEW
        cancel: input => run(async () => { const value = await load(input.id); if (value.owner) await client.revoke(value.id, value.owner); await fs.rm(file(value.id), { force: true }); return { ok: true }; }), // NEW
    }; // NEW
    return api; // NEW
} // NEW
