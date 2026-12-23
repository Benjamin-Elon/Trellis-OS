import { publishedGardenPoints } from './trellis-map-publications.js'; // NEW
import { independentRequestSource, verifyRequestSource, requestSourceSigner } from './trellis-community-request-source.js'; // NEW
import { proofInputReferences } from './trellis-proof-input.js'; // NEW
import { proofBudget } from './trellis-proof-store.js'; // NEW
import { communityFactsFromSelected } from './trellis-community-facts.js'; // NEW
import { publicProjectImages } from './trellis-project-images.js'; // NEW
import { listBounded, readJson as readBoundedJson, readBounded, LIMITS } from './trellis-input-policy.js'; // NEW
/** Garden-side community integration. Only a garden coordinator commits roster/device changes. */ // NEW
import { createJournalArchive, acceptJournalRequests, projectJournalScope, projectJournalManagers, journalState } from './trellis-journal.js'; // NEW
import { createEventsArchive, eventsScope, eventsJournalState, eventsPublicState, eventsJournalOptions } from './trellis-events.js'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import { SYNC_PROTOCOL, canonical, digest, makeId, safeId, signRecord, verifyRecord, activeAdmin, hasCanvasAccess, inspectDiagram, activeAccessTeams } from './trellis-share-protocol.js'; // CHANGE
import { COMMUNITY_VERSION, COMMUNITY_PRESETS, verifyGardenEvidence, prepareGardenEvidence, evidenceSigner, communityHash } from './trellis-community-protocol.js'; // CHANGE
import { projectName } from './trellis-project-naming.js'; // NEW
import { acceptedRoles } from './trellis-project-roles.js';
import { cityRecord, projectSummary } from './trellis-project-summary.js'; // NEW
import { createCommunityCoordinator } from './trellis-community-coordinator.js'; // NEW
import { createMemberMessageArchive, memberPrincipals, memberProjectGroup } from './trellis-member-messages.js'; // NEW
import { verifyCommunityEvidence, verifyCommunityAuthority } from './trellis-community-current-state.js'; // CHANGE
import { managesCommunityScope as manages } from './trellis-community-access.js'; // CHANGE
import { communityDevices, communityCoordinatorCandidates, coordinatorCandidates } from './trellis-coordinator-policy.js'; // CHANGE
import { createExchangeVault } from './trellis-exchange-vault.js'; // NEW
import { exchangeGardenPrincipals } from './trellis-exchange-evidence.js'; // NEW
import { permissionSnapshot, permissions } from './trellis-permission-policy.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-identity-protocol.js'; // NEW
const cryptoProtocol = globalThis.TrellisIdentityProtocol; // NEW
async function optional(filename) { return readBoundedJson(filename) /* CHANGE */.catch(error => { if (error.code === 'ENOENT') return null; throw error; }); } // NEW

export function createCommunityTransport(context) { // NEW
    const { profile, initialize, writeAtomic, writeImmutable, persist, configureCanvas, publishMembership, collaborationStore, canvasState } = context; // NEW
    const directoryCoordinator = createCommunityCoordinator({ profile, dataRoot: path.join(context.userDataPath, 'community-data'), deviceId: context.deviceId, keys: context.keys, writeAtomic, writeImmutable, announceFiles: context.announceFiles, capabilities: context.capabilities, availableDevices: context.availableDevices, prepareBackup: context.registerCommunityBackup, onDiagnostic: context.onDiagnostic, monotonic: context.monotonic, hostedScope: context.hostedScope, assertHosting: context.assertHosting, projectProofSource: shareId => { const canvas = context.known(shareId); return canvas && !canvas.localRemoved && !canvas.revoked && !canvas.projectRetired ? collaborationStore(canvas).proofRepository : null; } }); // CHANGE: community membership automatically provisions the project replica. // CHANGE
    const area = canvas => path.join(canvas.folderPath, '.trellis', 'garden-community'); // NEW
    async function publishGardenRecord(canvas, name, record) {
        const filename = path.join(area(canvas), name);
        await writeAtomic(filename, JSON.stringify(record));
        await context.announceFiles?.(canvas, [filename]);
    }
    const evidencePath = canvas => path.join(profile, 'community-evidence', safeId(canvas.shareId) + '.json'); // NEW
    /** Compact proofs stay operation-specific; no partial collection is passed off as a full directory. */ // NEW
    async function directoryAuthority(proof, entry, authorization) { // NEW
        if (proof?.kind !== 'record') return verifyCommunityAuthority(proof, entry); // NEW
        const selected = await directoryCoordinator.readProof(entry, proof, { authorization }); // NEW
        return { selected, coordinator: selected.role, epoch: selected.position.epoch, head: selected.position }; // NEW
    } // NEW
    /** Keep the selected source and the exact authorization record together through existing accepted actions. */ // NEW
    async function authorizedDirectory(entry, selection, fallback) { // NEW
        if (SYNC_PROTOCOL.community < 3) return { proof: fallback || await directoryCoordinator.current({ entry, operation: 'proof', selection }) }; // NEW
        if (fallback?.kind === 'record') { // NEW
            const selected = await directoryCoordinator.readProof(entry, fallback), intent = { selection }; // NEW
            return { proof: fallback, authorization: { version: 1, mode: 'independently-verified', sources: [fallback], evidenceRoot: fallback, operation: 'community-facts', intentHash: digest(canonical(intent)), position: selected.position, intent } }; // NEW: a durable request preserves its original membership position after directory departure.
        } // NEW
        const result = await directoryCoordinator.current({ entry, operation: 'authorizedProof', selection }); // NEW
        if (!['live-trusted', 'independently-verified'].includes(result.status)) throw Object.assign(new Error(result.reason || 'Directory evidence is pending verification.'), { code: result.code || 'PROOF_PENDING' }); // NEW
        return { proof: result.proof, authorization: { ...result.authorization, intent: { selection } } }; // NEW
    } // NEW
    let encryptionKeys; // NEW
    let cityCatalog = null, cityCatalogExpires = 0, cityCatalogLoad = null; // NEW
    /** All gardens in a polling cycle share one catalog read; edits still resolve against the full catalog. */ // NEW
    async function locationCatalog() { // NEW
        if (!context.listCities) return null; // NEW
        if (!cityCatalogLoad && Date.now() >= cityCatalogExpires) cityCatalogLoad = Promise.resolve().then(() => context.listCities()).then(cities => { cityCatalog = cities; cityCatalogExpires = Date.now() + 30000; return cities; }).finally(() => { cityCatalogLoad = null; }); // NEW
        return cityCatalogLoad || cityCatalog; // NEW
    } // NEW
    async function previousEvidence(canvas) { // NEW
        const anchor = { shareId: canvas.shareId, diagramId: canvas.diagramId, genesisCoordinatorPublicKey: canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey }, candidates = []; // NEW
        for (const filename of [evidencePath(canvas), path.join(area(canvas), 'evidence.json')]) { try { const record = await optional(filename); if (record) { await prepareGardenEvidence(record, anchor, { repository: collaborationStore(canvas).proofRepository }); candidates.push(record); } } catch (_) { /* Untrusted shared metadata cannot become a coordinator attestation. */ } } // NEW
        return candidates.sort((a, b) => b.payload.revision - a.payload.revision)[0] || null; // NEW
    } // NEW
    async function binding(canvas) { return (await collaborationStore(canvas).snapshot()).community?.binding || null; } // CHANGE: accepted metadata is authoritative; no retained command replay.
    async function endpoint() { // NEW
        await initialize(); // NEW
        if (!encryptionKeys) { // NEW
            encryptionKeys = await optional(path.join(profile, 'community-exchange.json')); // NEW
            if (!encryptionKeys) { encryptionKeys = await cryptoProtocol.keyPair('ECDH'); await writeAtomic(path.join(profile, 'community-exchange.json'), JSON.stringify(encryptionKeys)); } // NEW
        } // NEW
        const deviceId = context.deviceId(); // NEW
        if (!deviceId) throw new Error('The sharing device is not initialized yet. Connect once before using communities.'); // NEW
        return signRecord({ schema: COMMUNITY_VERSION, kind: 'community-endpoint', deviceId, publicKey: context.keys().publicKey, exchangeKey: encryptionKeys.publicKey }, context.keys().privateKey); // NEW
    } // NEW
    /** Field ciphertext is addressed to this native transport; personal identity keys are never available here. */ // NEW
    async function openField(value) { await endpoint(); if (value.targetDeviceId !== context.deviceId()) return null; return globalThis.TrellisFieldDelivery.open(value, encryptionKeys.privateKey); } // NEW
    async function sign(payload) { await initialize(); return signRecord({ ...payload, contractRevision: SYNC_PROTOCOL.contractRevision, authorDeviceId: context.deviceId() }, context.keys().privateKey); } // NEW
    /** Main-only live proof. Agreement transport supplies the nonce; source policy and keys never come from renderer input. */ // NEW
    async function exchangeAuthority(input) { // NEW
        safeId(input.nonce); await initialize(); const canvas = context.known(input.shareId); // NEW
        const available = () => { if (!canvas || context.online?.() !== true || canvas.paused || canvas.coordinatorDeviceId !== context.deviceId() || canvas.revoked || canvas.pending || canvas.localRemoved || canvas.projectRetired || canvas.projectFenced) throw Object.assign(new Error('The source-garden coordinator is unavailable.'), { code: 'EXCHANGE_OFFLINE' }); }; // NEW
        available(); const source = await collaborationStore(canvas).exchangeAuthority(input.gardens, input.capabilities), coordinatorEndpoint = await endpoint(); available(); // CHANGE
        return sign({ schema: 1, kind: 'exchange-authority-response', shareId: canvas.shareId, diagramId: canvas.diagramId, nonce: input.nonce, ...source, coordinatorEndpoint }); // NEW
    } // NEW
    async function seal(value, recipients, channelId, contentKey, options = {}) { // CHANGE: anonymous bootstrap wraps reuse the same ECDH/AES-GCM format without publishing recipient identities.
        if (contentKey !== undefined && (!(contentKey instanceof Uint8Array) || contentKey.length !== 32)) throw new Error('Private content keys must contain thirty-two bytes.'); // NEW
        if (Object.keys(options).some(key => key !== 'anonymousRecipients') || options.anonymousRecipients !== undefined && typeof options.anonymousRecipients !== 'boolean') throw new Error('Invalid private delivery options.'); // NEW
        const anonymous = options.anonymousRecipients === true; // NEW
        if (anonymous && (!Array.isArray(recipients) || recipients.length < 1 || recipients.length > 512)) throw Object.assign(new Error('The anonymous bootstrap recipient set exceeds its delivery limit.'), { code: 'INPUT_LIMIT' }); // NEW
        const ownEndpoint = await endpoint(), key = contentKey === undefined ? crypto.getRandomValues(new Uint8Array(32)) : Uint8Array.from(contentKey); // CHANGE: never zero caller-owned key material.
        try { // NEW
            const envelopes = []; // NEW
            for (const recipient of recipients) { // NEW
                if (!verifyRecord(recipient, recipient?.payload?.publicKey) || recipient.payload.kind !== 'community-endpoint') throw new Error('Invalid request encryption endpoint.'); // NEW
                const exchange = await cryptoProtocol.keyPair('ECDH'), shared = await cryptoProtocol.sharedKey(exchange.privateKey, recipient.payload.exchangeKey); // NEW
                try { envelopes.push({ ...(!anonymous ? { deviceId: recipient.payload.deviceId } : {}), exchangeKey: exchange.publicKey, envelope: await cryptoProtocol.seal({ key: cryptoProtocol.b64(key) }, shared, channelId) }); } finally { shared.fill(0); } // CHANGE
            } // NEW
            return signRecord({ schema: COMMUNITY_VERSION, kind: 'private-community-message', id: makeId(), channelId, sender: ownEndpoint, ...(anonymous ? { anonymous: true } : {}), envelopes, body: await cryptoProtocol.seal(value, key, channelId) }, context.keys().privateKey); // CHANGE
        } finally { key.fill(0); } // NEW
    } // NEW
    async function open(record, channelId) { // NEW
        const ownEndpoint = await endpoint(), p = record?.payload; // NEW
        if (p?.schema !== COMMUNITY_VERSION || p.kind !== 'private-community-message' || p.channelId !== channelId || !verifyRecord(p.sender, p.sender?.payload?.publicKey) || !verifyRecord(record, p.sender.payload.publicKey)) throw new Error('Invalid private request message.'); // NEW
        if (!Array.isArray(p.envelopes)) throw new Error('Invalid private recipient envelopes.'); // NEW
        if (p.anonymous === true) return openAnonymous(p, channelId); // NEW
        const envelope = p.envelopes.find(e => e.deviceId === ownEndpoint.payload.deviceId); // NEW
        if (!envelope) return null; // NEW
        const shared = await cryptoProtocol.sharedKey(encryptionKeys.privateKey, envelope.exchangeKey); // NEW
        try { const { key } = await cryptoProtocol.open(envelope.envelope, shared, channelId); const raw = cryptoProtocol.un64(key); try { return await cryptoProtocol.open(p.body, raw, channelId); } finally { raw.fill(0); } } finally { shared.fill(0); } // NEW
    } // NEW
    /** Unwrap only inside the native transport; raw content keys never cross the renderer bridge. */ // NEW
    async function memberContentKey(record) { // NEW
        const own = await endpoint(), p = record?.payload;
        if (p?.kind !== 'private-community-message' || !verifyRecord(p.sender, p.sender?.payload?.publicKey) || !verifyRecord(record, p.sender.payload.publicKey)) throw new Error('Invalid encrypted message.');
        const wrap = p.envelopes?.find(item => item.deviceId === own.payload.deviceId); if (!wrap) return null;
        const shared = await cryptoProtocol.sharedKey(encryptionKeys.privateKey, wrap.exchangeKey);
        try { return cryptoProtocol.un64((await cryptoProtocol.open(wrap.envelope, shared, p.channelId)).key); } finally { shared.fill(0); }
    } // NEW
    /** Re-envelop an unchanged queued body after a membership change, preserving exact intent identity. */ // NEW
    async function memberRecipients(record, recipients) { // NEW
        const own = await endpoint(); if (record.payload.sender.payload.deviceId !== own.payload.deviceId) throw new Error('Only the original sending device may retry delivery.');
        const raw = await memberContentKey(record); if (!raw) throw new Error('The outgoing message key is unavailable.');
        try { const wraps = await seal({}, recipients, record.payload.channelId, raw); return signRecord({ ...record.payload, envelopes: wraps.payload.envelopes }, context.keys().privateKey); } finally { raw.fill(0); }
    } // NEW
    /** Eligible participant devices may supply history keys without revealing plaintext to coordinators. */ // NEW
    async function memberGrant(record, recipient, ownGrant) { // CHANGE
        let raw = await memberContentKey(record);
        if (!raw && ownGrant) { const existing = await open(ownGrant, 'member-key-' + digest(canonical(record))); if (existing?.sourceHash === digest(canonical(record))) raw = cryptoProtocol.un64(existing.key); }
        if (!raw) return null;
        const sourceHash = digest(canonical(record));
        try { return await seal({ sourceHash, key: cryptoProtocol.b64(raw) }, [recipient], 'member-key-' + sourceHash); } finally { raw.fill(0); }
    } // NEW
    async function memberOpen(record, grant) { // NEW
        const direct = await open(record, record.payload.channelId); if (direct !== null || !grant) return direct;
        const sourceHash = digest(canonical(record)), value = await open(grant, 'member-key-' + sourceHash);
        if (!value || value.sourceHash !== sourceHash) return null;
        const raw = cryptoProtocol.un64(value.key); try { return await cryptoProtocol.open(record.payload.body, raw, record.payload.channelId); } finally { raw.fill(0); }
    } // NEW
    /** Public bootstrap packets reveal only their source coordinator; each approved recipient tries a bounded set of unlabelled wraps. */ // NEW
    async function openAnonymous(message, channelId) { // NEW
        if (message.envelopes.length > 512 || message.envelopes.some(envelope => !envelope || Object.hasOwn(envelope, 'deviceId'))) throw new Error('Invalid anonymous recipient envelopes.'); // NEW
        for (const envelope of message.envelopes) { // NEW
            let raw; // NEW
            try { // NEW
                const shared = await cryptoProtocol.sharedKey(encryptionKeys.privateKey, envelope.exchangeKey); // NEW
                try { const wrapped = await cryptoProtocol.open(envelope.envelope, shared, channelId); raw = cryptoProtocol.un64(wrapped.key); } finally { shared.fill(0); } // NEW
            } catch (error) { // NEW
                if (!['OperationError', 'DataError', 'InvalidAccessError', 'InvalidCharacterError'].includes(error.name)) throw error; continue; // NEW: unavailable local storage is not an anonymous non-recipient result.
            } // NEW
            try { return await cryptoProtocol.open(message.body, raw, channelId); } finally { raw.fill(0); } // NEW
        } // NEW
        return null; // NEW
    } // NEW
    function linked(state, identityId) { // NEW
        const user = state.store.users?.find(u => u.portableIdentityId === identityId && !u.disabled && hasCanvasAccess(state, u.id)); // NEW
        if (!user) throw new Error('An active identity-linked garden account is required.'); // NEW
        return user; // NEW
    } // NEW
    const scopeCells = state => state.cells.filter(c => ['garden_module', 'team_module', 'task_module', 'garden_bed', 'gardenBed', 'is_garden_bed'].some(a => c.node.getAttribute(a) === '1') || ['KANBAN_BOARD', 'MAIN_KANBAN_BOARD'].includes(c.node.getAttribute('board_key')) || c.node.getAttribute('roadmap_type') === 'board' || /(?:^|;)module=1(?:;|$)/.test(c.node.getElementsByTagName('mxCell')[0]?.getAttribute('style') || '')); // CHANGE: enumerate the same module, bed, and board scopes as People & Access.
    async function garden(input) { // NEW
        await initialize(); const canvas = context.known(input.shareId); // NEW
        if (!canvas) return null; // NEW
        if (canvas.projectRetired && canvas.projectRetired !== 'left') return { proof: await optional(path.join(profile, 'community-retirements', safeId(canvas.shareId) + '.json')), bootstrap: null, scopes: [], canAdminister: false }; // NEW
        if (input.probeOnly && !await fs.stat(area(canvas)).then(s => s.isDirectory()).catch(error => { if (error.code === 'ENOENT') return false; throw error; })) return null; // CHANGE: a retired source can still supply its signed tombstone.
        if (canvas.localRemoved || canvas.pending || canvas.revoked || canvas.projectRetired) return null; // NEW
        if (!input.readOnly) await refresh(canvas, true, { maintenance: false }); const state = await canvasState(canvas); // CHANGE: listing permissions uses the projection without publishing attestations.
        if (input.identityId) linked(state, input.identityId); // NEW
        const proof = await optional(path.join(area(canvas), 'evidence.json')); if (proof) await prepareGardenEvidence(proof, canvas, { repository: collaborationStore(canvas).proofRepository }); // CHANGE
        const bootstrap = (await collaborationStore(canvas).snapshot()).community?.bootstrap || null; // CHANGE
        const user = input.identityId ? linked(state, input.identityId) : null; // NEW
        const policy = user && permissionSnapshot(state); // CHANGE
        const scopes = user ? scopeCells(state).filter(cell => manages(state, user, cell)).map(cell => { // CHANGE
            const pageId = state.document.pages.find(page => page.doc === cell.node.ownerDocument)?.container?.getAttribute('id') || ''; // CHANGE
            const key = JSON.stringify([pageId, cell.id]); // CHANGE
            const canGrantCoordinator = !permissions.wholeGarden(policy.cells[key]) || permissions.canManageCoordination(policy, user.id, key, Date.now()); // CHANGE
            return { id: cell.id, pageId, label: cell.node.getAttribute('label') || cell.node.getAttribute('name') || cell.id, canGrantCoordinator }; // CHANGE
        }) : []; // CHANGE
        return { proof, bootstrap, canAdminister: !!user?.admin, scopes }; // CHANGE
    } // NEW
    /** Native callers resolve chat state from accepted membership, never renderer-supplied roles. */ // NEW
    async function memberContext(input) { // NEW
        await initialize(); const canvas = context.known(input.shareId);
        if (canvas && (canvas.revoked || canvas.projectRetired || canvas.projectFenced)) throw Object.assign(new Error('Project access was removed.'), { code: 'MEMBER_ACCESS_REMOVED' }); // NEW
        if (!canvas || canvas.protocolVersion !== SYNC_PROTOCOL.garden || canvas.pending || canvas.revoked || canvas.localRemoved || canvas.projectRetired || canvas.projectFenced) throw Object.assign(new Error('Project messaging is unavailable.'), { code: 'MEMBER_GROUP_UNAVAILABLE' });
        const store = collaborationStore(canvas), directory = path.join(canvas.folderPath, '.trellis', 'member-messages'), group = memberProjectGroup(canvas);
        const available = () => { if (!context.online?.() || canvas.paused || canvas.coordinatorDeviceId !== context.deviceId()) throw Object.assign(new Error('Waiting for the project coordinator.'), { code: 'MEMBER_OFFLINE' }); };
        if (input.intent) {
            const archive = createMemberMessageArchive({ directory, writeImmutable });
            await store.commitMemberMessage('member-delivery-' + digest(canonical(input.intent)), previous => archive.prepare(previous, input.intent, group, memberPrincipals(previous, canvas, 'project'), Date.now()), available);
        }
        const state = await store.read();
        return { group, directory, state, members: memberPrincipals(state, canvas, 'project'), owner: canvas.coordinatorDeviceId === context.deviceId(), coordinator: { deviceId: canvas.coordinatorDeviceId, publicKey: canvas.coordinatorPublicKey }, available: !canvas.paused && context.online?.() === true, ...(canvas.paused || context.sharingPaused?.() === true ? { availabilityReason: 'sharing-paused' } : {}) }; // CHANGE: only native pause flags classify an excluded project check.
    } // NEW
    /** Resolve journal policy from accepted state; renderer roles and filesystem paths are never trusted. */ // NEW
    async function journalContext(input) { // NEW
        await initialize(); const canvas = context.known(input.shareId); // NEW
        if (!canvas || canvas.protocolVersion !== SYNC_PROTOCOL.garden || canvas.pending || canvas.revoked || canvas.localRemoved || canvas.projectRetired || canvas.projectFenced) throw Object.assign(new Error('This project journal is unavailable.'), { code: 'JOURNAL_ACCESS_REMOVED' }); // NEW
        const domain = input.domain || input.intent?.payload?.scope?.domain; if (domain && domain !== 'events') throw new Error('Unsupported project journal namespace.'); // NEW
        const isEvents = domain === 'events', directory = path.join(canvas.folderPath, '.trellis', isEvents ? 'events' : 'journals'), scope = isEvents ? eventsScope(canvas) : projectJournalScope(canvas); // CHANGE
        const projectState = value => isEvents ? { ...value, ...eventsJournalState(value) } : value, archive = isEvents ? createEventsArchive({ directory, writeImmutable }) : createJournalArchive({ directory, writeImmutable }); // NEW
        if (input.probeOnly && !await fs.stat(directory).then(stat => stat.isDirectory()).catch(error => { if (error.code === 'ENOENT') return false; throw error; })) return null; // NEW: background journal maintenance does not parse unused garden documents.
        const store = collaborationStore(canvas); // NEW // NEW
        const available = () => { if (!context.online?.() || canvas.paused || canvas.coordinatorDeviceId !== context.deviceId()) throw Object.assign(new Error('Waiting for the project coordinator.'), { code: 'JOURNAL_OFFLINE' }); }; // NEW
        if (input.intent) { // NEW
            await store.commitJournal((isEvents ? 'events-' : 'journal-') + digest(canonical(input.intent)), previous => archive.prepare(projectState(previous), input.intent, scope, projectJournalManagers(previous, canvas)), available); // CHANGE
            await refresh(canvas, true); // NEW
        } // NEW
        const state = projectState(await store.read()); // CHANGE
        return { scope, directory, endpointDirectory: path.join(canvas.folderPath, '.trellis', 'member-messages', 'endpoints'), members: memberPrincipals(state, canvas, 'project'), managers: projectJournalManagers(state, canvas), state, owner: canvas.coordinatorDeviceId === context.deviceId(), coordinator: { deviceId: canvas.coordinatorDeviceId, publicKey: canvas.coordinatorPublicKey }, available: !canvas.paused && context.online?.() === true }; // NEW
    } // NEW
    async function command(input) { // NEW
        await initialize(); const canvas = context.known(input.shareId); // NEW
        if (!canvas || canvas.localRemoved || canvas.projectRetired) throw new Error('Download the garden before changing its community.'); // NEW
        const state = await canvasState(canvas), user = linked(state, input.identityId); // NEW
        if (!user.admin) throw new Error('A garden administrator must approve this change.'); // NEW
        const store = collaborationStore(canvas), snapshot = await store.snapshot(); // CHANGE
        if (input.kind === 'bootstrap' && input.data?.entry?.genesis?.payload?.data?.evidence?.payload?.coordination?.version === 2) { const entry = input.data.entry, founder = entry.genesis.payload.data; if (snapshot.community?.binding?.communityId !== entry.id) throw new Error('The bootstrap belongs to another project association.'); const repository = await directoryCoordinator.proofRepositoryFor(entry); await prepareGardenEvidence(founder.evidence, founder.anchor, { repository }); await store.retainProof(founder.evidence.payload.coordination.ref, repository, [{ scope: { kind: 'project', id: founder.anchor.shareId } }]); } // NEW: retain the pinned founder graph before signing a referencing project action.
        if (input.id) { // CHANGE: reuse the original immutable command when a delivery or effect-publication retry repeats its logical ID.
            const prior = (await store.submissionPage({ id: input.id })).entries[0]?.proposal?.payload, command = prior?.command; // CHANGE
            if (command) { const original = { ...command.payload.data }; if (input.data.generation === undefined) delete original.generation; if (command.payload.kind !== input.kind || command.payload.actorIdentityId !== input.identityId || canonical(original) !== canonical(input.data)) throw new Error('Garden association ID was reused with different contents.'); const result = await store.submitCommunityCommand(user.id, command); await refresh(canvas, true); return { ok: result.status === 'accepted' || result.status === 'pending', queued: result.status === 'pending', requestId: result.requestId }; } // CHANGE
        } // CHANGE
        const record = await sign({ schema: COMMUNITY_VERSION, id: input.id || makeId(), kind: input.kind, actorIdentityId: input.identityId, shareId: canvas.shareId, diagramId: canvas.diagramId, baseCommunity: digest(canonical(snapshot.community || null)), data: { ...input.data, generation: input.data.generation || makeId() } }); // CHANGE
        const result = await store.submitCommunityCommand(user.id, record); await refresh(canvas, true); // CHANGE
        if (['rejected', 'conflict'].includes(result.status)) { const entry = (await store.submissionPage({ id: result.requestId })).entries[0]; throw new Error(entry?.outcome?.reason || 'Garden association was rejected.'); } // CHANGE
        return { ok: true, queued: result.status !== 'accepted', requestId: result.requestId }; // CHANGE
    } // NEW
    /** Materialize eligibility from accepted Users policy, never from UI claims or pending invites. */ // NEW
    async function evidence(canvas, state) { // NEW
        const principals = exchangeGardenPrincipals(state, canvas, Date.now()), exchangeScopes = principals.exchangeScopes; // CHANGE
        const members = principals.members.map(member => ({ ...member, name: state.store.users.find(user => user.id === member.userId)?.name || member.identityId, manager: scopeCells(state).some(cell => manages(state, state.store.users.find(user => user.id === member.userId), cell)) })); // CHANGE
        const association = await binding(canvas), previous = await previousEvidence(canvas); // CHANGE
        const policies = (context.capabilities || SYNC_PROTOCOL.capabilities).backup ? (await collaborationStore(canvas).snapshot()).backupConsents || [] : []; // CHANGE
        const backupApproval = policies.find(policy => !policy.detached && policy.approval.payload.enabled && policy.approval.payload.communityId === association?.communityId && policy.approval.payload.bindingGeneration === association.generation)?.approval; // CHANGE
        const descriptor = await context.descriptor(canvas.shareId); // NEW
        const { coordination } = descriptor; // CHANGE
        const coordinatorEndpointRef = COMMUNITY_VERSION >= 3 ? await collaborationStore(canvas).proofRepository.putRecord(await endpoint()) : null; // NEW // CHANGE: the directory and its download descriptor attest the same accepted position.
        const catalog = await locationCatalog().catch(() => null); // CHANGE
        const knownCities = new Map((catalog || []).map(cityRecord).filter(Boolean).map(city => [city.cityId, city])); // CHANGE
        for (const city of (previous?.payload.moduleCities || []).map(cityRecord).filter(Boolean)) if (!knownCities.has(city.cityId)) knownCities.set(city.cityId, city); // NEW: retain verified coordinates missing from this device's catalog.
        const locations = projectSummary(state, [...knownCities.values()], true); // CHANGE
        const mapPreviews=publishedGardenPoints(state,association,members); // NEW
        // Never forward generated local weather coordinates as directory cities.
        locations.moduleCities = locations.moduleCities.filter(city => { // CHANGE: legacy city keys are opaque. Generated weather IDs occupy the reserved numeric range.
            const id = String(city.cityId).trim();
            return id && (Number.isNaN(Number(id)) || Number(id) < 1000000000);
        });
        locations.locationsComplete=locations.moduleCities.length===locations.gardenModuleCount;
        const retiredSigners = []; // CHANGE: checkpoint-covered community acceptance removes the need for lifetime per-author journal IDs.
        const acceptedState = await collaborationStore(canvas).snapshot(), acceptedJournal = journalState(acceptedState); // CHANGE
        const fields = { ...(state.store.projectOwnership === 1 ? { projectOwnership: 1 } : {}), ...(acceptedState.exchangeRecords?.['farm-settings'] ? { fulfillment: acceptedState.exchangeRecords['farm-settings'].farm } : {}), journal: { journalProtocol: 1, journalPublishedRoot: acceptedJournal.journalPublishedRoot, journalPublishedCount: acceptedJournal.journalPublishedCount }, ...(acceptedState.eventsProtocol ? { events: eventsPublicState(acceptedState) } : {}), schema: COMMUNITY_VERSION, kind: 'garden-evidence', descriptor, binding: association, ...(mapPreviews.length ? {mapPreviews} : {}), ...(backupApproval ? { backupApproval } : {}), name: projectName(state) || canvas.projectName || canvas.label, members, exchangeScopes, coordination, retiredSigners, ...(locations.projectImages ? { projectImages: COMMUNITY_VERSION >= 3 ? await publicProjectImages(locations.projectImages, collaborationStore(canvas).proofRepository) : locations.projectImages } : {}), userCount: locations.userCount, plantingCount: locations.plantingCount, moduleCities: locations.moduleCities, gardenModuleCount: locations.gardenModuleCount, locationsComplete: locations.locationsComplete, ...(coordinatorEndpointRef ? { coordinatorEndpointRef } : {}), deleted: false }; // CHANGE: publish only the event discovery root, never private manager or roster roots.
        if (previous && canonical({ ...previous.payload, revision: 0 }) === canonical({ ...fields, revision: 0 })) { if (canonical(await optional(path.join(area(canvas), 'evidence.json')).catch(() => null)) !== canonical(previous)) await publishGardenRecord(canvas, 'evidence.json', previous); return previous; } // CHANGE: repair tampering without rewriting unchanged evidence on every poll.
        const record = signRecord({ ...fields, revision: (previous?.payload.revision || 0) + 1 }, context.keys().privateKey); // NEW
        await writeAtomic(evidencePath(canvas), JSON.stringify(record)); await publishGardenRecord(canvas, 'evidence.json', record); return record; // CHANGE
    } // NEW
    /** A coordinator needs no personal session to validate opaque journal requests. */ // NEW
    async function refreshJournalDomain(canvas, domain) { // CHANGE: independent namespaces reuse the same serialized coordinator.
        if (canvas.protocolVersion !== SYNC_PROTOCOL.garden || canvas.paused || canvas.localRemoved || canvas.revoked || canvas.pending || canvas.projectRetired || canvas.projectFenced || canvas.coordinatorDeviceId !== context.deviceId() || context.online?.() !== true) return; // NEW
        const isEvents = domain === 'events', directory = path.join(canvas.folderPath, '.trellis', isEvents ? 'events' : 'journals'), store = collaborationStore(canvas), scope = isEvents ? eventsScope(canvas) : projectJournalScope(canvas); // CHANGE
        const projectState = value => isEvents ? { ...value, ...eventsJournalState(value) } : value; // NEW
        const requests = await fs.stat(path.join(directory, 'requests')).then(stat => stat.isDirectory()).catch(error => { if (error.code === 'ENOENT') return false; throw error; }); // NEW
        if (!requests && !store.hasJournalWork?.()) return; // NEW
        let state = projectState(await store.read()); const archive = isEvents ? createEventsArchive({ directory, writeImmutable }) : createJournalArchive({ directory, writeImmutable }); // CHANGE
        const available = () => context.online?.() === true && canvas.coordinatorDeviceId === context.deviceId() && !canvas.paused && !canvas.revoked && !canvas.projectRetired && !canvas.projectFenced; // NEW
        if (requests) state = await acceptJournalRequests({ directory, scope, state, options: isEvents ? eventsJournalOptions : {}, managers: projectJournalManagers(state, canvas), coordinator: { publicKey: canvas.coordinatorPublicKey }, available, sign, write: (filename, record) => writeAtomic(filename, canonical(record)), commit: async intent => { const result = await store.commitJournal((isEvents ? 'events-' : 'journal-') + digest(canonical(intent)), previous => archive.prepare(projectState(previous), intent, scope, projectJournalManagers(previous, canvas)), () => { if (!available()) throw Object.assign(new Error('Waiting for the project coordinator.'), { code: 'JOURNAL_OFFLINE' }); }); return { ...result, state: projectState(result.state) }; } }); // CHANGE
        if (!(isEvents ? state.eventsProtocol : state.journalProtocol) || !available()) return; // CHANGE
        const association = state.community, entry = association?.bootstrap?.payload?.data?.entry; // NEW
        if ((context.capabilities || SYNC_PROTOCOL.capabilities).communities && entry && association.binding?.communityId === entry.id && state.journalPublishedRoot) { // NEW
            const community = await directoryCoordinator.current({ entry, operation: 'journalContext' }); // NEW
            if (community.state.gardens.some(garden => garden.anchor.shareId === canvas.shareId && garden.anchor.diagramId === canvas.diagramId && garden.bindingGeneration === association.binding.generation)) await archive.mirrorPublic(state, path.join(isEvents ? path.join(path.dirname(community.directory), 'events') : community.directory, 'projects', safeId(canvas.diagramId))); // CHANGE
        } // NEW
        const previous = await previousEvidence(canvas), published = { journalProtocol: 1, journalPublishedRoot: state.journalPublishedRoot || null, journalPublishedCount: state.journalPublishedCount || 0 }; // NEW
        if (available() && canonical(previous?.payload?.[isEvents ? 'events' : 'journal'] || null) !== canonical(published)) await evidence(canvas, await canvasState(canvas)); // CHANGE
    } // NEW
    async function refreshJournal(canvas) { await refreshJournalDomain(canvas); await refreshJournalDomain(canvas, 'events'); } // NEW
    async function refresh(canvas, force = false, { maintenance = true } = {}) { // CHANGE
        if (maintenance) await refreshJournal(canvas); // CHANGE: point evidence reads do not wait for unrelated journal or backup maintenance.
        if (!(context.capabilities || SYNC_PROTOCOL.capabilities).communities) return; // NEW: retained replay-era communities never enter ordinary v4 polling.
        if (canvas.localRemoved || canvas.revoked || canvas.pending || canvas.projectRetired) return; // NEW
        if (!force && !await fs.stat(area(canvas)).then(s => s.isDirectory()).catch(error => { if (error.code === 'ENOENT') return false; throw error; })) return; // NEW
        const localEndpoint = await endpoint(); // NEW
        const endpointPath = path.join(area(canvas), 'endpoints', safeId(context.deviceId()) + '.json'); // NEW
        if (canonical(await optional(endpointPath)) !== canonical(localEndpoint)) await writeAtomic(endpointPath, JSON.stringify(localEndpoint)); // CHANGE
        if (collaborationStore(canvas).hasExchangeKeys?.() === true) await publishExchangeEndpoint({ shareId: canvas.shareId }); // CHANGE
        if (canvas.coordinatorDeviceId !== context.deviceId()) return; // NEW
        const state = await canvasState(canvas); // NEW
        if (maintenance && (context.capabilities || SYNC_PROTOCOL.capabilities).backup) await refreshBackups(canvas); // CHANGE
        const accepted = (await collaborationStore(canvas).snapshot()).community; // CHANGE
        if (accepted?.bootstrap) { // CHANGE: materialize only the checkpoint's current association; retained history is explicit lookup only.
            const record = accepted.bootstrap, p = record.payload; // CHANGE
            if (canonical(await optional(path.join(area(canvas), 'bootstrap.json'))) !== canonical(record)) await publishGardenRecord(canvas, 'bootstrap.json', record); // CHANGE
            const filename = path.join(area(canvas), 'bootstrap-history', safeId(p.data.communityId) + '-' + safeId(p.data.entry.genesisHash) + '.json'); // CHANGE
            if (!await optional(filename)) await writeImmutable(filename, record).catch(async error => { if (error.code !== 'EEXIST') throw error; }); // CHANGE: retain the first accepted endorsement for this exact pinned genesis.
        } // CHANGE
        await evidence(canvas, state); // NEW
    } // NEW
    async function endpoints(input) { // NEW
        const canvas = context.known(input.shareId); if (!canvas || canvas.projectRetired || canvas.localRemoved || canvas.pending || canvas.revoked) return []; // CHANGE: never load a projection to publish endpoints after its files have moved.
        const state = await canvasState(canvas), result = []; // NEW
        for (const member of canvas.members) { // NEW
            const user = state.store.users?.find(u => u.id === member.userId && !u.disabled); // NEW
            if (!user || !hasCanvasAccess(state, user.id) || !scopeCells(state).some(c => manages(state, user, c))) continue; // NEW
            const record = await optional(path.join(area(canvas), 'endpoints', safeId(member.deviceId) + '.json')); // NEW
            if (record && verifyRecord(record, member.publicKey)) result.push(record); // NEW
        } // NEW
        return result; // NEW
    } // NEW
    /** Bind a replacement to the last accepted project endpoint; another peer cannot replay an older self-signed key. */ // NEW
    async function publishExchangeEndpoint(input) { // NEW
        await initialize(); const canvas = context.known(input.shareId); // NEW
        if (!canvas || context.online?.() !== true || canvas.paused || canvas.revoked || canvas.pending || canvas.localRemoved || canvas.projectRetired || canvas.projectFenced) throw Object.assign(new Error('Current online garden access is required to publish an encryption endpoint.'), { code: 'EXCHANGE_OFFLINE' }); // NEW
        const snapshot = await collaborationStore(canvas).snapshot(), own = await endpoint(); // NEW
        const approved = canvas.members.some(member => member.deviceId === own.payload.deviceId && member.publicKey === own.payload.publicKey && hasCanvasAccess(inspectDiagram(snapshot.xml), member.userId)); // CHANGE
        if (!approved && !coordinatorCandidates(canvas, snapshot.xml, snapshot.backupConsents || [], snapshot).some(candidate => candidate.deviceId === own.payload.deviceId && candidate.publicKey === own.payload.publicKey)) return { changed: false }; // CHANGE: ordinary owner devices publish their private-view endpoint without receiving the coordinator vault.
        const filename = path.join(area(canvas), 'endpoints', safeId(own.payload.deviceId) + '.json'); let changed = canonical(await optional(filename)) !== canonical(own); // NEW
        if (changed) await writeAtomic(filename, JSON.stringify(own)); // NEW
        const prior = snapshot.exchangeVault?.recipients.find(recipient => recipient.payload.deviceId === own.payload.deviceId) || Object.values(snapshot.exchangeRecords || {}).filter(head => head.type === 'owner-workspace').flatMap(head => head.ownerEndpoints || []).find(recipient => recipient.payload.deviceId === own.payload.deviceId); // CHANGE
        if (!prior || canonical(prior) === canonical(own)) return { changed }; // NEW
        const update = signRecord({ schema: 1, kind: 'exchange-endpoint-update', shareId: canvas.shareId, diagramId: canvas.diagramId, deviceId: own.payload.deviceId, previousDigest: digest(canonical(prior)), endpoint: own }, context.keys().privateKey); // NEW
        const updatePath = path.join(area(canvas), 'endpoint-updates', safeId(own.payload.deviceId) + '.json'); // NEW
        if (canonical(await optional(updatePath)) !== canonical(update)) { await writeAtomic(updatePath, JSON.stringify(update)); changed = true; } // NEW
        return { changed }; // NEW: publication requests no stock effect and does not claim coordinator readiness.
    } // NEW
    function endpointReplacement(update, canvas, candidate, prior, endpoint) { // NEW
        const value = update?.payload; // NEW
        return value?.schema === 1 && value.kind === 'exchange-endpoint-update' && Object.keys(value).every(key => ['schema', 'kind', 'shareId', 'diagramId', 'deviceId', 'previousDigest', 'endpoint'].includes(key)) && value.shareId === canvas.shareId && value.diagramId === canvas.diagramId && value.deviceId === candidate.deviceId && value.previousDigest === digest(canonical(prior)) && canonical(value.endpoint) === canonical(endpoint) && verifyRecord(update, candidate.publicKey); // NEW
    } // NEW
    /** Called inside accepted preparation: use the supplied snapshot rather than reentering the project queue. */ // CHANGE
    async function workspaceRecipients(canvas, snapshot, identityId) { // CHANGE
        const parsed = inspectDiagram(snapshot.xml), shared = snapshot.ownerWorkspaceProtocol === 3, own = await endpoint(), result = [], priorHeads = Object.values(snapshot.exchangeRecords || {}).filter(head => head.type === 'owner-workspace' && (shared || head.workspace.ownerIdentityId === identityId)); // CHANGE
        for (const member of canvas.members) { // CHANGE
            if (!parsed.store.users?.some(user => user.id === member.userId && (shared ? user.admin && user.portableIdentityId : user.portableIdentityId === identityId) && !user.disabled && hasCanvasAccess(parsed, user.id))) continue; // CHANGE
            const prior = priorHeads.flatMap(head => head.ownerEndpoints).find(endpoint => endpoint.payload.deviceId === member.deviceId); // CHANGE
            const candidate = member.deviceId === own.payload.deviceId ? own : await optional(path.join(area(canvas), 'endpoints', safeId(member.deviceId) + '.json')) || prior; // CHANGE: a missing transport hint does not revoke an accepted, still-approved owner endpoint.
            if (!candidate || candidate.payload?.deviceId !== member.deviceId || candidate.payload?.publicKey !== member.publicKey || candidate.payload?.kind !== 'community-endpoint' || !verifyRecord(candidate, member.publicKey)) continue; // CHANGE
            if (prior && canonical(prior) !== canonical(candidate)) { // CHANGE
                const update = await optional(path.join(area(canvas), 'endpoint-updates', safeId(member.deviceId) + '.json')); // CHANGE
                if (!endpointReplacement(update, canvas, member, prior, candidate)) throw Object.assign(new Error('The owner device must acknowledge its replacement encryption key.'), { code: 'PEER_DEPENDENCY_PENDING' }); // CHANGE
            } // CHANGE
            result.push(candidate); // CHANGE
        } // CHANGE
        return result.sort((left, right) => left.payload.deviceId.localeCompare(right.payload.deviceId)); // CHANGE
    } // CHANGE
    /** Coordinator key delivery follows project succession eligibility, independently of personal Exchange permissions. */ // NEW
    async function coordinatorEndpoints(canvas, snapshot) { // NEW
        const own = await endpoint(), result = []; // NEW
        for (const candidate of coordinatorCandidates(canvas, snapshot.xml, snapshot.backupConsents || [], snapshot)) { // NEW
            const record = candidate.deviceId === own.payload.deviceId ? own : await optional(path.join(area(canvas), 'endpoints', safeId(candidate.deviceId) + '.json')).catch(() => null); // NEW
            if (record?.payload?.schema !== COMMUNITY_VERSION || record.payload.kind !== 'community-endpoint' || record.payload.deviceId !== candidate.deviceId || record.payload.publicKey !== candidate.publicKey || !verifyRecord(record, candidate.publicKey)) continue; // CHANGE
            const prior = snapshot.exchangeVault?.recipients.find(recipient => recipient.payload.deviceId === candidate.deviceId); // NEW
            if (candidate.deviceId !== own.payload.deviceId && prior && canonical(prior) !== canonical(record)) { // NEW
                const update = await optional(path.join(area(canvas), 'endpoint-updates', safeId(candidate.deviceId) + '.json')).catch(() => null); // NEW
                if (!endpointReplacement(update, canvas, candidate, prior, record)) continue; // NEW: retain the accepted wrap until the actual device endorses a replacement against it.
            } // NEW
            result.push(record); // NEW
        } // NEW
        return result; // NEW
    } // NEW
    /** Private member intake uses an accepted coordinator wrap; mutable endpoint files cannot select a departed encryption key. */ // NEW
    async function submissionRecipients(input) { // NEW
        await initialize(); const canvas = context.known(input.shareId); // NEW
        if (!canvas || context.online?.() !== true || canvas.paused || canvas.revoked || canvas.pending || canvas.localRemoved || canvas.projectRetired || canvas.projectFenced) throw Object.assign(new Error('Connect the proposing garden before submitting a private agreement.'), { code: 'EXCHANGE_OFFLINE' }); // NEW
        const snapshot = await collaborationStore(canvas).snapshot(), eligible = coordinatorCandidates(canvas, snapshot.xml, snapshot.backupConsents || [], snapshot), own = await endpoint(); // NEW
        const recipients = snapshot.exchangeVault?.recipients || (canvas.coordinatorDeviceId === own.payload.deviceId ? [own] : []); // NEW
        const selected = recipients.filter(endpoint => eligible.some(candidate => candidate.deviceId === endpoint.payload.deviceId && candidate.publicKey === endpoint.payload.publicKey)); // NEW
        if (!selected.some(endpoint => endpoint.payload.deviceId === canvas.coordinatorDeviceId && endpoint.payload.publicKey === canvas.coordinatorPublicKey)) throw Object.assign(new Error('Waiting for accepted private coordinator delivery keys.'), { code: 'EXCHANGE_KEYS_UNAVAILABLE' }); // NEW
        return selected; // NEW
    } // NEW
    /** Rewrap for new eligible successors; exclusions and changed encryption keys rotate future content before private delivery. */ // NEW
    async function refreshExchangeKeys(input) { // NEW
        await initialize(); const canvas = context.known(input.shareId); // NEW
        const available = () => { if (context.online?.() !== true || canvas?.paused || canvas?.coordinatorDeviceId !== context.deviceId() || canvas.revoked || canvas.pending || canvas.localRemoved || canvas.projectRetired || canvas.projectFenced) throw Object.assign(new Error('Current online originating-garden authority is required for private key maintenance.'), { code: 'EXCHANGE_OFFLINE' }); }; // NEW
        available(); const store = collaborationStore(canvas), snapshot = await store.snapshot(), prior = snapshot.exchangeVault; // NEW
        if (!prior) return { changed: false }; // NEW: opaque legacy heads cannot invent an encryption history.
        const eligible = coordinatorCandidates(canvas, snapshot.xml, snapshot.backupConsents || [], snapshot); // CHANGE
        if (!eligible.some(candidate => candidate.deviceId === context.deviceId())) return { changed: false }; // NEW: a departed coordinator must finish handoff before the successor rotates future keys.
        const received = await coordinatorEndpoints(canvas, snapshot); // CHANGE
        const recipients = prior.recipients.filter(endpoint => eligible.some(candidate => candidate.deviceId === endpoint.payload.deviceId && candidate.publicKey === endpoint.payload.publicKey) && !received.some(next => next.payload.deviceId === endpoint.payload.deviceId)); // NEW: a temporarily missing endpoint does not revoke a still-eligible successor's accepted key wrap.
        recipients.push(...received); recipients.sort((left, right) => left.payload.deviceId < right.payload.deviceId ? -1 : 1); // CHANGE
        if (prior.keyFormat === 2 && canonical(recipients) === canonical(prior.recipients)) return { changed: false }; // CHANGE: stable legacy recipients still require one accepted bounded-key upgrade.
        const requestHash = digest(canonical({ previous: digest(canonical(prior)), recipients })), vault = createExchangeVault({ canvas, transport: { endpoint, open, seal }, writeImmutable }); // CHANGE
        const accepted = await store.commitExchange('exchange-keys-' + requestHash, requestHash, previous => { // CHANGE
            if (digest(canonical(previous.exchangeVault)) !== digest(canonical(prior))) throw Object.assign(new Error('Accepted coordinator keys changed. Refresh endpoint delivery.'), { code: 'EXCHANGE_STATE_CHANGED' }); // NEW
            return vault.prepare(previous, recipients, requestHash); // NEW
        }, available); // NEW
        return { changed: true, keyId: accepted.state.exchangeVault.keyId, generation: accepted.state.exchangeVault.generation }; // NEW
    } // NEW
    /** Project approval follows a trusted directory role; each current receiving device must explicitly consent. */ // CHANGE
    async function projectBackup(input) { // CHANGE
        await initialize(); if (!(context.capabilities || SYNC_PROTOCOL.capabilities).backup) throw new Error('Community backup awaits qualification.'); // CHANGE
        const canvas = context.known(input.shareId); if (!canvas || canvas.backupOnly) throw new Error('Download the project before approving backup.'); // CHANGE
        const state = await canvasState(canvas), user = linked(state, input.identityId), member = canvas.members.find(member => member.deviceId === context.deviceId() && member.userId === user.id); // CHANGE
        if (!member || !user.admin) throw new Error('Current project-administrator approval on its authenticated device is required.'); // CHANGE
        const store = collaborationStore(canvas), snapshot = await store.snapshot(); // CHANGE
        if (input.operation === 'read') return { policies: snapshot.backupConsents || [] }; // CHANGE
        const authorized = await authorizedDirectory(input.entry, { shareId: canvas.shareId, diagramId: canvas.diagramId, identityIds: [input.identityId] }, input.communityProof); input = { ...input, communityProof: authorized.proof }; const directory = await directoryAuthority(input.communityProof, input.entry, authorized.authorization); // CHANGE
        if (input.enabled !== true && input.enabled !== false || !(directory.selected ? directory.selected.has('members', input.identityId) : directory.state.members.has(input.identityId))) throw new Error('Choose a community you currently belong to.'); // CHANGE
        const binding = snapshot.community?.binding; // CHANGE
        const garden = directory.selected?.garden(canvas.shareId, canvas.diagramId); // NEW
        const admitted = directory.selected ? !!garden && garden.anchor.genesisCoordinatorPublicKey === (canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey) && garden.bindingGeneration === binding?.generation : directory.state.gardens.some(garden => garden.anchor.shareId === canvas.shareId && garden.anchor.diagramId === canvas.diagramId && garden.anchor.genesisCoordinatorPublicKey === (canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey) && garden.bindingGeneration === binding?.generation); // CHANGE
        if (binding?.communityId !== input.entry.id || !admitted) throw new Error('Backup requires a current admitted garden association.'); // CHANGE
        const policy = snapshot.backupConsents?.find(policy => policy.approval.payload.communityId === input.entry.id), prior = policy?.approval; // CHANGE
        if (policy?.approval.payload.automatic === true && input.enabled === false) throw new Error('Community backup is automatic while the project belongs to this community. Leave the community to end backup authority.'); // CHANGE
        const repeat = !policy?.detached && prior?.payload.generation === input.entry.genesisHash && prior.payload.bindingGeneration === binding.generation && prior.payload.enabled === input.enabled; // CHANGE
        const approval = repeat ? prior : signRecord({ version: 1, kind: 'backup-approval', shareId: canvas.shareId, diagramId: canvas.diagramId, deviceId: context.deviceId(), communityId: input.entry.id, generation: input.entry.genesisHash, bindingGeneration: binding.generation, role: 'community-coordinator', enabled: input.enabled, revision: (prior?.payload.revision ?? 0) + 1 }, context.keys().privateKey); // CHANGE
        if (!repeat) { // CHANGE
            if (directory.selected) await directoryCoordinator.retainProof(input.entry, input.communityProof, store); // NEW
            try { await store.updateBackup({ approval, acceptance: null, entry: input.entry, communityProof: input.communityProof, ...(authorized.authorization ? { authorization: authorized.authorization } : {}) }, user.id); } // CHANGE
            catch (error) { if (error.code === 'PEER_PENDING') return { status: 'pending' }; throw error; } // CHANGE
        } // CHANGE
        await refresh(canvas, true); // CHANGE: publish only accepted approval through coordinator-signed garden evidence.
        return { approval, descriptor: await context.descriptor(canvas.shareId), status: input.enabled ? 'awaiting-consent' : 'disabled' }; // CHANGE
    } // CHANGE
    /** Verify role changes and withdrawal from exact current heads without listing backup archives. */ // CHANGE
    async function refreshBackups(canvas) { // CHANGE
        if (context.online?.() !== true || canvas.coordinatorDeviceId !== context.deviceId() || canvas.paused || canvas.pending || canvas.revoked || canvas.localRemoved || canvas.projectRetired || canvas.projectFenced) return; // NEW: only the available accepted project owner ingests backup policy.
        const store = collaborationStore(canvas); let snapshot = await store.snapshot(); // CHANGE
        const bootstrap = snapshot.community?.bootstrap?.payload?.data, binding = snapshot.community?.binding; // CHANGE
        if (bootstrap?.entry && binding?.communityId === bootstrap.entry.id && !snapshot.backupConsents?.some(policy => !policy.detached && policy.approval.payload.automatic === true && policy.approval.payload.communityId === binding.communityId && policy.approval.payload.bindingGeneration === binding.generation && policy.approval.payload.enabled)) { // CHANGE
            const entry = bootstrap.entry, authorized = await authorizedDirectory(entry, { shareId: canvas.shareId, diagramId: canvas.diagramId }), communityProof = authorized.proof, directory = await directoryAuthority(communityProof, entry, authorized.authorization); // CHANGE
            const garden = directory.selected?.garden(canvas.shareId, canvas.diagramId); // NEW
            if (directory.selected ? garden?.bindingGeneration === binding.generation : directory.state.gardens.some(garden => garden.anchor.shareId === canvas.shareId && garden.bindingGeneration === binding.generation)) { // CHANGE
                const prior = snapshot.backupConsents?.find(policy => policy.approval.payload.communityId === entry.id); // CHANGE
                const approval = signRecord({ version: 1, kind: 'backup-approval', shareId: canvas.shareId, diagramId: canvas.diagramId, deviceId: context.deviceId(), communityId: entry.id, generation: entry.genesisHash, bindingGeneration: binding.generation, role: 'community-coordinator', automatic: true, projectAuthority: await store.coordinationEvidence(), enabled: true, revision: (prior?.approval.payload.revision || 0) + 1 }, context.keys().privateKey); // CHANGE
                if (directory.selected) await directoryCoordinator.retainProof(entry, communityProof, store, authorized.authorization); // NEW
                await store.updateBackup({ approval, acceptance: null, entry, communityProof, ...(authorized.authorization ? { authorization: authorized.authorization } : {}) }); snapshot = await store.snapshot(); // CHANGE
            } // CHANGE
        } // CHANGE
        for (const previous of snapshot.backupConsents || []) { // CHANGE
            if (!previous.approval.payload.enabled || previous.detached) continue; // CHANGE: revocation floors require no live directory reads.
            const hash = digest(canonical(previous.approval)), record = await optional(path.join(context.userDataPath, 'community-data', safeId(previous.entry.id), 'current-v' + SYNC_PROTOCOL.community + '/backup-consents', hash + '.json')); // CHANGE
            if (SYNC_PROTOCOL.community >= 3 && previous.communityProof && previous.role && snapshot.community?.binding?.communityId === previous.approval.payload.communityId && snapshot.community.binding.generation === previous.approval.payload.bindingGeneration && (!record || canonical(record) === canonical(previous.acceptance))) { // NEW
                const head = await directoryCoordinator.current({ entry: previous.entry, operation: 'directoryHead', identityId: null }), accepted = await directoryCoordinator.readProof(previous.entry, previous.communityProof, { authorization: previous.authorization }); // NEW
                if (canonical(head.position) === canonical(accepted.position) && !head.metadata.archived) continue; // NEW: unchanged signed position and consent need no fresh nonce, retained graph copy or accepted project update.
            } // NEW
            if (SYNC_PROTOCOL.community < 3) await directoryCoordinator.current({ entry: previous.entry, operation: 'snapshot' }); // CHANGE
            const authorized = await authorizedDirectory(previous.entry, { shareId: canvas.shareId, diagramId: canvas.diagramId }), communityProof = authorized.proof, authority = await directoryAuthority(communityProof, previous.entry, authorized.authorization); // CHANGE
            const p = previous.approval.payload, binding = snapshot.community?.binding; // CHANGE
            const garden = authority.selected?.garden(canvas.shareId, canvas.diagramId); // NEW
            const admitted = authority.selected ? !!garden && garden.bindingGeneration === binding?.generation : authority.state.gardens.some(garden => garden.anchor.shareId === canvas.shareId && garden.anchor.diagramId === canvas.diagramId && garden.bindingGeneration === binding?.generation); // CHANGE
            if (binding?.communityId !== p.communityId || p.bindingGeneration !== undefined && p.bindingGeneration !== binding.generation || !admitted) { // CHANGE
                if (authority.selected) await directoryCoordinator.retainProof(previous.entry, communityProof, store, authorized.authorization); // NEW
                await store.updateBackup({ approval: previous.approval, acceptance: null, entry: previous.entry, communityProof, ...(authorized.authorization ? { authorization: authorized.authorization } : {}), detached: true }); // CHANGE
                continue; // CHANGE
            } // CHANGE
            const sameRole = previous.role?.deviceId === authority.coordinator.deviceId && previous.role.publicKey === authority.coordinator.publicKey && previous.role.epoch === authority.epoch; // CHANGE
            const acceptance = record?.payload?.deviceId === authority.coordinator.deviceId && verifyRecord(record, authority.coordinator.publicKey) ? record : sameRole ? previous.acceptance : null; // CHANGE: missing transport bytes cannot withdraw current signed consent.
            const receiver = authority.selected ? authority.selected.candidate(authority.coordinator.deviceId) : communityCoordinatorCandidates({ members: communityDevices(authority.state) }, authority.state).find(device => device.deviceId === authority.coordinator.deviceId && device.publicKey === authority.coordinator.publicKey); // CHANGE
            const roleEligible = !!receiver && receiver.source !== 'hosted'; // NEW // CHANGE
            if (sameRole && previous.eligible === (!!acceptance?.payload.enabled && roleEligible) && canonical(previous.acceptance) === canonical(acceptance)) continue; // CHANGE: unrelated directory edits cannot create a project/evidence refresh loop.
            if (authority.selected) await directoryCoordinator.retainProof(previous.entry, communityProof, store, authorized.authorization); // NEW
            await store.updateBackup({ approval: previous.approval, acceptance, entry: previous.entry, communityProof, ...(authorized.authorization ? { authorization: authorized.authorization } : {}) }); await configureCanvas(canvas); // CHANGE
        } // CHANGE
        if ((await store.snapshot()).exchangeVault) await refreshExchangeKeys({ shareId: canvas.shareId }); // NEW: signed backup participation drives key continuity even when no content head changes.
    } // CHANGE
    /** Recheck the actual manager and selected scopes against fresh accepted project policy. */ // NEW
    async function grant(input) { // NEW
        await initialize(); const canvas = context.known(input.shareId); // NEW
        if (!canvas || canvas.localRemoved || canvas.projectRetired) throw new Error('The garden is unavailable.'); // NEW
        if (canvas.coordinatorDeviceId !== context.deviceId()) return { ok: false, waiting: true, reason: 'Waiting for the garden coordinator.' }; // NEW
        const state = await canvasState(canvas), request = input.request, decision = input.decision, d = decision.payload.data; // NEW
        const grantPath = path.join(area(canvas), 'applied-grants', safeId(request.payload.id) + '.json'), applied = await optional(grantPath); // NEW
        if (applied) { // NEW
            verifyGardenEvidence(applied.evidence, { shareId: canvas.shareId, diagramId: canvas.diagramId, genesisCoordinatorPublicKey: canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey }); // NEW
            if (!verifyRecord(applied.receipt, applied.evidence.payload.descriptor.coordinatorPublicKey) || applied.receipt.payload.requestId !== request.payload.id) throw new Error('Invalid durable access receipt.'); // NEW
            const active = state.store.users.find(u => u.id === applied.receipt.payload.workerId && u.portableIdentityId === request.payload.actorIdentityId && !u.disabled); // NEW
            if (!active || !hasCanvasAccess(state, active.id)) throw new Error('This request was already applied and access later changed. Submit a fresh request.'); // NEW
            await configureCanvas(canvas); return { ok: true, descriptor: await context.descriptor(canvas.shareId), workerId: active.id, viewerRole: acceptedRoles(canvas, await collaborationStore(canvas).snapshot(), Date.now())(active.id) }; // NEW
        } // NEW
        if (request.payload.schema !== COMMUNITY_VERSION || request.payload.kind !== 'access-request' || request.payload.data.shareId !== canvas.shareId || request.payload.data.diagramId !== canvas.diagramId || decision.payload.kind !== 'access-decision') throw new Error('Garden access request context does not match.'); // NEW
        const currentBootstrap = await optional(path.join(area(canvas), 'bootstrap.json')), pinnedHash = input.communityGenesisHash || input.communityProof?.genesisHash || currentBootstrap?.payload?.data?.entry?.genesisHash; // CHANGE: a retained request selects its original accepted association even after the garden moves.
        if (!pinnedHash) throw new Error('Access request has no trusted community association.'); // NEW
        const bootstrap = await optional(path.join(area(canvas), 'bootstrap-history', safeId(request.payload.communityId) + '-' + safeId(pinnedHash) + '.json')) || currentBootstrap, communityEntry = bootstrap?.payload?.data?.entry; // CHANGE
        if (!communityEntry || pinnedHash !== communityEntry.genesisHash || request.payload.communityId !== communityEntry.id) throw new Error('Access request has no trusted community association.'); // NEW
        const independent = independentRequestSource(input.sourceEvidence); if (!Array.isArray(request.payload.data.devices) || request.payload.data.devices.length > 512) throw Error('Invalid requester device list.'); // NEW
        const authorized = await authorizedDirectory(communityEntry, { shareId: canvas.shareId, diagramIds: input.sourceAnchor ? [input.sourceAnchor.diagramId] : [], identityIds: [request.payload.actorIdentityId], deviceIds: request.payload.data.devices.map(device => device.deviceId) }, input.communityProof); input = { ...input, communityProof: authorized.proof }; // NEW
        const selectedCommunity = input.communityProof?.kind === 'record' ? await directoryCoordinator.readProof(communityEntry, input.communityProof, { authorization: authorized.authorization }) : null, community = selectedCommunity ? communityFactsFromSelected(selectedCommunity, communityEntry) : null, legacy = selectedCommunity ? null : verifyCommunityEvidence(input.communityProof, communityEntry); // CHANGE: private access requests carry a pinned checkpoint and bounded tail, never a replay-era journal.
        if (!(community ? community.member(request.payload.actorIdentityId) : legacy.members.has(request.payload.actorIdentityId)) || !independent && !(community ? community.garden(input.sourceAnchor.shareId, input.sourceAnchor.diagramId)?.anchor.genesisCoordinatorPublicKey === input.sourceAnchor.genesisCoordinatorPublicKey : legacy.gardens.some(g => g.anchor.shareId === input.sourceAnchor.shareId && g.anchor.genesisCoordinatorPublicKey === input.sourceAnchor.genesisCoordinatorPublicKey)) || !(community ? community.garden(canvas.shareId, canvas.diagramId) : legacy.gardens.some(g => g.anchor.shareId === canvas.shareId))) throw new Error('The requester was not a member of this garden community.'); // NEW
        const manager = linked(state, decision.payload.actorIdentityId), managerDevice = canvas.members.find(m => m.deviceId === decision.payload.authorDeviceId && m.userId === manager.id); // NEW
        if (!managerDevice || !verifyRecord(decision, managerDevice.publicKey) || d.requestId !== request.payload.id || d.shareId !== canvas.shareId || !Object.hasOwn(COMMUNITY_PRESETS, d.preset)) throw new Error('Invalid access-manager decision.'); // NEW
        if (!manager.admin && state.store.users.some(user => user.portableIdentityId === request.payload.actorIdentityId && user.disabled)) return { ok: false, unavailable: true, reasonCode: 'ACCOUNT_SUSPENDED' }; // NEW: scoped managers cannot bypass the existing account suspension boundary.
        if (input.sourceEvidence?.payload?.coordination?.version === 2) { const repository = await directoryCoordinator.proofRepositoryFor(communityEntry); await prepareGardenEvidence(input.sourceEvidence, input.sourceAnchor, { repository }); await collaborationStore(canvas).retainProof(input.sourceEvidence.payload.coordination.ref, repository, [{ scope: { kind: 'project', id: input.sourceAnchor.shareId } }]); } // CHANGE: the exact original requester source survives newer directory summaries for independent audit. // NEW
        verifyRequestSource(input.sourceEvidence, input.sourceAnchor, communityEntry.id); // CHANGE
        if (!requestSourceSigner(input.sourceEvidence, request) || !request.payload.data.devices?.length) throw new Error('The requester did not have verified community membership.'); // NEW
        const devices = request.payload.data.devices, trusted = input.sourceEvidence.payload.members.find(m => m.identityId === request.payload.actorIdentityId)?.devices; // NEW
        for (const device of devices) { const admitted = independent && community?.device(device.deviceId); if (!trusted?.some(d => d.deviceId === device.deviceId && d.publicKey === device.publicKey) || independent && (!admitted || admitted.identityId !== request.payload.actorIdentityId || admitted.publicKey !== device.publicKey)) throw new Error('Unapproved requester device.'); } // CHANGE
        for (const device of devices) { const current = canvas.members.find(m => m.deviceId === device.deviceId), owner = state.store.users.find(u => u.id === current?.userId); if (owner && !owner.disabled && owner.portableIdentityId !== request.payload.actorIdentityId) throw new Error('The requester device belongs to another garden account.'); } // NEW
        safeId(request.payload.data.workerId); // NEW
        if (typeof request.payload.data.name !== 'string' || !request.payload.data.name.trim() || request.payload.data.name.length > 120 || state.store.users.some(u => u.id === request.payload.data.workerId && u.portableIdentityId !== request.payload.actorIdentityId)) throw new Error('Invalid requester account.'); // NEW
        const selected = d.scopes.map(s => state.cells.find(c => c.id === s.id && (state.document.pages.find(p => p.doc === c.node.ownerDocument)?.container?.getAttribute('id') || '') === (s.pageId || ''))); // NEW
        if (!selected.length || selected.some(c => !c || !manages(state, manager, c))) throw new Error('The approving manager cannot grant these scopes.'); // NEW
        const store = collaborationStore(canvas), associationReceipt = await store.acceptedReceipt(bootstrap.payload.id); // CHANGE
        if (selectedCommunity) await directoryCoordinator.retainProof(communityEntry, input.communityProof, store); // NEW
        const position = await store.coordinationPosition(), associationAuthority = position.projectAuthority; // NEW
        const accepted = await store.applyAccess({ request, decision, communityProof: input.communityProof, sourceEvidence: input.sourceEvidence, sourceAnchor: input.sourceAnchor, associationReceipt, ...(associationAuthority ? { associationAuthority } : {}), ...(authorized.authorization ? { authorization: authorized.authorization } : {}) }); // CHANGE: the original manager signature authorizes the domain change, independent of coordinator human permissions.
        const user = inspectDiagram(accepted.xml).store.users.find(user => user.portableIdentityId === request.payload.actorIdentityId && !user.disabled); // CHANGE
        if (!user) throw new Error('Accepted access did not create the intended account.'); // CHANGE
        const next = canvas.members.filter(m => !devices.some(d => d.deviceId === m.deviceId) || m.userId === user.id); for (const device of devices) if (!next.some(m => m.deviceId === device.deviceId)) next.push({ deviceId: device.deviceId, publicKey: device.publicKey, userId: user.id }); // CHANGE
        if (canonical(next) !== canonical(canvas.members)) { await publishMembership(canvas, next); await persist(); } // CHANGE
        await configureCanvas(canvas); // NEW: retries must also finish a previously interrupted transport configuration.
        await refresh(canvas); // NEW
        const descriptor = await context.descriptor(canvas.shareId), proof = await optional(path.join(area(canvas), 'evidence.json')); // NEW
        await writeImmutable(grantPath, { receipt: await sign({ schema: COMMUNITY_VERSION, kind: 'access-applied', requestId: request.payload.id, workerId: user.id }), evidence: proof }); // NEW
        return { ok: true, descriptor, workerId: user.id, viewerRole: acceptedRoles(canvas, accepted, Date.now())(user.id) }; // CHANGE
    } // NEW
    /** Retain a signed tombstone outside folders that Trash or purge can move/remove. */ // NEW
    async function retire(canvas) { // CHANGE
        if (canvas.coordinatorDeviceId !== context.deviceId()) return; // NEW
        const target = path.join(profile, 'community-retirements', safeId(canvas.shareId) + '.json'), saved = await optional(target); // CHANGE
        if (saved && canvas.projectRetired) return; // NEW: an already completed Trash operation has retained and published its original dependencies.
        const previous = await optional(path.join(area(canvas), 'evidence.json')); if (!previous?.payload.binding?.communityId) return; // NEW
        const store = collaborationStore(canvas), snapshot = await store.snapshot(), fresh = saved ? null : await evidence(canvas, await canvasState(canvas)); // NEW
        const record = saved || signRecord({ ...fresh.payload, revision: fresh.payload.revision + 1, deleted: true, mapPreviews: [], members: [], exchangeScopes: [], binding: { communityId: null, generation: makeId() } }, context.keys().privateKey); // CHANGE
        const entry = snapshot.community?.bootstrap?.payload?.data?.entry; // NEW
        if (entry) { // NEW: the community must retain original role dependencies before the owning folder can move to Trash.
            const repository = await directoryCoordinator.proofRepositoryFor(entry), budget = proofBudget(); // NEW
            for (const ref of proofInputReferences(record)) { if (ref.scope.kind !== 'project' || ref.scope.id !== canvas.shareId) throw new Error('Retirement evidence has an unrelated origin.'); await repository.retain(ref, store.proofRepository, { budget }); } // NEW
        } // NEW
        await writeAtomic(target, JSON.stringify(record)); // NEW: retry reuses this durable tombstone when publication was interrupted.
        if (entry) await directoryCoordinator.current({ entry, operation: 'evidence', proof: record }); // NEW
    } // CHANGE
    /** Accept a fresh verified entitlement without materializing or resuming a garden download. */ // NEW
    async function prepareGrant(input) { // NEW
        await initialize(); const canvas = context.known(input.shareId); if (!canvas || canvas.communityGrantId === input.communityGrantId) return; // NEW
        safeId(input.communityGrantId); // NEW
        if (canvas.projectRetired && canvas.projectRetired !== 'left') throw new Error('Restore this garden before accepting new access.'); // NEW
        if ((canvas.genesisCoordinatorPublicKey || canvas.coordinatorPublicKey) !== input.genesisCoordinatorPublicKey) throw new Error('The approved garden trust anchor changed.'); // NEW
        Object.assign(canvas, { communityGrantId: input.communityGrantId, projectRetired: null, projectFenced: false, retirementComplete: null, departureRequestId: null, localRemoved: true, paused: false, pending: true, rejoined: true, joinMembershipVersion: Math.max(canvas.membershipVersion || 0, input.membershipVersion - 1) }); // CHANGE: preserve the existing verified position until download validates the fresh entitlement.
        context.reset(canvas.shareId); await persist(); // NEW
    } // NEW
    /** Decrypt only immutable bootstraps selected by an accepted live directory; no private participant index is public. */ // NEW
    async function exchangeReferences() { // NEW
        await initialize(); if (context.online?.() !== true) return []; const result = []; // NEW
        for (const selected of await directoryCoordinator.exchangeReferences()) { // NEW
            for (const reference of selected.references) { // NEW
                const bootstrap = await optional(path.join(selected.directory, 'exchange-bootstrap', reference.bootstrapHash + '.json')); if (!bootstrap) continue; // NEW
                if (digest(canonical(bootstrap)) !== reference.bootstrapHash) throw new Error('The private bootstrap differs from its accepted public reference.'); // NEW
                const value = await open(bootstrap, 'exchange-bootstrap-' + reference.id); if (value === null) continue; // NEW
                const proof = SYNC_PROTOCOL.community >= 3 ? await directoryCoordinator.current({ entry: selected.entry, operation: 'proof', selection: { referenceIds: [reference.id], diagramIds: [...new Set(value.agreement.gardens.map(row => row.garden.diagramId))] } }) : selected.proof; // NEW
                result.push({ entry: selected.entry, proof, referenceId: reference.id, bootstrap, agreement: value.agreement, retainProof: (target, sources) => directoryCoordinator.retainProof(selected.entry, proof, target, undefined, sources) }); // NEW
            } // NEW
        } // NEW
        return result; // NEW
    } // NEW
    /** Directory publication is performed by the originating project's current system authority. */ // CHANGE
    async function seedRequestDirectory(canvas, state, intent) { // CHANGE
        const entry = state.community?.bootstrap?.payload?.data?.entry; // CHANGE
        if (!entry || state.community?.binding?.communityId !== entry.id) throw Object.assign(new Error('The receiving garden needs an accepted community association.'), { code: 'COMMUNITY_PENDING' }); // CHANGE
        if (SYNC_PROTOCOL.community >= 3) { // NEW
            const listingIds = [...new Set([...(intent.operation.data.offers || []).map(row => row.id), intent.operation.data.wantId].filter(Boolean))], diagramIds = [intent.operation.data.garden.diagramId]; // NEW
            const first = await directoryCoordinator.current({ entry, operation: 'proof', selection: { listingIds, diagramIds, identityIds: [intent.actorIdentityId] } }), initial = await directoryCoordinator.readProof(entry, first); // NEW
            for (const id of listingIds) if (initial.has('exchangeListings', id)) diagramIds.push(initial.require('exchangeListings', id).garden.diagramId); // NEW
            const proof = await directoryCoordinator.current({ entry, operation: 'proof', selection: { listingIds, diagramIds: [...new Set(diagramIds)], identityIds: [intent.actorIdentityId] } }), selected = await directoryCoordinator.readProof(entry, proof); // NEW
            if (canonical(initial.position) !== canonical(selected.position)) throw Object.assign(new Error('Directory changed during source selection.'), { code: 'PROOF_ROOT_CHANGED' }); // NEW
            const directory = communityFactsFromSelected(selected, entry), endpoints = new Map(); // NEW
            for (const diagramId of new Set(diagramIds)) { const source = directory.gardenDiagram(diagramId); if (source) { const endpoint = await directoryCoordinator.current({ entry, operation: 'endpoint', proof, diagramId, identityId: intent.actorIdentityId }); endpoints.set(endpoint.payload.deviceId, endpoint); } } // NEW
            await directoryCoordinator.retainProof(entry, proof, collaborationStore(canvas)); return { entry, proof, directory, endpoints }; // NEW
        } // NEW
        const proof = await directoryCoordinator.current({ entry, operation: 'proof' }); // CHANGE
        const directory = verifyCommunityAuthority(proof, entry).state; // CHANGE
        const base = path.join(context.userDataPath, 'community-data', safeId(entry.id), 'endpoints', 'current'); // CHANGE
        const endpoints = new Map(); // CHANGE
        for (const device of communityDevices(directory)) { // CHANGE
            const index = await optional(path.join(base, safeId(device.deviceId) + '.json')); // CHANGE
            const payload = index?.payload; // CHANGE
            if (payload?.kind !== 'community-current-index' || payload.scope !== entry.id + ':endpoints' || payload.authorDeviceId !== device.deviceId || !verifyRecord(index, device.publicKey) || !Array.isArray(payload.entries) || payload.entries.length > 100) continue; // CHANGE
            for (const [id, endpoint] of payload.entries) { // CHANGE
                if (id === endpoint?.payload?.deviceId && verifyRecord(endpoint, endpoint.payload.publicKey)) endpoints.set(id, endpoint); // CHANGE
            } // CHANGE
        } // CHANGE
        return { entry, proof, directory, endpoints }; // CHANGE
    } // CHANGE

    async function publishSeedReference({ entry, reference, bootstrap, dependencies = [], sourceEvidence, assertActive }) { // CHANGE
        const prior = await directoryCoordinator.current({ entry, operation: 'snapshot' }); // CHANGE
        if (prior.pending) throw Object.assign(new Error('Waiting for the current community directory.'), { code: 'COMMUNITY_PENDING' }); // CHANGE
        const selectedPrior = SYNC_PROTOCOL.community >= 3 ? await directoryCoordinator.readProof(entry, await directoryCoordinator.current({ entry, operation: 'proof', selection: { referenceIds: [reference.id] } })) : null; // NEW
        const existing = selectedPrior ? selectedPrior.has('exchangeReferences', reference.id) ? selectedPrior.require('exchangeReferences', reference.id) : null : prior.state.exchangeReferences?.[reference.id]; // CHANGE
        if (existing && canonical(existing) === canonical(reference)) return directoryCoordinator.current({ entry, operation: 'proof', selection: { referenceIds: [reference.id], diagramIds: [reference.originGarden.diagramId] } }); // CHANGE
        if (existing) throw new Error('The directory already has different private request routing.'); // CHANGE
        const repository = await directoryCoordinator.proofRepositoryFor(entry), budget = proofBudget(); // CHANGE
        if (!Array.isArray(dependencies) || dependencies.length > 100) throw new Error('Private bootstrap dependencies exceed their bounded declaration.'); // NEW
        for (const ref of dependencies) { // NEW: the original source roles precede the ciphertext and referencing public head.
            if (ref.scope?.kind !== 'project' || ref.kind !== 'record') throw new Error('Private bootstrap dependency has an invalid authority scope.'); // NEW
            const source = context.known(ref.scope.id); if (source && source.shareId === reference.originAnchor.shareId) await repository.retain(ref, collaborationStore(source).proofRepository, { budget }); else await repository.retain(ref, repository, { budget }); assertActive(); // NEW
        } // NEW
        await directoryCoordinator.current({ entry, operation: 'stageExchangeBootstrap', bootstrapHash: reference.bootstrapHash, bootstrap }); // CHANGE
        const current = await directoryCoordinator.current({ entry, operation: 'snapshot' }); // CHANGE
        if (current.pending) throw Object.assign(new Error('Waiting for the current community directory.'), { code: 'COMMUNITY_PENDING' }); // CHANGE
        const evidence = current.state.evidence.get(reference.originAnchor.shareId); // CHANGE
        const updated = sourceEvidence?.payload.revision > (evidence?.payload.revision || 0) ? [sourceEvidence] : []; // CHANGE
        const operationId = 'seed-reference-' + digest(canonical([reference, current.state.heads])); // CHANGE
        const record = await sign({ schema: COMMUNITY_VERSION, id: operationId, kind: 'exchange-agreement', communityId: entry.id, actorIdentityId: null, clock: current.state.clock + 1, parents: current.state.heads, evidenceHashes: updated.map(communityHash), data: { reference } }); // CHANGE
        assertActive(); await directoryCoordinator.current({ entry, operation: 'submit', record, evidence: updated }); // CHANGE
        return directoryCoordinator.current({ entry, operation: 'proof', selection: { referenceIds: [reference.id], diagramIds: [reference.originGarden.diagramId] } }); // CHANGE: the first delivery returns the same explicit facts as an identical retry.
    } // CHANGE
    /** Accepted CSA publication is retried by its project coordinator until the directory records its revision. */ // NEW
    async function publishCsa({ canvas, entry, advertisement }) { // NEW
        const proof = await directoryCoordinator.current({ entry, operation: 'proof' }), selected = await directoryCoordinator.readProof(entry, proof); // CHANGE
        const publicEvidence = await evidence(canvas, await canvasState(canvas)); // CHANGE
        const state = selected.facts.metadata, record = await sign({ schema: COMMUNITY_VERSION, id: 'csa-publication-' + digest(canonical([advertisement, state.heads])), kind: 'exchange-listing', communityId: entry.id, actorIdentityId: null, clock: state.clock + 1, parents: state.heads, evidenceHashes: [communityHash(publicEvidence)], data: advertisement }); // CHANGE
        await directoryCoordinator.current({ entry, operation: 'submit', record, evidence: [publicEvidence] }); // CHANGE
        const accepted = await directoryCoordinator.current({ entry, operation: 'proof', selection: { listingIds: [advertisement.id] } }), current = await directoryCoordinator.readProof(entry, accepted); // NEW
        return { proof: accepted, listing: current.has('exchangeListings', advertisement.id) ? current.require('exchangeListings', advertisement.id) : null }; // CHANGE
    } // NEW
    return { openField, pulse: directoryCoordinator.pulse, drain: directoryCoordinator.drain, stageRegistration: directoryCoordinator.stageRegistration, proofRepositoryFor: directoryCoordinator.proofRepositoryFor, readProof: directoryCoordinator.readProof, retainProof: directoryCoordinator.retainProof, refreshJournal, journalContext, memberRecipients, memberGrant, memberOpen, memberContext, publishCsa, workspaceRecipients, exchangeReferences, retainDirectoryProof: (entry, proof, target, sources) => directoryCoordinator.retainProof(entry, proof, target, undefined, sources), publishSeedReference, seedRequestDirectory, submissionRecipients, exchangeAuthority, prepareBackup: context.registerCommunityBackup, stopBackup: context.stopCommunityBackup, projectBackup, current: async input => { await initialize(); if (input.operation === 'availability' && context.online?.() === false) return { online: false, reason: 'Resume synchronization before using Exchange.' }; return directoryCoordinator.current(input); }, refreshDirectories: directoryCoordinator.refresh, cancel: directoryCoordinator.cancel, endpoint, sign, seal, open, garden, command, refresh, refreshBackups, refreshExchangeKeys, publishExchangeEndpoint, endpoints, grant, retire, prepareGrant }; // CHANGE
} // NEW
