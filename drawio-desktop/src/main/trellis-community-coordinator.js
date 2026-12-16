import { proofInputReferences } from './trellis-proof-input.js'; // NEW
import { createCoordinationUptime } from './trellis-coordination-uptime.js'; // NEW
import { communityAdmissionResult } from './trellis-community-membership.js'; // NEW
import { decideInquiry, inquiryScope } from './trellis-offer-inquiries.js'; // CHANGE
import { cloneGardenEvidence } from './trellis-community-protocol.js'; // NEW
import { projectAuthorityRecord } from './trellis-coordinator-policy.js'; // NEW
import { verifyProofDirectoryPage } from './trellis-proof-directory.js'; // NEW
import { createProofAuthority } from './trellis-proof-authority.js'; // NEW
import { proofError, proofBudget } from './trellis-proof-store.js'; // NEW
/** Device-owned incremental community orchestration; personal credentials are never retained for background acceptance. */ // NEW
import { journalUncertain, createJournalArchive, acceptJournalRequests, communityJournalManagers } from './trellis-journal.js'; // NEW
import path from 'node:path'; // NEW
import { readJson, LIMITS } from './trellis-input-policy.js'; // NEW
import { SYNC_PROTOCOL, canonical, digest, safeId, makeId, signRecord, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { applyCommunityDecision, communityHash, verifyGardenEvidence, communityCoordinator, prepareGardenEvidence } from './trellis-community-protocol.js'; // CHANGE
import { createCommunityCurrentState, applyDirectoryDecision, canReviewDirectory } from './trellis-community-current-state.js'; // NEW
import { createPeerSubmissions } from './trellis-peer-submissions.js'; // NEW
import { createCoordinatorController } from './trellis-coordinator-controller.js'; // CHANGE
import { communityDevices, communityCoordinatorCandidates } from './trellis-coordinator-policy.js'; // CHANGE
import { createMemberMessageArchive, memberPrincipals } from './trellis-member-messages.js'; // NEW
import { readCommunityProof } from './trellis-community-proof-reader.js'; // NEW
import { createProofRepository } from './trellis-proof-repository.js'; // NEW
import { createProofVerificationCache } from './trellis-proof-verification-cache.js'; // NEW

export function createCommunityCoordinator({ profile, dataRoot, deviceId, keys, writeAtomic, writeImmutable, announceFiles = async () => {}, capabilities = SYNC_PROTOCOL.capabilities, monotonic = () => performance.now(), availableDevices = () => [], prepareBackup, onDiagnostic = () => {}, projectProofSource = () => null, hostedScope = null, assertHosting = () => {} }) { // CHANGE
    const registryFile = path.join(profile, 'community-coordinators.json'), instances = new Map(); let entries = null, queue = Promise.resolve(), generation = 0; // NEW
    const assertGeneration = expected => { if (expected !== generation) throw Object.assign(new Error('Community coordination was canceled.'), { code: 'ABORT_ERR' }); }; // NEW
    const run = operation => { const expected = generation, next = queue.then(() => { assertGeneration(expected); return operation(expected); }); queue = next.catch(() => {}); return next; }; // CHANGE
    const optional = filename => readJson(filename, LIMITS.record).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // NEW
    const requireCapability = () => { if (capabilities.communities !== true) throw Object.assign(new Error('Community synchronization awaits collaboration qualification.'), { code: 'SYNC_CAPABILITY_UNAVAILABLE' }); }; // NEW
    const proofRepositories = new Map(), proofPublications = new Map(), backupTasks = new Map(); // NEW: repositories share the existing community queue/head and retain origins explicitly.
    function proofRepository(entry) { // NEW
        safeId(entry.id); if (proofRepositories.has(entry.id)) return proofRepositories.get(entry.id); const expected = generation, pair = keys(), directory = path.join(dataRoot, entry.id); // NEW
        const assertActive = () => assertGeneration(expected), bootstrap = { protocolVersion: SYNC_PROTOCOL.community, shareId: entry.id, folderId: 'trellis-community-' + entry.id, folderPath: directory, members: [] }; // NEW
        const repository = createProofRepository({ directory: path.join(directory, '.trellis', 'proofs'), scope: { kind: 'community', id: entry.id }, writeImmutable, verification: createProofVerificationCache({ directory: path.join(profile, 'proof-verification', 'community', entry.id), keys: pair, writeAtomic, assertActive }), onPublish: async files => { // CHANGE
            assertActive(); const canvas = instances.get(entry.id)?.canvas || bootstrap; if (files.every(filename => filename.endsWith('.bin'))) return announceFiles(canvas, files); // CHANGE
            const pending = proofPublications.get(entry.id) || new Set(); proofPublications.set(entry.id, pending); // CHANGE
            for (const filename of files) { while (!pending.has(filename) && pending.size >= 1024) { const batch = [...pending].slice(0, 512); await announceFiles(canvas, batch); assertActive(); for (const selected of batch) pending.delete(selected); } pending.add(filename); } // NEW: bounded dependency hints enter the existing transport queue before a growing directory can exhaust memory.
        } // CHANGE
        , authorizeOrigin: async ({ ref, purpose }) => ref.scope.kind === 'project' && (['record', 'index'].includes(ref.kind) && ['read', 'retain'].includes(purpose) || ref.kind === 'image' && purpose === 'image') }); // NEW: only already-owned replicas and verified public project-authority graphs are used here.
        proofRepositories.set(entry.id, repository); return repository; // NEW
    } // NEW
    async function prepareRegistration(entry) { // CHANGE
        if (entry?.genesis?.payload?.schema !== SYNC_PROTOCOL.community || entry.genesis.payload.contractRevision !== SYNC_PROTOCOL.contractRevision) throw Object.assign(new Error('Unsupported community contract; retained data requires explicit re-registration.'), { code: 'SYNC_CONTRACT_UNSUPPORTED' }); // CHANGE
        const founder = entry?.genesis?.payload?.data; if (founder?.evidence?.payload?.coordination?.version !== 2) return; // CHANGE
        if (communityHash(entry.genesis) !== entry.genesisHash || entry.genesis.payload.communityId !== entry.id) throw new Error('Invalid community genesis identity.'); // CHANGE
        await preparePublishedEvidence(entry, founder.evidence, founder.anchor); // CHANGE
    } // CHANGE
    /** Already retained metadata remains usable while a newly provisioned project replica is still downloading. */ // NEW
    async function preparePublishedEvidence(entry, proof, anchor) { // CHANGE
        if (proof?.payload?.coordination?.version !== 2) return; const repository = proofRepository(entry); // CHANGE
        try { await prepareGardenEvidence(proof, anchor, { repository }); return; } catch (error) { if (!['PROOF_PENDING', 'ENOENT'].includes(error.code)) throw error; } // NEW
        const source = projectProofSource(anchor.shareId); // CHANGE
        if (source) { await prepareGardenEvidence(proof, anchor, { repository: source }); await repository.retain(proof.payload.coordination.ref, source); if (proof.payload.backupApproval?.payload?.projectAuthority?.ref) await repository.retain(proof.payload.backupApproval.payload.projectAuthority.ref, source); if (proof.payload.coordinatorEndpointRef) await repository.retain(proof.payload.coordinatorEndpointRef, source); } // CHANGE
        await prepareGardenEvidence(proof, anchor, { repository }); // CHANGE
    } // CHANGE
    function registration(entry) { // NEW
        if (entry?.genesis?.payload?.schema !== SYNC_PROTOCOL.community || entry.genesis.payload.contractRevision !== SYNC_PROTOCOL.contractRevision) throw Object.assign(new Error('Unsupported community contract; retained data requires explicit re-registration.'), { code: 'SYNC_CONTRACT_UNSUPPORTED' }); // CHANGE
        safeId(entry?.id); if (communityHash(entry.genesis) !== entry.genesisHash || entry.genesis.payload.communityId !== entry.id) throw new Error('Invalid community genesis identity.'); // NEW
        const initial = applyCommunityDecision(null, entry.genesis, entry.genesisHash, entry.initialEvidence || []), signer = communityCoordinator(entry); // CHANGE
        return { initial, coordinatorDeviceId: signer.deviceId, coordinatorPublicKey: signer.publicKey }; // NEW
    } // NEW
    async function load() { // NEW
        if (entries) return entries; const saved = await optional(registryFile); // NEW
        if (!saved) return entries = []; // NEW
        if (saved.payload?.kind !== 'community-coordinator-registry' || saved.payload.deviceId !== deviceId() || !Array.isArray(saved.payload.entries) || !verifyRecord(saved, keys().publicKey)) throw new Error('Invalid private community coordinator registry.'); // NEW
        entries = saved.payload.entries; return entries; // NEW
    } // NEW
    async function register(entry, expected) { // CHANGE
        await prepareRegistration(entry); registration(entry); const registry = await load(), previous = registry.find(candidate => candidate.id === entry.id); assertGeneration(expected); // CHANGE
        if (previous) { await prepareRegistration(previous); registration(previous); if (previous.genesisHash !== entry.genesisHash) throw new Error('Community trust anchor changed.'); return previous; } // CHANGE
        const captured = structuredClone(entry); await prepareRegistration(captured); registry.push(captured); // CHANGE
        try { await writeAtomic(registryFile, JSON.stringify(signRecord({ kind: 'community-coordinator-registry', deviceId: deviceId(), entries: registry }, keys().privateKey))); } catch (error) { registry.pop(); throw error; } assertGeneration(expected); // CHANGE
        return captured; // NEW
    } // NEW
    function instance(entry) { // NEW
        if (instances.has(entry.id)) return instances.get(entry.id); // NEW
        const pinned = registration(entry), directory = path.join(dataRoot, safeId(entry.id)), id = deviceId(), pair = keys(), expected = generation; // CHANGE
        const assertActive = () => { if (expected !== generation) throw Object.assign(new Error('Community coordination was canceled.'), { code: 'ABORT_ERR' }); }; // NEW
        const canvas = { protocolVersion: SYNC_PROTOCOL.community, shareId: entry.id, diagramId: entry.id, folderId: 'trellis-community-' + entry.id, folderPath: directory, coordinatorDeviceId: pinned.coordinatorDeviceId, coordinatorPublicKey: pinned.coordinatorPublicKey, members: [], genesis: entry.genesis }; // CHANGE
        const onPublish = async filenames => { const pending = proofPublications.get(entry.id), files = [...(pending || []), ...filenames]; await announceFiles(canvas, files); for (const filename of files) pending?.delete(filename); }; // CHANGE: publish one bounded dependency batch at the existing referring owner record. // NEW
        const peers = createPeerSubmissions({ canvas, deviceId: id, keys: pair, profile, writeAtomic, writeImmutable, assertActive, onPublish }); // CHANGE
        const store = createCommunityCurrentState({ communityId: entry.id, genesisHash: entry.genesisHash, coordinatorDeviceId: pinned.coordinatorDeviceId, coordinatorPublicKey: pinned.coordinatorPublicKey, deviceId: id, keys: pair, directory, profile, writeAtomic, writeImmutable, proofs: proofRepository(entry), capabilities, assertActive, beforeAccept: state => assertHosting(state, { kind: 'community', id: entry.id, anchor: entry.genesisHash }), canvas, peerCursors: peers.cursorSnapshot, inheritCursors: peers.inheritCursors, onPublish }); // CHANGE
        const controller = createCoordinatorController({ canvas, deviceId: id, keys: pair, store, writeAtomic, writeImmutable, capabilities, monotonic, candidatesFor: snapshot => communityCoordinatorCandidates(canvas, snapshot.state), handoffDevices: () => new Set(canvas.members.map(member => member.deviceId)), onPublish }); // CHANGE: readiness must prove availability before planned publication.
        const value = { entry, directory, canvas, store, peers, controller, initial: pinned.initial, generation, ready: false }; instances.set(entry.id, value); return value; // CHANGE
    } // NEW
    function setMembers(value, state) { // NEW
        value.canvas.members = communityDevices(state); // CHANGE: use the same binding rules for acceptance, portable evidence and succession.
    } // NEW
    async function read(value) { // NEW
        if (!value.ready && value.canvas.coordinatorDeviceId === deviceId()) { await value.store.initialize(value.entry.genesis, value.entry.initialEvidence || []); value.ready = true; } // NEW
        try { const snapshot = await value.store.read(); value.ready = true; if (value.memberPosition !== snapshot.hash) { setMembers(value, snapshot.state); value.memberPosition = snapshot.hash; } value.lastVerified = snapshot; return snapshot; } // CHANGE: unchanged checkpoint reads do not rederive every garden's device roster.
        catch (error) { // CHANGE
            if (!['ENOENT', 'PROOF_PENDING'].includes(error.code)) throw error; // NEW
            if (process.env.TRELLIS_MEMBERSHIP_TRACE === '1' && value.pendingAt !== (value.lastVerified?.sequence ?? -1)) { // NEW
                value.pendingAt = value.lastVerified?.sequence ?? -1;
                console.log('MEMBERSHIP '+JSON.stringify({phase:'directory-pending',time:Date.now(),revision:value.pendingAt,reason:error.code,
                    calls:error.stack?.split('\n').slice(1,6).map(line=>line.match(/([a-z-]+\.js:\d+):/)?.[1]||'-')}));
            }
            const previous = value.lastVerified || { state: value.initial, sequence: 0, hash: value.entry.genesisHash }; // NEW
            const state = { ...structuredClone(previous.state), evidence: new Map([...previous.state.evidence].map(([key, evidence]) => [key, cloneGardenEvidence(evidence)])) }; // NEW
            setMembers(value, state); return { ...previous, state, pending: true }; // CHANGE: out-of-order heads never replace the last verified position or authorize mutation.
 // CHANGE
 } // NEW: verified genesis can bootstrap transport, but cannot stand in for delivered current state.
    } // NEW
    async function refreshEvidence(value, snapshot) { // NEW
        const proofs = []; // NEW
        for (const garden of [...snapshot.state.gardens, ...(snapshot.state.detachments || [])]) { // CHANGE
            const proof = await optional(path.join(value.directory, 'current-v' + SYNC_PROTOCOL.community, 'evidence-heads', safeId(garden.anchor.shareId) + '.json')); if (!proof) continue; // NEW
            await preparePublishedEvidence(value.entry, proof, garden.anchor); verifyGardenEvidence(proof, garden.anchor); const prior = snapshot.state.evidence.get(garden.anchor.shareId); // CHANGE
            if (proof.payload.revision > (prior?.payload.revision || 0) || proof.payload.revision === prior?.payload.revision && communityHash(proof) > communityHash(prior)) proofs.push(proof); // NEW
        } // NEW
        if (!proofs.length) return snapshot; // NEW
        const hashes = proofs.map(communityHash).sort(), id = 'evidence-' + digest(canonical(hashes)); if (await value.store.receipt(id)) return snapshot; // NEW
        const record = signRecord({ schema: SYNC_PROTOCOL.community, communityId: value.entry.id, id, kind: 'evidence-refresh', clock: snapshot.state.clock + 1, parents: snapshot.state.heads, authorDeviceId: deviceId(), actorIdentityId: null, evidenceHashes: hashes, data: {} }, keys().privateKey); // CHANGE: device maintenance never borrows the creator's human identity.
        await value.store.accept(record, proofs); return read(value); // NEW
    } // NEW
    /** Journal commands share current directory acceptance, including cancellation and ownership fences. */ // NEW
    async function commitJournal(value, intent, expected = generation) { // NEW
        const before = await read(value); // NEW
        if (before.pending || before.state.archived || value.canvas.coordinatorDeviceId !== deviceId()) throw Object.assign(new Error('Waiting for the community coordinator.'), { code: 'JOURNAL_OFFLINE' }); // NEW
        const scope = { kind: 'community', id: value.entry.id, anchor: value.entry.genesisHash }, archive = createJournalArchive({ directory: path.join(value.directory, 'journals'), writeImmutable }); // NEW
        const prepared = await archive.prepare(before.state, intent, scope, communityJournalManagers(before.state)); // NEW
        if (!prepared.duplicate) { // NEW
            const record = signRecord({ schema: SYNC_PROTOCOL.community, id: 'journal-' + digest(canonical(intent)), kind: 'journal-record', communityId: value.entry.id, clock: before.state.clock + 1, parents: before.state.heads, authorDeviceId: deviceId(), actorIdentityId: null, evidenceHashes: [], data: {}, journalRecord: prepared }, keys().privateKey); // NEW
            assertGeneration(expected); // CHANGE
            try { await value.store.accept(record); } catch (error) { throw journalUncertain(error); } // CHANGE
        } // NEW
        try { return await read(value); } catch (error) { throw journalUncertain(error); } // CHANGE
    } // NEW
    /** Current member requests authorize only images named by accepted active garden evidence. */ // NEW
    async function retainImage(value, snapshot, image, budget = proofBudget()) { // NEW
        if (!image || !['full', 'thumbnail'].includes(image.slot)) throw proofError('INVALID_PROOF', 'Choose a project display image.'); // NEW
        const garden = snapshot.state.gardens.find(row => row.anchor.diagramId === image.diagramId), evidence = garden && snapshot.state.evidence.get(garden.anchor.shareId)?.payload, photo = evidence?.projectImages?.[image.slot]; // NEW
        if (!garden || evidence.binding?.communityId !== value.entry.id || evidence.binding.generation !== garden.bindingGeneration || evidence.projectImages?.version !== 2 || canonical(photo?.ref) !== canonical(image.ref)) throw proofError('PROOF_SCOPE', 'Image is outside the currently accepted garden display scope.'); // NEW
        const repository = value.store.proofRepository; // NEW
        try { return await repository.readImage(image.ref, budget); } catch (error) { if (error.code !== 'PROOF_PENDING') throw error; } // NEW
        const source = projectProofSource(garden.anchor.shareId); if (!source) return null; // NEW
        try { await repository.retain(image.ref, source, { budget, authorizeRoot: ref => canonical(ref) === canonical(photo.ref) }); return await repository.readImage(image.ref, budget); } catch (error) { if (error.code !== 'PROOF_PENDING') throw error; return null; } // NEW
    } // NEW
    async function serveImageRequests(value, snapshot) { // NEW
        const budget = proofBudget(), handled = value.assetResponses || (value.assetResponses = new Map()); // NEW: one shared byte/deadline budget and bounded request cache cover the whole maintenance step.
        const devices = communityDevices(snapshot.state), start = value.assetCursor || 0; value.assetCursor = (start + 8) % Math.max(1, devices.length); // NEW
        for (const device of devices.slice(start, start + 8)) { // NEW
            const request = await optional(path.join(value.directory, 'current-v' + SYNC_PROTOCOL.community, 'asset-requests', device.deviceId + '.json')), p = request?.payload; // NEW
            if (!p || p.schema !== SYNC_PROTOCOL.community || p.kind !== 'community-image-requests' || p.communityId !== value.entry.id || p.deviceId !== device.deviceId || p.identityId !== device.userId || !Array.isArray(p.images) || p.images.length > 30 || !verifyRecord(request, device.publicKey)) continue; // NEW
            for (const image of p.images) { // CHANGE
                if (typeof image?.nonce !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(image.nonce)) continue; const key = canonical([device.deviceId, image.ref?.hash]); if (handled.get(key) === image.nonce) continue; // NEW
                try { // NEW
                    const bytes = await retainImage(value, snapshot, image, budget); if (!bytes) continue; // CHANGE
                    await announceFiles(value.canvas, [path.join(value.store.proofRepository.directory, image.ref.scope.kind, image.ref.scope.id, 'image', image.ref.hash + '.bin')]); // CHANGE: a fresh authorized retry also republishes already-retained image bytes.
                    handled.delete(key); handled.set(key, image.nonce); if (handled.size > 512) handled.delete(handled.keys().next().value); // NEW: delivered requests do not decode and reannounce media on every maintenance pass.
                } catch (error) { if (['REPLAY_LIMIT', 'REPLAY_TIMEOUT'].includes(error.code)) return; if (!['PROOF_SCOPE', 'INVALID_PROOF', 'PROOF_HASH'].includes(error.code)) throw error; } // CHANGE: missing/invalid media and a completed bounded step do not block directory acceptance.
            } // CHANGE
        } // NEW
    } // NEW
    async function image(value, input) { // NEW
        const snapshot = await read(value); if (snapshot.pending || snapshot.state.archived || !snapshot.state.members.has(input.identityId) || !value.canvas.members.some(member => member.deviceId === deviceId() && member.userId === input.identityId)) throw proofError('PROOF_SCOPE', 'Current community membership is required to read this display asset.'); // NEW
        const bytes = await retainImage(value, snapshot, input); // NEW
        if (bytes) { const garden = snapshot.state.gardens.find(row => row.anchor.diagramId === input.diagramId), photo = snapshot.state.evidence.get(garden.anchor.shareId).payload.projectImages[input.slot]; if (bytes.mime !== photo.mimeType || bytes.width !== photo.width || bytes.height !== photo.height) throw proofError('INVALID_PROOF', 'Display image bytes differ from their signed dimensions.'); return { mimeType: bytes.mime, dataUrl: 'data:' + bytes.mime + ';base64,' + bytes.bytes.toString('base64') }; } // NEW
        // A polling reader must leave the signed file stable long enough to replicate.
        // Only reuse a request we published in this session, after the same scope and
        // membership checks above. A later retry gets a new nonce to wake the publisher.
        const filename = path.join(value.directory, 'current-v' + SYNC_PROTOCOL.community, 'asset-requests', safeId(deviceId()) + '.json');
        const existing = await optional(filename);
        const previous = existing && verifyRecord(existing, keys().publicKey) && existing.payload.identityId === input.identityId ? existing.payload.images || [] : [];
        const pending = value.pendingImages || (value.pendingImages = new Map());
        const prior = pending.get(input.ref.hash);
        if (prior && monotonic() - prior.sentAt < 10000 && previous.some(image =>
            image.nonce === prior.nonce && image.diagramId === input.diagramId && image.slot === input.slot && canonical(image.ref) === canonical(input.ref))) {
            return { pending: true, ref: input.ref };
        }
        const nonce = makeId();
        const images = [...previous.filter(image => image.ref.hash !== input.ref.hash), { diagramId: input.diagramId, slot: input.slot, ref: input.ref, nonce }].slice(-30);
        const request = signRecord({ schema: SYNC_PROTOCOL.community, kind: 'community-image-requests', communityId: value.entry.id, deviceId: deviceId(), identityId: input.identityId, images }, keys().privateKey);
        await writeAtomic(filename, canonical(request));
        await announceFiles(value.canvas, [filename]);
        pending.delete(input.ref.hash);
        pending.set(input.ref.hash, { nonce, sentAt: monotonic() });
        if (pending.size > 30) pending.delete(pending.keys().next().value);
        return { pending: true, ref: input.ref };
    } // NEW
    /** Each directory reuses the durable device uptime journal and exact known signed slots. */ // NEW
    let serviceUptime; // NEW
    async function maintainUptime(value, snapshot) { // NEW
        if (!snapshot.state.coordination || snapshot.pending) return; // NEW
        serviceUptime ||= createCoordinationUptime({ profile: path.join(profile, 'community-uptime'), deviceId: deviceId(), keys: keys(), writeAtomic });
        await serviceUptime.tick(true); // NEW: sample between five-minute publications so scheduler gaps cannot become fabricated downtime. // NEW
        const folder = path.join(value.directory, '.trellis', 'collaboration-v' + SYNC_PROTOCOL.community, 'coordination', 'uptime'); // NEW
        if (!value.uptimeAt || Date.now() - value.uptimeAt >= 300000) { const report = await serviceUptime.report(value.canvas), filename = path.join(folder, safeId(deviceId()) + '.json'); await writeAtomic(filename, JSON.stringify(report)); await announceFiles(value.canvas, [filename]); value.uptimeAt = Date.now(); } // NEW
        if (value.canvas.coordinatorDeviceId !== deviceId()) return;
        const candidates = communityCoordinatorCandidates(value.canvas, snapshot.state);
        // On restart the local head can still name us after a hosted takeover.
        // Keep sampling, but don't advance that head with telemetry before the
        // replica answers a fresh signed challenge for the incumbent epoch.
        const backup = candidates.find(candidate => candidate.source === 'hosted' && candidate.deviceId !== deviceId());
        if (backup && !value.controller.readyDevices().includes(backup.deviceId)) return;
        let accepted = 0;
        for (const candidate of candidates) {
            if (accepted >= 10) break; const report = await optional(path.join(folder, safeId(candidate.deviceId) + '.json')); // NEW
            if (!report || report.payload?.sequence <= snapshot.state.coordination.reports?.[candidate.deviceId]?.payload.sequence) continue; // NEW
            const current = await read(value), record = signRecord({ schema: SYNC_PROTOCOL.community, id: 'uptime-' + digest(canonical(report)), kind: 'coordination', communityId: value.entry.id, clock: current.state.clock + 1, parents: current.state.heads, authorDeviceId: deviceId(), actorIdentityId: null, evidenceHashes: [], data: { operation: 'report', at: Date.now(), report } }, keys().privateKey); // NEW
            try { await value.store.validate(record); } catch (error) { onDiagnostic(error, { communityId: value.entry.id }); continue; } // NEW
            await value.store.accept(record); accepted++; // NEW
        } // NEW
    } // NEW
    async function refreshOne(value) { // NEW
        let snapshot = await read(value); if (snapshot.pending) return snapshot; await maintainUptime(value, snapshot); snapshot = await read(value); await serveImageRequests(value, snapshot); // CHANGE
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
            if (p.record?.payload?.data?.evidence) await preparePublishedEvidence(value.entry, p.record.payload.data.evidence, p.record.payload.data.anchor); // NEW
            for (const proof of p.evidence || []) { const garden = current.state.gardens.find(row => row.anchor.shareId === proof.payload?.descriptor?.shareId); if (garden) await preparePublishedEvidence(value.entry, proof, garden.anchor); } // NEW
            try { await value.store.validate(p.record, p.evidence || []); } catch (error) { return { status: /changed while/.test(error.message) ? 'conflict' : 'rejected', code: 'COMMUNITY_REJECTED', reason: error.message }; } // NEW
            await value.store.accept(p.record, p.evidence || []); return { status: 'accepted' }; // NEW: I/O errors leave the slot pending.
        }, { includeLocal: true }); // CHANGE: Exchange uses the existing local-stream option for durable terminal outcomes.
        let current = await read(value); // CHANGE
        const directory = path.join(value.directory, 'journals'), scope = { kind: 'community', id: value.entry.id, anchor: value.entry.genesisHash }; // NEW
        if (!current.state.archived) { // NEW
            const after = await acceptJournalRequests({ directory, scope, state: current.state, managers: communityJournalManagers(current.state), coordinator: { publicKey: value.canvas.coordinatorPublicKey }, available: () => value.canvas.coordinatorDeviceId === deviceId(), sign: async fields => signRecord({ ...fields, authorDeviceId: deviceId() }, keys().privateKey), write: (filename, record) => writeAtomic(filename, canonical(record)), commit: intent => commitJournal(value, intent) }); // NEW
            if (after.journalRoot !== current.state.journalRoot) current = await read(value); // NEW
        } // NEW
        if (capabilities.backup && prepareBackup && !hostedScope) for (const garden of current.state.gardens) { // CHANGE
            const proof = current.state.evidence.get(garden.anchor.shareId), approval = proof?.payload.backupApproval, p = approval?.payload; // CHANGE
            if (p?.automatic !== true || p.enabled !== true || p.communityId !== value.entry.id || p.generation !== value.entry.genesisHash || p.bindingGeneration !== garden.bindingGeneration) continue; // CHANGE
            try { // CHANGE
                verifyGardenEvidence(proof, garden.anchor); // CHANGE
                let consent = await acceptBackup(value, approval, true); // CHANGE: signed participation is established before initial replication.
                const key = value.entry.id + ':' + garden.anchor.shareId; // NEW
                if (!backupTasks.has(key)) { // NEW
                    const expected = generation, communityProof = await value.store.exportEvidence({ shareId: garden.anchor.shareId, diagramId: garden.anchor.diagramId }), role = canonical([value.canvas.coordinatorDeviceId, value.canvas.coordinatorPublicKey, value.canvas.coordinatorEpoch]); // NEW
                    const assertActive = () => assertGeneration(expected); // NEW
                    const task = Promise.resolve().then(() => prepareBackup({ entry: value.entry, approval, consent, communityProof, descriptor: proof.payload.descriptor, assertActive })).then(prepared => run(async () => { // NEW
                        assertActive(); if (role !== canonical([value.canvas.coordinatorDeviceId, value.canvas.coordinatorPublicKey, value.canvas.coordinatorEpoch]) || value.canvas.coordinatorDeviceId !== deviceId()) return; const latest = await read(value), currentGarden = latest.state.gardens.find(row => row.anchor.shareId === garden.anchor.shareId), currentApproval = latest.state.evidence.get(garden.anchor.shareId)?.payload.backupApproval; // NEW
                        if (currentGarden?.bindingGeneration === garden.bindingGeneration && canonical(currentApproval) === canonical(approval) && typeof prepared?.ready === 'boolean') await acceptBackup(value, approval, true, prepared.ready); // NEW
                    })).catch(error => { if (expected === generation) { value.backupError = error.message; try { onDiagnostic(error, { communityId: value.entry.id, shareId: garden.anchor.shareId }); } catch (_) { /* Diagnostics cannot alter accepted backup state. */ } } }).finally(() => { if (backupTasks.get(key) === task) backupTasks.delete(key); }); backupTasks.set(key, task); // NEW
                } // NEW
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
        if (record !== previous) await writeAtomic(filename, JSON.stringify(record)); // NEW: unchanged readiness cannot keep resetting transport's filesystem watcher.
        const publication = path.join(value.directory, 'current-v' + SYNC_PROTOCOL.community, 'backup-consents', hash + '.json'); if (canonical(await optional(publication)) !== canonical(record)) await writeAtomic(publication, JSON.stringify(record)); // CHANGE
        await announceFiles(value.canvas, [publication]); // NEW: signed readiness uses the existing exact-path retry queue even when no document head changes.
        return record; // CHANGE
    } // CHANGE

    /** A point contact read follows only the endpoint named by the selected signed source garden. */ // NEW
    async function projectEndpoint(value, input) { // NEW
        const proof = input.proof || await value.store.exportEvidence({ diagramId: input.diagramId, identityIds: [input.identityId] }), selected = await readCommunityProof(proof, value.entry, { repository: value.store.proofRepository }); // NEW
        if (!selected.has('members', input.identityId)) throw proofError('PROOF_SCOPE', 'Current community membership is required for source contacts.'); const garden = selected.require('gardens', input.diagramId), source = selected.require('evidence', garden.anchor.shareId), ref = source.payload.coordinatorEndpointRef; // NEW
        if (!ref || ref.scope?.kind !== 'project' || ref.scope.id !== garden.anchor.shareId || ref.kind !== 'record') throw proofError('PROOF_PENDING', 'The selected coordinator contact is still arriving.'); // NEW
        let record; try { record = (await value.store.proofRepository.readRecord(ref)).value; } catch (error) { if (error.code !== 'PROOF_PENDING') throw error; const origin = projectProofSource(garden.anchor.shareId); if (!origin) throw error; await value.store.proofRepository.retain(ref, origin); record = (await value.store.proofRepository.readRecord(ref)).value; } // NEW
        const authority = projectAuthorityRecord(source.payload.coordination).payload, p = record?.payload; if (p?.kind !== 'community-endpoint' || p.schema !== SYNC_PROTOCOL.community || p.deviceId !== authority.deviceId || p.publicKey !== source.payload.descriptor.coordinatorPublicKey || !verifyRecord(record, p.publicKey)) throw proofError('INVALID_PROOF', 'Coordinator contact differs from its pinned project role.'); return record; // NEW
    } // NEW
    /** Bind authorization to an explicit selection, the pinned role, its accepted position and its immutable evidence root. */ // NEW
    async function authorizeProof(value, selection, authorization) { // NEW
        const repository = value.store.proofRepository, entry = value.entry, intent = authorization?.intent || { selection: selection || {} }; // NEW
        return repository.run(async () => { // NEW
            if (selection && canonical(intent) !== canonical({ selection })) throw proofError('INVALID_PROOF', 'Audit selection differs from the recorded authorization intent.'); // NEW
            const auditKey = authorization && { kind: 'community-proof-audit', scope: repository.scope, authorizationHash: digest(canonical(authorization)) }, priorAudit = auditKey && await repository.verification.load(auditKey); // NEW
            if (priorAudit?.status === 'invalid') return { status: 'invalid', code: priorAudit.code || 'PROOF_CONTRADICTION', reason: 'The recorded contradiction requires explicit review; original diagnostics are retained.' }; // NEW: retries cannot silently replace a contradiction with a later successful read.
            const currentRoot = () => value.store.exportEvidence(intent.selection), root = authorization?.evidenceRoot || await currentRoot(), initial = authorization ? null : await readCommunityProof(root, entry, { repository, roleOnly: true }); // NEW
            async function sources({ sources, evidenceRoot, position }) { // NEW
                if (sources.length !== 1 || canonical(sources[0]) !== canonical(evidenceRoot)) throw proofError('INVALID_PROOF', 'Directory authorization changed its original source roots.'); // NEW
                const checked = await readCommunityProof(evidenceRoot, entry, { repository }); if (canonical(checked.position) !== canonical(position)) throw proofError('PROOF_CONTRADICTION', 'Directory source differs from its accepted authorization position.'); return { summary: { proof: evidenceRoot } }; // NEW
            } // NEW
            const authority = createProofAuthority({ scope: repository.scope, requesterDeviceId: deviceId(), readEvidenceRoot: currentRoot, readPosition: async () => { const p = (await value.store.proofHead()).head.payload; return { epoch: p.epoch, sequence: p.sequence, hash: p.hash }; }, verifyRole: async position => { const checked = await readCommunityProof(await currentRoot(), entry, { repository, roleOnly: true }); if (canonical(checked.position) !== canonical(position)) throw proofError('PROOF_POSITION_CHANGED', 'Directory role changed before authorization.'); return checked.role; }, verifyHistoricalRole: async position => { const historical = await readCommunityProof(root, entry, { repository, roleOnly: true }); if (canonical(historical.position) !== canonical(position)) throw proofError('PROOF_CONTRADICTION', 'Recorded directory role position changed.'); return historical.role; }, verifySources: sources, monotonic }); // NEW
            const result = authorization ? await authority.audit(authorization) : await authority.authorize({ operation: 'community-facts', intent, fetchSummary: (request, options) => { if (value.canvas.coordinatorDeviceId !== deviceId() && !new Set(availableDevices()).has(value.canvas.coordinatorDeviceId)) throw proofError('COORDINATOR_UNAVAILABLE', 'The directory coordinator transport is unavailable.'); return value.controller.requestProofSummary(request, intent, options); }, fallback: { sources: [root], evidenceRoot: root, position: initial.position } }); // NEW
            if (result.authorization) result.authorization = { ...result.authorization, intent }; // NEW: every direct consumer retains the exact signed intent context.
            if (authorization) await repository.verification.save(auditKey, { status: result.status, code: result.code || null, authorization }); // NEW: diagnostics do not rewrite any original accepted action or source.
            return { ...result, ...(result.summary ? { proof: result.summary.proof } : {}) }; // NEW
        }); // NEW
    } // NEW
    /** Authorize from selected membership and role facts, then authenticate one metadata page without reading garden source records. */ // NEW
    async function directoryPage(value, input) { // NEW
        if (!input.proof && !value.ready && value.canvas.coordinatorDeviceId === deviceId()) { await value.store.initialize(value.entry.genesis, value.entry.initialEvidence || []); value.ready = true; } // CHANGE
        return value.store.proofRepository.run(async () => { // NEW
            const proof = input.proof || await value.store.exportEvidence({ identityIds: input.identityId ? [input.identityId] : [] }), selected = await readCommunityProof(proof, value.entry, { repository: value.store.proofRepository }); // NEW
            const field = input.field || 'gardenSummaries'; if (!['gardenSummaries', 'exchangeListings', 'exchangeReferences', 'members', 'admissions', 'backupOffers'].includes(field)) throw proofError('PROOF_SCOPE', 'This directory collection is not public browsing metadata.'); const collection = selected.snapshot.payload.state.collections[field]; if (!collection) throw proofError('SYNC_CONTRACT_UNSUPPORTED', 'This directory does not implement authenticated display metadata.'); // NEW
            if (input.proof && !input.lastKnown) { const latest = await value.store.proofHead(), state = latest.snapshot.value.payload.state; if (latest.head.payload.epoch !== selected.position.epoch || canonical(state.collections[field]?.root) !== canonical(collection.root) || ['members', 'administrators'].some(name => canonical(state.collections[name]?.root) !== canonical(selected.snapshot.payload.state.collections[name]?.root)) || state.metadata.archived !== selected.facts.metadata.archived) throw proofError('PROOF_ROOT_CHANGED', 'Directory state or authorization changed. Restart pagination.'); } // NEW: a cursor never preserves access after revocation or succession.
            const result = { proof, root: collection.root, count: collection.count, position: selected.position, coordinator: { deviceId: selected.role.deviceId, publicKey: selected.role.publicKey }, metadata: selected.facts.metadata, member: !!input.identityId && selected.has('members', input.identityId), canAdminister: !!input.identityId && selected.has('administrators', input.identityId) }; // NEW
            if (input.operation === 'directoryHead' && !input.lastKnown) await value.store.proofRepository.verification.save({ kind: 'community-directory-last-head', scope: value.store.proofRepository.scope, identityId: input.identityId }, { proof }); // NEW
            if (!result.member || result.metadata.archived || input.operation === 'directoryHead') return { ...result, lastKnown: !!input.lastKnown }; // NEW
            if (['members', 'admissions'].includes(field) && !result.canAdminister) throw proofError('PROOF_SCOPE', 'Community administration is required.'); // NEW
            const page = input.proof ? { snapshot: { value: selected.snapshot }, page: await (await import('./trellis-community-proof-index.js')).createCommunityProofIndex(value.store.proofRepository).page(selected.snapshot.payload.state, field, { cursor: input.cursor || null, limit: 30 }) } : await value.store.proofPage(field, { cursor: input.cursor || null, limit: 30 }); // NEW
            if (canonical(page.snapshot.value.payload.state.collections[field]) !== canonical(collection)) throw proofError('PROOF_ROOT_CHANGED', 'Directory metadata changed. Restart pagination.'); // NEW
            await verifyProofDirectoryPage(page.page, collection.root, value.store.proofRepository.scope); // NEW
            for (let index = 0; index < page.page.entries.length; index++) { const entry = page.page.entries[index], record = page.page.records[index], raw = canonical(record); if (digest(raw) !== entry.ref.hash || Buffer.byteLength(raw) !== entry.ref.bytes || record.value?.field !== field || record.value.key !== entry.key || record.dependencies.length) throw proofError('INVALID_PROOF', 'Directory summary differs from its authenticated page.'); } // NEW
            const rows = []; if (field === 'members') { const index = (await import('./trellis-community-proof-index.js')).createCommunityProofIndex(value.store.proofRepository); for (const record of page.page.records) { const identityId = record.value.value, admin = await index.fact(selected.snapshot.payload.state, 'administrators', identityId); rows.push({ identityId, administrator: !!admin.record }); } } // NEW
            return { ...result, page: page.page, rows }; // NEW
        }); // NEW
    } // NEW
    async function current(input, expected) { // CHANGE
        requireCapability(); const entry = await register(input.entry, expected); if (input.operation === 'registration') return entry; const value = instance(entry); // CHANGE
        if (input.operation === 'journalContext' || input.operation === 'journalCommit') { // NEW
            let snapshot = await read(value); // NEW
            const scope = { kind: 'community', id: entry.id, anchor: entry.genesisHash }, directory = path.join(value.directory, 'journals'); // NEW
            if (input.operation === 'journalCommit') snapshot = await commitJournal(value, input.intent, expected); // CHANGE
            return { scope, directory, endpointDirectory: path.join(value.directory, 'member-messages', 'endpoints'), members: memberPrincipals(snapshot.state, value.canvas, 'community'), managers: communityJournalManagers(snapshot.state), state: snapshot.state, owner: value.canvas.coordinatorDeviceId === deviceId(), coordinator: { deviceId: value.canvas.coordinatorDeviceId, publicKey: value.canvas.coordinatorPublicKey }, available: !snapshot.pending && !snapshot.state.archived }; // NEW
        } // NEW
        if (input.operation === 'memberAdmission') { // NEW: a coordinator relays the signed request without assuming a personal administrator identity.
            const { request } = input, id = 'membership-' + digest(canonical(request));
            const leaving = request.payload.kind === 'community-departure'; // NEW
            const kind = leaving ? 'member-leave' : request.payload.purpose === 'device-refresh' ? 'member-refresh' : 'member-request'; // CHANGE
            let snapshot = await read(value);
            if (snapshot.pending || snapshot.state.archived || value.canvas.coordinatorDeviceId !== deviceId())
                throw Object.assign(Error('Community authority unavailable.'), { code: 'COMMUNITY_PENDING' });
            const accepted = await value.store.receipt(id);
            if (accepted && canonical(accepted.record.payload.data.request) !== canonical(request)) throw Error('Membership request differs from its receipt.');
            if (!accepted) {
                const record = signRecord({ schema: SYNC_PROTOCOL.community, contractRevision: SYNC_PROTOCOL.contractRevision,
                    id, kind, communityId: entry.id, clock: snapshot.state.clock + 1, parents: snapshot.state.heads, // CHANGE
                    authorDeviceId: deviceId(), actorIdentityId: null, evidenceHashes: [], data: { at: request.payload.at || 0, request, ...(leaving ? { identityId: request.payload.identityId } : {}) } }, keys().privateKey); // CHANGE
                assertGeneration(expected);
                await value.store.accept(record);
                snapshot = await read(value);
            }
            const receipt = accepted || await value.store.receipt(id); // CHANGE
            if (leaving) { // NEW: a lost response must never cause a second departure after reinstatement.
                if (receipt?.record.payload.kind !== kind) throw Object.assign(Error('Waiting for the departure receipt.'), { code: 'COMMUNITY_PENDING' });
                return { state: 'left', entry };
            }
            return { state: communityAdmissionResult(snapshot.state, request, receipt), entry };
        }
        if (input.operation === 'offerInquiry') { // NEW: serialize requester and publisher decisions at the authoritative directory head.
            const snapshot = await read(value);
            if (snapshot.pending || snapshot.state.archived || value.canvas.coordinatorDeviceId !== deviceId())
                throw Object.assign(Error('Waiting for current offer authority.'), { code: 'COMMUNITY_PENDING' });
            const result = decideInquiry(snapshot.state, entry.genesisHash, input.inquiry);
            if (!result.duplicate) {
                const record = signRecord({ schema: SYNC_PROTOCOL.community, kind: 'offer-inquiry-record',
                    id: 'inquiry-' + result.receipt.hash, communityId: entry.id, clock: snapshot.state.clock + 1,
                    parents: snapshot.state.heads, actorIdentityId: null, authorDeviceId: deviceId(), evidenceHashes: [], data: {},
                    inquiry: input.inquiry }, keys().privateKey);
                assertGeneration(expected); await value.store.accept(record);
            }
            return result.receipt;
        }
        if (input.operation === 'memberContext' || input.operation === 'memberCommit') { // NEW: internal-only chat source interface.
            let snapshot = await read(value);
            const group = { kind: 'community', id: entry.id, anchor: entry.genesisHash }, directory = path.join(value.directory, 'member-messages');
            const members = memberPrincipals(snapshot.state, value.canvas, 'community');
            if (input.operation === 'memberCommit') {
                if (snapshot.pending || snapshot.state.archived || value.canvas.coordinatorDeviceId !== deviceId()) throw Object.assign(new Error('The community coordinator is unavailable.'), { code: 'MEMBER_OFFLINE' }); // CHANGE
                const scope = input.inquiryId ? inquiryScope(snapshot.state, entry.genesisHash, input.inquiryId, directory) : { state: snapshot.state, directory, group, members }; // CHANGE
                const archive = createMemberMessageArchive({ directory: scope.directory, writeImmutable }); // CHANGE
                const prepared = await archive.prepare(scope.state, input.intent, scope.group, scope.members, Date.now()); // CHANGE
                if (!prepared.duplicate) {
                    const record = signRecord({ schema: SYNC_PROTOCOL.community, id: 'member-delivery-' + digest(canonical(input.intent)), kind: 'member-message-record', communityId: entry.id, clock: snapshot.state.clock + 1, parents: snapshot.state.heads, authorDeviceId: deviceId(), actorIdentityId: null, evidenceHashes: [], data: {}, memberMessage: prepared, ...(input.inquiryId ? { inquiryId: input.inquiryId } : {}) }, keys().privateKey); // CHANGE
                    assertGeneration(expected); await value.store.accept(record); snapshot = await read(value);
                }
            }
            return { group, directory, members, state: snapshot.state, owner: value.canvas.coordinatorDeviceId === deviceId(), coordinator: { deviceId: value.canvas.coordinatorDeviceId, publicKey: value.canvas.coordinatorPublicKey }, available: !snapshot.pending && !snapshot.state.archived };
        } // NEW
        if (input.operation === 'endpoint') return projectEndpoint(value, input); // NEW
        if (input.operation === 'directoryLast') { const saved = await value.store.proofRepository.verification.load({ kind: 'community-directory-last-head', scope: value.store.proofRepository.scope, identityId: input.identityId }); if (!saved) throw proofError('PROOF_PENDING', 'No previously verified directory is available.'); return directoryPage(value, { ...input, operation: 'directoryHead', proof: saved.proof, lastKnown: true }); } // NEW
        if (['directoryHead', 'directoryPage', 'collectionPage'].includes(input.operation)) return directoryPage(value, input); // NEW
        if (input.operation === 'image') return image(value, input); // NEW
        if (input.operation === 'authorizedProof' || input.operation === 'auditProof') { if (input.operation === 'authorizedProof' && !value.ready) { await read(value); } return authorizeProof(value, input.selection, input.authorization); } // NEW
        if (input.operation === 'availability') { // NEW: fresh signed coordinator health, rather than roster presence, gates online Exchange actions.
            const snapshot = await read(value), coordination = snapshot.pending ? { available: false, reason: 'Waiting for current community state.' } : await value.controller.tick(new Set(availableDevices())); // NEW
            assertGeneration(expected); return { online: coordination.available === true, coordinatorDeviceId: value.canvas.coordinatorDeviceId, reason: coordination.available ? '' : coordination.reason || 'The community coordinator is unavailable.' }; // NEW
        } // NEW
        if (input.operation === 'coordinationStatus') { // NEW
            const snapshot = await read(value), candidates = communityCoordinatorCandidates(value.canvas, snapshot.state), ready = new Set(value.controller.readyDevices()); // NEW
            return { coordinatorDeviceId: value.canvas.coordinatorDeviceId, candidates: candidates.map(candidate => ({ deviceId: candidate.deviceId, source: candidate.source || 'project', ready: ready.has(candidate.deviceId), uptime: candidate.uptime || null })) }; // NEW
        } // NEW
        if (input.operation === 'evidence') { // NEW
            const snapshot = await read(value), garden = [...snapshot.state.gardens, ...(snapshot.state.detachments || [])].find(garden => garden.anchor.shareId === input.proof?.payload?.descriptor?.shareId); if (!garden) throw new Error('Evidence belongs to an unassociated garden.'); // CHANGE
            await preparePublishedEvidence(entry, input.proof, garden.anchor); verifyGardenEvidence(input.proof, garden.anchor); assertGeneration(expected); await writeAtomic(path.join(value.directory, 'current-v' + SYNC_PROTOCOL.community, 'evidence-heads', safeId(garden.anchor.shareId) + '.json'), JSON.stringify(input.proof)); assertGeneration(expected); return { ok: true }; // CHANGE
        } // NEW
        if (input.operation === 'receipt') { const snapshot = await read(value), receipt = await value.store.receipt(input.id); return !snapshot.pending && receipt && receipt.sequence <= snapshot.sequence ? receipt : null; } // CHANGE
        if (input.operation === 'submission') { await read(value); return (await value.peers.page({ id: safeId(input.id) })).entries[0] || null; } // NEW: exact private lookup includes durable rejection and conflict outcomes, not just accepted receipts.
        if (input.operation === 'proofFacts') return value.store.proofFacts(input.selection); // NEW
        if (input.operation === 'proof' || input.operation === 'proofPage') { // CHANGE
            if (!value.ready && value.canvas.coordinatorDeviceId === deviceId()) { await value.store.initialize(value.entry.genesis, value.entry.initialEvidence || []); value.ready = true; } // NEW
            const result = input.operation === 'proof' ? await value.store.exportEvidence(input.selection) : await value.store.proofPage(input.field, input.options); const pending = proofPublications.get(value.entry.id); if (pending?.size) { const files = [...pending]; await announceFiles(value.canvas, files); for (const filename of files) pending.delete(filename); } return result; // CHANGE // NEW
        } // NEW
        if (input.operation === 'backupConsent') {
            if (hostedScope) throw new Error('Hosted community participation does not authorize project replication.'); // NEW // CHANGE: only the current eligible directory device can opt in or withdraw.
            const snapshot = await read(value), approval = input.approval?.payload; // CHANGE
            if (approval?.automatic === true && input.enabled === false && snapshot.state.gardens.some(garden => garden.anchor.shareId === approval.shareId && garden.bindingGeneration === approval.bindingGeneration)) throw new Error('Community backup is automatic for admitted projects. Remove the project from the community to end backup authority.'); // CHANGE
            if (!capabilities.backup || value.canvas.coordinatorDeviceId !== deviceId() || !communityCoordinatorCandidates(value.canvas, snapshot.state).some(candidate => candidate.deviceId === deviceId()) || approval?.communityId !== entry.id || approval.generation !== entry.genesisHash || approval.role !== 'community-coordinator' || approval.enabled !== true || typeof input.enabled !== 'boolean') throw new Error('Current community-coordinator consent is required.'); // CHANGE
            return { consent: await acceptBackup(value, input.approval, input.enabled), communityProof: await value.store.exportEvidence({ shareId: approval.shareId, diagramId: approval.diagramId }) }; // CHANGE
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
        const source = input.record.payload.data; if (source?.evidence && source.anchor) await preparePublishedEvidence(entry, source.evidence, source.anchor); // NEW
        for (const proof of input.evidence || []) { const garden = [...snapshot.state.gardens, ...(snapshot.state.detachments || [])].find(row => row.anchor.shareId === proof?.payload?.descriptor?.shareId); if (garden) await preparePublishedEvidence(entry, proof, garden.anchor); } // NEW
        if (value.canvas.coordinatorDeviceId === deviceId() && !['exchange-listing', 'exchange-agreement'].includes(input.record.payload.kind)) return value.store.accept(input.record, input.evidence || []); // CHANGE
        const p = input.record.payload, wrapperUser = ['exchange-agreement', 'exchange-listing'].includes(p.kind) && p.actorIdentityId === null ? value.canvas.members.find(member => member.deviceId === deviceId())?.userId : p.actorIdentityId, wrapper = signRecord({ schema: SYNC_PROTOCOL.community, shareId: entry.id, diagramId: entry.id, id: p.id, deviceId: deviceId(), userId: wrapperUser, sessionId: 'community', kind: 'community', at: 0, record: input.record, evidence: input.evidence || [] }, keys().privateKey); // NEW
        const submission = await value.peers.enqueue(wrapper), deadline = performance.now() + 30000; // NEW
        if (value.canvas.coordinatorDeviceId === deviceId()) await refreshOne(value); // NEW: local Exchange submissions use the same durable outcomes and immutable IDs as peer delivery.
        while (performance.now() < deadline) { // NEW
            if (value.generation !== generation) throw Object.assign(new Error('Community submission was canceled; its signed intent is preserved.'), { code: 'ABORT_ERR' }); // NEW
            const outcome = await value.peers.outcome(submission); if (outcome && outcome.status !== 'accepted') throw Object.assign(new Error(outcome.reason || 'Community proposal rejected.'), { code: outcome.code }); // NEW
            try { const snapshot = await read(value), receipt = snapshot.pending ? null : await value.store.receipt(p.id); if (receipt && receipt.sequence <= snapshot.sequence) return receipt; } // CHANGE
            catch (error) { if (!['ENOENT', 'PROOF_PENDING'].includes(error.code)) throw error; } // NEW: an arriving receipt path preserves the original submission until its existing deadline.
            await new Promise(resolve => setTimeout(resolve, 100)); // NEW
        } // NEW
        throw Object.assign(new Error('Community command remains preserved and awaits coordinator acceptance.'), { code: 'COMMUNITY_PENDING' }); // NEW
    } // NEW
    /** Only current directory heads are inspected; lifetime journal files never drive private channel discovery. */ // NEW
    async function exchangeReferences(expected) { // CHANGE
        if (!capabilities.communities) return []; const directories = []; // NEW
        for (const entry of await load()) { // NEW
            assertGeneration(expected); try { await prepareRegistration(entry); registration(entry); } catch (error) { if (error.code === 'SYNC_CONTRACT_UNSUPPORTED') continue; throw error; } // NEW
            const value = instance(entry); if (SYNC_PROTOCOL.community < 3) { const snapshot = await read(value); if (!snapshot.pending && !snapshot.state.archived) directories.push({ entry, proof: await value.store.exportEvidence(), references: Object.values(snapshot.state.exchangeReferences || {}), directory: value.directory }); continue; } // NEW
            const proof = await value.store.exportEvidence(), selected = await readCommunityProof(proof, entry, { repository: value.store.proofRepository }); if (selected.facts.metadata.archived) continue; // NEW
            const root = selected.snapshot.payload.state.collections.exchangeReferences.root, key = { kind: 'community-reference-discovery', scope: value.store.proofRepository.scope }; // NEW
            const saved = await value.store.proofRepository.verification.load(key), cursor = canonical(saved?.root || null) === canonical(root) ? saved.cursor : null; // NEW
            const page = await value.store.proofPage('exchangeReferences', { cursor, limit: 30 }); // NEW
            await value.store.proofRepository.verification.save(key, { root, cursor: page.page.next }); // NEW
            directories.push({ entry, proof, references: page.page.records.map(record => record.value.value), directory: value.directory }); // NEW
        } // NEW
        return directories; // NEW
    } // CHANGE
    /** Immutable reads must not reenter the community mutation queue from automatic backup preparation. */ // NEW
    async function readProof(entry, ref, { authorization, budget = proofBudget() } = {}) { // NEW
        await prepareRegistration(entry); registration(entry); const value = instance(entry), repository = value.store.proofRepository; // CHANGE
        return repository.run(() => readCommunityProof(ref, entry, { repository, authorization, budget })); // NEW
    } // NEW
    async function retainProof(entry, ref, destination, authorization, sources = []) { // NEW
        const budget = proofBudget(), verified = await readProof(entry, ref, { authorization, budget }), source = instance(entry).store.proofRepository; // NEW
        await destination.retainProof(ref, source, [...verified.requiredOrigins, { proof: verified, entry }], budget); // CHANGE: the receiving project's existing queue owns retention, cancellation and lifecycle fencing.
        if (!Array.isArray(sources) || sources.length > 100) throw proofError('INPUT_LIMIT', 'Private bootstrap source selection exceeds its limit.'); // NEW
        const origins = sources.map(item => ({ scope: { kind: 'project', id: safeId(item.anchor?.shareId) } })); // NEW
        for (const dependency of proofInputReferences(sources)) { // NEW
            if (dependency.kind !== 'record' || !origins.some(origin => canonical(origin.scope) === canonical(dependency.scope))) throw proofError('PROOF_SCOPE', 'Private bootstrap evidence belongs to an unrelated source.'); // NEW
            await destination.retainProof(dependency, source, origins, budget); // NEW: resolve original ciphertext-bound roles only from this authorized community replica.
        } // NEW
        return verified; // NEW
    } // NEW
    /** Native callers supply a real authorized source repository; no path or hash grants access to a sibling project. */ // NEW
    async function stageRegistration(entry, source) { // NEW
        if (entry?.genesis?.payload?.schema !== SYNC_PROTOCOL.community || communityHash(entry.genesis) !== entry.genesisHash) throw new Error('Unsupported or invalid community registration.'); // NEW
        const founder = entry.genesis.payload.data, repository = proofRepository(entry); // NEW
        for (const selected of [founder, ...(entry.bootstrapEvidence ? [{ evidence: entry.bootstrapEvidence, anchor: entry.bootstrapAnchor }] : [])]) { // CHANGE: fresh signed grants can bootstrap transport without downloading the originating project.
            if (selected?.evidence?.payload?.coordination?.version !== 2) continue; await prepareGardenEvidence(selected.evidence, selected.anchor, { repository: source }); // NEW
            for (const ref of [selected.evidence.payload.coordination.ref, selected.evidence.payload.backupApproval?.payload?.projectAuthority?.ref].filter(Boolean)) await repository.retain(ref, source); // NEW
        } // NEW
        await prepareRegistration(entry); return entry; // NEW
    } // NEW
    /** Reply to signed liveness challenges independently of directory mutation and backup preparation. */ // NEW
    async function pulse() { // NEW
        await Promise.allSettled([...instances.values()].filter(value => value.ready && value.generation === generation).map(value => value.controller.pulse())); // NEW
    } // NEW
    return { pulse, drain: () => Promise.allSettled([...backupTasks.values()]), stageRegistration: (entry, source) => run(() => stageRegistration(entry, source)), proofRepositoryFor: entry => { const selected = instances.get(entry?.id); if (selected) { if (entry.genesisHash !== selected.entry.genesisHash || communityHash(entry.genesis) !== selected.entry.genesisHash) throw proofError('INVALID_PROOF', 'The pinned community repository changed its genesis.'); return Promise.resolve(selected.store.proofRepository); } return run(async () => { await prepareRegistration(entry); registration(entry); return proofRepository(entry); }); } // CHANGE
        , readProof, retainProof, exchangeReferences: () => run(exchangeReferences), current: input => { const captured = structuredClone(input), value = instances.get(captured.entry?.id); if (value?.ready && ['directoryHead', 'directoryPage', 'collectionPage'].includes(captured.operation)) { if (captured.entry.genesisHash !== value.entry.genesisHash || communityHash(captured.entry.genesis) !== value.entry.genesisHash) return Promise.reject(proofError('INVALID_PROOF', 'Directory trust anchor changed.')); return directoryPage(value, captured); } return run(expected => current(captured, expected)); }, refresh: () => run(async expected => { if (!capabilities.communities) return []; const errors = []; for (const entry of await load()) { assertGeneration(expected); try { await prepareRegistration(entry); await refreshOne(instance(entry)); } catch (error) { errors.push({ communityId: entry.id, code: error.code || 'COMMUNITY_UNAVAILABLE', reason: error.message }); } } return errors; }), cancel() { generation++; for (const value of instances.values()) value.controller.cancel(); instances.clear(); proofRepositories.clear(); } }; // CHANGE
} // NEW
