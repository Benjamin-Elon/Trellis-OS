const { source } = require('./fixture-source.cjs'); // CHANGE
const path = require('node:path'); // CHANGE
const { JSDOM } = require('jsdom'); // CHANGE
const { createPreviewHistoryUi } = require('./preview-history-ui.cjs'); // CHANGE

/** Runs the complete production tiler against the bundled mxGraph model and SVG renderer. */ // CHANGE
function loadPlantTilerMxGraph(options = {}) { // CHANGE
    options.phase?.('loading graph runtime'); // CHANGE: identify native renderer startup failures without a visible test window.
    const dom = options.window ? { window: options.window } : new JSDOM('<!doctype html><body><div id="graph"></div></body>', { url: 'https://trellis.test/', runScripts: 'outside-only', pretendToBeVisual: true }); // CHANGE: native visual checks can supply an actual Chromium window.
    const window = dom.window; // CHANGE
    window.mxLoadResources = false; window.mxLoadStylesheets = false; // CHANGE
    if (!options.window) window.HTMLCanvasElement.prototype.getContext = () => null; // CHANGE: retain native canvas support in Chromium.
    const webapp = path.join(__dirname, '../../drawio/src/main/webapp'); // CHANGE
    window.eval(require('./fixture-source.cjs').pluginRuntime());
    window.eval(source(path.join(webapp, 'mxgraph/mxClient.js'))); // CHANGE
    options.phase?.('creating native graph'); // CHANGE
    const graph = new window.mxGraph(window.document.getElementById('graph')); // CHANGE
    graph.setHtmlLabels(true); // CHANGE
    graph.isSpecialColor = () => false; // CHANGE: editor hook; fixture styles use ordinary concrete colors.
    graph.convertValueToString = cell => cell.value && cell.value.getAttribute ? cell.value.getAttribute('label') || '' : String(cell.value || ''); // CHANGE: draw.io's XML label convention.
    const undoManager = new window.mxUndoManager(); // CHANGE
    graph.getModel().addListener(window.mxEvent.UNDO, (sender, event) => undoManager.undoableEditHappened(event.getProperty('edit'))); // CHANGE
    const ui = createPreviewHistoryUi(window, graph, undoManager); // CHANGE
    Object.setPrototypeOf(ui.editor, window.mxEventSource.prototype); // NEW: expose the same file/page lifecycle as the editor shell.
    ui.getXmlFileData = () => new window.mxCodec().encode(graph.model); // NEW: save boundaries must see authored planting children.
    window.eval(source(path.join(webapp, 'js/trellis-personal-preferences.js'))); // NEW // NEW: shared preference ownership.
    window.eval(source(path.join(webapp, 'js/trellis-local-view.js'))); // NEW
    window.eval(source(path.join(webapp, 'js/trellis-edit-context.js'))); // NEW: exercise generator provenance on the native model.
    window.eval(source(path.join(webapp, 'js/trellis-popup.js'))); // NEW: match desktop popup presentation.
    window.eval(source(path.join(webapp, 'js/trellis-garden-picker.js')));
    window.eval(source(path.join(webapp, 'js/trellis-settings.js'))); // NEW: Settings uses the same shell loaded by the desktop entry point.
    window.Draw = { loadPlugin(callback) { callback(ui); } }; // CHANGE
    options.beforePlugin?.({ window, graph, ui }); // NEW: observe plugin-owned resources before initialization.
    window.eval(source(path.join(webapp, 'plugins/garden_planner_plugins/Planting_Group.js'))); // CHANGE
    options.phase?.('creating graph fixture cells'); // CHANGE
    function value(attrs) { // CHANGE
        const node = window.mxUtils.createXmlDocument().createElement('object'); // CHANGE
        Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value)); // CHANGE
        return node; // CHANGE
    } // CHANGE
    const moduleCell = graph.insertVertex(null, 'garden', value({ garden_module: '1', label: 'Garden' }), 0, 0, 2000, 2000, 'swimlane;module=1;'); // CHANGE
    function bed(width, height, rotation = 0, x = 200, y = 200) { // CHANGE
        return graph.insertVertex(moduleCell, null, value({ garden_bed: '1', label: 'Bed' }), x, y, width, height, `rotation=${rotation};dashed=1;fillColor=#afb576;`); // CHANGE
    } // CHANGE
    return { dom, window, graph, undoManager, ui, moduleCell, bed, tiler: window.USL.tiler, close: () => { window.USL.allocate?.close(); graph.__trellisPlantingGroup.overlay.clear(); window.close(); } }; // CHANGE: release the allocation owner before disposing its graph and timers.
} // CHANGE

module.exports = { loadPlantTilerMxGraph }; // CHANGE
