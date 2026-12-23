/** Trusted expected-harvest projections use the editor's shared planner, never renderer allocation arrays. */ // NEW
import { canonical, digest, inspectDiagram } from './trellis-share-protocol.js'; // NEW
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Allocation_Core.js'; // NEW
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Seeds_Core.js'; // CHANGE
import '../../drawio/src/main/webapp/js/trellis-spatial.js';
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Planner_Core.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-project-license.js'; // NEW

const allocation = globalThis.TrellisAllocationCore; // NEW
const requireThat = (condition, message) => { if (!condition) throw new Error(message); }; // NEW
const finite = value => typeof value === 'number' && Number.isFinite(value) && value >= 0; // NEW

/** Publication uses accepted project policy; existing fulfilment deliberately keeps its retained calculations. */ // NEW
export function assertCsaPublication(xml, year) { // NEW
    const policy = globalThis.TrellisProjectLicense, parsed = inspectDiagram(xml), record = policy.fromCells(parsed.cells, cell => cell.node); // NEW
    requireThat(policy.enabled(record, year), 'Commercial CSA publication is disabled for this year. Ask a project administrator to enable Commercial in Project Settings.'); // NEW
} // NEW

/** Adapt verified, accepted cells to the planner's read-only model contract without loading the editor. */ // NEW
function acceptedModel(parsed, garden, ownerIdentityId) { // CHANGE
    const pageIds = new Map(parsed.document.pages.map(page => [page.doc, page.container?.getAttribute('id') || ''])), key = (pageId, id) => JSON.stringify([pageId, id]); // CHANGE
    const cells = new Map(parsed.cells.map(cell => [key(pageIds.get(cell.node.ownerDocument), cell.id), { id: key(pageIds.get(cell.node.ownerDocument), cell.id), children: [], getAttribute: name => cell.node.getAttribute(name) }])); // CHANGE
    for (const entry of parsed.cells) { const pageId = pageIds.get(entry.node.ownerDocument), cell = cells.get(key(pageId, entry.id)); cell.parent = cells.get(key(pageId, entry.parentId)); cell.parent?.children.push(cell); } // CHANGE
    const module = cells.get(key(garden.pageId || '', garden.gardenId)); // CHANGE
    requireThat(module && (module.getAttribute('garden_module') === '1' || module.getAttribute('trellis_garden_module') === '1'), 'The source garden no longer exists.'); // CHANGE
    const owner = parsed.store.users?.find(user => user.id === module.getAttribute('trellis_owner_user_id')); // CHANGE
    const shared = parsed.store.projectOwnership === 1;
    if (!shared && ownerIdentityId) requireThat(owner?.portableIdentityId === ownerIdentityId, 'The saved plan belongs to another owner.'); // CHANGE
    const gardens = shared || ownerIdentityId ? [...cells.values()].filter(cell => (cell.getAttribute('garden_module') === '1' || cell.getAttribute('trellis_garden_module') === '1') && (shared || cell.getAttribute('trellis_owner_user_id') === owner.id)) : [module]; // CHANGE
    return { module, gardens, model: { getChildCount: cell => cell.children.length, getChildAt: (cell, index) => cell.children[index] } }; // CHANGE
} // CHANGE

/** Each stable pickup carries the recipe for its original scheduled date. */ // CHANGE
function plannedPickups(csa, dates, components) { // CHANGE
    return dates.map(date => { // CHANGE
        const recipe = new Map(); // CHANGE
        for (const { cropKey, qty, unit, ...rule } of components) { // CHANGE
            if (!allocation.componentOccurs(date, rule, csa.start, csa.end)) continue; // CHANGE
            const key = canonical([cropKey, unit]), total = (recipe.get(key)?.qty || 0) + qty; // CHANGE
            requireThat(Number.isFinite(total), 'The saved CSA basket quantity must be finite.'); // CHANGE
            recipe.set(key, { cropKey, qty: total, unit }); // CHANGE
        } // CHANGE
        return { id: 'pickup-' + date, plannedDate: date, recipe: [...recipe.values()] }; // CHANGE
    }); // CHANGE
} // CHANGE

/** Read only the committed year map. A draft, open editor, or the current calendar year never selects the source. */ // NEW
export function savedCsaPlan(snapshot, garden, year, workspace = null) { // CHANGE // NEW
    requireThat(snapshot && typeof snapshot.xml === 'string' && typeof snapshot.epoch === 'string' && Number.isSafeInteger(snapshot.sequence) && snapshot.sequence >= 0 && /^[a-f0-9]{64}$/.test(snapshot.headHash), 'A verified accepted source revision is required.'); // NEW
    requireThat(garden && typeof garden.diagramId === 'string' && typeof garden.gardenId === 'string' && Number.isSafeInteger(year) && year >= 1900 && year <= 9999, 'Choose a garden and saved source-plan year.'); // NEW
    const parsed = inspectDiagram(snapshot.xml), { module, gardens, model } = acceptedModel(parsed, garden, workspace?.scope.ownerIdentityId); // CHANGE // NEW
    const stored = (workspace ? workspace.plans : JSON.parse(module.getAttribute('plan_year_json') || '{}'))[String(year)]; // CHANGE // NEW
    requireThat(stored && typeof stored === 'object' && !Array.isArray(stored), 'Save a valid yearly plan before publishing its CSA.'); // NEW
    const core = globalThis.TrellisPlannerCore.create({ model, gardenModules: () => gardens, getCellAttr: (cell, name, fallback = '') => cell?.getAttribute(name) ?? fallback }); // NEW
    const plan = core.PlanSchema.serializeForPersistence(core.PlanSchema.normalizeForRuntime(structuredClone(stored), year)); // NEW
    requireThat(plan.csa?.enabled === true && plan.csa.components?.length > 0 && Number(plan.csa.boxesPerWeek) > 0, 'Enable CSA and save its basket components and capacity in the yearly plan.'); // NEW
    requireThat(plan.crops.length > 0 && new Set(plan.crops.map(crop => String(crop.id))).size === plan.crops.length, 'The saved plan needs distinct crop identities.'); // NEW
    const pickupDates = Object.hasOwn(plan.csa, 'recurrence') ? allocation.planPickupDates(plan) : null; // CHANGE: absence retains the saved legacy weekly meaning.
    const runtime = core.PlanRuntimeService.recalculate(module, year, plan); // NEW
    const components = plan.csa.components.map(component => { // NEW
        const crop = plan.crops.find(crop => crop.id === component.cropId), kg = crop && core.PlanMath.resolveUnitToKgPerUnit(crop, component.unit); // NEW
        requireThat(crop && Number.isFinite(kg) && kg > 0 && Number(component.qty) > 0, 'A saved CSA component has an unresolved crop, unit, or quantity.'); // NEW
        const plantUnit = crop.packages.find(pkg => String(pkg.unit).trim().toLowerCase() === String(component.unit).trim().toLowerCase()); // NEW
        const unit = ['plant', 'plants'].includes(plantUnit?.baseType) ? 'plant' : 'kg'; // NEW
        const qty = Number(component.qty) * (unit === 'plant' ? Number(plantUnit.baseQty) : kg); // NEW
        return { cropKey: String(crop.id), qty, unit, ...(component.start ? { start: component.start } : {}), ...(component.end ? { end: component.end } : {}), everyNWeeks: Math.max(1, Math.trunc(Number(component.everyNWeeks) || 1)) }; // NEW
    }); // NEW
    const position = { epoch: snapshot.epoch, sequence: snapshot.sequence, hash: snapshot.headHash }; // NEW
    const sourceRevision = digest(canonical({ owner: workspace?.scope || garden, year, position, plan: stored, references: gardens.map(cell => [cell.id, cell.getAttribute('trellis_references_json') || null]) })); // NEW
    const pickups = plannedPickups(plan.csa, pickupDates || allocation.pickupDates(plan.csa.start, plan.csa.end, { frequency: 'weekly', weekday: plan.weekStartDow ?? 1 }), components); // CHANGE // CHANGE
    return { ...runtime, core, components, pickupDates, pickups, sourceRevision, sourcePosition: position }; // CHANGE
} // NEW

/** Frozen allocations consume their original week's share before any replacement pickup can use it. */ // NEW
function remainingWeeklySupply(source, program, at, heldSupply = []) { // CHANGE // NEW
    const today = allocation.dayAt(at, program.timeZone), remaining = new Map(); // NEW
    for (const crop of source.plan.crops) { // NEW
        const values = source.weekly.perCrop.get(crop.id)?.csaUsableSupply || source.weekStarts.map(() => 0); // NEW
        requireThat(values.every(finite), 'The saved planner produced an invalid CSA allocation.'); // NEW
        remaining.set(String(crop.id), [...values]); // NEW
    } // NEW
    const fixed = { ...Object.fromEntries(Object.entries(program.distributions || {}).filter(([day]) => day < today)), ...(program.completed || {}) }; // NEW
    for (const [day, pickup] of Object.entries(fixed)) { // NEW
        const index = source.core.PlanMath.weekIndexForDate(source.weekStarts, day); if (index < 0) continue; // NEW
        for (const item of pickup.items || []) { // NEW
            const crop = source.plan.crops.find(crop => String(crop.id) === item.cropKey), supply = remaining.get(item.cropKey); // NEW
            if (!crop || !supply) continue; // NEW: removed crops retain their frozen pickup history without creating future supply.
            const quantity = (item.allocations || []).reduce((sum, row) => { requireThat(finite(row.allocated), 'Invalid frozen pickup allocation.'); return sum + row.allocated; }, 0); // NEW
            const kg = quantity * (item.unit === 'plant' ? Number(crop.kgPerPlant) : 1); // NEW
            requireThat(Number.isFinite(kg) && kg >= 0, 'The frozen pickup unit cannot be resolved.'); // NEW
            supply[index] = Math.max(0, supply[index] - kg); // NEW
        } // NEW
    } // NEW
    for (const held of heldSupply) { // NEW
        requireThat(typeof held.cropKey === 'string' && finite(held.kg) && /^\d{4}-\d{2}-\d{2}$/.test(held.date), 'Invalid accepted CSA consumption.'); // NEW
        const index = source.core.PlanMath.weekIndexForDate(source.weekStarts, held.date), supply = remaining.get(held.cropKey); // NEW
        if (supply && index >= 0) supply[index] = Math.max(0, supply[index] - held.kg); // NEW
    } // NEW
    return { remaining, fixed }; // NEW
} // NEW

/** Program terms choose presentation units; they cannot create expected yield or override saved channel priorities. */ // NEW
export function projectSavedCsa(snapshot, program, at = Date.now(), workspace = null, acceptedSchedule = {}) { // CHANGE // CHANGE // NEW
    const source = savedCsaPlan(snapshot, program.garden, program.year, workspace), today = allocation.dayAt(at, program.timeZone); // NEW
    const { remaining, fixed } = remainingWeeklySupply(source, program, at, acceptedSchedule.heldSupply), dates = (acceptedSchedule.pickupDates || source.pickupDates || allocation.programDates(program)).filter(day => day >= today && !fixed[day]); // CHANGE
    const groups = new Map(), units = new Map(); // NEW
    for (const terms of [program, ...(program.termChanges || []).map(change => allocation.programAt(program, change.effectiveDate))]) for (const component of terms.components || []) { // NEW
        requireThat(typeof component.cropKey === 'string' && ['kg', 'plant'].includes(component.unit), 'Choose a crop identity and base unit.'); // CHANGE
        const unitsForCrop = units.get(component.cropKey) || new Set(); unitsForCrop.add(component.unit); units.set(component.cropKey, unitsForCrop); // NEW
    } // NEW
    requireThat([...units.values()].every(values => values.size === 1), 'A crop must retain one base unit throughout this program.'); // NEW
    for (const day of dates) { // NEW
        const index = source.core.PlanMath.weekIndexForDate(source.weekStarts, day); if (index < 0 || allocation.programAt(program, day).exceptions?.[day]?.cancelled) continue; // NEW
        const group = groups.get(index) || []; group.push(day); groups.set(index, group); // NEW
    } // NEW
    const supplyByDate = {}; // NEW
    for (const [index, days] of groups) for (const day of days) { // NEW
        supplyByDate[day] = {}; // NEW
        for (const [cropKey, baseUnits] of units) { // NEW
            const crop = source.plan.crops.find(crop => String(crop.id) === cropKey); // CHANGE
            if (!crop) { supplyByDate[day][cropKey] = 0; continue; } // NEW: an accepted source deletion creates a shortage without rewriting the basket agreement.
            const divisor = baseUnits.has('plant') ? Number(crop.kgPerPlant) : 1; // NEW
            requireThat(Number.isFinite(divisor) && divisor > 0, 'The saved crop yield cannot resolve this basket unit.'); // NEW
            supplyByDate[day][cropKey] = Math.max(0, remaining.get(cropKey)[index] / divisor / days.length); // NEW
        } // NEW
    } // NEW
    return { sourceRevision: source.sourceRevision, sourcePosition: source.sourcePosition, supplyByDate, warnings: source.warnings }; // NEW
} // NEW
