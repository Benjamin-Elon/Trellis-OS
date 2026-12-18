const identityFixture = require('./project-identity-fixture.cjs'); // CHANGE: select authenticated identities in permission fixtures.
/** Real native model, Users, attribution and checked session history; all data is isolated in memory. */ // NEW
const { source } = require('./fixture-source.cjs'), path = require('node:path'), { JSDOM } = require('jsdom'); // NEW
const webapp = path.resolve(__dirname, '../../drawio/src/main/webapp'); // NEW
module.exports = function fixture(t) {
    const dom = new JSDOM('<!doctype html><body><div id="graph"></div></body>', { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://trellis.test' }), w = dom.window; t.after(() => w.close()); // NEW
    w.mxLoadResources = false; w.mxLoadStylesheets = false; w.HTMLCanvasElement.prototype.getContext = () => null; // NEW
    w.eval(require('./fixture-source.cjs').pluginRuntime());
    const load = file => w.eval(source(path.join(webapp, file))); // CHANGE
    for (const file of ['mxgraph/mxClient.js', 'js/trellis-reference-core.js', 'js/trellis-edit-context.js', 'js/trellis-object-attribution.js', 'js/trellis-permission-core.js', 'js/trellis-session-history.js']) load(file); // NEW
    const graph = new w.mxGraph(w.document.getElementById('graph')), model = graph.getModel(), undo = new w.mxUndoManager(), editor = new w.mxEventSource(), actions = new Map(), notices = []; let file = {}, time = 1900000000000; // NEW
    graph.isSpecialColor = () => false; graph.convertValueToString = cell => cell?.getAttribute?.('label') || ''; // NEW
    Object.assign(editor, { graph, undoManager: undo, setStatus: message => notices.push(message) }); // NEW
    const ui = { editor, getCurrentFile: () => file, getFileData: () => w.mxUtils.getXml(new w.mxCodec().encode(model)), hideDialog() {}, actions: { get: key => actions.get(key), addAction(key, funct) { const action = { funct, setToggleAction() {}, setSelectedCallback() {} }; actions.set(key, action); return action; } }, menus: { get: () => ({ funct() {} }), addMenuItems() {} } }; // NEW
    model.addListener(w.mxEvent.UNDO, (_sender, event) => undo.undoableEditHappened(event.getProperty('edit'))); // NEW
    w.Draw = { loadPlugin: callback => callback(ui) }; load('plugins/garden_planner_plugins/Trellis_Users.js'); identityFixture.register(w.Trellis.users, w, graph); // CHANGE // NEW
    load('js/trellis-personal-preferences.js'); // NEW: initialize after the native identity fixture is installed.
    const users = w.Trellis.users; identityFixture.seedProject(users, 'Alice'); load('plugins/garden_planner_plugins/Created_Change_Map.js'); w.Date.now = () => time; // NEW
    const value = attributes => { const node = w.mxUtils.createXmlDocument().createElement('object'); for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value)); return node; }; // NEW
    const create = (id, attributes = {}, parent) => graph.insertVertex(parent || graph.getDefaultParent(), id, value({ label: id, ...attributes }), 30, 30, 100, 60); // NEW
    const patch = (cell, attributes) => { const node = cell.value.cloneNode(true); for (const [key, value] of Object.entries(attributes)) if (value == null) node.removeAttribute(key); else node.setAttribute(key, String(value)); model.setValue(cell, node); }; // NEW
    const remote = operation => { graph.__trellisSharingApplying = true; ui.openingFile = true; try { return operation(); } finally { ui.openingFile = false; graph.__trellisSharingApplying = false; } }; // NEW
    const managed = preflightHistory => { graph.__trellisProjectFormat = 2; graph.__trellisSharing = { preflightHistory }; }; // NEW
    return { w, graph, model, undo, users, ui, notices, create, patch, remote, managed, load, value, advance() { time += 60000; }, replaceFile() { file = {}; editor.fireEvent(new w.mxEventObject('fileLoaded')); } }; // NEW
};
