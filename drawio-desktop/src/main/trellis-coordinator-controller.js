/** Device-level coordinator orchestration. All content and epoch publication remains owned by the serialized store. */ // NEW
import { reconciliationChildren } from './trellis-reconciliation.js'; // CHANGE
import path from 'node:path'; // NEW
import { readJson, LIMITS } from './trellis-input-policy.js'; // NEW
import { canonical, makeId, safeId, signRecord, verifyRecord, SYNC_PROTOCOL } from './trellis-share-protocol.js'; // NEW
import { coordinatorCandidates, createCoordinatorHealth, chooseCoordinator, verifyCoordinatorTransition, compareCoordinatorTransitions } from './trellis-coordinator-policy.js'; // NEW

export function createCoordinatorController({ canvas, deviceId, keys, store, writeAtomic, writeImmutable, onPublish = async () => {}, persist = async () => {}, capabilities = SYNC_PROTOCOL.capabilities, monotonic = () => performance.now(), candidatesFor = state => coordinatorCandidates(canvas, state.xml, state.backupConsents || canvas.backupConsents || []), handoffDevices = available => available }) { // CHANGE: planned offers may probe candidates; takeover selection uses observed availability only.
    const root = path.join(canvas.folderPath, '.trellis', 'collaboration-v' + (canvas.protocolVersion || 5), 'coordination'), health = createCoordinatorHealth({ monotonic }); // CHANGE
    let queue = Promise.resolve(), heartbeatQueue = Promise.resolve(), lastVerifiedState = null, challenge = null, pendingOffer = null, verifiedCoordinator = null, status = { available: false, reason: 'Waiting for a verified coordinator response.' }, generation = 0; // NEW
    const scoped = fields => ({ version: 1, shareId: canvas.shareId, diagramId: canvas.diagramId, ...fields }); // NEW
    const scope = p => p?.version === 1 && p.shareId === canvas.shareId && p.diagramId === canvas.diagramId; // NEW
    const optional = filename => readJson(filename, LIMITS.metadata).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
    const transitionFile = author => path.join(root, 'transition-heads', safeId(author) + '.json'); // NEW
    const childFile = (epoch, author) => path.join(root, 'children', safeId(epoch), safeId(author) + '.json'); // CHANGE: bounded per-parent advertisements survive subsequent handoffs by the same device.
    const verifyTransition = (record, state, checkpointId) => verifyCoordinatorTransition(record, { canvas, state, checkpointId, eligibleCandidates: candidatesFor(state) }); // CHANGE
    const run = operation => { const expected = generation, next = queue.then(() => { if (expected !== generation) throw Object.assign(new Error('Coordinator orchestration was canceled.'), { code: 'ABORT_ERR' }); return operation(); }); queue = next.catch(() => {}); return next; }; // CHANGE: queued work cannot cross a stop or canceled quit generation.
    /** Leave an unchanged signed response stable for the filesystem watcher to deliver. */ // CHANGE
    async function publish(filename, fields) { // CHANGE
        const payload = scoped(fields), previous = await optional(filename); // CHANGE
        if (previous && canonical(previous.payload) === canonical(payload) && verifyRecord(previous, keys.publicKey)) return; // CHANGE
        await writeAtomic(filename, JSON.stringify(signRecord(payload, keys.privateKey))); await onPublish([filename]); // CHANGE: announce the exact new heartbeat file after its durable write.
    } // CHANGE
    async function publishTransition(record) { // NEW
        const expected = generation; // NEW
        if (record.payload.mode === 'planned') await store.beginCoordinatorHandoff(record); // NEW
        if (expected !== generation) throw Object.assign(new Error('Coordinator handoff publication was canceled.'), { code: 'ABORT_ERR' }); // NEW
        await writeImmutable(childFile(record.payload.parent.epoch, record.payload.authorDeviceId), record).catch(async error => { if (error.code !== 'EEXIST' || canonical(await optional(childFile(record.payload.parent.epoch, record.payload.authorDeviceId))) !== canonical(record)) throw error; }); // CHANGE: one author cannot replace an already advertised transition from this epoch.
        if (expected !== generation) throw Object.assign(new Error('Coordinator handoff advertisement was canceled.'), { code: 'ABORT_ERR' }); // CHANGE
        const head = transitionFile(record.payload.authorDeviceId); // CHANGE
        await writeAtomic(head, JSON.stringify(record)); // CHANGE: immutable transition bytes are retained by adoption; the advertised head is replaceable.
        await onPublish([childFile(record.payload.parent.epoch, record.payload.authorDeviceId), head]); // CHANGE: announce the exact transition files to the transport.
    } // NEW
    /** Liveness packets carry a nonce and verified epoch only; domain decisions still read the accepted state in tick. */ // CHANGE
    async function heartbeat(state, expected) { // CHANGE
        if (expected !== generation) throw Object.assign(new Error('Coordinator heartbeat was canceled.'), { code: 'ABORT_ERR' }); // CHANGE
        if (!state || state.epoch !== (canvas.coordinatorEpoch || 'initial-' + canvas.coordinatorDeviceId) || canvas.paused || canvas.revoked || canvas.pending || canvas.localRemoved || canvas.projectRetired || canvas.projectFenced) return; // CHANGE
        const assertActive = () => { if (expected !== generation) throw Object.assign(new Error('Coordinator heartbeat was canceled.'), { code: 'ABORT_ERR' }); }; // CHANGE
        const candidates = candidatesFor(state); // CHANGE
        health.select(canvas.coordinatorDeviceId); // CHANGE
        const localCoordinator = canvas.coordinatorDeviceId === deviceId, eligible = candidates.some(candidate => candidate.deviceId === deviceId); // CHANGE
        if (localCoordinator && eligible) { // CHANGE
            for (const member of new Map([...canvas.members, ...candidates].filter(member => member.deviceId !== deviceId).map(member => [member.deviceId, member])).values()) { // CHANGE
                const request = await optional(path.join(root, 'challenges', safeId(member.deviceId) + '.json')), p = request?.payload; // CHANGE
                if (!scope(p) || p.kind !== 'coordinator-challenge' || p.deviceId !== member.deviceId || p.epoch !== state.epoch || !verifyRecord(request, member.publicKey)) continue; // CHANGE
                assertActive(); await publish(path.join(root, 'responses', safeId(member.deviceId) + '.json'), { kind: 'coordinator-response', deviceId, recipientDeviceId: member.deviceId, nonce: p.nonce, epoch: state.epoch }); // CHANGE
            } // CHANGE
        } else if (!localCoordinator) { // CHANGE
            const response = await optional(path.join(root, 'responses', safeId(deviceId) + '.json')), p = response?.payload; // CHANGE
            if (challenge && !challenge.confirmed && challenge.epoch === state.epoch && monotonic() - challenge.started < 10000 && scope(p) && p.kind === 'coordinator-response' && p.deviceId === canvas.coordinatorDeviceId && p.recipientDeviceId === deviceId && p.nonce === challenge.nonce && p.epoch === state.epoch && verifyRecord(response, canvas.coordinatorPublicKey)) { challenge.confirmed = true; health.response(canvas.coordinatorDeviceId); verifiedCoordinator = canvas.coordinatorDeviceId; } // CHANGE: consume each nonce once; replayed bytes cannot extend local health.
            if (!challenge || monotonic() - challenge.started >= (challenge.confirmed ? 5000 : 10000) || challenge.epoch !== state.epoch) { // CHANGE
                challenge = { nonce: makeId(), started: monotonic(), epoch: state.epoch, confirmed: false }; assertActive(); // CHANGE
                await publish(path.join(root, 'challenges', safeId(deviceId) + '.json'), { kind: 'coordinator-challenge', deviceId, nonce: challenge.nonce, epoch: state.epoch }); // CHANGE
            } // CHANGE
        } // CHANGE
    } // CHANGE
    function pulse(state = store.heartbeatState?.() || store.peek?.() || lastVerifiedState) { // CHANGE
        if (!capabilities.handoff && !capabilities.takeover) return Promise.resolve(); // CHANGE
        const expected = generation, task = heartbeatQueue.then(() => heartbeat(state, expected)); // CHANGE
        heartbeatQueue = task.catch(() => {}); return task; // CHANGE
    } // CHANGE
    async function tick(available = new Set()) { // NEW
        if (!capabilities.handoff && !capabilities.takeover) return { available: canvas.coordinatorDeviceId === deviceId }; // NEW
        const active = generation, assertActive = () => { if (generation !== active) throw Object.assign(new Error('Coordinator orchestration was canceled.'), { code: 'ABORT_ERR' }); }; // NEW
        const state = await store.snapshot(), position = await store.coordinationPosition(), candidates = candidatesFor(state); assertActive(); // CHANGE
        lastVerifiedState = store.heartbeatState?.() || state; await pulse(state); assertActive(); // CHANGE: project heartbeats keep their authority projection; other accepted scopes retain their eligibility facts.
        const localCoordinator = canvas.coordinatorDeviceId === deviceId, eligible = candidates.some(candidate => candidate.deviceId === deviceId); // CHANGE
        const transitions = []; // NEW
        for (const author of new Set([canvas.coordinatorDeviceId, ...canvas.members.map(member => member.deviceId), ...candidates.map(candidate => candidate.deviceId)])) { // CHANGE: the departing coordinator may have just lost membership.
            const record = await optional(childFile(state.epoch, author)); if (!record || canonical(record.payload?.parent) !== canonical({ epoch: state.epoch, sequence: state.sequence, hash: state.headHash })) continue; // CHANGE
            try { transitions.push(verifyTransition(record, state, position.checkpointId)); } catch (_) { /* Unverified advertised transitions grant no authority. */ } // CHANGE
        } // NEW
        transitions.sort(compareCoordinatorTransitions); // NEW
        if (transitions.length) { // NEW
            assertActive(); const transition = transitions[0]; await store.adoptCoordinator(transition.record); assertActive(); await persist(); pendingOffer = null; challenge = null; // NEW
            return status = { available: canvas.coordinatorDeviceId === deviceId, coordinatorDeviceId: canvas.coordinatorDeviceId, epoch: transition.epoch }; // NEW
        } // NEW
        if (capabilities.takeover && store.reconcileCoordinator) { // CHANGE: only changed bounded advertisements trigger explicit branch verification.
            const frames = canvas.coordinatorAncestry || [], ancestry = new Set(frames.map(frame => canonical(frame.transition))), candidates = new Map(), budget = { remaining: 32 }; // CHANGE
            for (const frame of frames) for (const record of await reconciliationChildren(root, frame.transition.payload.parent.epoch)) candidates.set(canonical(record), record); // CHANGE: a later advertisement from the same device cannot hide a losing sibling.
            for (const author of new Set([canvas.coordinatorDeviceId, ...canvas.members.map(member => member.deviceId), ...candidatesFor(state).map(candidate => candidate.deviceId)])) { // CHANGE
                const record = await optional(transitionFile(author)); if (record) candidates.set(canonical(record), record); // CHANGE
            } // CHANGE
            for (const [identity, record] of candidates) { // CHANGE
                if (!budget.remaining) break; // CHANGE
                if (ancestry.has(identity) || canonical(record.payload?.parent) === canonical({ epoch: state.epoch, sequence: state.sequence, hash: state.headHash })) continue; // CHANGE
                try { // CHANGE
                    const result = await store.reconcileCoordinator(record); // CHANGE
                    if (result.adopted) { assertActive(); await persist(); pendingOffer = null; challenge = null; return status = { available: canvas.coordinatorDeviceId === deviceId, coordinatorDeviceId: canvas.coordinatorDeviceId, epoch: result.epoch }; } // CHANGE
                    if (canvas.coordinatorDeviceId === deviceId && store.processReconciliation) { // CHANGE
                        const outcome = await store.processReconciliation(record, budget); // CHANGE
                        if (outcome.accepted.length || outcome.conflicts.length) return status = { available: true, coordinatorDeviceId: deviceId, reconciliation: outcome }; // CHANGE
                    } // CHANGE
                } catch (error) { if (['ABORT_ERR', 'EIO', 'ENOSPC'].includes(error.code)) throw error; } // CHANGE
            } // CHANGE
        } // CHANGE
        if (localCoordinator && pendingOffer && canonical(pendingOffer.parent) !== canonical({ epoch: state.epoch, sequence: state.sequence, hash: state.headHash })) { // CHANGE: edits committed before fencing require a fresh offer and successor proof.
            const target = pendingOffer.successorDeviceId; pendingOffer = null; // CHANGE: a superseded offer cannot keep the predecessor unavailable indefinitely.
            await requestHandoff(handoffDevices(available), target); // CHANGE: directory readiness can establish availability even when connection telemetry is missing.
        } // CHANGE
        const offerRecord = await optional(path.join(root, 'offers', safeId(canvas.coordinatorDeviceId) + '.json')), offer = offerRecord?.payload; // NEW
        if (scope(offer) && offer.kind === 'coordinator-offer' && offer.deviceId === canvas.coordinatorDeviceId && canonical(offer.parent) === canonical({ epoch: state.epoch, sequence: state.sequence, hash: state.headHash }) && offer.checkpointId === position.checkpointId && verifyRecord(offerRecord, canvas.coordinatorPublicKey)) { // NEW
            safeId(offer.id); // NEW
            if (offer.successorDeviceId === deviceId && eligible) { // NEW
                const readiness = await store.coordinatorReadiness(); assertActive(); await publish(path.join(root, 'ready', offer.id + '.json'), readiness.payload); // CHANGE: preserve unchanged signed readiness and announce it immediately.
            } else if (localCoordinator) { // NEW
                const readiness = await optional(path.join(root, 'ready', offer.id + '.json')), candidate = candidates.find(candidate => candidate.deviceId === offer.successorDeviceId); // NEW
                if (readiness && candidate) { // NEW
                    const record = signRecord(scoped({ kind: 'coordinator-transition', parent: offer.parent, checkpointId: offer.checkpointId, successorDeviceId: candidate.deviceId, successorPublicKey: candidate.publicKey, rank: candidate.rank, mode: 'planned', authorDeviceId: deviceId, readiness, ...(position.authority ? { authority: position.authority } : {}), ...(position.communityProofId ? { parentEvidenceId: position.communityProofId } : {}) }), keys.privateKey); // NEW
                    verifyTransition(record, state, position.checkpointId); assertActive(); await publishTransition(record); // CHANGE
                    return status = { available: false, draining: true, coordinatorDeviceId: deviceId, reason: 'Waiting for the successor checkpoint.' }; // CHANGE: writes remain fenced until the verified successor acknowledges the final revision.
                } // NEW
            } // NEW
        } // NEW
        if (!localCoordinator && capabilities.takeover && health.canTakeOver()) { // NEW
            const availableDevices = new Set([...available, deviceId]), candidate = chooseCoordinator(candidates, canvas.coordinatorDeviceId, false, availableDevices); // NEW
            if (candidate?.deviceId === deviceId) { // NEW
                const readiness = await store.coordinatorReadiness(), record = signRecord(scoped({ kind: 'coordinator-transition', parent: readiness.payload.parent, checkpointId: readiness.payload.checkpointId, successorDeviceId: deviceId, successorPublicKey: candidate.publicKey, rank: candidate.rank, mode: 'takeover', authorDeviceId: deviceId, readiness, ...(position.authority ? { authority: position.authority } : {}), ...(position.communityProofId ? { parentEvidenceId: position.communityProofId } : {}) }), keys.privateKey); // NEW
                assertActive(); await publishTransition(record); await store.adoptCoordinator(record); assertActive(); await persist(); challenge = null; // NEW
                return status = { available: true, coordinatorDeviceId: deviceId }; // NEW
            } // NEW
        } // NEW
        if (localCoordinator && !eligible && !pendingOffer && capabilities.handoff) await requestHandoff(handoffDevices(available)); // CHANGE: accepted role changes trigger readiness-based replacement without granting human authority.
        return status = { draining: localCoordinator && !!pendingOffer, available: localCoordinator ? eligible && !pendingOffer : candidates.some(candidate => candidate.deviceId === canvas.coordinatorDeviceId) && health.unavailableFor() < 60000 && verifiedCoordinator === canvas.coordinatorDeviceId, coordinatorDeviceId: canvas.coordinatorDeviceId, reason: candidates.length ? 'Waiting for a verified coordinator response.' : 'No eligible coordinator is available; work remains preserved.' }; // CHANGE
    } // NEW
    async function requestHandoff(available, target) { // NEW
        const expected = generation; // NEW
        if (!capabilities.handoff) throw new Error('Coordinator handoff is not available.'); // NEW
        if (canvas.coordinatorDeviceId !== deviceId) return { complete: true }; // NEW
        const state = await store.snapshot(), candidates = candidatesFor(state).filter(candidate => candidate.deviceId !== deviceId && available.has(candidate.deviceId)); // CHANGE
        const candidate = target ? candidates.find(candidate => candidate.deviceId === target) : candidates[0]; // NEW
        if (!candidate) return { complete: false, reason: 'No eligible successor is available.' }; // NEW
        const parent = { epoch: state.epoch, sequence: state.sequence, hash: state.headHash }; // CHANGE
        if (pendingOffer?.successorDeviceId === candidate.deviceId && canonical(pendingOffer.parent) === canonical(parent)) return { complete: false, pending: true, successorDeviceId: candidate.deviceId }; // CHANGE: repeated departure polls must preserve the offer the successor is acknowledging.
        await store.checkpoint(); const position = await store.coordinationPosition(); // NEW
        if (expected !== generation) throw Object.assign(new Error('Coordinator handoff preparation was canceled.'), { code: 'ABORT_ERR' }); // NEW
        const offer = { kind: 'coordinator-offer', id: makeId(), deviceId, successorDeviceId: candidate.deviceId, parent: { epoch: position.epoch, sequence: position.sequence, hash: position.hash }, checkpointId: position.checkpointId }; // NEW
        await publish(path.join(root, 'offers', safeId(deviceId) + '.json'), offer); pendingOffer = offer; status = { available: false, draining: true, coordinatorDeviceId: deviceId, reason: 'Transferring coordination; waiting for the successor to confirm the saved project.' }; // CHANGE: expose the draining phase immediately to new local business actions.
        return { complete: false, pending: true, successorDeviceId: candidate.deviceId }; // NEW
    } // NEW
    return { pulse: () => pulse(), tick: available => run(() => tick(available)), requestHandoff: (available, target) => run(() => requestHandoff(available, target)), status: () => structuredClone(status), cancel() { generation++; lastVerifiedState = null; } }; // CHANGE
} // NEW
