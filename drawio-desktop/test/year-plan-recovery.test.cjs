/** Exercise detached recovery through the shipped year planner and editing-hold manager. */ // CHANGE
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'); // CHANGE
const { createYearPlannerHarness, makePlanCrop } = require('./helpers/year-planner-harness.cjs'); // CHANGE
async function until(predicate) { for (let i = 0; i < 200 && !predicate(); i++) await new Promise(resolve => setTimeout(resolve, 5)); assert.ok(predicate(), 'year plan recovery should settle'); } // CHANGE
async function fixture(t, owner = false) { // CHANGE
    const h = createYearPlannerHarness(); t.after(() => h.window.close()); // CHANGE
    const plan = h.api.PlanSchema.createEmptyPlan(2026); plan.crops.push(makePlanCrop()); h.api.PlanRepository.savePlanForYear(h.moduleCell, 2026, plan); // CHANGE
    function xml() { const doc = h.document.implementation.createDocument('', 'mxGraphModel'), root = doc.createElement('root'), garden = doc.createElement('object'); garden.setAttribute('id', h.moduleCell.id); for (const [name, value] of h.moduleCell.attributes) garden.setAttribute(name, value); root.append(garden); doc.documentElement.append(root); return new h.window.XMLSerializer().serializeToString(doc); } // CHANGE
    let accepted = xml(), canvasAllowed = true, acceptedOwner = { plans: { 2026: JSON.parse(JSON.stringify(plan)) }, drafts: {}, canEdit: true, owner: { ownerIdentityId: 'owner' } }, reads = 0, writes = 0, config, handle; // CHANGE
    if (owner) { // CHANGE
        h.graph.__trellisOwnerWorkspace = { managed: true, snapshot: JSON.parse(JSON.stringify(acceptedOwner)), gardenRef: { diagramId: 'diagram', pageId: 'fixture-page', gardenId: h.moduleCell.id }, gardens: () => [h.moduleCell], cellKey: cell => JSON.stringify(['fixture-page', cell.id]), assertCurrent() {}, readAttribute(_cell, name) { return JSON.stringify(this.snapshot[name === 'plan_year_json' ? 'plans' : 'drafts']); }, async save() { writes++; throw new Error('Recovery must not save'); } }; // CHANGE
        h.window.trellisInventories = { async read() { reads++; return JSON.parse(JSON.stringify(acceptedOwner)); } }; // CHANGE
    } // CHANGE
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-editing-holds.js'), 'utf8'), { window: h.window }); // CHANGE
    const target = JSON.stringify(['fixture-page', h.moduleCell.id]), manager = h.window.TrellisEditingHolds.create({ editor: { graph: h.graph } }, { isCollaborative: () => true, status() {}, recoverySource: () => ({ localXml: xml(), acceptedXml: accepted, exists: true, allowed: canvasAllowed }), async claim() { manager.update([{ key: target, claimId: 'fresh', sessionId: 'local' }], 'local'); return { ok: true }; }, async release() {} }); // CHANGE
    h.window.Trellis = { ...(h.window.Trellis || {}), sharing: { getInfo: () => ({ managed: true }), registerEditor(value) { config = value; handle = manager.register(value); return handle; } } }; // CHANGE
    let session = await h.openModal(2026); // CHANGE
    return { ...h, manager, target, get handle() { return handle; }, get config() { return config; }, get session() { return session; }, get reads() { return reads; }, get writes() { return writes; }, accepted(next) { accepted = next; }, canvasAllowed(value) { canvasAllowed = value; }, xml, acceptedOwner, // CHANGE
        async expire(code = 'SESSION_OFFLINE') { await handle.acquire(); await manager.discard([target], { losses: [{ key: target, claimId: 'fresh', code }] }); manager.update([], 'local'); manager.recoveryReady([target]); await until(() => h.document.querySelector('[data-trellis-draft-recovery] button')?.disabled === false); }, // CHANGE
        notice: () => h.document.querySelector('[data-trellis-draft-recovery]'), resume: () => h.document.querySelector('[data-trellis-draft-recovery] button'), async open(year) { session = await h.openModal(year); return session; } }; // CHANGE
} // CHANGE
for (const code of ['SESSION_OFFLINE', 'HANDOFF_EXPIRED']) test('year plan restores incomplete fields under a fresh hold after ' + code, async t => { // CHANGE
    const h = await fixture(t), field = h.document.querySelector('[data-year-plan-field="kgPerPlant"]'); field.value = ''; field.dispatchEvent(new h.window.Event('input', { bubbles: true })); // CHANGE
    h.session.plan.crops[0].kgPerPlant = 7.25; await h.expire(code); assert.equal(h.api.SessionController.isActive(h.session), false); assert.equal(h.resume().textContent, 'Resume editing'); // CHANGE
    h.resume().click(); await until(() => !h.notice()); assert.equal(h.document.querySelector('[data-year-plan-field="kgPerPlant"]').value, ''); assert.equal(h.config.capture().plan.crops[0].kgPerPlant, 7.25); assert.equal(h.handle.dirty(), true); // CHANGE
    assert.equal(h.api.PlanRepository.loadPlanForYear(h.moduleCell, 2026).crops[0].kgPerPlant, 1); // CHANGE
}); // CHANGE
test('a changed accepted year plan offers a fresh version without restoring private entries', async t => { // CHANGE
    const h = await fixture(t); h.session.plan.crops[0].kgPerPlant = 7; await h.expire(); const doc = new h.window.DOMParser().parseFromString(h.xml(), 'text/xml'), cell = doc.querySelector('object'), plans = JSON.parse(cell.getAttribute('plan_year_json')); plans[2026].crops[0].kgPerPlant = 3; cell.setAttribute('plan_year_json', JSON.stringify(plans)); h.accepted(new h.window.XMLSerializer().serializeToString(doc)); // CHANGE
    h.manager.update([], 'local'); await until(() => h.notice()?.textContent.includes('can’t be resumed')); assert.equal(h.resume().textContent, 'Open current version'); assert.equal(h.document.querySelector('[data-trellis-collaborative-editor="year-planner"]'), null); // CHANGE
}); // CHANGE
test('another year does not invalidate a retained year plan', async t => { // CHANGE
    const h = await fixture(t); h.session.plan.crops[0].kgPerPlant = 7; await h.expire(); h.api.PlanRepository.savePlanForYear(h.moduleCell, 2027, h.api.PlanSchema.createEmptyPlan(2027)); h.accepted(h.xml()); h.manager.update([], 'local'); await until(() => h.resume()?.textContent === 'Resume editing'); // CHANGE
    h.resume().click(); await until(() => !h.notice()); assert.equal(h.config.capture().year, 2026); // CHANGE
}); // CHANGE
test('owner-backed recovery verifies accepted private plan content independently of the diagram', async t => { // CHANGE
    const h = await fixture(t, true); h.session.plan.crops[0].kgPerPlant = 7; await h.expire(); assert.ok(h.reads > 0); h.acceptedOwner.plans[2026].crops[0].kgPerPlant = 3; h.manager.update([], 'local'); // CHANGE
    await until(() => h.notice()?.textContent.includes('can’t be resumed')); assert.equal(h.resume().textContent, 'Open current version'); assert.equal(h.writes, 0); // CHANGE
}); // CHANGE
test('switching years checkpoints the new year for subsequent recovery', async t => { // CHANGE
    const h = await fixture(t); h.api.PlanRepository.savePlanForYear(h.moduleCell, 2027, { ...h.api.PlanSchema.createEmptyPlan(2027), crops: [makePlanCrop()] }); h.accepted(h.xml()); const year = h.document.querySelector('input[type="number"][min="1900"]'); assert.ok(year); h.setControlValue(year, 2027, 'change'); await h.settle(); // CHANGE
    assert.equal(h.config.recovery.descriptor().year, 2027); h.session.plan.crops[0].kgPerPlant = 8; await h.expire(); assert.match(h.resume().getAttribute('aria-label'), /2027/); h.resume().click(); await until(() => !h.notice()); assert.equal(h.config.capture().year, 2027); // CHANGE
}); // CHANGE
for (const year of [2026, 2099]) test('sowing additions affect recovery only when they contribute to the interrupted year: ' + year, async t => { // CHANGE
    const h = await fixture(t); h.session.plan.crops[0].kgPerPlant = 7; await h.expire(); const doc = new h.window.DOMParser().parseFromString(h.xml(), 'text/xml'), sowing = doc.createElement('object'), cell = doc.createElement('mxCell'); // CHANGE
    sowing.setAttribute('id', 'new-sowing'); sowing.setAttribute('tiler_group', '1'); sowing.setAttribute('season_start_year', String(year)); sowing.setAttribute('plant_count', '10'); cell.setAttribute('parent', h.moduleCell.id); sowing.append(cell); doc.querySelector('root').append(sowing); h.accepted(new h.window.XMLSerializer().serializeToString(doc)); h.manager.update([], 'local'); // CHANGE
    await until(() => h.resume()?.disabled === false); assert.equal(h.notice().textContent.includes('can’t be resumed'), year === 2026); // CHANGE
}); // CHANGE
test('year plan recovery ignores unrelated definitions but rejects retirement of a used definition', async t => { // CHANGE
    const h = await fixture(t); vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-reference-core.js'), 'utf8'), { globalThis: h.window }); const C = h.window.TrellisReferenceCore; // CHANGE
    let store = C.capture({ schema: { Plants: { pk: ['plant_id'], foreignKeys: [], columns: [{ name: 'plant_id', type: 'INTEGER', pk: 1 }, { name: 'plant_name', type: 'TEXT', pk: 0 }] } }, tables: { Plants: [{ plant_id: 1, plant_name: 'Tomato' }, { plant_id: 99, plant_name: 'Unrelated' }] } }); // CHANGE
    h.moduleCell.attributes.set(C.ATTR, JSON.stringify(store)); h.session.plan.referenceManifestId = store.current; h.session.plan.crops[0].referenceManifestId = store.current; h.accepted(h.xml()); h.handle.checkpoint(); h.session.plan.crops[0].kgPerPlant = 7; await h.expire(); // CHANGE
    function publish(id, retired) { const entity = Object.entries(store.bindings).find(([, value]) => Number(value.key.plant_id) === id)[0], previous = store.revisions[store.manifests[store.current].heads[entity]]; store = C.publish(store, [C.revision(entity, previous.kind, { ...previous.data, plant_name: 'Updated' }, retired, { source: 'recovery-test' })]); h.moduleCell.attributes.set(C.ATTR, JSON.stringify(store)); h.accepted(h.xml()); h.manager.update([], 'local'); } // CHANGE
    publish(99, false); await until(() => h.resume()?.disabled === false); assert.equal(h.resume().textContent, 'Resume editing'); publish(1, true); await until(() => h.notice()?.textContent.includes('can’t be resumed')); // CHANGE
}); // CHANGE
test('unchanged private owner data resumes without saving, while removed owner access cannot resume', async t => { // CHANGE
    const h = await fixture(t, true); h.setControlValue(h.document.querySelector('[data-year-plan-field="kgPerPlant"]'), 7); await h.expire(); h.resume().click(); await until(() => !h.notice()); await h.settle(50); assert.equal(h.config.capture().plan.crops[0].kgPerPlant, 7); assert.equal(h.writes, 0); // CHANGE
    await h.expire(); h.acceptedOwner.canEdit = false; h.manager.update([], 'local'); await until(() => h.notice()?.textContent.includes('access was removed')); assert.equal(h.resume().hidden, true); // CHANGE
}); // CHANGE
test('unavailable owner verification retains the draft for retry rather than falling back to diagram data', async t => { // CHANGE
    const h = await fixture(t, true); h.setControlValue(h.document.querySelector('[data-year-plan-field="kgPerPlant"]'), 7); await h.expire(); delete h.acceptedOwner.canEdit; h.manager.update([], 'local'); // CHANGE
    await until(() => h.resume()?.textContent === 'Retry'); assert.match(h.notice().textContent, /could not be verified/); h.acceptedOwner.canEdit = true; h.resume().click(); await until(() => !h.notice()); assert.equal(h.config.capture().plan.crops[0].kgPerPlant, 7); assert.equal(h.writes, 0); // CHANGE
}); // CHANGE
test('private plan recovery follows verified owner authority rather than canvas edit permission', async t => { // CHANGE
    const h = await fixture(t, true); h.canvasAllowed(false); h.setControlValue(h.document.querySelector('[data-year-plan-field="kgPerPlant"]'), 7); await h.expire(); assert.equal(h.resume().textContent, 'Resume editing'); h.resume().click(); await until(() => !h.notice()); assert.equal(h.config.capture().plan.crops[0].kgPerPlant, 7); assert.equal(h.writes, 0); // CHANGE
}); // CHANGE
