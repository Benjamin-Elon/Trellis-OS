/** Authenticated garden inventory access through the existing collaboration facade. */ // NEW
import crypto from 'node:crypto'; // NEW
import path from 'node:path'; // NEW
import { projectReference, portableProjectXml } from './trellis-reference-snapshots.js'; // NEW
import { referenceCore } from './trellis-reference-database.js'; // NEW
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Seeds_Core.js'; // NEW
import { hasCanvasAccess, inspectDiagram } from './trellis-share-protocol.js'; // NEW
import { readBounded, LIMITS } from './trellis-input-policy.js'; // NEW
import { permissionSnapshot, permissions } from './trellis-permission-policy.js'; // NEW
import { projectSavedCsa, savedCsaPlan, assertCsaPublication } from './trellis-csa-projection.js'; // CHANGE
const seeds = globalThis.TrellisSeedsCore; // NEW
export function createInventoryService({ identities, library }) { // NEW
    async function session() { await identities.requireSession(); const value = identities.session(); if (!value) throw new Error('Log in to manage inventories.'); return { ...value }; } // NEW
    function assertSession(login) { const current = identities.session(); if (current?.identityId !== login.identityId || current.generation !== login.generation) throw new Error('Your identity changed. Reopen Inventories.'); } // NEW
    async function access(ref, operation) { // NEW
        const login = await session(); // NEW
        if (!ref || typeof ref.diagramId !== 'string' || typeof ref.gardenId !== 'string' && ref.ownerIdentityId !== login.identityId || ref.ownerIdentityId !== undefined && ref.ownerIdentityId !== login.identityId || typeof (ref.pageId || '') !== 'string') throw new Error('Choose your project-owner inventory or an owned garden.'); // CHANGE // NEW
        const located = await library.communitySource(login.identityId, ref.diagramId); // NEW
        if (!located) throw new Error('The garden project is not in your library.'); // NEW
        const canvases = await located.daemon.listCanvases(), canvas = canvases.find(row => row.shareId === located.entry.shareId && row.available); // NEW
        if (!canvas) throw new Error('Download this garden before editing its inventory.'); // NEW
        const caller = 'inventory:' + crypto.randomUUID(); // NEW
        located.daemon.setContext(caller, { diagramPath: canvas.path, diagramId: ref.diagramId, userId: located.entry.workerId }); // NEW
        try { // NEW
            const ownerWorkspace = await located.daemon.workspaceAction(caller, { shareId: canvas.shareId }, () => assertSession(login)); // CHANGE
            const accepted = { xml: ownerWorkspace.sourceXml, acceptedPosition: ownerWorkspace.acceptedPosition }; // CHANGE: the private account and its planting facts are one accepted snapshot.
            if (typeof accepted.xml !== 'string') throw new Error('The accepted garden state is unavailable.'); // NEW
            const state = inspectDiagram(accepted.xml), page = state.document.pages.find(page => (page.container?.getAttribute('id') || '') === (ref.pageId || '')); // NEW
            const workspaceTarget = !ref.gardenId && ref.ownerIdentityId === login.identityId; // CHANGE
            const matches = state.cells.filter(cell => (workspaceTarget ? cell.node.getAttribute('trellis_owner_user_id') === located.entry.workerId : cell.node.ownerDocument === page?.doc && cell.id === ref.gardenId) && (cell.node.getAttribute('garden_module') === '1' || cell.node.getAttribute('trellis_garden_module') === '1')); // CHANGE // NEW
            if (!workspaceTarget && matches.length !== 1) throw new Error('The garden is missing or ambiguous.'); // CHANGE: accounts remain manageable after their last physical garden is removed. // NEW
            const user = state.store.users?.find(row => row.id === located.entry.workerId && row.portableIdentityId === login.identityId && !row.disabled); // NEW
            if (!user) throw new Error('Active garden membership is required.'); // NEW
            const snapshot = permissionSnapshot(state), key = JSON.stringify([ref.pageId || '', ref.gardenId]); // NEW
            const can = action => workspaceTarget ? action === 'manage_inventory' : permissions.authorize(snapshot, user.id, action, key, Date.now()).allowed; // CHANGE // NEW
            if (!hasCanvasAccess(state, user.id)) throw new Error('Garden access denied.'); // NEW
            const context = { login, user, state, cell: matches[0], can, ref, accepted, canvas, daemon: located.daemon, caller }; // NEW
            const referenceRaw = matches[0]?.node.getAttribute(referenceCore.ATTR), folder = path.dirname(canvas.path); // CHANGE
            context.references = referenceRaw ? await projectReference(referenceRaw, folder) : null; // CHANGE
            if (can('manage_inventory')) { // CHANGE
                const references = new Set(state.cells.filter(cell => cell.node.getAttribute('trellis_owner_user_id') === user.id && (cell.node.getAttribute('garden_module') === '1' || cell.node.getAttribute('trellis_garden_module') === '1')).map(cell => cell.node.getAttribute(referenceCore.ATTR)).filter(Boolean)); // CHANGE
                context.workspaceReferences = await Promise.all([...references].map(raw => raw === referenceRaw ? context.references : projectReference(raw, folder))); // CHANGE
            } // CHANGE // CHANGE: read-only inventory consumers receive the same verified definitions as the editor.
            assertSession(login); // NEW
            if (can('manage_inventory')) context.workspace = ownerWorkspace; // CHANGE: only the selected garden's owner can open its private account.
            const result = await operation(context); // NEW
            assertSession(login); // NEW // NEW
            return result; // NEW
        } finally { located.daemon.forgetContext(caller); } // NEW
    } // NEW
    function seedState(context) { if (!context.workspace) throw new Error('Only the owner may read the shared inventory.'); return seeds.normalize(context.workspace.value.seeds); } // NEW
    async function list() { // NEW
        const login = await session(), projects = await library.list(), gardens = [], inventories = [], errors = [...(projects.errors || [])], authorityProjects = [], catalogComplete = errors.length === 0; // CHANGE
        for (const entry of projects.gardens) { // CHANGE: distinguish unknown authority from a confirmed absence of rights.
            const authority = { diagramId: entry.diagramId, complete: false }; authorityProjects.push(authority); // NEW
            if (!entry.available || !entry.path) continue; // NEW
            try { // NEW
                const state = inspectDiagram(await readBounded(entry.path, LIMITS.diagram)), user = state.store.users?.find(row => row.id === entry.workerId && row.portableIdentityId === login.identityId && !row.disabled); // NEW
                authority.complete = true; // NEW
                if (!user || !hasCanvasAccess(state, user.id)) continue; // NEW
                inventories.push({ diagramId: entry.diagramId, ownerIdentityId: login.identityId, name: entry.name + ' / My inventory' }); // CHANGE: inventory ownership is independent of whether a garden still exists.
                const policy = permissionSnapshot(state); // NEW
                for (const cell of state.cells.filter(cell => cell.node.getAttribute('garden_module') === '1' || cell.node.getAttribute('trellis_garden_module') === '1')) { // NEW
                    const pageId = state.document.pages.find(page => page.doc === cell.node.ownerDocument)?.container?.getAttribute('id') || ''; // NEW
                    const key = JSON.stringify([pageId, cell.id]); // CHANGE
                    const can = action => permissions.authorize(policy, user.id, action, key, Date.now()).allowed; // NEW: each business guide consumes its own native permission decision.
                    gardens.push({ diagramId: entry.diagramId, pageId, gardenId: cell.id, name: entry.name + ' / ' + (cell.node.getAttribute('garden_name') || cell.node.getAttribute('label') || cell.id), selfCreated: cell.node.getAttribute('createdByUserId') === user.id && cell.node.getAttribute('trellis_owner_user_id') === user.id, canTrade: can('manage_seed_exchange'), canManageCsa: can('manage_csa'), canPublishCsa: can('publish_csa') }); // CHANGE: no private inventory content enters the summary.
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
            return { garden: input.garden, owner: context.workspace.owner, revision: context.workspace.revision, drafts: context.workspace.value.drafts, seeds: inventory, ...protection, // CHANGE: unknown plan protection never becomes freely available stock.
                equipment, // CHANGE
                taskTypes: context.references ? referenceCore.mergeOperational(context.references, 'task_type_registry_json', context.workspace.value.taskTypes) : context.workspace.value.taskTypes, // CHANGE
                capabilities: context.references ? referenceCore.mergeOperational(context.references, 'equipment_capability_registry_json', context.workspace.value.capabilities) : context.workspace.value.capabilities, // CHANGE
                references: context.references, workspaceReferences: context.workspaceReferences, plans, // CHANGE
                canEdit: context.can('manage_inventory'), canTrade: context.can('manage_seed_exchange'), canManageCsa: context.can('manage_csa'), canPublishCsa: context.can('publish_csa') }; // NEW
        }); // NEW
    } // NEW
    /** Exact command identity depends on the reviewed base, so a lost IPC reply cannot become a second stock edit. */ // CHANGE
    async function writeWorkspace(input, command) { // CHANGE
        if (!Object.hasOwn(input, 'baseRevision')) throw new Error('Reopen the owner workspace before saving.'); // CHANGE
        return access(input.garden, async context => { // CHANGE
            if (!context.can('manage_inventory')) throw new Error('Only the owner may manage the shared workspace.'); // CHANGE
            const operationId = input.operationId || 'workspace-edit-' + crypto.createHash('sha256').update(referenceCore.canonical({ owner: context.workspace.owner, baseRevision: input.baseRevision, command })).digest('hex'); // CHANGE
            return context.daemon.workspaceAction(context.caller, { shareId: context.canvas.shareId, command, baseRevision: input.baseRevision, operationId }, () => assertSession(context.login)); // CHANGE
        }); // CHANGE
    } // CHANGE
    function saveSeeds(input) { return writeWorkspace(input, { kind: 'seeds.save', items: input.items }); } // CHANGE
    function saveEquipment(input) { // CHANGE
        if (!input.catalogs || Object.keys(input.catalogs).some(key => !['equipment_inventory_json', 'task_type_registry_json', 'equipment_capability_registry_json'].includes(key))) throw new Error('Unsupported equipment catalog.'); // CHANGE
        return writeWorkspace(input, { kind: 'equipment.save', definitionGarden: input.garden, equipment: input.catalogs.equipment_inventory_json, ...(input.catalogs.task_type_registry_json ? { taskTypes: input.catalogs.task_type_registry_json } : {}), ...(input.catalogs.equipment_capability_registry_json ? { capabilities: input.catalogs.equipment_capability_registry_json } : {}) }); // CHANGE
    } // CHANGE
    function savePlan(input) { // CHANGE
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
                const content = value => { if (!value) return null; const { communityProof, ...rest } = value; return referenceCore.canonical(command.kind === 'approve' ? rest : value); }; // CHANGE
                if (!original || content(original) !== content(command)) throw new Error('Inventory operation ID was reused with different contents.'); // CHANGE
                if (outcome.state === 'accepted') return outcome; // CHANGE
                command = original; // CHANGE: an interrupted submission retains its original signature and discovery evidence.
            } // CHANGE
            assertSession(context.login); // NEW
            return context.daemon.workspaceAction(context.caller, { shareId: context.canvas.shareId, operationId: input.operationId, baseRevision: null, ...(input.seedRequest ? { seedRequest: input.seedRequest } : {}), command: { kind: 'inventory', inventory: command } }, () => assertSession(context.login)); // CHANGE: local stock rules accept a private project-owner transaction.
        }); // NEW
    } // NEW
    /** Existing agreement routing and member requests require current accepted source authority, independently of community membership. */ // NEW
    async function privateRoutes(input) { // NEW
        return access(input.garden, context => { if (!context.can('manage_seed_exchange')) throw new Error('Seed-trading authority is required.'); return context.daemon.exchangeRoutes(context.caller, { shareId: context.canvas.shareId, garden: input.garden, agreementId: input.agreementId }, () => assertSession(context.login)); }); // NEW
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
            return { garden: input.garden, year: source.year, sourceRevision: source.sourceRevision, sourcePosition: source.sourcePosition, capacity: Number(source.plan.csa.boxesPerWeek), start: source.plan.csa.start, end: source.plan.csa.end, recurrence: source.plan.csa.recurrence || null, pickups: source.pickups, components: source.components, warnings: source.warnings }; // CHANGE
        }); // NEW
    } // NEW
    return { list, read, saveSeeds, saveEquipment, savePlan, access, exchangeCommand, privateRoutes, privateRequest, activityRow, submitAgreement, agreementSubmission, withdrawAgreementSubmission, projectCsa, csaPreview }; // CHANGE
} // NEW
