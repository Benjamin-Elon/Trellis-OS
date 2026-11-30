/** Device-owned incremental community orchestration; personal credentials are never retained for background acceptance. */ // NEW
import { journalUncertain, createJournalArchive, acceptJournalRequests, communityJournalManagers } from './trellis-journal.js'; // NEW
import path from 'node:path'; // NEW
import { readJson, LIMITS } from './trellis-input-policy.js'; // NEW
import { SYNC_PROTOCOL, canonical, digest, safeId, signRecord, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { applyCommunityDecision, communityHash, verifyGardenEvidence, communityCoordinator } from './trellis-community-protocol.js'; // CHANGE
import { createCommunityCurrentState, applyDirectoryDecision, canReviewDirectory } from './trellis-community-current-state.js'; // NEW
import { createPeerSubmissions } from './trellis-peer-submissions.js'; // NEW
import { createCoordinatorController } from './trellis-coordinator-controller.js'; // CHANGE
import { communityDevices, communityCoordinatorCandidates } from './trellis-coordinator-policy.js'; // CHANGE
import { createMemberMessageArchive, memberPrincipals } from './trellis-member-messages.js'; // NEW

export function createCommunityCoordinator({ profile, dataRoot, deviceId, keys, writeAtomic, writeImmutable, announceFiles = async () => {}, capabilities = SYNC_PROTOCOL.capabilities, monotonic = () => performance.now(), availableDevices = () => [], prepareBackup }) { // CHANGE
    const registryFile = path.join(profile, 'community-coordinators.json'), instances = new Map(); let entries = null, queue = Promise.resolve(), generation = 0; // NEW
    const assertGeneration = expected => { if (expected !== generation) throw Object.assign(new Error('Community coordination was canceled.'), { code: 'ABORT_ERR' }); }; // NEW
    const run = operation => { const expected = generation, next = queue.then(() => { assertGeneration(expected); return operation(expected); }); queue = next.catch(() => {}); return next; }; // CHANGE
    const optional = filename => readJson(filename, LIMITS.record).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
    const requireCapability = () => { if (capabilities.communities !== true) throw Object.assign(new Error('Community synchronization awaits collaboration qualification.'), { code: 'SYNC_CAPABILITY_UNAVAILABLE' }); }; // NEW
    function registration(entry) { // NEW
        if (entry?.genesis?.payload?.contractRevision !== SYNC_PROTOCOL.contractRevision) throw new Error('Unsupported community contract; explicitly re-register the retained directory.'); // CHANGE
        safeId(entry?.id); if (communityHash(entry.genesis) !== entry.genesisHash || entry.genesis.payload.communityId !== entry.id) throw new Error('Invalid community genesis identity.'); // NEW
        const initial = applyCommunityDecision(null, entry.genesis, entry.genesisHash, entry.initialEvidence || []), signer = communityCoordinator(entry); // CHANGE
        return { initial, coordinatorDeviceId: signer.deviceId, coordinatorPublicKey: signer.publicKey }; // NEW
    } // NEW
    async function load() { // NEW
        if (entries) return entries; const saved = await optional(registryFile); // NEW
        if (!saved) return entries = []; // NEW
        if (saved.payload?.kind !== 'community-coordinator-registry' || saved.payload.deviceId !== deviceId() || !Array.isArray(saved.payload.entries) || !verifyRecord(saved, keys().publicKey)) throw new Error('Invalid private community coordinator registry.'); // NEW
        for (const entry of saved.payload.entries) registration(entry); entries = saved.payload.entries; return entries; // NEW
    } // NEW
    async function register(entry, expected) { // CHANGE
        registration(entry); const registry = await load(), previous = registry.find(candidate => candidate.id === entry.id); assertGeneration(expected); // CHANGE
        if (previous) { if (previous.genesisHash !== entry.genesisHash) throw new Error('Community trust anchor changed.'); return previous; } // NEW
        const captured = structuredClone(entry); registry.push(captured); // NEW
        try { await writeAtomic(registryFile, JSON.stringify(signRecord({ kind: 'community-coordinator-registry', deviceId: deviceId(), entries: registry }, keys().privateKey))); } catch (error) { registry.pop(); throw error; } assertGeneration(expected); // CHANGE
        return captured; // NEW
    } // NEW
    function instance(entry) { // NEW
        if (instances.has(entry.id)) return instances.get(entry.id); // NEW
        const pinned = registration(entry), directory = path.join(dataRoot, safeId(entry.id)), id = deviceId(), pair = keys(), expected = generation; // CHANGE
        const assertActive = () => { if (expected !== generation) throw Object.assign(new Error('Community coordination was canceled.'), { code: 'ABORT_ERR' }); }; // NEW
        const canvas = { protocolVersion: 2, shareId: entry.id, diagramId: entry.id, folderId: 'trellis-community-' + entry.id, folderPath: directory, coordinatorDeviceId: pinned.coordinatorDeviceId, coordinatorPublicKey: pinned.coordinatorPublicKey, members: [], genesis: entry.genesis }; // CHANGE
        const onPublish = filenames => announceFiles(canvas, filenames); // NEW
        const peers = createPeerSubmissions({ canvas, deviceId: id, keys: pair, profile, writeAtomic, writeImmutable, assertActive, onPublish }); // CHANGE
        const store = createCommunityCurrentState({ communityId: entry.id, genesisHash: entry.genesisHash, coordinatorDeviceId: pinned.coordinatorDeviceId, coordinatorPublicKey: pinned.coordinatorPublicKey, deviceId: id, keys: pair, directory, profile, writeAtomic, writeImmutable, capabilities, assertActive, canvas, peerCursors: peers.cursorSnapshot, inheritCursors: peers.inheritCursors, onPublish }); // CHANGE
        const controller = createCoordinatorController({ canvas, deviceId: id, keys: pair, store, writeAtomic, writeImmutable, capabilities, monotonic, candidatesFor: snapshot => communityCoordinatorCandidates(canvas, snapshot.state), handoffDevices: () => new Set(canvas.members.map(member => member.deviceId)), onPublish }); // CHANGE: readiness must prove availability before planned publication.
        const value = { entry, directory, canvas, store, peers, controller, initial: pinned.initial, generation, ready: false }; instances.set(entry.id, value); return value; // CHANGE
    } // NEW
    function setMembers(value, state) { // NEW
        value.canvas.members = communityDevices(state); // CHANGE: use the same binding rules for acceptance, portable evidence and succession.
    } // NEW
    async function read(value) { // NEW
        if (!value.ready && value.canvas.coordinatorDeviceId === deviceId()) { await value.store.initialize(value.entry.genesis, value.entry.initialEvidence || []); value.ready = true; } // NEW
        try { const snapshot = await value.store.read(); value.ready = true; if (value.memberPosition !== snapshot.hash) { setMembers(value, snapshot.state); value.memberPosition = snapshot.hash; } return snapshot; } // CHANGE: unchanged checkpoint reads do not rederive every garden's device roster.
        catch (error) { if (error.code !== 'ENOENT' || value.ready) throw error; setMembers(value, value.initial); return { state: structuredClone(value.initial), sequence: 0, hash: value.entry.genesisHash, pending: true }; } // NEW: verified genesis can bootstrap transport, but cannot stand in for delivered current state.
    } // NEW
    async function refreshEvidence(value, snapshot) { // NEW
        const proofs = []; // NEW
        for (const garden of [...snapshot.state.gardens, ...(snapshot.state.detachments || [])]) { // CHANGE
            const proof = await optional(path.join(value.directory, 'current-v2', 'evidence-heads', safeId(garden.anchor.shareId) + '.json')); if (!proof) continue; // NEW
            verifyGardenEvidence(proof, garden.anchor); const prior = snapshot.state.evidence.get(garden.anchor.shareId); // NEW
            if (proof.payload.revision > (prior?.payload.revision || 0) || proof.payload.revision === prior?.payload.revision && communityHash(proof) > communityHash(prior)) proofs.push(proof); // NEW
        } // NEW
        if (!proofs.length) return snapshot; // NEW
        const hashes = proofs.map(communityHash).sort(), id = 'evidence-' + digest(canonical(hashes)); if (await value.store.receipt(id)) return snapshot; // NEW
        const record = signRecord({ schema: 2, communityId: value.entry.id, id, kind: 'evidence-refresh', clock: snapshot.state.clock + 1, parents: snapshot.state.heads, authorDeviceId: deviceId(), actorIdentityId: null, evidenceHashes: hashes, data: {} }, keys().privateKey); // CHANGE: device maintenance never borrows the creator's human identity.
        await value.store.accept(record, proofs); return read(value); // NEW
    } // NEW
    /** Journal commands share current directory acceptance, including cancellation and ownership fences. */ // NEW
    async function commitJournal(value, intent, expected = generation) { // NEW
        const before = await read(value); // NEW
        if (before.pending || before.state.archived || value.canvas.coordinatorDeviceId !== deviceId()) throw Object.assign(new Error('Waiting for the community coordinator.'), { code: 'JOURNAL_OFFLINE' }); // NEW
        const scope = { kind: 'community', id: value.entry.id, anchor: value.entry.genesisHash }, archive = createJournalArchive({ directory: path.join(value.directory, 'journals'), writeImmutable }); // NEW
        const prepared = await archive.prepare(before.state, intent, scope, communityJournalManagers(before.state)); // NEW
        if (!prepared.duplicate) { // NEW
            const record = signRecord({ schema: 2, id: 'journal-' + digest(canonical(intent)), kind: 'journal-record', communityId: value.entry.id, clock: before.state.clock + 1, parents: before.state.heads, authorDeviceId: deviceId(), actorIdentityId: null, evidenceHashes: [], data: {}, journalRecord: prepared }, keys().privateKey); // NEW
            assertGeneration(expected); // CHANGE
            try { await value.store.accept(record); } catch (error) { throw journalUncertain(error); } // CHANGE
        } // NEW
        try { return await read(value); } catch (error) { throw journalUncertain(error); } // CHANGE
    } // NEW
    async function refreshOne(value) { // NEW
        let snapshot = await read(value); if (snapshot.pending) return snapshot; // CHANGE
        if (value.canvas.coordinatorDeviceId === deviceId()) { try { snapshot = await refreshEvidence(value, snapshot); } catch (error) { if (error.code !== 'COORDINATOR_HANDOFF_PENDING') throw error; } } // CHANGE: a fenced predecessor must still finish the transition handshake.
        const previousCoordinator = value.canvas.coordinatorEpoch || value.canvas.coordinatorDeviceId, coordination = await value.controller.tick(new Set(availableDevices())); // CHANGE: a roster entry alone is not a live device observation.
        if (previousCoordinator !== (value.canvas.coordinatorEpoch || value.canvas.coordinatorDeviceId)) snapshot = await read(value); // CHANGE: only an adopted transition needs another full private snapshot.
        if (value.canvas.coordinatorDeviceId !== deviceId() || (capabilities.handoff || capabilities.takeover) && !coordination.available) return { ...snapshot, coordination }; // CHANGE: ineligible directory owners cannot process personal commands.
        const diagnostics = await value.peers.process(async envelope => { // NEW
            const p = envelope.payload; // NEW
            const systemReference = p.record?.payload?.kind === 'exchange-agreement' && p.record.payload.actorIdentityId === null; // NEW
            if (p.kind !== 'community' || p.record?.payload?.authorDeviceId !== p.deviceId || !systemReference && p.record.payload.actorIdentityId !== p.userId) return { status: 'rejected', code: 'INVALID_COMMUNITY_AUTHOR', reason: 'Community submission identity mismatch.' }; // CHANGE: source-system authority is independently checked by the reference reducer.
            const prior = await value.store.receipt(p.id); // NEW
            if (prior) return prior.requestHash === communityHash(p.record) ? { status: 'accepted' } : { status: 'rejected', code: 'PROPOSAL_ID_COLLISION', reason: 'Community proposal ID was reused.' }; // NEW
            const current = await read(value); // NEW
            try { applyDirectoryDecision(current.state, p.record, value.entry.genesisHash, p.evidence || [], { deviceId: value.canvas.coordinatorDeviceId, publicKey: value.canvas.coordinatorPublicKey }); } catch (error) { return { status: /changed while/.test(error.message) ? 'conflict' : 'rejected', code: 'COMMUNITY_REJECTED', reason: error.message }; } // NEW
            await value.store.accept(p.record, p.evidence || []); return { status: 'accepted' }; // NEW: I/O errors leave the slot pending.
        }, { includeLocal: true }); // CHANGE: Exchange uses the existing local-stream option for durable terminal outcomes.
        let current = await read(value); // CHANGE
        const directory = path.join(value.directory, 'journals'), scope = { kind: 'community', id: value.entry.id, anchor: value.entry.genesisHash }; // NEW
        if (!current.state.archived) { // NEW
            const after = await acceptJournalRequests({ directory, scope, state: current.state, managers: communityJournalManagers(current.state), coordinator: { publicKey: value.canvas.coordinatorPublicKey }, available: () => value.canvas.coordinatorDeviceId === deviceId(), sign: async fields => signRecord({ ...fields, authorDeviceId: deviceId() }, keys().privateKey), write: (filename, record) => writeAtomic(filename, canonical(record)), commit: intent => commitJournal(value, intent) }); // NEW
            if (after.journalRoot !== current.state.journalRoot) current = await read(value); // NEW
        } // NEW
        if (capabilities.backup && prepareBackup) for (const garden of current.state.gardens) { // CHANGE
            const proof = current.state.evidence.get(garden.anchor.shareId), approval = proof?.payload.backupApproval, p = approval?.payload; // CHANGE
            if (p?.automatic !== true || p.enabled !== true || p.communityId !== value.entry.id || p.generation !== value.entry.genesisHash || p.bindingGeneration !== garden.bindingGeneration) continue; // CHANGE
            try { // CHANGE
                verifyGardenEvidence(proof, garden.anchor); // CHANGE
                let consent = await acceptBackup(value, approval, true); // CHANGE: signed participation is established before initial replication.
                const prepared = await prepareBackup({ entry: value.entry, approval, consent, communityProof: await value.store.exportEvidence(), descriptor: proof.payload.descriptor }); // CHANGE
                if (typeof prepared?.ready === 'boolean' && prepared.ready !== (consent.payload.ready === true)) consent = await acceptBackup(value, approval, true, prepared.ready); // CHANGE: readiness follows successful accepted-state verification.
            } catch (error) { await acceptBackup(value, approval, true, false); diagnostics.push({ reason: 'Community backup is not ready: ' + error.message }); } // CHANGE
        } // CHANGE
        return { ...current, diagnostics }; // CHANGE
    } // NEW
    /** Persist idempotent signed backup participation and verified readiness in the existing consent channel. */ // CHANGE
    async function acceptBackup(value, approval, enabled, ready) { // CHANGE
        const hash = digest(canonical(approval)), filename = path.join(profile, 'community-backup-consents', hash + '.json'), previous = await optional(filename); // CHANGE
        if (previous && (!verifyRecord(previous, keys().publicKey) || previous.payload.approvalHash !== hash)) throw new Error('Invalid private backup consent position.'); // CHANGE
        const isReady = enabled && (ready === true || ready === undefined && previous?.payload.ready === true); // CHANGE
        const record = previous?.payload.enabled === enabled && !!previous.payload.ready === isReady ? previous : signRecord({ version: 1, kind: 'backup-acceptance', approvalHash: hash, deviceId: deviceId(), enabled, ready: isReady, revision: (previous?.payload.revision || 0) + 1 }, keys().privateKey); // CHANGE
        await writeAtomic(filename, JSON.stringify(record)); await writeAtomic(path.join(value.directory, 'current-v2/backup-consents', hash + '.json'), JSON.stringify(record)); // CHANGE
        return record; // CHANGE
    } // CHANGE

    async function current(input, expected) { // CHANGE
        requireCapability(); const entry = await register(input.entry, expected), value = instance(entry); // CHANGE
        if (input.operation === 'journalContext' || input.operation === 'journalCommit') { // NEW
            let snapshot = await read(value); // NEW
            const scope = { kind: 'community', id: entry.id, anchor: entry.genesisHash }, directory = path.join(value.directory, 'journals'); // NEW
            if (input.operation === 'journalCommit') snapshot = await commitJournal(value, input.intent, expected); // CHANGE
            return { scope, directory, endpointDirectory: path.join(value.directory, 'member-messages', 'endpoints'), members: memberPrincipals(snapshot.state, value.canvas, 'community'), managers: communityJournalManagers(snapshot.state), state: snapshot.state, owner: value.canvas.coordinatorDeviceId === deviceId(), coordinator: { deviceId: value.canvas.coordinatorDeviceId, publicKey: value.canvas.coordinatorPublicKey }, available: !snapshot.pending && !snapshot.state.archived }; // NEW
        } // NEW
        if (input.operation === 'memberContext' || input.operation === 'memberCommit') { // NEW: internal-only chat source interface.
            let snapshot = await read(value);
            const group = { kind: 'community', id: entry.id, anchor: entry.genesisHash }, directory = path.join(value.directory, 'member-messages');
            const members = memberPrincipals(snapshot.state, value.canvas, 'community');
            if (input.operation === 'memberCommit') {
                if (snapshot.state.archived || value.canvas.coordinatorDeviceId !== deviceId()) throw Object.assign(new Error('The community coordinator is unavailable.'), { code: 'MEMBER_OFFLINE' }); // CHANGE
                const archive = createMemberMessageArchive({ directory, writeImmutable });
                const prepared = await archive.prepare(snapshot.state, input.intent, group, members, Date.now());
                if (!prepared.duplicate) {
                    const record = signRecord({ schema: 2, id: 'member-delivery-' + digest(canonical(input.intent)), kind: 'member-message-record', communityId: entry.id, clock: snapshot.state.clock + 1, parents: snapshot.state.heads, authorDeviceId: deviceId(), actorIdentityId: null, evidenceHashes: [], data: {}, memberMessage: prepared }, keys().privateKey);
                    assertGeneration(expected); await value.store.accept(record); snapshot = await read(value);
                }
            }
            return { group, directory, members, state: snapshot.state, owner: value.canvas.coordinatorDeviceId === deviceId(), coordinator: { deviceId: value.canvas.coordinatorDeviceId, publicKey: value.canvas.coordinatorPublicKey }, available: !snapshot.pending && !snapshot.state.archived };
        } // NEW
        if (input.operation === 'availability') { // NEW: fresh signed coordinator health, rather than roster presence, gates online Exchange actions.
            const snapshot = await read(value), coordination = snapshot.pending ? { available: false, reason: 'Waiting for current community state.' } : await value.controller.tick(new Set(availableDevices())); // NEW
            assertGeneration(expected); return { online: coordination.available === true, coordinatorDeviceId: value.canvas.coordinatorDeviceId, reason: coordination.available ? '' : coordination.reason || 'The community coordinator is unavailable.' }; // NEW
        } // NEW
        if (input.operation === 'evidence') { // NEW
            const snapshot = await read(value), garden = [...snapshot.state.gardens, ...(snapshot.state.detachments || [])].find(garden => garden.anchor.shareId === input.proof?.payload?.descriptor?.shareId); if (!garden) throw new Error('Evidence belongs to an unassociated garden.'); // CHANGE
            verifyGardenEvidence(input.proof, garden.anchor); assertGeneration(expected); await writeAtomic(path.join(value.directory, 'current-v2/evidence-heads', safeId(garden.anchor.shareId) + '.json'), JSON.stringify(input.proof)); assertGeneration(expected); return { ok: true }; // CHANGE
        } // NEW
        if (input.operation === 'receipt') { const snapshot = await read(value), receipt = await value.store.receipt(input.id); return !snapshot.pending && receipt && receipt.sequence <= snapshot.sequence ? receipt : null; } // CHANGE
        if (input.operation === 'submission') { await read(value); return (await value.peers.page({ id: safeId(input.id) })).entries[0] || null; } // NEW: exact private lookup includes durable rejection and conflict outcomes, not just accepted receipts.
        if (input.operation === 'proof') return value.store.exportEvidence(); // NEW
        if (input.operation === 'backupConsent') { // CHANGE: only the current eligible directory device can opt in or withdraw.
            const snapshot = await read(value), approval = input.approval?.payload; // CHANGE
            if (approval?.automatic === true && input.enabled === false && snapshot.state.gardens.some(garden => garden.anchor.shareId === approval.shareId && garden.bindingGeneration === approval.bindingGeneration)) throw new Error('Community backup is automatic for admitted projects. Remove the project from the community to end backup authority.'); // CHANGE
            if (!capabilities.backup || value.canvas.coordinatorDeviceId !== deviceId() || !communityCoordinatorCandidates(value.canvas, snapshot.state).some(candidate => candidate.deviceId === deviceId()) || approval?.communityId !== entry.id || approval.generation !== entry.genesisHash || approval.role !== 'community-coordinator' || approval.enabled !== true || typeof input.enabled !== 'boolean') throw new Error('Current community-coordinator consent is required.'); // CHANGE
            return { consent: await acceptBackup(value, input.approval, input.enabled), communityProof: await value.store.exportEvidence() }; // CHANGE
        } // CHANGE
        if (input.operation === 'reviews') { // CHANGE
            const snapshot = await read(value); // CHANGE
            if (!canReviewDirectory(snapshot.state, input.identityId, deviceId())) throw new Error('Current directory administrator access is required.'); // CHANGE
            const after = input.after || ''; if (after) safeId(after); // CHANGE
            const reviews = [...(snapshot.state.reviews || [])].sort((a, b) => a.id < b.id ? -1 : 1).filter(review => review.id > after), page = reviews.slice(0, 30); // CHANGE
            return { entries: page, next: reviews.length > page.length ? page.at(-1).id : null }; // CHANGE
        } // CHANGE
        if (input.operation === 'handoff') { await read(value); return value.controller.requestHandoff(new Set(value.canvas.members.map(member => member.deviceId)), input.targetDeviceId); } // CHANGE
        if (input.operation === 'read') return refreshOne(value); // NEW
        if (input.operation === 'snapshot') return read(value); // CHANGE: cached browsing verifies the current head without running maintenance or scanning source gardens.
        if (input.operation === 'stageExchangeBootstrap') { // CHANGE
            const hash = input.bootstrapHash; // CHANGE
            if (!/^[a-f0-9]{64}$/.test(hash) || digest(canonical(input.bootstrap)) !== hash) throw new Error('Invalid immutable Exchange bootstrap.'); // CHANGE
            const filename = path.join(value.directory, 'exchange-bootstrap', hash + '.json'); // CHANGE
            await writeImmutable(filename, input.bootstrap); assertGeneration(expected); // CHANGE
            await announceFiles(value.canvas, [filename]); // CHANGE
            return { bootstrapHash: hash }; // CHANGE
        } // CHANGE
        if (input.operation !== 'submit') throw new Error('Unsupported incremental community operation.'); // NEW
        const snapshot = await read(value); if (snapshot.pending) throw Object.assign(new Error('Waiting for the current community directory.'), { code: 'COMMUNITY_PENDING' }); // NEW
        if (input.record?.payload?.communityId !== entry.id || input.record.payload.authorDeviceId !== deviceId() || !verifyRecord(input.record, keys().publicKey)) throw new Error('Community command must be signed by this authenticated device.'); // NEW
        if (value.canvas.coordinatorDeviceId === deviceId() && !['exchange-listing', 'exchange-agreement'].includes(input.record.payload.kind)) return value.store.accept(input.record, input.evidence || []); // CHANGE
        const p = input.record.payload, wrapperUser = ['exchange-agreement', 'exchange-listing'].includes(p.kind) && p.actorIdentityId === null ? value.canvas.members.find(member => member.deviceId === deviceId())?.userId : p.actorIdentityId, wrapper = signRecord({ schema: 2, shareId: entry.id, diagramId: entry.id, id: p.id, deviceId: deviceId(), userId: wrapperUser, sessionId: 'community', kind: 'community', at: 0, record: input.record, evidence: input.evidence || [] }, keys().privateKey); // NEW
        const submission = await value.peers.enqueue(wrapper), deadline = performance.now() + 30000; // NEW
        if (value.canvas.coordinatorDeviceId === deviceId()) await refreshOne(value); // NEW: local Exchange submissions use the same durable outcomes and immutable IDs as peer delivery.
        while (performance.now() < deadline) { // NEW
            if (value.generation !== generation) throw Object.assign(new Error('Community submission was canceled; its signed intent is preserved.'), { code: 'ABORT_ERR' }); // NEW
            const outcome = await value.peers.outcome(submission); if (outcome && outcome.status !== 'accepted') throw Object.assign(new Error(outcome.reason || 'Community proposal rejected.'), { code: outcome.code }); // NEW
            const snapshot = await read(value), receipt = await value.store.receipt(p.id); if (!snapshot.pending && receipt && receipt.sequence <= snapshot.sequence) return receipt; // NEW
            await new Promise(resolve => setTimeout(resolve, 100)); // NEW
        } // NEW
        throw Object.assign(new Error('Community command remains preserved and awaits coordinator acceptance.'), { code: 'COMMUNITY_PENDING' }); // NEW
    } // NEW
    /** Only current directory heads are inspected; lifetime journal files never drive private channel discovery. */ // NEW
    async function exchangeReferences(expected) { // NEW
        if (!capabilities.communities) return []; const directories = []; // NEW
        for (const entry of await load()) { // NEW
            assertGeneration(expected); const value = instance(entry), snapshot = await read(value); if (snapshot.pending || snapshot.state.archived || !Object.keys(snapshot.state.exchangeReferences || {}).length) continue; // NEW
            const health = await value.controller.tick(new Set(availableDevices())); assertGeneration(expected); if (!health.available) continue; // NEW
            directories.push({ entry, proof: await value.store.exportEvidence(), directory: value.directory }); // NEW
        } // NEW
        return directories; // NEW
    } // NEW
    return { exchangeReferences: () => run(exchangeReferences), current: input => { const captured = structuredClone(input); return run(expected => current(captured, expected)); }, refresh: () => run(async expected => { if (!capabilities.communities) return []; const errors = []; for (const entry of await load()) { assertGeneration(expected); try { await refreshOne(instance(entry)); } catch (error) { errors.push({ communityId: entry.id, code: error.code || 'COMMUNITY_UNAVAILABLE', reason: error.message }); } } return errors; }), cancel() { generation++; instances.clear(); } }; // CHANGE
} // NEW
