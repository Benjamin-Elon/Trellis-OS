import { SYNC_PROTOCOL } from '../src/main/trellis-share-protocol.js'; // NEW: fixtures follow the active participant contract.
import { createProofRepository } from '../src/main/trellis-proof-repository.js'; // NEW
import { readCommunityProof } from '../src/main/trellis-community-proof-reader.js'; // NEW
import { appendProjectAuthority, storeProjectAuthority, readProjectAuthority } from '../src/main/trellis-project-proof-authority.js'; // NEW
import { testHomeCity } from './helpers/home-city.mjs'; // CHANGE: seed-effect community evidence uses the accepted public city fixture.
import { withReferenceResolver } from '../src/main/trellis-reference-snapshots.js'; // NEW
import { createReferenceSnapshots } from '../src/main/trellis-reference-snapshots.js'; // CHANGE
import { writeImmutable } from '../src/main/trellis-syncthing-service.js'; // CHANGE
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { prepareSeedTransaction, validateSeedTransaction, initializeCopiedSeedInventories } from '../src/main/trellis-seed-effects.js'; // NEW
import { inspectDiagram } from '../src/main/trellis-share-protocol.js'; // NEW
import { validatePermissionChanges } from '../src/main/trellis-permission-policy.js'; // NEW
import { referenceCore as R } from '../src/main/trellis-reference-database.js'; // NEW
import { applyInventoryCommand, applyInventoryMaintenance } from '../src/main/trellis-inventory-commands.js'; // CHANGE
import { createCommunityCurrentState } from '../src/main/trellis-community-current-state.js'; // NEW
import { communityHash } from '../src/main/trellis-community-protocol.js'; // NEW
import { signRecord } from '../src/main/trellis-share-protocol.js'; // NEW
import { canonical, digest } from '../src/main/trellis-share-protocol.js'; // NEW
import { applyExchangeRecord } from '../src/main/trellis-exchange-records.js'; // NEW
import { createExchangeArchive } from '../src/main/trellis-exchange-archive.js'; // NEW
import { verifyCurrentEvidence } from '../src/main/trellis-current-state.js'; // CHANGE
import { createCollaborationStore } from '../src/main/trellis-collaboration-store.js'; // NEW
import { verifyExchangeGardenReceipt, verifySourceApproval, verifySourceInventory, verifyExchangeAuthorityResponse, exchangeGardenPrincipals } from '../src/main/trellis-exchange-evidence.js'; // CHANGE
import { createCommunityTransport } from '../src/main/trellis-community-transport.js'; // NEW
import { createExchangeVault } from '../src/main/trellis-exchange-vault.js'; // CHANGE
import { createExchangeSourceService } from '../src/main/trellis-exchange-source-service.js'; // NEW
import { coordinatorReadiness, projectAuthority, projectAuthorityRecord } from '../src/main/trellis-coordinator-policy.js'; // NEW
import { verifyOwnerApprovalResult } from '../src/main/trellis-exchange-owner-approval.js'; // CHANGE
import { amendmentPermit } from '../src/main/trellis-trade-amendment.js'; // CHANGE
import { tradeTermsDigest } from '../src/main/trellis-exchange-preparation.js'; // CHANGE
const S = globalThis.TrellisSeedsCore; // NEW
const references = R.capture({ schema: { Plants: { columns: [{ name: 'plant_id', type: 'INTEGER', pk: 1 }, { name: 'plant_name', type: 'TEXT', pk: 0 }], pk: ['plant_id'], foreignKeys: [] } }, tables: { Plants: [{ plant_id: 1, plant_name: 'Tomato' }] } }); // NEW
const cropRef = Object.keys(references.bindings)[0]; // NEW
const stock = seeds => S.normalize({ version: 1, initialized: true, items: [{ cropRef, seeds, unit: 'seed', seedsPerUnit: 1 }] }); // NEW
const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;'); // NEW
function diagram({ inventory = stock(100), completed = false, quantity, taskType = 'direct_sowing', stage, crops = [{ plantId: '1', germRate: 0.8, seedsReq: 20 }] } = {}) { // CHANGE: exercise stage-specific requirements through the real XML adapter.
    const cell = (id, parent, attrs) => '<object id="' + id + '" ' + Object.entries(attrs).map(([key, value]) => key + '="' + escape(typeof value === 'object' ? JSON.stringify(value) : value) + '"').join(' ') + '><mxCell vertex="1" parent="' + parent + '"/></object>'; // NEW
    const users = { usersEnabled: true, users: [{ id: 'owner', name: 'Owner', admin: true }, { id: 'worker', name: 'Worker' }] }; // NEW
    return '<mxGraphModel><root><mxCell id="0"/>' + cell('1', '0', { trellis_users_json: users }) + // NEW
        cell('garden', '1', { garden_module: '1', trellis_owner_user_id: 'owner', trellis_access_grants_json: [{ userId: 'worker', preset: 'gardener' }], trellis_references_json: references, plan_year_json: { 2026: { year: 2026, crops } }, ...(inventory ? { [S.ATTR]: inventory } : {}) }) + // CHANGE
        cell('planting', 'garden', { tiler_group: '1', trellis_owner_user_id: 'worker', plant_id: '1', plant_count: '16', sow_date: '2026-06-01', linkedTo: 'task', ...(stage === undefined ? {} : { growth_stage_key: stage }) }) + // CHANGE
        cell('board', 'garden', { board_key: 'KANBAN_BOARD' }) + // NEW
        cell('task', 'board', { kanban_card: '1', createdByUserId: 'worker', linkedTo: 'planting', task_type_id: taskType, scheduler_task_key: 'sow::0', start: '2026-06-01', ...(completed ? { completed: '2026-06-01', workflow_state: 'DONE' } : {}), ...(quantity === undefined ? {} : { trellis_seed_quantity: quantity }) }) + '</root></mxGraphModel>'; // NEW
} // NEW
const inventory = xml => S.normalize(inspectDiagram(xml).cells.find(cell => cell.id === 'garden').node.getAttribute(S.ATTR)); // NEW
test('sowing requirements use the planting stage and keep planned protection separate from corrections', () => { // NEW
    const crops = [{ plantId: '1', growthStageKey: 'young', germRate: 0.5, seedsReq: 32 }, { plantId: '1', growthStageKey: 'mature', germRate: 0.8, seedsReq: 20 }]; // NEW
    const before = diagram({ crops }), completed = prepareSeedTransaction(before, diagram({ crops, completed: true })); // NEW
    assert.equal(inventory(completed).items[0].seeds, 80, 'missing stage means Mature'); // NEW
    const corrected = prepareSeedTransaction(completed, diagram({ crops, completed: true, quantity: 25, inventory: inventory(completed) })); // NEW
    assert.equal(inventory(corrected).items[0].seeds, 75); assert.equal(Object.values(inventory(corrected).usage)[0].plannedSeeds, 20); // NEW
    const young = prepareSeedTransaction(diagram({ crops, stage: 'Young' }), diagram({ crops, stage: 'Young', completed: true })); // NEW
    assert.equal(inventory(young).items[0].seeds, 68); // NEW
}); // NEW
test('historical ambiguous protection is flagged conservatively without changing actual seed deductions', () => { // NEW
    const state = stock(75); state.usage.old = { id: 'old', cropRef, year: 2026, active: true, seeds: 25, plannedSeeds: 32 }; // NEW
    const plans = { 2026: { year: 2026, crops: [{ cropRef, growthStageKey: 'young', germRate: 0.5, seedsReq: 32 }, { cropRef, germRate: 0.8, seedsReq: 20 }] } }; // NEW
    assert.equal(S.auditUsage(plans, state).length, 1); assert.equal(S.requirements(plans, state)[S.key({ cropRef })], 52); // NEW
    assert.equal(state.items[0].seeds, 75); assert.equal(state.usage.old.plannedSeeds, 32); // NEW
}); // NEW
test('completed requirement evidence remains frozen across later plan changes and actual corrections', () => { // NEW
    const before = diagram(), completed = prepareSeedTransaction(before, diagram({ completed: true })); // NEW
    const crops = [{ plantId: '1', germRate: 0.5, seedsReq: 32 }]; // NEW
    const corrected = prepareSeedTransaction(completed, diagram({ crops, completed: true, quantity: 25, inventory: inventory(completed) })); // NEW
    const effect = Object.values(inventory(corrected).usage)[0]; assert.equal(effect.plannedSeeds, 20); assert.equal(effect.requirementBasis.germRate, 0.8); // NEW
    assert.equal(S.auditUsage({ 2026: { year: 2026, crops } }, inventory(corrected), references).length, 0); // NEW
}); // NEW
test('accepted sowing effects include germination, reopening, correction and retransmission', () => { // NEW
    const before = diagram(), completed = prepareSeedTransaction(before, diagram({ completed: true })); // NEW
    assert.equal(inventory(completed).items[0].seeds, 80); // NEW
    assert.equal(validateSeedTransaction(before, completed).has('["","garden"]'), true); // NEW
    assert.equal(validatePermissionChanges(before, completed, 'worker', Date.now()).allowed, true); // NEW
    const corrected = prepareSeedTransaction(completed, diagram({ inventory: inventory(completed), completed: true, quantity: 25 })); // NEW
    assert.equal(inventory(corrected).items[0].seeds, 75); // NEW
    assert.equal(S.requirements({ 2026: { year: 2026, crops: [{ cropRef, seedsReq: 50 }] } }, inventory(corrected))[S.key({ cropRef })], 30, 'a quantity correction changes actual stock, not other outstanding planned sowings'); // NEW
    const reopened = prepareSeedTransaction(corrected, diagram({ inventory: inventory(corrected), quantity: 25 })); // NEW
    assert.equal(inventory(reopened).items[0].seeds, 100); // NEW
    const recompleted = prepareSeedTransaction(reopened, diagram({ inventory: inventory(reopened), completed: true, quantity: 25 })); // NEW
    assert.equal(inventory(recompleted).items[0].seeds, 75); // NEW
    assert.equal(inventory(prepareSeedTransaction(recompleted, recompleted)).items[0].seeds, 75); // NEW
}); // NEW
test('historical completed sowings baseline current stock; transplant tasks never deduct', () => { // NEW
    const before = diagram({ inventory: null, completed: true }); // NEW
    const initialized = prepareSeedTransaction(before, diagram({ completed: true })); // NEW
    assert.equal(inventory(initialized).items[0].seeds, 100); // NEW
    assert.equal(Object.values(inventory(initialized).usage)[0].baseline, true); // NEW
    const transplant = prepareSeedTransaction(diagram({ taskType: 'transplanting' }), diagram({ taskType: 'transplanting', completed: true })); // NEW
    assert.equal(inventory(transplant).items[0].seeds, 100); // NEW
}); // NEW
test('ledger forgery is rejected even for administrators; automatic effects cannot authorize stock edits', () => { // NEW
    const before = diagram(), forged = stock(100); forged.usage.fake = { active: true, seeds: 1 }; // NEW
    assert.throws(() => prepareSeedTransaction(before, diagram({ inventory: forged })), /validated domain operation/); // NEW
    assert.equal(validatePermissionChanges(before, diagram({ inventory: forged }), 'owner', Date.now()).allowed, false); // NEW
    assert.equal(validatePermissionChanges(before, diagram({ inventory: stock(500) }), 'worker', Date.now()).allowed, false); // NEW
    assert.equal(validatePermissionChanges(before, diagram({ inventory: stock(500) }), 'owner', Date.now()).allowed, true); // NEW
    assert.equal(validatePermissionChanges(before, diagram({ completed: true }), 'worker', Date.now()).allowed, false, 'raw task completion without its derived ledger is rejected'); // NEW
}); // NEW
test('real signed saves retain seed effects across duplicate delivery and coordinator restart', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-seed-effects-')); // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-seed-effects-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const pair = crypto.generateKeyPairSync('ed25519'), keys = { privateKey: pair.privateKey, publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }) }; // NEW
    const canvas = { protocolVersion: 6, shareId: 'garden', diagramId: 'diagram', filename: 'Garden.drawio', folderPath: root, diagramPath: path.join(root, 'Garden.drawio'), coordinatorDeviceId: 'A', coordinatorPublicKey: keys.publicKey, members: [{ deviceId: 'A', userId: 'owner', publicKey: keys.publicKey }] }; // CHANGE
    const writeAtomic = async (filename, contents) => { await fs.mkdir(path.dirname(filename), { recursive: true }); await fs.writeFile(filename + '.tmp', contents); await fs.rename(filename + '.tmp', filename); }; // NEW
    const create = () => createCollaborationStore({ canvas, keys, deviceId: 'A', profile: path.join(root, 'private'), writeAtomic, writeImmutable }); // NEW
    const store = create(), before = (await store.initialize(diagram())).xml, after = before.replace('task_type_id="direct_sowing"', 'task_type_id="direct_sowing" completed="2026-06-01" workflow_state="DONE"'); // CHANGE: edit the accepted protocol-5 document with its existing content-addressed references.
    const request = { kind: 'save', proposalId: 'sowing-completion', baseXml: before, xml: after }; // NEW
    const result = await store.action('editor', 'worker', request); // NEW
    assert.equal(result.ok, true, result.reason); // NEW
    assert.equal(inventory((await store.snapshot()).xml).items[0].seeds, 80); // NEW
    assert.equal((await store.action('editor', 'worker', request)).ok, true); // NEW
    const restarted = create(), state = await restarted.snapshot(); // NEW
    assert.equal(inventory(state.xml).items[0].seeds, 80); // NEW
    const reopened = state.xml.replace(' completed="2026-06-01"', '').replace(' workflow_state="DONE"', ''); // NEW
    assert.equal((await restarted.action('editor', 'worker', { kind: 'save', proposalId: 'sowing-reopen', baseXml: state.xml, xml: reopened })).ok, true); // NEW
    assert.equal(inventory((await restarted.snapshot()).xml).items[0].seeds, 100); // NEW
}); // NEW

test('multiple unsaved complete/reopen transitions are independently validated as one accepted save', () => { // NEW
    const before = diagram(); let local = before; // NEW
    for (const completed of [true, false, true]) local = prepareSeedTransaction(local, diagram({ inventory: inventory(local), completed })); // NEW
    assert.equal(inventory(local).items[0].seeds, 80); // NEW
    assert.equal(Object.values(inventory(local).usage)[0].revision, 3); // NEW
    assert.equal(prepareSeedTransaction(before, local), local); // NEW
    assert.equal(validateSeedTransaction(before, local).has('["","garden"]'), true); // NEW
}); // NEW

test('copies baseline historical completed tasks before the first new completion', () => { // NEW
    const baseline = initializeCopiedSeedInventories(diagram({ inventory: S.reset(stock(100)), completed: true })); // NEW
    assert.equal(inventory(baseline).items[0].seeds, 0); assert.equal(inventory(baseline).initialized, true); // NEW
    const newTask = baseline.replace('</root>', '<object id="new-sowing" task_type_id="direct_sowing" scheduler_task_key="new::0" linkedTo="planting" completed="2026-06-01"><mxCell vertex="1" parent="board"/></object></root>'); // NEW
    assert.equal(inventory(prepareSeedTransaction(baseline, newTask)).items[0].seeds, -20); // NEW
}); // NEW

/** Real signed inventory commands use the same production store as task completions. */ // NEW
async function inventoryFixture(t, { extraGarden = false, ownerWorkspace = false } = {}) { // CHANGE // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-inventory-command-')); // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-inventory-command-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const pair = crypto.generateKeyPairSync('ed25519'), keys = { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }; // NEW
    const canvas = { protocolVersion: 6, shareId: 'garden', diagramId: 'diagram', filename: 'Garden.drawio', folderPath: root, diagramPath: path.join(root, 'Garden.drawio'), coordinatorDeviceId: 'device', coordinatorPublicKey: keys.publicKey, membershipVersion: 1, members: [{ deviceId: 'device', userId: 'owner', publicKey: keys.publicKey }] }; // NEW
    const writeAtomic = async (filename, contents) => { await fs.mkdir(path.dirname(filename), { recursive: true }); await fs.writeFile(filename + '.tmp', contents); await fs.rename(filename + '.tmp', filename); }; // NEW
    const parameters = { canvas, deviceId: 'device', keys, profile: path.join(root, 'private'), writeAtomic, writeImmutable }; // CHANGE
    if (ownerWorkspace) parameters.workspaceTransport = createCommunityTransport({ profile: path.join(root, 'private-encryption'), userDataPath: root, initialize: async () => {}, deviceId: () => 'device', keys: () => keys, known: () => canvas, collaborationStore: () => store, online: () => true, writeAtomic, writeImmutable }); // CHANGE: fixtures may establish a new-format account without a listing workflow. // NEW
    const create = () => createCollaborationStore(parameters), store = create(); // NEW
    const state = inspectDiagram(diagram()), usersCell = state.cells.find(cell => cell.node.hasAttribute('trellis_users_json')); // NEW
    const users = JSON.parse(usersCell.node.getAttribute('trellis_users_json')); users.users.find(user => user.id === 'owner').portableIdentityId = 'owner-identity'; // CHANGE
    if (extraGarden) { // NEW
        const pair = crypto.generateKeyPairSync('ed25519'); canvas.members.push({ deviceId: 'unrelated-device', userId: 'worker', publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }) }); users.users.find(user => user.id === 'worker').portableIdentityId = 'private-unrelated-identity'; // NEW
        const doc = state.document.pages[0].doc, node = doc.createElement('object'), cell = doc.createElement('mxCell'); node.setAttribute('id', 'unrelated-garden'); node.setAttribute('garden_module', '1'); node.setAttribute('trellis_owner_user_id', 'worker'); cell.setAttribute('parent', '1'); cell.setAttribute('vertex', '1'); node.appendChild(cell); doc.getElementsByTagName('root')[0].appendChild(node); // NEW
    } // NEW
    usersCell.node.setAttribute('trellis_users_json', JSON.stringify(users)); // CHANGE
    let startingWorkspace; if (ownerWorkspace) { const garden = state.cells.find(cell => cell.id === 'garden'); startingWorkspace = globalThis.TrellisOwnerWorkspaceCore.empty({ projectId: canvas.diagramId, ownerIdentityId: 'owner-identity' }); startingWorkspace.seeds = JSON.parse(garden.node.getAttribute('trellis_seeds_json')); startingWorkspace.plans = JSON.parse(garden.node.getAttribute('plan_year_json')); garden.node.removeAttribute('trellis_seeds_json'); garden.node.removeAttribute('plan_year_json'); } // CHANGE
    await store.initialize(state.document.serialize()); // NEW
    if (ownerWorkspace) await store.workspaceCommand('fixture', 'owner', { command: { kind: 'workspace.import', value: startingWorkspace }, baseRevision: null }, 'fixture-owner-account', [await parameters.workspaceTransport.endpoint()]); // CHANGE
    const garden = { diagramId: 'diagram', gardenId: 'garden' }, receiving = { diagramId: 'receiver', gardenId: 'garden' }; // NEW
    const command = { kind: 'reserve', garden, actorIdentityId: 'owner-identity', agreementId: 'trade', termsDigest: 'a'.repeat(64), reservationId: 'reservation', lines: [{ cropRef, varietyRef: '', seeds: 70, from: garden, to: receiving }] }; // NEW
    return { store, create, garden, command, root, keys, canvas, parameters, initialXml: state.document.serialize() }; // NEW
} // NEW

/** Exercise the production encrypted metadata format with real ECDH wrapping and AES-GCM content. */ // NEW
async function encryptedHeadFixture(f, id, value) { // NEW
    const P = globalThis.TrellisIdentityProtocol, recipient = await P.keyPair('ECDH'), ephemeral = await P.keyPair('ECDH'), key = crypto.getRandomValues(new Uint8Array(32)), shared = await P.sharedKey(ephemeral.privateKey, recipient.publicKey), channelId = 'exchange-' + id; // NEW
    const sender = signRecord({ schema: 3, kind: 'community-endpoint', deviceId: 'device', publicKey: f.keys.publicKey, exchangeKey: recipient.publicKey }, f.keys.privateKey); // NEW
    const payload = { schema: 3, kind: 'private-community-message', id: 'encrypted-' + id, channelId, sender, body: await P.seal(value, key, channelId), envelopes: [{ deviceId: 'device', exchangeKey: ephemeral.publicKey, envelope: await P.seal({ key: P.b64(key) }, shared, channelId) }] }; // NEW
    shared.fill(0); key.fill(0); // NEW
    return { P, recipient, ephemeral, payload, envelope: signRecord(payload, f.keys.privateKey) }; // NEW
} // NEW

/** Publish the signed directory with scoped source roles and only the facts used by these inventory operations. */ // NEW
async function communityFixture(f, entry, evidence) { // NEW
    const proofs = createProofRepository({ directory: path.join(f.root, 'directory/.trellis/proofs'), scope: { kind: 'community', id: entry.id }, writeImmutable, authorizeOrigin: async ({ ref }) => ref.scope.kind === 'project' && ref.scope.id === f.canvas.shareId }); // NEW
    await proofs.retain(evidence.payload.coordination.ref, f.store.proofRepository); // NEW
    const directory = createCommunityCurrentState({ communityId: entry.id, genesisHash: entry.genesisHash, coordinatorDeviceId: 'device', coordinatorPublicKey: f.keys.publicKey, deviceId: 'device', keys: f.keys, directory: path.join(f.root, 'directory'), profile: path.join(f.root, 'directory-private'), proofs, writeAtomic: f.parameters.writeAtomic, writeImmutable }); // NEW
    await directory.initialize(entry.genesis); const communityProof = await directory.exportEvidence({ diagramIds: [f.canvas.diagramId], identityIds: ['owner-identity'] }); // NEW
    return { directory, communityProof }; // NEW
} // NEW

/** A real source approval pins community trust before a coordinator prepares any stock effect. */ // NEW
async function preparationFixture(t, commitments, options = {}) { // CHANGE // NEW
    const f = await inventoryFixture(t, options), anchor = { shareId: f.canvas.shareId, diagramId: f.canvas.diagramId, genesisCoordinatorPublicKey: f.keys.publicKey }; // NEW
    async function evidence() { // NEW
        return signRecord({ schema: 3, kind: 'garden-evidence', descriptor: { shareId: f.canvas.shareId, diagramId: f.canvas.diagramId, membershipVersion: f.canvas.membershipVersion, coordinatorPublicKey: f.keys.publicKey }, coordination: await f.store.coordinationEvidence(), revision: 1, members: [{ identityId: 'owner-identity', userId: 'owner', admin: true, devices: f.canvas.members }], exchangeScopes: [{ identityId: 'owner-identity', pageId: '', gardenId: 'garden', capabilities: ['manage_seed_exchange'] }], binding: { communityId: 'community', generation: 'generation' }, name: 'Garden' }, f.keys.privateKey); // NEW
    } // NEW
    const initialEvidence = await evidence(), genesis = signRecord({ schema: 3, contractRevision: SYNC_PROTOCOL.contractRevision, kind: 'create', id: 'community-genesis', communityId: 'community', authorDeviceId: 'device', actorIdentityId: 'owner-identity', clock: 1, parents: [], data: { name: 'Community', description: '', homeLocation: { kind: 'city', cityId: testHomeCity.cityId, name: testHomeCity.name, region: testHomeCity.region, country: testHomeCity.country }, evidence: initialEvidence, anchor } }, f.keys.privateKey); // NEW
    const entry = { id: 'community', genesisHash: communityHash(genesis), genesis, initialEvidence: [initialEvidence] }; // NEW
    const { directory, communityProof } = await communityFixture(f, entry, initialEvidence); // CHANGE
    async function association(kind, data) { // NEW
        const previous = await f.store.snapshot(), id = 'source-' + kind; // NEW
        await f.store.submitCommunityCommand('owner', signRecord({ schema: 3, kind, id, shareId: f.canvas.shareId, diagramId: f.canvas.diagramId, authorDeviceId: 'device', actorIdentityId: 'owner-identity', baseCommunity: digest(canonical(previous.community || null)), data }, f.keys.privateKey)); // NEW
    } // NEW
    await association('bind', { communityId: entry.id, generation: 'generation' }); await association('bootstrap', { communityId: entry.id, entry }); // NEW
    await f.store.retainProof(communityProof, directory.proofRepository, [{ scope: { kind: 'project', id: f.canvas.shareId } }]); // NEW
    const authorization = { kind: 'authorize', garden: f.garden, actorIdentityId: 'owner-identity', agreementId: 'trade', termsDigest: f.command.termsDigest, communityProof, originAnchor: anchor, sources: [{ anchor, garden: f.garden }], commitments: commitments || [{ lineId: 'whole-line', reservationId: 'reservation', line: f.command.lines[0] }] }; // NEW
    const accepted = options.ownerWorkspace ? await f.store.workspaceCommand('approval-form', 'owner', { command: { kind: 'inventory', inventory: authorization }, baseRevision: null }, 'source-approval', [await f.parameters.workspaceTransport.endpoint()]) : await f.store.inventoryCommand('approval-form', 'owner', authorization, 'source-approval'); // CHANGE // NEW
    const acceptedStock = options.ownerWorkspace ? (await f.store.workspaceRead('fixture', 'owner')).value.seeds : inventory(accepted.state.xml), pin = Object.values(acceptedStock.receipts).find(row => row.kind === 'agreement-authorization'), approval = pin.approvals['source-approval']; // CHANGE // NEW
    const sourceRows = approval.commitments.map(row => ({ reservationId: row.reservationId, lineId: row.lineId, approvalId: approval.id, approvalDigest: digest(canonical(approval)), agreementId: pin.agreementId, termsDigest: pin.termsDigest, garden: f.garden })); // NEW
    let originCount = 0; // NEW
    async function origin(kind, rows = sourceRows) { // NEW
        const { envelope } = await encryptedHeadFixture(f, 'trade', { state: kind, termsDigest: pin.termsDigest }), requestHash = digest(canonical({ kind, rows, attempt: ++originCount })); // NEW
        const accepted = await f.store.commitExchange('origin-decision-' + originCount, requestHash, async previous => { // CHANGE // NEW
            const prior = previous.exchangeRecords?.trade, preparedPosition = { epoch: previous.epoch, sequence: previous.sequence, hash: previous.headHash }; // NEW
            const obligations = kind === 'prepare' || kind === 'amendment' ? rows : rows.map(({ reservationId, agreementId, termsDigest, garden }) => ({ reservationId, agreementId, termsDigest, garden })); // NEW
            const vault = options.ownerWorkspace ? createExchangeVault({ canvas: f.canvas, transport: f.parameters.workspaceTransport, writeImmutable }) : null, encryption = vault ? await vault.sealHead({ state: kind }, 'trade', await vault.load(previous)) : { envelope }; // CHANGE
            return { type: 'batch', requestHash, preparedPosition, records: [{ id: 'trade', type: 'trade', garden: f.garden, revision: (prior?.revision || 0) + 1, previousDigest: digest(canonical(prior || null)), requestHash, preparedPosition, ...encryption, [kind]: obligations }] }; // NEW
        }); // NEW
        return { receipt: accepted.receipt, gardenEvidence: await evidence() }; // NEW
    } // NEW
    const maintenance = { kind: 'prepare', garden: f.garden, agreementId: pin.agreementId, termsDigest: pin.termsDigest, approvalId: approval.id, lineId: 'whole-line', reservationId: 'reservation' }; // NEW
    return { ...f, anchor, authorization, approval, approvalReceipt: accepted.receipt, sourceRows, maintenance, origin, association, evidence }; // CHANGE
} // NEW

test('origins verify immutable source approvals and challenged coverage without reading the source canvas', async t => { // NEW
    const f = await preparationFixture(t), gardenEvidence = await f.evidence(), position = projectAuthorityRecord(gardenEvidence.payload.coordination).payload.parent; // NEW
    const expected = { anchor: f.anchor, garden: f.garden, originAnchor: f.anchor, agreementId: 'trade', termsDigest: f.command.termsDigest, position }; // NEW
    const verified = verifySourceApproval({ receipt: f.approvalReceipt, gardenEvidence }, expected); // NEW
    assert.deepEqual(verified.approval, f.approval); assert.equal(verified.approvalDigest, f.sourceRows[0].approvalDigest); // NEW
    assert.throws(() => verifySourceApproval({ receipt: f.approvalReceipt, gardenEvidence }, { ...expected, termsDigest: 'b'.repeat(64) }), /different agreement/); // NEW
    assert.throws(() => verifySourceApproval({ receipt: f.approvalReceipt, gardenEvidence }, { ...expected, position: { ...position, sequence: position.sequence - 1 } }), /challenged garden position/); // NEW
    const revoked = signRecord({ ...gardenEvidence.payload, exchangeScopes: [] }, f.keys.privateKey); // NEW
    assert.throws(() => verifySourceApproval({ receipt: f.approvalReceipt, gardenEvidence: revoked }, expected), /no longer has/); // NEW
    const removed = signRecord({ ...gardenEvidence.payload, members: gardenEvidence.payload.members.map(member => ({ ...member, devices: [] })) }, f.keys.privateKey); // NEW
    assert.throws(() => verifySourceApproval({ receipt: f.approvalReceipt, gardenEvidence: removed }, expected), /no longer has/); // NEW
    const certificate = await f.origin('prepare'); await f.store.inventoryMaintenance({ ...f.maintenance, certificate }, 'source-prepare'); // NEW
    const source = await f.store.inventoryEvidence(f.garden, 'trade', f.command.termsDigest), fresh = await f.evidence(); // NEW
    const obligations = f.approval.commitments.map(row => ({ ...row, approvalId: f.approval.id, approvalDigest: verified.approvalDigest })), current = { ...expected, position: source.record.payload.position, obligations }; // NEW
    const covered = verifySourceInventory({ record: source.record, gardenEvidence: fresh }, current); // NEW
    assert.equal(covered.reservations.length, 1); assert.equal(covered.reservations[0].status, 'reserved'); assert.equal(covered.reservations[0].generation, 1); // NEW
    assert.equal(JSON.stringify(source).includes('<mxGraphModel'), false); assert.equal(JSON.stringify(source).includes('trellis_users_json'), false); // NEW
    assert.throws(() => verifySourceInventory({ record: source.record, gardenEvidence: fresh }, { ...current, obligations: [{ ...obligations[0], line: { ...obligations[0].line, seeds: 1 } }] }), /approved whole/); // NEW
    assert.throws(() => verifySourceInventory({ record: source.record, gardenEvidence: fresh }, { ...current, position: expected.position }), /challenged garden position/); // NEW
    const missing = signRecord({ ...source.record.payload, reservations: [] }, f.keys.privateKey); // NEW
    assert.throws(() => verifySourceInventory({ record: missing, gardenEvidence: fresh }, current), /approved whole/); // NEW
}); // NEW

test('accepted source and origin receipts survive verified coordinator succession only within its retained prefix', async t => { // NEW
    const f = await preparationFixture(t), certificate = await f.origin('prepare'), pair = crypto.generateKeyPairSync('ed25519'), successor = { deviceId: 'successor', userId: 'owner', publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }) }; // NEW
    f.canvas.members.push(successor); f.canvas.membershipVersion++; // NEW
    await writeImmutable(path.join(f.root, '.trellis/membership/000000000002.json'), signRecord({ schema: 1, shareId: f.canvas.shareId, diagramId: f.canvas.diagramId, coordinatorDeviceId: 'device', version: f.canvas.membershipVersion, members: f.canvas.members, retiredMembers: [] }, f.keys.privateKey)); // NEW: the local membership transaction requires its signed publication before current authority can advance.
    const before = await f.store.snapshot(), gardenEvidence = await f.evidence(), prior = projectAuthorityRecord(gardenEvidence.payload.coordination), checkpointId = prior.payload.checkpointId, parent = prior.payload.parent, candidate = prior.payload.candidates.find(row => row.deviceId === successor.deviceId); // NEW
    const readiness = coordinatorReadiness(f.canvas, before, checkpointId, successor, pair.privateKey); // CHANGE: the happy-path successor advertises the current runtime contract, including purchasing-aware owner records.
    const transition = signRecord({ version: 1, kind: 'coordinator-transition', shareId: f.canvas.shareId, diagramId: f.canvas.diagramId, parent, checkpointId, successorDeviceId: successor.deviceId, successorPublicKey: successor.publicKey, rank: candidate.rank, mode: 'planned', authorDeviceId: 'device', readiness, projectAuthority: gardenEvidence.payload.coordination }, f.keys.privateKey); // NEW
    const adopted = { ...before, epoch: 'epoch-' + digest(canonical(transition)), headHash: digest(canonical(transition)) }, canvas = { ...f.canvas, coordinatorDeviceId: successor.deviceId, coordinatorPublicKey: successor.publicKey }; // NEW
    const authority = projectAuthority(canvas, adopted, checkpointId, successor.deviceId, pair.privateKey), coordination = await storeProjectAuthority(f.store.proofRepository, authority, await appendProjectAuthority(f.store.proofRepository, null, prior, transition)); // NEW
    const continued = signRecord({ ...gardenEvidence.payload, coordination, descriptor: { ...gardenEvidence.payload.descriptor, coordinatorPublicKey: successor.publicKey } }, pair.privateKey); // NEW
    await readProjectAuthority(coordination, f.anchor, { repository: f.store.proofRepository, requiredEpochs: [f.approvalReceipt.payload.epoch] }); // NEW
    assert.equal(verifyExchangeGardenReceipt({ receipt: f.approvalReceipt, gardenEvidence: continued }, f.anchor).proposal.id, 'source-approval'); // NEW
    const expected = { anchor: f.anchor, garden: f.garden, originAnchor: f.anchor, agreementId: 'trade', termsDigest: f.command.termsDigest, position: authority.payload.parent }; // NEW
    assert.deepEqual(verifySourceApproval({ receipt: f.approvalReceipt, gardenEvidence: continued }, expected).approval, f.approval); // NEW
    const prepared = await f.store.inventoryMaintenance({ ...f.maintenance, certificate: { ...certificate, gardenEvidence: continued } }, 'prepare-after-origin-handoff'); // NEW
    assert.equal(inventory(prepared.state.xml).reservations.reservation.status, 'reserved'); // NEW
    const forged = signRecord({ ...f.approvalReceipt.payload, sequence: parent.sequence + 1 }, f.keys.privateKey); // NEW
    assert.throws(() => verifyExchangeGardenReceipt({ receipt: forged, gardenEvidence: continued }, f.anchor), /ancestry|outside the verified source authority/); // NEW
}); // NEW

test('coordinator preparation uses an accepted whole-line approval after logout, departure and restart without borrowing a human session', async t => { // NEW
    const f = await preparationFixture(t), certificate = await f.origin('prepare'); // NEW
    assert.equal(Object.keys(inventory((await f.store.snapshot()).xml).reservations).length, 0, 'approval alone must not reserve stock'); // NEW
    f.store.forget('approval-form'); await f.association('unbind', { communityId: 'community', generation: 'departed' }); // NEW
    const prepared = await f.create().inventoryMaintenance({ ...f.maintenance, certificate }, 'source-prepare'); // NEW
    const row = inventory(prepared.state.xml).reservations.reservation; // NEW
    assert.equal(row.status, 'reserved'); assert.equal(row.principalUserId, 'owner'); assert.equal(row.principalIdentityId, 'owner-identity'); assert.equal(row.approvalDeviceId, 'device'); // NEW
    assert.equal(row.approvalDigest, digest(canonical(f.approval))); assert.deepEqual(row.approvalPosition, f.approval.acceptedPosition); // NEW
    assert.deepEqual(row.acceptedPosition, { epoch: prepared.state.epoch, sequence: prepared.state.sequence }); assert.equal(prepared.receipt.payload.proposal.payload.userId, 'coordination'); // NEW
    await f.store.checkpoint(); const duplicate = await f.create().inventoryMaintenance({ ...f.maintenance, certificate }, 'source-prepare'); // NEW
    assert.deepEqual(duplicate.receipt, prepared.receipt); assert.equal(inventory(duplicate.state.xml).items[0].seeds, 100); // NEW
    await assert.rejects(f.create().inventoryMaintenance({ ...f.maintenance, certificate, lineId: 'different-line' }, 'source-prepare'), /ID.*different/); // NEW
}); // NEW

test('preparation rejects changed approvals, source effects, origin certificates, devices and principals before any reservation', async t => { // NEW
    const f = await preparationFixture(t), certificate = await f.origin('prepare'), previous = await f.store.snapshot(); // NEW
    const proposal = { id: 'prepare', diagramId: f.canvas.diagramId, deviceId: 'device', userId: 'coordination', at: Date.now(), maintenance: { ...f.maintenance, certificate } }; // NEW
    const check = (state, maintenance = proposal.maintenance, canvas = f.canvas) => withReferenceResolver(() => references, () => applyInventoryMaintenance(state, { ...proposal, maintenance }, canvas)); // NEW
    assert.throws(() => check(previous, { ...proposal.maintenance, lines: [{ ...f.command.lines[0], seeds: 1 }] }), /cannot supply/); // NEW
    assert.throws(() => check(previous, { ...proposal.maintenance, approvalId: 'unaccepted-approval' }), /accepted source approval/); // NEW
    assert.throws(() => check(previous, proposal.maintenance, { ...f.canvas, members: [] }), /principal or device/); // NEW
    const changed = inspectDiagram(previous.xml), cell = changed.cells.find(cell => cell.id === 'garden'), seeds = inventory(previous.xml), pin = Object.values(seeds.receipts).find(row => row.kind === 'agreement-authorization'); // NEW
    pin.approvals['source-approval'].commitments[0].line.seeds = 1; cell.node.setAttribute(S.ATTR, JSON.stringify(seeds)); // NEW
    assert.throws(() => check({ ...previous, xml: changed.document.serialize() }), /does not match/); // NEW
    const revoked = inspectDiagram(previous.xml), users = revoked.cells.find(cell => cell.node.hasAttribute('trellis_users_json')); // NEW
    const policy = JSON.parse(users.node.getAttribute('trellis_users_json')); policy.users.find(user => user.id === 'owner').disabled = true; users.node.setAttribute('trellis_users_json', JSON.stringify(policy)); // NEW
    assert.throws(() => check({ ...previous, xml: revoked.document.serialize() }), /principal or device/); // NEW
    const receipt = structuredClone(certificate.receipt); receipt.payload.proposal.payload.exchangeRecord.records[0].prepare[0].approvalDigest = 'b'.repeat(64); // NEW
    assert.throws(() => check(previous, { ...proposal.maintenance, certificate: { ...certificate, receipt } }), /Invalid originating/); // NEW
    assert.equal(Object.keys(inventory((await f.store.snapshot()).xml).reservations).length, 0); // NEW
}); // NEW

test('source approvals reject private fields, duplicate identities, fractional counts and borrowed devices before acceptance', async t => { // NEW
    const f = await preparationFixture(t), previous = await f.store.snapshot(); // NEW
    const approve = (command, deviceId = 'device') => withReferenceResolver(() => references, () => applyInventoryCommand(previous, { id: 'another-approval', userId: 'owner', deviceId, diagramId: f.canvas.diagramId, at: Date.now(), inventory: command }, f.canvas)); // NEW
    assert.throws(() => approve({ ...f.authorization, negotiatedPrice: 10 }), /cannot store private/); // NEW
    assert.throws(() => approve({ ...f.authorization, commitments: [{ ...f.authorization.commitments[0], line: { ...f.command.lines[0], pickup: 'private address' } }] }), /without private terms/); // NEW
    assert.throws(() => approve({ ...f.authorization, commitments: [...f.authorization.commitments, ...f.authorization.commitments] }), /once/); // NEW
    assert.throws(() => approve({ ...f.authorization, commitments: [{ ...f.authorization.commitments[0], line: { ...f.command.lines[0], seeds: 1.5 } }] }), /whole seed/); // NEW
    assert.throws(() => approve(f.authorization, 'unapproved-device'), /approved garden device/); // NEW
    const other = { ...f.authorization.commitments[0], line: { ...f.command.lines[0], from: { ...f.garden, gardenId: 'private-other-garden' } } }; // NEW
    assert.throws(() => approve({ ...f.authorization, commitments: [other] }), /only lines leaving/); // NEW
    await assert.rejects(f.store.inventoryCommand('approval-form', 'owner', { ...f.authorization, commitments: [] }, 'source-approval'), /ID.*different|ID.*reused/); // NEW
}); // NEW

test('unchanged pinned source approval renews after community departure while current garden and device authority remain mandatory', async t => { // NEW
    const f = await preparationFixture(t), previous = { ...await f.store.snapshot(), community: null }, { communityProof, ...renewal } = f.authorization; // NEW
    const approve = (command = renewal, fields = {}, canvas = f.canvas) => withReferenceResolver(() => references, () => applyInventoryCommand(previous, { id: 'renew-after-departure', userId: 'owner', deviceId: 'device', diagramId: f.canvas.diagramId, at: Date.now(), inventory: command, ...fields }, canvas)); // NEW
    const accepted = approve(), pin = Object.values(inventory(accepted.xml).receipts).find(row => row.kind === 'agreement-authorization'); // NEW
    assert.equal(pin.approvals['renew-after-departure'].principalIdentityId, 'owner-identity'); assert.deepEqual(pin.approvals['renew-after-departure'].commitments, f.authorization.commitments); // NEW
    assert.equal(pin.communityId, 'community'); assert.equal(Object.keys(inventory(accepted.xml).reservations).length, 0, 'renewing approval does not reserve or debit stock'); // NEW
    assert.throws(() => approve({ ...renewal, termsDigest: 'b'.repeat(64) }), /Current community evidence/); // NEW
    assert.throws(() => approve({ ...renewal, originAnchor: { ...renewal.originAnchor, shareId: 'another-origin' } }), /pinned sources or terms/); // NEW
    assert.throws(() => approve({ ...renewal, sources: renewal.sources.map(source => ({ ...source, garden: { ...source.garden, gardenId: 'another-module' } })) }), /pinned sources or terms/); // NEW
    assert.throws(() => approve(renewal, { deviceId: 'removed-device' }), /approved garden device/); // NEW
    assert.throws(() => approve({ ...renewal, actorIdentityId: 'worker-identity' }, { userId: 'worker' }), /authority/); // NEW
}); // NEW

test('compensation overtaking preparation records a restart-safe fence and cannot resurrect a cancelled obligation', async t => { // NEW
    const f = await preparationFixture(t), preparing = await f.origin('prepare'), releasing = await f.origin('release'); // NEW
    const release = { ...f.maintenance, kind: 'release', certificate: releasing }; // NEW
    const before = await f.store.snapshot(); // NEW
    assert.doesNotThrow(() => applyInventoryMaintenance(before, { id: 'pure-cleanup', deviceId: 'device', userId: 'coordination', at: Date.now(), maintenance: release }, f.canvas), 'safe release must work with compact definitions temporarily unavailable'); // NEW
    const cancelled = await f.store.inventoryMaintenance(release, 'compensate-before-prepare'), seeds = inventory(cancelled.state.xml); // NEW
    assert.equal(seeds.items[0].seeds, 100); assert.equal(Object.keys(seeds.reservations).length, 0); // NEW
    assert.equal(Object.values(seeds.receipts).filter(row => row.kind === 'cancelled-reservation').length, 1); // NEW
    await f.store.checkpoint(); const restarted = f.create(); // NEW
    assert.deepEqual((await restarted.inventoryMaintenance(release, 'compensate-before-prepare')).receipt, cancelled.receipt); // NEW
    await assert.rejects(restarted.inventoryMaintenance({ ...f.maintenance, certificate: preparing }, 'delayed-prepare'), /cancelled/); // NEW
    assert.throws(() => withReferenceResolver(() => references, () => applyInventoryCommand(cancelled.state, { id: 'direct-delayed', deviceId: 'device', userId: 'owner', diagramId: f.canvas.diagramId, at: Date.now(), inventory: { ...f.command, termsDigest: 'b'.repeat(64) } }, f.canvas)), /cancelled/); // NEW
    await restarted.inventoryMaintenance(release, 'repeated-compensation'); assert.equal(inventory((await restarted.snapshot()).xml).items[0].seeds, 100); // NEW
}); // NEW

test('removing an approving device pauses its prepared obligation and blocks handover while restored access preserves original priority', async t => { // NEW
    const f = await preparationFixture(t), certificate = await f.origin('prepare'), prepared = await f.store.inventoryMaintenance({ ...f.maintenance, certificate }, 'source-prepare'); // NEW
    const removed = { ...f.canvas, members: [] }, proposal = { id: 'device-maintenance', deviceId: 'device', userId: 'coordination', at: Date.now(), maintenance: { kind: 'revalidate', garden: f.garden } }; // NEW
    const paused = withReferenceResolver(() => references, () => applyInventoryMaintenance(prepared.state, proposal, removed)), original = inventory(prepared.state.xml).reservations.reservation, row = inventory(paused.xml).reservations.reservation; // NEW
    assert.equal(row.status, 'paused'); assert.equal(row.order, original.order); assert.equal(row.generation, original.generation + 1); // NEW
    const handover = { ...f.command, kind: 'handover', expectedGeneration: row.generation, expectedPosition: { epoch: paused.epoch, sequence: paused.sequence } }; // NEW
    assert.throws(() => withReferenceResolver(() => references, () => applyInventoryCommand(paused, { id: 'removed-device-handover', userId: 'owner', deviceId: 'device', diagramId: f.canvas.diagramId, at: Date.now(), inventory: handover }, removed)), /paused/); // NEW
    const resumed = withReferenceResolver(() => references, () => applyInventoryMaintenance(paused, proposal, f.canvas)); // NEW
    assert.equal(inventory(resumed.xml).reservations.reservation.status, 'reserved'); assert.equal(inventory(resumed.xml).reservations.reservation.order, original.order); assert.equal(inventory(resumed.xml).items[0].seeds, 100); // NEW
}); // NEW

test('accepted source approvals do not override garden work and uncertain preparation retries retain the original priority', async t => { // NEW
    const f = await preparationFixture(t), certificate = await f.origin('prepare'), maintenance = { ...f.maintenance, certificate }; // NEW
    const prepared = await f.store.inventoryMaintenance(maintenance, 'source-prepare'), original = inventory(prepared.state.xml).reservations.reservation; // NEW
    await f.store.action('worker-editor', 'worker', { kind: 'open-view', explicitRefresh: true }); // NEW
    const before = (await f.store.snapshot()).xml, parsed = inspectDiagram(before), task = parsed.cells.find(cell => cell.id === 'task'); // NEW
    task.node.setAttribute('completed', '2026-06-01'); task.node.setAttribute('workflow_state', 'DONE'); task.node.setAttribute('trellis_seed_quantity', '50'); // NEW
    assert.equal((await f.store.action('worker-editor', 'worker', { kind: 'save', baseXml: before, xml: parsed.document.serialize(), explicitRefresh: true })).ok, true); // NEW
    const duplicate = await f.create().inventoryMaintenance(maintenance, 'source-prepare'); // NEW
    assert.deepEqual(duplicate.receipt, prepared.receipt); const row = inventory(duplicate.state.xml).reservations.reservation; // NEW
    assert.equal(row.status, 'paused'); assert.equal(row.order, original.order); assert.deepEqual(row.acceptedPosition, original.acceptedPosition); // NEW
    const repeated = await f.create().inventoryMaintenance(maintenance, 'different-delivery-id'); // NEW
    assert.equal(inventory(repeated.state.xml).reservations.reservation.status, 'paused'); assert.equal(inventory(repeated.state.xml).items[0].seeds, 50); // NEW
    const noStock = { ...duplicate.state, xml: before.replace(/trellis_seeds_json="[^"]*"/, 'trellis_seeds_json="' + JSON.stringify({ ...inventory(before), reservations: {}, items: [{ ...inventory(before).items[0], seeds: -5 }] }).replace(/"/g, '&quot;') + '"') }; // NEW
    assert.throws(() => withReferenceResolver(() => references, () => applyInventoryMaintenance(noStock, { id: 'late-insufficient', userId: 'coordination', deviceId: 'device', at: Date.now(), maintenance }, f.canvas)), /published plan|stock/); // NEW
}); // NEW

test('typed reservations use signed acceptance, retain exact receipts across restart and reject altered IDs', async t => { // NEW
    const f = await inventoryFixture(t), first = await f.store.inventoryCommand('exchange', 'owner', f.command, 'reserve-operation'); // NEW
    assert.equal(inventory(first.state.xml).reservations.reservation.status, 'reserved'); assert.ok(first.receipt.signature); // NEW
    await f.store.checkpoint(); // NEW: every inventory-only decision must also preserve checkpoint object hashes.
    const restarted = f.create(), repeated = await restarted.inventoryCommand('reopened', 'owner', f.command, 'reserve-operation'); // CHANGE
    assert.equal(repeated.receipt.payload.sequence, first.receipt.payload.sequence); // NEW
    await assert.rejects(restarted.inventoryCommand('reopened', 'owner', { ...f.command, lines: [{ ...f.command.lines[0], seeds: 60 }] }, 'reserve-operation'), /ID.*different|ID.*reused/); // NEW
}); // NEW

test('real task completion pauses an accepted newest reservation and cannot be blocked by trading stock', async t => { // NEW
    const f = await inventoryFixture(t); await f.store.inventoryCommand('exchange', 'owner', f.command, 'reserve-operation'); // NEW
    await f.store.action('worker-editor', 'worker', { kind: 'open-view', explicitRefresh: true }); // NEW
    const before = (await f.store.snapshot()).xml, parsed = inspectDiagram(before), task = parsed.cells.find(cell => cell.id === 'task'); // NEW
    task.node.setAttribute('completed', '2026-06-01'); task.node.setAttribute('workflow_state', 'DONE'); task.node.setAttribute('trellis_seed_quantity', '50'); // NEW
    withReferenceResolver(() => references, () => { const derived = prepareSeedTransaction(before, parsed.document.serialize()); assert.equal(validateSeedTransaction(before, derived).has('["","garden"]'), true, 'accounting must remain an automatic effect'); const decision = validatePermissionChanges(before, derived, 'worker', Date.now()); assert.equal(decision.allowed, true, decision.reason); }); // NEW
    const saved = await f.store.action('worker-editor', 'worker', { kind: 'save', baseXml: before, xml: parsed.document.serialize(), explicitRefresh: true }); // NEW
    assert.equal(saved.ok, true, saved.reason); const state = await f.store.snapshot(), stock = inventory(state.xml); // NEW
    assert.equal(stock.items[0].seeds, 50); assert.equal(stock.reservations.reservation.status, 'paused'); // NEW
    await assert.rejects(f.store.inventoryCommand('exchange', 'owner', { ...f.command, kind: 'handover', expectedGeneration: stock.reservations.reservation.generation, expectedPosition: { epoch: state.epoch, sequence: state.sequence } }, 'blocked-handover'), /paused/); // NEW
}); // NEW

test('inventory commands reject forged principals, unavailable stock, stale positions and unverified receipts', async t => { // NEW
    const f = await inventoryFixture(t); // NEW
    await assert.rejects(f.store.inventoryCommand('exchange', 'owner', { ...f.command, actorIdentityId: 'someone-else' }, 'forged-principal'), /authenticated/); // NEW
    await assert.rejects(f.store.inventoryCommand('exchange', 'worker', f.command, 'ordinary-editor'), /authenticated/); // NEW
    await assert.rejects(f.store.inventoryCommand('exchange', 'owner', { ...f.command, lines: [{ ...f.command.lines[0], seeds: 90 }] }, 'protected-stock'), /published plan|stock/); // NEW
    const accepted = await f.store.inventoryCommand('exchange', 'owner', f.command, 'reserve-operation'); // NEW
    await assert.rejects(f.store.inventoryCommand('exchange', 'owner', { ...f.command, kind: 'handover', expectedGeneration: 1, expectedPosition: { epoch: accepted.state.epoch, sequence: 0 } }, 'stale-handover'), /Garden state changed/); // NEW
    await assert.rejects(f.store.inventoryCommand('exchange', 'owner', { ...f.command, kind: 'receive' }, 'forged-receipt'), /source handover evidence/); // NEW
}); // NEW

test('handover debits once and a mapped receipt cannot be replayed through a second signed source operation', async t => { // NEW
    const f = await inventoryFixture(t), reserved = await f.store.inventoryCommand('exchange', 'owner', f.command, 'reserve-operation'); // NEW
    const handover = { ...f.command, kind: 'handover', expectedGeneration: 1, expectedPosition: { epoch: reserved.state.epoch, sequence: reserved.state.sequence } }; // NEW
    const first = await f.store.inventoryCommand('exchange', 'owner', handover, 'handover-first'); // NEW
    assert.equal(inventory(first.state.xml).items[0].seeds, 30); // NEW
    const second = await f.store.inventoryCommand('exchange', 'owner', { ...handover, expectedPosition: { epoch: first.state.epoch, sequence: first.state.sequence } }, 'handover-repeated'); // NEW
    assert.equal(inventory(second.state.xml).items[0].seeds, 30); // NEW
    const coordination = await f.store.coordinationEvidence(), anchor = { shareId: 'garden', diagramId: 'diagram', genesisCoordinatorPublicKey: f.keys.publicKey }; // NEW
    const evidence = signRecord({ schema: 3, kind: 'garden-evidence', descriptor: { shareId: 'garden', diagramId: 'diagram', membershipVersion: 1, coordinatorPublicKey: f.keys.publicKey }, coordination, revision: 1, members: [{ identityId: 'owner-identity', userId: 'owner', admin: true, devices: f.canvas.members }], exchangeScopes: [{ identityId: 'owner-identity', pageId: '', gardenId: 'garden', capabilities: ['manage_seed_exchange'] }], binding: { communityId: 'community', generation: 'generation' }, name: 'Garden' }, f.keys.privateKey); // CHANGE
    const genesis = signRecord({ schema: 3, contractRevision: SYNC_PROTOCOL.contractRevision, kind: 'create', id: 'community-genesis', communityId: 'community', authorDeviceId: 'device', actorIdentityId: 'owner-identity', clock: 1, parents: [], data: { name: 'Community', description: '', homeLocation: { kind: 'city', cityId: testHomeCity.cityId, name: testHomeCity.name, region: testHomeCity.region, country: testHomeCity.country }, evidence, anchor } }, f.keys.privateKey); // NEW
    const entry = { id: 'community', genesisHash: communityHash(genesis), genesis, initialEvidence: [evidence] }; // NEW
    const { directory, communityProof } = await communityFixture(f, entry, evidence); // CHANGE
    await directory.proofRepository.run(async () => { await readCommunityProof(communityProof, entry, { repository: directory.proofRepository }); // NEW
    const receiver = inspectDiagram(f.initialXml), receiverCell = receiver.cells.find(cell => cell.id === 'garden'); receiverCell.node.setAttribute(S.ATTR, JSON.stringify(S.normalize({ version: 1, initialized: true, items: [] }))); // CHANGE: an accepted variety may be stocked for the first time by its receipt. // NEW
    let previous = { xml: receiver.document.serialize(), epoch: 'receiver-epoch', sequence: 0, community: { bootstrap: { payload: { data: { entry } } } } }; // NEW
    const command = { kind: 'receive', garden: { diagramId: 'receiver', gardenId: 'garden' }, actorIdentityId: 'owner-identity', agreementId: 'trade', termsDigest: f.command.termsDigest, reservationId: 'incoming', lines: [{ cropRef, varietyRef: '', seeds: 70, sourceIndex: 0 }], source: { communityEntry: entry, communityProof, receipt: first.receipt } }; // CHANGE
    const proposal = { id: 'receive-first', deviceId: 'receiver-device', diagramId: 'receiver', userId: 'owner', at: Date.now(), inventory: command }; // NEW
    const authorization = { kind: 'authorize', garden: command.garden, actorIdentityId: command.actorIdentityId, agreementId: command.agreementId, termsDigest: command.termsDigest, communityProof, originAnchor: anchor, sources: [{ anchor, garden: f.garden }] }; // NEW
    assert.throws(() => applyInventoryCommand(previous, { ...proposal, id: 'unattested-module', inventory: { ...authorization, sources: [{ anchor, garden: { ...f.garden, gardenId: 'another-module' } }] } }), /coordinator-attested/); // NEW
    previous = applyInventoryCommand(previous, { ...proposal, id: 'authorize-private-receipt', inventory: authorization }); // NEW
    previous = { ...previous, community: null }; // NEW: existing settlement must not require the departed community coordinator.
    assert.throws(() => applyInventoryCommand(previous, { ...proposal, id: 'new-agreement-after-departure', inventory: { ...authorization, termsDigest: 'b'.repeat(64) } }), /Current community evidence/); // NEW
    assert.throws(() => applyInventoryCommand(previous, { ...proposal, inventory: { ...command, source: { ...command.source, communityEntry: { ...entry, genesisHash: 'b'.repeat(64) } } } }), /pinned community trust anchor/); // NEW
    previous = applyInventoryCommand(previous, proposal); assert.equal(inventory(previous.xml).items[0].seeds, 70); // NEW
    previous = applyInventoryCommand(previous, { ...proposal, id: 'receive-second', inventory: { ...command, source: { ...command.source, receipt: second.receipt } } }); // CHANGE
    assert.equal(inventory(previous.xml).items[0].seeds, 70); // NEW
    assert.throws(() => applyInventoryCommand(previous, { ...proposal, id: 'forged-count', inventory: { ...command, lines: [{ ...command.lines[0], seeds: 71 }] } }), /quantity/); // NEW
    }); // NEW
}); // NEW

test('legacy trading delegation cannot authorize commands; ownership transfer pauses and restores commitments', async t => { // NEW
    const f = await inventoryFixture(t), parsed = inspectDiagram(f.initialXml), gardenCell = parsed.cells.find(cell => cell.id === 'garden'), usersCell = parsed.cells.find(cell => cell.node.hasAttribute('trellis_users_json')); // NEW
    const users = JSON.parse(usersCell.node.getAttribute('trellis_users_json')); users.users.find(user => user.id === 'worker').portableIdentityId = 'worker-identity'; usersCell.node.setAttribute('trellis_users_json', JSON.stringify(users)); // NEW
    const grant = { userId: 'worker', preset: 'gardener', capabilities: ['manage_seed_exchange'] }; gardenCell.node.setAttribute('trellis_access_grants_json', JSON.stringify([grant])); // NEW
    const command = { ...f.command, actorIdentityId: 'worker-identity' }, proposal = { id: 'delegated-reservation', userId: 'worker', deviceId: 'worker-device', diagramId: 'diagram', at: Date.now(), inventory: command }; // NEW
    assert.throws(() => applyInventoryCommand({ xml: parsed.document.serialize(), epoch: 'epoch', sequence: 0 }, proposal), /authority/); // CHANGE
    gardenCell.node.setAttribute('trellis_owner_user_id', 'worker'); // CHANGE
    let previous = applyInventoryCommand({ xml: parsed.document.serialize(), epoch: 'epoch', sequence: 0 }, proposal); // CHANGE
    assert.equal(inventory(previous.xml).reservations.reservation.status, 'reserved'); // NEW
    const revoked = inspectDiagram(previous.xml); revoked.cells.find(cell => cell.id === 'garden').node.setAttribute('trellis_owner_user_id', 'owner'); previous = { ...previous, xml: revoked.document.serialize() }; // NEW
    assert.throws(() => applyInventoryCommand(previous, { ...proposal, id: 'revoked-reservation' }), /authority/); // NEW
    const revalidate = { ...proposal, id: 'owner-validation', userId: 'owner', inventory: { kind: 'revalidate', garden: f.garden, actorIdentityId: 'owner-identity' } }; // NEW
    previous = applyInventoryCommand(previous, revalidate); assert.equal(inventory(previous.xml).reservations.reservation.status, 'paused'); // NEW
    const restored = inspectDiagram(previous.xml); restored.cells.find(cell => cell.id === 'garden').node.setAttribute('trellis_owner_user_id', 'worker'); // NEW
    previous = applyInventoryMaintenance({ ...previous, xml: restored.document.serialize() }, { deviceId: 'device', userId: 'coordination', at: Date.now(), maintenance: { kind: 'revalidate', garden: f.garden } }, f.canvas); // CHANGE // NEW
    assert.equal(inventory(previous.xml).reservations.reservation.status, 'reserved'); assert.equal(inventory(previous.xml).reservations.reservation.order, 1); // NEW
}); // NEW

test('whole-line reservations can hand over independently without debiting other agreed lines', async t => { // NEW
    const f = await inventoryFixture(t); // NEW
    const first = { ...f.command, reservationId: 'line-one', lineId: 'first', lines: [{ ...f.command.lines[0], seeds: 20 }] }; // NEW
    const second = { ...f.command, reservationId: 'line-two', lineId: 'second', lines: [{ ...f.command.lines[0], seeds: 30 }] }; // NEW
    await f.store.inventoryCommand('exchange', 'owner', first, 'reserve-first-line'); // NEW
    const prepared = await f.store.inventoryCommand('exchange', 'owner', second, 'reserve-second-line'); // NEW
    const result = await f.store.inventoryCommand('exchange', 'owner', { ...first, kind: 'handover', expectedGeneration: 1, expectedPosition: { epoch: prepared.state.epoch, sequence: prepared.state.sequence } }, 'handover-only-first'); // NEW
    const seeds = inventory(result.state.xml); assert.equal(seeds.items[0].seeds, 80); assert.equal(seeds.reservations['line-one'].status, 'handed-over'); assert.equal(seeds.reservations['line-two'].status, 'reserved'); // NEW
    await assert.rejects(f.store.inventoryCommand('exchange', 'owner', { ...f.command, reservationId: 'combined', lines: [first.lines[0], second.lines[0]] }, 'combined-lines'), /each whole agreement line/); // NEW
}); // NEW

test('encrypted Exchange heads inherit signed garden receipts, immutable IDs and restart verification', async t => { // NEW
    const f = await inventoryFixture(t), requestHash = digest('signed member intent'); // NEW
    const { P, recipient, ephemeral, payload, envelope } = await encryptedHeadFixture(f, 'private-trade', { terms: 'Private agreement terms' }); // CHANGE
    const record = { id: 'private-trade', type: 'trade', garden: f.garden, revision: 1, previousDigest: digest(canonical(null)), requestHash, envelope }; // CHANGE
    let preparations = 0; const prepare = previous => { preparations++; return { ...record, preparedPosition: { epoch: previous.epoch, sequence: previous.sequence, hash: previous.headHash } }; }; // CHANGE
    const before = await f.store.snapshot(), first = await f.store.commitExchange('private-operation', requestHash, prepare); // CHANGE
    assert.equal(first.receipt.payload.proposal.payload.kind, 'exchange-record'); assert.equal(first.state.exchangeRecords['private-trade'].revision, 1); // NEW
    assert.equal(first.state.xml, before.xml); // CHANGE
    assert.equal(JSON.stringify(first.state.exchangeRecords).includes('Private agreement terms'), false); // NEW
    const unwrapping = await P.sharedKey(recipient.privateKey, ephemeral.publicKey), wrapped = await P.open(payload.envelopes[0].envelope, unwrapping, payload.channelId), decryptionKey = P.un64(wrapped.key); // NEW
    assert.deepEqual(await P.open(payload.body, decryptionKey, payload.channelId), { terms: 'Private agreement terms' }); unwrapping.fill(0); decryptionKey.fill(0); // NEW
    await f.store.checkpoint(); // NEW: restart loads the encrypted head from its signed checkpoint, not an archive replay.
    const restarted = f.create(); const duplicate = await restarted.commitExchange('private-operation', requestHash, prepare); // NEW
    assert.equal(preparations, 1); assert.deepEqual(duplicate.receipt, first.receipt); // NEW
    await assert.rejects(restarted.commitExchange('private-operation', digest('different intent'), prepare), /different contents/); // NEW
    assert.throws(() => applyExchangeRecord(first.state, { deviceId: 'unrelated-device', userId: 'coordination', exchangeRecord: record }, f.canvas), /current garden coordinator/); // NEW
    await assert.rejects(restarted.commitExchange('stale-private-operation', requestHash, prepare), /state changed/); // NEW
    const plaintext = { ...record, preparedPosition: { epoch: before.epoch, sequence: before.sequence, hash: before.headHash }, envelope: signRecord({ ...payload, body: { text: 'Private agreement terms' } }, f.keys.privateKey) }; // CHANGE
    assert.throws(() => applyExchangeRecord(before, { deviceId: 'device', userId: 'coordination', exchangeRecord: plaintext }, f.canvas), /encrypted Exchange/); // NEW
    const nextHash = digest('next signed intent'); let interrupted = false; // NEW
    const failing = createCollaborationStore({ ...f.parameters, async writeImmutable(filename, value) { if (!interrupted && filename.includes(path.sep + 'epochs' + path.sep)) { interrupted = true; throw Object.assign(new Error('Injected storage failure'), { code: 'ENOSPC' }); } return f.parameters.writeImmutable(filename, value); } }); // NEW
    const prepareNext = previous => { preparations++; return { ...record, revision: 2, requestHash: nextHash, previousDigest: digest(canonical(previous.exchangeRecords['private-trade'])), preparedPosition: { epoch: previous.epoch, sequence: previous.sequence, hash: previous.headHash } }; }; // NEW
    await assert.rejects(failing.commitExchange('interrupted-private-operation', nextHash, prepareNext), { code: 'ENOSPC' }); // NEW
    const countBeforeRecovery = preparations, recovered = await f.create().commitExchange('interrupted-private-operation', nextHash, () => { throw new Error('Randomized encryption must not be regenerated for a pending signed intent.'); }); // NEW
    assert.equal(preparations, countBeforeRecovery); assert.equal(recovered.state.exchangeRecords['private-trade'].revision, 2); // NEW
}); // NEW

test('accepted encrypted archive roots survive checkpoints, preserve exact identity, and permit later terminal-agreement messages without growing current state', async t => { // NEW
    const f = await inventoryFixture(t), archive = createExchangeArchive({ directory: path.join(f.root, '.trellis', 'exchange-archive'), writeImmutable }); // NEW
    const id = 'archived-trade', { envelope } = await encryptedHeadFixture(f, id, { privateTerms: 'Approved terms' }), requestHash = digest('initial agreement'); // NEW
    const active = await f.store.commitExchange('active-private-head', requestHash, previous => ({ id, type: 'trade', garden: f.garden, revision: 1, previousDigest: digest(canonical(null)), preparedPosition: { epoch: previous.epoch, sequence: previous.sequence, hash: previous.headHash }, requestHash, envelope })); // NEW
    const closedHash = digest('terminal agreement'), closedEnvelope = (await encryptedHeadFixture(f, id, { privateTerms: 'Approved terms', status: 'closed-partial' })).envelope; let closedHead; // NEW
    const closed = await f.store.commitExchange('archive-terminal-head', closedHash, async previous => { // NEW
        closedHead = { ...previous.exchangeRecords[id], revision: 2, previousDigest: digest(canonical(previous.exchangeRecords[id])), requestHash: closedHash, preparedPosition: { epoch: previous.epoch, sequence: previous.sequence, hash: previous.headHash }, envelope: closedEnvelope }; // NEW
        const address = await archive.storeHead(closedHead), change = await archive.prepare(previous.exchangeArchiveRoot || null, id, address); return { ...closedHead, archiveChange: { ...change, archived: true } }; // NEW
    }); // NEW
    assert.deepEqual(closed.state.exchangeRecords, {}); assert.match(closed.state.exchangeArchiveRoot, /^[a-f0-9]{64}$/); assert.equal(closed.state.xml, active.state.xml); // NEW
    assert.equal((await archive.lookup(closed.state.exchangeArchiveRoot, id)).value, digest(canonical(closedHead))); // NEW
    await f.store.checkpoint(); const restarted = f.create(), snapshot = await restarted.snapshot(); assert.equal(snapshot.exchangeArchiveRoot, closed.state.exchangeArchiveRoot); assert.deepEqual(snapshot.exchangeRecords, {}); // NEW
    await assert.rejects(restarted.commitExchange('recreate-archived-identity', digest('new agreement with old ID'), previous => ({ ...closedHead, revision: 1, previousDigest: digest(canonical(null)), requestHash: digest('new agreement with old ID'), preparedPosition: { epoch: previous.epoch, sequence: previous.sequence, hash: previous.headHash } })), /archive root changed/); // NEW
    const messageHash = digest('permitted later private message'), messageEnvelope = (await encryptedHeadFixture(f, id, { privateTerms: 'Approved terms', status: 'closed-partial', message: 'Receipt coordination' })).envelope; let nextHead; // NEW
    const messaged = await restarted.commitExchange('later-archived-message', messageHash, async previous => { // NEW
        const old = await archive.lookup(previous.exchangeArchiveRoot, id), priorHead = await archive.readHead(old.value); // NEW
        nextHead = { ...priorHead, revision: priorHead.revision + 1, previousDigest: old.value, requestHash: messageHash, preparedPosition: { epoch: previous.epoch, sequence: previous.sequence, hash: previous.headHash }, envelope: messageEnvelope }; // NEW
        const address = await archive.storeHead(nextHead), change = await archive.prepare(previous.exchangeArchiveRoot, id, address); return { ...nextHead, archiveChange: { ...change, archived: true, priorHead } }; // NEW
    }); // NEW
    assert.deepEqual(messaged.state.exchangeRecords, {}); assert.notEqual(messaged.state.exchangeArchiveRoot, closed.state.exchangeArchiveRoot); // NEW
    assert.equal((await archive.lookup(messaged.state.exchangeArchiveRoot, id)).value, digest(canonical(nextHead))); assert.equal((await archive.lookup(closed.state.exchangeArchiveRoot, id)).value, digest(canonical(closedHead))); // NEW
    const duplicate = await restarted.commitExchange('later-archived-message', messageHash, () => { throw new Error('A resolved command must not re-encrypt or rewrite history.'); }); assert.deepEqual(duplicate.receipt, messaged.receipt); // NEW
    const record = { ...nextHead, revision: 4, requestHash: digest('forged root'), previousDigest: digest(canonical(nextHead)), preparedPosition: { epoch: messaged.state.epoch, sequence: messaged.state.sequence, hash: messaged.state.headHash } }, old = await archive.lookup(messaged.state.exchangeArchiveRoot, id); // NEW
    const invalid = { ...record, archiveChange: { beforeRoot: messaged.state.exchangeArchiveRoot, afterRoot: messaged.state.exchangeArchiveRoot, proof: old.proof, priorHead: nextHead, archived: true } }; // NEW
    assert.throws(() => applyExchangeRecord(messaged.state, { deviceId: 'device', userId: 'coordination', exchangeRecord: invalid }, f.canvas), /archive update/); // NEW
    await restarted.checkpoint(); assert.deepEqual((await f.create().snapshot()).exchangeRecords, {}); // NEW
    const nextEnvelope = (await encryptedHeadFixture(f, 'new-active-trade', { terms: 'Separate current agreement' })).envelope, nextHash = digest('separate current agreement'); // NEW
    const newActive = await restarted.commitExchange('new-active-after-archive', nextHash, async previous => { // NEW
        const absence = await archive.prepare(previous.exchangeArchiveRoot, 'new-active-trade', null); // NEW
        return { id: 'new-active-trade', type: 'trade', garden: f.garden, revision: 1, requestHash: nextHash, previousDigest: digest(canonical(null)), preparedPosition: { epoch: previous.epoch, sequence: previous.sequence, hash: previous.headHash }, envelope: nextEnvelope, archiveChange: { ...absence, archived: false } }; // NEW
    }); // NEW
    assert.equal(newActive.state.exchangeRecords['new-active-trade'].revision, 1); assert.equal(newActive.state.exchangeArchiveRoot, messaged.state.exchangeArchiveRoot); // NEW
}); // NEW

test('related encrypted agreement heads accept atomically in the existing garden transaction and share exact retry evidence', async t => { // NEW
    const f = await inventoryFixture(t), requestHash = digest('related private state'), firstEnvelope = (await encryptedHeadFixture(f, 'first-private', { state: 'one' })).envelope, secondEnvelope = (await encryptedHeadFixture(f, 'second-private', { state: 'two' })).envelope; // NEW
    function prepare(previous) { const preparedPosition = { epoch: previous.epoch, sequence: previous.sequence, hash: previous.headHash }; return { type: 'batch', requestHash, preparedPosition, records: [['first-private', firstEnvelope], ['second-private', secondEnvelope]].map(([id, envelope]) => ({ id, type: 'trade', garden: f.garden, revision: 1, previousDigest: digest(canonical(null)), requestHash, preparedPosition, envelope })) }; } // NEW
    const initial = await f.store.snapshot(), invalid = prepare(initial); invalid.records[1].garden = { ...f.garden, gardenId: 'missing' }; // NEW
    await assert.rejects(f.store.commitExchange('invalid-related-heads', requestHash, () => invalid), /no longer exists/); assert.equal((await f.store.snapshot()).sequence, initial.sequence); assert.equal((await f.store.snapshot()).exchangeRecords, undefined); // NEW
    const accepted = await f.store.commitExchange('related-private-heads', requestHash, prepare); assert.equal(accepted.state.sequence, initial.sequence + 1); assert.deepEqual(Object.keys(accepted.state.exchangeRecords).sort(), ['first-private', 'second-private']); // NEW
    await f.store.checkpoint(); const duplicate = await f.create().commitExchange('related-private-heads', requestHash, () => { throw new Error('An accepted batch must not be regenerated.'); }); assert.deepEqual(duplicate.receipt, accepted.receipt); // NEW
    assert.equal(duplicate.receipt.payload.proposal.payload.exchangeRecord.records.length, 2); // NEW
    const repeated = prepare(initial); repeated.records[1] = repeated.records[0]; assert.throws(() => applyExchangeRecord(initial, { deviceId: 'device', userId: 'coordination', exchangeRecord: repeated }, f.canvas), /distinct heads/); // NEW
}); // NEW

test('retained private agreement heads permit authorized settlement after module removal without permitting new or rebound agreements', async t => { // NEW
    const f = await inventoryFixture(t), id = 'retained-private', envelope = (await encryptedHeadFixture(f, id, { private: 'Retained settlement' })).envelope, requestHash = digest('retained private agreement'); // NEW
    const first = await f.store.commitExchange('create-retained-private', requestHash, previous => ({ id, type: 'trade', garden: f.garden, revision: 1, previousDigest: digest(canonical(null)), requestHash, preparedPosition: { epoch: previous.epoch, sequence: previous.sequence, hash: previous.headHash }, envelope })); // NEW
    const parsed = inspectDiagram(first.state.xml), cell = parsed.cells.find(cell => cell.id === f.garden.gardenId); // NEW
    for (const child of parsed.cells.filter(child => child.parentId === cell.id)) child.node.getElementsByTagName('mxCell')[0].setAttribute('parent', '1'); cell.node.parentNode.removeChild(cell.node); // NEW
    const withoutModule = { ...first.state, xml: parsed.document.serialize() }, prior = withoutModule.exchangeRecords[id], next = { ...prior, revision: 2, previousDigest: digest(canonical(prior)), preparedPosition: { epoch: withoutModule.epoch, sequence: withoutModule.sequence, hash: withoutModule.headHash } }; // NEW
    const updated = applyExchangeRecord(withoutModule, { deviceId: 'device', userId: 'coordination', exchangeRecord: next }, f.canvas); assert.equal(updated.exchangeRecords[id].revision, 2); // NEW
    const fresh = { ...next, id: 'fresh-private', revision: 1, previousDigest: digest(canonical(null)), envelope: (await encryptedHeadFixture(f, 'fresh-private', { private: 'New forbidden agreement' })).envelope }; // NEW
    assert.throws(() => applyExchangeRecord(withoutModule, { deviceId: 'device', userId: 'coordination', exchangeRecord: fresh }, f.canvas), /no longer exists/); // NEW
    assert.throws(() => applyExchangeRecord(withoutModule, { deviceId: 'device', userId: 'coordination', exchangeRecord: { ...next, garden: { ...f.garden, gardenId: 'rebound' } } }, f.canvas), /state changed/); // NEW
    assert.throws(() => applyExchangeRecord(withoutModule, { deviceId: 'unrelated', userId: 'coordination', exchangeRecord: next }, f.canvas), /current garden coordinator/); // NEW
}); // NEW

test('live Exchange authority binds current accepted policy, coordinator ancestry and encryption endpoint without canvas or inventory disclosure', async t => { // NEW
    const f = await inventoryFixture(t), anchor = { shareId: f.canvas.shareId, diagramId: f.canvas.diagramId, genesisCoordinatorPublicKey: f.keys.publicKey }; let online = true; // NEW
    const transport = createCommunityTransport({ profile: path.join(f.root, 'authority-crypto'), userDataPath: f.root, initialize: async () => {}, known: id => id === f.canvas.shareId ? f.canvas : null, collaborationStore: () => f.store, deviceId: () => 'device', keys: () => f.keys, online: () => online, writeAtomic: f.parameters.writeAtomic, writeImmutable }); // NEW
    const response = await transport.exchangeAuthority({ shareId: f.canvas.shareId, nonce: 'current-source-challenge' }), result = verifyExchangeAuthorityResponse(response, { anchor, nonce: 'current-source-challenge' }), accepted = await f.store.snapshot(); // NEW
    assert.deepEqual(result.position, { epoch: accepted.epoch, sequence: accepted.sequence, hash: accepted.headHash }); // NEW
    assert.equal(result.evidence.payload.exchangeScopes.find(scope => scope.identityId === 'owner-identity').capabilities.includes('manage_seed_exchange'), true); // NEW
    assert.equal(JSON.stringify(response).includes('mxGraphModel'), false); assert.equal(JSON.stringify(response).includes('trellis_seeds_json'), false); assert.equal(JSON.stringify(response).includes('reservations'), false); // NEW
    assert.throws(() => verifyExchangeAuthorityResponse(response, { anchor, nonce: 'another-challenge' }), /live authority challenge/); // NEW
    const substituted = signRecord({ ...response.payload, position: { ...result.position, sequence: result.position.sequence + 1 } }, f.keys.privateKey); // NEW
    assert.throws(() => verifyExchangeAuthorityResponse(substituted, { anchor, nonce: 'current-source-challenge' }), /live authority challenge/); // NEW
    const leaked = signRecord({ ...response.payload, xml: accepted.xml }, f.keys.privateKey); assert.throws(() => verifyExchangeAuthorityResponse(leaked, { anchor, nonce: 'current-source-challenge' }), /permission evidence only/); // NEW
    online = false; await assert.rejects(transport.exchangeAuthority({ shareId: f.canvas.shareId, nonce: 'offline-source' }), { code: 'EXCHANGE_OFFLINE' }); online = true; f.canvas.revoked = true; // NEW
    await assert.rejects(transport.exchangeAuthority({ shareId: f.canvas.shareId, nonce: 'revoked-source' }), { code: 'EXCHANGE_OFFLINE' }); // NEW
}); // NEW

test('shared discovery and source principal derivation excludes editing-only delegates and removed devices', async t => { // NEW
    const f = await inventoryFixture(t), parsed = inspectDiagram((await f.store.snapshot()).xml), worker = parsed.store.users.find(user => user.id === 'worker'); worker.portableIdentityId = 'worker-identity'; // NEW
    const workerDevice = { deviceId: 'worker-device', userId: 'worker', publicKey: f.keys.publicKey }, canvas = { ...f.canvas, members: [...f.canvas.members, workerDevice] }; // NEW
    let principals = exchangeGardenPrincipals(parsed, canvas, Date.now()); assert.equal(principals.members.find(member => member.identityId === 'worker-identity').devices.length, 1); assert.equal(principals.exchangeScopes.some(scope => scope.identityId === 'worker-identity'), false); // NEW
    parsed.cells.find(cell => cell.id === 'garden').node.setAttribute('trellis_access_grants_json', JSON.stringify([{ userId: 'worker', capabilities: ['manage_seed_exchange'] }])); // NEW
    principals = exchangeGardenPrincipals(parsed, canvas, Date.now()); assert.equal(principals.exchangeScopes.some(scope => scope.identityId === 'worker-identity'), false); // CHANGE: delegated capabilities no longer confer business authority. // NEW
    const removed = exchangeGardenPrincipals(parsed, f.canvas, Date.now()); assert.deepEqual(removed.members.find(member => member.identityId === 'worker-identity').devices, []); // NEW
}); // NEW

/** Source effects and negative outcomes share production acceptance; only scoped certificates leave this boundary. */ // NEW
function sourceService(f, store = f.store, online = () => true) { // NEW
    const transport = f.parameters.workspaceTransport || createCommunityTransport({ profile: path.join(f.root, 'source-service-crypto'), userDataPath: f.root, initialize: async () => {}, deviceId: () => 'device', keys: () => f.keys, writeAtomic: f.parameters.writeAtomic, writeImmutable }); // CHANGE
    return createExchangeSourceService({ agreement: { id: 'trade', originAnchor: f.anchor, gardens: [{ anchor: f.anchor, garden: f.garden }] }, garden: f.garden, canvas: f.canvas, store, transport, writeImmutable, isOnline: online }); // NEW
} // NEW

test('source service derives current inspection and exact accepted effects without exposing unrelated garden receipts', async t => { // NEW
    const f = await preparationFixture(t), certificate = await f.origin('prepare'), command = { ...f.maintenance, certificate }, service = sourceService(f); // NEW
    const input = { kind: 'command', operationId: 'source-service-prepare', termsDigest: f.command.termsDigest, command }; // NEW
    const accepted = await service.operate(input); assert.equal(accepted.state, 'accepted'); assert.equal(accepted.certificate.receipt.payload.id, input.operationId); // NEW
    const inspected = await service.operate({ kind: 'inspect', termsDigest: input.termsDigest, approvalId: 'source-approval' }); // NEW
    assert.equal(inspected.approvalReceipt.payload.id, 'source-approval'); assert.equal(inspected.inventoryRecord.payload.reservations[0].status, 'reserved'); // NEW
    assert.deepEqual(inspected.position, projectAuthorityRecord(inspected.gardenEvidence.payload.coordination).payload.parent); assert.equal(JSON.stringify(accepted).includes('mxGraphModel'), false); // NEW
    assert.deepEqual(await service.operate({ kind: 'lookup', operationId: 'origin-decision-1', termsDigest: input.termsDigest }), { state: 'unknown' }); // NEW
    assert.deepEqual(await service.operate(input), accepted); // NEW
    await assert.rejects(service.operate({ ...input, command: { ...command, reservationId: 'changed-reservation' } }), /different contents/); // NEW
}); // NEW

test('source rejection is accepted once, archived outside current heads and remains final after stock recovery and restart', async t => { // NEW
    const f = await preparationFixture(t), certificate = await f.origin('prepare'), command = { ...f.maintenance, certificate }; // NEW
    async function stockCorrection(quantity) { const before = await f.store.snapshot(), parsed = inspectDiagram(before.xml), cell = parsed.cells.find(cell => cell.id === 'garden'), value = inventory(before.xml); value.items[0].seeds = quantity; cell.node.setAttribute(S.ATTR, JSON.stringify(value)); await f.store.action('stock-correction', 'owner', { kind: 'open-view', explicitRefresh: true }); const saved = await f.store.action('stock-correction', 'owner', { kind: 'save', baseXml: before.xml, xml: parsed.document.serialize(), explicitRefresh: true }); assert.equal(saved.ok, true, saved.reason); } // NEW
    await stockCorrection(30); const input = { kind: 'command', operationId: 'durable-source-rejection', termsDigest: f.command.termsDigest, command }, service = sourceService(f), denied = await service.operate(input); // NEW
    assert.equal(denied.state, 'rejected'); assert.match(denied.reason, /stock|published plan/); const after = await f.store.snapshot(); // NEW
    assert.match(after.exchangeArchiveRoot, /^[a-f0-9]{64}$/); assert.equal(Object.keys(after.exchangeRecords || {}).some(id => id.startsWith('source-outcome-')), false); // NEW
    assert.equal(JSON.stringify(after).includes(denied.reason), false); await stockCorrection(200); await f.store.checkpoint(); // NEW
    const restarted = f.create(), recovered = sourceService(f, restarted), lookup = await recovered.operate({ kind: 'lookup', operationId: input.operationId, termsDigest: input.termsDigest }); // NEW
    assert.equal(lookup.state, 'rejected'); assert.equal(lookup.reason, denied.reason); assert.equal((await recovered.operate(input)).state, 'rejected'); // NEW
    await assert.rejects(restarted.inventoryMaintenance(command, input.operationId), /accepted rejection/); // NEW
    assert.equal((await recovered.operate({ ...input, operationId: 'new-source-attempt' })).state, 'accepted'); assert.equal(Object.keys(inventory((await restarted.snapshot()).xml).reservations).length, 1); // NEW
    await assert.rejects(recovered.operate({ ...input, command: { ...command, lineId: 'altered-line' } }), /different contents/); // NEW
}); // NEW

test('source lookup finishes the original signed maintenance after interrupted decision storage without duplicate effects', async t => { // NEW
    const f = await preparationFixture(t), certificate = await f.origin('prepare'), command = { ...f.maintenance, certificate }; let interrupted = true; // NEW
    const failedStore = createCollaborationStore({ ...f.parameters, writeImmutable: async (...args) => { if (interrupted && String(args[0]).includes(path.sep + 'epochs' + path.sep)) { interrupted = false; throw Object.assign(new Error('Source decision storage interrupted'), { code: 'ENOSPC' }); } return writeImmutable(...args); } }); // NEW
    const input = { kind: 'command', operationId: 'pending-source-effect', termsDigest: f.command.termsDigest, command }; // NEW
    await assert.rejects(sourceService(f, failedStore).operate(input), { code: 'ENOSPC' }); // NEW
    const restarted = f.create(), service = sourceService(f, restarted), outcome = await service.operate({ kind: 'lookup', operationId: input.operationId, termsDigest: input.termsDigest }); // NEW
    assert.equal(outcome.state, 'accepted'); assert.equal((await service.operate(input)).state, 'accepted'); assert.equal(Object.keys(inventory((await restarted.snapshot()).xml).reservations).length, 1); // NEW
}); // NEW

test('coordinator background revalidation resumes covered commitments without an open trader session and creates no unchanged decisions', async t => { // NEW
    const f = await inventoryFixture(t); await f.store.inventoryCommand('exchange', 'owner', f.command, 'reserve-for-background'); // NEW
    await f.store.action('stock-editor', 'owner', { kind: 'open-view', explicitRefresh: true }); // NEW
    async function correctStock(quantity) { // NEW
        const previous = await f.store.snapshot(), parsed = inspectDiagram(previous.xml), cell = parsed.cells.find(cell => cell.id === 'garden'), state = JSON.parse(cell.node.getAttribute(S.ATTR)); // NEW
        state.items[0].seeds = quantity; cell.node.setAttribute(S.ATTR, JSON.stringify(state)); // NEW
        const saved = await f.store.action('stock-editor', 'owner', { kind: 'save', baseXml: previous.xml, xml: parsed.document.serialize(), explicitRefresh: true }); assert.equal(saved.ok, true, saved.reason); // NEW
    } // NEW
    await correctStock(30); assert.equal(inventory((await f.store.snapshot()).xml).reservations.reservation.status, 'paused'); // NEW
    await correctStock(100); assert.equal(inventory((await f.store.snapshot()).xml).reservations.reservation.status, 'paused'); // NEW
    f.store.forget('exchange'); f.store.forget('stock-editor'); await f.store.flush(); // NEW
    const resumed = await f.store.revalidateInventories(); assert.equal(resumed.length, 1); assert.equal(resumed[0].changed, true); // NEW
    const before = await f.store.snapshot(), row = inventory(before.xml).reservations.reservation; assert.equal(row.status, 'reserved'); assert.equal(row.order, 1); // NEW
    const again = await f.store.revalidateInventories(); assert.equal(again[0].changed, false); assert.equal((await f.store.snapshot()).sequence, before.sequence); // NEW
    await f.store.checkpoint(); const restarted = f.create(); assert.equal(inventory((await restarted.snapshot()).xml).reservations.reservation.status, 'reserved'); // CHANGE
}); // NEW

test('accepted origin release certificates compensate exact provisional lines once and cannot restore physically handed-over seeds', async t => { // NEW
    const f = await inventoryFixture(t), anchor = { shareId: f.canvas.shareId, diagramId: f.canvas.diagramId, genesisCoordinatorPublicKey: f.keys.publicKey }; // NEW
    for (const [id, seeds] of [['reservation', 70], ['second', 5], ['not-authorized-for-release', 5]]) await f.store.inventoryCommand('exchange', 'owner', { ...f.command, reservationId: id, originAnchor: anchor, lines: [{ ...f.command.lines[0], seeds }] }, 'reserve-' + id); // NEW
    const { envelope } = await encryptedHeadFixture(f, 'trade', { closureApproved: true }), requestHash = digest('mutually approved source release'); // NEW
    const origin = await f.store.commitExchange('accepted-origin-release', requestHash, previous => { const preparedPosition = { epoch: previous.epoch, sequence: previous.sequence, hash: previous.headHash }; return { type: 'batch', requestHash, preparedPosition, records: [{ id: 'trade', type: 'trade', garden: f.garden, revision: 1, previousDigest: digest(canonical(null)), preparedPosition, requestHash, envelope, release: ['reservation', 'second'].map(reservationId => ({ reservationId, agreementId: 'trade', termsDigest: f.command.termsDigest, garden: f.garden })) }] }; }); // CHANGE: source compensation selects its own trade from an ordinary accepted multi-head decision.
    const coordination = await f.store.coordinationEvidence(), gardenEvidence = signRecord({ schema: 3, kind: 'garden-evidence', descriptor: { shareId: f.canvas.shareId, diagramId: f.canvas.diagramId, membershipVersion: 1, coordinatorPublicKey: f.keys.publicKey }, coordination, revision: 1, members: [{ identityId: 'owner-identity', userId: 'owner', admin: true, devices: f.canvas.members }], binding: { communityId: 'community', generation: 'generation' }, name: 'Garden' }, f.keys.privateKey); // NEW
    const maintenance = { kind: 'release', garden: f.garden, reservationId: 'reservation', certificate: { gardenEvidence, receipt: origin.receipt } }; // NEW
    await assert.rejects(f.store.inventoryMaintenance({ ...maintenance, reservationId: 'not-authorized-for-release' }, 'wrong-obligation-release'), /different obligation/); // NEW
    const released = await f.store.inventoryMaintenance(maintenance, 'source-compensation'); assert.equal(inventory(released.state.xml).items[0].seeds, 100); assert.equal(inventory(released.state.xml).reservations.reservation.status, 'released'); // NEW
    assert.deepEqual((await f.create().inventoryMaintenance(maintenance, 'source-compensation')).receipt, released.receipt); // NEW
    const before = await f.store.snapshot(), second = inventory(before.xml).reservations.second; // NEW
    const transferred = await f.store.inventoryCommand('exchange', 'owner', { ...f.command, kind: 'handover', reservationId: 'second', originAnchor: anchor, lines: [{ ...f.command.lines[0], seeds: 5 }], expectedGeneration: second.generation, expectedPosition: { epoch: before.epoch, sequence: before.sequence } }, 'physical-second-line'); // NEW
    assert.equal(inventory(transferred.state.xml).items[0].seeds, 95); // NEW
    await assert.rejects(f.store.inventoryMaintenance({ ...maintenance, reservationId: 'second' }, 'cannot-compensate-physical-transfer'), /Handover/); // NEW
    assert.equal(inventory((await f.store.snapshot()).xml).items[0].seeds, 95); // NEW
}); // NEW

test('the new garden owner can renew a prior owner approval without losing its original priority', async t => { // NEW
    const f = await inventoryFixture(t), parsed = inspectDiagram(f.initialXml), usersCell = parsed.cells.find(cell => cell.node.hasAttribute('trellis_users_json')), gardenCell = parsed.cells.find(cell => cell.id === 'garden'); // NEW
    const users = JSON.parse(usersCell.node.getAttribute('trellis_users_json')); users.users.find(user => user.id === 'worker').portableIdentityId = 'worker-identity'; usersCell.node.setAttribute('trellis_users_json', JSON.stringify(users)); // NEW
    gardenCell.node.setAttribute('trellis_access_grants_json', JSON.stringify([{ userId: 'worker', preset: 'gardener', capabilities: ['manage_seed_exchange'] }])); // NEW
    const oldCommand = { ...f.command, reservationId: 'old-delegate', lineId: 'original-line', actorIdentityId: 'worker-identity', lines: [{ ...f.command.lines[0], seeds: 50 }] }; // NEW
    gardenCell.node.setAttribute('trellis_owner_user_id', 'worker'); // CHANGE
    let state = { xml: parsed.document.serialize(), epoch: 'initial-device', sequence: 0 }; // NEW
    state = { ...applyInventoryCommand(state, { userId: 'worker', diagramId: 'diagram', at: Date.now(), inventory: oldCommand }), sequence: 1 }; // NEW
    const transferred = inspectDiagram(state.xml); transferred.cells.find(cell => cell.id === 'garden').node.setAttribute('trellis_owner_user_id', 'owner'); state = { ...state, xml: transferred.document.serialize() }; // CHANGE
    const newer = { ...f.command, reservationId: 'newer-trade', agreementId: 'other-trade', lines: [{ ...f.command.lines[0], seeds: 30 }] }; // NEW
    state = { ...applyInventoryCommand(state, { userId: 'owner', diagramId: 'diagram', at: Date.now(), inventory: newer }), sequence: 2 }; // NEW
    const renewal = { ...oldCommand, reservationId: 'renewed-delegate', actorIdentityId: 'owner-identity', replacesReservationId: 'old-delegate' }, owner = command => ({ userId: 'owner', diagramId: 'diagram', at: Date.now(), inventory: command }); // NEW
    assert.equal(inventory(state.xml).reservations['old-delegate'].status, 'paused'); // CHANGE
    const revoked = inspectDiagram(state.xml), cell = revoked.cells.find(cell => cell.id === 'garden'); cell.node.setAttribute('trellis_access_grants_json', JSON.stringify([{ userId: 'worker', preset: 'gardener' }])); // NEW
    const stock = JSON.parse(cell.node.getAttribute(S.ATTR)); stock.items[0].seeds = 70; cell.node.setAttribute(S.ATTR, JSON.stringify(stock)); state = { ...state, xml: revoked.document.serialize() }; // NEW
    const maintenance = { deviceId: 'device', userId: 'coordination', at: Date.now(), maintenance: { kind: 'revalidate', garden: f.garden } }; // NEW
    assert.throws(() => applyInventoryMaintenance(state, { ...maintenance, deviceId: 'another-device' }, f.canvas), /current garden coordinator/); // NEW
    state = { ...applyInventoryMaintenance(state, maintenance, f.canvas), sequence: 3 }; // NEW
    assert.equal(inventory(state.xml).reservations['old-delegate'].status, 'paused'); // NEW
    assert.throws(() => applyInventoryCommand(state, owner({ ...renewal, lines: [{ ...renewal.lines[0], seeds: 49 }] })), /approved terms/); // NEW
    state = applyInventoryCommand(state, owner(renewal)); const after = inventory(state.xml); // NEW
    assert.equal(after.reservations['old-delegate'].status, 'released'); assert.equal(after.reservations['old-delegate'].replacedBy, 'renewed-delegate'); // NEW
    assert.equal(after.reservations['renewed-delegate'].principalIdentityId, 'owner-identity'); assert.equal(after.reservations['renewed-delegate'].order, 1); assert.equal(after.reservations['renewed-delegate'].status, 'reserved'); // NEW
    assert.equal(after.reservations['newer-trade'].status, 'paused'); assert.equal(after.items[0].seeds, 70); // NEW
    assert.deepEqual(after.reservations['renewed-delegate'].acceptedPosition, { epoch: 'initial-device', sequence: 1 }); assert.deepEqual(after.reservations['renewed-delegate'].authorizationPosition, { epoch: 'initial-device', sequence: 4 }); // NEW
    assert.throws(() => applyInventoryCommand(state, owner({ ...renewal, reservationId: 'second-renewal' })), /paused obligation/); // NEW
}); // NEW

/** Member intake persists opaque delivery in accepted current state and preserves original randomized ciphertext. */ // NEW
test('private proposal intake survives lost replies, fresh envelopes and restart without changing its original signed delivery', async t => { // NEW
    const f = await inventoryFixture(t), transport = createCommunityTransport({ profile: path.join(f.root, 'intake-crypto'), userDataPath: f.root, initialize: async () => {}, deviceId: () => 'device', keys: () => f.keys, online: () => true, known: () => f.canvas, collaborationStore: () => f.store, writeAtomic: f.parameters.writeAtomic, writeImmutable }); // NEW
    const intent = await transport.sign({ schema: 1, kind: 'exchange-member-intent', agreementId: 'trade', actorIdentityId: 'owner-identity', operation: { id: 'proposal', kind: 'trade.propose', target: 'trade', data: { note: 'private pickup and terms' } } }); // NEW
    const recipients = await transport.submissionRecipients({ shareId: f.canvas.shareId }), submission = async () => ({ agreementId: 'trade', garden: f.garden, intentHash: digest(canonical(intent)), envelope: await transport.seal({ intent }, recipients, 'exchange-submission-' + f.canvas.shareId) }); // NEW
    const first = await submission(), accepted = await f.store.exchangeSubmission('dialog', 'owner', first, 'intake-delivery'); // NEW
    assert.equal(accepted.state.exchangeSubmissionProtocol, 1); assert.equal(accepted.state.exchangeSubmissions['intake-delivery'].principalIdentityId, 'owner-identity'); // NEW
    assert.equal(accepted.state.xml.includes('private pickup'), false); assert.equal(JSON.stringify(accepted.state.exchangeSubmissions).includes('private pickup'), false); // NEW
    assert.deepEqual(await transport.open(first.envelope, 'exchange-submission-garden'), { intent }); // NEW
    const restarted = f.create(), duplicate = await restarted.exchangeSubmission('reopened-dialog', 'owner', await submission(), 'intake-delivery'); // NEW
    assert.equal(duplicate.state.sequence, accepted.state.sequence); assert.deepEqual(duplicate.receipt, accepted.receipt); assert.deepEqual(duplicate.state.exchangeSubmissions['intake-delivery'].envelope, first.envelope); // NEW
    await assert.rejects(restarted.exchangeSubmission('reopened-dialog', 'owner', { ...await submission(), intentHash: 'b'.repeat(64) }, 'intake-delivery'), /different author or intent/); // NEW
    await assert.rejects(restarted.exchangeSubmission('reopened-dialog', 'worker', await submission(), 'intake-delivery'), /different author or intent/); // NEW
}); // NEW

test('private proposal intake rejects foreign signers, missing authority and disconnection before acceptance', async t => { // NEW
    const f = await inventoryFixture(t), makeTransport = (keys, deviceId) => createCommunityTransport({ profile: path.join(f.root, 'intake-' + deviceId), userDataPath: f.root, initialize: async () => {}, deviceId: () => deviceId, keys: () => keys, writeAtomic: f.parameters.writeAtomic, writeImmutable }); // NEW
    const own = makeTransport(f.keys, 'device'), pair = crypto.generateKeyPairSync('ed25519'), foreign = makeTransport({ privateKey: pair.privateKey, publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }) }, 'foreign'); // NEW
    const recipients = [await own.endpoint()], base = { agreementId: 'trade', garden: f.garden, intentHash: 'a'.repeat(64) }, before = await f.store.snapshot(); // NEW
    await assert.rejects(f.store.exchangeSubmission('dialog', 'owner', { ...base, envelope: await foreign.seal({ intent: {} }, recipients, 'exchange-submission-garden') }, 'foreign-intake'), /original approved author/); // NEW
    await assert.rejects(f.store.exchangeSubmission('dialog', 'worker', { ...base, envelope: await own.seal({ intent: {} }, recipients, 'exchange-submission-garden') }, 'no-authority-intake'), /authority/); // NEW
    await assert.rejects(f.store.exchangeSubmission('dialog', 'owner', { ...base, envelope: await own.seal({ intent: {} }, recipients, 'exchange-submission-garden') }, 'offline-intake', () => { throw new Error('offline'); }), /offline/); // NEW
    assert.equal((await f.store.snapshot()).sequence, before.sequence); // NEW
}); // NEW

test('private source challenges disclose only registered seed scopes and omit unrelated portable identities', async t => { // NEW
    const f = await inventoryFixture(t, { extraGarden: true }), transport = createCommunityTransport({ profile: path.join(f.root, 'scoped-authority'), userDataPath: f.root, initialize: async () => {}, deviceId: () => 'device', keys: () => f.keys, online: () => true, known: () => f.canvas, collaborationStore: () => f.store, writeAtomic: f.parameters.writeAtomic, writeImmutable }); // NEW
    const full = await f.store.exchangeAuthority(); assert.ok(full.evidence.payload.members.some(member => member.identityId === 'private-unrelated-identity')); // NEW
    const response = await transport.exchangeAuthority({ shareId: f.canvas.shareId, nonce: 'private-scoped-challenge', gardens: [f.garden], capabilities: ['manage_seed_exchange'] }), proof = response.payload.evidence.payload; // NEW
    assert.equal(proof.members.some(member => member.identityId === 'private-unrelated-identity'), false); assert.ok(proof.exchangeScopes.every(scope => scope.gardenId === 'garden' && scope.capabilities.every(capability => capability === 'manage_seed_exchange'))); // NEW
    assert.equal(JSON.stringify(response).includes('unrelated-garden'), false); assert.equal(JSON.stringify(response).includes('private-unrelated-identity'), false); assert.equal(JSON.stringify(response).includes('mxGraphModel'), false); // NEW
    const inventoryProof = (await f.store.inventoryEvidence(f.garden, 'trade', 'a'.repeat(64))).gardenEvidence.payload; assert.equal(inventoryProof.members.some(member => member.identityId === 'private-unrelated-identity'), false); // NEW
    await assert.rejects(transport.exchangeAuthority({ shareId: f.canvas.shareId, nonce: 'wrong-source', gardens: [{ diagramId: 'another-diagram', gardenId: 'garden' }] }), /exact current source gardens/); // NEW
}); // NEW

/** Disconnected sowing work remains a recoverable local draft, never a competing accepted stock balance. */ // CHANGE
test('disconnected inventory changes preserve the complete draft without accepting seed effects', async t => { // CHANGE
    const f = await inventoryFixture(t); let connected = false; // CHANGE
    const store = createCollaborationStore({ ...f.parameters, inventoryAvailable: () => connected }); // CHANGE
    const before = await store.snapshot(), parsed = inspectDiagram(before.xml), task = parsed.cells.find(cell => cell.id === 'task'); task.node.setAttribute('completed', '2026-06-01'); task.node.setAttribute('workflow_state', 'DONE'); const after = parsed.document.serialize(); // CHANGE
    const result = await store.action('offline-editor', 'owner', { kind: 'save', baseXml: before.xml, xml: after }); // CHANGE
    assert.equal(result.ok, false); assert.equal(result.inventoryPending, true); assert.equal(result.submissionStatus, 'awaiting'); assert.ok(result.recoveryPath); // CHANGE
    assert.equal(inventory((await store.snapshot()).xml).items[0].seeds, inventory(before.xml).items[0].seeds); // CHANGE
    assert.ok((await fs.readFile(result.recoveryPath, 'utf8')).includes('workflow_state')); // CHANGE
    connected = true; // CHANGE
}); // CHANGE

/** Approval reserves only this garden's stock; no originating preparation decision is needed. */ // CHANGE
test('owner approval and outgoing reservations accept locally together and survive exact retry and restart', async t => { // CHANGE
    const f = await preparationFixture(t), command = { ...f.authorization, kind: 'approve' }; // CHANGE
    const accepted = await f.store.inventoryCommand('owner-approval', 'owner', command, 'owner-approval'); // CHANGE
    let seeds = inventory(accepted.state.xml); assert.equal(seeds.reservations.reservation.status, 'reserved'); assert.equal(seeds.items[0].seeds, 100); // CHANGE
    const approval = Object.values(seeds.receipts).find(row => row.kind === 'agreement-authorization').approvals['owner-approval']; // CHANGE
    assert.deepEqual(approval.acceptedPosition, seeds.reservations.reservation.acceptedPosition); // CHANGE
    assert.equal(accepted.receipt.payload.proposal.payload.inventory.kind, 'approve'); // CHANGE
    const retry = await f.create().inventoryCommand('owner-approval', 'owner', command, 'owner-approval'); // CHANGE
    assert.equal(retry.receipt.payload.sequence, accepted.receipt.payload.sequence); // CHANGE
    const excess = { ...command, commitments: [{ ...command.commitments[0], lineId: 'another-line', reservationId: 'another-reservation', line: { ...command.commitments[0].line, seeds: 70 } }] }; // CHANGE
    await assert.rejects(f.store.inventoryCommand('owner-approval', 'owner', excess, 'excess-approval'), /published plan|available|reserved/); // CHANGE
    seeds = inventory((await f.store.snapshot()).xml); assert.equal(seeds.reservations['another-reservation'], undefined); // CHANGE
    assert.equal(Object.values(seeds.receipts).find(row => row.kind === 'agreement-authorization').approvals['excess-approval'], undefined); // CHANGE
}); // CHANGE

test('private owner account approval, scoped source evidence and local release preserve exact encrypted outcomes', async t => { // CHANGE
    const f = await preparationFixture(t, undefined, { ownerWorkspace: true }), transport = f.parameters.workspaceTransport; // CHANGE
    const trade = { id: 'trade', parties: ['owner-identity', 'receiver-identity'], partyGardens: { 'owner-identity': [f.garden], 'receiver-identity': [f.command.lines[0].to] }, lines: f.command.lines }; // CHANGE
    const termsDigest = tradeTermsDigest(trade), inventory = { ...f.authorization, termsDigest, kind: 'approve', commitments: f.authorization.commitments.map(row => ({ ...row, lineId: 'line-0' })) }, command = { command: { kind: 'inventory', inventory }, baseRevision: null }, recipients = [await transport.endpoint()]; // CHANGE
    const accepted = await f.store.workspaceCommand('private-approval', 'owner', command, 'private-owner-approval', recipients); // CHANGE
    const snapshot = await f.store.snapshot(), stock = (await f.store.workspaceRead('private-approval', 'owner')).value.seeds; // CHANGE
    assert.equal(stock.items[0].seeds, 100); assert.equal(stock.reservations.reservation.status, 'reserved'); assert.doesNotMatch(snapshot.xml, /trellis_seeds_json|plan_year_json/); // CHANGE
    assert.equal(accepted.receipt.payload.proposal.payload.inventory, undefined); // CHANGE
    const service = sourceService(f), inspected = await service.operate({ kind: 'inspect', termsDigest, approvalId: 'private-owner-approval' }); // CHANGE
    const certificate = { receipt: inspected.approvalReceipt, gardenEvidence: inspected.gardenEvidence, workspaceIntent: inspected.workspaceIntent }; // CHANGE
    const result = verifyOwnerApprovalResult(certificate, { anchor: f.anchor, garden: f.garden }, trade, 'owner-identity', f.anchor); assert.equal(result.commitments.length, 1); // CHANGE
    assert.equal(JSON.stringify(inspected).includes('trellis_users_json'), false); assert.equal(inspected.workspaceIntent.command.inventory.kind, 'approve'); // CHANGE
    const retried = await f.create().workspaceCommand('private-approval', 'owner', command, 'private-owner-approval', recipients); assert.equal(retried.receipt.payload.sequence, accepted.receipt.payload.sequence); // CHANGE
    const releaseCertificate = await f.origin('release', f.sourceRows.map(row => ({ ...row, termsDigest }))); // CHANGE
    await f.store.inventoryMaintenance({ kind: 'release', garden: f.garden, agreementId: 'trade', termsDigest, reservationId: 'reservation', certificate: releaseCertificate }, 'private-local-release'); // CHANGE
    assert.equal((await f.store.workspaceRead('private-approval', 'owner')).value.seeds.reservations.reservation.status, 'released'); // CHANGE
    const restarted = sourceService(f, f.create()), exact = await restarted.operate({ kind: 'lookup', termsDigest, operationId: 'private-owner-approval' }); assert.equal(exact.state, 'accepted'); assert.deepEqual(exact.certificate.workspaceIntent.command, command.command); // CHANGE
}); // CHANGE

test('source amendments hold only additional stock and activate exact encrypted replacement without changing balances', async t => { // CHANGE
    const f = await preparationFixture(t, undefined, { ownerWorkspace: true }), transport = f.parameters.workspaceTransport; // CHANGE
    const approvalId = 'base-amendment-approval', baseTermsDigest = f.authorization.termsDigest, termsDigest = 'e'.repeat(64); // CHANGE
    const before = f.authorization.commitments, after = before.map(row => ({ ...row, reservationId: 'revised-reservation', line: { ...row.line, seeds: row.line.seeds + 7 } })); // CHANGE
    const command = { command: { kind: 'inventory', inventory: { ...f.authorization, kind: 'approve' } }, baseRevision: null }; // CHANGE
    await f.store.workspaceCommand('amendment', 'owner', command, approvalId, [await transport.endpoint()]); // CHANGE
    const plan = { agreementId: 'trade', garden: f.garden, proposalId: 'amend-1', baseTermsDigest, termsDigest, approvalId, before, after }; // CHANGE
    const hold = amendmentPermit(plan, 'hold'), certificate = await f.origin('amendment', [hold]); // CHANGE
    const sourceCommand = { kind: 'amendment', stage: 'hold', garden: f.garden, agreementId: 'trade', termsDigest, plan, certificate }; // CHANGE
    const held = await f.store.inventoryMaintenance(sourceCommand, hold.operationId); // CHANGE
    assert.equal(held.receipt.payload.proposal.payload.maintenance.plan, undefined); // CHANGE
    let stock = (await f.store.workspaceRead('amendment', 'owner')).value.seeds; // CHANGE
    assert.equal(stock.items[0].seeds, 100); assert.equal(stock.reservations.reservation.status, 'reserved'); // CHANGE
    assert.equal(Object.values(stock.reservations).filter(row => row.status === 'reserved').reduce((sum, row) => sum + row.lines[0].seeds, 0), after[0].line.seeds); // CHANGE
    assert.deepEqual((await f.create().inventoryMaintenance(sourceCommand, hold.operationId)).receipt, held.receipt); // CHANGE
    const activate = amendmentPermit(plan, 'activate'), activation = await f.origin('amendment', [activate]); // CHANGE
    await f.store.inventoryMaintenance({ ...sourceCommand, stage: 'activate', certificate: activation }, activate.operationId); // CHANGE
    stock = (await f.store.workspaceRead('amendment', 'owner')).value.seeds; // CHANGE
    assert.equal(stock.items[0].seeds, 100); assert.equal(stock.reservations.reservation.status, 'released'); // CHANGE
    assert.equal(stock.reservations['revised-reservation'].status, 'reserved'); // CHANGE
    assert.equal(stock.reservations['revised-reservation'].lines[0].seeds, after[0].line.seeds); // CHANGE
}); // CHANGE

/** Historical signed decisions retain their old accounting; live requests never receive this compatibility mode. */ // CHANGE
test('verified legacy delegated receipts remain readable while owner-version decisions reject the same delegation', async t => { // CHANGE
    const f = await inventoryFixture(t), parsed = inspectDiagram(f.initialXml), roster = parsed.cells.find(cell => cell.node.hasAttribute('trellis_users_json')), users = JSON.parse(roster.node.getAttribute('trellis_users_json')); // CHANGE
    users.users.find(user => user.id === 'worker').portableIdentityId = 'worker-identity'; roster.node.setAttribute('trellis_users_json', JSON.stringify(users)); // CHANGE
    parsed.cells.find(cell => cell.id === 'garden').node.setAttribute('trellis_access_grants_json', JSON.stringify([{ userId: 'worker', capabilities: ['manage_seed_exchange'] }])); // CHANGE
    const previous = { ...await f.store.snapshot(), xml: parsed.document.serialize() }, canvas = { ...f.canvas, members: [...f.canvas.members, { deviceId: 'worker-device', userId: 'worker', publicKey: f.keys.publicKey }] }; // CHANGE
    const proposal = { schema: 6, shareId: canvas.shareId, diagramId: canvas.diagramId, kind: 'inventory-command', id: 'historical-delegated-reservation', deviceId: 'worker-device', userId: 'worker', sessionId: 'historical', at: Date.now(), inventory: { ...f.command, actorIdentityId: 'worker-identity' } }; // CHANGE
    const legacy = applyInventoryCommand(previous, proposal, canvas, true); // CHANGE
    assert.throws(() => applyInventoryCommand(previous, proposal, canvas), /authority/); // CHANGE
    const bundle = value => { const commit = signRecord({ schema: 6, shareId: canvas.shareId, diagramId: canvas.diagramId, deviceId: canvas.coordinatorDeviceId, kind: 'commit', epoch: previous.epoch, sequence: previous.sequence + 1, previous: previous.headHash, acceptedAt: proposal.at, contentHash: digest(legacy.xml), proposal: signRecord(value, f.keys.privateKey) }, f.keys.privateKey); return { canvas, deviceId: canvas.coordinatorDeviceId, publicKey: f.keys.publicKey, state: previous, commits: [commit], incoming: { epoch: previous.epoch, sequence: previous.sequence + 1, hash: digest(canonical(commit)) } }; }; // CHANGE
    const verified = await f.store.proofRepository.run(() => verifyCurrentEvidence(bundle(proposal))); assert.equal(verified.state.xml, legacy.xml); assert.equal(verified.state.ownerInventoryProtocol, undefined); // CHANGE
    await assert.rejects(f.store.proofRepository.run(() => verifyCurrentEvidence(bundle({ ...proposal, ownerInventoryProtocol: 1 }))), /authority/); // CHANGE
}); // CHANGE

/** A planned quit freezes acceptance before its final revision is offered, while allowing verification and checkpoint reads. */ // CHANGE
test('coordinator draining blocks new domain writes without blocking successor checkpoint preparation', async t => { // CHANGE
    const f = await inventoryFixture(t), store = createCollaborationStore({ ...f.parameters, beforeAccept: () => { throw Object.assign(new Error('Confirming successor'), { code: 'COORDINATOR_HANDOFF_PENDING' }); } }); // CHANGE
    const before = await store.snapshot(); await store.checkpoint(); // CHANGE
    await assert.rejects(store.inventoryCommand('owner', 'owner', f.command, 'during-handoff'), { code: 'COORDINATOR_HANDOFF_PENDING' }); // CHANGE
    assert.equal((await store.snapshot()).sequence, before.sequence); assert.deepEqual(inventory((await store.snapshot()).xml).reservations, {}); // CHANGE
}); // CHANGE

/** Ownership review renews existing line priority and never replays physical stock movement. */ // CHANGE
test('owner-local approval renews a transferred garden commitment in place and preserves handed-over stock', async t => { // CHANGE
    for (const physical of [false, true]) { // CHANGE
        const f = await preparationFixture(t), command = { ...f.authorization, kind: 'approve' }; await f.store.inventoryCommand('owner', 'owner', command, 'original-owner-approval'); // CHANGE
        if (physical) { const before = await f.store.snapshot(), row = inventory(before.xml).reservations.reservation; await f.store.inventoryCommand('owner', 'owner', { ...f.command, kind: 'handover', expectedGeneration: row.generation, expectedPosition: { epoch: before.epoch, sequence: before.sequence } }, 'physical-handover'); } // CHANGE
        const before = await f.store.snapshot(), parsed = inspectDiagram(before.xml), roster = parsed.cells.find(cell => cell.node.hasAttribute('trellis_users_json')), users = JSON.parse(roster.node.getAttribute('trellis_users_json')); // CHANGE
        users.users.find(user => user.id === 'worker').portableIdentityId = 'new-owner'; roster.node.setAttribute('trellis_users_json', JSON.stringify(users)); parsed.cells.find(cell => cell.id === 'garden').node.setAttribute('trellis_owner_user_id', 'worker'); // CHANGE
        const canvas = { ...f.canvas, members: [...f.canvas.members, { deviceId: 'new-owner-device', userId: 'worker', publicKey: f.keys.publicKey }] }; // CHANGE
        const reservationId = physical ? 'reservation' : 'renewed-owner-reservation', approval = { ...command, actorIdentityId: 'new-owner', commitments: command.commitments.map(row => ({ ...row, reservationId })) }; // CHANGE
        const proposal = { id: 'new-owner-review', diagramId: canvas.diagramId, userId: 'worker', deviceId: 'new-owner-device', at: Date.now(), ownerInventoryProtocol: 1, inventory: approval }; // CHANGE
        const result = inventory(withReferenceResolver(() => references, () => applyInventoryCommand({ ...before, xml: parsed.document.serialize() }, proposal, canvas)).xml); // CHANGE
        assert.equal(result.items[0].seeds, inventory(before.xml).items[0].seeds); // CHANGE
        if (physical) { assert.equal(result.reservations.reservation.status, 'handed-over'); assert.equal(result.reservations.reservation.principalIdentityId, 'owner-identity'); const changed = { ...proposal, inventory: { ...approval, commitments: approval.commitments.map(row => ({ ...row, reservationId: 'duplicate-handover' })) } }; assert.throws(() => withReferenceResolver(() => references, () => applyInventoryCommand({ ...before, xml: parsed.document.serialize() }, changed, canvas)), /completed physical|existing line/); } // CHANGE
        else { assert.equal(result.reservations.reservation.status, 'released'); assert.equal(result.reservations[reservationId].order, 1); assert.equal(result.reservations[reservationId].principalIdentityId, 'new-owner'); assert.equal(result.reservations[reservationId].status, 'reserved'); } // CHANGE
    } // CHANGE
}); // CHANGE

/** Serialization drops native evidence handles; the owner must resolve dependencies before deciding a source outcome. */ // NEW
test('serialized source receipts stay pending before preparation and resume the exact maintenance after restart', async t => { // NEW
    const f = await preparationFixture(t), certificate = structuredClone(await f.origin('prepare')), maintenance = { ...f.maintenance, certificate }, before = await f.store.snapshot(); // NEW
    const proposal = { id: 'prepared-serialized-source', deviceId: 'device', userId: 'coordination', at: Date.now(), maintenance }; // NEW
    assert.throws(() => withReferenceResolver(() => references, () => applyInventoryMaintenance(before, proposal, f.canvas)), { code: 'PROOF_PENDING' }); // NEW
    const accepted = await f.store.inventoryMaintenance(maintenance, proposal.id); // NEW
    assert.equal(inventory(accepted.state.xml).reservations.reservation.status, 'reserved'); // NEW
    const retried = await f.create().inventoryMaintenance(maintenance, proposal.id); assert.deepEqual(retried.receipt, accepted.receipt); assert.equal(retried.state.sequence, accepted.state.sequence); // NEW
}); // NEW
