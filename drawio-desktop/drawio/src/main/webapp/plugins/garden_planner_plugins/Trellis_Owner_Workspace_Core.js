/** Project-owner accounting. Persistence, authentication and encryption belong to the existing accepted-state owner. */ // CHANGE
(function (root) { // CHANGE
    'use strict'; // CHANGE
    const VERSION = 3, LOCAL_OWNER = 'standalone-owner'; // CHANGE: purchasing extends the private account; version 2 is read through an explicit migration.
    const copy = value => JSON.parse(JSON.stringify(value)); // CHANGE
    const fail = message => { throw new Error(message); }; // CHANGE
    const seeds = () => root.TrellisSeedsCore || fail('Seed accounting is unavailable.'); // CHANGE
    const identity = value => typeof value === 'string' && value.length > 0 && value.length <= 256 && !/[\u0000-\u001f]/.test(value); // CHANGE
    /** A location is deliberately absent: two pages never create two accounts for the same owner. */ // CHANGE
    function scope(value) {
        if (value?.projectOwnership === 1 && identity(value.projectId) && Object.keys(value).length === 2)
            return { projectId: value.projectId, projectOwnership: 1 }; // CHANGE
        if (!value || Object.keys(value).some(key => !['projectId', 'ownerIdentityId'].includes(key)) || !identity(value.projectId) || !identity(value.ownerIdentityId)) fail('Choose a project and verified owner.'); // CHANGE
        return { projectId: value.projectId, ownerIdentityId: value.ownerIdentityId }; // CHANGE
    } // CHANGE
    function key(value) { const selected = scope(value); return JSON.stringify(selected.projectOwnership ? [selected.projectId] : [selected.projectId, selected.ownerIdentityId]); } // CHANGE
    function catalog(value) { // CHANGE
        if (!value) return { version: 1, items: [] }; // CHANGE
        if (!Array.isArray(value.items) || value.items.some(item => !item || typeof item !== 'object' || Array.isArray(item))) fail('Invalid owner equipment catalog.'); // CHANGE
        const ids = value.items.map(item => item.id); // CHANGE
        if (ids.some(id => !identity(id)) || new Set(ids).size !== ids.length) fail('Equipment definitions need distinct stable identities.'); // CHANGE
        return copy(value); // CHANGE
    } // CHANGE
    function years(value) { // CHANGE
        if (value === undefined) return {}; // CHANGE
        if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(year => !/^[1-9]\d{3}$/.test(year) || !value[year] || typeof value[year] !== 'object' || Array.isArray(value[year]))) fail('Invalid owner annual plans.'); // CHANGE
        return copy(value); // CHANGE
    } // CHANGE
    function empty(selected) { // CHANGE
        return { version: VERSION, scope: scope(selected), seeds: { ...seeds().normalize(null), initialized: true }, equipment: catalog(), taskTypes: catalog(), capabilities: catalog(), plans: {}, drafts: {}, procurement: root.TrellisProcurementCore.empty() }; // CHANGE
    } // CHANGE
    function normalize(value, selected) { // CHANGE
        if (typeof value === 'string') value = JSON.parse(value); // CHANGE
        if (!value) return empty(selected); // CHANGE
        if (![2, VERSION].includes(value.version) || key(value.scope) !== key(selected || value.scope) || Object.keys(value).some(name => !['version', 'scope', 'seeds', 'equipment', 'taskTypes', 'capabilities', 'plans', 'drafts', 'historyRoot', 'procurement', 'supplies'].includes(name))) fail('Unsupported owner workspace. Create a new-format project.'); // CHANGE
        if (value.version === 2 && value.procurement !== undefined) fail('Purchasing requires a version 3 owner workspace.'); // NEW
        const result = { version: VERSION, scope: scope(value.scope), seeds: seeds().normalize(value.seeds), equipment: catalog(value.equipment), taskTypes: catalog(value.taskTypes), capabilities: catalog(value.capabilities), plans: years(value.plans), drafts: years(value.drafts), procurement: root.TrellisProcurementCore.normalize(value.procurement) }; // CHANGE
        if (value.supplies !== undefined) {
            const book = value.supplies;
            if (!result.scope.projectOwnership || book?.version !== 1 ||
                ['materials', 'requirements', 'orders', 'history', 'transfers'].some(k => !Array.isArray(book[k])) ||
                !book.usage || Array.isArray(book.usage) || typeof book.usage !== 'object') fail('Unsupported project supplies. Update Trellis before editing.');
            result.supplies = copy(book);
        }
        if (value.historyRoot !== undefined) { if (value.historyRoot !== null && !/^[a-f0-9]{64}$/.test(value.historyRoot)) fail('Invalid owner history root.'); result.historyRoot = value.historyRoot; } // CHANGE
        return result; // CHANGE
    } // CHANGE
    /** Garden-qualified IDs remain readable by older workspaces. Within one account
     * a move preserves the page, planting ID and logical scheduler task. */
    function sowingIdentity(id) {
        if (typeof id !== 'string' || !id.startsWith('[')) return id;
        try {
            const [garden, task] = JSON.parse(id);
            const [page, gardenId] = JSON.parse(garden);
            if (typeof page === 'string' && gardenId && typeof task === 'string') return JSON.stringify(['sowing', page, task]);
        } catch { /* Opaque IDs from older records are matched exactly. */ }
        return id;
    }
    function alignUsage(usage, tasks) {
        const byIdentity = new Map(Object.keys(usage).map(id => [sowingIdentity(id), id]));
        for (const task of tasks) {
            if (usage[task.id]) continue;
            const oldId = byIdentity.get(sowingIdentity(task.id));
            if (oldId && usage[oldId]) {
                usage[task.id] = { ...usage[oldId], id: task.id, gardenKey: task.gardenKey };
                delete usage[oldId];
            }
        }
        return usage;
    } // CHANGE
    function sowings(cells, gardenKeys, workspace) { // CHANGE
        const result = [], selected = { ...cells }; // CHANGE
        for (const gardenKey of gardenKeys) { // CHANGE
            if (!cells[gardenKey]) fail('An owner garden is missing.'); // CHANGE
            selected[gardenKey] = { ...cells[gardenKey], attributes: { ...cells[gardenKey].attributes, plan_year_json: JSON.stringify(workspace.plans) } }; // CHANGE
            for (const task of seeds().sowings(selected, gardenKey)) result.push({ ...task, id: JSON.stringify([gardenKey, task.id]), gardenKey }); // CHANGE
        } // CHANGE
        return result; // CHANGE
    } // CHANGE
    /** Equipment records keep the accepted IDs from every owner garden, plus its shared operational settings. */ // CHANGE
    function equipmentView(workspace, references) { // CHANGE
        const core = root.TrellisReferenceCore, catalog = workspace.equipment; // CHANGE
        if (!core || !references?.length) return copy(catalog); // CHANGE
        const definitions = new Map(); // CHANGE
        for (const reference of references) { // CHANGE
            const store = reference.version === 2 ? core.resolveReference(reference) : reference; // CHANGE
            for (const row of core.catalog(store, 'equipment_inventory_json')?.items || []) { // CHANGE
                const prior = definitions.get(row.id); // CHANGE
                if (prior && core.canonical(prior) !== core.canonical(row)) definitions.set(row.id, null); // CHANGE: conflicting accepted definitions require explicit reconciliation.
                else if (!definitions.has(row.id)) definitions.set(row.id, row); // CHANGE
            } // CHANGE
        } // CHANGE
        return { ...copy(catalog), items: catalog.items.map(row => definitions.get(row.id) ? { ...copy(definitions.get(row.id)), ...core.operationalOverlay('equipment_inventory_json', { items: [row] }).items[0] } : copy(row)) }; // CHANGE
    } // CHANGE
    /** Resolve numeric editor IDs in the garden that supplied the plan, then retain portable identities. */ // CHANGE
    function planDefinitions(plan, references, workspaceReferences = references) { // CHANGE
        const result = copy(plan); // CHANGE
        result.crops = (result.crops || []).map(crop => ({ ...crop, ...seeds().portable(crop, references) })); // CHANGE
        seeds().validateDefinitions(result.crops, workspaceReferences); // CHANGE
        return result; // CHANGE
    } // CHANGE
    /** Stock management cannot rewrite usage, reservations or receipts; those have typed accepted commands. */ // CHANGE
    function edit(previous, command, references, actorScope) { // CHANGE
        const next = normalize(previous); // CHANGE
        if (!command || Object.keys(command).some(name => !['kind', 'items', 'year', 'plan', 'equipment', 'taskTypes', 'capabilities', 'value', 'action', 'data'].includes(name))) fail('Unsupported owner workspace edit.'); // CHANGE
        if (command.kind === 'workspace.import') {
            if (command.value?.supplies) fail('Supply history cannot be imported into another project.');
            return normalize(command.value, previous.scope);
        } // CHANGE: accepted orchestration permits this only for the first private account head.
        if (command.kind === 'procurement') { // NEW: only typed actions can change purchasing records or starter balances.
            const P = root.TrellisProcurementCore;
            if (['order.receive', 'order.correctReceipt', 'stock.set'].includes(command.action)) P.applyStock(next, command, references);
            else next.procurement = P.edit(next.procurement, command, next.scope.projectOwnership ? actorScope : next.scope);
            seeds().validateDefinitions(next.procurement.starters.items, references); // NEW
        } else if (command.kind === 'seeds.save') { seeds().validateDefinitions(command.items, references); next.seeds = seeds().normalize({ ...next.seeds, items: command.items.map(item => ({ ...item, stockEntered: true })) }); } // CHANGE: an explicit stock save distinguishes entered zero from an automatic placeholder.
        else if (command.kind === 'seeds.allocate') next.seeds = seeds().allocate(next.seeds, next.plans, references, command.year, command.data);
        else if (command.kind === 'equipment.save') { next.equipment = catalog(command.equipment); if (command.taskTypes) next.taskTypes = catalog(command.taskTypes); if (command.capabilities) next.capabilities = catalog(command.capabilities); } // CHANGE
        else if (['plan.publish', 'plan.draft', 'plan.discard', 'plan.remove'].includes(command.kind)) { // CHANGE
            const year = String(command.year); if (!/^[1-9]\d{3}$/.test(year)) fail('Choose a valid plan year.'); // CHANGE
            if (command.kind === 'plan.discard') delete next.drafts[year]; // CHANGE
            else if (command.kind === 'plan.remove') delete next.plans[year]; // CHANGE
            else { // CHANGE
                if (!command.plan || Number(command.plan.year) !== Number(year)) fail('The annual plan year changed.'); // CHANGE
                if (command.kind === 'plan.publish') { next.plans[year] = copy(command.plan); delete next.drafts[year]; } // CHANGE
                else next.drafts[year] = { plan: copy(command.plan), updatedAt: new Date(0).toISOString() }; // CHANGE: accepted orchestration supplies display time without changing logical command contents.
            } // CHANGE
        } else fail('Unsupported owner workspace edit.'); // CHANGE
        return next; // CHANGE
    } // CHANGE
    /** Planting effects and protection run once for the owner's combined published demand. */ // CHANGE
    function derive(previous, proposed, tasks, references) { // CHANGE
        const next = normalize(proposed, previous.scope); // CHANGE
        const prior = { ...previous.seeds, usage: alignUsage({ ...previous.seeds.usage }, tasks) };
        alignUsage(next.seeds.usage, tasks);
        next.seeds = seeds().prepare(prior, next.seeds, tasks, { plans: next.plans, references }); // CHANGE
        return next; // CHANGE
    } // CHANGE
    function hasAssets(value) { // CHANGE
        const current = normalize(value); // CHANGE
        return current.procurement.starters.items.some(item => item.plants !== 0) || current.procurement.irrigation.items.some(item => item.quantity !== 0) || current.procurement.orders.some(order => order.status === 'ordered') || current.seeds.items.some(item => item.seeds !== 0) || current.equipment.items.some(item => !['wishlist', 'wish'].includes(String(item.status || 'owned'))) || Object.values(current.seeds.receipts).some(row => row.kind === 'agreement-authorization') || Object.values(current.seeds.reservations).some(row => ['reserved', 'paused', 'handed-over'].includes(row.status)); // CHANGE
    } // CHANGE
    root.TrellisOwnerWorkspaceCore = { VERSION, LOCAL_OWNER, scope, key, empty, normalize, sowings, sowingIdentity, alignUsage, equipmentView, planDefinitions, edit, derive, hasAssets }; // CHANGE
})(typeof globalThis !== 'undefined' ? globalThis : window); // CHANGE
