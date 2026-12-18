/** Private agreement delivery reuses signed peer streams and the originating garden's accepted encrypted owner. */ // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { SYNC_PROTOCOL, canonical, digest, makeId, safeId, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { createPeerSubmissions } from './trellis-peer-submissions.js'; // NEW
import { verifySeedChannelPolicy } from './trellis-exchange-channel-policy.js'; // NEW
import { LIMITS } from './trellis-input-policy.js'; // NEW
import { activityCutoff, activitySummary, applyActivityRead } from './trellis-exchange-activity-model.js'; // NEW
const MEMBER_COMMANDS = new Set(['message', 'trade.accept', 'trade.amend', 'trade.amend.accept', 'trade.amend.decline', 'trade.amend.withdraw', 'trade.handover.intent', 'trade.cancel', 'trade.close.propose', 'trade.close.accept', 'trade.handover', 'trade.receive', 'lookupOperation', 'readAgreement', 'readTransfer', 'readThread', 'readActivity', 'markRead', 'ackActivity']); // CHANGE
const denied = () => Object.assign(new Error('Private agreement delivery is unavailable.'), { code: 'EXCHANGE_ACCESS_UNAVAILABLE' }); // NEW
const malformed = () => Object.assign(new Error('Invalid private agreement command.'), { code: 'EXCHANGE_MEMBER_REJECTED' }); // NEW
export const exchangeIntentKey = operationId => { safeId(operationId); return 'intent-' + digest(operationId); }; // NEW
/** Validate both requester reply keys and ephemeral delivery keys before any domain transition. */ // NEW
function exchangeKey(key) { // NEW
    if (key?.kty !== 'EC' || key.crv !== 'P-256' || Object.hasOwn(key, 'd') || !['x', 'y'].every(axis => typeof key[axis] === 'string' && /^[A-Za-z0-9_-]{43}$/.test(key[axis]))) return false; // NEW
    try { return crypto.createPublicKey({ key, format: 'jwk' }).asymmetricKeyDetails?.namedCurve === 'prime256v1'; } catch (_) { return false; } // NEW
} // NEW

/** System-only orchestration. execute performs a local domain transition; cross-garden effects use preparation/recovery after acceptance. */ // NEW
export function createExchangeChannelOwner({ agreement, directory, deviceId, keys, profile, origin, policy, transport, execute, prepareOperation = async () => null, writeAtomic, writeImmutable, withAuthorization = (_context, operation) => operation(), onPublish = async () => {}, isOnline = () => false, now = () => Date.now() }) { // CHANGE
    const accepted = structuredClone(agreement), channelId = 'exchange-channel-' + safeId(accepted.id); // NEW
    const canvas = { protocolVersion: 6, shareId: 'exchange-' + digest(accepted.id), diagramId: accepted.originAnchor.diagramId, folderPath: directory, coordinatorDeviceId: null, coordinatorPublicKey: null, members: [] }; // NEW
    let generation = 0, runningGeneration = 0, queue = Promise.resolve(); // NEW
    function available() { if (generation !== runningGeneration || isOnline() !== true || canvas.coordinatorDeviceId !== deviceId || canvas.coordinatorPublicKey !== keys.publicKey) throw denied(); } // NEW
    const peers = createPeerSubmissions({ canvas, deviceId, keys, profile, writeAtomic, writeImmutable, onPublish, assertActive: available }); // NEW
    async function current(expected, nonce = makeId()) { // NEW
        if (expected !== generation || isOnline() !== true) throw denied(); // NEW
        const record = await policy(nonce), selected = verifySeedChannelPolicy(record, accepted, nonce); // NEW
        if (expected !== generation || isOnline() !== true || selected.coordinator.deviceId !== deviceId || selected.coordinator.publicKey !== keys.publicKey) throw denied(); // NEW
        const source = selected.sources.find(source => source.anchor.shareId === accepted.originAnchor.shareId); // NEW
        canvas.coordinatorDeviceId = selected.coordinator.deviceId; canvas.coordinatorPublicKey = selected.coordinator.publicKey; canvas.coordinatorEpoch = source.position.epoch; // NEW
        return { ...selected, record }; // NEW
    } // NEW
    async function author(envelope, expected, selection) { // CHANGE
        const selected = selection || await current(expected), p = envelope.payload, member = selected.members.find(member => member.deviceId === p.deviceId); // CHANGE
        if (!member || !verifyRecord(envelope, member.publicKey)) throw denied(); return { ...member, policy: selected }; // CHANGE
    } // NEW
    const authorize = (member, operation) => withAuthorization({ policy: member.policy, identityId: member.identityId, deviceId: member.deviceId }, operation); // NEW
    const deliveryRequest = (envelope, member, stream) => ({ id: 'delivery-' + digest(canonical([member.deviceId, envelope.payload.id, stream.hash])), identityId: member.identityId, requestHash: digest(canonical(envelope)) }); // CHANGE: each rejected slot has its own outcome even when a malformed sender reuses an outer ID.
    async function recovered(stream) { // NEW
        const saved = await origin.channelRecovery(accepted.id, stream.authorDeviceId); // NEW
        return saved.sequence === stream.sequence && saved.hash === stream.hash ? saved.outcome : null; // NEW
    } // NEW
    async function reject(envelope, stream, member) { // NEW
        return authorize(member, () => origin.acceptChannel(accepted.id, deliveryRequest(envelope, member, stream), stream, async next => ({ next, rejected: true }), available)); // CHANGE
    } // NEW
    function intentRecord(value, envelope, member) { // NEW
        const record = value?.intent, p = record?.payload, operation = p?.operation; // NEW
        if (Object.keys(value || {}).some(key => key !== 'intent') || !verifyRecord(record, member.publicKey)) throw malformed(); // NEW
        if (p?.schema !== 1 || p.kind !== 'exchange-member-intent' || p.contractRevision !== SYNC_PROTOCOL.contractRevision || p.authorDeviceId !== member.deviceId || p.actorIdentityId !== member.identityId || p.agreementId !== accepted.id || envelope.payload.userId !== member.identityId) throw malformed(); // NEW
        if (Object.keys(p).some(key => !['schema', 'kind', 'contractRevision', 'authorDeviceId', 'actorIdentityId', 'agreementId', 'operation'].includes(key))) throw malformed(); // NEW
        if (!operation || Object.keys(operation).some(key => !['id', 'kind', 'target', 'data'].includes(key)) || !MEMBER_COMMANDS.has(operation.kind) || operation.target !== accepted.id) throw malformed(); // NEW
        try { safeId(operation.id); } catch (_) { throw malformed(); } if (!operation.data || typeof operation.data !== 'object' || Array.isArray(operation.data)) throw malformed(); // NEW
        if (operation.kind === 'lookupOperation') { try { safeId(operation.data.operationId); } catch (_) { throw malformed(); } if (Object.keys(operation.data).some(key => key !== 'operationId')) throw malformed(); } // NEW
        if (operation.kind === 'readAgreement' && Object.keys(operation.data).length) throw malformed(); // CHANGE
        if (operation.kind === 'readTransfer' && (Object.keys(operation.data).length !== 1 || !Number.isSafeInteger(operation.data.line) || operation.data.line < 0)) throw malformed(); // NEW
        if (['readThread', 'readActivity'].includes(operation.kind) && (Object.keys(operation.data).some(key => !['after', 'limit'].includes(key)) || operation.data.after !== undefined && (typeof operation.data.after !== 'string' || operation.data.after.length > 1000) || operation.data.limit !== undefined && (!Number.isSafeInteger(operation.data.limit) || operation.data.limit < 1 || operation.data.limit > 30))) throw malformed(); // CHANGE
        if (operation.kind === 'markRead' && (Object.keys(operation.data).some(key => !['history', 'through'].includes(key)) || !['thread', 'activity'].includes(operation.data.history) || typeof operation.data.through !== 'string' || operation.data.through.length > 1000)) throw malformed(); // CHANGE
        if (operation.kind === 'ackActivity' && (Object.keys(operation.data).some(key => key !== 'through') || operation.data.through !== undefined && (typeof operation.data.through !== 'string' || operation.data.through.length > 1000))) throw malformed(); // NEW
        return { record, operation: { ...structuredClone(operation), at: now() } }; // NEW
    } // NEW
    function encrypted(value) { // NEW
        return value && Object.keys(value).every(key => ['iv', 'data'].includes(key)) && typeof value.iv === 'string' && value.iv.length === 16 && Buffer.from(value.iv, 'base64').length === 12 && Buffer.from(value.iv, 'base64').toString('base64') === value.iv && typeof value.data === 'string' && value.data.length <= Math.ceil(LIMITS.metadata * 4 / 3) + 24 && Buffer.from(value.data, 'base64').length >= 16 && Buffer.from(value.data, 'base64').toString('base64') === value.data; // NEW
    } // NEW
    /** Classify invalid cryptographic input separately from unavailable keys, storage and other dependencies. */ // NEW
    async function openIntent(envelope, member) { // NEW
        const p = envelope.payload, endpoint = p.message?.payload?.sender; // NEW
        if (p.kind !== 'exchange-member' || p.message?.payload?.schema !== SYNC_PROTOCOL.community || p.message.payload.kind !== 'private-community-message' || p.message.payload.channelId !== channelId || !verifyRecord(p.message, member.publicKey)) throw malformed(); // NEW
        if (endpoint?.payload?.deviceId !== member.deviceId || endpoint.payload.publicKey !== member.publicKey || !verifyRecord(endpoint, member.publicKey) || !exchangeKey(endpoint.payload.exchangeKey)) throw malformed(); // NEW
        // A delivery for a departed coordinator cannot apply its inner intent; a fresh delivery may carry that same signed intent. // NEW
        const recipient = Array.isArray(p.message.payload.envelopes) && p.message.payload.envelopes.find(recipient => recipient?.deviceId === deviceId); // NEW
        if (!recipient || !encrypted(p.message.payload.body) || !encrypted(recipient.envelope) || !exchangeKey(recipient.exchangeKey)) throw malformed(); // NEW
        let opened; // NEW
        try { opened = await transport.open(p.message, channelId); } catch (error) { // NEW
            if (['OperationError', 'DataError', 'InvalidAccessError', 'InvalidCharacterError', 'SyntaxError'].includes(error.name) || ['INVALID_JSON', 'DEPTH_LIMIT', 'INVALID_KEY', 'INVALID_NUMBER', 'INVALID_STRUCTURE'].includes(error.code) || typeof error.code === 'string' && error.code.startsWith('INPUT_')) throw malformed(); throw error; // NEW
        } // NEW
        return { ...intentRecord(opened, envelope, member), endpoint }; // NEW
    } // NEW
    /** Only the agreement status and participants’ terms belong in a member reply. */ // CHANGE
    function agreementView(snapshot) { // CHANGE
        const { localApprovals, sourceCoverage, transferEvidence, receiptEvidence, amendmentWork, ...agreement } = structuredClone(snapshot.trade || snapshot.state.trades[accepted.id]); // CHANGE
        if (!['accepted','handing-over','completed','closed-partial'].includes(agreement.status)) delete agreement.pickupAddress;
        return { agreement: { ...agreement, sourceSettlementPending: ['completed', 'cancelled', 'closed-partial'].includes(agreement.status) && !snapshot.archived, ...(amendmentWork ? { amendmentStage: amendmentWork.stage } : {}) }, position: snapshot.position }; // CHANGE
    } // CHANGE
    /** An exact lookup is a new authorized read; its snapshot cannot refresh by replaying the same read ID. */ // NEW
    async function prepareCommand(snapshot, intent, member, readOutcome, lookedUp, preflightError, preparedOperation) { // CHANGE
        const actor = { identityId: member.identityId, deviceId: member.deviceId, gardens: structuredClone(member.gardens) }; let prepared; // NEW
        try { // NEW
            if (preflightError) prepared = { next: snapshot, result: { state: 'rejected', ...preflightError } }; // NEW
            else if (intent.operation.kind === 'lookupOperation') { // CHANGE
                lookedUp = await readOutcome(exchangeIntentKey(intent.operation.data.operationId)); // CHANGE: exact outcome and agreement view share the same accepted root.
                const lookup = { operationId: intent.operation.data.operationId, state: lookedUp ? lookedUp.rejected ? 'rejected' : lookedUp.result?.state || 'accepted' : 'unknown' }; // NEW
                if (lookedUp?.result) { // CHANGE
                    lookup.result = lookedUp.result; lookup.intentDigest = lookedUp.requestHash; // CHANGE
                    const trade = snapshot.trade, id = intent.operation.data.operationId; // CHANGE
                    if (trade?.transferEvidence?.[lookup.result.line]?.intentId === id) lookup.state = 'resolved'; // CHANGE
                    if (trade?.rejectedHandover?.intentId === id) { lookup.state = 'rejected'; lookup.reason = trade.rejectedHandover.reason; } // CHANGE
                } // CHANGE
                prepared = { next: snapshot, result: { state: 'accepted', lookup, ...(!lookedUp ? agreementView(snapshot) : {}) } }; // CHANGE: an unknown outcome already has the authorized terms needed before a stock effect.
            } else if (intent.operation.kind === 'readAgreement') { // NEW
                const activity = activitySummary(snapshot, member.identityId, member.gardens); // NEW
                prepared = { next: snapshot, result: { state: 'accepted', ...agreementView(snapshot), activity: { ...activity, through: await activityCutoff(snapshot, member.identityId, transport) } } }; // CHANGE
            } else if (intent.operation.kind === 'ackActivity') { // NEW
                applyActivityRead(snapshot, member.identityId, intent.operation.data.through, canvas.coordinatorPublicKey); // NEW
                prepared = { next: snapshot, result: { state: 'accepted' } }; // CHANGE
            } else if (intent.operation.kind === 'readTransfer') { // CHANGE
                prepared = { next: snapshot, result: { state: 'accepted', transfer: preparedOperation } }; // CHANGE
            } else if (['readThread', 'readActivity', 'markRead'].includes(intent.operation.kind)) { // NEW
                prepared = { next: snapshot, result: { state: 'accepted', ...(intent.operation.kind === 'markRead' ? { readProgress: lookedUp } : { page: intent.operation.kind === 'readActivity' ? { ...lookedUp, entries: lookedUp.entries.filter(entry => entry.recipients.includes(member.identityId)).map(({ id, sequence, at, message }) => ({ id, sequence, at, message })) } : lookedUp }) } }; // NEW
            } else prepared = await execute(snapshot, intent.operation, actor, preparedOperation); // NEW
        } catch (error) { if (error.code !== 'EXCHANGE_COMMAND_REJECTED') throw error; prepared = { next: snapshot, result: { state: 'rejected', code: 'EXCHANGE_COMMAND_REJECTED', reason: error.message } }; } // NEW
        if (!prepared?.next || !prepared.result || !['accepted', 'awaiting-validation', 'rejected'].includes(prepared.result.state)) throw new Error('The private domain handler did not return a durable result.'); // NEW
        available(); const result = { ...prepared.result, operationId: intent.operation.id }, response = await transport.seal(result, [intent.endpoint], channelId); // NEW
        available(); return { next: prepared.next, result, response }; // NEW
    } // NEW
    async function accept(envelope, stream, expected, selection) { // CHANGE
        let member = await author(envelope, expected, selection); const prior = await recovered(stream); // CHANGE
        if (prior) return prior.rejected ? { status: 'rejected', code: 'EXCHANGE_MEMBER_REJECTED' } : { status: 'accepted' }; // NEW
        if (envelope.payload.kind === 'exchange-policy-read') return acceptPolicy(envelope, stream, member, expected); // NEW
        let intent; try { intent = await openIntent(envelope, member); } catch (error) { // NEW
            if (error.code !== 'EXCHANGE_MEMBER_REJECTED') throw error; // NEW: missing keys/storage remain retryable, never a fabricated terminal domain rejection.
            await reject(envelope, stream, member); return { status: 'rejected', code: 'EXCHANGE_MEMBER_REJECTED' }; // NEW
        } // NEW
        const request = { id: exchangeIntentKey(intent.operation.id), identityId: member.identityId, requestHash: digest(canonical(intent.record)) }; // NEW
        let lookedUp = null, preflightError = null, preparedOperation = null; // CHANGE
        if (intent.operation.kind !== 'lookupOperation' && !await origin.channelOutcome(accepted.id, member.identityId, request.id)) { // NEW: page reads and cursor acceptance stay outside the garden callback, and exact retries reuse their original snapshot.
            const scope = { identityId: member.identityId, ...intent.operation.data }; // NEW
            try { // NEW
                if (['readThread', 'readActivity'].includes(intent.operation.kind)) lookedUp = await authorize(member, () => origin.readHistory(accepted.id, intent.operation.kind === 'readThread' ? 'thread' : 'activity', scope)); // CHANGE
                else if (intent.operation.kind === 'markRead') lookedUp = await authorize(member, () => origin.markRead(accepted.id, intent.operation.data.history, { identityId: member.identityId, through: intent.operation.data.through }, 'exchange-member-read-' + digest(canonical([accepted.id, member.identityId, intent.operation.id])))); // CHANGE
                if (!['readThread', 'readActivity', 'markRead', 'readAgreement', 'ackActivity'].includes(intent.operation.kind)) preparedOperation = await prepareOperation(await origin.read(accepted.id), intent.operation, { identityId: member.identityId, deviceId: member.deviceId, gardens: structuredClone(member.gardens) }); // CHANGE: remote result lookup runs outside the garden acceptance queue.
                if (['readThread', 'readActivity', 'markRead'].includes(intent.operation.kind)) { const refreshed = await author(envelope, expected); if (refreshed.identityId !== member.identityId) throw denied(); member = refreshed; } // NEW: a fresh all-source check after decryption precedes accepting or encrypting the read result.
            } catch (error) { if (!['EXCHANGE_INVALID_CURSOR', 'EXCHANGE_COMMAND_REJECTED'].includes(error.code)) throw error; preflightError = { code: error.code, reason: error.message }; } // NEW
        } // NEW
        try { await authorize(member, () => origin.acceptChannel(accepted.id, request, stream, (snapshot, readOutcome) => prepareCommand(snapshot, intent, member, readOutcome, lookedUp, preflightError, preparedOperation), available)); } // CHANGE
        catch (error) { if (error.code !== 'EXCHANGE_OPERATION_COLLISION') throw error; await reject(envelope, stream, member); return { status: 'rejected', code: 'EXCHANGE_MEMBER_REJECTED' }; } // CHANGE: content collisions are durable delivery rejections; unresolved storage remains pending.
        return { status: 'accepted' }; // NEW: this acknowledges durable encrypted command delivery, independently of agreement lifecycle.
    } // NEW
    /** A current representative learns private scope through an endpoint-bound read, without a community or cached personal endpoint. */ // NEW
    async function acceptPolicy(envelope, stream, member, expected) { // NEW
        const p = envelope.payload, endpoint = p.replyEndpoint, recipient = endpoint?.payload; let nonce; // NEW
        try { // NEW
            nonce = safeId(p.nonce); // NEW
            if (Object.keys(p).some(key => !['schema', 'shareId', 'diagramId', 'id', 'deviceId', 'userId', 'sessionId', 'kind', 'nonce', 'replyEndpoint'].includes(key)) || p.userId !== member.identityId || recipient?.schema !== SYNC_PROTOCOL.community || recipient.kind !== 'community-endpoint' || recipient.deviceId !== member.deviceId || recipient.publicKey !== member.publicKey || !verifyRecord(endpoint, member.publicKey) || !exchangeKey(recipient.exchangeKey)) throw malformed(); // NEW
        } catch (_) { await reject(envelope, stream, member); return { status: 'rejected', code: 'EXCHANGE_MEMBER_REJECTED' }; } // NEW
        const request = { id: 'policy-' + digest(canonical([member.deviceId, p.id])), identityId: member.identityId, requestHash: digest(canonical(envelope)) }; // NEW
        const record = await transport.sign({ ...member.policy.record.payload, nonce }); verifySeedChannelPolicy(record, accepted, nonce); // CHANGE: bind the already challenged request snapshot to its caller nonce without another remote wait in the garden queue.
        try { // NEW
            await authorize(member, () => origin.acceptChannel(accepted.id, request, stream, async snapshot => { // CHANGE
                const response = await transport.seal({ state: 'accepted', agreement: accepted, policy: record }, [endpoint], channelId); available(); // CHANGE
                return { next: snapshot, result: { state: 'accepted' }, response }; // NEW
            }, available)); // CHANGE
        } catch (error) { if (error.code !== 'EXCHANGE_OPERATION_COLLISION') throw error; await reject(envelope, stream, member); return { status: 'rejected', code: 'EXCHANGE_MEMBER_REJECTED' }; } // NEW
        return { status: 'accepted' }; // NEW
    } // NEW
    async function terminal(envelope, stream, expected) { // NEW
        let outcome = await recovered(stream); if (!outcome) { const member = await author(envelope, expected); outcome = await reject(envelope, stream, member); } // CHANGE
        if (!outcome.response) return; // NEW
        const member = await author(envelope, expected); available(); // CHANGE: one fresh challenge immediately before new encrypted delivery closes revocation after acceptance.
        const filename = path.join(directory, 'replies', safeId(member.deviceId), digest(canonical([stream.sequence, stream.hash])) + '.json'); // NEW
        await writeImmutable(filename, outcome.response); available(); if (expected !== generation) throw denied(); await onPublish([filename]); // NEW
    } // NEW
    async function process(expected) { // NEW
        const selected = await current(expected); runningGeneration = expected; // NEW
        canvas.members = selected.members.map(member => ({ deviceId: member.deviceId, publicKey: member.publicKey, userId: member.identityId })); // NEW
        const cursors = []; // NEW
        for (const member of canvas.members) { // NEW
            const saved = await origin.channelRecovery(accepted.id, member.deviceId); // NEW
            // Repair one final accepted slot before inheriting its floor, including rejection-only streams. // NEW
            cursors.push({ authorDeviceId: member.deviceId, sequence: Math.max(0, saved.sequence - 1), hash: saved.sequence > 1 ? saved.previous : null }); // NEW
        } // NEW
        available(); await peers.inheritCursors(cursors); // NEW
        let firstSelection = selected; // NEW
        const diagnostics = await peers.process((envelope, stream) => { const selection = firstSelection; firstSelection = null; return accept(envelope, stream, expected, selection); }, { includeLocal: true, onTerminal: (envelope, stream) => terminal(envelope, stream, expected) }); // CHANGE: the first command uses this pass's fresh challenge; every later command refreshes its own authority snapshot.
        if (expected !== generation) throw denied(); return diagnostics; // NEW
    } // NEW
    return { process: () => { const expected = generation, result = queue.then(() => process(expected)); queue = result.catch(() => {}); return result; }, cancel() { generation++; } }; // NEW
} // NEW
