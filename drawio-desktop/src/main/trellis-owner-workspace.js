import { communityProofFacts } from './trellis-community-facts.js'; // NEW
import { prepareProofInput } from './trellis-proof-input.js'; // NEW
/** Private owner workspaces share the project's accepted decisions, vault and content-addressed archive. */ // CHANGE
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Seeds_Core.js'; // CHANGE
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Procurement_Core.js'; // NEW
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Owner_Workspace_Core.js'; // CHANGE
import path from 'node:path'; // CHANGE
import { canonical, digest, inspectDiagram, hasCanvasAccess, verifyRecord } from './trellis-share-protocol.js'; // CHANGE
import { permissionSnapshot } from './trellis-permission-policy.js'; // CHANGE
import { createExchangeVault } from './trellis-exchange-vault.js'; // CHANGE
import { createExchangeArchive } from './trellis-exchange-archive.js'; // CHANGE
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Allocation_Core.js'; // CHANGE
import { amendmentCommandIdentity } from './trellis-trade-amendment.js'; // CHANGE
import { prepareSeedRequest, seedRequestApprovalId, seedRequestWithdrawalId } from './trellis-seed-request.js'; // CHANGE
import { prepareWantedCapacity } from './trellis-wanted-capacity.js'; // CHANGE
import { verifyCommunityAuthority } from './trellis-community-current-state.js'; // CHANGE
import { tradeTermsDigest } from './trellis-exchange-preparation.js'; // CHANGE
import { createOwnerAccountingHistory } from './trellis-owner-accounting-history.js'; // CHANGE
import { csaPlanLock } from './trellis-csa-domain.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-project-license.js'; // NEW
import { applyExchangeRecord } from './trellis-exchange-records.js'; // CHANGE
import { inventoryContext, inventoryCommandState, inventoryMaintenanceState } from './trellis-inventory-commands.js'; // CHANGE
import { coordinatorCandidates } from './trellis-coordinator-policy.js';
import { applyTransfer } from './trellis-supply-transfers.js';
import { designFeatures, editSupplies, reconcileMaterials, supplyBook } from './trellis-supplies.js';
import { purchasingFacts } from './trellis-procurement-projection.js'; // NEW
import { accountScope, workspaceId, projectVersion } from './trellis-project-ownership.js';
export { workspaceId };
const W = globalThis.TrellisOwnerWorkspaceCore; // CHANGE
const error = message => { throw Object.assign(new Error(message), { code: 'OWNER_WORKSPACE_REJECTED' }); }; // CHANGE
const domain = operation => { try { return operation(); } catch (failure) { if (!failure.code) failure.code = 'OWNER_WORKSPACE_REJECTED'; throw failure; } }; // CHANGE: classify pure validation only; archive, encryption and storage failures retain their retryable errors.
const position = state => ({ epoch: state.epoch, sequence: state.sequence, hash: state.headHash }); // CHANGE

/** The author, owner and device are derived from current project membership, never renderer claims. */ // CHANGE
export function workspacePrincipal(state, canvas, userId, deviceId, identityId, at = Date.now()) { // CHANGE
    const parsed = inspectDiagram(state.xml), user = parsed.store.users?.find(user => user.id === userId && user.portableIdentityId && !user.disabled); // CHANGE
    const approved = member => member.deviceId === deviceId && member.userId === userId; // CHANGE
    if (parsed.store.projectOwnership === 1 && !user?.admin) error('Only Project Owners can open the project inventory and Year Plan.');
    if (user && parsed.store.users.some(other => other.id !== userId && other.portableIdentityId === user.portableIdentityId)) error('Resolve the conflicting verified project identity before opening its owner workspace.'); // CHANGE
    if (!user || !hasCanvasAccess(parsed, userId, at) || identityId && user.portableIdentityId !== identityId || !canvas.members.some(approved) && !canvas.retiredMembers?.some(member => approved(member) && member.epoch === state.epoch && member.acceptedThrough >= state.sequence + 1)) error('Current owner identity and an approved project device are required.'); // CHANGE
    return { user, scope: { projectId: canvas.diagramId, ownerIdentityId: user.portableIdentityId } }; // CHANGE
} // CHANGE

/** New accepted edits preserve verified owner bindings, including suspended accounts. */ // CHANGE
export function validateOwnerBindings(previous, changed) { // CHANGE
    if (previous.xml === changed.xml) return; // CHANGE
    const before = inspectDiagram(previous.xml).store.users || []; // CHANGE
    const after = new Map((inspectDiagram(changed.xml).store.users || []).map(user => [user.id, user])); // CHANGE
    for (const user of before) { // CHANGE
        if (user.portableIdentityId && after.get(user.id)?.portableIdentityId !== user.portableIdentityId) error('Verified owner identities cannot be reassigned or removed. Suspend the existing account instead.'); // CHANGE
    } // CHANGE
    const identities = new Set(); // CHANGE
    for (const user of after.values()) { // CHANGE
        if (!user.portableIdentityId) continue; // CHANGE
        if (identities.has(user.portableIdentityId)) error('Each verified identity has one project account.'); // CHANGE
        identities.add(user.portableIdentityId); // CHANGE
    } // CHANGE
} // CHANGE

/** Replay verifies the public binding while only eligible coordinators open the private intent. */ // CHANGE
export function validateWorkspaceIntent(state, proposal, canvas) { // CHANGE
    if (/(?:trellis_seeds_json|equipment_inventory_json|plan_year_json|plan_year_drafts_json|trellis_owner_workspaces_json)=/.test(state.xml)) error('Create a new-format project. Per-garden stock and plan records cannot enter private owner coordination.'); // CHANGE: unsupported old formats never become a partially private managed project.
    const value = proposal.workspace, principal = workspacePrincipal(state, canvas, proposal.userId, proposal.deviceId, value?.scope?.ownerIdentityId, proposal.at), member = canvas.members.find(member => member.deviceId === proposal.deviceId && member.userId === proposal.userId) || canvas.retiredMembers?.find(member => member.deviceId === proposal.deviceId && member.userId === proposal.userId && member.epoch === state.epoch && member.acceptedThrough >= state.sequence + 1), payload = value?.envelope?.payload; // CHANGE
    if (!value || Object.keys(value).some(key => !['scope', 'intentHash', 'envelope', 'withdrawal'].includes(key)) || W.key(value.scope) !== W.key(principal.scope) || !/^[a-f0-9]{64}$/.test(value.intentHash) || payload?.kind !== 'private-community-message' || payload.channelId !== 'workspace-intent-' + canvas.shareId || payload.sender?.payload?.deviceId !== proposal.deviceId || payload.sender.payload.publicKey !== member.publicKey || !verifyRecord(value.envelope, member.publicKey)) error('Invalid private owner-workspace intent.'); // CHANGE
    return principal; // CHANGE
} // CHANGE

/** One coordinator-signed commit contains both the original signed edit and all encrypted derived effects. */ // CHANGE
export function applyWorkspaceEffects(previous, changed, proposal, effects, canvas, acceptedAt = proposal.at) { // CHANGE
    if (previous.ownerWorkspaceProtocol === 3 && proposal.projectOwnership !== 1) error('Update Trellis to work on a project with shared ownership.');
    if (changed.xml !== previous.xml && projectVersion(inspectDiagram(changed.xml).store) !== (previous.ownerWorkspaceProtocol === 3 ? 3 : undefined))
        error('The project ownership model cannot change.');
    if (effects === undefined) { if (proposal.kind === 'workspace-command' || proposal.kind === 'workspace-maintenance' || previous.ownerWorkspaceProtocol >= 2 && proposal.kind === 'save') error('The accepted owner command is missing its encrypted result.'); return changed; } // CHANGE
    if (!Array.isArray(effects) || effects.length > 128 || new Set(effects.map(record => record?.id)).size !== effects.length || effects.some(record => !['vault', 'owner-workspace', 'wanted-capacity', 'farm-settings'].includes(record?.type))) error('Invalid accepted owner-workspace effects.'); // CHANGE
    if (!(previous.ownerWorkspaceProtocol === 3 && changed.xml !== previous.xml) && proposal.kind !== 'workspace-command' && proposal.kind !== 'save' && proposal.kind !== 'workspace-maintenance') error('This operation cannot derive owner-workspace effects.'); // CHANGE
    if (proposal.kind === 'workspace-command' && !effects.some(record => record.id === workspaceId(accountScope(previous, proposal.workspace.scope)))) error('The owner command changed a different workspace.'); // CHANGE
    if (effects.some(record => record.type === 'farm-settings') && (proposal.kind !== 'workspace-command' || !workspacePrincipal(previous, canvas, proposal.userId, proposal.deviceId, proposal.workspace.scope.ownerIdentityId, acceptedAt).user.admin)) error(previous.ownerWorkspaceProtocol === 3 ? 'Only Project Owners can set farm options.' : 'Only project administrators can set farm options.');
    if (effects.some(record => record.type === 'wanted-capacity') && proposal.kind !== 'workspace-command') error('Only the signed owner request can derive wanted capacity.'); // CHANGE
    let next = changed; // CHANGE
    for (const record of effects) { // CHANGE
        if (canonical(record.preparedPosition) !== canonical(position(previous)) || record.requestHash !== digest(canonical(proposal))) error('Owner effects changed their original signed intent or accepted base.'); // CHANGE
        next = applyExchangeRecord(next, { ...proposal, at: acceptedAt, deviceId: canvas.coordinatorDeviceId, userId: 'coordination', exchangeRecord: record }, canvas); // CHANGE
    } // CHANGE
    return { ...next, ...(effects.some(record => record.type === 'owner-workspace') ? { ownerAccountingProtocol: 1 } : {}), ...(proposal.kind === 'workspace-maintenance' && proposal.maintenance?.kind === 'settle' ? { ownerSettlementProtocol: 1 } : {}) }; // CHANGE
} // CHANGE

/** File-wide facts retain page-qualified task identities without exposing owner plans in shared XML. */ // CHANGE
export function ownerFacts(xml, identityId) { // CHANGE
    const parsed = inspectDiagram(xml), policy = permissionSnapshot(parsed), users = parsed.store.users || []; // CHANGE
    const gardenKeys = Object.values(policy.cells).filter(cell => (cell.attributes.garden_module === '1' || cell.attributes.trellis_garden_module === '1') && (parsed.store.projectOwnership === 1 || users.some(user => user.id === cell.attributes.trellis_owner_user_id && user.portableIdentityId === identityId))).map(cell => cell.key); // CHANGE
    const referencesByGarden = new Map(); // CHANGE
    for (const key of gardenKeys) { // CHANGE
        const stored = JSON.parse(policy.cells[key].attributes.trellis_references_json || 'null'); // CHANGE
        if (stored) referencesByGarden.set(key, stored.version === 2 ? globalThis.TrellisReferenceCore.resolveReference(stored) : stored); // CHANGE
    } // CHANGE
    return { gardenKeys, cells: policy.cells, referencesByGarden, references: [...new Set(referencesByGarden.values())] }; // CHANGE
} // CHANGE

export function createOwnerWorkspaces({ canvas, transport, writeImmutable, readySuccessors = () => [] }) { // CHANGE
    const vault = createExchangeVault({ canvas, transport, writeImmutable }), archive = createExchangeArchive({ directory: path.join(canvas.folderPath, '.trellis', 'exchange-archive'), writeImmutable }); // CHANGE
    /** A missing referenced object is an error, never an empty account or a repeatable operation. */ // CHANGE
    async function read(state, selected, ownerView = false) { // CHANGE
        selected = accountScope(state, selected);
        W.scope(selected); if (selected.projectId !== canvas.diagramId) error('The owner workspace belongs to another project.'); // CHANGE
        const id = workspaceId(selected), head = state.exchangeRecords?.[id]; // CHANGE
        if (!head) return { value: W.empty(selected), revision: null }; // CHANGE
        if (head.type !== 'owner-workspace' || canonical(head.workspace) !== canonical(selected)) error('The accepted owner workspace changed its identity.'); // CHANGE
        let value = ownerView && head.ownerView ? await transport.open(head.ownerView, 'owner-workspace-' + id) : null; // CHANGE
        if (!value) { // CHANGE
            try { value = await vault.openAcceptedHead(head, digest(canonical(head)), await vault.load(state)); } // CHANGE: an approved owner device may also hold the accepted successor wrap; the main caller still selects only its own account.
            catch (failure) { if (!ownerView || failure.code !== 'EXCHANGE_KEYS_UNAVAILABLE') throw failure; } // CHANGE
        } // CHANGE
        if (!value) throw Object.assign(new Error('The accepted private workspace is waiting for usable owner keys.'), { code: 'PEER_DEPENDENCY_PENDING' }); // CHANGE: inaccessible ciphertext never becomes an empty inventory.
        return { value: W.normalize(value, selected), revision: digest(canonical(head)) }; // CHANGE
    } // CHANGE
    /** Select one closed agreement by accepted index; missing archive dependencies remain pending. */ // CHANGE
    async function settledAgreement(state, value, agreementId) { // CHANGE
        if (!agreementId || !value.historyRoot) return null; // CHANGE
        const id = 'settled-agreement-' + digest(agreementId), address = (await archive.lookup(value.historyRoot, id)).value; // CHANGE
        if (!address) return null; // CHANGE
        const head = await archive.readHead(address), result = await vault.openAcceptedHead(head, address, await vault.load(state)); // CHANGE
        if (head.id !== id || result?.kind !== 'settled-owner-agreement' || result.agreementId !== agreementId) error('The settled source history changed its accepted identity.'); // CHANGE
        return result; // CHANGE
    } // CHANGE
    /** Preserve the physical route while an accepted request or source ledger still uses it. */ // CHANGE
    async function validateSourceLocations(previous, xml, selected, current, facts) { // CHANGE
        if (xml === previous.xml) return; // CHANGE
        const after = new Set(facts.gardenKeys); // CHANGE
        const removed = new Set(ownerFacts(previous.xml, selected.ownerIdentityId).gardenKeys.filter(key => !after.has(key))); // CHANGE
        if (!removed.size) return; // CHANGE
        const removedGarden = garden => garden?.diagramId === selected.projectId && removed.has(canonical([garden.pageId || '', garden.gardenId])); // CHANGE
        const reject = () => error('Settle the seed agreements for this garden before removing its location.'); // CHANGE
        if (Object.values(previous.exchangeSubmissions || {}).some(submission => (selected.projectOwnership || submission.principalIdentityId === selected.ownerIdentityId) && removedGarden(submission.garden))) reject(); // CHANGE
        if (Object.values(current.seeds.receipts).some(row => row.kind === 'agreement-authorization' && row.sources?.some(source => removedGarden(source.garden)))) reject(); // CHANGE
        for (const head of Object.values(previous.exchangeRecords || {})) { // CHANGE
            if (head.csa?.active && (selected.projectOwnership || head.csa.owner === selected.ownerIdentityId) && removedGarden(head.garden)) error('Close the active CSA season before removing its source garden.'); // NEW
            if (head.type === 'channel' && head.route.localGardens.some(removedGarden) && !await settledAgreement(previous, current, head.route.agreementId)) reject(); // CHANGE
        } // CHANGE
    } // CHANGE
    async function maintained(previous, wire, proposal) { // CHANGE
        let maintenance = wire; // CHANGE
        if (wire.kind === 'amendment' && wire.planEnvelope) { // CHANGE
            const plan = await transport.open(wire.planEnvelope, 'amendment-source-' + canvas.shareId); // CHANGE
            if (!plan) throw Object.assign(new Error('Waiting for this accepted amendment plan’s private keys.'), { code: 'PEER_DEPENDENCY_PENDING' }); // CHANGE
            const { planEnvelope, planDigest, ...fields } = wire; // CHANGE
            if (digest(canonical(plan)) !== planDigest) error('The source plan changed its accepted amendment identity.'); // CHANGE
            maintenance = { ...fields, plan }; // CHANGE
        } // CHANGE
        if (maintenance.kind === 'prepare') error('Owner accounts do not create legacy preparation heads.'); // CHANGE
        const context = inventoryContext(previous.xml, maintenance.garden, null, proposal.at), user = context.parsed.store.users?.find(user => user.id === context.cell.node.getAttribute('trellis_owner_user_id') && user.portableIdentityId); // CHANGE
        if (!user && previous.ownerWorkspaceProtocol !== 3) error('The source owner workspace is unavailable.'); // CHANGE
        const selected = accountScope(previous, { projectId: canvas.diagramId, ownerIdentityId: user?.portableIdentityId }), current = await read(previous, selected); context.inventory = current.value.seeds; context.plans = current.value.plans; context.references = ownerFacts(previous.xml, selected.ownerIdentityId).references; // CHANGE
        if (await settledAgreement(previous, current.value, maintenance.agreementId)) throw Object.assign(new Error('This source agreement is already settled; resolve the original exact operation.'), { code: 'EXCHANGE_SOURCE_REJECTED' }); // CHANGE
        const origins = Object.values(context.inventory.reservations || {}).filter(row => row.agreementId === maintenance.agreementId).map(row => row.originAnchor).filter(Boolean); // NEW
        await prepareProofInput({ maintenance, origins }, { canvas, previous }); // NEW: decrypted receipt proofs regain scoped handles before pure source validation or durable rejection.
        let inventory; try { inventory = inventoryMaintenanceState(previous, { ...proposal, maintenance }, canvas, context); } catch (failure) { if (!failure.code) failure.code = 'EXCHANGE_SOURCE_REJECTED'; throw failure; } // CHANGE
        const ledger = maintenance.kind === 'settle' ? { kind: 'settled-owner-agreement', agreementId: maintenance.agreementId, settlement: maintenance, reservations: Object.fromEntries(Object.entries(current.value.seeds.reservations).filter(([, row]) => row.agreementId === maintenance.agreementId)), receipts: Object.fromEntries(Object.entries(current.value.seeds.receipts).filter(([, row]) => row.agreementId === maintenance.agreementId)) } : null; // CHANGE
        return { selected, current, next: { ...current.value, seeds: inventory }, ledger }; // CHANGE
    } // CHANGE
    /** Only the original accepted local intent defines the released commitments and wanted allocation. */ // CHANGE
    async function withdrawnRequest(previous, current, selected, proposal, command, acceptedAt) { // CHANGE
        const pending = previous.exchangeSubmissions?.[command.deliveryId]; // CHANGE
        if (!pending || pending.agreementId !== command.agreementId || proposal.id !== seedRequestWithdrawalId(pending.agreementId) || canonical(proposal.workspace.withdrawal) !== canonical({ deliveryId: command.deliveryId }) || Object.keys(command).length !== 3) error('Choose the exact locally accepted request to withdraw.'); // CHANGE
        const original = await outcome(previous, selected, seedRequestApprovalId(pending.agreementId), true); // CHANGE
        if (!original?.signedSeedRequest || digest(canonical(original.signedSeedRequest)) !== pending.intentHash) error('The pending request is missing its original signed intent.'); // CHANGE
        const operation = original.signedSeedRequest.payload.operation, proof = original.intent.command.inventory.communityProof; // CHANGE
        const bootstrap = original.communityEntry || previous.community?.bootstrap?.payload?.data?.entry; // CHANGE
        if (!bootstrap || bootstrap.id !== operation.communityId) error('The original accepted request is missing its pinned community.'); // CHANGE
        await prepareProofInput(original, { canvas, previous }); const directory = communityProofFacts(proof, bootstrap); // CHANGE
        const request = prepareSeedRequest(directory, bootstrap.id, selected.ownerIdentityId, operation, acceptedAt), trade = request.state.trades[pending.agreementId]; // CHANGE
        if (!trade || tradeTermsDigest(trade) !== original.intent.command.inventory.termsDigest) error('The withdrawn request changed its original terms.'); // CHANGE
        const next = structuredClone(current); // CHANGE
        const matches = row => row.agreementId === trade.id; // CHANGE
        const ledger = { kind: 'settled-owner-agreement', agreementId: trade.id, withdrawal: proposal.id, reservations: Object.fromEntries(Object.entries(next.seeds.reservations).filter(([, row]) => matches(row))), receipts: Object.fromEntries(Object.entries(next.seeds.receipts).filter(([, row]) => matches(row))) }; // CHANGE
        if (Object.values(ledger.reservations).some(row => row.status === 'handed-over')) error('A physical handover cannot be withdrawn.'); // CHANGE
        for (const id of Object.keys(ledger.reservations)) delete next.seeds.reservations[id]; // CHANGE
        for (const id of Object.keys(ledger.receipts)) delete next.seeds.receipts[id]; // CHANGE
        return { next, ledger, trade: { ...trade, status: 'cancelled' }, want: request.state.wants[trade.wantId], garden: pending.garden }; // CHANGE
    } // CHANGE
    async function prepare(previous, changed, proposal, acceptedAt = proposal.at) { // CHANGE
        const shared = previous.ownerWorkspaceProtocol === 3;
        if (proposal.kind === 'project-departure') { // CHANGE
            const user = inspectDiagram(previous.xml).store.users?.find(user => user.id === proposal.departure?.payload?.userId); // CHANGE
            if (user?.portableIdentityId && Object.values(previous.exchangeRecords || {}).some(head => head.csa?.active && head.csa.owner === user.portableIdentityId)) error('Close the active CSA season before leaving its project.'); // NEW
            if (!shared && user?.portableIdentityId && W.hasAssets((await read(previous, { projectId: canvas.diagramId, ownerIdentityId: user.portableIdentityId })).value)) error('Settle seed balances, starter plants, irrigation stock, supplier orders, owned equipment and trade obligations before leaving the project.'); // CHANGE
            if (!shared) return undefined;
        }
        const updateProject = shared && previous.xml !== changed.xml;
        if (!updateProject && proposal.kind !== 'workspace-command' && proposal.kind !== 'workspace-maintenance' && !(previous.ownerWorkspaceProtocol >= 2 && proposal.kind === 'save')) return undefined; // CHANGE
        const requestHash = digest(canonical(proposal)), effects = []; let state = { ...previous, xml: changed.xml }; // CHANGE
        const add = record => { effects.push(record); state = applyExchangeRecord(state, { ...proposal, at: acceptedAt, deviceId: canvas.coordinatorDeviceId, userId: 'coordination', exchangeRecord: record }, canvas); }; // CHANGE
        // A working inventory view does not establish that a peer can host the journal.
        // Check the last signed readiness response before giving up the serving role.
        let departingHost = false;
        if (updateProject) {
            const eligible = coordinatorCandidates(canvas, state.xml, state.backupConsents || [], state);
            departingHost = !eligible.some(member => member.deviceId === canvas.coordinatorDeviceId);
            const remaining = state.exchangeVault?.recipients.filter(endpoint =>
                eligible.some(member => member.deviceId === endpoint.payload.deviceId && member.publicKey === endpoint.payload.publicKey));
            if (departingHost) {
                const ready = readySuccessors(position(previous));
                if (!eligible.some(member => ready.includes(member.deviceId) &&
                    (!remaining || remaining.some(endpoint => endpoint.payload.deviceId === member.deviceId))))
                    error('Keep this Project Owner active until another eligible device has synced the project and confirmed it is ready. Connect the other device and retry.');
            } else if (remaining && remaining.length !== state.exchangeVault.recipients.length) {
                // Key recipients can change independently of the cached inventory view.
                add(await vault.prepare(state, remaining, requestHash));
            }
        }
        const all = new Map(); let intent, maintenance, signedSeedRequest, communityEntry, withdrawal; // CHANGE
        if (proposal.kind === 'workspace-maintenance') { maintenance = await maintained(previous, proposal.maintenance, { ...proposal, at: acceptedAt }); all.set(workspaceId(maintenance.selected), maintenance.selected); } // CHANGE
        if (proposal.kind === 'workspace-command') { // CHANGE
            validateWorkspaceIntent(previous, proposal, canvas); intent = await transport.open(proposal.workspace.envelope, 'workspace-intent-' + canvas.shareId); // CHANGE
            await prepareProofInput(intent, { canvas, previous }); // NEW
            if (digest(canonical(intent)) !== proposal.workspace.intentHash || intent?.version !== 2 || canonical(intent.scope) !== canonical(proposal.workspace.scope) || Object.keys(intent).some(key => !['version', 'scope', 'command', 'baseRevision'].includes(key))) error('Private owner intent changed after signing.'); // CHANGE
            if (!!proposal.workspace.withdrawal !== (intent.command.kind === 'seed-request.withdraw') || proposal.workspace.withdrawal && proposal.submission) error('The encrypted command changed its request withdrawal binding.'); // CHANGE
            const scope = accountScope(previous, intent.scope);
            all.set(workspaceId(scope), scope); // CHANGE
        } else if (shared && !maintenance) {
            const scope = accountScope(previous, { projectId: canvas.diagramId });
            all.set(workspaceId(scope), scope);
        } else if (!maintenance) {
            for (const head of Object.values(previous.exchangeRecords || {})) if (head.type === 'owner-workspace') all.set(head.id, head.workspace); // CHANGE
            const parsed = inspectDiagram(changed.xml); // CHANGE
            for (const garden of parsed.cells.filter(cell => cell.node.getAttribute('garden_module') === '1' || cell.node.getAttribute('trellis_garden_module') === '1')) { // CHANGE
                const user = parsed.store.users?.find(user => user.id === garden.node.getAttribute('trellis_owner_user_id') && user.portableIdentityId); // CHANGE
                if (user) { const selected = { projectId: canvas.diagramId, ownerIdentityId: user.portableIdentityId }; all.set(workspaceId(selected), selected); } // CHANGE
            } // CHANGE
        } // CHANGE
        for (const [id, selected] of all) { // CHANGE
            const current = await read(previous, selected); // CHANGE
            if (intent && !['inventory', 'seed-request.withdraw'].includes(intent.command.kind) && current.revision !== intent.baseRevision) throw Object.assign(new Error('The owner workspace changed. Keep the draft and reconcile the current account.'), { code: 'OWNER_WORKSPACE_CONFLICT' }); // CHANGE
            if (intent && ['inventory', 'seed-request.withdraw'].includes(intent.command.kind) && intent.baseRevision !== null) error('Stock commands use their immutable line evidence and the current accepted account.'); // CHANGE
            const importing = intent?.command.kind === 'workspace.import'; if (importing && current.revision) error('A managed account cannot import another starting balance.'); // CHANGE
            if (importing && (Object.keys(intent.command.value?.seeds?.reservations || {}).length || Object.keys(intent.command.value?.seeds?.receipts || {}).length)) error('Standalone setup cannot import Exchange obligations or receipts.'); // CHANGE
            const facts = domain(() => ownerFacts(changed.xml, selected.ownerIdentityId)); let next = maintenance?.next, tasks = [], csaCalendar = false; // CHANGE
            if (proposal.kind === 'save' || updateProject) await validateSourceLocations(previous, changed.xml, selected, current.value, facts); // CHANGE
            if (intent?.command.kind === 'farm.settings') {
                const { user } = workspacePrincipal(previous, canvas, proposal.userId, proposal.deviceId, intent.scope.ownerIdentityId, acceptedAt);
                if (!user.admin) error(shared ? 'Only Project Owners can set farm options.' : 'Only project administrators can set farm options.');
                const { farm, address } = intent.command;
                domain(() => globalThis.TrellisFulfillmentCore.policy(farm));
                if (farm.revision !== (previous.exchangeRecords?.['farm-settings']?.revision || 0) + 1) error('Farm settings changed. Refresh before saving.');
                if (typeof address !== 'string' || address.length > 500 || farm.pickup && !address.trim()) error('Enter a private pickup address.');
                next = structuredClone(current.value);
            } else if (intent?.command.kind === 'seed-request.withdraw') { // CHANGE
                withdrawal = await withdrawnRequest(previous, current.value, intent.scope, proposal, intent.command, acceptedAt); // CHANGE
                next = withdrawal.next; // CHANGE
            } else if (intent?.command.kind === 'inventory') { // CHANGE
                const inventory = intent.command.inventory, context = inventoryContext(previous.xml, inventory?.garden || {}, proposal.userId, acceptedAt); // CHANGE
                if (inventory.actorIdentityId !== intent.scope.ownerIdentityId || !['approve', 'receive'].includes(inventory.kind) && inventory.kind !== 'authorize') error('Private stock commands require owner approval or accepted source evidence.'); // CHANGE: handovers and releases follow a verified originating decision.
                if (await settledAgreement(previous, current.value, inventory.agreementId)) error('This source agreement is settled. Resolve the original operation instead of creating another stock effect.'); // CHANGE
                context.inventory = current.value.seeds; context.plans = current.value.plans; context.references = facts.references; // CHANGE: garden facts still authorize the action; accounting belongs to the project-owner pool.
                next = { ...current.value, seeds: domain(() => inventoryCommandState(previous, { ...proposal, at: acceptedAt, inventory }, canvas, context)) }; // CHANGE
            } else if (!maintenance) { // CHANGE
                if (intent?.command.kind === 'equipment.save' && facts.references.length) domain(() => { // CHANGE
                    const core = globalThis.TrellisReferenceCore, command = intent.command, selectedGarden = command.definitionGarden; // CHANGE
                    const reference = facts.referencesByGarden.get(canonical([selectedGarden?.pageId || '', selectedGarden?.gardenId || ''])) || facts.references[0]; // CHANGE
                    const changes = core.equipmentChanges(reference, facts.references, {
                        equipment_inventory_json: command.equipment, task_type_registry_json: command.taskTypes,
                        equipment_capability_registry_json: command.capabilities
                    });
                    if (changes.missing.length) error('Accept new or changed equipment definitions through Garden references before saving the shared inventory. Your draft is preserved.');
                    if (Object.keys(changes.updates).length) error('Accept task and capability definition changes through Garden references first. Your draft is preserved.');
                }); // CHANGE
                let command; // CHANGE
                if (intent) { // CHANGE
                    const { definitionGarden, ...fields } = intent.command; command = fields; // CHANGE
                    if (command.plan) { // CHANGE
                        const reference = definitionGarden ? facts.referencesByGarden.get(canonical([definitionGarden.pageId || '', definitionGarden.gardenId])) : facts.references[0]; // CHANGE
                        if (definitionGarden && (definitionGarden.diagramId !== canvas.diagramId || !facts.gardenKeys.includes(canonical([definitionGarden.pageId || '', definitionGarden.gardenId])))) error('Choose an owned garden as the plan definition source.'); // CHANGE
                        command.plan = domain(() => W.planDefinitions(command.plan, reference, facts.references)); // CHANGE
                    } // CHANGE
                } // CHANGE
                const proposed = !intent ? current.value : domain(() => {
                    if (command.kind === 'supply-transfer') return applyTransfer(current.value, command,
                        intent.scope.ownerIdentityId, changed.xml, facts.references, acceptedAt);
                    if (command.kind === 'materials') return editSupplies(current.value, command,
                        intent.scope.ownerIdentityId, acceptedAt, designFeatures(facts.cells));
                    const edited = W.edit(current.value, command, facts.references, intent.scope);
                    if (edited.procurement.starters.items.some(item => item.variant) ||
                        edited.procurement.catalogues.some(c => c.items.some(item => item.variant)) ||
                        command.plan?.crops?.some(crop => crop.variant)) {
                        if (!shared) error('Stock variants require a unified project.');
                        // Older normalizers reject this extension instead of silently dropping variants.
                        edited.supplies ||= supplyBook(edited);
                    }
                    return edited;
                }); // CHANGE
                for (const head of Object.values(previous.exchangeRecords || {})) { // NEW
                    if (!head.csa?.active || !shared && head.csa.owner !== selected.ownerIdentityId) continue; // NEW
                    const plan = proposed.plans[String(head.csa.year)]; // NEW
                    if (!plan || csaPlanLock(plan) !== head.csa.lock) error('The active CSA season locks its saved calendar, crop identities and recipes. Use the season correction controls before any enrollment is accepted.'); // NEW
                } // NEW
                const savedPlans = importing ? Object.values(proposed.plans) : command?.kind === 'plan.publish' ? [proposed.plans[command.year]] : []; // CHANGE
                for (const plan of savedPlans) if (Object.hasOwn(plan.csa || {}, 'recurrence')) { // CHANGE
                    csaCalendar = true; // CHANGE
                    const policy = globalThis.TrellisProjectLicense, parsed = inspectDiagram(state.xml); // NEW
                    if (plan.csa.enabled && policy.enabled(policy.fromCells(parsed.cells, cell => cell.node), Number(plan.year))) domain(() => globalThis.TrellisAllocationCore.planPickupDates(plan)); // CHANGE: inactive commercial rows cannot block a noncommercial plan save.
                } // CHANGE
                if (!importing) tasks = domain(() => W.sowings(facts.cells, facts.gardenKeys, proposed)); // CHANGE
                if (importing) next = proposed; // CHANGE
                else { // CHANGE
                    let ring; const keys = () => ring ||= vault.load(state); // CHANGE
                    const history = createOwnerAccountingHistory({ archive, seal: async (value, id) => vault.sealHead(value, id, await keys()), open: async (head, address) => vault.openAcceptedHead(head, address, await keys()) }); // CHANGE
                    const accounting = await history.reconcile(current.value, proposed, tasks); // CHANGE
                    next = domain(() => W.derive(accounting.previous, accounting.proposed, tasks, facts.references)); // CHANGE
                    if (shared) domain(() => reconcileMaterials(next, facts.cells, proposal.field?.work?.workerId || proposal.userId, acceptedAt));
                    const { starterTasks, installations } = domain(() => purchasingFacts(changed.xml, next, 0)); // NEW: accepted transplant facts supply usage, never renderer-submitted deductions.
                    next.procurement.irrigation = domain(() => globalThis.TrellisProcurementCore.reconcileIrrigation(next.procurement.irrigation, installations));
                    next.procurement.starters = domain(() => globalThis.TrellisProcurementCore.reconcileStarters(next.procurement.starters, starterTasks)); // NEW
                } // CHANGE // CHANGE
            } // CHANGE
            if (!intent && !current.revision && !tasks.some(task => task.completed) && !maintenance) continue;
            const unchanged = !intent && !maintenance?.ledger && canonical(current.value) === canonical(next);
            if (!shared && unchanged) continue;
            const prior = previous.exchangeRecords?.[id];
            const ownerEndpoints = await transport.workspaceRecipients(canvas, state, selected.ownerIdentityId);
            if (unchanged && canonical(prior?.ownerEndpoints || []) === canonical(ownerEndpoints)) continue; // CHANGE
            if (departingHost) {
                // The verified successor rotates the vault before publishing new data.
                if (!unchanged) error('Save inventory changes separately before changing the Project Owner who hosts synchronization.');
                continue;
            }
            if (!state.exchangeVault) add(await vault.prepare(state, [await transport.endpoint()], requestHash)); // CHANGE: initial keys and the account are accepted together, not through a second journal.
            const ring = await vault.load(state); // CHANGE
            if (maintenance?.ledger || withdrawal?.ledger) { // CHANGE
                const ledger = maintenance?.ledger || withdrawal.ledger; // CHANGE
                const entryId = 'settled-agreement-' + digest(ledger.agreementId), head = { id: entryId, ...await vault.sealHead(ledger, entryId, ring) }; // CHANGE
                const address = await archive.storeHead(head); next.historyRoot = (await archive.prepare(next.historyRoot || null, entryId, address)).afterRoot; // CHANGE: publish immutable ledger dependencies before accepting their root.
            } // CHANGE
            const sender = proposal.workspace?.envelope?.payload?.sender; // CHANGE
            if (intent && !ownerEndpoints.some(endpoint => endpoint.payload.deviceId === proposal.deviceId) && !prior?.ownerEndpoints.some(endpoint => endpoint.payload.deviceId === proposal.deviceId) && sender?.payload?.deviceId === proposal.deviceId && verifyRecord(sender, canvas.members.find(member => member.deviceId === proposal.deviceId)?.publicKey)) ownerEndpoints.push(sender); // CHANGE: the first approved device's signed intake endpoint may precede its separate transport endpoint file.
            if (proposal.submission) { // CHANGE
                const inventory = intent?.command?.inventory, entry = previous.community?.bootstrap?.payload?.data?.entry; // CHANGE
                if (intent?.command.kind !== 'inventory' || inventory?.kind !== 'approve' || proposal.id !== seedRequestApprovalId(inventory.agreementId) || !entry || previous.community?.binding?.communityId !== entry.id) error('Private intake requires the original receiving owner’s approved request.'); // CHANGE
                const directory = communityProofFacts(inventory.communityProof, entry); // CHANGE
                const opened = await transport.open(proposal.submission.envelope, 'exchange-submission-' + canvas.shareId), signed = opened?.intent, requestIntent = signed?.payload; // CHANGE
                if (!opened) throw Object.assign(new Error('Private intake is waiting for the accepted encryption keys.'), { code: 'PEER_DEPENDENCY_PENDING' }); // CHANGE
                if (!requestIntent || requestIntent.kind !== 'exchange-member-intent' || requestIntent.actorIdentityId !== intent.scope.ownerIdentityId || requestIntent.agreementId !== inventory.agreementId || digest(canonical(signed)) !== proposal.submission.intentHash || !verifyRecord(signed, proposal.submission.envelope.payload.sender.payload.publicKey)) error('The signed private intake changed its request or owner.'); // CHANGE
                signedSeedRequest = signed; communityEntry = entry; // CHANGE: retain the original signed request under coordinator keys for successor recovery.
                const request = prepareSeedRequest(directory, entry.id, intent.scope.ownerIdentityId, requestIntent.operation, acceptedAt); // CHANGE // CHANGE
                const trade = request.state.trades[inventory.agreementId], want = trade?.wantId && request.state.wants[trade.wantId]; // CHANGE
                if (!trade || tradeTermsDigest(trade) !== inventory.termsDigest || canonical(request.agreement.originGarden) !== canonical(inventory.garden)) error('The private request changed its approved terms or receiving garden.'); // CHANGE
                const record = await prepareWantedCapacity({ state, requestHash, trade, want, garden: inventory.garden, vault, archive }); // CHANGE
                if (record) add(record); // CHANGE: the wanted hold and requester’s barter reservation share the same accepted decision.
            } // CHANGE
            if (withdrawal?.want) { // CHANGE
                const record = await prepareWantedCapacity({ state, requestHash, trade: withdrawal.trade, want: withdrawal.want, garden: withdrawal.garden, vault, archive }); // CHANGE
                if (record) add(record); // CHANGE
            } // CHANGE
            if (intent) { // CHANGE
                let pickupAddress;
                const approval = intent.command.kind === 'inventory' && intent.command.inventory;
                if (approval?.pickupRevision !== undefined) {
                    const farm = previous.exchangeRecords?.['farm-settings'];
                    if (approval.kind !== 'approve' || !approval.commitments?.length || !farm?.farm.pickup || farm.revision !== approval.pickupRevision) error('Review current pickup terms before approving.');
                    pickupAddress = (await vault.openAcceptedHead(farm, digest(canonical(farm)), ring)).address;
                }
                const outcomeId = 'workspace-outcome-' + digest(proposal.id), outcome = { version: 2, kind: 'workspace-outcome', operationId: proposal.id, intentHash: proposal.workspace.intentHash, intent, ...(pickupAddress ? { pickupAddress } : {}), ...(signedSeedRequest ? { signedSeedRequest, communityEntry } : {}) }, head = { id: outcomeId, ...await vault.sealHead(outcome, outcomeId, ring) }; // CHANGE
                const address = await archive.storeHead(head); next.historyRoot = (await archive.prepare(next.historyRoot || null, outcomeId, address)).afterRoot; // CHANGE: exact source-command recovery survives successor adoption without retaining a lifetime command map.
            } // CHANGE
            if (intent?.command.kind === 'farm.settings') {
                const { farm, address } = intent.command, key = 'farm-settings', priorFarm = previous.exchangeRecords?.[key];
                const recipients = [...ownerEndpoints];
                for (const admin of inspectDiagram(previous.xml).store.users) {
                    if (!shared && admin.admin && !admin.disabled && admin.portableIdentityId && admin.portableIdentityId !== selected.ownerIdentityId)
                        recipients.push(...await transport.workspaceRecipients(canvas, state, admin.portableIdentityId));
                }
                const privateTerms = { address, revision: farm.revision };
                const record = { id: key, type: key, garden: { diagramId: canvas.diagramId }, farm, revision: farm.revision,
                    previousDigest: digest(canonical(priorFarm || null)), requestHash, preparedPosition: position(previous),
                    farmView: await transport.seal(privateTerms, recipients, 'farm-view-' + canvas.shareId),
                    ...await vault.sealHead(privateTerms, key, ring) };
                if (state.exchangeArchiveRoot) record.archiveChange = { ...await archive.prepare(state.exchangeArchiveRoot, key, null), archived: false };
                add(record);
            }
            const ownerView = ownerEndpoints.length ? await transport.seal(next, ownerEndpoints, 'owner-workspace-' + id) : undefined; // CHANGE
            csaCalendar ||= Object.values(next.plans).some(plan => plan.csa?.enabled || Object.hasOwn(plan.csa || {}, 'recurrence')); // NEW: cached CSA work discovery survives unrelated workspace saves.
            const record = { id, type: 'owner-workspace', workspace: selected, ownerEndpoints, ...(csaCalendar ? { csaCalendar: 1 } : {}), ...(ownerView ? { ownerView } : {}), revision: (prior?.revision || 0) + 1, previousDigest: digest(canonical(prior || null)), requestHash, preparedPosition: position(previous), ...await vault.sealHead(next, id, ring) }; // CHANGE
            record.procurement = { ...globalThis.TrellisProcurementCore.publication(next.procurement), defaultsSequence: intent?.command.kind === 'procurement' && intent.command.action === 'catalogue.select' && !intent.command.data?.gardenKey ? previous.sequence + 1 : prior?.procurement?.defaultsSequence || 0 }; // NEW: publish only catalogue definitions and project selections, never purchasing activity.
            record.procurement.selectedCatalogues = record.procurement.defaultsSequence === previous.sequence + 1 ? globalThis.TrellisProcurementCore.availableCatalogues(next.procurement).filter(row => Object.values(next.procurement.defaults).flat().includes(row.id)) : prior?.procurement?.selectedCatalogues || []; // NEW: project defaults retain explicitly adopted snapshots across publisher updates.
            if (state.exchangeArchiveRoot) record.archiveChange = { ...await archive.prepare(state.exchangeArchiveRoot, id, null), archived: false }; // CHANGE
            add(record); // CHANGE
        } // CHANGE
        return effects; // CHANGE
    } // CHANGE
    async function outcome(state, selected, operationId, includeRequest = false) { // CHANGE
        const current = await read(state, selected), id = 'workspace-outcome-' + digest(operationId), address = current.value.historyRoot && (await archive.lookup(current.value.historyRoot, id)).value; // CHANGE
        if (!address) return null; // CHANGE
        const head = await archive.readHead(address), result = await vault.openAcceptedHead(head, address, await vault.load(state)); // CHANGE
        if (result?.kind !== 'workspace-outcome' || result.operationId !== operationId || digest(canonical(result.intent)) !== result.intentHash) error('The exact owner outcome changed its accepted identity.'); // CHANGE
        return includeRequest ? { intent: result.intent, pickupAddress: result.pickupAddress, signedSeedRequest: result.signedSeedRequest, communityEntry: result.communityEntry } : result.intent; // CHANGE // CHANGE
    } // CHANGE
    async function sealMaintenance(state, maintenance) { // CHANGE
        if (maintenance.kind !== 'amendment') return maintenance; // CHANGE
        const { plan } = maintenance, recipients = state.exchangeVault?.recipients || [await transport.endpoint()]; // CHANGE
        return { ...amendmentCommandIdentity(maintenance), certificate: maintenance.certificate, planEnvelope: await transport.seal(plan, recipients, 'amendment-source-' + canvas.shareId) }; // CHANGE
    } // CHANGE
    async function farmAddress(state, principal, deviceId) {
        const head = state.exchangeRecords?.['farm-settings'];
        if (!head || !principal.user.admin) return undefined;
        // An owner added after the pickup location was saved may have received only
        // the current vault, without an envelope on the historical farm settings.
        if (deviceId === canvas.coordinatorDeviceId || state.ownerWorkspaceProtocol === 3 &&
            state.exchangeVault?.recipients.some(endpoint => endpoint.payload.deviceId === deviceId))
            return (await vault.openAcceptedHead(head, digest(canonical(head)), await vault.load(state))).address;
        if (head.farmView.payload.envelopes.some(e => e.deviceId === deviceId)) return (await transport.open(head.farmView, 'farm-view-' + canvas.shareId)).address;
        return null;
    }
    return { read, farmAddress, prepare, outcome, settledAgreement, maintained, sealMaintenance }; // CHANGE
} // CHANGE
