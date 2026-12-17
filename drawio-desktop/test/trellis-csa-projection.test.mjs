import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import { spawnSync } from 'node:child_process'; // NEW
import { createRequire } from 'node:module'; // NEW
import { projectSavedCsa, savedCsaPlan, assertCsaPublication } from '../src/main/trellis-csa-projection.js'; // CHANGE
const require = createRequire(import.meta.url); // NEW
const { createYearPlannerHarness, TestCell } = require('./helpers/year-planner-harness.cjs'); // NEW
const garden = { diagramId: 'diagram', gardenId: 'garden' }, at = Date.parse('2026-01-01T00:00:00Z'); // NEW
const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;'); // NEW
const cell = (id, parent, attrs) => '<object id="' + id + '" ' + Object.entries(attrs).map(([key, value]) => key + '="' + escape(typeof value === 'object' ? JSON.stringify(value) : value) + '"').join(' ') + '><mxCell vertex="1" parent="' + parent + '"/></object>'; // NEW

/** Saved quantities deliberately disagree with fake runtime arrays and with the unsaved draft. */ // NEW
function fixture({ count = 28, year = 2026, start = '2026-03-02', end = '2026-03-15', self = 3, recurrence, components = [{ cropId: 'tomato', qty: 1, unit: 'kg' }] } = {}) { // NEW
    const crop = { id: 'tomato', plantId: '1', varietyId: '2', kgPerPlant: 1, shelfLifeDays: 0, germRate: 1, packages: [{ unit: 'kg', baseType: 'kg', baseQty: 1, price: 2 }, { unit: 'plant', baseType: 'plant', baseQty: 1, price: 2 }], harvestStart: start, harvestEnd: end, __actualHarvestWeeklyKg: [9000] }; // NEW
    const plan = { year, weekStartDow: 1, crops: [crop], demandChannels: [], demands: [], channelPriorityLevels: { self: 1, csa: 2 }, selfSufficiency: { enabled: true, lines: self ? [{ id: 'home', cropId: 'tomato', qty: self, unit: 'kg', from: start, to: end, frequency: 'week', everyN: 1 }] : [] }, csa: { enabled: true, boxesPerWeek: 10, start, end, ...(recurrence ? { recurrence } : {}), components } }; // NEW
    // Plan dates include the last harvest. Annual plantings store the first free day.
    const firstFree = new Date(end + 'T00:00:00Z');
    firstFree.setUTCDate(firstFree.getUTCDate() + 1);
    const planting = { tiler_group: '1', plant_id: '1', variety_id: '2', plant_count: String(count), season_start_year: String(year), harvest_start: start, harvest_end: firstFree.toISOString().slice(0, 10) }; // NEW
    const xml = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>' + cell('garden', '1', { garden_module: '1', plan_year_json: { [year]: plan }, plan_year_drafts_json: { [year]: { ...plan, csa: { enabled: false } } } }) + cell('planting', 'garden', planting) + cell('unrelated-garden', '1', { garden_module: '1' }) + cell('unrelated-planting', 'unrelated-garden', { ...planting, plant_count: '999999' }) + '</root></mxGraphModel>'; // NEW
    const snapshot = { xml, epoch: 'epoch', sequence: 7, headHash: 'a'.repeat(64) }; // NEW
    const program = { garden, year, start, end, weekday: 1, timeZone: 'America/Los_Angeles', components: [{ cropKey: 'tomato', qty: 1, unit: 'kg' }] }; // NEW
    return { snapshot, program, plan, planting }; // NEW
} // NEW

test('annual planting supplies two full weeks across spring DST including the last plan day', () => {
    const f = fixture({ count: 14, self: 0 });
    assert.equal(f.plan.crops[0].harvestEnd, '2026-03-15');
    assert.equal(f.planting.harvest_end, '2026-03-16');
    assert.deepEqual(projectSavedCsa(f.snapshot, f.program, at).supplyByDate,
        { '2026-03-02': { tomato: 7 }, '2026-03-09': { tomato: 7 } });
});

test('pickup recurrence anchors to the first eligible weekday and supports all monthly ordinals', () => { // CHANGE
    const { pickupDates } = globalThis.TrellisAllocationCore; // CHANGE
    assert.deepEqual(pickupDates('2024-02-28', '2024-03-31', 4), ['2024-02-29', '2024-03-07', '2024-03-14', '2024-03-21', '2024-03-28']); // CHANGE
    assert.deepEqual(pickupDates('2024-02-28', '2024-03-31', { frequency: 'biweekly', weekday: 4 }), ['2024-02-29', '2024-03-14', '2024-03-28']); // CHANGE
    const monthly = ordinal => pickupDates('2024-02-01', '2024-04-30', { frequency: 'monthly', weekday: 4, ordinal }); // CHANGE
    assert.deepEqual([1, 2, 3, 4, 'last'].map(monthly), [ // CHANGE
        ['2024-02-01', '2024-03-07', '2024-04-04'], ['2024-02-08', '2024-03-14', '2024-04-11'], ['2024-02-15', '2024-03-21', '2024-04-18'], // CHANGE
        ['2024-02-22', '2024-03-28', '2024-04-25'], ['2024-02-29', '2024-03-28', '2024-04-25'] // CHANGE
    ]); // CHANGE
    assert.deepEqual(pickupDates('2024-02-02', '2024-03-28', { frequency: 'monthly', weekday: 4, ordinal: 1 }), ['2024-03-07']); // CHANGE
    assert.throws(() => monthly(5), /first, second/); // CHANGE
    assert.throws(() => pickupDates('2024-02-30', '2024-03-31', 4), /Invalid calendar date/); // CHANGE
    assert.throws(() => pickupDates('2024-12-31', '2025-01-02', 4), /one plan year/); // CHANGE
}); // CHANGE

test('pickup windows follow the confirmed timezone across skipped and repeated local times', () => { // CHANGE
    const { pickupWindow } = globalThis.TrellisAllocationCore, zone = 'America/Los_Angeles'; // CHANGE
    assert.deepEqual(pickupWindow('2026-03-01', zone, '09:00', '10:00'), { opensAt: Date.parse('2026-03-01T17:00:00Z'), closesAt: Date.parse('2026-03-01T18:00:00Z') }); // CHANGE
    assert.deepEqual(pickupWindow('2026-03-08', zone, '09:00', '10:00'), { opensAt: Date.parse('2026-03-08T16:00:00Z'), closesAt: Date.parse('2026-03-08T17:00:00Z') }); // CHANGE
    assert.deepEqual(pickupWindow('2026-11-01', zone, '01:15', '01:45'), { opensAt: Date.parse('2026-11-01T08:15:00Z'), closesAt: Date.parse('2026-11-01T09:45:00Z') }); // CHANGE
    assert.throws(() => pickupWindow('2026-03-08', zone, '02:15', '03:30'), /skipped local time/); // CHANGE
    assert.throws(() => pickupWindow('2026-03-08', '', '09:00', '10:00'), /timezone/); // CHANGE
}); // CHANGE

test('explicit saved recurrence drives plan demand and forecast dates while older plans stay weekly', () => { // CHANGE
    const legacy = fixture(), explicit = fixture({ recurrence: { frequency: 'biweekly', weekday: 1 } }); // CHANGE
    const older = savedCsaPlan(legacy.snapshot, garden, 2026), saved = savedCsaPlan(explicit.snapshot, garden, 2026); // CHANGE
    assert.equal(Object.hasOwn(older.plan.csa, 'recurrence'), false); assert.equal(older.pickupDates, null); // CHANGE
    assert.equal(older.weekly.csa.target.reduce((sum, value) => sum + value, 0), 20); // CHANGE
    assert.deepEqual(saved.pickupDates, ['2026-03-02']); // CHANGE
    assert.deepEqual(saved.pickups, [{ id: 'pickup-2026-03-02', plannedDate: '2026-03-02', recipe: [{ cropKey: 'tomato', qty: 1, unit: 'kg' }] }]); // CHANGE
    assert.equal(saved.weekly.csa.target.reduce((sum, value) => sum + value, 0), 10); // CHANGE
    assert.deepEqual(Object.keys(projectSavedCsa(explicit.snapshot, explicit.program, at).supplyByDate), ['2026-03-02']); // CHANGE
}); // CHANGE

test('pickup recipes combine matching base units and keep seasonal components on their original dates', () => { // CHANGE
    const input = fixture({ recurrence: { frequency: 'weekly', weekday: 1 }, components: [ // CHANGE
        { cropId: 'tomato', qty: 1, unit: 'kg' }, { cropId: 'tomato', qty: 2, unit: 'kg', start: '2026-03-09' } // CHANGE
    ] }); // CHANGE
    const saved = savedCsaPlan(input.snapshot, garden, 2026); // CHANGE
    assert.deepEqual(saved.pickups, [ // CHANGE
        { id: 'pickup-2026-03-02', plannedDate: '2026-03-02', recipe: [{ cropKey: 'tomato', qty: 1, unit: 'kg' }] }, // CHANGE
        { id: 'pickup-2026-03-09', plannedDate: '2026-03-09', recipe: [{ cropKey: 'tomato', qty: 3, unit: 'kg' }] } // CHANGE
    ]); // CHANGE
}); // CHANGE

test('trusted saved CSA uses the same model as the real Year Planner and honors higher-priority household demand', t => { // NEW
    const f = fixture(), h = createYearPlannerHarness(); t.after(() => h.dom.window.close()); // NEW
    const planting = new TestCell('planting', f.planting); h.moduleCell.children.push(planting); // NEW
    const expected = h.api.PlanRuntimeService.recalculate(h.moduleCell, 2026, structuredClone(f.plan)); // NEW
    const actual = savedCsaPlan(f.snapshot, garden, 2026), projection = projectSavedCsa(f.snapshot, f.program, at); // NEW
    assert.deepEqual(actual.weekly.perCrop.get('tomato').csaUsableSupply, [...expected.weekly.perCrop.get('tomato').csaUsableSupply]); // NEW
    assert.deepEqual(projection.supplyByDate, { '2026-03-02': { tomato: 10 }, '2026-03-09': { tomato: 10 } }); // NEW
    assert.equal(actual.plan.crops[0].actualPlants, 28); assert.equal(f.plan.crops[0].__actualHarvestWeeklyKg[0], 9000); // NEW
    assert.equal(projection.sourcePosition.sequence, 7); assert.match(projection.sourceRevision, /^[a-f0-9]{64}$/); // NEW
}); // NEW

test('noncommercial project policy blocks new CSA publication without changing existing fulfilment', () => { // NEW
    const f = fixture(), expected = projectSavedCsa(f.snapshot, f.program, at), policy = globalThis.TrellisProjectLicense; // NEW
    const record = policy.initialize({ version: 1, category: 'personal', organization: '' }, 2026); // NEW
    f.snapshot.xml = f.snapshot.xml.replace('<mxCell id="1" parent="0"/>', cell('1', '0', { trellis_history_id: 'garden-project', trellis_project_license_json: record })); // NEW
    assert.throws(() => assertCsaPublication(f.snapshot.xml, 2026), /Commercial CSA publication is disabled/); // NEW
    assert.throws(() => assertCsaPublication(f.snapshot.xml, 2027), /disabled/); assert.doesNotThrow(() => assertCsaPublication(f.snapshot.xml, 2025)); // NEW
    assert.deepEqual(projectSavedCsa(f.snapshot, f.program, at).supplyByDate, expected.supplyByDate); // NEW
    f.snapshot.xml = f.snapshot.xml.replace(escape(JSON.stringify(record)), escape(JSON.stringify(policy.setMode(record, true, 2026)))); // NEW
    assert.doesNotThrow(() => assertCsaPublication(f.snapshot.xml, 2026)); // NEW
}); // NEW

test('accepted source changes recalculate supply, preserve original source revisions, and never read another garden', () => { // NEW
    const before = fixture(), after = fixture({ count: 8 }), original = projectSavedCsa(before.snapshot, before.program, at); // NEW
    after.snapshot.sequence++; after.snapshot.headHash = 'b'.repeat(64); // NEW
    const changed = projectSavedCsa(after.snapshot, after.program, at); // NEW
    assert.deepEqual(changed.supplyByDate, { '2026-03-02': { tomato: 1 }, '2026-03-09': { tomato: 1 } }); // NEW
    assert.notEqual(original.sourceRevision, changed.sourceRevision); assert.equal(original.supplyByDate['2026-03-02'].tomato, 10); // NEW
    assert.throws(() => savedCsaPlan(before.snapshot, garden, 2025), /Save a valid yearly plan/); // NEW
    assert.throws(() => savedCsaPlan(before.snapshot, { ...garden, gardenId: 'missing' }, 2026), /no longer exists/); // NEW
    assert.throws(() => savedCsaPlan({ ...before.snapshot, headHash: null }, garden, 2026), /verified accepted/); // NEW
}); // NEW

test('older committed plans and plant base units are independent of the current year', () => { // NEW
    const f = fixture({ count: 28, year: 2024, start: '2024-03-04', end: '2024-03-17', self: 0 }); // NEW
    f.program.components[0].unit = 'plant'; // NEW
    assert.deepEqual(projectSavedCsa(f.snapshot, f.program, Date.parse('2024-01-01T00:00:00Z')).supplyByDate, { '2024-03-04': { tomato: 10 }, '2024-03-11': { tomato: 10 } }); // NEW
    assert.equal(savedCsaPlan(f.snapshot, garden, 2024).year, 2024); // NEW
}); // NEW

test('weekday revisions share a planner week and frozen pickups cannot consume its supply twice', () => { // NEW
    const f = fixture(), program = { ...f.program, termChanges: [{ effectiveDate: '2026-03-04', terms: { weekday: 3 } }] }; // NEW
    assert.deepEqual(projectSavedCsa(f.snapshot, program, at).supplyByDate, { '2026-03-02': { tomato: 5 }, '2026-03-04': { tomato: 5 }, '2026-03-11': { tomato: 10 } }); // NEW
    const completed = { date: '2026-03-02', items: [{ cropKey: 'tomato', unit: 'kg', allocations: [{ id: 'share', allocated: 7 }] }], collection: { share: { confirmed: true } } }; // NEW
    program.completed = { '2026-03-02': completed }; // NEW
    assert.deepEqual(projectSavedCsa(f.snapshot, program, at).supplyByDate, { '2026-03-04': { tomato: 3 }, '2026-03-11': { tomato: 10 } }); // NEW
    assert.equal(completed.items[0].allocations[0].allocated, 7); // NEW
    program.completed = {}; program.distributions = { '2026-03-02': completed }; // NEW
    assert.equal(projectSavedCsa(f.snapshot, program, Date.parse('2026-03-03T12:00:00Z')).supplyByDate['2026-03-04'].tomato, 3); // NEW
}); // NEW

test('pickup timezone controls the future cutoff while calendar arithmetic survives DST and computer timezone changes', () => { // NEW
    const f = fixture(), code = `import { projectSavedCsa } from './src/main/trellis-csa-projection.js'; const f=${JSON.stringify(f)}; process.stdout.write(JSON.stringify(projectSavedCsa(f.snapshot,f.program,${at})));`; // NEW
    const outputs = ['America/Los_Angeles', 'Europe/London', 'Pacific/Auckland'].map(TZ => { const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, TZ }, encoding: 'utf8', windowsHide: true }); assert.equal(result.status, 0, result.stderr); return JSON.parse(result.stdout); }); // NEW
    assert.deepEqual(outputs[0], outputs[1]); assert.deepEqual(outputs[1], outputs[2]); // NEW
    const cutoff = Date.parse('2026-03-09T00:30:00Z'); // NEW
    assert.equal(projectSavedCsa(f.snapshot, f.program, cutoff).supplyByDate['2026-03-09'].tomato, 10); // NEW
    assert.equal(projectSavedCsa(f.snapshot, { ...f.program, timeZone: 'Pacific/Auckland' }, Date.parse('2026-03-09T22:00:00Z')).supplyByDate['2026-03-09'], undefined); // NEW
}); // NEW

test('accepted pickup exceptions consume their actual week and retained use is removed before splitting that week', () => { // NEW
    const f = fixture({ count: 28, self: 0 }), baseline = projectSavedCsa(f.snapshot, f.program, at);
    const shifted = projectSavedCsa(f.snapshot, f.program, at, null, { pickupDates: ['2026-03-04', '2026-03-06'], heldSupply: [{ date: '2026-03-02', cropKey: 'tomato', kg: 3 }] });
    assert.equal(shifted.supplyByDate['2026-03-04'].tomato, (baseline.supplyByDate['2026-03-02'].tomato - 3) / 2);
    assert.equal(shifted.supplyByDate['2026-03-06'].tomato, shifted.supplyByDate['2026-03-04'].tomato);
    assert.equal(shifted.supplyByDate['2026-03-09'], undefined);
    assert.throws(() => projectSavedCsa(f.snapshot, f.program, at, null, { heldSupply: [{ date: '2026-03-02', cropKey: 'tomato', kg: -1 }] }), /consumption/);
});
