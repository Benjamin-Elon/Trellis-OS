/** Accepted planting and irrigation facts adapted to purchasing without opening or editing a canvas. */ // NEW
import '../../drawio/src/main/webapp/js/trellis-spatial.js'; // NEW: use the same physical scale as the editor.
import '../../drawio/src/main/webapp/js/trellis-irrigation-core.js';
import { designFeatures } from './trellis-supplies.js';
import { permissionSnapshot } from './trellis-permission-policy.js'; // NEW
import { inspectDiagram } from './trellis-share-protocol.js'; // CHANGE
import { referenceCore as R } from './trellis-reference-database.js'; // NEW
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Procurement_Core.js'; // NEW
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Planner_Core.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-project-license.js'; // NEW
const P = globalThis.TrellisProcurementCore, S = globalThis.TrellisSeedsCore; // NEW
const parse = (value, fallback) => value ? JSON.parse(value) : fallback; // NEW
const complete = cell => !!cell.attributes.completed || cell.attributes.workflow_state === 'DONE'; // NEW
/** Ownership is resolved through parents; page-qualified keys prevent cross-page collisions. */ // NEW
export function purchasingFacts(xml, workspace, year) { // NEW
    const policy = permissionSnapshot(inspectDiagram(xml)), cells = policy.cells; // CHANGE
    const owner = policy.store.users.find(row => row.portableIdentityId === workspace.scope.ownerIdentityId); // CHANGE
    const gardens = Object.values(cells).filter(cell => (cell.attributes.garden_module === '1' || cell.attributes.trellis_garden_module === '1') && (workspace.scope.projectOwnership === 1 || (!owner ? cell.attributes.trellis_owner_user_id === workspace.scope.ownerIdentityId : cell.attributes.trellis_owner_user_id === owner.id))); // NEW
    const gardenSet = new Set(gardens.map(cell => cell.key)), requirements = [], stock = {}, starterTasks = [], warnings = [], materials = new Map(), earlierStock = {}; // CHANGE
    const earlierSeeds = {}, futureSeeds = {}, installations = [];
    const unified = workspace.scope.projectOwnership === 1;
    const otherRequirements = [], planted = new Map(), assignedTools = new Set();
    const addPlant = (ref, n) => planted.set(P.stockKey(ref), (planted.get(P.stockKey(ref)) || 0) + n);
    if (unified && year) for (const cell of Object.values(cells)) {
        if (complete(cell) || !cell.attributes.task_equipment_ids) continue;
        const raw = cell.attributes.task_equipment_ids;
        let ids;
        try { ids = raw.trim().startsWith('[') ? JSON.parse(raw) : raw.split(','); }
        catch { ids = null; }
        if (Array.isArray(ids)) for (const id of ids) assignedTools.add(String(id).trim());
        else {
            warnings.push('Review the equipment assigned to ' + (cell.attributes.title || cell.id) + '.');
            for (const item of workspace.equipment.items) assignedTools.add(item.id);
        }
    }
    const gardenOf = cell => { const seen = new Set(); while (cell && !seen.has(cell.key)) { if (gardenSet.has(cell.key)) return cell; seen.add(cell.key); cell = cells[cell.parent]; } return null; }; // NEW
    for (const garden of gardens) { // NEW
        const name = garden.attributes.garden_name || garden.attributes.label || garden.id, stored = parse(garden.attributes.trellis_references_json, null), refs = stored?.version === 2 ? R.resolveReference(stored) : stored; // CHANGE
        if (refs) for (const [entity, revision] of Object.entries(refs.manifests[refs.current].heads)) { // NEW
            const binding = refs.bindings[entity], row = refs.revisions[revision]; if (row.retired || !['Plants', 'PlantVarieties'].includes(binding?.table)) continue; // NEW
            const cropRef = binding.table === 'Plants' ? entity : row.data.plant_id?.$ref; if (!cropRef) continue; // NEW
            materials.set(entity, { ref: cropRef, varietyRef: binding.table === 'PlantVarieties' ? entity : '', name: row.data.plant_name || row.data.variety_name || row.data.name || entity, section: 'plants' }); // NEW
        } // NEW
        const children = Object.values(cells).filter(cell => gardenOf(cell)?.key === garden.key); // NEW
        for (const cell of children.filter(row => row.attributes.plant_id && Number(row.attributes.plant_count) > 0)) { // NEW
            const fields = cell.attributes, type = P.material(fields.method_id || 'direct_sow.field'); // NEW
            const needDate = (type === 'starters' ? fields.transplant_date : fields.indoor_start) || fields.sow_date || ''; // NEW
            const tasks = children.filter(row => String(row.attributes.linkedTo || '').split(',').map(id => id.trim()).includes(cell.id)); // NEW
            let reference; // NEW
            try { reference = S.portable({ plantId: fields.plant_id, varietyId: fields.variety_id }, refs); } // NEW
            catch (error) { warnings.push(name + ': ' + error.message); continue; } // NEW
            if (unified && type === 'starters') {
                const matching = (workspace.plans[needDate.slice(0,4)]?.crops || []).filter(c =>
                    c.cropRef === reference.cropRef && (c.varietyRef || '') === reference.varietyRef && P.material(c.method || c.methodId) === 'starters');
                const variant = fields.trellis_stock_variant || (matching.length === 1 && matching[0].variant);
                if (variant) reference.variant = variant;
            }
            for (const task of tasks.filter(row => row.attributes.task_type_id === 'transplanting')) if (type === 'starters') starterTasks.push({ id: JSON.stringify([garden.key, cell.id, task.attributes.scheduler_task_key || task.id]), ...reference, quantity: P.number(Number(fields.plant_count), 'plant count', true), completed: complete(task) }); // NEW
            const consuming = type === 'starters' ? ['transplanting'] : ['direct_sowing', 'seedling_starting']; // NEW
            const completed = tasks.some(task => consuming.includes(task.attributes.task_type_id) && complete(task));
            const perennial = fields.is_perennial === '1' || fields.perennial === '1' ||
                fields.life_cycle?.trim().toLowerCase() === 'perennial' || !!fields.lifespan_start;
            if (unified && year && perennial && !needDate && !completed && !tasks.length)
                warnings.push(name + ' · Review the planting history of ' + (fields.plant_name || cell.id) + ' before ordering.');
            const established = perennial && !tasks.some(task => consuming.includes(task.attributes.task_type_id)) &&
                !!needDate && Number(needDate.slice(0,4)) < Number(year);
            if (unified && year && type === 'starters' && (completed || established)) {
                if (Number(needDate.slice(0,4)) === Number(year) || (perennial && Number(needDate.slice(0,4)) <= Number(year)))
                    addPlant(reference, Number(fields.plant_count));
                continue;
            }
            if (completed) continue; // NEW
            const stage = value => String(value || 'mature').toLowerCase().trim().replace(/[^a-z0-9]+/g,'_');
            const crops = workspace.plans[needDate.slice(0, 4)]?.crops || [];
            const crop = crops.find(row => stage(row.growthStageKey) === stage(fields.growth_stage_key) && (row.cropRef ?
                row.cropRef === reference.cropRef && (row.varietyRef || '') === reference.varietyRef :
                String(row.plantId) === fields.plant_id && String(row.varietyId || '') === (fields.variety_id || '')));
            const germRate = Number(crop?.germRate || 1), quantity = type === 'seeds' ? Math.ceil(Number(fields.plant_count) / germRate) : Number(fields.plant_count); // NEW
            const req = { id: JSON.stringify([garden.key, cell.id, type || 'unresolved']), gardenKey: garden.key, garden: name, section: type || 'starters', ref: reference.cropRef, varietyRef: reference.varietyRef, name: [fields.plant_name || fields.plant_id, fields.variety_name].filter(Boolean).join(' · '), quantity, unit: type === 'seeds' ? 'seed' : 'plant', needDate, issue: type ? '' : 'Resolve propagation material for ' + fields.method_id }; // NEW
            if (reference.variant) req.variant = reference.variant;
            if (unified && year && type && Number(needDate.slice(0, 4)) !== Number(year)) otherRequirements.push(req);
            if (type === 'seeds' && Number(needDate.slice(0, 4)) !== Number(year)) {
                const bucket = Number(needDate.slice(0, 4)) > Number(year) ? futureSeeds : earlierSeeds;
                bucket[P.stockKey(req)] = (bucket[P.stockKey(req)] || 0) + quantity;
            }
            if (Number(needDate.slice(0, 4)) === Number(year)) requirements.push(req); // CHANGE
            else if (type && Number(needDate.slice(0, 4)) > 0 && Number(needDate.slice(0, 4)) < Number(year)) earlierStock[P.resource(req)] = (earlierStock[P.resource(req)] || 0) + quantity; // NEW: pending earlier plantings retain first claim on the same physical stock pool.
        } // NEW
        const irrigation = P.irrigationFacts({ ...garden, name }, children, refs);
        for (const item of irrigation.materials) materials.set(item.ref, item);
        requirements.push(...irrigation.requirements);
        installations.push(...irrigation.installations);
        warnings.push(...irrigation.warnings);
    }
    if (unified && year) {
        const targets = new Map();
        for (const crop of workspace.plans[year]?.crops || []) {
            const method = P.material(crop.method || crop.methodId);
            if (method !== 'starters') continue;
            let ref;
            try { ref = S.portable(crop, gardens.map(g => parse(g.attributes.trellis_references_json, null))); }
            catch (error) { warnings.push(error.message); continue; }
            const variant = crop.variant || '', id = P.stockKey({ ...ref, variant });
            const total = Math.ceil(Number(crop.plantsReq || 0));
            if (!(total > 0)) continue;
            const name = crop.name || crop.plantName || crop.plant || materials.get(ref.varietyRef || ref.cropRef)?.name || ref.cropRef;
            targets.set(id, { id:'annual-starters-' + id, section:'starters', unit:'plant', ref:ref.cropRef, varietyRef:ref.varietyRef,
                variant, name, gardenKey:'project', garden:'Published Year Plan', quantity:total + (targets.get(id)?.quantity || 0) });
        }
        for (const [id, row] of targets) {
            const scheduled = requirements.filter(r => r.section === 'starters' && P.stockKey(r) === id).reduce((n,r) => n + r.quantity,0);
            row.quantity -= (planted.get(id) || 0) + scheduled;
            if (row.quantity > 0) requirements.push(row);
        }
    }
    const procurement = P.normalize(workspace.procurement), seedStock = S.normalize(workspace.seeds); // NEW
    for (const item of procurement.irrigation.items) {
        const key = P.resource({ section: 'irrigation', ref: item.ref });
        stock[key] = Math.max(0, item.quantity);
        if (item.quantity < 0) warnings.push(item.name + ' · Installed quantity exceeds stock by ' + -item.quantity + ' ' + item.unit + '. Review the remaining stock.');
    }
    for (const row of requirements) if (row.section !== 'irrigation') { // NEW
        const ledger = row.section === 'seeds' ? seedStock.items.find(item => S.key(item) === P.stockKey(row)) : procurement.starters.items.find(item => item.id === P.stockKey(row)); // NEW
        if (ledger && ledger.stockEntered !== false) { // CHANGE
            const held = row.section === 'seeds' ? S.availability(seedStock).find(item => S.key(item) === P.stockKey(row))?.reserved || 0 : 0; // CHANGE
            stock[P.resource(row)] = Math.max(0, (row.section === 'seeds' ? ledger.seeds : ledger.plants) - held - (earlierStock[P.resource(row)] || 0)); // CHANGE
        } // NEW
    } // NEW
    return { ...(unified && year ? { features:designFeatures(cells), assignedTools:[...assignedTools], otherRequirements } : {}),
        earlierSeeds, futureSeeds, requirements, stock, onHand: P.balances({ seeds: seedStock, procurement }), starterTasks, installations, warnings, materials: [...materials.values()], gardens: gardens.map(row => ({ key: row.key, pageId: row.pageId, gardenId: row.id, name: row.attributes.garden_name || row.attributes.label || row.id })) }; // CHANGE
} // NEW
/** Household shortfalls remain private read-only projections; commercial targets are never rewritten. */ // NEW
export function householdNeeds(xml, workspace, garden, year) {
    return householdProfile(xml, workspace, garden, year).needs;
}

export function householdProfile(xml, workspace, garden, year) {
    const parsed = inspectDiagram(xml), nodes = new Map(), pageFor = entry => parsed.document.pages.find(page => page.doc === entry.node.ownerDocument)?.container?.getAttribute('id') || ''; // NEW
    for (const entry of parsed.cells) { const key = JSON.stringify([pageFor(entry), entry.id]); nodes.set(key, { id: key, children: [], getAttribute: name => entry.node.getAttribute(name) }); } // NEW
    for (const entry of parsed.cells) { const node = nodes.get(JSON.stringify([pageFor(entry), entry.id])); node.parent = nodes.get(JSON.stringify([pageFor(entry), entry.parentId])); node.parent?.children.push(node); } // NEW
    const module = nodes.get(JSON.stringify([garden.pageId || '', garden.gardenId])); // NEW
    const empty = reason => ({ year, reason, needs: [], weeks: [], crops: [] });
    if (!module || !workspace.plans[String(year)]) return empty('Save a Year Planner plan for this household and year to see matches.');
    const plan = workspace.plans[String(year)];
    if (plan.selfSufficiency?.enabled === false) return empty('Enable Self Sufficiency in the Year Planner to see matches.');
    const owner = module.getAttribute('trellis_owner_user_id'), gardens = [...nodes.values()].filter(node => (workspace.scope.projectOwnership === 1 || node.getAttribute('trellis_owner_user_id') === owner) && (node.getAttribute('garden_module') === '1' || node.getAttribute('trellis_garden_module') === '1')); // NEW
    const license = globalThis.TrellisProjectLicense, policy = license.fromCells(parsed.cells, cell => cell.node); // NEW
    const core = globalThis.TrellisPlannerCore.create({ model: { getChildCount: cell => cell.children.length, getChildAt: (cell, index) => cell.children[index] }, gardenModules: () => gardens, getCellAttr: (cell, key, fallback = '') => cell.getAttribute(key) ?? fallback, commercialEnabled: selectedYear => license.enabled(policy, Number(selectedYear)) }); // CHANGE: household suggestions obey the same trusted commercial-mode policy as Year Planner.
    const result = core.PlanRuntimeService.recalculate(module, Number(year), structuredClone(workspace.plans[String(year)])), needs = []; // NEW
    const weeks = result.weekStarts.map(start => {
        const from = start.iso;
        const until = new Date(from + 'T12:00:00Z');
        until.setUTCDate(until.getUTCDate() + 6);
        return { from, to: until.toISOString().slice(0, 10) };
    });
    const crops = [];
    for (const crop of result.plan.crops) {
        const series = result.weekly.perCrop.get(String(crop.id));
        if (!series?.selfTarget?.some(value => value > 0)) continue;
        const lines = [...result.weekly.perSelfLine.values()].filter(line => line.cropId === String(crop.id));
        const prices = weeks.map(({ from, to }, index) => {
            const quantity = series.selfShort[index];
            if (quantity > 0 && crop.cropRef) needs.push({ cropRef: crop.cropRef, from, to, quantity });
            const missing = lines.filter(line => line.short[index] > 0);
            if (!quantity || !missing.length || missing.some(line => !Number.isFinite(line.unitPrice))) return null;
            return missing.reduce((sum, line) => sum + line.short[index] * line.unitPrice / line.kgPerUnit, 0) / quantity;
        });
        crops.push({ cropRef: crop.cropRef, name: crop.plant || crop.plantName || crop.cropRef || String(crop.id),
            kgPerPlant: Number(crop.kgPerPlant) || null, shelfLifeDays: Number(crop.shelfLifeDays) || 0,
            target: series.selfTarget, harvest: series.selfUsableSupply, short: series.selfShort, prices });
    }
    const skipped = result.weekly.perSelfLine.size < (plan.selfSufficiency?.lines?.length || 0);
    if (!crops.length) return empty(skipped
        ? 'Check missing crops, dates, quantities and package conversions in your personal-use targets.'
        : 'Add personal-use targets to your saved Year Planner plan to see matches.');
    return { year, weeks, crops, needs, incomplete: skipped || crops.some(row => !row.cropRef) };
} // NEW

