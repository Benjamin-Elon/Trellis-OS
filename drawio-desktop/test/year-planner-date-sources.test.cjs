/** Date-source intent, availability, retries and model-change refreshes through the production modal. */ // NEW
const test = require('node:test'); // NEW
const assert = require('node:assert/strict'); // NEW
const { createYearPlannerHarness, makePlanCrop } = require('./helpers/year-planner-harness.cjs'); // NEW

function fixture(t, crop = {}) { // NEW
    const h = createYearPlannerHarness(); t.after(() => { h.api.SessionController.close(); h.dom.window.close(); }); // NEW
    const model = h.graph.getModel(); model.addListener = h.graph.addListener.bind(h.graph); model.removeListener = h.graph.removeListener.bind(h.graph); // NEW
    const plan = h.api.PlanSchema.createEmptyPlan(2026); plan.crops = [makePlanCrop({ harvestWindowSource: 'sowing_window_estimate', preferredHarvestWindowSource: 'sowing_window_estimate', harvestStart: '', harvestEnd: '', calculationLocation: { city: { city_name: 'Captured City' } }, ...crop })]; // NEW
    h.api.PlanRepository.savePlanForYear(h.moduleCell, 2026, plan); // NEW
    const requests = []; h.window.addEventListener('usl:harvestWindowsNeeded', event => requests.push(event.detail.crops[0])); // NEW
    const reply = (request, result) => h.window.dispatchEvent(new h.window.CustomEvent('usl:harvestWindowsSuggested', { detail: { moduleCellId: h.moduleCell.id, year: 2026, results: [{ ...request, ...result }] } })); // NEW
    return { ...h, requests, reply, source: () => h.document.querySelector('[data-year-plan-field="harvestWindowSource"]') }; // NEW
} // NEW

test('failed sowing estimates explain Manual fallback and retry restores the preferred source', async t => { // NEW
    const h = fixture(t), session = await h.openModal(); assert.equal(h.source().value, 'sowing_window_estimate'); // NEW
    assert.match(h.document.querySelector('.yp-harvest-source-note').textContent, /Calculating/u); // NEW
    h.reply(h.requests.at(-1), { reason: 'Climate definitions are missing.' }); // NEW
    assert.equal(h.source().value, 'manual'); assert.equal(session.plan.crops[0].preferredHarvestWindowSource, 'sowing_window_estimate'); // NEW
    assert.match(h.document.querySelector('.yp-harvest-source-note').textContent, /Manual dates selected.*unavailable/u); // NEW
    h.document.querySelector('[data-year-plan-retry-estimate]').click(); const current = h.requests.at(-1); // NEW
    h.reply(h.requests[0], { harvestStart: '2026-01-01', harvestEnd: '2026-01-07' }); assert.equal(session.plan.crops[0].estimatedHarvestStart, ''); // NEW
    h.reply(current, { harvestStart: '2026-06-01', harvestEnd: '2026-08-31' }); // NEW
    assert.equal(h.source().value, 'sowing_window_estimate'); assert.equal(session.plan.crops[0].harvestStart, '2026-06-01'); // NEW
    assert.match(h.document.querySelector('.yp-harvest-source-note').textContent, /Calculation city: Captured City/u); // NEW
    const persisted = h.api.PlanSchema.serializeForPersistence(session.plan); assert.equal('__harvestWindowPending' in persisted.crops[0], false); // NEW
}); // NEW

test('explicit Manual dates survive a later successful estimate', async t => { // NEW
    const h = fixture(t), session = await h.openModal(); h.source().value = 'manual'; h.source().dispatchEvent(new h.window.Event('change')); // NEW
    h.reply(h.requests.at(-1), { harvestStart: '2026-06-01', harvestEnd: '2026-08-31' }); // NEW
    assert.equal(h.source().value, 'manual'); assert.equal(session.plan.crops[0].preferredHarvestWindowSource, 'manual'); // NEW
}); // NEW

test('planting dates remain available without yield and refresh on add, date edit, and removal', async t => { // NEW
    const h = fixture(t, { kgPerPlant: null, baseKgPerPlant: null }), session = await h.openModal(); // NEW
    const planting = h.addCell(h.moduleCell, new h.TestCell('new-planting', { tiler_group: '1', plant_id: '1', plant_count: '12', season_start_year: '2026', harvest_start: '2026-07-01', harvest_end: '2026-07-14' })); // NEW
    const refresh = async () => { h.graph.fireEvent({ name: 'change' }); await h.settle(250); }; // NEW
    await refresh(); assert.equal(session.plan.crops[0].actualPlants, 12); // NEW
    assert.equal(h.source().querySelector('option[value="actual_harvest"]').disabled, false); assert.match(h.document.querySelector('.yp-harvest-source-note').textContent, /Already in garden · 12 plants/u); // NEW
    assert.equal(h.source().value, 'sowing_window_estimate'); // NEW
    h.source().value = 'actual_harvest'; h.source().dispatchEvent(new h.window.Event('change')); // NEW
    assert.equal(session.plan.crops[0].harvestStart, '2026-07-01'); // NEW
    planting.attributes.set('harvest_start', '2026-07-03'); await refresh(); assert.equal(session.plan.crops[0].harvestStart, '2026-07-03'); // NEW
    h.moduleCell.children = h.moduleCell.children.filter(cell => cell !== planting); await refresh(); // NEW
    assert.equal(session.plan.crops[0].actualPlants, 0); assert.equal(h.source().querySelector('option[value="actual_harvest"]').disabled, true); // NEW
}); // NEW
