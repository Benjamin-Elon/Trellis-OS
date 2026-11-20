/** Originating-garden private heads share the production owner, coordinator vault and bounded encrypted history. */ // NEW
import path from 'node:path'; // NEW
import { canonical, digest, safeId, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { createExchangeVault } from './trellis-exchange-vault.js'; // NEW
import { createExchangeArchive } from './trellis-exchange-archive.js'; // NEW
import { prepareWantedCapacity } from './trellis-wanted-capacity.js'; // CHANGE
import { foldActivity } from './trellis-exchange-activity-model.js'; // NEW
import { createExchangeHistory } from './trellis-exchange-history.js'; // NEW
const requireThat = (condition, message) => { if (!condition) throw new Error(message); }; // NEW
const position = state => ({ epoch: state.epoch, sequence: state.sequence, hash: state.headHash }); // NEW

/** This is an internal coordinator capability. Member access must use the authenticated, filtered private-channel service. */ // NEW
export function createExchangeOrigin({ canvas, store, transport, writeImmutable, gardenEvidence, isOnline = () => false, authorizeHistory = async () => false, authorizeChannel = async () => false }) { // CHANGE
    const vault = createExchangeVault({ canvas, transport, writeImmutable }), archive = createExchangeArchive({ directory: path.join(canvas.folderPath, '.trellis', 'exchange-archive'), writeImmutable }); // CHANGE
    let ownEndpoint; // NEW
    function available() { // NEW
        if (isOnline() !== true || canvas.paused) throw Object.assign(new Error('The originating garden authority is offline.'), { code: 'EXCHANGE_OFFLINE' }); // NEW
        requireThat(!canvas.revoked && !canvas.pending && !canvas.localRemoved && !canvas.projectRetired && !canvas.projectFenced, 'Current originating-garden coordinator authority is required.'); // NEW
        requireThat(!ownEndpoint || ownEndpoint.deviceId === canvas.coordinatorDeviceId && ownEndpoint.publicKey === canvas.coordinatorPublicKey, 'The originating garden has a different current coordinator.'); // NEW
    } // NEW
    async function coordinator() { // NEW
        available(); // CHANGE
        const endpoint = await transport.endpoint(); // NEW
        ownEndpoint = endpoint.payload; available(); // NEW
        requireThat(endpoint.payload.deviceId === canvas.coordinatorDeviceId && endpoint.payload.publicKey === canvas.coordinatorPublicKey && !canvas.revoked && !canvas.pending && !canvas.localRemoved && !canvas.projectRetired && !canvas.projectFenced, 'Current originating-garden coordinator authority is required.'); // NEW
    } // NEW
    async function selected(state, id) { // NEW
        safeId(id); const active = state.exchangeRecords?.[id]; // NEW
        if (active) return { head: active, archived: false }; // NEW
        const address = state.exchangeArchiveRoot && (await archive.lookup(state.exchangeArchiveRoot, id)).value; // NEW
        return { head: address ? await archive.readHead(address) : null, archived: !!address }; // NEW
    } // NEW
    async function decode(state, id, selectedHead) { // NEW
        const selection = selectedHead || await selected(state, id), head = selection.head; // NEW
        requireThat(head?.type === 'trade' && head.id === id, 'The accepted private trade is unavailable.'); // NEW
        const ring = await vault.load(state), value = await vault.openAcceptedHead(head, digest(canonical(head)), ring); // NEW
        requireThat(value?.version === 1 && value.state?.trades?.[id] && value.originAnchor?.shareId === canvas.shareId && value.originAnchor.diagramId === canvas.diagramId && value.originAnchor.genesisCoordinatorPublicKey === (canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey), 'The encrypted trade changed its originating garden.'); // NEW
        const accounting = Object.fromEntries(['prepare', 'release', 'handover', 'amendment', 'settlement'].filter(key => head[key] !== undefined).map(key => [key, structuredClone(head[key])])); // CHANGE
        return { ...value, trade: value.state.trades[id], position: position(state), garden: head.garden, accounting, archived: selection.archived }; // CHANGE
    } // NEW
    function histories(ring, snapshot) { // NEW
        return createExchangeHistory({ archive, seal: (value, channel) => vault.sealHistory(value, channel.slice('exchange-history-'.length), ring), open: (_envelope, _channel, { page, address }) => vault.openAcceptedPage(page, address, ring), sign: transport.sign, verify: record => verifyRecord(record, canvas.coordinatorPublicKey), authorize: scope => authorizeHistory(scope, snapshot) }); // NEW
    } // NEW
    /** Drain domain deltas once into immutable pages; exact garden receipts own duplicate-command handling. */ // NEW
    async function persistValue(next, ring, id) { // NEW
        const state = structuredClone(next.state), pointers = structuredClone(next.history || {}), history = histories(ring, next); // NEW
        const stream = kind => digest(canonical([canvas.shareId, id, kind])); // NEW
        for (const [kind, entries] of [['thread', state.threads?.[id] || []], ['activity', state.events || []], ['terms', state.trades?.[id]?.termHistory || []], ['amendments', state.trades?.[id]?.amendmentHistory || []]]) { // CHANGE: original terms and amendment decisions use the existing immutable paginated history.
            let pointer = pointers[kind] || { version: 1, stream: stream(kind), head: null, count: 0 }; // NEW
            for (let offset = 0; offset < entries.length; offset += 100) pointer = await history.append(pointer, entries.slice(offset, offset + 100)); // NEW
            pointers[kind] = pointer; // NEW
        } // NEW
        const activity = foldActivity(next.activity, state, id); // NEW
        state.threads ||= {}; state.threads[id] = []; state.events = []; state.operations = {}; // NEW
        state.trades[id].termHistory = []; state.trades[id].amendmentHistory = []; // CHANGE: accepted current heads retain roots, not the lifetime revision arrays.
        return { version: 1, originAnchor: structuredClone(next.originAnchor), state, history: pointers, activity, readCursors: structuredClone(next.readCursors || {}), ...(next.channelRoot ? { channelRoot: next.channelRoot } : {}), ...(next.preparation ? { preparation: structuredClone(next.preparation) } : {}), ...(next.bootstrap ? { bootstrap: structuredClone(next.bootstrap) } : {}) }; // CHANGE
    } // NEW
    async function record(state, id, requestHash, next, selection) { // NEW
        const ring = await vault.load(state), value = await persistValue(next, ring, id), prior = selection.head; // NEW
        const accounting = next.accounting || {}; // CHANGE
        const head = { id, type: 'trade', garden: next.garden, revision: (prior?.revision || 0) + 1, previousDigest: digest(canonical(prior || null)), requestHash, preparedPosition: position(state), ...accounting, ...(!prior && next.bootstrap?.deliveryId ? { intake: { deliveryId: next.bootstrap.deliveryId, intentHash: next.bootstrap.intentHash } } : {}), ...await vault.sealHead(value, id, ring) }; // CHANGE
        const archived = selection.archived || next.archived === true; // NEW
        requireThat(!archived || ['completed', 'cancelled', 'closed-partial'].includes(value.state.trades[id].status), 'Only terminal agreements may leave the current private-head map.'); // NEW
        if (archived || state.exchangeArchiveRoot) { // NEW
            const address = archived ? await archive.storeHead(head) : null; // NEW
            const change = await archive.prepare(state.exchangeArchiveRoot || null, id, address); // NEW
            return { ...head, archiveChange: { ...change, archived, ...(selection.archived ? { priorHead: prior } : {}) } }; // NEW
        } // NEW
        return head; // NEW
    } // NEW
    async function prepareTradeRecords(previous, id, requestHash, next, selection, priorTrade) { // CHANGE
        const trade = await record(previous, id, requestHash, next, selection); // CHANGE
        const value = next.state.trades[id], want = value.wantId && next.state.wants[value.wantId]; // CHANGE
        if (!want) return trade; // CHANGE
        if (priorTrade && priorTrade.status === value.status && priorTrade.amendmentWork?.stage === value.amendmentWork?.stage && canonical(priorTrade.lines) === canonical(value.lines)) return trade; // CHANGE: routine reads and messages keep the accepted capacity head.
        const wanted = await prepareWantedCapacity({ state: previous, requestHash, trade: value, want, garden: next.garden, vault, archive }); // CHANGE
        if (!wanted) return trade; // CHANGE
        if (trade.archiveChange?.afterRoot !== trade.archiveChange?.beforeRoot) throw new Error('Finish wanted accounting before archiving this agreement.'); // CHANGE
        return { type: 'batch', requestHash, preparedPosition: position(previous), records: [trade, wanted] }; // CHANGE
    } // CHANGE
    async function initialize(id, garden, state, operationId, requestHash, bootstrap, assertActive = () => {}) { // CHANGE
        const initial = structuredClone(state), ref = structuredClone(garden); // NEW
        await coordinator(); // NEW
        return store.commitExchange(operationId, requestHash, async previous => { // NEW
            if (bootstrap?.deliveryId && previous.exchangeSubmissions?.[bootstrap.deliveryId]?.intentHash !== bootstrap.intentHash) throw new Error('The locally accepted request was withdrawn before initialization.'); // CHANGE
            const selection = await selected(previous, id); requireThat(!selection.head && initial?.trades?.[id] && ref.diagramId === canvas.diagramId, 'Choose a new private agreement in its originating garden.'); // CHANGE
            const originAnchor = { shareId: canvas.shareId, diagramId: canvas.diagramId, genesisCoordinatorPublicKey: canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey }; // NEW
            return prepareTradeRecords(previous, id, requestHash, { garden: ref, state: initial, originAnchor, bootstrap }, selection); // CHANGE
        }, () => { available(); assertActive(); }); // CHANGE
    } // NEW
    async function read(id) { await coordinator(); const state = await store.snapshot(), result = await decode(state, id); await coordinator(); return result; } // CHANGE
    async function commit(id, operationId, requestHash, change, assertActive = () => {}) { // CHANGE
        await coordinator(); // NEW
        const accepted = await store.commitExchange(operationId, requestHash, async previous => { // NEW
            const selection = await selected(previous, id), current = await decode(previous, id, selection), next = await change(structuredClone(current)); // NEW
            requireThat(next?.state?.trades?.[id] && canonical(next.originAnchor) === canonical(current.originAnchor) && canonical(next.garden) === canonical(current.garden), 'A private mutation cannot rebind its agreement or originating garden.'); // NEW
            return prepareTradeRecords(previous, id, requestHash, next, selection, current.trade); // CHANGE
        }, () => { available(); assertActive(); }); // CHANGE: channel cancellation also fences acceptance after asynchronous archive/encryption preparation.
        return decode(accepted.state, id); // NEW
    } // NEW
    async function certificate(operationId) { // NEW
        await coordinator(); const receipt = await store.acceptedReceipt(operationId); // NEW
        requireThat(receipt, 'Waiting for the exact accepted originating decision.'); return { receipt, gardenEvidence: await gardenEvidence() }; // NEW
    } // NEW
    /** Resolve the exact garden acceptance behind an archived channel operation. */ // CHANGE
    async function channelCertificate(id, identityId, operationId) { // CHANGE
        const outcome = await channelOutcome(id, identityId, operationId); // CHANGE
        requireThat(outcome?.acceptanceId, 'Waiting for the exact accepted channel operation.'); // CHANGE
        return certificate(outcome.acceptanceId); // CHANGE
    } // CHANGE
    const cursorKey = deviceId => { safeId(deviceId); return 'device-' + digest(deviceId); }; // NEW
    const outcomeKey = (identityId, operationId) => { safeId(identityId); safeId(operationId); return 'operation-' + digest(canonical([identityId, operationId])); }; // NEW
    /** A root inside the accepted encrypted head selects bounded device cursors and exact private outcomes. */ // NEW
    async function channelEntry(root, key, ring) { // NEW
        const address = root && (await archive.lookup(root, key)).value; if (!address) return null; // NEW
        const head = await archive.readHead(address); requireThat(head.id === key, 'Invalid accepted private channel entry.'); // NEW
        return vault.openAcceptedHead(head, address, ring); // NEW
    } // NEW
    async function storeChannelEntry(root, key, value, ring) { // NEW
        const address = await archive.storeHead({ id: key, ...await vault.sealHead(value, key, ring) }); // NEW
        return (await archive.prepare(root || null, key, address)).afterRoot; // NEW
    } // NEW
    async function readChannel(id, key) { // NEW
        await coordinator(); const state = await store.snapshot(), snapshot = await decode(state, id), ring = await vault.load(state); // NEW
        const value = await channelEntry(snapshot.channelRoot, key, ring); await coordinator(); return value; // NEW
    } // NEW
    async function channelCursor(id, deviceId) { // NEW
        const value = await readChannel(id, cursorKey(deviceId)); // NEW
        requireThat(!value || value.kind === 'exchange-channel-cursor' && value.deviceId === deviceId, 'The accepted channel cursor changed its device.'); // NEW
        return value ? { sequence: value.sequence, hash: value.hash } : { sequence: 0, hash: null }; // NEW
    } // NEW
    async function channelOutcome(id, identityId, operationId, accepted) { // CHANGE
        const key = outcomeKey(identityId, operationId), value = accepted ? await channelEntry(accepted.root, key, accepted.ring) : await readChannel(id, key); // CHANGE
        requireThat(!value || value.kind === 'exchange-channel-outcome' && value.identityId === identityId && value.operationId === operationId, 'The accepted channel outcome changed its identity.'); return value; // NEW
    } // NEW
    /** Reprocess at most the last accepted slot after takeover, repairing a reply or peer acknowledgement lost after acceptance. */ // NEW
    async function channelRecovery(id, deviceId) { // NEW
        const cursor = await readChannel(id, cursorKey(deviceId)); if (!cursor) return { sequence: 0, hash: null, previous: null, outcome: null }; // NEW
        requireThat(cursor.kind === 'exchange-channel-cursor' && cursor.deviceId === deviceId && typeof cursor.outcomeKey === 'string', 'The accepted private channel recovery cursor is unavailable.'); // NEW
        const outcome = await readChannel(id, cursor.outcomeKey); requireThat(outcome?.kind === 'exchange-channel-outcome' && outcome.deviceId === deviceId, 'The accepted private response is unavailable.'); // NEW
        return { sequence: cursor.sequence, hash: cursor.hash, previous: cursor.previous, outcome }; // NEW
    } // NEW
    /** Main-only: change rechecks current member authority and returns a domain state plus recipient-scoped ciphertext. */ // NEW
    async function acceptChannel(id, request, stream, change, assertActive = () => {}) { // CHANGE
        const intent = structuredClone(request), slot = structuredClone(stream), key = outcomeKey(intent.identityId, intent.id), deviceKey = cursorKey(slot.authorDeviceId); // NEW
        requireThat(/^[a-f0-9]{64}$/.test(intent.requestHash) && Number.isSafeInteger(slot.sequence) && slot.sequence > 0 && /^[a-f0-9]{64}$/.test(slot.hash) && (slot.sequence === 1 ? slot.previous === null : /^[a-f0-9]{64}$/.test(slot.previous)), 'Choose a verified private submission position.'); // NEW
        const operationId = 'exchange-channel-' + digest(canonical([id, slot])), requestHash = digest(canonical({ agreementId: id, intent, slot })); // NEW
        const access = async current => { assertActive(); requireThat(await authorizeChannel({ identityId: intent.identityId, deviceId: slot.authorDeviceId }, current) === true, 'Current private Exchange member and device access is required.'); available(); assertActive(); }; // CHANGE
        await commit(id, operationId, requestHash, async current => { // NEW
            await access(current); // NEW
            const ring = await vault.load(store.peek()), prior = await channelEntry(current.channelRoot, deviceKey, ring); // NEW
            requireThat(slot.sequence === (prior?.sequence || 0) + 1 && slot.previous === (prior?.hash || null), 'Private submission changed its accepted stream predecessor.'); // NEW
            let outcome = await channelEntry(current.channelRoot, key, ring), next = current; // NEW
            if (outcome) { // NEW
                if (!(outcome.kind === 'exchange-channel-outcome' && outcome.identityId === intent.identityId && outcome.operationId === intent.id && outcome.requestHash === intent.requestHash && outcome.deviceId === slot.authorDeviceId)) throw Object.assign(new Error('Private operation ID was reused with different contents or author.'), { code: 'EXCHANGE_OPERATION_COLLISION' }); // CHANGE
            } else { // NEW
                const lookup = operationId => channelOutcome(id, intent.identityId, operationId, { root: current.channelRoot, ring }); // CHANGE: exact lookup reads the current transaction’s root without reentering its queue.
                const prepared = await change(structuredClone(current), lookup), response = prepared?.response, payload = response?.payload; // CHANGE
                const rejected = prepared?.rejected === true && response == null; // NEW
                requireThat(prepared?.next?.state?.trades?.[id] && (rejected || payload?.kind === 'private-community-message' && payload.channelId === 'exchange-channel-' + id && payload.sender?.payload?.deviceId === canvas.coordinatorDeviceId && payload.sender.payload.publicKey === canvas.coordinatorPublicKey && verifyRecord(payload.sender, canvas.coordinatorPublicKey) && verifyRecord(response, canvas.coordinatorPublicKey) && payload.envelopes?.length === 1 && payload.envelopes[0].deviceId === slot.authorDeviceId), 'Private channel replies require one currently authorized requesting device.'); // NEW
                next = prepared.next; requireThat(next.channelRoot === current.channelRoot, 'Member changes cannot replace the accepted private delivery index.'); // NEW
                outcome = { kind: 'exchange-channel-outcome', identityId: intent.identityId, deviceId: slot.authorDeviceId, operationId: intent.id, acceptanceId: operationId, requestHash: intent.requestHash, response: rejected ? null : response, ...(prepared.result !== undefined ? { result: structuredClone(prepared.result) } : {}), ...(rejected ? { rejected: true } : {}) }; // CHANGE: retain the exact originating decision behind a source effect.
                next.channelRoot = await storeChannelEntry(current.channelRoot, key, outcome, ring); // NEW
            } // NEW
            next.channelRoot = await storeChannelEntry(next.channelRoot, deviceKey, { kind: 'exchange-channel-cursor', deviceId: slot.authorDeviceId, sequence: slot.sequence, hash: slot.hash, previous: slot.previous, outcomeKey: key }, ring); await access(next); return next; // CHANGE
        }, assertActive); // CHANGE
        await access(await read(id)); return channelOutcome(id, intent.identityId, intent.id); // NEW
    } // NEW
    /** Transfer certificates are exact archive dependencies. Member summaries keep only line progress. */ // CHANGE
    async function saveTransfer(id, index, certificate) { // CHANGE
        const ring = await vault.load(store.peek()), key = 'transfer-evidence-' + digest(canonical([id, index])); // CHANGE
        return archive.storeHead({ id: key, ...await vault.sealHead(certificate, key, ring) }); // CHANGE
    } // CHANGE
    async function readTransfer(id, index, address) { // CHANGE
        await coordinator(); const state = await store.snapshot(), head = await archive.readHead(address); // CHANGE
        requireThat(head.id === 'transfer-evidence-' + digest(canonical([id, index])), 'Accepted handover evidence changed its agreement line.'); // CHANGE
        return vault.openAcceptedHead(head, address, await vault.load(state)); // CHANGE
    } // CHANGE
    async function readHistory(id, kind, scope) { // NEW
        requireThat(['thread', 'activity', 'terms', 'amendments'].includes(kind), 'Choose private agreement history.'); // CHANGE
        await coordinator(); const state = await store.snapshot(), snapshot = await decode(state, id), ring = await vault.load(state); // NEW
        const pointer = snapshot.history?.[kind] || { version: 1, stream: digest(canonical([canvas.shareId, id, kind])), head: null, count: 0 }; // NEW
        const page = await histories(ring, snapshot).read(pointer, { ...scope, epoch: state.epoch }); // CHANGE: member callers cannot choose another coordinator epoch or history stream.
        const readThrough = snapshot.readCursors?.[scope.identityId]?.[kind] || 0; // NEW
        await coordinator(); // NEW
        return { ...page, total: pointer.count, readThrough, unread: Math.max(0, pointer.count - readThrough) }; // NEW
    } // NEW
    /** Main supplies the authenticated identity; only a signed page token can advance that identity's accepted cursor. */ // NEW
    async function markRead(id, kind, scope, operationId) { // CHANGE
        requireThat(['thread', 'activity'].includes(kind), 'Choose private thread or activity read progress.'); safeId(scope.identityId); // NEW
        const requestHash = digest(canonical({ kind: 'exchange.mark-read', agreementId: id, history: kind, identityId: scope.identityId, through: scope.through })); // NEW
        const updated = await commit(id, operationId, requestHash, async current => { // NEW
            const state = store.peek(), ring = await vault.load(state), pointer = current.history?.[kind]; // CHANGE: peek is the snapshot already owned by this accepted queue; never reenter its asynchronous read.
            requireThat(pointer, 'Read a private history page before marking it read.'); // NEW
            const sequence = await histories(ring, current).readPosition(pointer, { identityId: scope.identityId, through: scope.through, epoch: current.position.epoch }); // NEW
            current.readCursors ||= {}; current.readCursors[scope.identityId] ||= {}; // NEW
            current.readCursors[scope.identityId][kind] = Math.max(current.readCursors[scope.identityId][kind] || 0, sequence); return current; // NEW
        }); // NEW
        requireThat(await authorizeHistory({ identityId: scope.identityId, epoch: updated.position.epoch, stream: updated.history[kind].stream }, updated) === true, 'Current private Exchange history access is required.'); // NEW
        const readThrough = updated.readCursors[scope.identityId][kind]; return { readThrough, unread: Math.max(0, updated.history[kind].count - readThrough) }; // NEW
    } // NEW
    return { initialize, read, commit, certificate, channelCertificate, saveTransfer, readTransfer, readHistory, markRead, acceptChannel, channelCursor, channelOutcome, channelRecovery, updateCoordinatorKeys: async (operationId, requestHash, endpoints) => { const recipients = structuredClone(endpoints); await coordinator(); return store.commitExchange(operationId, requestHash, previous => vault.prepare(previous, recipients, requestHash), available); } }; // CHANGE
} // NEW
