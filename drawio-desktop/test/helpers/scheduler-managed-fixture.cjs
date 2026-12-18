/** Shared production scheduler, Users, tiler, and managed-save fixture. */ // CHANGE
const fs = require('node:fs'), path = require('node:path'); // CHANGE
const { fixture } = require('./managed-editing-harness.cjs'); // CHANGE
const { loadSchedulerHooks, makeInputs, makePlant } = require('./garden-scheduler-harness.cjs'); // CHANGE

async function schedulerFixture(t, plantOverrides = {}, { unpublished = false, role } = {}) { // CHANGE: optionally exercise pending creation and accepted delegated grants.
    const profileReady = require('./fixture-profile.mjs').profileSetup(t, 'managed-scheduler'); // NEW
    let api; t.after(() => api?.__testDispose()); // NEW: retire secondary callbacks before the native graph's teardown.
    const h = await fixture(t, unpublished ? { options: { now: () => 0 } } : undefined), w = h.w, graph = h.graph; // CHANGE: hold only the autosave clock when testing an unpublished garden.
    let garden = h.create('garden'); await h.settle(); if (!unpublished) await h.save(); graph.clearSelection(); await h.settle(); // CHANGE
    w.eval(require('./fixture-source.cjs').pluginRuntime());
    w.eval(fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Planting_Group.js'), 'utf8')); // CHANGE
    const value = w.mxUtils.createXmlDocument().createElement('object'); value.setAttribute('garden_bed', '1'); value.setAttribute('label', 'Scheduler bed'); // CHANGE
    let bed = graph.insertVertex(garden, null, value, 200, 200, 150, 300, 'dashed=1;'); await h.settle(); if (!unpublished) await h.save(); graph.clearSelection(); await h.settle(); // CHANGE
    if (role) { // NEW: use authenticated members and real scope grants.
        const identity = require('./project-identity-fixture.cjs'), member = identity.addMember(h.users, role, false).user; // NEW
        await h.settle(); await h.save(); // NEW
        const grant = h.users.setScopeGrant(role === 'BedOnly' ? bed : garden, { userId: member.id, preset: role === 'BedOnly' ? 'gardener' : role.toLowerCase() }); // NEW
        if (!grant.ok) throw new Error(grant.reason); // NEW
        await h.settle(); await h.save(); await h.users.clearSession(); // NEW
        if (!identity.signIn(h.users, role).ok) throw new Error('Could not switch test account.'); // NEW
        await h.settle(); garden = graph.model.getCell(garden.id); bed = graph.model.getCell(bed.id); // NEW
    } // NEW
    api = loadSchedulerHooks({ t, graph, globals: { mxCellAttributeChange: w.mxCellAttributeChange, mxGeometry: w.mxGeometry } }); // CHANGE: loader cleanup also covers partial initialization.
    Object.assign(api.__testWindow, { Trellis: w.Trellis, TrellisEditContext: w.TrellisEditContext }); Object.assign(api.__testWindow.USL, { tiler: w.USL.tiler, tasks: w.USL.tasks }); // CHANGE
    const inputs = makeInputs(api, { plant: makePlant(api, { plant_name: 'Basil', abbr: 'BAS', spacing_cm: 30, ...plantOverrides }) }); // CHANGE
    const save = async (saveOptions = {}, nextInputs = inputs) => { const result = api.computeScheduleResult(nextInputs), creation = await api.prepareBedScheduleCreation(h.ui, bed, nextInputs, result); return api.applyScheduleToGraph(h.ui, bed, nextInputs, { result, taskTemplate: { version: 2, rules: [{ id: 'water', title: 'Water', startAnchorStage: 'SOW', endMode: 'fixed_days', durationDays: 0 }] }, createTargetCell: creation.createTargetCell, ...saveOptions }); }; // CHANGE
    profileReady(); // NEW
    return { ...h, api, bed, garden, inputs, saveSchedule: save, groups: () => Object.values(graph.model.cells).filter(cell => cell.getAttribute?.('tiler_group') === '1') }; // CHANGE
} // CHANGE

module.exports = { schedulerFixture }; // CHANGE
