/** Shared production scheduler, Users, tiler, and managed-save fixture. */ // CHANGE
const fs = require('node:fs'), path = require('node:path'); // CHANGE
const { fixture } = require('./managed-editing-harness.cjs'); // CHANGE
const { loadSchedulerHooks, makeInputs, makePlant } = require('./garden-scheduler-harness.cjs'); // CHANGE

async function schedulerFixture(t, plantOverrides = {}) { // CHANGE: reproductions can use distinct crop names without changing production activity.
    let api; t.after(() => api?.__testDispose()); // NEW: retire secondary callbacks before the native graph's earlier-registered owner closes.
    const h = await fixture(t), w = h.w, graph = h.graph; // CHANGE
    const garden = h.create('garden'); await h.settle(); await h.save(); graph.clearSelection(); await h.settle(); // CHANGE
    w.eval(fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Planting_Group.js'), 'utf8')); // CHANGE
    const value = w.mxUtils.createXmlDocument().createElement('object'); value.setAttribute('garden_bed', '1'); value.setAttribute('label', 'Scheduler bed'); // CHANGE
    const bed = graph.insertVertex(garden, null, value, 200, 200, 150, 300, 'dashed=1;'); await h.settle(); await h.save(); graph.clearSelection(); await h.settle(); // CHANGE
    api = loadSchedulerHooks({ t, graph, globals: { mxCellAttributeChange: w.mxCellAttributeChange, mxGeometry: w.mxGeometry } }); // CHANGE: loader cleanup also covers partial initialization.
    Object.assign(api.__testWindow, { Trellis: w.Trellis, TrellisEditContext: w.TrellisEditContext }); Object.assign(api.__testWindow.USL, { tiler: w.USL.tiler, tasks: w.USL.tasks }); // CHANGE
    const inputs = makeInputs(api, { plant: makePlant(api, { plant_name: 'Basil', abbr: 'BAS', spacing_cm: 30, ...plantOverrides }) }); // CHANGE
    const save = async (saveOptions = {}, nextInputs = inputs) => { const result = api.computeScheduleResult(nextInputs), creation = await api.prepareBedScheduleCreation(h.ui, bed, nextInputs, result); return api.applyScheduleToGraph(h.ui, bed, nextInputs, { result, taskTemplate: { version: 2, rules: [{ id: 'water', title: 'Water', startAnchorStage: 'SOW', endMode: 'fixed_days', durationDays: 0 }] }, createTargetCell: creation.createTargetCell, ...saveOptions }); }; // CHANGE
    return { ...h, api, bed, garden, inputs, saveSchedule: save, groups: () => Object.values(graph.model.cells).filter(cell => cell.getAttribute?.('tiler_group') === '1') }; // CHANGE
} // CHANGE

module.exports = { schedulerFixture }; // CHANGE
