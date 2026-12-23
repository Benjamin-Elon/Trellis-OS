/** Project-coordinator key continuity. Human Exchange access is checked separately before every read/delivery. */ // NEW
import crypto from 'node:crypto'; // NEW
import path from 'node:path'; // CHANGE
import { createExchangeArchive } from './trellis-exchange-archive.js'; // CHANGE
import { createExchangeKeyIndex } from './trellis-exchange-key-index.js'; // CHANGE
import { seedRequestApprovalId } from './trellis-seed-request.js'; // CHANGE
import { canonical, digest, safeId, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { coordinatorCandidates } from './trellis-coordinator-policy.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-identity-protocol.js'; // NEW
const protocol = globalThis.TrellisIdentityProtocol; // NEW
const fail = message => { throw Object.assign(new Error(message), { code: 'EXCHANGE_KEYS_UNAVAILABLE' }); }; // NEW
const endpointKey = endpoint => canonical([endpoint.payload.deviceId, endpoint.payload.publicKey, endpoint.payload.exchangeKey]); // NEW
function validKey(value, address) { // NEW
    if (typeof value !== 'string' || Buffer.from(value, 'base64').length !== 32 || Buffer.from(value, 'base64').toString('base64') !== value || digest(Buffer.from(value, 'base64')) !== address) fail('Encrypted Exchange key material failed verification.'); // NEW
} // NEW
function validateRing(value, record) { // NEW
    if (![1, 2].includes(value?.version) || value.version !== (record.keyFormat || 1) || value.active !== record.keyId || value.generation !== record.generation || !value.keys || typeof value.keys !== 'object' || Array.isArray(value.keys) || !Object.hasOwn(value.keys, value.active) || Object.keys(value).some(name => !['version', 'active', 'generation', 'keys', ...(value.version === 2 ? ['historyRoot'] : [])].includes(name)) || value.version === 2 && (Object.keys(value.keys).length !== 1 || !Object.hasOwn(value, 'historyRoot'))) fail('The accepted Exchange key envelope cannot be opened on this coordinator.'); // CHANGE
    for (const [address, key] of Object.entries(value.keys)) validKey(key, address); return value; // NEW
} // NEW

/** Uses the existing signed ECDH/AES-GCM format. No identity password or private identity folder is shared. */ // NEW
export function createExchangeVault({ canvas, transport, writeImmutable }) { // CHANGE
    safeId(canvas.shareId); const channel = 'exchange-vault-' + canvas.shareId; // CHANGE
    const archive = createExchangeArchive({ directory: path.join(canvas.folderPath, '.trellis', 'exchange-archive'), writeImmutable }), index = createExchangeKeyIndex({ archive, shareId: canvas.shareId }); // CHANGE
    async function load(state) { // NEW
        const record = state.exchangeVault; if (!record) fail('Waiting for accepted Exchange coordinator keys.'); // NEW
        const ring = await transport.open(record.envelope, channel); return validateRing(ring, record); // NEW
    } // NEW
    /** Prepare inside the garden owner's existing queue; its original signed proposal owns crash retries. */ // NEW
    async function prepare(state, recipients, requestHash) { // NEW
        if (!Array.isArray(recipients) || !recipients.length || new Set(recipients.map(endpoint => endpoint?.payload?.deviceId)).size !== recipients.length) fail('Choose current eligible coordinator encryption endpoints.'); // NEW
        const eligible = coordinatorCandidates(canvas, state.xml, state.backupConsents || [], state), own = await transport.endpoint(); // NEW
        if (own.payload.deviceId !== canvas.coordinatorDeviceId || own.payload.publicKey !== canvas.coordinatorPublicKey || !recipients.some(endpoint => endpointKey(endpoint) === endpointKey(own))) fail('Only the current coordinator prepares its project Exchange vault.'); // NEW
        for (const endpoint of recipients) if (endpoint?.payload?.kind !== 'community-endpoint' || !eligible.some(candidate => candidate.deviceId === endpoint.payload.deviceId && candidate.publicKey === endpoint.payload.publicKey) || !verifyRecord(endpoint, endpoint.payload.publicKey)) fail('Invalid or ineligible Exchange coordinator encryption endpoint.'); // CHANGE
        const prior = state.exchangeVault, previous = prior ? await load(state) : null; // NEW
        const removed = prior?.recipients.some(endpoint => !recipients.some(next => endpointKey(next) === endpointKey(endpoint))); // NEW
        let historyRoot = previous?.historyRoot || null; // CHANGE
        if (previous?.version === 1) for (const [id, key] of Object.entries(previous.keys)) if (id !== previous.active) historyRoot = await index.insert(historyRoot, id, key); // CHANGE: one-time legacy conversion; old accepted records and envelopes remain unchanged.
        const ring = { version: 2, active: previous?.active || '', generation: previous?.generation || 0, keys: previous ? { [previous.active]: previous.keys[previous.active] } : {}, historyRoot }; // CHANGE
        if (!prior || removed) { // NEW: excluding a device or replacing its encryption key must close future data to its old keys.
            if (previous) ring.historyRoot = await index.insert(historyRoot, previous.active, previous.keys[previous.active]); // CHANGE: publish new encrypted paths before accepting their root; old roots never contain new keys.
            ring.keys = {}; // CHANGE
            const key = crypto.randomBytes(32); try { ring.active = digest(key); ring.generation++; ring.keys[ring.active] = key.toString('base64'); } finally { key.fill(0); } // NEW
        } // NEW
        const endpoints = [...recipients].sort((left, right) => left.payload.deviceId < right.payload.deviceId ? -1 : 1); // NEW
        const envelope = await transport.seal(ring, endpoints, channel); // NEW
        return { id: 'coordinator-vault', type: 'vault', keyFormat: 2, revision: (prior?.revision || 0) + 1, previousDigest: digest(canonical(prior || null)), requestHash, preparedPosition: { epoch: state.epoch, sequence: state.sequence, hash: state.headHash }, keyId: ring.active, generation: ring.generation, recipients: endpoints, envelope }; // CHANGE
    } // NEW
    /** Only coordinator heads use the vault key. Participant views use ordinary recipient-scoped delivery. */ // NEW
    async function sealData(value, channelId, ring) { // CHANGE
        validKey(ring.keys[ring.active], ring.active); const key = Buffer.from(ring.keys[ring.active], 'base64'); // CHANGE
        try { return { vaultKeyId: ring.active, envelope: await transport.seal(value, [await transport.endpoint()], channelId, key) }; } finally { key.fill(0); } // CHANGE
    } // NEW
    /** The accepted head/index digest is mandatory: decryption alone never establishes coordinator authority. */ // NEW
    async function openAccepted(head, expectedDigest, channelId, ring) { // CHANGE
        if (!/^[a-f0-9]{64}$/.test(expectedDigest || '') || digest(canonical(head)) !== expectedDigest) fail('The Exchange head does not match its accepted archive position.'); // NEW
        const envelope = head.envelope, p = envelope?.payload, sender = p?.sender?.payload; // CHANGE
        if (p?.kind !== 'private-community-message' || p.channelId !== channelId || sender?.kind !== 'community-endpoint' || !verifyRecord(p.sender, sender.publicKey) || !verifyRecord(envelope, sender.publicKey)) fail('Waiting for the accepted Exchange history key.'); // CHANGE
        const material = ring.keys[head.vaultKeyId] || (ring.version === 2 ? await index.lookup(ring.historyRoot, head.vaultKeyId) : null); // CHANGE
        validKey(material, head.vaultKeyId); const key = Buffer.from(material, 'base64'); // CHANGE
        try { return await protocol.open(p.body, key, channelId); } finally { key.fill(0); } // NEW
    } // NEW
    async function sealHead(value, agreementId, ring) { safeId(agreementId); return sealData(value, 'exchange-' + agreementId, ring); } // NEW
    async function openAcceptedHead(head, expectedDigest, ring) { safeId(head.id); return openAccepted(head, expectedDigest, 'exchange-' + head.id, ring); } // NEW
    /** History pages retain the same coordinator-key continuity as their accepted agreement head. */ // NEW
    async function sealHistory(value, stream, ring) { // NEW
        if (!/^[a-f0-9]{64}$/.test(stream || '')) fail('Invalid private Exchange history scope.'); return sealData(value, 'exchange-history-' + stream, ring); // NEW
    } // NEW
    async function openAcceptedPage(page, expectedDigest, ring) { // NEW
        if (!/^[a-f0-9]{64}$/.test(page.stream || '') || page.kind !== 'encrypted-exchange-history') fail('Invalid private Exchange history scope.'); return openAccepted(page, expectedDigest, 'exchange-history-' + page.stream, ring); // NEW
    } // NEW
    /** A successor must actually decrypt its accepted bundle before claiming private-state readiness. */ // NEW
    async function assertReady(state) { // NEW
        if (!state.exchangeProtocol) return true; const ring = await load(state); // CHANGE
        if (ring.version === 2) { await index.assertRoot(ring.historyRoot); for (const id of state.exchangeKeyIds || []) if (!ring.keys[id]) validKey(await index.lookup(ring.historyRoot, id), id); } // CHANGE
        await archive.assertRoot(state.exchangeArchiveRoot); // CHANGE
        const workspaces = new Map(); // CHANGE
        for (const head of Object.values(state.exchangeRecords || {})) { // CHANGE
            if (head.type !== 'farm-settings' && head.type !== 'owner-workspace' && !(state.seedRequestProtocol === 1 && head.type === 'trade')) continue; // CHANGE
            const value = await openAcceptedHead(head, digest(canonical(head)), ring); // CHANGE
            if (head.type === 'farm-settings') continue;
            if (head.type === 'owner-workspace') { await archive.assertRoot(value.historyRoot); workspaces.set(head.workspace.projectOwnership === 1 ? null : head.workspace.ownerIdentityId, value); } // CHANGE
            else { // CHANGE
                const trade = value.state?.trades?.[head.id]; // CHANGE
                for (const [line, transfer] of Object.entries(trade?.transferEvidence || {})) if (transfer.address && !trade.receipts.includes(Number(line))) { // CHANGE
                    const certificate = await archive.readHead(transfer.address); await openAcceptedHead(certificate, transfer.address, ring); // CHANGE
                } // CHANGE
            } // CHANGE
        } // CHANGE
        if (state.seedRequestProtocol === 1) for (const pending of Object.values(state.exchangeSubmissions || {})) { // CHANGE
            const workspace = workspaces.get(state.ownerWorkspaceProtocol === 3 ? null : pending.principalIdentityId), id = 'workspace-outcome-' + digest(seedRequestApprovalId(pending.agreementId)); // CHANGE
            const address = workspace?.historyRoot && (await archive.lookup(workspace.historyRoot, id)).value; // CHANGE
            if (!address) fail('Waiting for the pending request’s accepted owner intent.'); // CHANGE
            const head = await archive.readHead(address), original = await openAcceptedHead(head, address, ring); // CHANGE
            if (head.id !== id || original.kind !== 'workspace-outcome' || original.intent?.scope?.ownerIdentityId !== pending.principalIdentityId || original.intent.scope.projectId !== canvas.diagramId || !original.signedSeedRequest || original.signedSeedRequest.payload.agreementId !== pending.agreementId || digest(canonical(original.signedSeedRequest)) !== pending.intentHash) fail('The pending request’s accepted owner intent failed verification.'); // CHANGE
        } // CHANGE
        return true; // CHANGE: verify active dependencies through exact archive identities, without scanning retired agreements.
    } // NEW
    return { load, prepare, sealHead, openAcceptedHead, sealHistory, openAcceptedPage, assertReady }; // CHANGE
} // NEW
