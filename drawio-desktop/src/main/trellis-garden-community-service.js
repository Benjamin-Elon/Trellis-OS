import { hostingScope, hostingCoverage } from './trellis-hosting-policy.js'; // NEW
import crypto from 'node:crypto'; // NEW
import { communityAdmissionPolicy, verifyCommunityIdentity, assertCommunityDeviceRemoval, communityAdmissionResult } from './trellis-community-membership.js'; // CHANGE
import { independentRequestSource, verifyRequestSource, requestSourceSigner } from './trellis-community-request-source.js'; // NEW
import { proofBudget } from './trellis-proof-store.js'; // NEW
import { createProofRepository } from './trellis-proof-repository.js'; // NEW
import { prepareProofInput, proofInputReferences } from './trellis-proof-input.js'; // NEW
import { writeImmutable as writeProofImmutable } from './trellis-file-persistence.js'; // NEW
import { mapDirectoryEntry } from './trellis-map-directory.js'; // NEW
import { communityFactsFromSelected } from './trellis-community-facts.js'; // NEW
import { createDirectoryMetadataIndex } from './trellis-directory-metadata.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-personal-profile.js'; // NEW: validate explicitly reviewed project profiles.
import { listBounded, readJson as readBoundedJson, readBounded, LIMITS } from './trellis-input-policy.js'; // NEW
/** Community orchestration: small shared directories, private request channels, existing garden grants. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import { EventEmitter } from 'node:events'; // NEW
import { SYNC_PROTOCOL, safeId, makeId, canonical, digest, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { COMMUNITY_VERSION, COMMUNITY_PRESETS, communityHash, communityMapPreview, communityText, communityHomeLocation, applyCommunityDecision, prepareGardenEvidence, verifyGardenEvidence, evidenceSigner } from './trellis-community-protocol.js'; // NEW
import { projectPeople } from './trellis-project-people.js'; // NEW
import { cityRecord, nearestDistance } from './trellis-project-summary.js'; // CHANGE: community home cities use the shared coordinate normalization.
import { atomicJson } from './trellis-project-trash.js'; // CHANGE: reuse flushed atomic JSON publication.
import { communityDevices, communityDirectoryDevices, projectAuthorityRecord } from './trellis-coordinator-policy.js';
import { verifyCommunityAuthority } from './trellis-community-current-state.js'; // CHANGE

/** Only catalog coordinates may be used for a community or publisher's public location. */ // NEW
export function publicationLocation(cities, cityId) {
    const matches = cities.filter(row => String(row.cityId ?? row.city_id) === cityId);
    const city = matches.length === 1 && cityRecord(matches[0]);
    if (!city) throw Error('Choose a catalog home city before publishing.');
    return { city: [city.name, city.country].filter(Boolean).join(', '), latitude: city.latitude, longitude: city.longitude };
}
async function read(filename, budget) { return readBoundedJson(filename, LIMITS.metadata, budget) /* CHANGE */.catch(error => { if (error.code === 'ENOENT') return null; throw error; }); } // NEW
async function immutable(filename, value) { // NEW
    await fs.mkdir(path.dirname(filename), { recursive: true, mode: 0o700 }); // NEW
    try { await fs.writeFile(filename, JSON.stringify(value), { mode: 0o600, flag: 'wx' }); } catch (error) { if (error.code !== 'EEXIST' || canonical(await read(filename)) !== canonical(value)) throw error; } // NEW
} // NEW
async function records(directory) { // NEW
    const names = await listBounded(directory).catch(error => { if (error.code === 'ENOENT') return []; throw error; }); // NEW
    const sorted = names.filter(n => /^[A-Za-z0-9_-]+\.json$/.test(n)).sort(), result = [], budget = { used: 0, maximum: LIMITS.replay }; // NEW
    for (let offset = 0; offset < sorted.length; offset += 32) { // NEW
        const loaded = await Promise.allSettled(sorted.slice(offset, offset + 32).map(async name => { const filename = path.join(directory, name); if (!(await fs.lstat(filename)).isFile()) throw new Error('Metadata records must be ordinary files.'); return read(filename, budget); })); // CHANGE
        for (const entry of loaded) { if (entry.status === 'fulfilled' && entry.value) result.push(entry.value); else if (entry.reason?.code === 'REPLAY_LIMIT' || entry.reason?.code === 'INPUT_LIMIT') throw entry.reason; } // NEW
    } // NEW
    return result; // CHANGE
} // NEW
/** Select an existing current garden route for this approved device, excluding detached and stale bindings. */ // NEW
export function eligibleCommunityRequestSource(current, identityId, device) { // NEW
    if (!device?.deviceId || !device.publicKey) return null; // NEW
    const explicit = Object.hasOwn(current.explicitMembers || {}, identityId) ? current.explicitMembers[identityId] : null; // NEW
    if (current.members.has(identityId) && explicit?.devices.some(approved => approved.deviceId === device.deviceId && approved.publicKey === device.publicKey)) return { payload: { kind: 'community-membership-source', communityId: current.community.id, identityProof: explicit, members: [{ identityId, devices: explicit.devices }] } }; // NEW
    for (const garden of current.gardens) { // NEW
        const proof = current.evidence.get(garden.anchor.shareId), value = proof?.payload; // NEW
        if (value?.binding?.communityId === current.community.id && value.binding.generation === garden.bindingGeneration && value.members.some(member => member.identityId === identityId && member.devices.some(approved => approved.deviceId === device.deviceId && approved.publicKey === device.publicKey))) return proof; // NEW
    } // NEW
    return null; // NEW
} // NEW

/** Optional creation spans observe existing work; they never change its ordering or retry policy. */ // NEW
async function creationStep(timing, phase, action) { // NEW
    if (!timing) return action(); // NEW
    const started = performance.now(); try { return await action(); } finally { timing.spans.push({ phase, startedMs: started - timing.started, milliseconds: performance.now() - started }); } // NEW
} // NEW
export function createGardenCommunityService({ identities, library, capabilities = SYNC_PROTOCOL.capabilities, Database, onDiagnostic = () => {}, onCreationTiming }) { // CHANGE: internal opt-in diagnostics; renderer contracts remain unchanged.
    let queue = Promise.resolve(); const events = new EventEmitter(), warnings = new Map(); // CHANGE
    const run = fn => { const task = queue.then(fn); queue = task.catch(() => {}); return task; }; // NEW
    const directory = (identityId, id) => path.join(identities.identityRoot(identityId), 'community-data', safeId(id)); // NEW
    const requestDirectory = (identityId, id) => path.join(identities.identityRoot(identityId), 'community-requests', safeId(id)); // NEW
    const privateArea = identityId => path.join(identities.identityRoot(identityId), 'community-local'); // NEW
    const operationArchive = identityId => path.join(identities.metadataRoot(identityId), 'community-operations'); // CHANGE
    const pendingOperations = (identityId, deviceId) => path.join(privateArea(identityId), 'pending-operations', safeId(deviceId)); // CHANGE
    async function own() { if (capabilities.communities !== true) throw Object.assign(new Error('Community synchronization is disabled.'), { code: 'SYNC_CAPABILITY_UNAVAILABLE' }); await identities.requireSession(); const session = identities.session(); if (!session) throw new Error('Log in before using garden communities.'); return session; } // NEW
    const endpointDevices = endpoints => [...new Set(endpoints.map(e => e.payload.deviceId))]; // NEW
    async function registrations(identityId) { // NEW
        const errors = [], all = await library.verifiedRecords(identityId, path.join(identities.metadataRoot(identityId), 'community-registrations'), errors); // NEW
        return [...new Map(all.filter(r => r.payload.kind === 'community-registration').map(r => [r.payload.entry.id, r.payload.entry])).values()]; // NEW
    } // NEW
    async function register(identityId, entry, refreshBootstrap = false, timing = null, sourceProofs) { // CHANGE: optional creation spans also cover initial directory persistence.
        safeId(entry.id); const daemon = await identities.transport(identityId); // CHANGE
        try { // NEW
            if (sourceProofs) await daemon.communities.stageRegistration(entry, sourceProofs); // NEW
            const bootstrap = refreshBootstrap ? Object.fromEntries(['bootstrapEvidence', 'bootstrapAnchor', 'initialEvidence', 'directoryDevices'].filter(key => entry[key] !== undefined).map(key => [key, entry[key]])) : {}; // NEW: a verified private grant refreshes transport hints, never the pinned community generation.
            entry = { ...await daemon.communities.current({ entry, operation: 'registration' }), ...bootstrap }; // CHANGE: preserve fresh signed reconnect evidence when the device registry returns its original pinned entry.
        } catch (error) { // NEW
            if (!['ENOENT', 'PROOF_PENDING', 'PEER_DEPENDENCY_PENDING'].includes(error.code)) throw error; // NEW
            if (entry.genesis?.payload?.schema !== COMMUNITY_VERSION || communityHash(entry.genesis) !== entry.genesisHash) throw new Error('Invalid community registration.'); // NEW
            const founder = entry.genesis.payload.data?.evidence?.payload, hints = [...(entry.directoryDevices || []), founder?.descriptor?.coordinatorDeviceId, ...(founder?.members || []).flatMap(member => member.devices.map(device => device.deviceId))].filter(Boolean); // NEW
            if (hints.length > 512) throw new Error('Community bootstrap has too many transport contacts.'); hints.forEach(safeId); // NEW
            const pending = await identities.signAction('community-pending-registration', { entry, refreshBootstrap }); // NEW
            await atomicJson(path.join(privateArea(identityId), 'pending-registrations', entry.id + '.json'), pending); // NEW
            await daemon.configureMetadataChannel({ kind: 'community', id: entry.id, directory: directory(identityId, entry.id), devices: [...new Set(hints)], disabled: false }); // NEW: hints authorize only this metadata subscription; no membership or project permission is accepted.
            throw Object.assign(new Error('Waiting for the community registration dependencies.'), { code: 'COMMUNITY_PENDING' }); // NEW
        } // NEW
        const genesis = applyCommunityDecision(null, entry.genesis, entry.genesisHash, entry.initialEvidence || []); // NEW
        if (genesis.community?.id !== entry.id) throw new Error('Invalid community registration.'); // CHANGE
        const contacts = [...new Set([...(entry.directoryDevices || []), ...communityDevices(genesis).map(device => device.deviceId)])]; if (contacts.length > 512) throw new Error('Community bootstrap has too many contacts.'); contacts.forEach(safeId); // NEW
        await daemon.configureMetadataChannel({ kind: 'community', id: entry.id, directory: directory(identityId, entry.id), devices: contacts, disabled: false }); // NEW: subscribe before waiting for the current head; contacts do not establish current membership. // NEW
        for (const proof of entry.initialEvidence || []) await immutable(path.join(directory(identityId, entry.id), 'evidence', communityHash(proof) + '.json'), proof); // NEW
        const existing = (await registrations(identityId)).find(e => e.id === entry.id); // NEW
        if (existing) { // CHANGE
            if (existing.genesisHash !== entry.genesisHash) throw new Error('Community trust anchor changed.'); // CHANGE
            if (!refreshBootstrap || !entry.bootstrapEvidence || communityHash(entry.bootstrapEvidence) === communityHash(existing.bootstrapEvidence || null)) return; // CHANGE
            verifyGardenEvidence(entry.bootstrapEvidence, entry.bootstrapAnchor); // CHANGE
            const proof = entry.bootstrapEvidence.payload; // CHANGE
            if (proof.binding?.communityId !== entry.id || !proof.members.some(member => member.identityId === identityId)) throw new Error('Current garden membership is required to reconnect the directory.'); // CHANGE
            if (existing.bootstrapAnchor?.shareId === entry.bootstrapAnchor.shareId && existing.bootstrapEvidence.payload.revision >= proof.revision) return; // CHANGE
            entry = { ...existing, ...entry }; // CHANGE: a fresh signed grant may refresh transport bootstrap after last-garden departure.
        } // NEW
        if (identities.session()?.identityId !== identityId) return; // NEW
        await fs.rm(path.join(privateArea(identityId), 'pending-registrations', entry.id + '.json'), { force: true }); // NEW
        const record = await creationStep(timing, 'registration:sign', () => identities.signAction('community-registration', { entry })); // CHANGE
        await creationStep(timing, 'registration:write', () => immutable(path.join(identities.metadataRoot(identityId), 'community-registrations', record.payload.id + '.json'), record)); // CHANGE
        await creationStep(timing, 'registration:initialize', async () => (await identities.transport(identityId)).communities.current({ entry, operation: 'read' })); // CHANGE
    } // NEW
    /** Every explicit read verifies the small current head and its bounded tail. */ // CHANGE
    async function state(identityId, entry, refresh = true) { // CHANGE
        const daemon = await identities.transport(identityId), snapshot = await daemon.communities.current({ entry, operation: refresh ? 'read' : 'snapshot' }); // CHANGE
        return { ...snapshot.state, pendingTransport: !!snapshot.pending, accessPosition: { source: 'community:' + entry.id, epoch: snapshot.epoch || 'initial', sequence: snapshot.sequence ?? snapshot.state.clock, hash: snapshot.headHash || snapshot.hash || '', ancestors: snapshot.ancestry?.map(frame => frame.transition?.payload?.parent).filter(Boolean) || [] } }; // CHANGE
    } // CHANGE
    /** Each current device advertises bounded active entries; archives are retained solely for explicit browsing. */ // CHANGE
    async function publishIndex(identityId, base, scope, id, value) { // CHANGE
        const daemon = await identities.transport(identityId), endpoint = (await daemon.communities.endpoint()).payload, filename = path.join(privateArea(identityId), 'current-indexes', digest(base + ':' + scope) + '.json'); // CHANGE
        const previous = await read(filename); // CHANGE
        if (previous && (!verifyRecord(previous, endpoint.publicKey) || previous.payload.scope !== scope || previous.payload.authorDeviceId !== endpoint.deviceId)) throw new Error('Invalid private current-index position.'); // CHANGE
        const entries = new Map(previous?.payload.entries || []); if (value === null) entries.delete(id); else entries.set(id, value); // CHANGE
        if (entries.size > 100) throw new Error('Complete an active request before opening more than one hundred requests on this device.'); // CHANGE
        const publicPath = path.join(base, 'current', safeId(endpoint.deviceId) + '.json');
        let record = previous;
        if (!previous || canonical(previous.payload.entries) !== canonical([...entries])) {
            record = await daemon.communities.sign({ schema: COMMUNITY_VERSION, kind: 'community-current-index', scope, revision: (previous?.payload.revision || 0) + 1, entries: [...entries] });
            await atomicJson(filename, record);
        } else if (canonical(await read(publicPath)) === canonical(previous)) return;
        await atomicJson(publicPath, record);
        // Keep the authenticated write durable even if the best-effort scan fails.
        if (daemon.announceMetadataIndex && path.basename(base) !== 'community-active-requests') {
            void daemon.announceMetadataIndex(publicPath).catch(onDiagnostic);
        }
    } // CHANGE
    async function currentIndex(identityId, base, scope, devices) { // CHANGE
        const daemon = await identities.transport(identityId), endpoint = (await daemon.communities.endpoint()).payload, result = []; // CHANGE
        for (const device of new Map(devices.map(device => [device.deviceId, device])).values()) { // CHANGE
            const record = await read(path.join(base, 'current', safeId(device.deviceId) + '.json')), p = record?.payload; if (!record) continue; // CHANGE
            if (p?.schema !== COMMUNITY_VERSION || p.kind !== 'community-current-index' || p.scope !== scope || p.authorDeviceId !== device.deviceId || !Number.isSafeInteger(p.revision) || p.revision < 1 || !Array.isArray(p.entries) || p.entries.length > 100 || new Set(p.entries.map(entry => entry?.[0])).size !== p.entries.length || !verifyRecord(record, device.publicKey)) throw new Error('Invalid current collaboration index.'); // CHANGE
            const positionPath = path.join(privateArea(identityId), 'received-indexes', digest(base + ':' + scope + ':' + device.deviceId) + '.json'), saved = await read(positionPath), hash = communityHash(record); // CHANGE
            if (saved && (!verifyRecord(saved, endpoint.publicKey) || saved.payload.revision > p.revision || saved.payload.revision === p.revision && saved.payload.hash !== hash)) throw new Error('Current collaboration index regressed or diverged.'); // CHANGE
            if (saved?.payload.hash !== hash) await atomicJson(positionPath, await daemon.communities.sign({ kind: 'received-index-position', scope, revision: p.revision, hash })); // CHANGE
            for (const [id, value] of p.entries) { safeId(id); result.push(value); } // CHANGE
        } // CHANGE
        return result; // CHANGE
    } // CHANGE
    async function receipt(identityId, entry, id) { // NEW
        return (await identities.transport(identityId)).communities.current({ entry, operation: 'receipt', id }); // NEW
    } // NEW
    async function signed(identityId, community, kind, data, id = makeId(), reviewId = null) { // NEW
        const daemon = await identities.transport(identityId); // NEW
        return daemon.communities.sign({ schema: COMMUNITY_VERSION, id, kind, communityId: community.community.id, parents: community.heads, clock: community.clock + 1, evidenceHashes: community.gardens.map(g => communityHash(community.evidence.get(g.anchor.shareId))), actorIdentityId: identityId, data, ...(reviewId ? { reviewId } : {}) }); // CHANGE
    } // NEW
    async function append(identityId, entry, kind, data, id = makeId(), reviewId = null) { // CHANGE
        const daemon = await identities.transport(identityId); // NEW
        const filename = path.join(privateArea(identityId), 'community-submissions', safeId(entry.id), safeId(id) + '.json'); // NEW
        let pending = await read(filename); const accepted = await receipt(identityId, entry, id), original = accepted?.record || pending?.record; // CHANGE
        if (original) { const p = original.payload; if (p.actorIdentityId !== identityId || p.kind !== kind || canonical(p.data) !== canonical(data) || (p.reviewId || null) !== reviewId || accepted && accepted.requestHash !== communityHash(original)) throw new Error('Community proposal ID was reused with different contents.'); } // CHANGE
        if (accepted) { if (!original) throw new Error('Resolve the original community operation from its submitting device before retrying.'); return { duplicate: true, id }; } // CHANGE
        if (pending) { if (pending.record.payload.actorIdentityId !== identityId) throw new Error('Community proposal belongs to another identity.'); } // CHANGE
        else { const current = await state(identityId, entry), record = await signed(identityId, current, kind, data, id, reviewId); pending = { record, evidence: [...current.evidence.values(), ...(data.evidence ? [data.evidence] : [])] }; await immutable(filename, pending); } // NEW
        await daemon.communities.current({ entry, operation: 'submit', ...pending }); return pending.record; // CHANGE: signed intent remains available through transport delay, conflicts and restart.
    } // CHANGE
    async function visible(identityId, id, requireAdmin = false) { // NEW
        const entry = (await registrations(identityId)).find(e => e.id === id); if (!entry) throw new Error('Community is not in this identity library.'); // NEW
        const current = await state(identityId, entry); // NEW
        if (current.archived || !current.members.has(identityId) || requireAdmin && !current.administrators.includes(identityId)) throw new Error('Current community membership' + (requireAdmin ? ' and administrator access are' : ' is') + ' required.'); // NEW
        return { entry, current }; // NEW
    } // NEW
    async function source(identityId, diagramId, admin = false, timing = null, verifiedCatalog) { // CHANGE
        const located = await creationStep(timing, 'source:lookup', () => library.communitySource(identityId, diagramId, verifiedCatalog)); if (!located) throw new Error('Choose a garden in your library.'); // CHANGE
        if (located.entry.protocolVersion !== SYNC_PROTOCOL.garden) throw new Error('Unsupported Trellis sharing protocol. Only protocol 6 gardens are supported.'); // CHANGE
        const daemon = await creationStep(timing, 'source:transport', () => identities.transport(identityId)); // CHANGE
        if (located.daemon !== daemon) throw new Error('Download the identity-managed garden copy before using communities.'); // NEW
        const info = await creationStep(timing, 'source:proof', () => daemon.communities.garden({ shareId: located.entry.shareId, identityId })); // CHANGE
        if (!info || admin && !info.canAdminister) throw new Error('Download a garden you administer first.'); // NEW
        return { ...located, info }; // NEW
    } // NEW
    /** Internal Exchange discovery reads carry current directory evidence, not renderer-authored authority. */ // NEW
    /** Main-only staging follows a verified registration and the receiving project's existing serialized owner. */ // NEW
    async function retainForProject({ communityId, proof, authorization, target, shareId }) { // NEW
        if (proof?.kind !== 'record' || proof.scope?.kind !== 'community') return; const session = await own(), entry = (await registrations(session.identityId)).find(entry => entry.id === (communityId || proof.scope.id)); if (!entry) throw new Error('Unknown source community.'); const daemon = await identities.transport(session.identityId); // NEW
        await daemon.communities.retainProof(entry, proof, { retainProof: (ref, source, origins, budget) => target.retainProjectProof(shareId, ref, source, origins, budget) }, authorization); assertLogin(session); // NEW
    } // NEW
    /** Exchange discovery returns one authenticated listing page; operations explicitly select their source gardens. */ // NEW
    async function exchangeDirectoryPage(input) { // NEW
        const session = await own(), entry = (await registrations(session.identityId)).find(entry => entry.id === safeId(input.communityId)); if (!entry) throw new Error('Unknown community.'); const daemon = await identities.transport(session.identityId); // NEW
        async function resolve(selection) { // NEW
            const proof = await daemon.communities.current({ entry, operation: 'proof', selection: { identityIds: [session.identityId], ...selection } }), selected = await daemon.communities.readProof(entry, proof); assertLogin(session); if (!selected.has('members', session.identityId) || selected.facts.metadata.archived) throw Object.assign(new Error('Current community membership is required for discovery.'), { code: 'COMMUNITY_ACCESS_UNAVAILABLE' }); // CHANGE
            return { proof, selected, facts: communityFactsFromSelected(selected, entry) }; // NEW
        } // NEW
        let resolved = await resolve({ listingIds: input.listingIds || [], diagramIds: input.diagramIds || [] }), listings = [], next = null; // NEW
        if (input.listingIds) listings = input.listingIds.flatMap(id => resolved.facts.listing(id) ? [resolved.facts.listing(id)] : []); // NEW
        else { const page = await daemon.communities.current({ entry, operation: 'collectionPage', field: 'exchangeListings', identityId: session.identityId, proof: resolved.proof, cursor: input.cursor || null }); listings = page.page.records.map(record => record.value.value); next = page.page.next; } // NEW
        const diagrams = [...new Set([...(input.diagramIds || []), ...listings.map(listing => listing.garden.diagramId)])], summaries = [...new Set(listings.map(listing => listing.garden.diagramId))]; // NEW
        const selection = { identityIds: [session.identityId], listingIds: [...new Set([...(input.listingIds || []), ...listings.map(row => row.id)])], diagramIds: diagrams, summaryIds: summaries }; // NEW
        const current = await resolve(selection); // NEW
        if (canonical(current.selected.position) !== canonical(resolved.selected.position) || canonical(current.selected.snapshot.payload.state) !== canonical(resolved.selected.snapshot.payload.state)) throw Object.assign(new Error('The directory changed. Reload the current listing page.'), { code: 'PROOF_ROOT_CHANGED' }); resolved = current; // NEW
        if (input.includeSources) { const result = await daemon.communities.current({ entry, operation: 'authorizedProof', selection }); if (!['live-trusted', 'independently-verified'].includes(result.status)) throw Object.assign(new Error(result.reason || 'Authorization is pending.'), { code: result.code || 'PROOF_PENDING' }); if (canonical(result.proof) !== canonical(resolved.proof)) throw Object.assign(new Error('Directory changed before authorization.'), { code: 'PROOF_ROOT_CHANGED' }); resolved.authorization = { ...result.authorization, intent: { selection } }; } // NEW
        const endpoints = []; for (const diagramId of input.endpoints === true ? diagrams : []) endpoints.push(await daemon.communities.current({ entry, operation: 'endpoint', identityId: session.identityId, diagramId, proof: resolved.proof })); // NEW
        const gardens = diagrams.map(diagramId => { const garden = resolved.facts.gardenDiagram(diagramId); return garden && { ...garden, evidence: resolved.facts.evidence(garden.anchor.shareId) }; }).filter(Boolean); // NEW
        const names = new Map(summaries.flatMap(id => resolved.selected.has('gardenSummaries', id) ? [[id, resolved.selected.require('gardenSummaries', id).name]] : [])); // NEW
        return { entry, ...resolved, listings, gardens, endpoints, sourceNames: names, next, resolve, position: resolved.selected.position }; // NEW: this main-only interface never impersonates a complete directory state.
    } // NEW
    async function exchangeDirectory(input) { // NEW
        if (COMMUNITY_VERSION >= 3) { // CHANGE
            for (let attempt = 0; ; attempt++) { // NEW
                try { return await exchangeDirectoryPage(input); } // NEW
                catch (error) { if (!input.includeSources || input.cursor || attempt >= 2 || !['PROOF_POSITION_CHANGED', 'PROOF_ROOT_CHANGED'].includes(error.code)) throw error; } // NEW: fresh operation authorization restarts at a new signed position; reviewed listing digests are rechecked by the requester.
            } // NEW
        } // NEW
        const session = await own(), { entry, current } = await visible(session.identityId, safeId(input.communityId)); // NEW
        const daemon = await identities.transport(session.identityId), proof = await daemon.communities.current({ entry, operation: 'proof' }); // NEW
        const endpoints = await currentIndex(session.identityId, path.join(directory(session.identityId, entry.id), 'endpoints'), entry.id + ':endpoints', communityDevices(current)); // NEW
        assertLogin(session); // CHANGE
        return { entry, proof, endpoints, listings: Object.values(current.exchangeListings || {}), gardens: current.gardens.map(garden => ({ ...garden, evidence: current.evidence.get(garden.anchor.shareId) })) }; // CHANGE
    } // NEW
    /** The same incremental directory owner accepts sanitized publications with immutable retry identities. */ // NEW
    async function publishExchange(input) { // NEW
        return run(async () => { // NEW
            const session = await own(), { entry } = await visible(session.identityId, safeId(input.communityId)); // NEW
            const result = await append(session.identityId, entry, 'exchange-listing', structuredClone(input.advertisement), safeId(input.operationId)); // NEW
            assertLogin(session); events.emit('status'); return result; // NEW
        }); // NEW
    } // NEW
    /** Internal online boundary; a paused transport or stale roster cannot imply a reachable authority. */ // NEW
    async function exchangeAvailability(input = {}) { // NEW
        const session = await own(), daemon = await identities.transport(session.identityId); // NEW
        if (!input.communityId) { const status = daemon.backgroundStatus(); assertLogin(session); return { online: status.state === 'syncing', reason: status.state === 'syncing' ? '' : status.reason || 'Resume synchronization before using Exchange.' }; } // NEW
        const { entry } = await visible(session.identityId, safeId(input.communityId)); // NEW
        const result = await daemon.communities.current({ entry, operation: 'availability' }); assertLogin(session); return result; // NEW
    } // NEW
    /** Only the signed original author may inspect the outcome; exact lookup never scans history. */ // NEW
    async function exchangeOperation(input) { // NEW
        const session = await own(), { entry } = await visible(session.identityId, safeId(input.communityId)), operationId = safeId(input.operationId); // NEW
        const accepted = await receipt(session.identityId, entry, operationId); // NEW
        const pending = await read(path.join(privateArea(session.identityId), 'community-submissions', entry.id, operationId + '.json')); // NEW
        const original = accepted?.record || pending?.record, p = original?.payload; // NEW
        assertLogin(session); // NEW
        if (!original || p.actorIdentityId !== session.identityId || p.kind !== 'exchange-listing' || accepted && accepted.requestHash !== communityHash(original)) return { state: 'unknown', operationId }; // NEW
        if (!accepted) { // NEW
            const submission = await (await identities.transport(session.identityId)).communities.current({ entry, operation: 'submission', id: operationId }); assertLogin(session); // NEW
            if (submission && canonical(submission.proposal?.payload?.record) !== canonical(original)) throw new Error('The submitted Exchange command diverged from its original intent.'); // NEW
            if (submission?.outcome && ['rejected', 'conflict'].includes(submission.outcome.status)) return { state: submission.outcome.status, operationId, code: submission.outcome.code, reason: submission.outcome.reason, advertisement: structuredClone(p.data) }; // NEW
        } // NEW
        return { state: accepted ? 'accepted' : 'awaiting-validation', operationId, advertisement: structuredClone(p.data), ...(accepted ? { sequence: accepted.sequence, hash: accepted.hash } : {}) }; // NEW
    } // NEW
    async function storeOperation(session, operation) { // NEW
        const record = await identities.signAction('community-operation', { operation }); // NEW
        await immutable(path.join(pendingOperations(session.identityId, session.deviceId), safeId(operation.id) + '.json'), record); // CHANGE: preserve the local intent before publishing its archived signed record.
        await immutable(path.join(operationArchive(session.identityId), safeId(record.payload.id) + '.json'), record); // CHANGE
    } // CHANGE
    async function retryOperations(session, errors, verifiedCatalog) { // CHANGE
        const { identityId, deviceId } = session, directory = pendingOperations(identityId, deviceId), indexed = path.join(privateArea(identityId), 'operations-indexed-' + safeId(deviceId) + '.json'); // CHANGE
        if (!await read(indexed)) { // CHANGE: preserve unfinished same-device operations from existing development profiles once.
            const prior = await library.verifiedRecords(identityId, operationArchive(identityId), errors); // CHANGE: report invalid retained records without blocking verified local intent.
            for (const record of prior) { // CHANGE
                const p = record.payload; if (p.kind !== 'community-operation' || p.author !== deviceId || await read(path.join(privateArea(identityId), safeId(p.operation.id) + '-done.json'))) continue; // CHANGE
                await immutable(path.join(directory, safeId(p.operation.id) + '.json'), record); // CHANGE
            } // CHANGE
            await immutable(indexed, { ok: true }); // CHANGE
        } // CHANGE
        for (const record of await library.verifiedRecords(identityId, directory, errors)) { // CHANGE
            const p = record.payload; if (p.kind !== 'community-operation' || p.author !== deviceId) continue; // CHANGE
            try { // CHANGE
                if (await read(path.join(privateArea(identityId), safeId(p.operation.id) + '-done.json'))) await fs.rm(path.join(directory, safeId(p.operation.id) + '.json'), { force: true }); // CHANGE
                else { // CHANGE
                    await immutable(path.join(operationArchive(identityId), safeId(p.id) + '.json'), record); // CHANGE: finish an interrupted archive write using the original signed intent.
                    await finishOperation(identityId, p.operation, null, verifiedCatalog); // CHANGE
                } // CHANGE
            } catch (error) { onDiagnostic(error); errors.push(error.message); } // CHANGE
        } // CHANGE
    } // NEW
    /** Publish verified source evidence and approved routing endpoints through the existing current indexes. */ // NEW
    async function publishGardenEvidence(identityId, entry, anchor, located, proof, relay = true) { // NEW
        verifyGardenEvidence(proof, anchor); // NEW
        const base = directory(identityId, entry.id), daemon = await identities.transport(identityId); // NEW
        await immutable(path.join(base, 'evidence', communityHash(proof) + '.json'), proof); // NEW
        if (relay) await daemon.communities.current({ entry, operation: 'evidence', proof }); // NEW
        for (const endpoint of await located.daemon.communities.endpoints({ shareId: anchor.shareId })) await publishIndex(identityId, path.join(base, 'endpoints'), entry.id + ':endpoints', endpoint.payload.deviceId, endpoint); // NEW
    } // NEW
    /** Finish only the new directory's local publication; other gardens and private requests belong to maintenance. */ // NEW
    async function prepareCreatedCommunity(session, entry, located, timing) { // NEW
        assertLogin(session); // NEW
        const info = await creationStep(timing, 'publication:proof', () => located.daemon.communities.garden({ shareId: located.entry.shareId, identityId: session.identityId })); // NEW
        assertLogin(session); // NEW
        if (!info?.canAdminister || info.proof?.payload.binding?.communityId !== entry.id) throw new Error('Garden authority changed while creating the community.'); // NEW
        await creationStep(timing, 'publication:evidence', () => publishGardenEvidence(session.identityId, entry, entry.anchor, located, info.proof)); // NEW
        const current = await creationStep(timing, 'publication:directory', () => state(session.identityId, entry)); // NEW
        assertLogin(session); // NEW
        if (current.archived || !current.members.has(session.identityId)) throw new Error('Community membership changed while creating the community.'); // NEW
        const daemon = await identities.transport(session.identityId); // NEW
        await creationStep(timing, 'configuration', () => daemon.configureMetadataChannel({ kind: 'community', id: entry.id, directory: directory(session.identityId, entry.id), devices: communityDevices(current).map(device => device.deviceId), disabled: false })); // NEW
        assertLogin(session); // NEW
    } // NEW
    async function finishOperation(identityId, operation, timing = null, verifiedCatalog) { // CHANGE
        const session = identities.session(); if (session?.identityId !== identityId) throw new Error('Log in before finishing the community operation.'); // NEW
        const located = await creationStep(timing, 'operation-source', () => source(identityId, operation.diagramId, true, timing, verifiedCatalog)), daemon = located.daemon; // CHANGE
        assertLogin(session); // NEW
        let proof = located.info.proof; // CHANGE
        if (!proof?.payload.binding?.communityId) { // CHANGE: restart can resume even before the first association transmission.
            await creationStep(timing, 'association', () => daemon.communities.command({ shareId: located.entry.shareId, identityId, id: operation.id + '-bind', kind: 'bind', data: { communityId: operation.communityId } })); // CHANGE
            proof = (await creationStep(timing, 'association:proof', () => daemon.communities.garden({ shareId: located.entry.shareId })))?.proof; // CHANGE
        } // CHANGE
        assertLogin(session); // NEW
        if (!proof || proof.payload.binding?.communityId !== operation.communityId) return false; // NEW
        const anchor = { shareId: located.entry.shareId, diagramId: located.entry.diagramId, genesisCoordinatorPublicKey: located.entry.genesisCoordinatorPublicKey || located.entry.coordinatorPublicKey }; // NEW
        verifyGardenEvidence(proof, anchor); // NEW
        if (operation.kind === 'create') { // NEW
            let genesis = await read(path.join(privateArea(identityId), operation.id + '-genesis.json')); // NEW
            if (!genesis) { // NEW
                genesis = await creationStep(timing, 'genesis:sign', () => daemon.communities.sign({ schema: COMMUNITY_VERSION, id: operation.id, communityId: operation.communityId, parents: [], clock: 1, kind: 'create', actorIdentityId: identityId, data: { name: operation.name, description: operation.description, gardenDescription: operation.gardenDescription, hostingEnabled: operation.hostingEnabled !== false, homeLocation: operation.homeLocation, evidence: proof, anchor } })); // CHANGE
                await creationStep(timing, 'genesis:write', () => immutable(path.join(privateArea(identityId), operation.id + '-genesis.json'), genesis)); // CHANGE
            } // NEW
            const entry = { id: operation.communityId, genesis, genesisHash: communityHash(genesis), anchor }; // NEW
            const sourceProofs = await located.daemon.projectProofRepository?.(anchor.shareId); // NEW
            if (genesis.payload.data.evidence.payload.coordination?.version === 2) await prepareGardenEvidence(genesis.payload.data.evidence, genesis.payload.data.anchor, { repository: sourceProofs }); // NEW: the retained original genesis regains scoped verification after restart before pure validation.
            applyCommunityDecision(null, genesis, entry.genesisHash); // CHANGE: validate the original creator through the incremental domain adapter. // NEW
            await creationStep(timing, 'registration', () => register(identityId, entry, false, timing, sourceProofs)); // CHANGE
            assertLogin(session); // NEW
            await creationStep(timing, 'bootstrap', () => daemon.communities.command({ shareId: located.entry.shareId, identityId, id: operation.id + '-bootstrap', kind: 'bootstrap', data: { communityId: entry.id, entry } })); // CHANGE
            await creationStep(timing, 'publication', () => prepareCreatedCommunity(session, entry, located, timing)); // NEW
        } else { // NEW
            const { entry, current } = await visible(identityId, operation.communityId); // NEW
            const existing = await receipt(identityId, entry, operation.id); // CHANGE // NEW
            if (!existing) await append(identityId, entry, 'admission', { evidence: proof, anchor, description: operation.description }, operation.id); // NEW
            const after = await state(identityId, entry); // NEW
            if (after.administrators.includes(identityId) && !await receipt(identityId, entry, operation.id + '-approve')) await append(identityId, entry, 'admit', { admissionId: operation.id }, operation.id + '-approve'); // NEW
            if ((await state(identityId, entry)).gardens.some(g => g.anchor.diagramId === operation.diagramId)) await daemon.communities.command({ shareId: located.entry.shareId, identityId, id: operation.id + '-bootstrap', kind: 'bootstrap', data: { communityId: entry.id, entry } }); // NEW
        } // NEW
        assertLogin(session); // CHANGE: stale sessions cannot mark retained intent completed.
        await immutable(path.join(privateArea(identityId), operation.id + '-done.json'), { ok: true }); // CHANGE
        if (session?.identityId === identityId) await fs.rm(path.join(pendingOperations(identityId, session.deviceId), safeId(operation.id) + '.json'), { force: true }); // CHANGE
        return true; // CHANGE
    } // NEW
    async function create(input) { // CHANGE
        const timing = onCreationTiming ? { started: performance.now(), spans: [] } : null; let outcome = 'failed'; // NEW
        try { return await run(async () => { // CHANGE
        if (timing) timing.spans.push({ phase: 'queue', startedMs: 0, milliseconds: performance.now() - timing.started }); // NEW
        const session = await creationStep(timing, 'session', own), located = await creationStep(timing, 'initial-source', () => source(session.identityId, input.diagramId, true, timing)), operation = { id: makeId(), kind: 'create', communityId: makeId(), hostingEnabled: input.hostingEnabled !== false, diagramId: input.diagramId, name: communityText(input.name, 120, true), description: communityText(input.description || '', 1000), gardenDescription: communityText(input.gardenDescription || '', 1000), homeLocation: communityHomeLocation(input.homeLocation) }; // CHANGE // CHANGE
        if (located.info.proof?.payload.binding?.communityId) throw new Error('Detach the garden from its current community first.'); // NEW
        assertLogin(session); // NEW
        await creationStep(timing, 'persist-intent', () => storeOperation(session, operation)); // CHANGE
        assertLogin(session); // NEW
        const complete = await finishOperation(session.identityId, operation, timing); // CHANGE: required local publication precedes completion; unrelated reconciliation stays in maintenance.
        outcome = complete ? 'completed' : 'waiting'; // NEW
        return { ok: true, communityId: operation.communityId, status: complete ? 'completed' : 'waiting', reason: complete ? '' : 'Waiting for the garden coordinator.' }; // NEW
        }); } finally { // CHANGE
            if (timing) { // NEW
                const counts = {}; for (const span of timing.spans) counts[span.phase] = (counts[span.phase] || 0) + 1; // NEW: counts describe attempted spans, including interrupted work.
                try { onCreationTiming({ outcome, milliseconds: performance.now() - timing.started, counts, spans: timing.spans }); } catch (error) { try { onDiagnostic(error); } catch (_) {} } // CHANGE: diagnostics cannot replace a persisted result.
            } // NEW
        } // CHANGE
    } // CHANGE
    async function addGarden(input) { return run(async () => { // NEW
        const session = await own(); await visible(session.identityId, input.communityId); // NEW
        const located = await source(session.identityId, input.diagramId, true), operation = { id: makeId(), kind: 'admission', communityId: input.communityId, diagramId: input.diagramId, description: communityText(input.description || '', 1000) }; // NEW
        if (located.info.proof?.payload.binding?.communityId && located.info.proof.payload.binding.communityId !== input.communityId) throw new Error('Detach the garden from its current community first.'); // NEW
        await storeOperation(session, operation); // CHANGE
        try { const complete = await finishOperation(session.identityId, operation); return { ok: true, status: complete ? 'pending' : 'waiting' }; } // CHANGE
        catch (error) { if (['ENOENT', 'PROOF_PENDING', 'COMMUNITY_PENDING'].includes(error.code)) return { ok: true, status: 'waiting' }; throw error; } // CHANGE: the persisted admission resumes when the follower receives its accepted directory dependencies.
    }); } // NEW
    async function mutate(input, kind, data, admin = true) { // NEW
        const session = await own(), { entry } = await visible(session.identityId, input.communityId, admin); // NEW
        await append(session.identityId, entry, kind, data); await refreshInternal(session.identityId); return { ok: true }; // NEW
    } // NEW
    async function decideAdmission(input) { return run(() => mutate(input, input.approved ? 'admit' : 'deny-admission', { admissionId: safeId(input.admissionId) })); } // NEW
    async function update(input) { return run(() => mutate(input, 'details', { name: communityText(input.name, 120, true), description: communityText(input.description || '', 1000), homeLocation: communityHomeLocation(input.homeLocation) })); } // NEW
    async function setAdministrators(input) { return run(() => mutate(input, 'administrators', input.changes ? { changes: input.changes } : { identityIds: input.identityIds })); } // NEW
    /** Admission administration uses ordinary accepted commands; no project grants are authored here. */ // NEW
    /** Read-only preflight avoids entering the identity queue again while it owns a pending revocation. */ // NEW
    async function assertDeviceRemoval({ identityId, remainingDevices }) { // NEW
        const remaining = remainingDevices.filter(device => device.kind !== 'android').map(device => device.syncthingId); // NEW
        for (const entry of await registrations(identityId)) { const current = await state(identityId, entry); assertCommunityDeviceRemoval(current, identityId, remaining, communityDevices(current)); } // NEW
    } // NEW
    async function membership(input) { return run(async () => { // NEW
        const session = await own(), operation = input.operation || 'status', { entry, current } = await visible(session.identityId, input.communityId, ['policy', 'decide', 'remove', 'reinstate'].includes(operation)); // NEW
        const policy = communityAdmissionPolicy(current.community.admissionPolicy), admin = current.administrators.includes(session.identityId); // NEW
        if (operation === 'review-mail') { // NEW: only live, authorized invitations may be mailed.
            const row = current.communityInvitations?.[safeId(input.invitationId)];
            if (!current.members.has(session.identityId) || entry.genesisHash !== input.genesisHash ||
                !row || row.inviterIdentityId !== session.identityId || row.revoked || row.consumedBy ||
                row.expiresAt <= Date.now() || (!admin && policy.inviters !== 'members'))
                throw Error('This community invitation is no longer available.');
            return { ok: true };
        }
        if (operation === 'publication') { // NEW: the accepted command, rather than catalog transport, owns public consent.
            if (!input.offerId && !admin) throw Error('Only an administrator may publish the community preview.');
            const cities = input.listed ? (await library.cities?.())?.cities || [] : []; // CHANGE: never accept caller-specified coordinates.
            const location = input.listed ? publicationLocation(cities, current.community.homeLocation?.cityId) : {}; // CHANGE
            await append(session.identityId, entry, 'member-publication', {
                ...(input.offerId ? { offerId: safeId(input.offerId) } : {}), listed: input.listed === true,
                entry: { title: input.entry?.title || current.community.name, description: input.entry?.description || '', ...location }
            });
            assertLogin(session); return { ok: true, status: 'waiting', message: 'Public preview consent saved. Discovery updates after coordinator acceptance and delivery.' };
        } // NEW
        if (operation === 'status') return { ok: true, communityId: entry.id, policy, publicPreview: current.publications?.[entry.id] || null, publicDescription: current.community.description, publicTitle: current.community.name, publicOffers: Object.values(current.exchangeListings || {}).filter(row => (row.owner || row.operator) === session.identityId && ['offer', 'want', 'program'].includes(row.type)).map(row => ({ id: row.id, type: row.type, title: row.title || row.name || row.id, publication: current.publications?.[digest(canonical([entry.id, row.id]))] || null })), administrator: admin, canInvite: admin || policy.inviters === 'members', members: [...current.members].map(id => ({ identityId: id, name: current.explicitMembers?.[id]?.username || current.gardens.flatMap(garden => current.evidence.get(garden.anchor.shareId)?.payload.members || []).find(member => member.identityId === id)?.name || id, administrator: current.administrators.includes(id) })), requests: admin ? Object.entries(current.communityMemberRequests || {}).map(([id, item]) => { const identity = verifyCommunityIdentity(item.request.payload.identityProof); return { id, identityId: identity.identityId, genesisHash: identity.genesisHash, name: identity.username }; }) : [], removed: admin ? Object.keys(current.communityBlocks || {}) : [] }; // NEW
        if (operation === 'policy') { await append(session.identityId, entry, 'member-policy', { policy: communityAdmissionPolicy(input.policy) }); } // NEW
        else if (operation === 'invite') { // NEW
            if (!admin && policy.inviters !== 'members') throw Error('Community invitations are restricted to administrators.'); // NEW
            const secret = crypto.randomBytes(32).toString('base64url'), issuedAt = Date.now(), expiresAt = issuedAt + 7 * 86400000, id = makeId(); // NEW
            await append(session.identityId, entry, 'member-invite', { issuedAt, expiresAt, secretHash: digest(secret) }, id); assertLogin(session); // NEW
            return { ok: true, invitation: { version: 1, kind: 'community-invitation', entry, invitationId: id, invitationSecret: secret, expiresAt } }; // NEW
        } else if (operation === 'public') { if (!admin || policy.admission !== 'open') throw Error('Enable open community admission before publishing a public joining link.'); return { ok: true, invitation: { version: 1, kind: 'community-public', entry, expiresAt: Number.MAX_SAFE_INTEGER } }; } // CHANGE
        else if (operation === 'revoke') await append(session.identityId, entry, 'member-revoke-invite', { invitationId: safeId(input.invitationId) }); // NEW
        else if (operation === 'decide') await append(session.identityId, entry, input.approved ? 'member-approve' : 'member-deny', { requestId: safeId(input.requestId), ...(input.approved ? { at: Date.now() } : {}) }); // NEW
        else if (['remove', 'reinstate', 'leave'].includes(operation)) await append(session.identityId, entry, 'member-' + operation, { identityId: operation === 'leave' ? session.identityId : safeId(input.identityId) }); // NEW
        else throw Error('Unsupported community membership operation.'); // NEW
        assertLogin(session); await refreshInternal(session.identityId); events.emit('status'); return { ok: true }; // NEW
    }); } // NEW
    /** Broker delivery is only a carrier; the accepted directory decides membership and validates the identity proof. */ // NEW
    async function deliverMembershipRequest(input) { return run(async () => { // NEW
        const session = await own(), { entry } = await visible(session.identityId, input.communityId); // NEW
        const id = 'membership-' + digest(canonical(input.request)); await append(session.identityId, entry, 'member-request', { at: input.at, request: input.request }, id); // CHANGE
        assertLogin(session); const current = await state(session.identityId, entry), accepted = await receipt(session.identityId, entry, id), daemon = await identities.transport(session.identityId), submission = accepted ? null : await daemon.communities.current({ entry, operation: 'submission', id }); assertLogin(session); observeMembership(session.identityId, entry, current); // CHANGE
        return { ok: true, state: communityAdmissionResult(current, input.request, accepted, submission), entry }; // CHANGE: original receipts distinguish offline delivery from a durable denial and bind the actual identity root.
    }); } // NEW
    async function createMembershipRequest(input) { return run(async () => { // NEW
        const session = await own(), identityProof = await identities.publicAuthority(), daemon = await identities.transport(session.identityId); // CHANGE
        verifyCommunityIdentity(identityProof); // NEW
        const request = await daemon.communities.sign({ version: 1, id: input.id || makeId(), kind: 'community-member-request', communityId: input.invitation.entry.id, communityAnchor: input.invitation.entry.genesisHash, identityProof, ...(input.invitation.invitationId ? { invitationId: input.invitation.invitationId, invitationSecret: input.invitation.invitationSecret } : {}) }); assertLogin(session); return request; // NEW
    }); } // NEW
    async function directoryMembership({ id, anchor, identityId }) {
        const session = await own();
        if (session.identityId !== identityId) throw Error('Your identity changed.');
        const entry = (await registrations(identityId)).find(row => row.id === id);
        if (!entry) return false;
        if (entry.genesisHash !== anchor) throw Error('This listing conflicts with a known community.');
        const current = await state(identityId, entry);
        assertLogin(session);
        return !current.archived && current.members.has(identityId);
    }
    async function installMembership(input) { return run(async () => { // NEW
        const session = await own();
        if (input.expectedIdentityId && input.expectedIdentityId !== session.identityId) throw Error('Your identity changed.');
        await register(session.identityId, input.entry); assertLogin(session); // NEW
        const current = await state(session.identityId, input.entry), proof = await identities.publicAuthority(); assertLogin(session); observeMembership(session.identityId, input.entry, current); // CHANGE
        return { ok: true, state: current.members.has(session.identityId) && current.explicitMembers?.[session.identityId]?.genesisHash === proof.genesisHash && !current.archived ? 'joined' : 'waiting' }; // CHANGE: a claimed matching ID cannot install another identity's independent membership.
    }); } // NEW
    /** Hosting uses the same authenticated identity facade and durable community submission owner. */ // NEW
    async function coordination(input) { return run(async () => { // NEW
        const session = await own(), operation = input.operation || 'status', { entry, current } = await visible(session.identityId, input.communityId, operation !== 'status'); // NEW
        if (input.expectedIdentityId && input.expectedIdentityId !== session.identityId) throw new Error('The community identity changed before submission.'); assertLogin(session); // NEW
        const daemon = await identities.transport(session.identityId), snapshot = current || await state(session.identityId, entry), policy = snapshot.coordination; // NEW
        const scope = hostingScope(entry, true); // NEW
        if (operation === 'request' || operation === 'enrollment') return { ok: true, enrollment: { version: 1, scope, entry, ...(operation === 'enrollment' ? { hosting: policy?.hosting } : {}) } }; // NEW
        if (operation !== 'status') { // NEW
            assertLogin(session); // NEW
            const data = { at: Date.now(), revision: input.revision, ...(operation === 'policy' ? { operation, preset: input.preset } : { operation: 'hosting', hosting: operation === 'disable' ? { enabled: false } : input.hosting }) }; // NEW
            if (!['policy', 'hosting', 'disable'].includes(operation)) throw new Error('Unsupported community coordination action.'); // NEW
            if (operation === 'disable') { const authority = await daemon.communities.current({ entry, operation: 'availability' }); if (authority.coordinatorDeviceId === policy?.hosting?.offer.payload.deviceId) throw new Error('Hand off to an administrator computer before disabling active hosting.'); } // NEW
            await append(session.identityId, entry, 'coordination', data, input.operationId || makeId()); await refreshInternal(session.identityId); // NEW
        } // NEW
        const latest = operation === 'status' ? snapshot : await state(session.identityId, entry), coordination = latest.coordination; // NEW
        const status = await daemon.communities.current({ entry, operation: 'coordinationStatus' }); // NEW
        return { ok: true, currentDeviceId: status.coordinatorDeviceId, computers: status.candidates, revision: coordination?.policyRevision || 0, policy: coordination?.policy || { hosted: false, preset: 'availability' }, requested: latest.community.hostingRequested !== false, hosting: coordination?.hosting ? { ...hostingCoverage(coordination.hosting, Date.now()), enabled: coordination.hosting.enabled } : hostingCoverage(null, Date.now()), canManage: latest.administrators.includes(session.identityId) }; // NEW
    }); } // NEW
    async function describeGarden(input) { // CHANGE: optional publication follows the signed project administration path.
        if ('mapPreview' in input) throw Error('Publish locations through the garden owner controls.'); // CHANGE
        return run(() => mutate(input, 'garden-description', { diagramId:safeId(input.diagramId), description:communityText(input.description || '',1000) }, false));
    } // NEW
    async function detachGarden(input) { return run(() => mutate(input, 'detach', { diagramId: safeId(input.diagramId) }, false)); } // NEW

    /** Registrations may outlive membership, but directory transport and UI eligibility may not. */ // NEW
    const membershipPositions = new Map(); // NEW
    /** Reuse source invalidation only when membership, device authority or pending admission actually changes. */ // NEW
    function observeMembership(identityId, entry, current) { // NEW
        const key = identityId + ':' + entry.id, hash = digest(canonical([[...current.members].sort(), communityDevices(current), current.administrators, current.community.admissionPolicy, Object.keys(current.communityMemberRequests || {}).sort(), current.archived])); // NEW
        if (membershipPositions.get(key) !== hash) { membershipPositions.set(key, hash); events.emit('status', { identityId, membershipChanged: true }); } // NEW
    } // NEW
    async function refreshInternal(identityId) { // NEW
        if (!capabilities.communities) return; // CHANGE: disabled capabilities must not resolve identity paths or retained registrations.
        const pendingErrors = []; for (const record of await library.verifiedRecords(identityId, path.join(privateArea(identityId), 'pending-registrations'), pendingErrors)) { if (record.payload.kind !== 'community-pending-registration') continue; try { await register(identityId, record.payload.entry, record.payload.refreshBootstrap); } catch (error) { if (error.code !== 'COMMUNITY_PENDING') onDiagnostic(error); } } // NEW
        if (!capabilities.communities) return; // NEW: keep retained communities inactive without reading their journals.
        const daemon = await identities.transport(identityId), errors = [], verifiedCatalog = await library.catalog(identityId, errors); // CHANGE: a pass reuses signed entries, never cached command authority.
        for (const entry of verifiedCatalog) { // CHANGE
            try { // NEW
                const located = await library.communitySource(identityId, entry.diagramId, verifiedCatalog); // CHANGE
                const info = await located.daemon.communities.garden({ shareId: entry.shareId, probeOnly: true }); // CHANGE: ordinary private gardens do not acquire community files during background scans.
                if (!info?.proof) continue; verifyGardenEvidence(info.proof, entry); // NEW
                const bootstrap = info.bootstrap, b = bootstrap?.payload; // NEW
                if (b?.data?.entry && b.data.communityId === info.proof.payload.binding?.communityId && evidenceSigner(info.proof, bootstrap, true)) await register(identityId, { ...b.data.entry, directoryDevices: b.data.directoryDevices || [], bootstrapEvidence: info.proof, bootstrapAnchor: { shareId: entry.shareId, diagramId: entry.diagramId, genesisCoordinatorPublicKey: entry.genesisCoordinatorPublicKey || entry.coordinatorPublicKey }, initialEvidence: [info.proof] }, false, null, await located.daemon.projectProofRepository(entry.shareId)); // CHANGE: a later joined project owns the retained founder graph needed to register its pinned directory.
            } catch (error) { onDiagnostic(error); errors.push(error.message); } // NEW
        } // NEW
        const session = identities.session(); // CHANGE
        if (session?.identityId === identityId) await retryOperations(session, errors, verifiedCatalog); // CHANGE: retries do not mutate the garden catalog.
        for (const entry of await registrations(identityId)) { // NEW
            try { // NEW
                let current = await state(identityId, entry); const base = directory(identityId, entry.id); // NEW
                if (session?.identityId === identityId && current.members.has(identityId) && current.explicitMembers?.[identityId] && identities.publicAuthority) { // NEW
                    const proof = await identities.publicAuthority(); // NEW
                    if (canonical(proof.records) !== canonical(current.explicitMembers[identityId].records)) { // NEW
                        const id = 'authority-' + digest(canonical(proof)), daemon = await identities.transport(identityId), request = await daemon.communities.sign({ version: 1, id, kind: 'community-member-request', communityId: entry.id, communityAnchor: entry.genesisHash, identityProof: proof }); // NEW
                        await append(identityId, entry, 'member-refresh', { request }, 'membership-' + id); current = await state(identityId, entry); // NEW
                    } // NEW
                } // NEW
                observeMembership(identityId, entry, current); // NEW
                const pendingGardens = current.admissions.filter(a => a.status === 'pending').map(a => ({ anchor: a.record.payload.data.anchor })); // NEW
                for (const g of [...current.gardens, ...pendingGardens, ...(current.detachments || [])]) { // CHANGE
                    const located = await library.communitySource(identityId, g.anchor.diagramId, verifiedCatalog); if (!located) continue; // CHANGE
                    const info = await located.daemon.communities.garden({ shareId: g.anchor.shareId }); // NEW
                    if (!info?.proof) continue; // CHANGE
                    await publishGardenEvidence(identityId, entry, g.anchor, located, info.proof, [...current.gardens, ...(current.detachments || [])].some(garden => garden.anchor.shareId === g.anchor.shareId)); // CHANGE
                } // NEW
                current = await state(identityId, entry); // NEW
                const devices = communityDirectoryDevices(current);
                const gardenDevices = new Set(current.gardens.flatMap(g => current.evidence.get(g.anchor.shareId)?.payload.members.flatMap(m => m.devices.map(d => d.deviceId)) || []));
                const bootstrapData = { communityId: entry.id, entry: { id: entry.id, genesis: entry.genesis, genesisHash: entry.genesisHash, anchor: entry.anchor }, directoryDevices: devices.filter(id => gardenDevices.has(id)) };
                const snapshotHash = communityHash(bootstrapData); // NEW
                for (const g of current.gardens) { // NEW
                    const located = await library.communitySource(identityId, g.anchor.diagramId, verifiedCatalog); if (!located) continue; // CHANGE
                    const info = await located.daemon.communities.garden({ shareId: g.anchor.shareId, identityId }).catch(() => null); // NEW
                    if (info?.canAdminister && (info.bootstrap?.payload?.data?.snapshotHash !== snapshotHash || !evidenceSigner(info.proof, info.bootstrap, true))) await located.daemon.communities.command({ shareId: g.anchor.shareId, identityId, id: 'bootstrap-' + communityHash({ snapshotHash, identityId, deviceId: (await located.daemon.communities.endpoint()).payload.deviceId }), kind: 'bootstrap', data: { ...bootstrapData, snapshotHash } }); // CHANGE
                } // NEW
                let bootstrapEligible = false; // NEW
                if (entry.bootstrapEvidence && (!current.evidence.has(entry.bootstrapAnchor.shareId) || entry.bootstrapEvidence.payload.revision > current.evidence.get(entry.bootstrapAnchor.shareId).payload.revision)) { // NEW
                    await prepareGardenEvidence(entry.bootstrapEvidence, entry.bootstrapAnchor, { repository: await daemon.communities.proofRepositoryFor(entry) }); verifyGardenEvidence(entry.bootstrapEvidence, entry.bootstrapAnchor); // CHANGE
                    const located = await library.communitySource(identityId, entry.bootstrapAnchor.diagramId, verifiedCatalog), local = await located?.daemon.communities.garden({ shareId: entry.bootstrapAnchor.shareId }); // CHANGE
                    const proof = local?.proof || entry.bootstrapEvidence; // NEW
                    bootstrapEligible = proof.payload.binding?.communityId === entry.id && proof.payload.members.some(m => m.identityId === identityId); // NEW
                    if (bootstrapEligible) devices.push(...(entry.directoryDevices || []), ...proof.payload.members.flatMap(m => m.devices.map(d => d.deviceId))); // NEW
                } // NEW
                await daemon.configureMetadataChannel({ kind: 'community', id: entry.id, directory: base, devices, disabled: !bootstrapEligible && (current.archived || !current.members.has(identityId)) }); // CHANGE: a verified joined garden can bootstrap transport before the remaining directory records arrive.
                await discoverRequests(identityId, entry, current, verifiedCatalog); // CHANGE
                // Clear garden-side bindings after an authorized community detachment arrives. // NEW
                const detached = [...(current.detachments || []).map(item => item.anchor.diagramId), ...current.admissions.filter(a => current.archived && a.status === 'pending').map(a => a.record.payload.data.anchor.diagramId)]; // CHANGE: checkpointed unapplied effects replace lifetime journal scans.
                for (const diagramId of detached.filter(id => !current.gardens.some(g => g.anchor.diagramId === id))) { // NEW
                    const located = await library.communitySource(identityId, diagramId, verifiedCatalog); if (!located) continue; // CHANGE
                    const info = await located.daemon.communities.garden({ shareId: located.entry.shareId, identityId }).catch(() => null); // NEW
                    if (info?.canAdminister && info.proof?.payload.binding?.communityId === entry.id) await located.daemon.communities.command({ shareId: located.entry.shareId, identityId, kind: 'unbind', data: { communityId: entry.id } }); // NEW
                } // NEW
            } catch (error) { onDiagnostic(error); errors.push(error.message); } // NEW
        } // NEW
        const activeSession = identities.session(); // NEW
        if (activeSession?.identityId === identityId && library.accessNotices) for (const notice of await library.accessNotices.pending(activeSession)) { // NEW
            try { await deliverNoticeRequest(activeSession, notice); } catch (error) { errors.push(error.message); } // NEW
        } // NEW: resume fixed queued intents inside existing maintenance, without another polling loop.
        await processRequests(identityId, errors); warnings.set(identityId, [...new Set(errors)]); // CHANGE: grants use fresh lookups because they may change the garden catalog.
    } // NEW
    async function refresh(identityId) { return run(async () => { await refreshInternal(identityId); events.emit('status'); }); } // NEW
    /** Request replicas retain only metadata obtained through this pinned community or its two explicit project routes. */ // NEW
    async function requestEvidence(identityId, subscription, value = subscription, publish = false) { // NEW
        const entry = (await registrations(identityId)).find(candidate => candidate.id === subscription.communityId); // NEW
        if (!entry) throw Object.assign(new Error('The request community trust anchor is pending.'), { code: 'PROOF_PENDING' }); // NEW
        const daemon = await identities.transport(identityId), community = await daemon.communities.proofRepositoryFor(entry); // NEW
        const metadata = ref => ['record', 'index'].includes(ref.kind) && (ref.scope.kind === 'project' || ref.scope.kind === 'community' && ref.scope.id === entry.id); // NEW
        const repository = createProofRepository({ directory: path.join(requestDirectory(identityId, subscription.id), '.trellis', 'proofs'), scope: { kind: 'community', id: entry.id }, writeImmutable: writeProofImmutable, verification: community.verification, authorizeOrigin: async ({ ref, purpose }) => metadata(ref) && ['read', 'retain'].includes(purpose) }); // NEW
        const projects = new Map(); // NEW
        if (publish) for (const anchor of [subscription.sourceAnchor, subscription.targetAnchor].filter(Boolean)) { // CHANGE
            const located = await library.communitySource(identityId, anchor.diagramId); // NEW
            if (located?.entry?.shareId === anchor.shareId && located.daemon.projectProofRepository) projects.set(anchor.shareId, located.daemon.projectProofRepository(anchor.shareId)); // NEW
        } // NEW
        const source = { // NEW
            async readBytes(ref, budget) { // NEW
                if (!metadata(ref)) throw Object.assign(new Error('The request cannot read this evidence scope.'), { code: 'PROOF_SCOPE' }); // NEW
                for (const candidate of [repository, projects.get(ref.scope.id), community].filter(Boolean)) { // NEW
                    try { return await candidate.readBytes(ref, budget); } catch (error) { if (!['ENOENT', 'PROOF_PENDING'].includes(error.code)) throw error; } // NEW
                } // NEW
                throw Object.assign(new Error('Request evidence dependencies are still arriving.'), { code: 'PROOF_PENDING', ref }); // NEW
            }, // NEW
            async describe(scope, kind, hash) { // NEW
                for (const candidate of [repository, projects.get(scope.id), community].filter(Boolean)) { // NEW
                    try { return await candidate.describe(scope, kind, hash); } catch (error) { if (!['ENOENT', 'PROOF_PENDING'].includes(error.code)) throw error; } // NEW
                } // NEW
                throw Object.assign(new Error('Request evidence index paths are still arriving.'), { code: 'PROOF_PENDING' }); // NEW
            } // NEW
        }; // NEW
        const input = { sourceAnchor: subscription.sourceAnchor, targetAnchor: subscription.targetAnchor, value }, budget = proofBudget(); // NEW
        for (const ref of proofInputReferences(input)) await repository.retain(ref, source, { budget, authorizeDependency: metadata }); // NEW: immutable dependencies precede every referring subscription, policy and encrypted message.
        await repository.run(() => prepareProofInput(input, { repository, entries: [entry], budget })); // NEW: pure permission checks receive native verified project handles, never an expanded history.
        return repository; // CHANGE: native grant acceptance can retain verified bootstrap dependencies before reconnecting directory transport.
    } // NEW
    async function requestSubscriptions(identityId, includeArchives = false) { // CHANGE
        const devices = (await identities.state(identityId)).devices.map(device => ({ deviceId: device.syncthingId, publicKey: device.sharingPublicKey })).filter(device => device.deviceId && device.publicKey); // CHANGE
        const active = await currentIndex(identityId, path.join(identities.metadataRoot(identityId), 'community-active-requests'), identityId + ':active-requests', devices); // CHANGE
        if (!includeArchives) return prepareSubscriptions(identityId, active); // CHANGE
        const local = await records(path.join(privateArea(identityId), 'request-subscriptions')); // CHANGE: retained history is read only by explicit request browsing.
        const signed = await library.verifiedRecords(identityId, path.join(identities.metadataRoot(identityId), 'community-request-subscriptions'), []); // CHANGE
        return prepareSubscriptions(identityId, [...local, ...signed.filter(record => record.payload.kind === 'community-request-subscription').map(record => record.payload.subscription), ...active]); // CHANGE
    } // CHANGE
    /** Missing dependencies leave the original durable subscription pending for the next maintenance pass. */ // NEW
    async function prepareSubscriptions(identityId, values) { // NEW
        const result = []; for (const subscription of new Map(values.map(value => [value.id, value])).values()) { // NEW
            try { await requestEvidence(identityId, subscription); result.push(subscription); } catch (error) { // CHANGE
                if (['PROOF_PENDING', 'ENOENT', 'PEER_DEPENDENCY_PENDING'].includes(error.code)) { // NEW: signed identity metadata can reconnect its exact encrypted request lane before dependencies arrive.
                    const endpoints = subscription.endpoints || []; if (endpoints.length <= 512 && endpoints.every(endpoint => endpoint?.payload?.schema === COMMUNITY_VERSION && endpoint.payload.kind === 'community-endpoint' && verifyRecord(endpoint, endpoint.payload.publicKey))) await (await identities.transport(identityId)).configureMetadataChannel({ kind: 'access-request', id: subscription.id, directory: requestDirectory(identityId, subscription.id), devices: endpointDevices(endpoints) }); // NEW
                } onDiagnostic(error); // NEW
            } // CHANGE
        } return result; // NEW
    } // NEW
    async function finishSubscription(identityId, subscription) { // CHANGE
        await publishIndex(identityId, path.join(identities.metadataRoot(identityId), 'community-active-requests'), identityId + ':active-requests', subscription.id, null); // CHANGE
        await publishIndex(identityId, path.join(directory(identityId, subscription.communityId), 'requests'), subscription.communityId + ':requests', subscription.id, null); // CHANGE
    } // CHANGE
    async function subscribe(identityId, subscription, verifiedCatalog) { // CHANGE
        await requestEvidence(identityId, subscription, subscription, true); // NEW
        await immutable(path.join(privateArea(identityId), 'request-subscriptions', safeId(subscription.id) + '.json'), subscription); // NEW
        await publishIndex(identityId, path.join(identities.metadataRoot(identityId), 'community-active-requests'), identityId + ':active-requests', subscription.id, subscription); // CHANGE
        const publishedPath = path.join(privateArea(identityId), 'published-subscriptions', safeId(subscription.id) + '.json'); // CHANGE
        if (identities.session()?.identityId === identityId && !await read(publishedPath)) { // CHANGE: exact private publication intent replaces lifetime subscription enumeration.
            const record = await identities.signAction('community-request-subscription', { subscription }); await immutable(path.join(identities.metadataRoot(identityId), 'community-request-subscriptions', record.payload.id + '.json'), record); await atomicJson(publishedPath, { id: subscription.id, recordId: record.payload.id }); // CHANGE
        } // NEW
        const recipients = await requestRecipients(identityId, subscription, verifiedCatalog); // CHANGE
        await (await identities.transport(identityId)).configureMetadataChannel({ kind: 'access-request', id: subscription.id, directory: requestDirectory(identityId, subscription.id), devices: endpointDevices(recipients) }); // CHANGE
    } // NEW
    /** Apply coordinator-signed access changes to request transport as well as message encryption. */ // NEW
    async function requestRecipients(identityId, subscription, verifiedCatalog) { // CHANGE
        await requestEvidence(identityId, subscription); verifyGardenEvidence(subscription.targetEvidence, subscription.targetAnchor); // CHANGE
        const policies = (await currentIndex(identityId, path.join(requestDirectory(identityId, subscription.id), 'policies'), subscription.id + ':policies', subscription.endpoints.map(endpoint => endpoint.payload))).filter(r => r.kind === 'request-policy'), candidates = [{ evidence: subscription.targetEvidence, endpoints: subscription.endpoints }]; // NEW
        const located = await library.communitySource(identityId, subscription.diagramId, verifiedCatalog), local = await located?.daemon.communities.garden({ shareId: subscription.shareId }); // CHANGE
        if (local?.proof) { // NEW
            const endpoints = local.proof.payload.deleted ? subscription.endpoints : await located.daemon.communities.endpoints({ shareId: subscription.shareId }); // NEW
            const policy = { kind: 'request-policy', evidence: local.proof, endpoints }; // NEW
            await requestEvidence(identityId, subscription, policy, true); // NEW
            await publishIndex(identityId, path.join(requestDirectory(identityId, subscription.id), 'policies'), subscription.id + ':policies', 'policy', policy); policies.push(policy); // NEW
        } // NEW
        for (const policy of policies) { try { await requestEvidence(identityId, subscription, policy); verifyGardenEvidence(policy.evidence, subscription.targetAnchor); candidates.push(policy); } catch (_) { /* A participant cannot forge the coordinator's current policy. */ } } // NEW
        candidates.sort((a, b) => b.evidence.payload.revision - a.evidence.payload.revision); // NEW
        const latest = candidates[0], allowed = latest.evidence.payload.members.filter(m => m.manager).flatMap(m => m.devices); // NEW
        if (latest.evidence.payload.deleted) allowed.push({ deviceId: latest.evidence.payload.descriptor.coordinatorDeviceId, publicKey: latest.evidence.payload.descriptor.coordinatorPublicKey }); // NEW
        const requesterDevices = subscription.sourceEvidence.payload.members.find(m => m.identityId === subscription.requesterIdentityId)?.devices || []; // NEW
        const endpoints = [...new Map([...subscription.endpoints, ...latest.endpoints].filter(e => verifyRecord(e, e.payload.publicKey) && [...allowed, ...requesterDevices].some(d => d.deviceId === e.payload.deviceId && d.publicKey === e.payload.publicKey)).map(e => [e.payload.deviceId, e])).values()]; // NEW
        return endpoints; // NEW
    } // NEW
    async function discoverRequests(identityId, entry, current, verifiedCatalog) { // CHANGE
        for (const marker of await currentIndex(identityId, path.join(directory(identityId, entry.id), 'requests'), entry.id + ':requests', communityDevices(current))) { // NEW
            try { // NEW
                const s = marker.payload.data; await requestEvidence(identityId, s); verifyRequestSource(s.sourceEvidence, s.sourceAnchor, entry.id); // CHANGE
                if (!requestSourceSigner(s.sourceEvidence, marker) || marker.payload.kind !== 'request-channel' || marker.payload.communityId !== entry.id || s.requesterIdentityId !== marker.payload.actorIdentityId || (independentRequestSource(s.sourceEvidence) ? !current.members.has(s.requesterIdentityId) : !current.gardens.some(g => g.anchor.shareId === s.sourceAnchor.shareId && g.anchor.genesisCoordinatorPublicKey === s.sourceAnchor.genesisCoordinatorPublicKey))) continue; // CHANGE
                const garden = current.gardens.find(g => g.anchor.shareId === s.shareId && g.anchor.diagramId === s.diagramId); // NEW
                if (!garden || canonical(garden.anchor) !== canonical(s.targetAnchor)) continue; verifyGardenEvidence(s.targetEvidence, garden.anchor); // NEW
                const target = current.evidence.get(s.shareId)?.payload; // NEW
                if (marker.payload.actorIdentityId !== identityId && !target?.members.some(m => m.identityId === identityId && m.manager)) continue; // NEW
                await subscribe(identityId, { ...s, marker, communityId: entry.id }, verifiedCatalog); // CHANGE
            } catch (_) { /* Unverifiable advertisements cannot configure folders. */ } // NEW
        } // NEW
    } // NEW
    /** Delivery is retryable; only the signed, encrypted durable intent consumes a loss-cycle opportunity. */ // NEW
    async function deliverAccessRequest(session, intent) { // NEW
        const { subscription, request, communityProof, marker } = intent; assertLogin(session); // NEW
        await subscribe(session.identityId, subscription); assertLogin(session); // NEW
        await send(session.identityId, subscription, { kind: 'request', request, communityProof }); assertLogin(session); // NEW
        await immutable(path.join(directory(session.identityId, subscription.communityId), 'requests', marker.payload.id + '.json'), marker); // NEW
        await publishIndex(session.identityId, path.join(directory(session.identityId, subscription.communityId), 'requests'), subscription.communityId + ':requests', subscription.id, marker); // NEW
    } // NEW
    async function deliverNoticeRequest(session, notice) { // NEW
        if (!notice.request?.envelope || notice.request.delivered || notice.request.conflict) return; // NEW
        const intent = await library.accessNotices.openIntent(session, notice); // NEW
        if (communityHash(intent) !== notice.request.intentHash || intent.subscription.id !== notice.request.requestId) throw new Error('The saved access request could not be verified.'); // NEW
        await deliverAccessRequest(session, intent); await library.accessNotices.requestTransition(session, notice.lossId, notice.request.requestId, 'delivered'); // NEW
    } // NEW
    async function requestAccess(input) { return run(async () => { // CHANGE
        const session = await own(); let notice = await library.accessNotices?.current(session, 'garden', input.diagramId); // CHANGE
        const savedProfile = identities.getProfile ? await identities.getProfile(session) : { profile: input.projectProfile }; assertLogin(session); // NEW
        const projectProfile = globalThis.TrellisPersonalProfile.snapshot(savedProfile.profile || {}); // NEW: validate before signing or publishing any request details.
        if (input.lossId && (notice?.restored || notice?.lossId !== input.lossId) || notice && !notice.restored && notice.dismissed) throw new Error('Access status changed. Reload before requesting access.'); // NEW
        if (notice && !notice.restored && notice.request) { // NEW
            if (!notice.request.delivered) await deliverNoticeRequest(session, notice).catch(onDiagnostic); // NEW
            return { ok: true, id: notice.request.requestId, status: notice.request.status }; // NEW
        } // NEW
        const { entry, current } = await visible(session.identityId, input.communityId); // CHANGE
        if (library.accessNotices) { // NEW: older callers cannot bypass a cycle by omitting its ID or skipping the library listing.
            const listing = await readListing(session); notice = await library.accessNotices.current(session, 'garden', input.diagramId); // CHANGE
            if (input.lossId && (notice?.restored || notice?.lossId !== input.lossId) || notice && !notice.restored && notice.dismissed) throw new Error('Access status changed. Reload before requesting access.'); // CHANGE
            if (notice?.restored && listing.accessNotices.some(n => n.lossId === notice.lossId && !n.inactive)) throw new Error('Your garden access was restored. Reload the library before requesting access.'); // NEW: an older directory denial cannot reopen the normal request path after verified restoration.
            if (notice && !notice.restored && notice.request) return { ok: true, id: notice.request.requestId, status: notice.request.status }; // NEW
        } // NEW
        const target = current.gardens.find(g => g.anchor.diagramId === input.diagramId); if (!target) throw new Error('Garden is not listed in this community.'); // NEW
        const priorCycles = notice && !notice.restored && library.accessNotices ? (await library.accessNotices.read(session)).records.map(r => r.payload.notice).filter(n => n?.operation === 'request' && n.lossId !== notice.lossId) : []; // NEW
        const existing = (await listRequestsInternal(session.identityId)).requests.find(r => r.diagramId === input.diagramId && r.requesterIdentityId === session.identityId && ['queued', 'waiting', 'pending'].includes(r.status) && !priorCycles.some(n => n.requestId === r.id)); // CHANGE: an unfinished request from a previous restored cycle cannot consume the new opportunity.
        if (existing) { if (notice && !notice.restored) await library.accessNotices.queueRequest(session, { entityId: input.diagramId, lossId: notice.lossId, requestId: existing.id, status: existing.status }); return { ok: true, id: existing.id, status: existing.status }; } // NEW
        if (!Object.hasOwn(COMMUNITY_PRESETS, input.preset || 'gardener')) throw new Error('Choose a valid access role.'); // NEW
        const targetEvidence = current.evidence.get(target.anchor.shareId); // NEW
        if (targetEvidence.payload.members.some(m => m.identityId === session.identityId)) throw new Error('You already have garden access.'); // NEW
        const daemon = await identities.transport(session.identityId), ownEndpoint = await daemon.communities.endpoint(); // NEW
        const sourceEvidence = eligibleCommunityRequestSource(current, session.identityId, ownEndpoint.payload); if (!sourceEvidence) throw new Error('This device must have approved community membership before requesting access.'); // CHANGE
        const managers = targetEvidence.payload.members.filter(m => m.manager).flatMap(m => m.devices); // NEW
        const available = await currentIndex(session.identityId, path.join(directory(session.identityId, entry.id), 'endpoints'), entry.id + ':endpoints', communityDevices(current)); // NEW
        const endpoints = [ownEndpoint, ...available.filter(e => managers.some(d => e.payload.deviceId === d.deviceId && verifyRecord(e, d.publicKey)))]; // NEW
        if (endpoints.length < 2) throw new Error('Garden managers have not published request endpoints yet. Refresh when a manager connects.'); // NEW
        const workerId = notice && !notice.restored ? (await library.getEntry(input.diagramId)).workerId : makeId(); // NEW
        const id = notice && !notice.restored ? 'access-' + notice.lossId : makeId(), request = await signed(session.identityId, current, 'access-request', { diagramId: target.anchor.diagramId, shareId: target.anchor.shareId, name: projectProfile?.displayName || session.username, ...(projectProfile === undefined ? {} : { projectProfile }), workerId, preset: input.preset || 'gardener', note: communityText(input.note || '', 4000), devices: sourceEvidence.payload.members.find(m => m.identityId === session.identityId).devices }, id); // CHANGE
        if (!requestSourceSigner(sourceEvidence, request)) throw new Error('This device must have approved community membership before requesting access.'); // CHANGE
        const sourceAnchor = independentRequestSource(sourceEvidence) ? null : current.gardens.find(g => g.anchor.shareId === sourceEvidence.payload.descriptor.shareId).anchor; // CHANGE
        const communityProof = await daemon.communities.current({ entry, operation: 'proof', selection: { shareId: target.anchor.shareId, diagramIds: sourceAnchor ? [sourceAnchor.diagramId] : [], identityIds: [session.identityId], deviceIds: request.payload.data.devices.map(device => device.deviceId) } }); // CHANGE: preserve exact identity/device facts for independent members.
        const subscription = { id, requestHash: communityHash(request), diagramId: target.anchor.diagramId, shareId: target.anchor.shareId, gardenName: target.name, communityId: entry.id, endpoints, sourceEvidence, sourceAnchor, targetEvidence, targetAnchor: target.anchor, requesterIdentityId: session.identityId }; // CHANGE
        const marker = await signed(session.identityId, current, 'request-channel', { ...subscription }, id + '-channel'); // NEW
        const intent = { subscription, request, communityProof, marker }; assertLogin(session); // NEW
        if (notice && !notice.restored) { // NEW
            const queued = await library.accessNotices.queueRequest(session, { entityId: input.diagramId, lossId: notice.lossId, requestId: id, intent }); // NEW
            await deliverNoticeRequest(session, { ...notice, request: queued }).catch(onDiagnostic); // NEW: a delivery failure after durable queueing retains the same operation and status.
            return { ok: true, id: queued.requestId, status: queued.status }; // NEW
        } // NEW
        await deliverAccessRequest(session, intent); // CHANGE
        return { ok: true, id, status: 'queued' }; // NEW
    }); } // NEW
    async function archiveMessage(identityId, subscription, value) { // NEW
        if (identities.session()?.identityId !== identityId) return; // NEW
        const messageId = communityHash(value), folder = path.join(identities.metadataRoot(identityId), 'community-message-archives', safeId(subscription.id)), filename = path.join(folder, messageId + '.json'); // NEW
        if (await read(filename)) return; // NEW
        const envelope = await identities.communityArchive('seal', value, 'trellis-community-request:' + subscription.id + ':' + messageId), record = await identities.signAction('community-message-archive', { requestId: subscription.id, messageId, envelope }); // NEW
        if (record.payload.identityId !== identityId) throw new Error('The active identity changed while retaining a private request.'); // NEW
        await immutable(filename, record); // NEW
    } // NEW
    async function messages(identityId, subscription, includeArchives = false) { // NEW
        const daemon = await identities.transport(identityId), result = []; // NEW
        for (const record of await currentIndex(identityId, path.join(requestDirectory(identityId, subscription.id), 'messages'), subscription.id + ':messages', subscription.endpoints.map(endpoint => endpoint.payload))) { // NEW
            try { // NEW
                const message = await daemon.communities.open(record, subscription.id); // NEW
                if (message && (message.kind !== 'request' || communityHash(message.request) === subscription.requestHash)) { await requestEvidence(identityId, subscription, message); await archiveMessage(identityId, subscription, message); result.push({ ...message, envelopeId: communityHash(message) }); } // CHANGE: inner signatures authorize messages; paired manager devices may have newer transport keys.
            } catch (_) { /* Corrupt messages never authorize garden access. */ } // NEW
        } // NEW
        if (includeArchives && identities.session()?.identityId === identityId) for (const archive of await library.verifiedRecords(identityId, path.join(identities.metadataRoot(identityId), 'community-message-archives', safeId(subscription.id)), [])) { // NEW
            try { // NEW
                const p = archive.payload; if (p.kind !== 'community-message-archive' || p.requestId !== subscription.id || result.some(m => m.envelopeId === p.messageId)) continue; // NEW
                const value = await identities.communityArchive('open', p.envelope, 'trellis-community-request:' + subscription.id + ':' + p.messageId); // NEW
                if (communityHash(value) === p.messageId && (value.kind !== 'request' || communityHash(value.request) === subscription.requestHash)) { await requestEvidence(identityId, subscription, value); result.push({ ...value, envelopeId: p.messageId, archiveOnly: true }); } // NEW
            } catch (_) { /* Invalid archives do not replace authentic peer messages. */ } // NEW
        } // NEW
        return result; // NEW
    } // NEW
    async function send(identityId, subscription, value) { // NEW
        await requestEvidence(identityId, subscription, value, true); // NEW
        const daemon = await identities.transport(identityId), record = await daemon.communities.seal(value, await requestRecipients(identityId, subscription), subscription.id); // CHANGE
        await immutable(path.join(requestDirectory(identityId, subscription.id), record.payload.id + '.json'), record); await publishIndex(identityId, path.join(requestDirectory(identityId, subscription.id), 'messages'), subscription.id + ':messages', value.kind, record); // NEW
        await archiveMessage(identityId, subscription, value); // NEW
    } // NEW
    /** Receipts must match the pinned garden chain; a request participant cannot mint a grant. */ // NEW
    function validResult(subscription, message) { // NEW
        try { // NEW
            if (message.kind !== 'result') return false; verifyGardenEvidence(message.evidence, subscription.targetAnchor); // NEW
            const p = message.receipt?.payload, evidence = message.evidence.payload; // NEW
            if (p?.schema !== COMMUNITY_VERSION || p.kind !== 'access-granted' || p.requestId !== subscription.id || !verifyRecord(message.receipt, evidence.descriptor.coordinatorPublicKey) || canonical(p.descriptor) !== canonical(evidence.descriptor)) return false; // NEW
            return p.status === 'unavailable' ? evidence.deleted === true || p.reasonCode === 'ACCOUNT_SUSPENDED' && !evidence.members.some(m => m.identityId === subscription.requesterIdentityId) : evidence.members.some(m => m.identityId === subscription.requesterIdentityId && m.userId === p.workerId); // CHANGE
        } catch (_) { return false; } // NEW
    } // NEW
    function validDecision(subscription, message) { // NEW
        try { const proof = message.decisionEvidence || subscription.targetEvidence; verifyGardenEvidence(proof, subscription.targetAnchor); return message.kind === 'decision' && message.decision?.payload?.data?.requestId === subscription.id && !!evidenceSigner(proof, message.decision)?.manager; } catch (_) { return false; } // NEW
    } // NEW
    function validReceived(subscription, message) { // NEW
        try { verifyGardenEvidence(message.evidence, subscription.targetAnchor); return message.kind === 'received' && message.receipt?.payload?.requestId === subscription.id && !!evidenceSigner(message.evidence, message.receipt)?.manager; } catch (_) { return false; } // NEW
    } // NEW
    async function decideAccess(input) { return run(async () => { // NEW
        const session = await own(), subscription = (await requestSubscriptions(session.identityId, true)).find(s => s.id === input.requestId); if (!subscription) throw new Error('Access request is unavailable.'); // NEW
        const all = await messages(session.identityId, subscription, true), request = all.find(m => m.kind === 'request')?.request; if (!request) throw new Error('Waiting for the access request to synchronize.'); // NEW
        if (all.some(m => validResult(subscription, m) || validDecision(subscription, m))) throw new Error('This request already has a decision.'); // CHANGE: forged participant messages cannot block an authorized decision.
        const located = await source(session.identityId, subscription.diagramId), scopes = input.scopes || []; // NEW
        const preset = input.preset || request.payload.data.preset; // CHANGE
        if (input.approved && !Object.hasOwn(COMMUNITY_PRESETS, preset)) throw new Error('Choose a valid access role.'); // CHANGE
        if (input.approved && (!scopes.length || scopes.some(s => !located.info.scopes.some(c => c.id === s.id && c.pageId === (s.pageId || ''))))) throw new Error('Choose scopes you are authorized to manage.'); // NEW
        if (input.approved && preset === 'coordinator' && scopes.some(s => located.info.scopes.find(c => c.id === s.id && c.pageId === (s.pageId || ''))?.canGrantCoordinator === false)) throw new Error('Only the garden owner or a project admin may grant collaboration coordination.'); // CHANGE: reject before publishing an irreversible access decision.
        const proof = located.info.proof; if (!proof?.payload.members.some(m => m.identityId === session.identityId && m.manager)) throw new Error('Garden access-manager permission is required.'); // NEW
        const decision = await located.daemon.communities.sign({ schema: COMMUNITY_VERSION, id: makeId(), kind: 'access-decision', actorIdentityId: session.identityId, data: { requestId: input.requestId, requestHash: communityHash(request), shareId: subscription.shareId, approved: !!input.approved, preset, scopes, note: communityText(input.note || '', 4000) } }); // CHANGE
        await send(session.identityId, subscription, { kind: 'decision', decision, decisionEvidence: proof }); await processRequests(session.identityId, []); // CHANGE
        return { ok: true, status: input.approved ? 'waiting' : 'denied' }; // NEW
    }); } // NEW
    async function processRequests(identityId, errors) { // NEW
        const noticeStatuses = new Map(); // NEW
        for (const subscription of await requestSubscriptions(identityId)) { // NEW
            try { // NEW
                await subscribe(identityId, subscription); const all = await messages(identityId, subscription), request = all.find(m => m.kind === 'request')?.request; // NEW
                if (!request || !requestSourceSigner(subscription.sourceEvidence, request) || request.payload.id !== subscription.id) continue; // CHANGE
                const daemon = await identities.transport(identityId), localEndpoint = await daemon.communities.endpoint(); // NEW
                if (subscription.endpoints.some(e => e.payload.deviceId === localEndpoint.payload.deviceId)) for (const message of all.filter(m => m.archiveOnly)) { // NEW
                    const relayPath = path.join(privateArea(identityId), 'relayed', safeId(localEndpoint.payload.deviceId) + '-' + message.envelopeId + '.json'); // NEW
                    if (!await read(relayPath)) { const { envelopeId, archiveOnly, ...value } = message; await send(identityId, subscription, value); await immutable(relayPath, { ok: true }); } // NEW
                } // NEW
                const result = all.find(m => validResult(subscription, m)); // CHANGE
                if (identityId === subscription.requesterIdentityId && all.some(m => validReceived(subscription, m))) noticeStatuses.set(subscription.id, 'pending'); // NEW
                if (result) { // NEW
                    const payload = result.receipt.payload; // NEW
                    if (identityId === subscription.requesterIdentityId) noticeStatuses.set(subscription.id, payload.status); // NEW
                    if (payload.status !== 'unavailable' && identityId === subscription.requesterIdentityId) { // NEW
                        if (payload.community && payload.community.id === result.evidence.payload.binding?.communityId) { const sourceProofs = await requestEvidence(identityId, subscription, result); await register(identityId, { ...payload.community, initialEvidence: [...(payload.community.initialEvidence || []), result.evidence], bootstrapEvidence: result.evidence, bootstrapAnchor: subscription.targetAnchor, directoryDevices: [...new Set([...(payload.community.directoryDevices || []), ...result.evidence.payload.members.flatMap(member => member.devices.map(device => device.deviceId))])] }, true, null, sourceProofs); } // CHANGE: signed private approval reconnects only after its original pinned evidence dependencies are retained.
                        if (identities.session()?.identityId === identityId) await library.acceptCommunityGrant(payload); // NEW
                    } // CHANGE
                    await finishSubscription(identityId, subscription); continue; // CHANGE
                } // NEW
                const located = await library.communitySource(identityId, subscription.diagramId); // NEW
                const info = await located?.daemon.communities.garden({ shareId: subscription.shareId }); // NEW
                if (info?.proof?.payload.members.some(m => m.identityId === identityId && m.manager) && !all.some(m => validReceived(subscription, m))) { // NEW
                    const receipt = await located.daemon.communities.sign({ schema: COMMUNITY_VERSION, kind: 'request-received', requestId: subscription.id, actorIdentityId: identityId }); // NEW
                    if (evidenceSigner(info.proof, receipt)?.manager) await send(identityId, subscription, { kind: 'received', receipt, evidence: info.proof }); // NEW
                } // NEW
                if (info?.proof?.payload.deleted) { // NEW
                    const receipt = await located.daemon.communities.sign({ schema: COMMUNITY_VERSION, kind: 'access-granted', requestId: subscription.id, status: 'unavailable', descriptor: info.proof.payload.descriptor }); // NEW
                    if (verifyRecord(receipt, info.proof.payload.descriptor.coordinatorPublicKey)) await send(identityId, subscription, { kind: 'result', receipt, evidence: info.proof }); // NEW
                    continue; // NEW
                } // NEW
                const decisions = all.filter(m => validDecision(subscription, m)).sort((a, b) => a.decision.payload.id < b.decision.payload.id ? -1 : 1); // CHANGE
                if (!decisions.length) continue; const decision = decisions[0].decision; // NEW
                if (identityId === subscription.requesterIdentityId) noticeStatuses.set(subscription.id, decision.payload.data.approved ? 'waiting' : 'denied'); // NEW
                const decisionEvidence = all.find(m => m.kind === 'decision' && m.decision === decision)?.decisionEvidence || subscription.targetEvidence; // NEW
                verifyGardenEvidence(decisionEvidence, subscription.targetAnchor); // NEW
                if (!evidenceSigner(decisionEvidence, decision)?.manager) continue; if (!decision.payload.data.approved) { await finishSubscription(identityId, subscription); continue; } // CHANGE
                if (!located) continue; // CHANGE
                const grant = await located.daemon.communities.grant({ shareId: subscription.shareId, request, decision, communityProof: all.find(m => m.kind === 'request').communityProof, communityGenesisHash: (await registrations(identityId)).find(entry => entry.id === subscription.communityId)?.genesisHash, sourceEvidence: subscription.sourceEvidence, sourceAnchor: subscription.sourceAnchor }); // CHANGE
                if (grant.unavailable) { // NEW
                    const fresh = await located.daemon.communities.garden({ shareId: subscription.shareId }), receipt = await located.daemon.communities.sign({ schema: COMMUNITY_VERSION, kind: 'access-granted', requestId: subscription.id, status: 'unavailable', reasonCode: grant.reasonCode, descriptor: fresh.proof.payload.descriptor }); // NEW
                    if (verifyRecord(receipt, fresh.proof.payload.descriptor.coordinatorPublicKey)) { await send(identityId, subscription, { kind: 'result', receipt, evidence: fresh.proof }); await finishSubscription(identityId, subscription); } // NEW
                    continue; // NEW
                } // NEW
                if (!grant.ok) continue; // NEW
                const fresh = await located.daemon.communities.garden({ shareId: subscription.shareId }); // NEW
                const registration = (await registrations(identityId)).find(e => e.id === fresh.proof.payload.binding?.communityId); // NEW
                let community = null; // NEW
                if (registration) { await daemon.communities.current({ entry: registration, operation: 'evidence', proof: fresh.proof }); await daemon.communities.current({ entry: registration, operation: 'read' }); const current = await daemon.communities.current({ entry: registration, operation: 'directoryHead', identityId }); community = { id: registration.id, genesisHash: registration.genesisHash, genesis: registration.genesis, anchor: registration.anchor, directoryDevices: [current.coordinator.deviceId] }; } // CHANGE: publish the accepted grant's source evidence before advertising its directory membership.
                const receipt = await located.daemon.communities.sign({ schema: COMMUNITY_VERSION, kind: 'access-granted', requestId: subscription.id, status: 'approved', descriptor: fresh.proof.payload.descriptor, workerId: grant.workerId, ...(grant.viewerRole ? { viewerRole: grant.viewerRole } : {}), community }); // CHANGE
                await send(identityId, subscription, { kind: 'result', receipt, evidence: fresh.proof }); // CHANGE
            } catch (error) { onDiagnostic(error); errors.push('Access request: ' + error.message); } // NEW
        } // NEW
        const session = identities.session(); // NEW
        if (noticeStatuses.size && session?.identityId === identityId && library.accessNotices) { // NEW
            const snapshot = await library.accessNotices.read(session); // NEW
            for (const notice of snapshot.notices.values()) { const status = noticeStatuses.get(notice.request?.requestId); if (status && status !== notice.request.status) await library.accessNotices.requestTransition(session, notice.lossId, notice.request.requestId, status); } // NEW
        } // NEW: existing private-channel maintenance synchronizes statuses without another timer or archive replay.
    } // NEW
    async function listRequestsInternal(identityId) { // NEW
        const requests = []; // NEW
        for (const subscription of await requestSubscriptions(identityId, true)) { // NEW
            const all = await messages(identityId, subscription, true), request = all.find(m => m.kind === 'request')?.request; // NEW
            if (!request || !requestSourceSigner(subscription.sourceEvidence, request)) continue; // CHANGE
            const decision = all.filter(m => validDecision(subscription, m)).sort((a, b) => a.decision.payload.id < b.decision.payload.id ? -1 : 1)[0]?.decision; // CHANGE
            const result = all.find(m => validResult(subscription, m)); // CHANGE
            let scopes = [], canDecide = false; // NEW
            if (identityId !== subscription.requesterIdentityId) { const located = await library.communitySource(identityId, subscription.diagramId); const info = await located?.daemon.communities.garden({ shareId: subscription.shareId, identityId, readOnly: true }).catch(() => null); scopes = info?.scopes || []; canDecide = scopes.length > 0 && !decision && !result; } // NEW
            requests.push({ id: subscription.id, communityId: subscription.communityId, diagramId: subscription.diagramId, gardenName: subscription.gardenName, requesterIdentityId: subscription.requesterIdentityId, requesterName: request.payload.data.name, note: request.payload.data.note, preset: request.payload.data.preset, status: result ? result.receipt.payload.status : decision ? decision.payload.data.approved ? 'waiting' : 'denied' : identityId === subscription.requesterIdentityId && !all.some(m => validReceived(subscription, m)) ? 'queued' : 'pending', decisionNote: decision?.payload.data.note || '', canDecide, scopes }); // CHANGE
        } // NEW
        const session = identities.session(); // NEW
        if (session?.identityId === identityId && library.accessNotices) { // NEW
            const snapshot = await library.accessNotices.read(session); // NEW
            for (const notice of snapshot.notices.values()) { const request = requests.find(r => r.id === notice.request?.requestId && r.requesterIdentityId === identityId); if (request && request.status !== notice.request.status) await library.accessNotices.requestTransition(session, notice.lossId, request.id, request.status); } // CHANGE
        } // NEW
        return { ok: true, requests }; // CHANGE
    } // NEW
    /** Browsing reads verified completed state without waiting behind background mutations. */ // NEW
    async function listRequests() { if (!capabilities.communities) return { ok: true, requests: [], inactive: true }; const session = await own(), result = await listRequestsInternal(session.identityId); assertLogin(session); return result; } // CHANGE
    /** Project administrators request backup; community administrators review the actual receiving device separately. */ // CHANGE
    /** Expose only the command fields needed for inert rendering and the existing edit forms. */ // CHANGE
    async function listDirectoryReviews(input) { // CHANGE
        const session = await own(), { entry, current } = await visible(session.identityId, input.communityId, true), daemon = await identities.transport(session.identityId); // CHANGE
        const page = await daemon.communities.current({ entry, operation: 'reviews', identityId: session.identityId, after: input.after }); // CHANGE
        const entries = []; // CHANGE
        for (const review of page.entries) { // CHANGE
            const p = review.command.payload, garden = current.gardens.find(garden => garden.anchor.diagramId === p.data.diagramId), admission = current.admissions.find(admission => admission.record.payload.id === p.data.admissionId); // CHANGE
            let reason = ''; // CHANGE
            if (['detach', 'garden-description'].includes(p.kind) && !garden || ['admit', 'deny-admission'].includes(p.kind) && !admission) reason = 'The original target is no longer available.'; // CHANGE
            if (!['details', 'administrators', 'detach', 'garden-description', 'admission', 'admit', 'deny-admission'].includes(p.kind)) reason = 'Use the current garden admission controls to submit this action again.'; // CHANGE
            if (p.kind === 'garden-description' && garden) { // CHANGE
                try { await source(session.identityId, garden.anchor.diagramId, true); } catch (_) { reason = 'Download and administer this garden to edit its description.'; } // CHANGE
            } // CHANGE
            if (p.kind === 'admission') { // CHANGE
                try { const located = await source(session.identityId, p.data.anchor.diagramId, true); if (located.info.proof?.payload.binding?.communityId !== entry.id || current.gardens.some(garden => garden.anchor.diagramId === p.data.anchor.diagramId) || current.admissions.some(admission => admission.record.payload.data.anchor.diagramId === p.data.anchor.diagramId)) reason = 'The garden association or admission has already changed.'; } // CHANGE
                catch (_) { reason = 'Download and administer the original garden to request admission again.'; } // CHANGE
            } // CHANGE
            const data = p.kind === 'admission' ? { diagramId: p.data.anchor.diagramId, description: p.data.description || '' } : p.kind === 'details' ? { name: p.data.name, description: p.data.description || '' } : p.kind === 'administrators' ? { identityIds: p.data.identityIds } : ['admit', 'deny-admission'].includes(p.kind) ? { admissionId: p.data.admissionId } : { diagramId: p.data.diagramId, ...(p.kind === 'garden-description' ? { description: p.data.description || '' } : {}) }; // CHANGE
            entries.push({ id: review.id, sourceId: review.sourceId, actorIdentityId: p.actorIdentityId, kind: p.kind, data, canRedo: !reason, reason }); // CHANGE
        } // CHANGE
        return { ok: true, entries, next: page.next }; // CHANGE
    } // CHANGE
    /** A successful redo and review resolution share one accepted directory decision. */ // CHANGE
    async function resolveDirectoryReview(input) { return run(async () => { // CHANGE
        const session = await own(), { entry, current } = await visible(session.identityId, input.communityId, true), reviewId = safeId(input.reviewId), review = (current.reviews || []).find(review => review.id === reviewId); // CHANGE
        if (!['keep', 'redo'].includes(input.action)) throw new Error('Choose Keep current or Redo.'); // CHANGE
        const id = input.requestId ? safeId(input.requestId) : makeId(); // CHANGE
        const accepted = await receipt(session.identityId, entry, id); // CHANGE
        if (accepted) { // CHANGE
            const prior = await read(path.join(privateArea(session.identityId), 'community-submissions', safeId(entry.id), id + '.json')), p = prior?.record?.payload; // CHANGE
            if (!p || accepted.requestHash !== communityHash(prior.record) || (input.action === 'keep' ? p.kind !== 'review-dismiss' || p.data.reviewId !== reviewId : p.reviewId !== reviewId || Object.keys(input.data || {}).some(key => canonical(p.data[key] ?? null) !== canonical(input.data[key])))) throw new Error('Directory review request ID was reused with different contents.'); // CHANGE
            return { ok: true }; // CHANGE
        } // CHANGE
        if (!review) throw new Error('This directory review was already resolved.'); // CHANGE
        if (input.action === 'keep') await append(session.identityId, entry, 'review-dismiss', { reviewId }, id); // CHANGE
        else { // CHANGE
            const p = review.command.payload, d = input.data || {}; let data; // CHANGE
            if (p.kind === 'details') data = { name: communityText(d.name, 120, true), description: communityText(d.description || '', 1000), homeLocation: communityHomeLocation(d.homeLocation) }; // CHANGE // CHANGE
            else if (p.kind === 'administrators') data = { identityIds: d.identityIds }; // CHANGE
            else if (['detach', 'garden-description'].includes(p.kind)) { // CHANGE
                const diagramId = safeId(p.data.diagramId); // CHANGE
                if (!current.gardens.some(garden => garden.anchor.diagramId === diagramId)) throw new Error('The original garden is no longer associated.'); // CHANGE
                if (p.kind === 'garden-description') { await source(session.identityId, diagramId, true); data = { diagramId, description: communityText(d.description || '', 1000) }; } // CHANGE
                else data = { diagramId }; // CHANGE
            } else if (p.kind === 'admission') { // CHANGE
                const located = await source(session.identityId, p.data.anchor.diagramId, true), proof = located.info.proof; // CHANGE
                if (proof?.payload.binding?.communityId !== entry.id) throw new Error('The garden is no longer bound to this community.'); // CHANGE
                data = { evidence: proof, anchor: p.data.anchor, description: communityText(d.description || '', 1000) }; // CHANGE
            } else if (['admit', 'deny-admission'].includes(p.kind)) { // CHANGE
                const admissionId = safeId(p.data.admissionId); // CHANGE
                if (!current.admissions.some(admission => admission.record.payload.id === admissionId && admission.status === 'pending')) throw new Error('The original admission is no longer pending.'); // CHANGE
                data = { admissionId }; // CHANGE
            } else throw new Error('Use the current garden admission controls to submit this action again.'); // CHANGE
            await append(session.identityId, entry, p.kind, data, id, reviewId); // CHANGE
        } // CHANGE
        return { ok: true }; // CHANGE
    }); } // CHANGE

    async function requestBackup(input) { return run(async () => { // CHANGE
        if (!capabilities.backup) throw new Error('Community backup awaits qualification.'); const session = await own(), { entry } = await visible(session.identityId, input.communityId), located = await source(session.identityId, input.diagramId, true), daemon = await identities.transport(session.identityId); // CHANGE
        const communityProof = await daemon.communities.current({ entry, operation: 'proof', selection: { shareId: located.entry.shareId, diagramId: located.entry.diagramId, identityIds: [session.identityId] } }), result = await located.daemon.communities.projectBackup({ shareId: located.entry.shareId, identityId: session.identityId, entry, communityProof, enabled: input.enabled !== false }); // CHANGE
        return { ok: true, status: result.status }; // CHANGE
    }); } // CHANGE
    /** An offer is discoverable only from the garden coordinator’s current accepted evidence. */ // CHANGE
    function backupOffers(entry, current) { // CHANGE
        const offers = []; // CHANGE
        for (const garden of current.gardens) { // CHANGE
            const proof = current.evidence.get(garden.anchor.shareId)?.payload, approval = proof?.backupApproval, p = approval?.payload; // CHANGE
            if (p?.kind !== 'backup-approval' || p.enabled !== true || p.role !== 'community-coordinator' || p.shareId !== garden.anchor.shareId || p.diagramId !== garden.anchor.diagramId || p.communityId !== entry.id || p.generation !== entry.genesisHash || p.bindingGeneration !== garden.bindingGeneration) continue; // CHANGE
            const admin = proof.members.find(member => member.admin && member.devices.some(device => device.deviceId === p.deviceId && verifyRecord(approval, device.publicKey))); // CHANGE
            if (admin) offers.push({ approval, descriptor: proof.descriptor, requesterIdentityId: admin.identityId }); // CHANGE
        } // CHANGE
        return offers; // CHANGE
    } // CHANGE
    /** Read one authenticated backup metadata page; unrelated project downloads never join this status request. */ // NEW
    async function listBackups(input) { // CHANGE
        if (!capabilities.backup) return { ok: true, backups: [], inactive: true }; // CHANGE
        const session = await own(), entry = (await registrations(session.identityId)).find(entry => entry.id === safeId(input.communityId)); if (!entry) throw new Error('Choose a registered community.'); // NEW
        const daemon = await identities.transport(session.identityId), result = await daemon.communities.current({ entry, operation: 'collectionPage', field: 'backupOffers', identityId: session.identityId, proof: input.proof, cursor: input.cursor || null }); assertLogin(session); // NEW
        if (!result.member || result.metadata.archived) throw new Error('Current community membership is required.'); // NEW
        const ownDevice = (await daemon.communities.endpoint()).payload.deviceId, coordinator = result.coordinator, canDecide = result.canAdminister && ownDevice === coordinator.deviceId, items = []; // NEW
        for (const record of result.page.records) { // CHANGE
            const offer = record.value.value; if (offer.approval.payload.generation !== entry.genesisHash || offer.approval.payload.communityId !== entry.id || offer.approval.payload.shareId !== offer.descriptor.shareId || offer.approval.payload.diagramId !== offer.descriptor.diagramId) throw Object.assign(new Error('Backup metadata differs from its pinned community or project scope.'), { code: 'INVALID_PROOF' }); // NEW
            const hash = communityHash(offer.approval), consent = await read(path.join(directory(session.identityId, entry.id), 'current-v' + SYNC_PROTOCOL.community + '/backup-consents', hash + '.json')), p = consent?.payload; // CHANGE
            const enabled = p?.kind === 'backup-acceptance' && p.approvalHash === hash && p.deviceId === coordinator.deviceId && p.enabled === true && verifyRecord(consent, coordinator.publicKey); // CHANGE
            items.push({ shareId: offer.descriptor.shareId, name: offer.descriptor.name, requestedByMe: offer.requesterIdentityId === session.identityId, canDecide: canDecide && offer.approval.payload.automatic !== true, enabled, automatic: offer.approval.payload.automatic === true, ready: enabled && p.ready === true }); // CHANGE
        } // CHANGE
        assertLogin(session); return { ok: true, backups: items, proof: result.proof, root: result.root, next: result.page.next }; // NEW
    } // CHANGE
    async function decideBackup(input) { return run(async () => { // CHANGE
        if (!capabilities.backup) throw new Error('Community backup awaits qualification.'); const session = await own(), { entry, current } = await visible(session.identityId, input.communityId, true), offer = backupOffers(entry, current).find(offer => offer.descriptor.shareId === input.shareId); // CHANGE
        if (!offer || typeof input.enabled !== 'boolean') throw new Error('Choose a current project backup request.'); const daemon = await identities.transport(session.identityId), result = await daemon.communities.current({ entry, operation: 'backupConsent', approval: offer.approval, enabled: input.enabled }); // CHANGE
        if (input.enabled) await daemon.communities.prepareBackup({ entry, approval: offer.approval, consent: result.consent, communityProof: result.communityProof, descriptor: offer.descriptor }); else await daemon.communities.stopBackup({ shareId: input.shareId, consent: result.consent }); // CHANGE
        return { ok: true, enabled: input.enabled }; // CHANGE
    }); } // CHANGE
    const loginKey = session => session ? session.identityId + ':' + session.generation : ''; // CHANGE
    function assertLogin(session) { if (loginKey(identities.session()) !== loginKey(session)) throw new Error('The active identity changed while loading garden metadata.'); } // CHANGE
    /** Window renderers own display snapshots; each explicit browse reads current verified state. */ // CHANGE
    /** Serialize the map projection independently of long-running community mutations. */ // NEW
    let mapReads = Promise.resolve();
    async function mapListing(session) {
        const active = () => assertLogin(session), identityId = session.identityId;
        const transport = await identities.transport(identityId), communities = [], states = [];
        for (const entry of await registrations(identityId)) {
            active();
            const { row, status, lastSync } = await mapDirectoryEntry({entry, identityId, transport, active,
                read: () => state(identityId, entry, false),
                authorized: current => !!eligibleCommunityRequestSource(current, identityId, transport.libraryDevice())}); // NEW
            states.push(status);
            if (row) communities.push({...row, mapStatus:status, lastSync});
        }
        active();
        return {ok:true, communities:communities.sort((a,b)=>a.name.localeCompare(b.name)), states};
    }
    async function list(input = {}) { // CHANGE
        if (!capabilities.communities) return { ok: true, communities: [], inactive: true, reason: 'Local only · Re-creation required. Community synchronization awaits coordinator qualification.', errors: [] }; // NEW
        if (input.collection) { const session = await own(), entry = (await registrations(session.identityId)).find(entry => entry.id === input.communityId); if (!entry || !['members', 'admissions'].includes(input.collection)) throw new Error('Choose a community management collection.'); const daemon = await identities.transport(session.identityId), result = await daemon.communities.current({ entry, operation: 'collectionPage', field: input.collection, identityId: session.identityId, proof: input.proof, cursor: input.cursor || null }); assertLogin(session); return { ok: true, proof: result.proof, position: result.position, root: result.root, rows: input.collection === 'members' ? result.rows : result.page.records.map(record => record.value.value).filter(row => row.status === 'pending').map(row => ({ id: row.record.payload.id, name: row.record.payload.data.evidence.payload.name, description: row.record.payload.data.description })), next: result.page.next }; } // NEW
        const scope = input.scope; if (scope !== undefined && !['accessible', 'discovery', 'map'].includes(scope)) throw new Error('Unsupported garden community browsing scope.'); // CHANGE
        if (scope === 'map') { // NEW: bind before waiting in the queue, never switch users behind a pending request.
            const session = await own();
            const task = mapReads.then(() => mapListing(session));
            mapReads = task.catch(() => {});
            return task;
        }
        return readListing(await own(), scope); // CHANGE
    } // CHANGE
    async function readListing(session, scope) { // NEW
        const communities = [], tokens = new Map(), observations = [], excluded = new Set(), routes = new Map(); // CHANGE
        const catalog = library.accessNoticeCatalog ? await library.accessNoticeCatalog(session.identityId) : []; // NEW
        const transport = await identities.transport(session.identityId).catch(() => null); // NEW
        const telemetry = transport?.memberConnections?.(), reference = await Promise.resolve(library.getReferenceCity?.()).catch(() => null); // NEW
        const cities = await Promise.resolve(library.cities?.()).then(result => result?.cities || []).catch(() => []); // NEW: unavailable catalog geography must not prevent directory browsing.
        for (const entry of await registrations(session.identityId)) { // NEW
            const current = await state(session.identityId, entry, false); // CHANGE
            const homeCity = cityRecord(cities.find(city => String(city.cityId) === current.community.homeLocation.cityId)); // NEW
            if (current.archived) { excluded.add('community:' + entry.id); continue; } // NEW: archival is not an access-loss event.
            const member = current.members.has(session.identityId), removed = []; // NEW
            const requestDevice = transport?.libraryDevice?.(), requestDeviceId = requestDevice?.deviceId, canSubmit = !current.pendingTransport && !!eligibleCommunityRequestSource(current, session.identityId, requestDevice); // CHANGE
            for (const garden of current.gardens) { // NEW
                const proof = current.evidence.get(garden.anchor.shareId)?.payload, joined = catalog.find(row => row.diagramId === garden.anchor.diagramId); // NEW
                if (!proof || proof.deleted || !joined || current.pendingTransport) continue; // CHANGE
                const accessible = proof.members.some(m => m.identityId === session.identityId), authority = projectAuthorityRecord(proof.coordination)?.payload?.parent; // CHANGE
                if (!authority) continue; // NEW
                const evidence = { source: 'garden:' + garden.anchor.shareId, replacesSource: proof.descriptor.replacesShareId ? 'garden:' + proof.descriptor.replacesShareId : null, epoch: authority.epoch, sequence: authority.sequence, hash: authority.hash, membershipVersion: proof.descriptor.membershipVersion, ancestors: (proof.coordination.ancestry || []).map(frame => frame.transition?.payload?.parent).filter(Boolean) }; // CHANGE
                const display = { ...proof, name: proof.name || garden.name, description: garden.description, classification: 'shared', communityId: entry.id, communityName: current.community.name, distanceKm: nearestDistance(reference?.city, proof.moduleCities) }; // NEW
                observations.push({ entityType: 'garden', entityId: garden.anchor.diagramId, accessible, evidence, display }); // NEW
                const enrollment = transport?.libraryDevice?.(garden.anchor.shareId); // NEW
                if (accessible && enrollment?.registered && !enrollment.revoked && requestDeviceId && proof.members.some(m => m.identityId === session.identityId && m.devices.some(d => d.deviceId === requestDeviceId && d.publicKey === requestDevice.publicKey))) observations.push({ ...observations.at(-1), deviceId: requestDeviceId }); // NEW: accepted device approval also fences an older local device-revocation flag.
                if (!accessible) { removed.push(garden.anchor.diagramId); if (member && canSubmit) routes.set(garden.anchor.diagramId, entry.id); } // CHANGE
            } // NEW
            if (!current.pendingTransport && (member || removed.length)) observations.push({ entityType: 'community', entityId: entry.id, accessible: member, evidence: current.accessPosition, display: { ...current.community, homeCity, gardenIds: removed } }); // CHANGE
            if (!member) continue; // CHANGE: public map names are handled exclusively by mapListing.
            const gardens = current.gardens.filter(g => scope !== 'accessible' || current.evidence.get(g.anchor.shareId)?.payload.members.some(m => m.identityId === session.identityId)).map(g => { // CHANGE // NEW
                const proof = current.evidence.get(g.anchor.shareId)?.payload; // NEW
                return { ...(proof?.projectOwnership === 1 ? { projectOwnership: 1 } : {}), projectImages: proof?.projectImages || null, diagramId: g.anchor.diagramId, name: proof?.name || g.name, description: g.description, joined: !!proof?.members.some(m => m.identityId === session.identityId), canAdminister: !!proof?.members.some(m => m.identityId === session.identityId && m.admin), people: projectPeople(proof?.members, session.identityId, proof?.members.some(member => member.identityId === session.identityId) ? telemetry : null, proof?.userCount ?? proof?.members.length ?? null, tokens), moduleCities: proof?.moduleCities || [], gardenModuleCount: proof?.gardenModuleCount ?? null, locationsComplete: proof?.locationsComplete === true, distanceKm: nearestDistance(reference?.city, proof?.moduleCities) }; // NEW
            }); // NEW
            communities.push({ ...current.community, homeCity, distanceKm: nearestDistance(reference?.city, homeCity ? [homeCity] : []), canAdminister: current.administrators.includes(session.identityId), administrators: current.administrators, automaticSuccessor: current.automaticSuccessor, gardens, admissions: current.administrators.includes(session.identityId) ? current.admissions.filter(a => a.status === 'pending').map(a => ({ id: a.record.payload.id, name: a.record.payload.data.evidence.payload.name, description: a.record.payload.data.description })) : [], memberIds: current.administrators.includes(session.identityId) ? [...current.members] : undefined }); // CHANGE
        } // NEW
        assertLogin(session); const snapshot = library.accessNotices ? await library.accessNotices.observe(session, observations) : null; // NEW
        const catalogIds = new Set(catalog.map(row => row.diagramId)); // NEW
        const notices = snapshot ? library.accessNotices.publicNotices(snapshot, { deviceId: transport?.libraryDevice?.()?.deviceId, exclude: excluded, referenceCity: reference?.city ?? null }).map(n => ({ ...n, inactive: n.inactive || n.entityType === 'garden' && (!catalogIds.has(n.entityId) || excluded.has('community:' + n.display.communityId)), canRequest: n.entityType === 'garden' && !n.deviceOnly && !n.request && !n.dismissed && routes.has(n.entityId), requestCommunityId: routes.get(n.entityId) || null })) : []; // CHANGE
        communities.sort((a, b) => a.name.localeCompare(b.name)); return { ok: true, communities, accessNotices: notices, errors: warnings.get(session.identityId) || [] }; // CHANGE
    } // NEW
    /** The logged-in identity selects an active community; callers cannot supply an arbitrary asset path or source key. */ // NEW
    async function image(input) { // NEW
        const session = await own(), entry = (await registrations(session.identityId)).find(entry => entry.id === input.communityId); if (!entry) throw new Error('Unknown community display asset.'); // NEW
        safeId(input.diagramId); if (!['full', 'thumbnail'].includes(input.slot)) throw new Error('Choose a public project image.'); // NEW
        const daemon = await identities.transport(session.identityId), result = await daemon.communities.current({ entry, operation: 'image', identityId: session.identityId, diagramId: input.diagramId, slot: input.slot, ref: input.ref }); assertLogin(session); return result; // NEW
    } // NEW
    const directoryIndexes = new Map(); // NEW
    identities.onChange?.(() => { for (const [key, index] of directoryIndexes) if (key !== loginKey(identities.session())) { index.close(); directoryIndexes.delete(key); } }); // NEW
    async function displayIndex(session) { // NEW
        const key = loginKey(session); if (directoryIndexes.has(key)) return directoryIndexes.get(key); await fs.mkdir(privateArea(session.identityId), { recursive: true }); assertLogin(session); // NEW
        const Constructor = Database || (await import('node:sqlite')).DatabaseSync, index = createDirectoryMetadataIndex({ Database: Constructor, filename: path.join(privateArea(session.identityId), 'directory-index-v1.sqlite'), assertActive: () => assertLogin(session) }); directoryIndexes.set(key, index); return index; // NEW
    } // NEW
    /** Search and distance sorting cover all authenticated lightweight metadata before selecting one display page. */ // NEW
    async function browse(input = {}, localCommunities = []) {
        const requestedBy = identities.session();
        if (input.prefetch === true) {
            // Don't take a place in the queue ahead of a user action while the service is busy.
            const idle = queue;
            await idle;
            if (idle !== queue) return { ok: true, status: 'deferred' };
        }
        return run(() => browseDirectory(input, localCommunities, requestedBy));
    }
    async function browseDirectory(input, localCommunities, requestedBy) {
        assertLogin(requestedBy);
        const session = await own(), daemon = await identities.transport(session.identityId), index = await displayIndex(session), sources = [], headers = [], errors = [], pending = []; // NEW
        assertLogin(requestedBy);
        const reference = await library.getReferenceCity?.().catch(() => null), local = library.directoryMetadata ? await library.directoryMetadata() : { rows: [], errors: [] }; assertLogin(session); // NEW
        sources.push(index.replaceLibrary(local.rows));
        // Display-only sources supplied by main. They are never registrations or evidence of membership.
        for (const community of localCommunities) {
            headers.push({ ...community, gardens: [] });
            sources.push(index.replaceLibrary(community.gardens, community));
        } // NEW
        for (const entry of await registrations(session.identityId)) { // NEW
            let head, failure; try { head = await daemon.communities.current({ entry, operation: 'directoryHead', identityId: session.identityId }); } catch (error) { failure = error; try { head = await daemon.communities.current({ entry, operation: 'directoryLast', identityId: session.identityId }); } catch (_) { if (error.code === 'SYNC_CONTRACT_UNSUPPORTED') { headers.push({ id: entry.id, name: entry.genesis?.payload?.data?.name || entry.id, unsupported: true, reason: error.message, gardens: [] }); continue; } pending.push({ communityId: entry.id, code: error.code || 'PROOF_PENDING' }); continue; } } // NEW
            if (!head.member || head.metadata.archived) continue; // NEW
            const community = head.metadata.community, source = { id: 'community:' + entry.id, communityId: entry.id, name: community.name, root: head.root, count: head.count, cacheRoot: digest(canonical([head.root, community.name, community.description])) }; // NEW
            const progress = await index.advance(source, async cursor => { const page = await daemon.communities.current({ entry, operation: 'directoryPage', identityId: session.identityId, cursor, proof: head.proof, lastKnown: !!head.lastKnown }); assertLogin(session); return page.page; }); // NEW
            sources.push(source); headers.push({ ...community, canAdminister: head.canAdminister, administratorsPending: true, gardenCount: head.count, lastKnown: !!head.lastKnown, verification: failure ? failure.code || 'INVALID_PROOF' : 'independently-verified', gardens: [], indexing: !progress.complete }); // NEW
        } // NEW
        assertLogin(session); if (pending.length) return { ok: true, status: 'pending', pending, communities: headers, gardens: [], errors }; // NEW
        const options = { viewerIdentityId: session.identityId, removedIds: local.removedIds, accessibleOnly: input.scope === 'accessible',
            ownedOnly: input.ownedOnly === true, referenceCity: reference?.city || null, accessFilter: input.accessFilter, sort: input.sort };
        const page = index.query(sources, { ...options, search: input.search || '', view: input.view || 'all', reveal: input.reveal, cursor: input.cursor || null });
        if (page.status !== 'ready') return { ok: true, ...page, communities: headers, errors }; // NEW
        const ownIds = new Set(local.rows.map(row => row.diagramId)), ids = page.gardens.filter(row => ownIds.has(row.diagramId)).map(row => row.diagramId), details = ids.length ? await library.list({ diagramIds: ids }) : { gardens: [], errors: [] }, ownRows = new Map([...details.gardens, ...localCommunities.flatMap(c => c.gardens)].map(row => [row.diagramId, row])), telemetry = daemon.memberConnections?.(); // NEW
        const gardens = page.gardens.map((row, directoryOrder) => {
            const own = ownRows.get(row.diagramId), { members, ...display } = row;
            const joined = row.joined === true;
            const base = own && joined ? own : { catalogOnly: !!row.communityId, available: false, source: 'directory' };
            const people = row.communityId ? projectPeople(members, session.identityId, joined ? telemetry : null, row.userCount) : own?.people;
            const { members: privateRoster, ...details } = base;
            return { ...details, ...display, joined, canAdminister: own && joined ? own.canAdminister : false,
                directoryOrder, people, metadataStale: !!(own && joined ? own.metadataStale : row.metadataStale) || headers.some(header => header.id === row.communityId && header.lastKnown) };
        });
        for (const header of headers) header.gardens = gardens.filter(row => row.communityId === header.id); assertLogin(session); const counts = Object.fromEntries(['all', 'private', 'shared', 'communities'].map(view => [view, index.query(sources, { ...options, view, countOnly: true }).total])); return { ok: true, ...page, counts, gardens, communities: headers, errors: [...errors, ...(details.errors || [])], accessNotices: details.accessNotices || [], lastKnown: headers.some(header => header.lastKnown) }; // NEW
    }
    /** Internal identity worker discovery, also available while the UI identity is locked. */ // NEW
    async function memberContexts(identityId) { // NEW
        const daemon = await identities.transport(identityId), result = []; result.complete = true; // CHANGE
        for (const entry of await registrations(identityId)) {
            try {
                const value = await daemon.communities.current({ entry, operation: 'memberContext' });
                const commit = (intent, inquiryId) => daemon.communities.current({ entry, operation: 'memberCommit', intent, inquiryId }); // CHANGE
                const admit = request => daemon.communities.current({ entry, operation: 'memberAdmission', request }); // NEW
                const inquire = inquiry => daemon.communities.current({ entry, operation: 'offerInquiry', inquiry }); // NEW
                const refresh = async () => ({ ...await daemon.communities.current({ entry, operation: 'memberContext' }), daemon, entry, name: value.state.community.name, refresh, commit, admit, inquire }); // CHANGE
                result.push({ ...value, name: value.state.community.name, daemon, entry, refresh, commit, admit, inquire }); // CHANGE
            } catch (error) { result.complete = false; onDiagnostic(error); } // CHANGE
        }
        return result;
    } // NEW
    /** Main-only journal contexts retain separate authority and content roots. */ // NEW
    async function journalContexts(identityId) { // NEW
        const daemon = await identities.transport(identityId), result = []; // NEW
        result.complete = true; for (const entry of await registrations(identityId)) { try { const value = await daemon.communities.current({ entry, operation: 'journalContext' }); result.push({ ...value, name: value.state.community.name, daemon, entry, commit: intent => daemon.communities.current({ entry, operation: 'journalCommit', intent }) }); } catch (error) { result.complete = false; onDiagnostic(error); } } // NEW
        return result; // NEW
    } // NEW
    return { assertDeviceRemoval, membership, deliverMembershipRequest, createMembershipRequest, directoryMembership, installMembership, coordination, retainForProject, close() { for (const index of directoryIndexes.values()) index.close(); directoryIndexes.clear(); }, browse, image, journalContexts, memberContexts, exchangeDirectory, exchangeAvailability, exchangeOperation, publishExchange, listDirectoryReviews, resolveDirectoryReview, requestBackup, decideBackup, listBackups, list, create, update, addGarden, decideAdmission, detachGarden, describeGarden, setAdministrators, requestAccess, decideAccess, listRequests, refresh, onStatus: listener => { events.on('status', listener); return () => events.off('status', listener); } }; // CHANGE
} // NEW
