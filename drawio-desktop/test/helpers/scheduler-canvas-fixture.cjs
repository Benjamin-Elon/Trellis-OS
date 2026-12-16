const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createSchedulerOverlapFixture, waitFor } = require('./scheduler-overlap-fixture.cjs');
const source = fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Scheduler_Canvas.js'), 'utf8');

/** Real mxGraph and scheduler controls; an optional native window also exercises actual Chromium layout and events. */ // NEW
function createSchedulerCanvasFixture(t, options = {}) {
    let f; t?.after(() => f?.graph.__trellisSchedulingMode?.dispose());
    f = createSchedulerOverlapFixture(t, options); const root = f.api.__testWindow;
    if (!options.window) {
        Object.defineProperties(f.graph.container, { clientWidth: { value: 1280, configurable: true }, clientHeight: { value: 900, configurable: true } });
        f.window.matchMedia = () => ({ matches: true });
    }
    f.window.USL.scheduler = f.scheduler;
    if (options.window) f.window.eval(source); else vm.runInNewContext(source, { window: root, mxEventObject: f.window.mxEventObject, mxEvent: f.window.mxEvent, console }); // CHANGE: Chromium owns its DOM and runtime realm.
    const button = (label, scope = f.graph.container.ownerDocument) => [...scope.querySelectorAll('button')].find(value => value.textContent === label || value.getAttribute('aria-label') === label);
    return { ...f, root, waitFor, button, openMode: async target => { const cell = target || f.bed; f.graph.setSelectionCell(cell); return root.TrellisSchedulerCanvas.install(f.ui).show(cell, { year: 2026 }); }, history: direction => f.ui.actions.get(direction).funct(), owner: () => f.graph.__trellisSchedulingMode, editor: () => f.graph.container.ownerDocument.querySelector('.trellis-scheduling-editor-owner') }; // CHANGE: browsing is a selected-bed surface; editing starts only through an action.
}
module.exports = { createSchedulerCanvasFixture, source };
