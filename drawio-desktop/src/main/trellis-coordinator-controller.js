/** Device-level coordinator orchestration. All content and epoch publication remains owned by the serialized store. */ // NEW
import { reconciliationChildren } from './trellis-reconciliation.js'; // CHANGE
import path from 'node:path';
import { proofError } from './trellis-proof-store.js'; // NEW // NEW
import { readJson, LIMITS } from './trellis-input-policy.js'; // NEW
import { canonical, makeId, safeId, signRecord, verifyRecord, SYNC_PROTOCOL } from './trellis-share-protocol.js'; // NEW
import { coordinatorCandidates, createCoordinatorHealth, chooseCoordinator, verifyCoordinatorTransition, compareCoordinatorTransitions, requiredCoordinatorExtensions } from './trellis-coordinator-policy.js'; // NEW

import { coordinationSnapshotHash } from './trellis-coordination-state.js'; // NEW
import { HOSTING_HANDBACK_MS } from './trellis-hosting-policy.js'; // NEW

export function createCoordinatorController({ canvas, deviceId, keys, store, writeAtomic, writeImmutable, onPublish = async () => {}, persist = async () => {}, capabilities = SYNC_PROTOCOL.capabilities, monotonic = () => performance.now(), now = Date.now, candidatesFor = state => coordinatorCandidates(canvas, state.xml, state.backupConsents || canvas.backupConsents || [], state), handoffDevices = available => available }) { // CHANGE: planned offers may probe candidates; takeover selection uses observed availability only.
    const root = path.join(canvas.folderPath, '.trellis', 'collaboration-v' + (canvas.protocolVersion || SYNC_PROTOCOL.garden), 'coordination'), health = createCoordinatorHealth({ monotonic }); // CHANGE
    let queue = Promise.resolve(), heartbeatQueue = Promise.resolve(), lastVerifiedState = null, challenge = null, pendingOffer = null, verifiedCoordinator = null, status = { available: false, reason: 'Waiting for a verified coordinator response.' }, generation = 0, reconciliationCursor = null, summaryRequest = null; // CHANGE
    let availabilityPublishedAt = 0; const probes = new Map(); const answeredProbes = new Map(); let pendingStarted = 0, shutdownDeadline = null, offered = new Set(), transitionPublished = false; // NEW
    const announcements = new Set(); // NEW: owned transport hints drain on shutdown without delaying nonce handling.
    let readinessTask = null, readinessPending = false, readinessAt = 0, readinessKey = null; // NEW
    let handback = null; // NEW
    /** Multiple observers share a bounded readiness read; final handoff always verifies again. */ // NEW
    function candidateReadiness(state) { // NEW
        const key = state.epoch + ':' + (state.headHash || coordinationSnapshotHash(state) || state.xml); // NEW
        if (readinessTask && (readinessPending || readinessKey === key && monotonic() - readinessAt < 5000)) return readinessTask; // NEW
        readinessKey = key; readinessAt = monotonic(); readinessPending = true; // NEW
        readinessTask = Promise.resolve().then(() => store.coordinatorReadiness()).then(readiness => ({ ready: true, readiness }), () => ({ ready: false })).finally(() => { readinessPending = false; }); return readinessTask; // NEW
    } // NEW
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
        await writeAtomic(filename, JSON.stringify(signRecord(payload, keys.privateKey))); // CHANGE: persist the packet before announcing its exact path.
        const announcement = Promise.resolve().then(() => onPublish([filename])); announcements.add(announcement); // NEW
        void announcement.catch(() => {}).finally(() => announcements.delete(announcement)); // NEW: scan latency cannot consume a technical nonce's freshness window.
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
        for (const requester of candidates) { // NEW
            if (requester.deviceId === deviceId) continue; // NEW
            const probeRecord = await optional(path.join(root, 'availability-challenges', safeId(requester.deviceId), safeId(deviceId) + '.json')), probe = probeRecord?.payload; // NEW
            if (!scope(probe) || probe.kind !== 'coordination-probe' || probe.epoch !== state.epoch || probe.deviceId !== requester.deviceId || probe.targetDeviceId !== deviceId || probe.nonce === answeredProbes.get(requester.deviceId) || !verifyRecord(probeRecord, requester.publicKey) || !candidates.some(item => item.deviceId === deviceId)) continue; // NEW
            answeredProbes.set(requester.deviceId, probe.nonce); // NEW
            void candidateReadiness(state).then(async response => { assertActive(); if (answeredProbes.get(requester.deviceId) !== probe.nonce) return; await publish(path.join(root, 'availability-responses', safeId(requester.deviceId), safeId(deviceId) + '.json'), { kind: 'coordination-probe-response', deviceId, epoch: state.epoch, nonce: probe.nonce, ...response }); }).catch(() => {}); // NEW: readiness cannot hold up independent technical liveness replies.
        } // NEW
        for (const candidate of candidates) { // NEW
            const pending = probes.get(candidate.deviceId); if (!pending || pending.confirmed) continue; // NEW
            const response = await optional(path.join(root, 'availability-responses', safeId(deviceId), safeId(candidate.deviceId) + '.json')), p = response?.payload; // NEW
            if (!scope(p) || p.kind !== 'coordination-probe-response' || p.nonce !== pending.nonce || p.epoch !== state.epoch || p.deviceId !== candidate.deviceId || monotonic() - pending.started > 10000 || !verifyRecord(response, candidate.publicKey)) continue; // NEW
            const proof = p.readiness?.payload, required = state.coordinationRequiredExtensions || requiredCoordinatorExtensions(state, canvas); // NEW
            pending.confirmed = true; pending.ready = p.ready === true && proof?.kind === 'coordinator-ready' && proof.deviceId === candidate.deviceId && proof.parent?.epoch === state.epoch && verifyRecord(p.readiness, candidate.publicKey) && Object.entries(required).every(([key, version]) => proof.extensions?.[key] === version); // NEW
            pending.lastReadyAt = pending.ready ? monotonic() : null;
            pending.position = pending.ready ? proof.parent : null; // NEW
        } // NEW
        if (canvas.coordinatorDeviceId === deviceId && now() - availabilityPublishedAt >= 5000) { await publish(path.join(root, 'availability.json'), { kind: 'coordination-availability', deviceId, epoch: state.epoch, at: now(), readyDevices: readyDevices() }); availabilityPublishedAt = now(); } // NEW
        health.select(canvas.coordinatorDeviceId); // CHANGE
        const localCoordinator = canvas.coordinatorDeviceId === deviceId, eligible = candidates.some(candidate => candidate.deviceId === deviceId); // CHANGE
        if (localCoordinator && eligible) { // CHANGE
            for (const member of new Map([...canvas.members, ...candidates].filter(member => member.deviceId !== deviceId).map(member => [member.deviceId, member])).values()) { // CHANGE
                const request = await optional(path.join(root, 'challenges', safeId(member.deviceId) + '.json')), p = request?.payload; // CHANGE
                if (!scope(p) || p.kind !== 'coordinator-challenge' || p.deviceId !== member.deviceId || p.epoch !== state.epoch || !verifyRecord(request, member.publicKey)) continue; // CHANGE
                let proofResponse, proofFailure; // NEW
                if (p.proofRequest && store.proofSummary) { try { if (p.proofRequest.requesterDeviceId !== member.deviceId) throw proofError('PROOF_SCOPE', 'Proof requester differs from the authenticated device.'); proofResponse = await store.proofSummary(p.proofRequest, p.proofIntent); } catch (error) { proofFailure = { nonce: p.proofRequest.nonce, code: error.code || 'INVALID_PROOF' }; } } // NEW
                assertActive(); await publish(path.join(root, 'responses', safeId(member.deviceId) + '.json'), { kind: 'coordinator-response', deviceId, recipientDeviceId: member.deviceId, nonce: p.nonce, epoch: state.epoch, ...(proofResponse ? { proofResponse } : {}), ...(proofFailure ? { proofFailure } : {}) }); // CHANGE
            } // CHANGE
        } else if (!localCoordinator) { // CHANGE
            const response = await optional(path.join(root, 'responses', safeId(deviceId) + '.json')), p = response?.payload; // CHANGE
            if (challenge && !challenge.confirmed && challenge.epoch === state.epoch && monotonic() - challenge.started < 10000 && scope(p) && p.kind === 'coordinator-response' && p.deviceId === canvas.coordinatorDeviceId && p.recipientDeviceId === deviceId && p.nonce === challenge.nonce && p.epoch === state.epoch && verifyRecord(response, canvas.coordinatorPublicKey)) { challenge.confirmed = true; health.response(canvas.coordinatorDeviceId); verifiedCoordinator = canvas.coordinatorDeviceId; } // CHANGE: consume each nonce once; replayed bytes cannot extend local health.
            if (!challenge || monotonic() - challenge.started >= (challenge.confirmed ? 5000 : 10000) || challenge.epoch !== state.epoch) { // CHANGE
                challenge = { nonce: makeId(), started: monotonic(), epoch: state.epoch, confirmed: false }; assertActive(); // CHANGE
                await publish(path.join(root, 'challenges', safeId(deviceId) + '.json'), { kind: 'coordinator-challenge', deviceId, nonce: challenge.nonce, epoch: state.epoch, ...(summaryRequest ? { proofRequest: summaryRequest.request, proofIntent: summaryRequest.intent } : {}) }); // CHANGE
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
        if (eligible && !pendingOffer) await probeAvailability(available, state); // NEW
        if (localCoordinator && eligible && !pendingOffer && candidates.find(item => item.deviceId === deviceId)?.source === 'hosted') { // NEW
            const incumbent = candidates.findIndex(item => item.deviceId === deviceId), fresh = new Set(readyDevices()); // CHANGE
            const preferred = candidates.slice(0, incumbent).find(item => { const observed = probes.get(item.deviceId)?.lastReadyAt; return item.source !== 'hosted' && available.has(item.deviceId) && (fresh.has(item.deviceId) || handback?.deviceId === item.deviceId && observed != null && monotonic() - observed < 15000); }); // NEW: preserve stability while refreshing a nonce; a negative response or transport loss resets it.
            if (!preferred) handback = null; // NEW
            else if (handback?.deviceId !== preferred.deviceId) handback = { deviceId: preferred.deviceId, since: monotonic() }; // NEW
            else if (monotonic() - handback.since >= HOSTING_HANDBACK_MS && fresh.has(preferred.deviceId)) { handback = null; await requestHandoff(new Set([preferred.deviceId]), preferred.deviceId); } // CHANGE
        } else handback = null; // NEW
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
            if (store.reconciliationParentsPage) { const page = await store.reconciliationParentsPage({ cursor: reconciliationCursor }); reconciliationCursor = page.next; for (const epoch of page.parents) for (const record of await reconciliationChildren(root, epoch)) candidates.set(canonical(record), record); } // NEW
            for (const frame of frames) for (const record of await reconciliationChildren(root, frame.transition.payload.parent.epoch)) candidates.set(canonical(record), record); // CHANGE: a later advertisement from the same device cannot hide a losing sibling.
            for (const author of new Set([canvas.coordinatorDeviceId, ...canvas.members.map(member => member.deviceId), ...candidatesFor(state).map(candidate => candidate.deviceId)])) { // CHANGE
                const record = await optional(transitionFile(author)); if (record) candidates.set(canonical(record), record); // CHANGE
            } // CHANGE
            for (const [identity, record] of candidates) { // CHANGE
                if (!budget.remaining) break; // CHANGE
                if (ancestry.has(identity) || store.isAcceptedCoordinatorTransition && await store.isAcceptedCoordinatorTransition(record) || canonical(record.payload?.parent) === canonical({ epoch: state.epoch, sequence: state.sequence, hash: state.headHash })) continue; // CHANGE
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
        if (localCoordinator && pendingOffer && !transitionPublished) {
            // A shutdown has its own deadline. Rotate to another eligible backup after
            // ten seconds, but keep the last signed offer while its reply is in flight.
            const expired = shutdownDeadline !== null && now() >= shutdownDeadline;
            const successor = pendingOffer.successorDeviceId;
            const alternative = candidates.some(item => item.deviceId !== deviceId && item.deviceId !== successor &&
                available.has(item.deviceId) && !offered.has(item.deviceId));
            const rotate = monotonic() - pendingStarted > 10000 && (shutdownDeadline === null || alternative);
            if (expired || rotate || !candidates.some(item => item.deviceId === successor)) {
                const withdraw = pendingOffer.withdraw === true;
                offered.add(successor);
                pendingOffer = null;
                const remaining = new Set([...available].filter(id => !offered.has(id)));
                const attempt = !expired && await requestHandoff(remaining, undefined, { withdraw, retry: true });
                if (!attempt?.pending) status = { available: eligible, coordinatorDeviceId: deviceId, reason: 'No backup completed the readiness check. Retry when a backup is ready.' };
            }
        }
        if (localCoordinator && pendingOffer && canonical(pendingOffer.parent) !== canonical({ epoch: state.epoch, sequence: state.sequence, hash: state.headHash })) { // CHANGE: edits committed before fencing require a fresh offer and successor proof.
            const target = pendingOffer.successorDeviceId, withdraw = pendingOffer.withdraw === true; pendingOffer = null; // CHANGE // CHANGE: a superseded offer cannot keep the predecessor unavailable indefinitely.
            await requestHandoff(handoffDevices(available), target, { withdraw, retry: true }); // CHANGE: directory readiness can establish availability even when connection telemetry is missing.
        } // CHANGE
        const offerRecord = await optional(path.join(root, 'offers', safeId(canvas.coordinatorDeviceId) + '.json')), offer = offerRecord?.payload; // NEW
        if (scope(offer) && offer.kind === 'coordinator-offer' && offer.deviceId === canvas.coordinatorDeviceId && canonical(offer.parent) === canonical({ epoch: state.epoch, sequence: state.sequence, hash: state.headHash }) && offer.checkpointId === position.checkpointId && verifyRecord(offerRecord, canvas.coordinatorPublicKey)) { // NEW
            safeId(offer.id); // NEW
            if (offer.successorDeviceId === deviceId && eligible) { // NEW
                const readiness = await store.coordinatorReadiness(); assertActive(); await publish(path.join(root, 'ready', offer.id + '.json'), readiness.payload); // CHANGE: preserve unchanged signed readiness and announce it immediately.
            } else if (localCoordinator && pendingOffer?.id === offer.id) { // CHANGE // NEW
                const readiness = await optional(path.join(root, 'ready', offer.id + '.json')), candidate = candidates.find(candidate => candidate.deviceId === offer.successorDeviceId); // NEW
                if (readiness && candidate && (shutdownDeadline === null || now() < shutdownDeadline)) { // NEW
                    const record = signRecord(scoped({ kind: 'coordinator-transition', parent: offer.parent, checkpointId: offer.checkpointId, successorDeviceId: candidate.deviceId, successorPublicKey: candidate.publicKey, rank: candidate.rank, ...(candidate.successionOrder === undefined ? {} : { successionOrder: candidate.successionOrder, coordinationSnapshot: coordinationSnapshotHash(state) }), ...(offer.withdraw ? { withdraw: true } : {}), mode: 'planned', authorDeviceId: deviceId, readiness, ...(position.authority ? { authority: position.authority } : {}), ...(position.projectAuthority ? { projectAuthority: position.projectAuthority } : {}), ...(position.communityProofId ? { parentEvidenceId: position.communityProofId } : {}), ...(position.communityProofRef ? { parentEvidenceRef: (await store.coordinationPosition({ candidateIds: [candidate.deviceId] })).communityProofRef } : {}) }), keys.privateKey); // NEW
                    verifyTransition(record, state, position.checkpointId); assertActive(); await publishTransition(record); transitionPublished = true; // CHANGE
                    return status = { available: false, draining: true, coordinatorDeviceId: deviceId, reason: 'Waiting for the successor checkpoint.' }; // CHANGE: writes remain fenced until the verified successor acknowledges the final revision.
                } // NEW
            } // NEW
        } // NEW
        if (!localCoordinator && capabilities.takeover && health.canTakeOver()) { // NEW
            const availableDevices = new Set([...readyDevices().filter(id => available.has(id)), deviceId]), candidate = chooseCoordinator(candidates, canvas.coordinatorDeviceId, false, availableDevices); // NEW
            if (candidate?.deviceId === deviceId) { // NEW
                const readiness = await store.coordinatorReadiness(), record = signRecord(scoped({ kind: 'coordinator-transition', parent: readiness.payload.parent, checkpointId: readiness.payload.checkpointId, successorDeviceId: deviceId, successorPublicKey: candidate.publicKey, rank: candidate.rank, ...(candidate.successionOrder === undefined ? {} : { successionOrder: candidate.successionOrder, coordinationSnapshot: coordinationSnapshotHash(state) }), mode: 'takeover', authorDeviceId: deviceId, readiness, ...(position.authority ? { authority: position.authority } : {}), ...(position.projectAuthority ? { projectAuthority: position.projectAuthority } : {}), ...(position.communityProofId ? { parentEvidenceId: position.communityProofId } : {}), ...(position.communityProofRef ? { parentEvidenceRef: (await store.coordinationPosition({ candidateIds: [candidate.deviceId] })).communityProofRef } : {}) }), keys.privateKey); // NEW
                assertActive(); await publishTransition(record); await store.adoptCoordinator(record); assertActive(); await persist(); challenge = null; // NEW
                return status = { available: true, coordinatorDeviceId: deviceId }; // NEW
            } // NEW
        } // NEW
        if (localCoordinator && !eligible && !pendingOffer && capabilities.handoff) await requestHandoff(handoffDevices(available)); // CHANGE: accepted role changes trigger readiness-based replacement without granting human authority.
        return status = { draining: localCoordinator && !!pendingOffer, available: localCoordinator ? eligible && !pendingOffer : candidates.some(candidate => candidate.deviceId === canvas.coordinatorDeviceId) && health.unavailableFor() < 60000 && verifiedCoordinator === canvas.coordinatorDeviceId, coordinatorDeviceId: canvas.coordinatorDeviceId, reason: candidates.length ? 'Waiting for a verified coordinator response.' : 'No eligible coordinator is available; work remains preserved.' }; // CHANGE
    } // NEW
    /** Advance only an authenticated pending handoff outside unrelated domain maintenance. */ // NEW
    async function advanceHandoff(available = new Set()) { // NEW
        if (!capabilities.handoff) return; // NEW
        if (!pendingOffer) { // NEW
            const record = await optional(path.join(root, 'offers', safeId(canvas.coordinatorDeviceId) + '.json')), offer = record?.payload; // NEW
            if (!scope(offer) || offer.kind !== 'coordinator-offer' || offer.deviceId !== canvas.coordinatorDeviceId || offer.successorDeviceId !== deviceId || !verifyRecord(record, canvas.coordinatorPublicKey)) return; // NEW: mutable hints cannot trigger authority work without the accepted coordinator's signature.
            const accepted = store.heartbeatState?.() || store.peek?.() || lastVerifiedState; // NEW
            if (accepted && (offer.parent?.epoch !== accepted.epoch || offer.parent.sequence < accepted.sequence || offer.parent.sequence === accepted.sequence && offer.parent.hash !== (accepted.headHash || accepted.hash))) return; // NEW: retained offers from earlier positions cannot create recurring background evidence reads.
        } // NEW
        return tick(available); // NEW: the existing serialized controller retains every readiness, position and publication check.
    } // NEW
    async function requestHandoff(available, target, options = {}) { // CHANGE // NEW
        const expected = generation; // NEW
        if (!options.retry) {
            offered = new Set();
            transitionPublished = false;
            shutdownDeadline = Number.isFinite(options.deadline) ? options.deadline : null;
        }
        if (!capabilities.handoff) throw new Error('Coordinator handoff is not available.'); // NEW
        if (canvas.coordinatorDeviceId !== deviceId) return { complete: true }; // NEW
        const state = await store.snapshot();
        const successors = candidatesFor(state).filter(candidate => candidate.deviceId !== deviceId);
        // Only the shutdown caller can waive a handoff. Check all successors before filtering for connectivity.
        if (!pendingOffer && !successors.length && options.skipIfLocal?.(state)) return { complete: true };
        const candidate = successors.find(peer => available.has(peer.deviceId) && (!target || peer.deviceId === target));
        if (!candidate) return { complete: false, reason: 'No eligible successor is available.' }; // NEW
        const parent = { epoch: state.epoch, sequence: state.sequence, hash: state.headHash }; // CHANGE
        if (pendingOffer?.successorDeviceId === candidate.deviceId && canonical(pendingOffer.parent) === canonical(parent)) return { complete: false, pending: true, successorDeviceId: candidate.deviceId }; // CHANGE: repeated departure polls must preserve the offer the successor is acknowledging.
        await store.checkpoint(); const position = await store.coordinationPosition(); // NEW
        if (expected !== generation) throw Object.assign(new Error('Coordinator handoff preparation was canceled.'), { code: 'ABORT_ERR' }); // NEW
        const offer = { kind: 'coordinator-offer', ...(options.withdraw ? { withdraw: true } : {}), id: makeId(), deviceId, successorDeviceId: candidate.deviceId, parent: { epoch: position.epoch, sequence: position.sequence, hash: position.hash }, checkpointId: position.checkpointId }; // NEW
        await publish(path.join(root, 'offers', safeId(deviceId) + '.json'), offer); pendingOffer = offer; pendingStarted = monotonic(); status = { available: false, draining: true, coordinatorDeviceId: deviceId, reason: 'Transferring coordination; waiting for the successor to confirm the saved project.' }; // CHANGE: expose the draining phase immediately to new local business actions.
        return { complete: false, pending: true, successorDeviceId: candidate.deviceId }; // NEW
    } // NEW
    /** Probe only known eligible devices. A reply proves fresh readiness, not a transport socket alone. */ // NEW
    async function probeAvailability(available, accepted) { // NEW
        const state = accepted || await store.snapshot(); if (!candidatesFor(state).some(candidate => candidate.deviceId === deviceId)) return; // NEW
        for (const candidate of candidatesFor(state)) { // NEW
            if (candidate.deviceId === deviceId || candidate.deviceId === canvas.coordinatorDeviceId || !available.has(candidate.deviceId)) continue; // CHANGE: independent incumbent health already has its own challenge protocol. // NEW
            const prior = probes.get(candidate.deviceId); if (prior && monotonic() - prior.started < 10000) continue; // NEW
            const nonce = makeId(); probes.set(candidate.deviceId, { nonce, started: monotonic(), ready: false, confirmed: false, lastReadyAt: prior?.lastReadyAt ?? null }); // CHANGE
            await publish(path.join(root, 'availability-challenges', safeId(deviceId), safeId(candidate.deviceId) + '.json'), { kind: 'coordination-probe', deviceId, targetDeviceId: candidate.deviceId, epoch: state.epoch, nonce }); // NEW
        } // NEW
    } // NEW
    function readyDevices(position) {
        return [...probes].filter(([, item]) => item.ready && monotonic() - item.started < 10000 &&
            (!position || canonical(item.position) === canonical(position))).map(([id]) => id);
    } // NEW

    /** Extend the existing signed challenge slot; timeout preserves the caller's original action and source references. */ // NEW
    async function requestProofSummary(request, intent, { signal } = {}) { // NEW
        if (!store.proofSummary) throw proofError('COORDINATOR_UNAVAILABLE', 'This scope cannot answer directory summaries.'); // NEW
        if (canvas.coordinatorDeviceId === deviceId) return store.proofSummary(request, intent); // NEW
        if (summaryRequest) throw proofError('PROOF_BUSY', 'A directory summary request is already pending on this device.'); // NEW
        const expected = generation, nonce = makeId(), pending = { request, intent }; summaryRequest = pending; // CHANGE
        const cancel = () => { if (summaryRequest === pending) summaryRequest = null; }; signal?.addEventListener('abort', cancel, { once: true }); // NEW
        try { // NEW
            const state = await store.snapshot(); if (signal?.aborted) throw proofError('ABORT_ERR', 'Directory summary was canceled.'); // NEW
            await publish(path.join(root, 'challenges', safeId(deviceId) + '.json'), { kind: 'coordinator-challenge', deviceId, nonce, epoch: state.epoch, proofRequest: request, proofIntent: intent }); // NEW
            const deadline = monotonic() + 10000, wallDeadline = performance.now() + 10000; // CHANGE
            while (monotonic() < deadline && performance.now() < wallDeadline) { // NEW
                if (expected !== generation || signal?.aborted) throw proofError('ABORT_ERR', 'Directory summary was canceled.'); const response = await optional(path.join(root, 'responses', safeId(deviceId) + '.json')), p = response?.payload; // NEW
                if (p?.proofResponse?.payload?.nonce === request.nonce || p?.proofFailure?.nonce === request.nonce) { // NEW
                    if (!scope(p) || p.deviceId !== canvas.coordinatorDeviceId || p.recipientDeviceId !== deviceId || p.epoch !== state.epoch || !verifyRecord(response, canvas.coordinatorPublicKey)) throw proofError('INVALID_PROOF', 'Invalid signed directory response.'); // NEW
                    if (p.proofFailure) throw proofError(p.proofFailure.code, 'The directory summary could not be verified.'); return p.proofResponse; // NEW
                } await new Promise(resolve => setTimeout(resolve, 50)); // NEW
            } throw proofError('PROOF_COORDINATOR_TIMEOUT', 'Directory coordinator response timed out.'); // NEW
        } finally { signal?.removeEventListener('abort', cancel); cancel(); } // CHANGE: timeout releases the original slot even if a fixture clock or accepted-state read is stalled.
    } // NEW
    return { flush: async () => { await Promise.allSettled([heartbeatQueue, queue]); await Promise.allSettled([...announcements]); }, requestProofSummary, pulse: () => pulse(), advanceHandoff: available => run(() => advanceHandoff(available)), tick: available => run(() => tick(available)), probeAvailability: available => run(() => probeAvailability(available)), readyDevices, requestHandoff: (available, target, options) => run(() => requestHandoff(available, target, options)), status: () => structuredClone(status), cancel() { generation++; lastVerifiedState = null; if (shutdownDeadline !== null && !transitionPublished) pendingOffer = null; } }; // CHANGE
} // NEW
