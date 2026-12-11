/** Use shipped fileLoaded and real mxGraph transactions; only document chrome is stubbed. */ // NEW
const fs = require('node:fs'), path = require('node:path'); // NEW
const identity = require('./project-identity-fixture.cjs'); // NEW
const webapp = path.resolve(__dirname, '../../drawio/src/main/webapp'); // NEW
module.exports = function documentResetHarness(t) { // NEW
    const h = require('./object-details-harness.cjs')(t), { w, graph, ui } = h; // NEW
    const source = fs.readFileSync(path.join(webapp, 'js/diagramly/EditorUi.js'), 'utf8'); // NEW
    const start = source.indexOf('EditorUi.prototype.fileLoaded = function(file, noDialogs, success)'); // NEW
    const end = source.indexOf('\n\t};', start) + '\n\t};'.length; // NEW
    if (start < 0 || end <= start) throw new Error('Native document lifecycle function was not found.'); // NEW
    w.eval(source.slice(start, end)); // NEW: execute the edited source, not the older app.min.js copy.
    ui.fileLoaded = w.EditorUi.prototype.fileLoaded; // NEW
    ui.getCurrentFile = () => ui.currentFile || null; ui.setCurrentFile = file => { ui.currentFile = file; }; // NEW
    ui.actions.addAction = () => ({}); ui.editor.setStatus = () => {}; ui.editor.isChromelessView = () => true; ui.editor.editable = false; // NEW
    for (const name of ['hideDialog', 'showSplash', 'alert', 'logIfModified', 'updateDocumentTitle', 'setBackgroundImage', 'clearStatus', 'updateUi', 'setMode', 'descriptorChanged']) ui[name] = () => {}; // NEW
    ui.setGraphEnabled = enabled => graph.setEnabled(enabled); ui.isOffline = () => true; // NEW
    ui.editor.setGraphXml = node => graph.model.setRoot(new w.mxCodec(node.ownerDocument).decode(node).getRoot()); // NEW
    w.eval(fs.readFileSync(path.join(webapp, 'js/trellis-edit-context.js'), 'utf8')); // NEW
    w.eval(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Trellis_Users.js'), 'utf8')); // NEW
    const users = w.Trellis.users; identity.register(users, w, graph); // NEW
    /** A saved fixture re-enters through the native XML decoding and fileLoaded event order. */ // NEW
    function file(xml) { // NEW
        return { // NEW
            data: xml, removeListener() {}, addListener() {}, close() {}, // NEW
            open() { ui.currentPage = { getId: () => 'page-a' }; ui.editor.setGraphXml(w.mxUtils.parseXml(xml).documentElement); }, // NEW
            getMode: () => null, getTitle: () => 'Reset fixture.drawio', isEditable: () => true, isModified: () => false // NEW
        }; // NEW
    } // NEW
    ui.currentFile = file(''); identity.seedProject(users, 'Owner'); // NEW
    const saved = ui.getFileData(); ui.currentFile.data = saved; // NEW
    const edits = []; graph.model.addListener(w.mxEvent.CHANGE, (_sender, event) => edits.push(event.getProperty('edit'))); // NEW
    return { ...h, users, saved, edits, file }; // NEW
}; // NEW
