import { SYNC_PROTOCOL } from '../../src/main/trellis-share-protocol.js'; // NEW: fixtures follow the active participant contract.
import { readCommunityProof } from '../../src/main/trellis-community-proof-reader.js'; // NEW
import { communityFactsFromSelected } from '../../src/main/trellis-community-facts.js'; // NEW
import { proofInputReferences } from '../../src/main/trellis-proof-input.js'; // NEW
import { prepareGardenEvidence } from '../../src/main/trellis-community-protocol.js'; // NEW
import { projectAuthorityRecord } from '../../src/main/trellis-coordinator-policy.js'; // CHANGE
import { createProofRepository } from '../../src/main/trellis-proof-repository.js'; // NEW
/** Fresh accepted-store fixtures shared by isolated Exchange integration suites. */ // CHANGE
import assert from "node:assert/strict"; // CHANGE
import fs from "node:fs/promises"; // CHANGE
import os from "node:os"; // CHANGE
import path from "node:path"; // CHANGE
import crypto from "node:crypto"; // CHANGE
import { canonical, digest, inspectDiagram, signRecord } from "../../src/main/trellis-share-protocol.js"; // CHANGE
import { createCollaborationStore } from "../../src/main/trellis-collaboration-store.js"; // CHANGE
import { createCommunityCurrentState } from "../../src/main/trellis-community-current-state.js"; // CHANGE
import { communityHash } from "../../src/main/trellis-community-protocol.js"; // CHANGE
import { createCommunityTransport } from "../../src/main/trellis-community-transport.js"; // CHANGE
import { referenceCore as R } from "../../src/main/trellis-reference-database.js"; // CHANGE
import { applyOwnerTradeApproval } from "../../src/main/trellis-exchange-owner-approval.js"; // CHANGE
import { createTradePreparation, tradeTermsDigest } from "../../src/main/trellis-exchange-preparation.js"; // CHANGE
import { createExchangeOrigin } from "../../src/main/trellis-exchange-origin.js"; // CHANGE
import { createSeedChannelPolicy } from "../../src/main/trellis-exchange-channel-policy.js"; // CHANGE
import { createExchangeChannelOwner } from "../../src/main/trellis-exchange-channel-owner.js"; // CHANGE
import { createPeerSubmissions } from "../../src/main/trellis-peer-submissions.js"; // CHANGE
import { createExchangeSourcePort } from "../../src/main/trellis-exchange-source-port.js"; // CHANGE
import { createExchangeRuntime } from "../../src/main/trellis-exchange-runtime.js"; // CHANGE
import { createExchangeRegistrations } from "../../src/main/trellis-exchange-registration.js"; // CHANGE
import { createExchangeSourceService } from "../../src/main/trellis-exchange-source-service.js"; // CHANGE
import { verifyExchangeAuthorityResponse } from "../../src/main/trellis-exchange-evidence.js"; // CHANGE
import { writeAtomic, writeImmutable } from "../../src/main/trellis-syncthing-service.js"; // CHANGE
import { fixtureProfile } from './fixture-profile.mjs'; // CHANGE
import { testHomeCity } from './home-city.mjs'; // CHANGE: reuse the accepted city shared by isolated identity fixtures.

const S = globalThis.TrellisSeedsCore, E = globalThis.TrellisExchangeCore; // NEW

const attributes = value => canonical(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;'); // NEW

const seedsOf = state => S.normalize(inspectDiagram(state.xml).cells.find(cell => cell.id === 'garden').node.getAttribute(S.ATTR)); // NEW

const offline = () => Object.assign(new Error('Required source authority is unavailable.'), { code: 'EXCHANGE_OFFLINE' }); // NEW

/** Create fresh signed gardens/community state; each caller owns its files and cleanup. */ // CHANGE
async function fixture(t, { bobStock = 100, free = false, ownerIntake = false, peers = {} } = {}) { // NEW
    const profile = fixtureProfile(t, ownerIntake ? 'owner-intake' : 'exchange'); // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-exchange-preparation-')), cleanups = []; // CHANGE
    t.after(async () => { // CHANGE
        profile.mark('scenario'); // CHANGE
        try { for (const cleanup of [...cleanups].reverse()) await cleanup(); assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-exchange-preparation-')); await fs.rm(root, { recursive: true, force: true }); } // CHANGE
        finally { profile.mark('cleanup'); profile.finish(); } // CHANGE
    }); // CHANGE
    const references = R.capture({ schema: { Plants: { columns: [{ name: 'plant_id', type: 'INTEGER', pk: 1 }, { name: 'plant_name', type: 'TEXT', pk: 0 }], pk: ['plant_id'], foreignKeys: [] } }, tables: { Plants: [{ plant_id: 1, plant_name: 'Tomato' }] } }), cropRef = Object.keys(references.bindings)[0]; // NEW
    profile.mark('files-and-references'); const gardens = {}; // CHANGE
    for (const [identityId, stock] of [['alice', 100], ['bob', bobStock]]) { // NEW
        const pair = crypto.generateKeyPairSync('ed25519'), keys = peers[identityId]?.keys || { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }, userId = identityId + '-user', deviceId = peers[identityId]?.deviceId || identityId + '-device', folderPath = path.join(root, identityId); // NEW
        const canvas = { protocolVersion: 6, shareId: identityId + '-share', diagramId: identityId + '-diagram', filename: 'Garden.drawio', folderPath, diagramPath: path.join(folderPath, 'Garden.drawio'), coordinatorDeviceId: deviceId, coordinatorPublicKey: keys.publicKey, membershipVersion: 1, members: [{ deviceId, userId, publicKey: keys.publicKey }, ...(peers[identityId]?.devices || []).map(device => ({ ...device, userId }))] }; // NEW
        const shared = ownerIntake && peers[identityId]?.projectOwnership === 1;
        const users = { usersEnabled: true, ...(shared ? { projectOwnership: 1 } : {}), users: [{ id: userId, admin: true, portableIdentityId: identityId }] }, inventory = { version: 1, initialized: true, items: [{ cropRef, seeds: stock, unit: 'seed', seedsPerUnit: 1 }] }; // NEW
        for (const coOwner of peers[identityId]?.projectOwners || []) {
            const id = coOwner + '-user';
            users.users.push({ id, admin: true, portableIdentityId: coOwner });
            canvas.members.push({ deviceId: peers[coOwner].deviceId, userId: id, publicKey: peers[coOwner].keys.publicKey });
        }
        const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + attributes(users) + '"><mxCell parent="0"/></object><object id="garden" garden_module="1"' + (shared ? '' : ' trellis_owner_user_id="' + userId + '"') + ' trellis_references_json="' + attributes(references) + '" trellis_seeds_json="' + attributes(inventory) + '"><mxCell parent="1" vertex="1"/></object></root></mxGraphModel>'; // NEW
        const storeOptions = { canvas, deviceId, keys, profile: path.join(root, 'profile-' + identityId), writeAtomic, writeImmutable, onPublish: filenames => peers[identityId]?.onPublish?.(filenames) }, store = createCollaborationStore(storeOptions); await store.initialize(ownerIntake ? xml.replace(/ trellis_seeds_json="[^"]*"/, '') : xml); // CHANGE
        const garden = { diagramId: canvas.diagramId, gardenId: 'garden' }, anchor = { shareId: canvas.shareId, diagramId: canvas.diagramId, genesisCoordinatorPublicKey: keys.publicKey }; // NEW
        const transport = createCommunityTransport({ profile: path.join(root, 'crypto-' + identityId), userDataPath: root, initialize: async () => {}, deviceId: () => deviceId, keys: () => keys, writeAtomic, writeImmutable, online: () => true, known: shareId => shareId === canvas.shareId ? canvas : null, collaborationStore: () => source.store }); // CHANGE
        const source = { identityId, userId, deviceId, keys, canvas, store, garden, anchor, transport }; source.restart = () => { source.store = createCollaborationStore(storeOptions); }; let revision = 0; // CHANGE
        if (ownerIntake) { // CHANGE
            storeOptions.workspaceTransport = transport; source.restart(); // CHANGE
            const selected = shared ? { projectId: canvas.diagramId, projectOwnership: 1 } : { projectId: canvas.diagramId, ownerIdentityId: identityId }, value = globalThis.TrellisOwnerWorkspaceCore.empty(selected); // CHANGE
            value.seeds.items = inventory.items; // CHANGE
            await source.store.workspaceCommand('fixture-intake', userId, { command: { kind: 'workspace.import', value }, baseRevision: null }, 'initial-stock', [await transport.endpoint()]); // CHANGE
        } // CHANGE
        source.evidence = async () => signRecord({ schema: 3, kind: 'garden-evidence', descriptor: { shareId: canvas.shareId, diagramId: canvas.diagramId, membershipVersion: canvas.membershipVersion, coordinatorPublicKey: keys.publicKey }, coordination: await source.store.coordinationEvidence(), revision: ++revision, members: users.users.map(user => ({ identityId: user.portableIdentityId, userId: user.id, admin: true, devices: canvas.members.filter(member => member.userId === user.id) })), exchangeScopes: users.users.map(user => ({ identityId: user.portableIdentityId, pageId: '', gardenId: 'garden', capabilities: ['manage_seed_exchange'] })), binding: (await source.store.snapshot()).community?.binding, name: identityId }, keys.privateKey); // NEW
        source.associate = async (kind, data) => { const previous = await source.store.snapshot(); return source.store.submitCommunityCommand(userId, signRecord({ schema: 3, kind, id: identityId + '-' + kind, shareId: canvas.shareId, diagramId: canvas.diagramId, authorDeviceId: deviceId, actorIdentityId: identityId, baseCommunity: digest(canonical(previous.community || null)), data }, keys.privateKey)); }; // NEW
        await source.associate('bind', { communityId: 'community', generation: identityId + '-binding' }); gardens[identityId] = source; // NEW
    } // NEW
    profile.mark('signed-garden-stores'); // CHANGE
    const { alice, bob } = gardens, aliceEvidence = await alice.evidence(), bobEvidence = await bob.evidence(); // NEW
    const communityRecord = (source, kind, data, state) => signRecord({ schema: 3, contractRevision: SYNC_PROTOCOL.contractRevision, kind, id: 'community-' + kind, communityId: 'community', authorDeviceId: source.deviceId, actorIdentityId: source.identityId, clock: (state?.clock || 0) + 1, parents: state?.heads || [], data }, source.keys.privateKey); // NEW
    const { cityId, name, region, country } = testHomeCity; // CHANGE: public community geography deliberately excludes private catalog coordinates.
    const genesis = communityRecord(alice, 'create', { name: 'Community', description: '', homeLocation: { kind: 'city', cityId, name, region, country }, evidence: aliceEvidence, anchor: alice.anchor }), entry = { id: 'community', genesisHash: communityHash(genesis), genesis, initialEvidence: [aliceEvidence] }; // CHANGE
    const directory = createCommunityCurrentState({ communityId: 'community', genesisHash: entry.genesisHash, coordinatorDeviceId: alice.deviceId, coordinatorPublicKey: alice.keys.publicKey, deviceId: alice.deviceId, keys: alice.keys, directory: path.join(root, 'community'), profile: path.join(root, 'community-private'), proofs: createProofRepository({ directory: path.join(root, 'community/.trellis/proofs'), scope: { kind: 'community', id: 'community' }, writeImmutable, authorizeOrigin: async ({ ref }) => ref.scope.kind === 'project' && [alice.canvas.shareId, bob.canvas.shareId].includes(ref.scope.id) }), writeAtomic, writeImmutable }); // NEW
    const acceptDirectory = directory.accept; directory.accept = async (record, evidence = []) => { for (const proof of [record.payload.data?.evidence, ...evidence].filter(Boolean)) { const source = [alice, bob].find(row => row.canvas.shareId === proof.payload.descriptor.shareId); if (source && proof.payload.coordination?.version === 2) await directory.proofRepository.retain(proof.payload.coordination.ref, source.store.proofRepository); } return acceptDirectory(record, evidence); }; // NEW: the fixture stages explicit source dependencies through the same scoped publication boundary as the native coordinator.
    for (const source of [alice, bob]) await directory.proofRepository.retain((source === alice ? aliceEvidence : bobEvidence).payload.coordination.ref, source.store.proofRepository, { authorizeRoot: ref => ref.scope.kind === 'project' && [alice.canvas.shareId, bob.canvas.shareId].includes(ref.scope.id) }); // NEW
    await directory.initialize(genesis); await directory.accept(communityRecord(bob, 'admission', { evidence: bobEvidence, anchor: bob.anchor }, (await directory.read()).state)); await directory.accept(communityRecord(alice, 'admit', { admissionId: 'community-admission' }, (await directory.read()).state)); // NEW
    const exportSelected = directory.exportEvidence; directory.exportEvidence = selection => exportSelected(selection || { diagramIds: [alice.canvas.diagramId, bob.canvas.diagramId], identityIds: ['alice', 'bob'], referenceIds: ['trade'] }); // NEW
    const communityProof = await directory.exportEvidence(); for (const source of Object.values(gardens)) { await source.store.retainProof(aliceEvidence.payload.coordination.ref, alice.store.proofRepository, [{ scope: { kind: 'project', id: alice.canvas.shareId } }]); await source.associate('bootstrap', { communityId: 'community', entry }); await source.store.retainProof(communityProof, directory.proofRepository, [alice, bob].map(row => ({ scope: { kind: 'project', id: row.canvas.shareId } }))); } // NEW // NEW
    /** Exercise the native directory boundary with explicitly selected authenticated facts. */ // NEW
    async function discovery(input = {}) { // NEW
        const state = (await directory.read()).state, listings = Object.values(state.exchangeListings || {}).filter(row => !input.listingIds || input.listingIds.includes(row.id)); // NEW
        const diagramIds = [...new Set([...(input.diagramIds || []), ...listings.map(row => row.garden?.diagramId).filter(Boolean)])]; // NEW
        const proof = await directory.exportEvidence({ diagramIds, identityIds: ['alice', 'bob'], listingIds: listings.map(row => row.id) }); // NEW
        const selected = await readCommunityProof(proof, entry, { repository: directory.proofRepository }); // NEW
        return { entry, proof, facts: communityFactsFromSelected(selected, entry), endpoints: await Promise.all(Object.values(gardens).map(source => source.transport.endpoint())), listings }; // NEW
    } // NEW
    const communityTransport = { // NEW
        current: async input => input.operation === 'proof' ? directory.exportEvidence(input.selection || {}) : { ...(await directory.read()), pending: false, online: true }, // NEW
        readProof: (selectedEntry, proof) => readCommunityProof(proof, selectedEntry, { repository: directory.proofRepository }), // NEW
        proofRepositoryFor: async () => directory.proofRepository, // NEW
        async publishCsa({ canvas, advertisement }) { // NEW
            const source = Object.values(gardens).find(row => row.canvas.shareId === canvas.shareId), state = (await directory.read()).state, evidence = (await source.store.exchangeAuthority()).evidence; // NEW
            const record = await source.transport.sign({ schema: 3, kind: 'exchange-listing', id: 'csa-fixture-' + digest(canonical([advertisement, state.heads])), communityId: entry.id, actorIdentityId: null, clock: state.clock + 1, parents: state.heads, evidenceHashes: [digest(canonical(evidence))], data: advertisement }); // NEW
            await directory.accept(record, [evidence]); return { listing: (await directory.read()).state.exchangeListings?.[advertisement.id] }; // NEW
        } // NEW
    }; // NEW
    profile.mark('community-bootstrap'); // CHANGE
    if (ownerIntake) { profile.ready(); return { root, cleanups, alice, bob, gardens, directory, communityRecord, entry, cropRef, profile, discovery, communityTransport }; } // CHANGE
    const lines = [{ from: alice.garden, to: bob.garden, cropRef, varietyRef: '', seeds: 70 }, ...free ? [] : [{ from: bob.garden, to: alice.garden, cropRef, varietyRef: '', seeds: 70 }]]; // NEW
    const partyGardens = { alice: [alice.garden], bob: [bob.garden] }, data = { id: 'trade', communityId: 'community', parties: ['alice', 'bob'], partyGardens, lines, ...(free ? { price: { amount: 0 } } : {}) }; // NEW
    let domain = E.apply(E.empty(), { id: 'propose-trade', at: 1, kind: 'trade.propose', data }, { identityId: 'alice', member: true, can: garden => E.sameGarden(garden, alice.garden) }); // NEW
    domain = E.apply(domain, { id: 'approve-trade', at: 2, kind: 'trade.accept', target: 'trade', data: {} }, { identityId: 'bob', can: garden => E.sameGarden(garden, bob.garden), canRepresent: (_trade, party) => party === 'bob' }); // NEW
    const trade = domain.trades.trade, termsDigest = tradeTermsDigest(trade), bindings = []; // NEW
    for (const source of Object.values(gardens)) { // NEW
        const commitments = lines.flatMap((line, index) => E.sameGarden(line.from, source.garden) ? [{ lineId: 'line-' + index, reservationId: 'reservation-' + index, line }] : []), approvalId = 'approve-source-' + source.identityId; // NEW
        const command = { kind: 'authorize', garden: source.garden, actorIdentityId: source.identityId, agreementId: 'trade', termsDigest, communityProof, originAnchor: alice.anchor, sources: Object.values(gardens).filter(garden => lines.some(line => E.sameGarden(line.from, garden.garden))).map(garden => ({ anchor: garden.anchor, garden: garden.garden })), commitments }; // NEW
        await source.store.inventoryCommand('source-approval', source.userId, command, approvalId); source.approvalId = approvalId; bindings.push({ party: source.identityId, anchor: source.anchor, garden: source.garden, approvalId }); // NEW
    } // NEW
    const permittedHistory = new Set(['alice', 'bob']), createOrigin = () => createExchangeOrigin({ canvas: alice.canvas, store: alice.store, transport: alice.transport, writeImmutable, gardenEvidence: alice.evidence, isOnline: () => true, authorizeHistory: async scope => permittedHistory.has(scope.identityId), authorizeChannel: async scope => permittedHistory.has(scope.identityId) && gardens[scope.identityId]?.deviceId === scope.deviceId }); // CHANGE
    let originInstance = createOrigin(); const restartAlice = alice.restart; alice.restart = () => { restartAlice(); originInstance = createOrigin(); }; // NEW
    const origin = { read: (...args) => originInstance.read('trade', ...args), commit: (...args) => originInstance.commit(...args), certificate: (...args) => originInstance.certificate(...args), readHistory: (...args) => originInstance.readHistory('trade', ...args), markRead: (...args) => originInstance.markRead('trade', ...args), acceptChannel: (...args) => originInstance.acceptChannel('trade', ...args), channelCursor: (...args) => originInstance.channelCursor('trade', ...args), channelOutcome: (...args) => originInstance.channelOutcome('trade', ...args) }; // CHANGE
    await originInstance.updateCoordinatorKeys('initial-origin-keys', digest('initial-origin-keys'), [await alice.transport.endpoint()]); // NEW
    await originInstance.initialize('trade', alice.garden, domain, 'initial-private-trade', digest('initial-private-trade')); // NEW
    const locate = binding => Object.values(gardens).find(source => E.sameGarden(source.garden, binding.garden)); // NEW
    const calls = [], commands = new Map(), sources = { // NEW
        inspect: async binding => { const source = locate(binding), proof = await source.store.inventoryEvidence(source.garden, 'trade', termsDigest); return { position: proof.record.payload.position, inventoryRecord: proof.record, approvalReceipt: await source.store.acceptedReceipt(source.approvalId), gardenEvidence: await source.evidence() }; }, // NEW
        lookup: async (binding, id) => { const source = locate(binding), receipt = await source.store.acceptedReceipt(id); return receipt ? { state: 'accepted', certificate: { receipt, gardenEvidence: await source.evidence() } } : { state: 'unknown' }; }, // NEW
        command: async (binding, command, id) => { // NEW
            const source = locate(binding); calls.push({ source: source.identityId, kind: command.kind, id }); commands.set(id, structuredClone(command)); // NEW
            for (const ref of proofInputReferences(command)) { // NEW: direct fixture delivery stages the same scoped dependencies as the native source port.
                const owner = ref.scope.kind === 'project' && Object.values(gardens).find(row => row.canvas.shareId === ref.scope.id), repository = owner?.store.proofRepository || (ref.scope.kind === 'community' && ref.scope.id === entry.id ? directory.proofRepository : null); // NEW
                assert.ok(repository, 'A source command needs an explicit owning proof repository.'); await source.store.retainProof(ref, repository, Object.values(gardens).map(row => ({ scope: { kind: 'project', id: row.canvas.shareId } }))); // NEW
            } // NEW
            let accepted; try { accepted = await source.store.inventoryMaintenance(command, id); } catch (error) { if (error.code !== 'EXCHANGE_SOURCE_REJECTED') throw error; return { state: 'rejected', reason: error.message }; } // CHANGE
            return { state: 'accepted', certificate: { receipt: accepted.receipt, gardenEvidence: await source.evidence() } }; // NEW
        } // NEW
    }; // NEW
    const create = () => createTradePreparation({ origin, sources, now: () => 3 }); // NEW
    async function drain(coordinator = create(), predicate = snapshot => ['accepted', 'recovered'].includes(snapshot.preparation?.phase)) { for (let count = 0; count < 30; count++) { const current = await origin.read(); if (predicate(current)) return current; await coordinator.advance('trade'); } throw new Error('Preparation did not settle within its bounded fixture steps.'); } // NEW
    profile.mark('agreement-preparation'); profile.ready(); // CHANGE
    return { cleanup: fn => cleanups.push(fn), discovery, communityTransport, entry, directory, communityRecord, cropRef, root, alice, bob, gardens, origin, sources, bindings, create, drain, calls, commands, locate, termsDigest, permittedHistory, profile, getOrigin: () => originInstance }; // CHANGE
} // NEW

/** Correct stock through the accepted save boundary rather than editing stored evidence. */ // CHANGE
async function correctStock(source, seeds, operationId) { // NEW
    const previous = await source.store.snapshot(), parsed = inspectDiagram(previous.xml), cell = parsed.cells.find(cell => cell.id === 'garden'), inventory = seedsOf(previous); inventory.items[0].seeds = seeds; cell.node.setAttribute(S.ATTR, JSON.stringify(inventory)); // NEW
    await source.store.action('coverage-editor', source.userId, { kind: 'open-view', explicitRefresh: true }); // NEW
    const saved = await source.store.action('coverage-editor', source.userId, { kind: 'save', proposalId: operationId, baseXml: previous.xml, xml: parsed.document.serialize(), explicitRefresh: true }); assert.equal(saved.ok, true, saved.reason); // NEW
} // NEW

/** Add an encrypted private owner and peer delivery stream to a fresh agreement. */ // CHANGE
async function channelFixture(t) { // NEW
    const f = await fixture(t, { free: true }), agreement = { id: 'trade', originAnchor: f.alice.anchor, originGarden: f.alice.garden, gardens: Object.values(f.gardens).map(source => ({ anchor: source.anchor, garden: source.garden })) }; // NEW
    const directory = path.join(f.root, 'private-channel'), canvas = { protocolVersion: 6, shareId: 'exchange-' + digest('trade'), diagramId: f.alice.canvas.diagramId, folderPath: directory, coordinatorDeviceId: f.alice.deviceId, coordinatorPublicKey: f.alice.keys.publicKey, members: Object.values(f.gardens).map(source => ({ deviceId: source.deviceId, publicKey: source.keys.publicKey, userId: source.identityId })) }; // NEW
    const channelPolicy = createSeedChannelPolicy({ agreement, transport: f.alice.transport, isOnline: () => true, authority: async anchor => { // NEW
        const source = Object.values(f.gardens).find(source => source.anchor.shareId === anchor.shareId), original = await source.evidence(); // NEW
        const evidence = signRecord({ ...original.payload, exchangeScopes: original.payload.exchangeScopes.filter(scope => f.permittedHistory.has(scope.identityId)) }, source.keys.privateKey); // NEW
        return { evidence, position: projectAuthorityRecord(evidence.payload.coordination).payload.parent, coordinatorEndpoint: await source.transport.endpoint() }; // NEW
    } }); // NEW
    let executions = 0, online = true; // NEW
    const execute = async (snapshot, operation, actor) => { // NEW
        executions++; try { return { next: { ...snapshot, state: E.apply(snapshot.state, operation, { identityId: actor.identityId, can: garden => actor.gardens.some(ref => E.sameGarden(ref, garden)) }) }, result: { state: 'accepted' } }; } // NEW
        catch (error) { throw Object.assign(error, { code: 'EXCHANGE_COMMAND_REJECTED' }); } // NEW
    }; // NEW
    const createOwner = (options = {}) => createExchangeChannelOwner({ agreement, directory, deviceId: f.alice.deviceId, keys: f.alice.keys, profile: path.join(f.root, 'channel-owner'), origin: f.getOrigin(), policy: nonce => channelPolicy.read(nonce), transport: f.alice.transport, execute, writeAtomic, writeImmutable, isOnline: () => online, now: () => 100, ...options }); // NEW
    const peer = createPeerSubmissions({ canvas, deviceId: f.bob.deviceId, keys: f.bob.keys, profile: path.join(f.root, 'channel-member'), writeAtomic, writeImmutable }); // NEW
    async function enqueue(deliveryId, operation = { id: 'member-' + deliveryId, kind: 'message', target: 'trade', data: { text: 'PRIVATE MEMBER TEXT ' + deliveryId } }, options = {}) { // NEW
        const intent = options.intent || await f.bob.transport.sign({ schema: 1, kind: 'exchange-member-intent', actorIdentityId: 'bob', agreementId: 'trade', operation }); // NEW
        let message = await f.bob.transport.seal({ intent }, [options.recipient || await f.alice.transport.endpoint()], 'exchange-channel-trade'); // NEW
        if (options.messagePayload) message = signRecord(options.messagePayload(structuredClone(message.payload)), f.bob.keys.privateKey); // NEW
        const wrapper = signRecord({ schema: 6, shareId: canvas.shareId, diagramId: canvas.diagramId, id: deliveryId, deviceId: f.bob.deviceId, userId: options.userId || 'bob', sessionId: 'exchange', kind: 'exchange-member', message }, f.bob.keys.privateKey); // NEW
        return { submission: await peer.enqueue(wrapper), intent }; // NEW
    } // NEW
    async function reply(submission) { // NEW
        const stream = JSON.parse(await fs.readFile(path.join(directory, '.trellis', 'collaboration-v6', 'submissions', 'streams', f.bob.deviceId, String(submission.sequence).padStart(12, '0') + '.json'))); // NEW
        const filename = path.join(directory, 'replies', f.bob.deviceId, digest(canonical([submission.sequence, digest(canonical(stream))])) + '.json'); // NEW
        return JSON.parse(await fs.readFile(filename)); // NEW
    } // NEW
    f.profile.mark('channel-setup'); f.profile.ready(); // CHANGE
    const replica = createProofRepository({ directory: path.join(directory, '.trellis/proofs'), scope: { kind: 'project', id: agreement.originAnchor.shareId }, writeImmutable, authorizeOrigin: async ({ ref }) => ref.scope.kind === 'project' && agreement.gardens.some(source => source.anchor.shareId === ref.scope.id) }); // NEW
    const preparePolicy = async policy => { for (const source of policy.payload.sources) { const owner = Object.values(f.gardens).find(row => row.anchor.shareId === source.anchor.shareId); await replica.retain(source.evidence.payload.coordination.ref, owner.store.proofRepository); await prepareGardenEvidence(source.evidence, source.anchor, { repository: owner.store.proofRepository }); } return policy; }; // CHANGE
    return { ...f, preparePolicy, agreement, directory, canvas, peer, enqueue, reply, createOwner, executions: () => executions, online: value => { online = value; } }; // NEW
} // NEW

/** Connect real source reducers through encrypted request/reply files and bootstrap proofs. */ // CHANGE
async function sourcePortFixture(t, options = {}) { // NEW
    const f = await fixture(t, options), agreement = { id: 'trade', originAnchor: f.alice.anchor, originGarden: f.alice.garden, gardens: Object.values(f.gardens).map(source => ({ anchor: source.anchor, garden: source.garden })) }, directory = path.join(f.root, 'source-wire'), proofs = new Map(); // NEW
    for (const source of Object.values(f.gardens)) { const nonce = 'bootstrap-' + source.identityId; proofs.set(source.anchor.shareId, verifyExchangeAuthorityResponse(await source.transport.exchangeAuthority({ shareId: source.anchor.shareId, nonce }), { anchor: source.anchor, nonce })); } // NEW
    const replica = createProofRepository({ directory: path.join(directory, '.trellis/proofs'), scope: { kind: 'project', id: agreement.originAnchor.shareId }, writeImmutable, authorizeOrigin: async ({ ref }) => Object.values(f.gardens).some(source => source.anchor.shareId === ref.scope.id) }); // NEW
    for (const source of Object.values(f.gardens)) await replica.retain(proofs.get(source.anchor.shareId).evidence.payload.coordination.ref, source.store.proofRepository); // NEW: bootstrap source attestations arrive with their exact immutable dependencies.
    let online = true; const services = new Map(); // NEW
    const provider = source => ({ proofRepository: source.store.proofRepository, authority: nonce => source.transport.exchangeAuthority({ shareId: source.anchor.shareId, nonce }), operate: (garden, operation) => { // NEW
        const key = source.identityId + ':' + canonical(garden); if (!services.has(key)) services.set(key, createExchangeSourceService({ agreement, garden, canvas: source.canvas, store: source.store, transport: source.transport, writeImmutable, isOnline: () => online })); return services.get(key).operate(operation); // NEW
    } }); // NEW
    const createPort = (source, overrides = {}) => createExchangeSourcePort({ agreement, directory, transport: source.transport, proofRepository: source.store.proofRepository, communityId: f.entry.id, communityEntry: f.entry, retainProof: ref => source.store.retainProof(ref, createProofRepository({ directory: path.join(directory, '.trellis/proofs'), scope: { kind: 'project', id: agreement.originAnchor.shareId }, authorizeOrigin: async ({ ref }) => ['alice-share', 'bob-share'].includes(ref.scope.id) || ref.scope.id === f.entry.id }), Object.values(f.gardens).map(row => ({ scope: { kind: 'project', id: row.anchor.shareId } }))), localSource: async anchor => anchor.shareId === source.anchor.shareId ? provider(source) : null, originEvidence: async () => (await f.alice.store.exchangeAuthority()).evidence, sourceEvidence: async anchor => proofs.get(anchor.shareId), writeAtomic, writeImmutable, isOnline: () => online, timeoutMs: 3000, ...overrides }); // NEW
    const sourceCalls = [], client = createPort(f.alice), server = createPort(f.bob), sources = { inspect: binding => client.request(binding, { kind: 'inspect', termsDigest: f.termsDigest, approvalId: binding.approvalId }), lookup: (binding, operationId) => client.request(binding, { kind: 'lookup', termsDigest: f.termsDigest, operationId }), command: (binding, command, operationId) => { sourceCalls.push({ binding, command, operationId }); return client.request(binding, { kind: 'command', termsDigest: f.termsDigest, command, operationId }); } }; // NEW
    f.profile.mark('source-port-setup'); f.profile.ready(); // CHANGE
    return { ...f, directory, agreement, proofs, client, server, createPort, sources, sourceCalls, online: value => { online = value; } }; // NEW
} // NEW

/** Serve source requests during one operation and drain outstanding work on exit. */ // CHANGE
async function withSourcePolling(server, operation) { // NEW
    let pending = null; const diagnostics = new Map(), retain = items => { for (const item of items) diagnostics.set(item.code + ':' + item.reason, item); }; // NEW
    const timer = setInterval(() => { if (!pending) pending = server.process().then(retain, error => retain([{ code: error.code, reason: error.message }])).finally(() => { pending = null; }); }, 25); // NEW
    try { return await operation(); } catch (error) { error.message += ' Source diagnostics: ' + JSON.stringify([...diagnostics.values()]); throw error; } finally { clearInterval(timer); if (pending) await pending; } // NEW
} // NEW

/** Restore private runtimes from accepted registrations, with polling stopped before removal. */ // CHANGE
async function runtimeFixture(t, options = { free: true }) { // CHANGE
    const f = await fixture(t, options), agreement = { id: 'trade', originAnchor: f.alice.anchor, originGarden: f.alice.garden, gardens: Object.values(f.gardens).map(source => ({ anchor: source.anchor, garden: source.garden })) }; // CHANGE
    const sources = await Promise.all(Object.values(f.gardens).map(async source => ({ anchor: source.anchor, evidence: (await source.store.exchangeAuthority()).evidence, coordinatorEndpoint: await source.transport.endpoint() }))); // NEW
    const bootstrap = await f.alice.transport.seal({ agreement, sources }, sources.map(source => source.coordinatorEndpoint), 'exchange-bootstrap-trade', undefined, { anonymousRecipients: true }); // NEW
    const reference = { id: 'trade', type: 'trade', originAnchor: agreement.originAnchor, originGarden: agreement.originGarden, bootstrapHash: digest(canonical(bootstrap)), generation: 1 }, unsigned = f.communityRecord(f.alice, 'exchange-agreement', { reference }, (await f.directory.read()).state); // NEW
    await f.directory.accept(signRecord({ ...unsigned.payload, actorIdentityId: null }, f.alice.keys.privateKey), sources.map(source => source.evidence)); // NEW
    const input = { entry: f.entry, proof: await f.directory.exportEvidence(), referenceId: 'trade', bootstrap, retainProof: target => target.retainProof(input.proof, f.directory.proofRepository, Object.values(f.gardens).map(source => ({ scope: { kind: 'project', id: source.canvas.shareId } }))) }, directory = path.join(f.root, 'runtime-private-channel'), routes = [], online = { alice: true, bob: true }; // NEW
    for (const source of Object.values(f.gardens)) await createExchangeRegistrations({ canvas: source.canvas, store: source.store, transport: source.transport, isOnline: () => online[source.identityId] }).acceptReference(input); // NEW
    const create = source => createExchangeRuntime({ profile: path.join(f.root, 'runtime-' + source.identityId), onDiagnostic: options.onDiagnostic, canvases: () => [source.canvas], storeFor: () => source.store, transport: source.transport, deviceId: () => source.deviceId, keys: () => source.keys, isOnline: () => online[source.identityId], configureChannel: async input => { routes.push(input); }, directoryFor: () => directory, announceFiles: async (_id, _directory, filenames) => { if (filenames.some(filename => filename.includes('source-requests'))) assert.equal(source.store.inOperation(), false, 'Remote source challenges cannot occupy garden acceptance.'); }, writeAtomic, writeImmutable, sourcePollMs: 25, now: () => 100 }); // NEW
    let runtimes = Object.values(f.gardens).map(create); for (const runtime of runtimes) runtime.start(); await Promise.all(runtimes.map(runtime => runtime.refresh())); // NEW
    async function stop() { for (const runtime of runtimes) runtime.cancel(); await Promise.all(runtimes.map(runtime => runtime.drain())); } // NEW
    f.cleanup(stop); // CHANGE: stop private polling before removing its owned fixture files.
    const canvas = { protocolVersion: 6, shareId: 'exchange-' + digest('trade'), diagramId: agreement.originAnchor.diagramId, folderPath: directory, coordinatorDeviceId: f.alice.deviceId, coordinatorPublicKey: f.alice.keys.publicKey, members: Object.values(f.gardens).map(source => ({ deviceId: source.deviceId, userId: source.identityId, publicKey: source.keys.publicKey })) }; // NEW
    const peer = createPeerSubmissions({ canvas, deviceId: f.bob.deviceId, keys: f.bob.keys, profile: path.join(f.root, 'runtime-member'), writeAtomic, writeImmutable }); // NEW
    async function enqueue(id) { // NEW
        const intent = await f.bob.transport.sign({ schema: 1, kind: 'exchange-member-intent', actorIdentityId: 'bob', agreementId: 'trade', operation: { id: 'intent-' + id, kind: 'message', target: 'trade', data: { text: 'PRIVATE runtime message ' + id } } }), message = await f.bob.transport.seal({ intent }, [await f.alice.transport.endpoint()], 'exchange-channel-trade'); // NEW
        return peer.enqueue(signRecord({ schema: 6, shareId: canvas.shareId, diagramId: canvas.diagramId, id, deviceId: f.bob.deviceId, userId: 'bob', sessionId: 'exchange', kind: 'exchange-member', message }, f.bob.keys.privateKey)); // NEW
    } // NEW
    async function settle(submission) { // NEW
        const deadline = performance.now() + 10000; // NEW
        while (performance.now() < deadline) { await Promise.all(runtimes.map(runtime => runtime.serve())); await Promise.all(runtimes.map(runtime => runtime.refresh())); const outcome = await peer.outcome(submission); if (outcome) return outcome; await new Promise(resolve => setTimeout(resolve, 25)); } // NEW
        throw new Error('Runtime private delivery did not settle: ' + JSON.stringify(runtimes.flatMap(runtime => runtime.status()))); // NEW
    } // NEW
    f.profile.mark('private-runtime-setup'); f.profile.ready(); // CHANGE
    return { ...f, agreement, input, peer, channelDirectory: directory, routes, online, enqueue, settle, stop, runtimes: () => runtimes, restart: async () => { await stop(); f.alice.restart(); f.bob.restart(); runtimes = Object.values(f.gardens).map(create); for (const runtime of runtimes) runtime.start(); await Promise.all(runtimes.map(runtime => runtime.refresh())); } }; // NEW
} // NEW

/** Await the existing bounded recovery phase without submitting another member operation. */ // CHANGE
async function waitForPreparation(f, phase) { // NEW
    const deadline = performance.now() + 60000; // NEW
    while (performance.now() < deadline) { const snapshot = await f.origin.read(); if (snapshot.preparation?.phase === phase) return snapshot; await new Promise(resolve => setTimeout(resolve, 50)); } // NEW
    throw new Error('Application preparation did not reach ' + phase + ': ' + JSON.stringify(f.runtimes().flatMap(runtime => runtime.status()))); // NEW
} // NEW

/** Obtain a local owner reservation and its accepted approval certificate. */ // CHANGE
async function localOwnerApproval(f, source, suffix = '') { // CHANGE
    const original = (await source.store.acceptedReceipt(source.approvalId)).payload.proposal.payload.inventory, operationId = 'local-owner-' + source.identityId + suffix; // CHANGE
    const accepted = await source.store.inventoryCommand('owner-approval', source.userId, { ...original, kind: 'approve' }, operationId); // CHANGE
    return { garden: source.garden, operationId, certificate: { receipt: accepted.receipt, gardenEvidence: await source.evidence() } }; // CHANGE
} // CHANGE

/** Apply a trusted owner approval at the originating agreement acceptance boundary. */ // CHANGE
async function recordOwnerApproval(f, source, approval, suffix = '') { // CHANGE
    const agreement = { id: 'trade', originAnchor: f.alice.anchor, gardens: Object.values(f.gardens).map(row => ({ anchor: row.anchor, garden: row.garden })) }, actor = { identityId: source.identityId, gardens: [source.garden] }; // CHANGE
    const operation = { id: 'accept-local-' + source.identityId + suffix, kind: 'trade.accept', target: 'trade', at: 100, data: { party: source.identityId, approvals: [approval] } }; // CHANGE
    return f.origin.commit('trade', operation.id, digest(canonical(operation)), current => applyOwnerTradeApproval(current, operation, actor, agreement, { member: true, can: garden => E.sameGarden(garden, source.garden) })); // CHANGE
} // CHANGE

export { S, E, attributes, seedsOf, offline, fixture, correctStock, channelFixture, sourcePortFixture, withSourcePolling, runtimeFixture, waitForPreparation, localOwnerApproval, recordOwnerApproval }; // CHANGE
