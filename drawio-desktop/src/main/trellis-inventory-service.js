/** Authenticated garden inventory access through the existing collaboration facade. */ // NEW
import { availableSupplies, transferNeeds, selectSupplies, settleTransfer, transferBill } from './trellis-supply-transfers.js';
import { materialNeeds, orderSuggestion, supplyBook } from './trellis-supplies.js';
import { managesGarden } from './trellis-project-ownership.js';
import { F, farmFor, place, receivingFor } from './trellis-fulfillment-service.js';
import { createSupplierMatching } from './trellis-supplier-matching.js';
import { canonical } from './trellis-share-protocol.js';
import crypto from 'node:crypto'; // NEW
import path from 'node:path'; // NEW
import { projectReference, portableProjectXml } from './trellis-reference-snapshots.js'; // NEW
import { referenceCore } from './trellis-reference-database.js'; // NEW
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Seeds_Core.js'; // NEW
import { hasCanvasAccess, inspectDiagram } from './trellis-share-protocol.js'; // NEW
import { readBounded, LIMITS } from './trellis-input-policy.js'; // NEW
import { permissionSnapshot, permissions } from './trellis-permission-policy.js'; // NEW
import { projectSavedCsa, savedCsaPlan, assertCsaPublication } from './trellis-csa-projection.js'; // CHANGE
import { purchasingFacts, householdNeeds, householdProfile } from './trellis-procurement-projection.js';
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Seed_Matching_Core.js';
const procurement = globalThis.TrellisProcurementCore; // NEW
const seeds = globalThis.TrellisSeedsCore; // NEW
export function createInventoryService({ identities, library, communities, readSeedTrades, rates }) {
    const matching = createSupplierMatching({ session, assertSession, read: procurementRead, page: procurementCatalogues,
        communities, library, rates, writeWorkspace });
    async function session() { await identities.requireSession(); const value = identities.session(); if (!value) throw new Error('Log in to manage inventories.'); return { ...value }; } // NEW
    function assertSession(login) { const current = identities.session(); if (current?.identityId !== login.identityId || current.generation !== login.generation) throw new Error('Your identity changed. Reopen Inventories.'); } // NEW
    async function access(ref, operation, farmSettings = false) { // NEW
        const login = await session(); // NEW
        if (!ref || typeof ref.diagramId !== 'string' || typeof ref.gardenId !== 'string' && ref.ownerIdentityId !== login.identityId || ref.ownerIdentityId !== undefined && ref.ownerIdentityId !== login.identityId || typeof (ref.pageId || '') !== 'string') throw new Error('Choose an inventory or a garden you manage.'); // CHANGE // NEW
        const located = await library.communitySource(login.identityId, ref.diagramId); // NEW
        if (!located) throw new Error('The garden project is not in your library.'); // NEW
        const canvases = await located.daemon.listCanvases(), canvas = canvases.find(row => row.shareId === located.entry.shareId && row.available); // NEW
        if (!canvas) throw new Error('Download this garden before editing its inventory.'); // NEW
        const caller = 'inventory:' + crypto.randomUUID(); // NEW
        located.daemon.setContext(caller, { diagramPath: canvas.path, diagramId: ref.diagramId, userId: located.entry.workerId }); // NEW
        try { // NEW
            const ownerWorkspace = await located.daemon.workspaceAction(caller, { shareId: canvas.shareId, farmSettings }, () => assertSession(login)); // CHANGE
            const accepted = { xml: ownerWorkspace.sourceXml, acceptedPosition: ownerWorkspace.acceptedPosition }; // CHANGE: the private account and its planting facts are one accepted snapshot.
            if (typeof accepted.xml !== 'string') throw new Error('The accepted garden state is unavailable.'); // NEW
            const state = inspectDiagram(accepted.xml), page = state.document.pages.find(page => (page.container?.getAttribute('id') || '') === (ref.pageId || '')); // NEW
            const workspaceTarget = !ref.gardenId && ref.ownerIdentityId === login.identityId; // CHANGE
            const matches = state.cells.filter(cell => (workspaceTarget ? state.store.projectOwnership === 1 || cell.node.getAttribute('trellis_owner_user_id') === located.entry.workerId : cell.node.ownerDocument === page?.doc && cell.id === ref.gardenId) && (cell.node.getAttribute('garden_module') === '1' || cell.node.getAttribute('trellis_garden_module') === '1')); // CHANGE // NEW
            if (!workspaceTarget && matches.length !== 1) throw new Error('The garden is missing or ambiguous.'); // CHANGE: accounts remain manageable after their last physical garden is removed. // NEW
            const user = state.store.users?.find(row => row.id === located.entry.workerId && row.portableIdentityId === login.identityId && !row.disabled); // NEW
            if (!user) throw new Error('Active garden membership is required.'); // NEW
            const snapshot = permissionSnapshot(state), key = JSON.stringify([ref.pageId || '', ref.gardenId]); // NEW
            const can = action => workspaceTarget ? action === 'manage_inventory' && (state.store.projectOwnership !== 1 || !!user.admin) : permissions.authorize(snapshot, user.id, action, key, Date.now()).allowed; // CHANGE // NEW
            if (!hasCanvasAccess(state, user.id)) throw new Error('Garden access denied.'); // NEW
            const context = { login, user, state, cell: matches[0], can, ref, accepted, canvas, daemon: located.daemon, caller }; // NEW
            const referenceRaw = matches[0]?.node.getAttribute(referenceCore.ATTR), folder = path.dirname(canvas.path); // CHANGE
            context.references = referenceRaw ? await projectReference(referenceRaw, folder) : null; // CHANGE
            if (can('manage_inventory')) { // CHANGE
                const references = new Set(state.cells.filter(cell => managesGarden(state.store, user, cell.node) && (cell.node.getAttribute('garden_module') === '1' || cell.node.getAttribute('trellis_garden_module') === '1')).map(cell => cell.node.getAttribute(referenceCore.ATTR)).filter(Boolean)); // CHANGE
                context.workspaceReferences = await Promise.all([...references].map(raw => raw === referenceRaw ? context.references : projectReference(raw, folder))); // CHANGE
            } // CHANGE // CHANGE: read-only inventory consumers receive the same verified definitions as the editor.
            assertSession(login); // NEW
            if (can('manage_inventory')) context.workspace = ownerWorkspace;
            else if (farmSettings) context.workspace = { farm: ownerWorkspace.farm }; // CHANGE: only the selected garden's owner can open its private account.
            const result = await operation(context); // NEW
            assertSession(login); // NEW // NEW
            return result; // NEW
        } finally { located.daemon.forgetContext(caller); } // NEW
    } // NEW
    function seedState(context) { if (!context.workspace) throw new Error(context.state.store.projectOwnership === 1 ? 'Only Project Owners can read the project inventory.' : 'Only the owner may read the shared inventory.'); return seeds.normalize(context.workspace.value.seeds); } // NEW
    async function list() { // NEW
        const login = await session(), projects = await library.list(), gardens = [], inventories = [], errors = [...(projects.errors || [])], authorityProjects = [], catalogComplete = errors.length === 0; // CHANGE
        for (const entry of projects.gardens) { // CHANGE: distinguish unknown authority from a confirmed absence of rights.
            const authority = { diagramId: entry.diagramId, complete: false }; authorityProjects.push(authority); // NEW
            if (!entry.available || !entry.path) continue; // NEW
            try { // NEW
                const state = inspectDiagram(await readBounded(entry.path, LIMITS.diagram)), user = state.store.users?.find(row => row.id === entry.workerId && row.portableIdentityId === login.identityId && !row.disabled); // NEW
                authority.complete = true; // NEW
                if (!user || !hasCanvasAccess(state, user.id)) continue; // NEW
                const location=place(entry.summary?.moduleCities?.[0]);
                if (state.store.projectOwnership !== 1 || user.admin) inventories.push({ diagramId: entry.diagramId, ...(state.store.projectOwnership === 1 ? { unified: true, projectName: entry.name } : {}), ...(location?{location}:{}), ownerIdentityId: login.identityId, name: entry.name + (state.store.projectOwnership === 1 ? ' / Project inventory' : ' / My inventory') }); // CHANGE: inventory ownership is independent of whether a garden still exists.
                const policy = permissionSnapshot(state); // NEW
                for (const cell of state.cells.filter(cell => cell.node.getAttribute('garden_module') === '1' || cell.node.getAttribute('trellis_garden_module') === '1')) { // NEW
                    const pageId = state.document.pages.find(page => page.doc === cell.node.ownerDocument)?.container?.getAttribute('id') || ''; // NEW
                    const key = JSON.stringify([pageId, cell.id]); // CHANGE
                    const can = action => permissions.authorize(policy, user.id, action, key, Date.now()).allowed; // NEW: each business guide consumes its own native permission decision.
                    const gardenName = cell.node.getAttribute('garden_name') || cell.node.getAttribute('label') || cell.id;
                    gardens.push({ diagramId: entry.diagramId, pageId, gardenId: cell.id, projectName: entry.projectName || entry.name, gardenName, name: entry.name + ' / ' + gardenName, selfCreated: cell.node.getAttribute('createdByUserId') === user.id && managesGarden(state.store, user, cell.node), canTrade: can('manage_seed_exchange'), canManageCsa: can('manage_csa'), canPublishCsa: can('publish_csa') }); // CHANGE: no private inventory content enters the summary.
                } // NEW
            } catch (error) { authority.complete = false; errors.push({ diagramId: entry.diagramId, message: error.message }); } // CHANGE
        } // NEW
        assertSession(login); return { gardens, inventories, errors, authorityProjects, catalogComplete }; // CHANGE: a missing download must not look like revoked business authority.
    } // NEW
    async function read(input) { // NEW
        return access(input.garden, async context => { // NEW
            const inventory = seedState(context), plans = context.workspace.value.plans; // CHANGE
            const protection = seeds.planningStatus(inventory, plans, context.workspaceReferences); // CHANGE
            const equipment = globalThis.TrellisOwnerWorkspaceCore.equipmentView(context.workspace.value, context.workspaceReferences); // CHANGE
            const equipmentGardens = context.state.cells.filter(cell =>
                managesGarden(context.state.store, context.user, cell.node) && cell.node.hasAttribute(referenceCore.ATTR) &&
                (cell.node.getAttribute('garden_module') === '1' || cell.node.getAttribute('trellis_garden_module') === '1')
            ).map(cell => ({
                diagramId: input.garden.diagramId, gardenId: cell.id,
                pageId: context.state.document.pages.find(page => page.doc === cell.node.ownerDocument)?.container?.getAttribute('id') || '',
                name: cell.node.getAttribute('garden_name') || cell.node.getAttribute('label') || cell.id
            }));
            return { garden: input.garden, equipmentGardens, owner: context.workspace.owner, revision: context.workspace.revision, drafts: context.workspace.value.drafts, farm:context.workspace.farm, seeds: inventory, ...protection, // CHANGE: unknown plan protection never becomes freely available stock.
                equipment, // CHANGE
                taskTypes: context.references ? referenceCore.mergeOperational(context.references, 'task_type_registry_json', context.workspace.value.taskTypes) : context.workspace.value.taskTypes, // CHANGE
                capabilities: context.references ? referenceCore.mergeOperational(context.references, 'equipment_capability_registry_json', context.workspace.value.capabilities) : context.workspace.value.capabilities, // CHANGE
                references: context.references, workspaceReferences: context.workspaceReferences, plans, procurement: context.workspace.value.procurement, // CHANGE
                canEdit: context.can('manage_inventory'), canTrade: context.can('manage_seed_exchange'), canManageCsa: context.can('manage_csa'), canPublishCsa: context.can('publish_csa') }; // NEW
        }); // NEW
    } // NEW
    /** Exact command identity depends on the reviewed base, so a lost IPC reply cannot become a second stock edit. */ // CHANGE
    async function writeWorkspace(input, command, expectedSession) {
        if (!Object.hasOwn(input, 'baseRevision')) throw new Error('Reopen the owner workspace before saving.'); // CHANGE
        return access(input.garden, async context => { // CHANGE
            if (expectedSession) assertSession(expectedSession);
            if (input.transfer === true && expectedSession && !context.can('manage_seed_exchange')) throw Error('Reopen this garden to check trading permissions.');
            if (!context.can('manage_inventory')) throw new Error(context.state.store.projectOwnership === 1 ? 'Only Project Owners can manage the project inventory.' : 'Only the owner may manage the shared workspace.'); // CHANGE
            const operationId = input.operationId || 'workspace-edit-' + crypto.createHash('sha256').update(referenceCore.canonical({ owner: context.workspace.owner, baseRevision: input.baseRevision, command })).digest('hex'); // CHANGE
            return context.daemon.workspaceAction(context.caller, { shareId: context.canvas.shareId, command, baseRevision: input.baseRevision, operationId }, () => assertSession(context.login)); // CHANGE
        }); // CHANGE
    } // CHANGE
    // Main-process callers only. The authenticated owner and reviewed revision are checked again on commit.
    function transferSeeds(input, login) {
        return writeWorkspace({ ...input, transfer: true }, { kind: 'procurement', action: 'stock.set', data: {
            section: 'seeds', unit: 'seed', ref: input.item.cropRef, varietyRef: input.item.varietyRef, quantity: input.before + input.delta
        } }, login);
    }
    function saveSeeds(input) { return writeWorkspace(input, { kind: 'seeds.save', items: input.items }); } // CHANGE
    // Detached editors have no graph. Publish only the reviewed reference batch through
    // the same signed collaboration transaction as a Garden references proposal.
    async function approveEquipment(input) {
        return access(input.garden, async context => {
            const { user, cell, workspace, references: base, workspaceReferences, canvas, state } = context;
            if (!input.garden.gardenId || !workspace || !base || !managesGarden(state.store, user, cell.node))
                throw Error(state.store.projectOwnership === 1 ? 'Only Project Owners can approve equipment definitions.' : 'Only the selected garden owner may approve equipment definitions.');
            if (workspace.revision !== input.baseRevision || base.current !== input.manifest)
                throw Error('The inventory or garden changed. Refresh the review before approving.');
            const C = referenceCore;
            const {updates} = C.equipmentChanges(base, workspaceReferences, input.catalogs);
            if (!Object.keys(updates).length) return {ok: true};
            const target = {diagramId: input.garden.diagramId, pageId: input.garden.pageId || '', gardenId: cell.id};
            const {request, decision, store} = C.equipmentApproval(base, updates, user.id, target);
            const log = JSON.parse(cell.node.getAttribute(C.PROPOSALS) || '{"version":1,"requests":[],"decisions":[]}');
            log.requests.push(request);
            log.decisions.push(decision);
            C.logValid(log);
            cell.node.setAttribute(C.PROPOSALS, JSON.stringify(log));
            const digest = crypto.createHash('sha256').update(C.canonical(store)).digest('hex');
            cell.node.setAttribute(C.ATTR, JSON.stringify({version: 2, digest}));
            assertSession(context.login);
            const result = await context.daemon.collaborationAction(context.caller, {
                shareId: canvas.shareId, kind: 'save', references: {[digest]: store}, baseXml: context.accepted.xml, xml: state.document.serialize()
            });
            if (!result.ok) throw Error(result.reason || 'Equipment definitions could not be saved. Try again.');
            return {ok: true};
        });
    }
    function saveEquipment(input) { // CHANGE
        if (!input.catalogs || Object.keys(input.catalogs).some(key => !['equipment_inventory_json', 'task_type_registry_json', 'equipment_capability_registry_json'].includes(key))) throw new Error('Unsupported equipment catalog.'); // CHANGE
        return writeWorkspace(input, { kind: 'equipment.save', definitionGarden: input.garden, equipment: input.catalogs.equipment_inventory_json, ...(input.catalogs.task_type_registry_json ? { taskTypes: input.catalogs.task_type_registry_json } : {}), ...(input.catalogs.equipment_capability_registry_json ? { capabilities: input.catalogs.equipment_capability_registry_json } : {}) }); // CHANGE
    } // CHANGE
    function savePlan(input) { // CHANGE
        if (input.kind === 'seeds.allocate') return writeWorkspace(input, { kind: input.kind, year: input.year, data: input.data });
        if (!['plan.publish', 'plan.draft', 'plan.discard', 'plan.remove'].includes(input.kind)) throw new Error('Unsupported annual plan operation.'); // CHANGE
        return writeWorkspace(input, { kind: input.kind, year: input.year, ...(input.plan ? { plan: input.plan, definitionGarden: input.garden } : {}) }); // CHANGE
    } // CHANGE
    async function exchangeCommand(input) { // NEW
        return access(input.garden, async context => { // NEW
            if (!context.can('manage_seed_exchange')) throw new Error('Seed-trading authority is required.'); // NEW
            let command = { ...structuredClone(input.command), garden: input.garden, actorIdentityId: context.login.identityId }; // CHANGE
            const outcome = await context.daemon.inventoryAction(context.caller, { shareId: context.canvas.shareId, lookup: { garden: input.garden, agreementId: command.agreementId, termsDigest: command.termsDigest, operationId: input.operationId } }); assertSession(context.login); // CHANGE
            if (outcome.state === 'accepted' || outcome.command) { // CHANGE
                const original = outcome.command || outcome.receipt?.payload.proposal.payload.inventory; // CHANGE
                const content = value => { if (!value) return null; const { communityProof, authorization, ...rest } = value; return referenceCore.canonical(command.kind === 'approve' ? rest : value); }; // CHANGE
                if (!original || content(original) !== content(command)) throw new Error('Inventory operation ID was reused with different contents.'); // CHANGE
                if (outcome.state === 'accepted') return outcome; // CHANGE
                command = original; // CHANGE: an interrupted submission retains its original signature and discovery evidence.
            } // CHANGE
            assertSession(context.login); // NEW
            if (command.communityProof?.kind === 'record') await communities.retainForProject({ proof: command.communityProof, authorization: command.authorization, target: context.daemon, shareId: context.canvas.shareId }); // NEW
            return context.daemon.workspaceAction(context.caller, { shareId: context.canvas.shareId, operationId: input.operationId, baseRevision: null, ...(input.seedRequest ? { seedRequest: input.seedRequest } : {}), command: { kind: 'inventory', inventory: command } }, () => assertSession(context.login)); // CHANGE: local stock rules accept a private project-owner transaction.
        }); // NEW
    } // NEW
    /** Existing agreement routing and member requests require current accepted source authority, independently of community membership. */ // NEW
    async function privateRoutes(input) { // NEW
        return access(input.garden, context => { if (!context.can('manage_seed_exchange')) throw new Error('Seed-trading authority is required.'); return context.daemon.exchangeRoutes(context.caller, { shareId: context.canvas.shareId, garden: input.garden, agreementId: input.agreementId, ...(input.activityOnly === true ? { activityOnly: true } : {}) }, () => assertSession(context.login)); }); // CHANGE: Activity-only route discovery remains behind the main-process inventory facade.
    } // NEW
    async function activityRow(input) { // NEW
        const login = await session(), located = await library.communitySource(login.identityId, input.garden.diagramId); // CHANGE
        assertSession(login); if (!located) return null; // NEW
        return located.daemon.exchangeActivity({ ...input, shareId: located.entry.shareId, userId: located.entry.workerId, identityId: login.identityId }, () => assertSession(login)); // CHANGE
    } // NEW
    async function privateRequest(input) { // NEW
        return access(input.garden, context => { // NEW
            if (!context.can('manage_seed_exchange')) throw new Error('Seed-trading authority is required.'); // NEW
            return context.daemon.exchangeRequest(context.caller, { shareId: context.canvas.shareId, garden: input.garden, identityId: context.login.identityId, agreementId: input.agreementId, operation: input.operation, deliveryId: input.deliveryId }, () => assertSession(context.login)); // NEW
        }); // NEW
    } // NEW
    /** Authenticated proposal intake is internal to Exchange; the inventory IPC cannot select identity, keys or recipients. */ // NEW
    async function submitAgreement(input) { // NEW
        return access(input.garden, async context => { // NEW
            if (!context.can('manage_seed_exchange')) throw new Error('Seed-trading authority is required.'); // NEW
            assertSession(context.login); // NEW
            return context.daemon.exchangeSubmit(context.caller, { shareId: context.canvas.shareId, operationId: input.deliveryId, agreementId: input.agreementId, garden: input.garden, operation: input.operation, communityProof: input.communityProof }, () => assertSession(context.login)); // CHANGE
        }); // NEW
    } // NEW
    /** Main-process-only projection callback. Both the saved source and current authority are read afresh. */ // NEW
    async function agreementSubmission(input) { // CHANGE
        return access(input.garden, context => { // CHANGE
            if (!context.can('manage_seed_exchange')) throw new Error('Seed-trading authority is required.'); // CHANGE
            return context.daemon.exchangeSubmissionStatus(context.caller, { ...input, shareId: context.canvas.shareId }, () => assertSession(context.login)); // CHANGE
        }); // CHANGE
    } // CHANGE
    /** Withdrawal uses the same current owner and private accepted workspace as the original request. */ // CHANGE
    async function withdrawAgreementSubmission(input) { // CHANGE
        return access(input.garden, context => { // CHANGE
            if (!context.can('manage_seed_exchange')) throw new Error('Seed-trading authority is required.'); // CHANGE
            return context.daemon.workspaceAction(context.caller, { shareId: context.canvas.shareId, operationId: input.operationId, baseRevision: null, command: { kind: 'seed-request.withdraw', agreementId: input.agreementId, deliveryId: input.deliveryId } }, () => assertSession(context.login)); // CHANGE
        }); // CHANGE
    } // CHANGE
    async function projectCsa(program, at = Date.now()) { // NEW
        return access(program.garden, async context => { // NEW
            if (!context.can('manage_csa') && !context.can('publish_csa')) throw new Error('Current CSA garden authority is required.'); // NEW
            const position = context.accepted.acceptedPosition; // NEW
            const snapshot = { xml: await portableProjectXml(context.accepted.xml, path.dirname(context.canvas.path)), epoch: position?.epoch, sequence: position?.sequence, headHash: position?.hash }; // CHANGE // NEW
            return projectSavedCsa(snapshot, program, at, context.workspace.value); // CHANGE
        }); // NEW
    } // NEW
    /** Return publication choices from a committed older or current plan, never an editor draft. */ // NEW
    async function csaPreview(input) { // NEW
        return access(input.garden, async context => { // CHANGE
            assertCsaPublication(context.accepted.xml, input.year); // NEW
            if (!context.can('manage_csa') && !context.can('publish_csa')) throw new Error('Current CSA garden authority is required.'); // NEW
            const position = context.accepted.acceptedPosition; // NEW
            const source = savedCsaPlan({ xml: await portableProjectXml(context.accepted.xml, path.dirname(context.canvas.path)), epoch: position?.epoch, sequence: position?.sequence, headHash: position?.hash }, input.garden, input.year, context.workspace.value); // CHANGE // CHANGE
            return { garden: input.garden, farm:context.workspace.farm, year: source.year, sourceRevision: source.sourceRevision, sourcePosition: source.sourcePosition, capacity: Number(source.plan.csa.boxesPerWeek), start: source.plan.csa.start, end: source.plan.csa.end, recurrence: source.plan.csa.recurrence || null, pickups: source.pickups, components: source.components, warnings: source.warnings }; // CHANGE
        }); // NEW
    } // NEW
    /** Read a single accepted owner snapshot; public catalogues are separate from private stock and orders. */ // NEW
    function transferTransport(login) {
        const ref = diagramId => ({ diagramId, ownerIdentityId: login.identityId });
        return {
            read: project => access(ref(project), async ctx => {
                assertSession(login);
                if (!ctx.workspace || !ctx.user.admin || ctx.state.store.projectOwnership !== 1)
                    throw Error('Choose two unified projects you currently own.');
                return { revision: ctx.workspace.revision, transfers: ctx.workspace.value.supplies?.transfers || [] };
            }),
            write: (project, action, ticket, baseRevision) => writeWorkspace({
                garden:ref(project), baseRevision,
                operationId:ticket.id + '-' + action + '-' + crypto.createHash('sha256').update(String(baseRevision)).digest('hex').slice(0,16)
            }, { kind:'supply-transfer', action, ticket }, login)
        };
    }

    const checking = new Map();
    async function recover(ticket, login) {
        const key = JSON.stringify([login.identityId, login.generation, ticket.id]);
        if (!checking.has(key)) checking.set(key, settleTransfer(ticket, transferTransport(login), true).finally(() => checking.delete(key)));
        return checking.get(key);
    }
    // Other approved devices can finish an accepted transfer without the
    // original window. Background sync is serialized by the application.
    let nextTransferCheck = 0;
    async function resumeTransfers() {
        if (!identities.session() || Date.now() < nextTransferCheck) return;
        nextTransferCheck = Date.now() + 120000;
        const login = await session(), io = transferTransport(login);
        const projects = (await list()).inventories.filter(item => item.unified);
        if (projects.length < 2) return;
        for (const project of projects) {
            assertSession(login);
            const state = await io.read(project.diagramId).catch(() => null);
            for (const row of state?.transfers || []) {
                if (row.state !== 'pending' || !projects.some(p => p.diagramId === row.ticket.from)) continue;
                // Transient failures remain discoverable in Supplies on both restart and reconnect.
                await recover(row.ticket,login).catch(() => {});
            }
        }
    }

    async function transfer(input) {
        const login = await session(), to = input.garden.diagramId, data = input.data, from = data.from, year = input.year;
        if (!from || to === from) throw Error('Choose a different project you own.');
        const io = transferTransport(login), target = await io.read(to);
        const id = 'transfer-' + crypto.createHash('sha256').update(canonical([login.identityId,to,data.requestId || ''])).digest('hex');
        let declined = false;
        if (input.action === 'transfer.confirm') {
            if (typeof data.requestId !== 'string' || !data.requestId || data.requestId.length > 128) throw Error('Missing transfer identity.');
            const prior = target.transfers.find(t => t.id === id);
            if (prior) {
                const original = prior.ticket;
                if (original.from !== from || original.year !== year || canonical(data.lines) !== canonical(original.lines.map(({ id, quantity }) => ({ id, quantity }))))
                    throw Error('This transfer ID has different contents. Review the original transfer.');
                if (prior.state === 'received') return prior;
                if (prior.state !== 'cancelled') return recover(original,login);
                declined = true;
            }
        }
        const details = await procurementRead(input);
        const needs = transferNeeds(details.bom, details.landscape);
        const source = await access({ diagramId: from, ownerIdentityId:login.identityId }, async ctx => {
            if (!ctx.workspace || !ctx.user.admin || ctx.state.store.projectOwnership !== 1) throw Error('Choose a project you own.');
            const xml = await portableProjectXml(ctx.accepted.xml, path.dirname(ctx.canvas.path));
            return { revision:ctx.workspace.revision, offers:availableSupplies(ctx.workspace.value,xml,year,ctx.workspaceReferences) };
        });
        assertSession(login);
        // Design edits can change protected quantities without changing a stock entry.
        const reviewRevision = crypto.createHash('sha256').update(canonical([source.offers,needs])).digest('hex');
        const preview = { needs, ...source, targetRevision:details.revision, reviewRevision };
        if (input.action === 'transfer.preview') return preview;
        if (declined || details.revision !== input.baseRevision || data.sourceRevision !== source.revision ||
            data.reviewRevision !== reviewRevision)
            return { state:'review', ...preview };
        const lines = selectSupplies(source.offers, data.lines);
        const ticket = { id, from, to, year, actor:login.identityId, lines, sourceRevision:source.revision,
            targetRevision:details.revision, bill:transferBill(needs,lines) };
        const request = JSON.stringify([login.identityId,login.generation,ticket.id]);
        if (checking.has(request)) throw Error('This transfer is already being checked.');
        const result = settleTransfer(ticket,io).finally(() => checking.delete(request));
        checking.set(request,result);
        return result;
    }

    async function procurementRead(input, activity, matchingContext, supplement) {
        const result = await procurementSnapshot(input, activity, matchingContext, supplement);
        const pending = result.transfers?.filter(row => row.state === 'pending');
        if (!pending?.length) return result;
        const login = await session();
        let refreshed = false;
        for (const row of pending) {
            try { await recover(row.ticket, login); refreshed = true; }
            catch (error) { result.warnings.push('Checking transfer · ' + error.message); }
            assertSession(login);
        }
        return refreshed ? procurementSnapshot(input, activity, matchingContext, supplement) : result;
    }

    async function procurementSnapshot(input, activity, matchingContext, supplement) {
        return access(input.garden, async context => { // NEW
            if (!context.workspace) throw new Error(context.state.store.projectOwnership === 1 ? 'Only Project Owners can open Purchasing.' : 'Only the owner may open Purchasing.'); // NEW
            const year = Number(input.year); if (!Number.isInteger(year) || year < 1900 || year > 9999) throw new Error('Choose a planning year.'); // NEW
            const xml = await portableProjectXml(context.accepted.xml, path.dirname(context.canvas.path)), state = procurement.normalize(context.workspace.value.procurement); // NEW
            const facts = purchasingFacts(xml, context.workspace.value, year), shared = structuredClone(context.workspace.publicProcurement || { catalogues: [], defaults: procurement.selections() }); // CHANGE
            const farms = new Map();
            if(context.workspace.farm) for(const cat of [...state.catalogues,...shared.catalogues]) {
                if(cat.projectId===input.garden.diagramId) farms.set(cat.id,context.workspace.farm);
            }
            if (shared.defaultsAssigned === false) shared.defaults = state.defaults; // NEW: standalone setup retains its selections until project defaults are explicitly published.
            const adopted = new Map(state.adopted.map(cat => [cat.id, cat]));
            if (matchingContext) {
                matchingContext.unverified = new Set();
                for (const cat of shared.defaultsCatalogues || []) {
                    if (!adopted.has(cat.id) && !state.catalogues.some(c => c.id === cat.id)) adopted.set(cat.id, cat);
                }
            }
            const remote = [...adopted.values()].filter(cat => cat.communityId);
            for (const communityId of new Set(remote.map(row => row.communityId))) {
                try { const published = [];
                    // Resolve each adopted listing, including catalogues beyond the first directory page.
                    for(const cat of remote.filter(row=>row.communityId===communityId)) {
                        const page=await procurementCatalogues({communityId,id:cat.id});
                        published.push(...page.catalogues.filter(source => source.id === cat.id && source.owner === cat.owner && source.projectId === cat.projectId));
                        if(page.farms[cat.id]) farms.set(cat.id,page.farms[cat.id]);
                    }
                    shared.catalogues.push(...published, ...remote.filter(row => row.communityId === communityId && !published.some(source => source.id === row.id)).map(row => ({ ...row, withdrawn: true })));
                } catch (error) {
                    for (const cat of remote.filter(c => c.communityId === communityId)) matchingContext?.unverified.add(cat.id);
                    facts.warnings.push('Catalogue status could not refresh: ' + error.message);
                }
            } // NEW
            // Optional main-process projection. It runs after all native directory reads, on detached copies only.
            if (supplement) supplement(state, shared, farms);
            const core = globalThis.TrellisSeedMatchingCore;
            let seedRows = [];
            try {
                const workspace = context.workspace.value, names = {};
                for (const entry of facts.materials.filter(m => m.section === 'plants')) {
                    const parent = facts.materials.find(m => m.ref === entry.ref && !m.varietyRef);
                    names[core.key(entry)] = [parent?.name, entry.varietyRef ? entry.name : ''].filter(Boolean).join(' · ') || entry.name;
                }
                const privateState = activity || (readSeedTrades && (Object.keys(workspace.seeds?.receipts || {}).length || facts.requirements.some(r => r.section === 'seeds') || workspace.plans?.[year]?.crops?.length) ? await readSeedTrades(context.login, input.garden.diagramId) : {});
                assertSession(context.login);
                if (privateState.incomplete) {
                    if (matchingContext) matchingContext.seedIssue = 'Check incoming seed agreements before buying.';
                    facts.warnings.push('Some seed agreements are unavailable. Check incoming seeds before purchasing.');
                }
                seedRows = core.annual({ workspace, year, references: context.workspaceReferences, names, requirements: facts.requirements,
                    earlier: facts.earlierSeeds, future: facts.futureSeeds, deliveries: privateState.deliveries, incomplete: facts.warnings.length > 0 });
                core.purchasing(seedRows, facts.requirements, context.state.store.projectOwnership === 1);
                for (const r of seedRows) if (r.entered) facts.stock[JSON.stringify(['seeds', r.cropRef, r.varietyRef])] = r.free;
            } catch (error) {
                assertSession(context.login);
                if (matchingContext) matchingContext.seedIssue = 'Refresh seed sourcing before buying.';
                facts.warnings.push('Seed sourcing is incomplete. ' + error.message);
            }
            const delivery = { farms, preferences: await receivingFor(identities,library,context.login,input.garden.diagramId) };
            if (matchingContext) Object.assign(matchingContext, delivery);
            const bom = procurement.bom(state, facts.requirements, [...shared.catalogues, ...(shared.defaultsCatalogues || [])], facts.stock, shared.defaults, delivery);
            core.applyOrders(seedRows, bom);
            if (context.state.store.projectOwnership === 1) {
                const book = supplyBook(context.workspace.value);
                facts.landscape = materialNeeds(book,facts.features,year);
                facts.materialOrders = book.orders;
                facts.stockHistory = book.history.slice(-50);
                facts.transfers = book.transfers;
            }
            return { owner: context.workspace.owner, ...(context.state.store.projectOwnership === 1 ? { projectOwnership: 1 } : {}), revision: context.workspace.revision, state, ...facts, shared, farm:context.workspace.farm, bom, seedRows, needs: input.garden.gardenId ? householdNeeds(xml, context.workspace.value, input.garden, year) : [] };
        }); // NEW
    } // NEW
    async function procurementCatalogues(input) { // NEW
        if (!communities) throw new Error('Community discovery is unavailable.'); // NEW
        const login = await session(), directory = await communities.exchangeDirectory({ communityId: input.communityId, ...(input.id ? { listingIds: [input.id] } : { cursor: input.cursor || null }) }); assertSession(login); // NEW
        return { farms:Object.fromEntries(directory.listings.filter(row=>row.type==='catalogue').map(row=>[row.id,farmFor(directory.facts||directory,row.garden?.diagramId)])), catalogues: directory.listings.filter(row => row.type === 'catalogue').map(row => procurement.catalogue({ ...row.catalogue, communityId: input.communityId })), next: directory.next || null }; // CHANGE // CHANGE
    } // NEW
    /** Resolve adopted publications and order drafts in main rather than trusting renderer-supplied product snapshots. */ // NEW
    async function procurementCommand(input) { // NEW
        if (['transfer.preview','transfer.confirm'].includes(input.action)) return transfer(input);
        if (input.action === 'material.quote') {
            const snapshot = await procurementRead(input);
            const row = snapshot.landscape?.find(m => m.ref === input.data.ref);
            if (!row || row.issue) throw Error('Review the selected material.');
            return orderSuggestion(row.needed,row.unit,input.data.product);
        }
        if (input.action?.startsWith('material.')) return writeWorkspace(input,
            { kind:'materials', action:input.action, data: { ...input.data, year:input.year } });
        if (input.action === 'orders.match') return matching.createDrafts(input);
        let data = structuredClone(input.data || {}); // NEW
        if (input.action === 'order.update') {
            delete data.fulfillment;
            if (data.quantity !== undefined) {
                // A pack edit may cross the free-shipping threshold. Reprice
                // from the current terms, keeping the original selected method.
                const delivery = {}, snapshot = await procurementRead(input, undefined, delivery);
                const order = snapshot.state.orders.find(row => row.id === data.id);
                if (order?.fulfillment) {
                    const subtotal = order.lines.reduce((sum, line) => sum + line.product.price *
                        (line.id === data.lineId ? procurement.number(data.quantity, 'pack count', true) : line.quantity), 0);
                    const farm = delivery.farms.get(order.lines[0].catalogueId);
                    if (!farm || order.fulfillment.revision !== farm.revision) throw Error('Supplier terms changed. Review the order again.');
                    data.fulfillment = F.price(farm, order.fulfillment.method, subtotal, order.currency, order.fulfillment.country);
                }
            }
        }
        if (input.action === 'catalogue.select') { // NEW
            const current = await procurementRead(input), selected = Object.values(procurement.selections(data.selections)).flat(), all = procurement.availableCatalogues(current.state, current.shared.catalogues); // NEW
            if (data.gardenKey && !current.gardens.some(row => row.key === data.gardenKey)) throw new Error('Choose an owned garden for catalogue overrides.'); // NEW
            if (selected.some(id => !all.some(row => row.id === id))) throw new Error('Adopt the catalogue before selecting it.'); // NEW
            if (all.some(row => selected.includes(row.id) && !current.state.catalogues.some(own => own.id === row.id) && !current.state.adopted.some(own => own.id === row.id) && data.revisions?.[row.id] !== row.revision)) throw new Error('The catalogue changed. Review its current version before selecting it.'); // NEW
            data.adoptions = all.filter(row => selected.includes(row.id) && !current.state.catalogues.some(own => own.id === row.id)); // NEW
        } // NEW
        if (input.action === 'catalogue.adopt') { // NEW
            const current = await procurementRead(input); // CHANGE
            if (current.state.adopted.some(row => row.id === data.id && row.revision === data.revision)) return { state: 'accepted', existing: true }; // NEW: an exact version retry does not follow a newer publication.
            const sources = input.communityId ? (await procurementCatalogues({ ...input, id: data.id })).catalogues : current.shared.catalogues; // NEW
            const selected = sources.find(row => row.id === data.id && row.revision === data.revision); if (!selected) throw new Error('The published catalogue changed. Refresh and review its current version.'); data = { catalogue: selected }; // CHANGE
        } // NEW
        if (input.action === 'order.create') { // NEW
            const current = await procurementRead(input); // CHANGE
            if (!Array.isArray(data.purchaseIds) || !data.purchaseIds.length || new Set(data.purchaseIds).size !== data.purchaseIds.length) throw new Error('Choose distinct supplier purchase lines.'); // NEW
            const existing = current.state.orders.find(order => order.id === data.id); // NEW
            if (existing) { const expected = existing.lines.map(line => procurement.purchaseId(existing.supplier, existing.currency, line.product,existing.project)).sort(); if (existing.baseRevision !== input.baseRevision || JSON.stringify(expected) !== JSON.stringify([...data.purchaseIds].sort())) throw new Error('Order identity was reused with different contents.'); return { state: 'accepted', existing: true, id: existing.id }; } // NEW
            if (current.revision !== input.baseRevision) throw new Error('Purchasing changed. Refresh and review the current BOM.'); // NEW
            const rows = current.bom.purchases.filter(row => data.purchaseIds.includes(row.id)); // CHANGE
            if (rows.length !== data.purchaseIds.length) throw new Error('Some purchase lines changed. Refresh and review the current BOM.'); // NEW
            if (!rows.length || new Set(rows.map(row => JSON.stringify([row.project,row.supplier,row.currency]))).size !== 1) throw new Error('Choose resolved purchase lines from one supplier and currency.'); // NEW
            const selected = rows[0].methods?.find(row=>row.method===data.fulfillment?.method && row.currency);
            if (rows[0].project && current.bom.purchases.some(r=>r.project===rows[0].project && r.supplier===rows[0].supplier && r.currency===rows[0].currency && !rows.includes(r))) throw Error('Review the complete supplier order.');
            const terms = selected && (({level,reason,...quote})=>quote)(selected);
            if (rows[0].methods && !terms || canonical(terms||null)!==canonical(data.fulfillment||null)) throw Error('Review current supplier delivery options and charges.');
            data = { ...(terms?{fulfillment:terms}:{}), ...(rows[0].project ? {project:rows[0].project}:{}), id: input.data.id, baseRevision: input.baseRevision, supplier: rows[0].supplier, currency: rows[0].currency, lines: rows.map((row, index) => ({ id: 'line-' + index, catalogueId: row.catalogueId, product: row.product, section: row.section, quantity: row.packs, allocations: row.allocations.map(({ key, gardenKey, quantity }) => ({ key, gardenKey, quantity })) })) }; // CHANGE
        } // NEW
        return writeWorkspace(input, { kind: 'procurement', action: input.action, data }); // NEW
    } // NEW
    /** Only an accepted publisher-owned catalogue can become a signed community advertisement. */ // NEW
    async function procurementPublish(input) { // NEW
        const current = await procurementRead(input), catalogue = current.state.catalogues.find(row => row.id === input.id); // NEW
        if (!catalogue || catalogue.owner !== current.owner.ownerIdentityId) throw new Error('Only the catalogue publisher may share or withdraw it.'); // NEW
        const login = await session(), directory = await communities.exchangeDirectory({ communityId: input.communityId, listingIds: [catalogue.id] }); assertSession(login); // NEW
        const prior = directory.listings.find(row => row.id === catalogue.id && row.type === 'catalogue'); // NEW
        const withdrawn = catalogue.withdrawn || catalogue.scope !== 'community'; // NEW
        if (withdrawn && !prior) return { state: 'accepted', unpublished: true }; // NEW
        const published = withdrawn ? { ...prior.catalogue, withdrawn: true, revision: catalogue.revision } : { ...catalogue, communityId: input.communityId }; // CHANGE: withdrawal never exposes products edited after returning to project-only scope.
        return communities.publishExchange({ communityId: input.communityId, operationId: input.operationId || 'catalogue-' + crypto.createHash('sha256').update(JSON.stringify([catalogue.id, published])).digest('hex'), advertisement: { id: catalogue.id, type: 'catalogue', garden: input.garden, listing: { id: catalogue.id, communityId: input.communityId, garden: input.garden, owner: login.identityId, name: catalogue.name, catalogue: published } } }); // NEW
    } // NEW
    async function matchingProfile(projectId, year) {
        const login = await session();
        if (!Number.isInteger(year) || year < 1900 || year > 9999) throw new Error('Choose a planning year.');
        return access({ diagramId: projectId, ownerIdentityId: login.identityId }, async context => {
            assertSession(login);
            if (!context.cell) throw new Error('Choose a project with your own garden.');
            const page = context.state.document.pages.find(row => row.doc === context.cell.node.ownerDocument);
            const garden = { pageId: page?.container?.getAttribute('id') || '', gardenId: context.cell.id };
            return householdProfile(await portableProjectXml(context.accepted.xml, path.dirname(context.canvas.path)), context.workspace.value, garden, year);
        });
    }
    return { list, read, resumeTransfers, transferSeeds, saveSeeds, approveEquipment, saveEquipment, savePlan, procurementRead, procurementMatches: matching.procurementMatches, procurementCommand, procurementCatalogues, procurementPublish, access, exchangeCommand, privateRoutes, privateRequest, activityRow, submitAgreement, agreementSubmission, withdrawAgreementSubmission, projectCsa, csaPreview, matchingProfile };
} // NEW
