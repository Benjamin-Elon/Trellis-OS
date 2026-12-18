/** Accepted planting and irrigation facts adapted to purchasing without opening or editing a canvas. */ // NEW
import '../../drawio/src/main/webapp/js/trellis-spatial.js'; // NEW: use the same physical scale as the editor.
import { permissionSnapshot } from './trellis-permission-policy.js'; // NEW
import { inspectDiagram, digest, canonical } from './trellis-share-protocol.js'; // CHANGE
import { referenceCore as R } from './trellis-reference-database.js'; // NEW
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Procurement_Core.js'; // NEW
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Planner_Core.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-project-license.js'; // NEW
const P = globalThis.TrellisProcurementCore, S = globalThis.TrellisSeedsCore; // NEW
const parse = (value, fallback) => value ? JSON.parse(value) : fallback; // NEW
const complete = cell => !!cell.attributes.completed || cell.attributes.workflow_state === 'DONE'; // NEW
const irrigationReference = part => 'irrigation:' + digest(canonical({ category: part.category || '', connectors: part.connectors || {}, specs: part.specs || {} })); // NEW: garden-local part IDs cannot imply compatibility across independent catalogues.
/** Ownership is resolved through parents; page-qualified keys prevent cross-page collisions. */ // NEW
export function purchasingFacts(xml, workspace, year) { // NEW
    const policy = permissionSnapshot(inspectDiagram(xml)), cells = policy.cells; // CHANGE
    const owner = policy.store.users.find(row => row.portableIdentityId === workspace.scope.ownerIdentityId); // CHANGE
    const gardens = Object.values(cells).filter(cell => (cell.attributes.garden_module === '1' || cell.attributes.trellis_garden_module === '1') && (!owner ? cell.attributes.trellis_owner_user_id === workspace.scope.ownerIdentityId : cell.attributes.trellis_owner_user_id === owner.id)); // NEW
    const gardenSet = new Set(gardens.map(cell => cell.key)), requirements = [], stock = {}, starterTasks = [], warnings = [], materials = new Map(), earlierStock = {}; // CHANGE
    const earlierSeeds = {}, futureSeeds = {};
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
            for (const task of tasks.filter(row => row.attributes.task_type_id === 'transplanting')) if (type === 'starters') starterTasks.push({ id: JSON.stringify([garden.key, cell.id, task.attributes.scheduler_task_key || task.id]), ...reference, quantity: P.number(Number(fields.plant_count), 'plant count', true), completed: complete(task) }); // NEW
            const consuming = type === 'starters' ? ['transplanting'] : ['direct_sowing', 'seedling_starting']; // NEW
            if (tasks.some(task => consuming.includes(task.attributes.task_type_id) && complete(task))) continue; // NEW
            const stage = value => String(value || 'mature').toLowerCase().trim().replace(/[^a-z0-9]+/g,'_');
            const crops = workspace.plans[needDate.slice(0, 4)]?.crops || [];
            const crop = crops.find(row => stage(row.growthStageKey) === stage(fields.growth_stage_key) && (row.cropRef ?
                row.cropRef === reference.cropRef && (row.varietyRef || '') === reference.varietyRef :
                String(row.plantId) === fields.plant_id && String(row.varietyId || '') === (fields.variety_id || '')));
            const germRate = Number(crop?.germRate || 1), quantity = type === 'seeds' ? Math.ceil(Number(fields.plant_count) / germRate) : Number(fields.plant_count); // NEW
            const req = { id: JSON.stringify([garden.key, cell.id, type || 'unresolved']), gardenKey: garden.key, garden: name, section: type || 'starters', ref: reference.cropRef, varietyRef: reference.varietyRef, name: [fields.plant_name || fields.plant_id, fields.variety_name].filter(Boolean).join(' · '), quantity, unit: type === 'seeds' ? 'seed' : 'plant', needDate, issue: type ? '' : 'Resolve propagation material for ' + fields.method_id }; // NEW
            if (type === 'seeds' && Number(needDate.slice(0, 4)) !== Number(year)) {
                const bucket = Number(needDate.slice(0, 4)) > Number(year) ? futureSeeds : earlierSeeds;
                bucket[P.stockKey(req)] = (bucket[P.stockKey(req)] || 0) + quantity;
            }
            if (Number(needDate.slice(0, 4)) === Number(year)) requirements.push(req); // CHANGE
            else if (type && Number(needDate.slice(0, 4)) > 0 && Number(needDate.slice(0, 4)) < Number(year)) earlierStock[P.resource(req)] = (earlierStock[P.resource(req)] || 0) + quantity; // NEW: pending earlier plantings retain first claim on the same physical stock pool.
        } // NEW
        const catalog = refs ? R.mergeOperational(refs, 'irrigation_catalog_json', parse(garden.attributes.irrigation_catalog_json, { items: [] })) : { items: [] }; // NEW
        const rows = new Map(), linear = part => ['pipe_tubing', 'drip_tape', 'dripline'].includes(part.category), parts = new Map((catalog?.items || []).map(part => [part.id, part])); // NEW
        for (const part of parts.values()) materials.set(irrigationReference(part), { ref: irrigationReference(part), varietyRef: '', name: part.name, section: 'irrigation' }); // CHANGE
        const archivedStock = parse(garden.attributes.trellis_reference_operations_json, {}).irrigation_catalog_json || {}; // NEW
        const add = (partId, quantity, unit, issue = '', consumer = null) => { // CHANGE
            let part = parts.get(partId); // CHANGE
            const pin = consumer?.attributes[R.PIN]; // NEW
            if (pin) { try { part = R.catalog(refs, 'irrigation_catalog_json', pin)?.items.find(row => row.id === partId) || part; } catch (_) { issue ||= 'Review the pinned irrigation definition'; } } // NEW
            if (!part) { warnings.push(name + ': irrigation part ' + partId + ' needs an accepted catalogue definition.'); return; } // NEW
            const ref = irrigationReference(part), current = parts.get(partId); materials.set(ref, { ref, varietyRef: '', name: part.name, section: 'irrigation' }); // NEW
            const metres = linear(part), amount = metres && unit === 'ft' ? quantity * 0.3048 : quantity; // NEW
            const rowKey = JSON.stringify([partId, ref]), row = rows.get(rowKey) || { id: JSON.stringify([garden.key, 'irrigation', partId, ref]), gardenKey: garden.key, garden: name, section: 'irrigation', ref, varietyRef: '', name: part.name, quantity: 0, unit: metres ? 'm' : 'each', stockKey: JSON.stringify([garden.key, 'irrigation', partId, ref]), issue: '' }; // CHANGE
            row.quantity += P.number(amount, 'irrigation quantity'); row.issue ||= issue; rows.set(rowKey, row); // CHANGE
            const balance = current && irrigationReference(current) === ref ? current : !current ? archivedStock[partId] : null; // NEW
            if (balance && balance.stockState !== 'unknown' && Object.hasOwn(balance, 'stockQuantity')) stock[row.stockKey] = Math.max(0, Number(balance.stockQuantity) || 0) * (metres ? 0.3048 : 1); // CHANGE
        }; // NEW
        const addRecipe = (recipe, consumer) => { // NEW
            if (recipe.resolvedBomParts?.length) for (const row of recipe.resolvedBomParts) add(row.partId, Number(row.quantity), row.unit === 'm' ? 'm' : 'each', '', consumer); // NEW
            else { for (const row of recipe.requiredParts || []) add(row.partId, Number(row.quantityMeters), 'm', '', consumer); for (const partId of recipe.partIds || []) add(partId, 1, 'each', '', consumer); } // NEW
        }; // NEW
        const planned = value => value !== 'completed', assemblies = children.filter(cell => cell.attributes.irrigation_assembly === '1' && cell.attributes.irrigation_assembly_type === 'bed'); // NEW
        for (const cell of children) if ((cell.attributes.irrigation_endpoint === '1' || cell.attributes.irrigation_component === '1') && planned(cell.attributes.irrigation_part_state) && cell.attributes.irrigation_catalog_part_id) add(cell.attributes.irrigation_catalog_part_id, 1, 'each', '', cell); // CHANGE
        for (const assembly of assemblies) { // NEW
            const stored = assembly.attributes.irrigation_bed_template_json || children.find(cell => cell.parent === assembly.key && cell.attributes.irrigation_bed_layout === '1')?.attributes.irrigation_bed_template_json, recipe = parse(stored, null); // NEW
            if (!recipe || !planned(recipe.partState || assembly.attributes.irrigation_part_state)) continue; // NEW
            addRecipe(recipe, assembly); // CHANGE
        } // NEW
        const paths = parse(garden.attributes.irrigation_paths_json, { paths: [] }), segments = (Array.isArray(paths) ? paths : paths.paths || []).flatMap(row => row.pipeSegments || []); // NEW
        if (!assemblies.length && !children.some(cell => cell.attributes.irrigation_component === '1' || cell.attributes.irrigation_endpoint === '1' || cell.attributes.irrigation_pipe_edge === '1')) { // NEW: match the existing irrigation BOM's legacy-path fallback without counting modern components twice.
            for (const path of Array.isArray(paths) ? paths : paths.paths || []) { // NEW
                (path.partIds || []).forEach((id, index) => { if (planned(path.partStates?.[index])) add(id, 1, 'each'); }); // NEW
                if (path.pipeSegments?.length) path.pipeSegments.forEach((segment, index) => { if (planned(segment.partState || path.pipePartStates?.[index])) add(segment.pipePartId, Number(segment.lengthFt) || 0, 'ft', Number.isFinite(segment.lengthFt) ? '' : 'Open irrigation BOM to review the saved route length'); }); // NEW
                else (path.pipePartIds || (path.pipePartId ? [path.pipePartId] : [])).forEach((id, index) => { if (planned(path.pipePartStates?.[index])) add(id, 0, 'm', 'Open irrigation BOM to review the saved route length'); }); // NEW
                if (path.bedTemplate && planned(path.bedTemplate.partState)) addRecipe(path.bedTemplate, null); // NEW
            } // NEW
        } // NEW
        for (const cell of children.filter(cell => cell.attributes.irrigation_pipe_edge === '1' && planned(cell.attributes.irrigation_part_state))) { // NEW
            const segment = segments.find(row => row.edgeId === cell.id), points = cell.geometry?.children?.filter(node => node.name === 'mxPoint') || []; // NEW
            let metres = Number.isFinite(segment?.lengthFt) ? segment.lengthFt * 0.3048 : null; // NEW
            if (metres === null) { // NEW
                const source = points.find(node => node.attributes.as === 'sourcePoint'), target = points.find(node => node.attributes.as === 'targetPoint'), bends = cell.geometry?.children?.find(node => node.name === 'Array' && node.attributes.as === 'points')?.children || []; // NEW
                if (source && target) { // NEW
                    const route = [source, ...bends, target].map(node => node.attributes); // NEW
                    metres = route.slice(1).reduce((sum, point, index) => sum + Math.hypot(Number(point.x) - Number(route[index].x), Number(point.y) - Number(route[index].y)), 0) * globalThis.TrellisSpatial.metresPerUnit; // CHANGE
                } // NEW
            } // NEW
            add(cell.attributes.irrigation_pipe_part_id, metres || 0, 'm', metres === null ? 'Open irrigation BOM to review the saved route length' : '', cell); // CHANGE
        } // NEW
        requirements.push(...rows.values()); // NEW
    } // NEW
    const procurement = P.normalize(workspace.procurement), seedStock = S.normalize(workspace.seeds); // NEW
    for (const row of requirements) if (row.section !== 'irrigation') { // NEW
        const ledger = row.section === 'seeds' ? seedStock.items.find(item => S.key(item) === P.stockKey(row)) : procurement.starters.items.find(item => item.id === P.stockKey(row)); // NEW
        if (ledger && ledger.stockEntered !== false) { // CHANGE
            const held = row.section === 'seeds' ? S.availability(seedStock).find(item => S.key(item) === P.stockKey(row))?.reserved || 0 : 0; // CHANGE
            stock[P.resource(row)] = Math.max(0, (row.section === 'seeds' ? ledger.seeds : ledger.plants) - held - (earlierStock[P.resource(row)] || 0)); // CHANGE
        } // NEW
    } // NEW
    return { earlierSeeds, futureSeeds, requirements, stock, starterTasks, warnings, materials: [...materials.values()], gardens: gardens.map(row => ({ key: row.key, pageId: row.pageId, gardenId: row.id, name: row.attributes.garden_name || row.attributes.label || row.id })) }; // CHANGE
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
    const owner = module.getAttribute('trellis_owner_user_id'), gardens = [...nodes.values()].filter(node => node.getAttribute('trellis_owner_user_id') === owner && (node.getAttribute('garden_module') === '1' || node.getAttribute('trellis_garden_module') === '1')); // NEW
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

