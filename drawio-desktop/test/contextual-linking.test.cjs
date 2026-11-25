/** Exercise production linking menus, permission preflight, and undo on the real mxGraph model. */ // CHANGE
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'); // CHANGE
const { loadPlantTilerMxGraph } = require('./helpers/plant-tiler-mxgraph-harness.cjs'); // CHANGE
function fixture(t) { // CHANGE
    const h = loadPlantTilerMxGraph(), w = h.window, graph = h.graph, contributors = new Map(), errors = [], denied = new Set(); // CHANGE
    t.after(() => h.close()); h.ui.handleError = error => errors.push(error.message); // CHANGE
    w.TrellisContextMenu = { install() {}, register: value => contributors.set(value.id, value) }; // CHANGE
    graph.__trellisUsers = { canEditCell: cell => !denied.has(cell.id) }; // CHANGE
    w.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins/Vertex_Linking_Standalone.js'), 'utf8')); // CHANGE
    const a = graph.insertVertex(null, 'a', 'Plain A', 10, 10, 30, 30), b = graph.insertVertex(null, 'b', 'Plain B', 60, 10, 30, 30); // CHANGE
    function menu(cells) { // CHANGE
        graph.setSelectionCells(cells); const popup = new w.mxPopupMenu(() => {}), items = [], add = popup.addItem.bind(popup); t.after(() => popup.destroy()); // CHANGE
        popup.addItem = (...args) => { const row = add(...args); items.push({ label: args[0], run: args[2], enabled: args[5], row }); return row; }; // CHANGE
        contributors.get('gardenLinking').addItems(popup); return items; // CHANGE
    } // CHANGE
    const xml = () => w.mxUtils.getXml(new w.mxCodec().encode(graph.getModel())); // CHANGE
    return { ...h, a, b, denied, errors, menu, xml }; // CHANGE
} // CHANGE
test('read-only linking menus explain denial without converting values or recording undo', t => { // CHANGE
    const h = fixture(t); h.graph.setEnabled(false); h.undoManager.clear(); const before = h.xml(), items = h.menu([h.a]); // CHANGE
    const primary = items.find(item => item.label.startsWith('Mark as Primary')); assert.equal(primary.enabled, false); assert.match(primary.row.textContent, /Editing is disabled/); // CHANGE
    primary.run(); assert.equal(h.xml(), before); assert.equal(h.a.value, 'Plain A'); assert.equal(h.undoManager.history.length, 0); assert.equal(h.errors.length, 1); // CHANGE
}); // CHANGE
test('linking is atomic for mixed permissions, rechecks stale menus, and undoes as one command', t => { // CHANGE
    const h = fixture(t); h.undoManager.clear(); let link = h.menu([h.a, h.b]).find(item => item.label.startsWith('Link Selected')); const before = h.xml(); // CHANGE
    h.denied.add(h.b.id); link.run(); assert.equal(h.xml(), before); assert.equal(h.undoManager.history.length, 0); // CHANGE
    link = h.menu([h.a, h.b]).find(item => item.label.startsWith('Link Selected')); assert.equal(link.enabled, false); // CHANGE
    h.denied.clear(); link = h.menu([h.a, h.b]).find(item => item.label.startsWith('Link Selected')); link.run(); // CHANGE
    assert.equal(h.a.value.getAttribute('linkedTo'), h.b.id); assert.equal(h.b.value.getAttribute('linkedTo'), h.a.id); assert.equal(h.undoManager.history.length, 1); // CHANGE
    h.undoManager.undo(); assert.equal(h.xml(), before); // CHANGE
}); // CHANGE
test('unlink checks unselected partners and deleted targets before any write', t => { // CHANGE
    const h = fixture(t); h.menu([h.a, h.b]).find(item => item.label.startsWith('Link Selected')).run(); h.undoManager.clear(); h.denied.add(h.b.id); // CHANGE
    const unlink = h.menu([h.a]).find(item => item.label.startsWith('Remove Links')); const before = h.xml(); assert.equal(unlink.enabled, false); unlink.run(); // CHANGE
    assert.equal(h.xml(), before); assert.equal(h.undoManager.history.length, 0); // CHANGE
    h.denied.clear(); const primary = h.menu([h.a, h.b]).find(item => item.label.startsWith('Mark as Primary')); h.graph.removeCells([h.b]); h.undoManager.clear(); const removed = h.xml(); // CHANGE
    primary.run(); assert.equal(h.xml(), removed); assert.equal(h.undoManager.history.length, 0); // CHANGE
}); // CHANGE

test('primary changes remain one undoable command and menu reads stay pure', t => { // CHANGE
    const h = fixture(t); h.undoManager.clear(); const before = h.xml(), items = h.menu([h.a, h.b]); assert.equal(h.xml(), before); assert.equal(h.undoManager.history.length, 0); // CHANGE
    items.find(item => item.label.startsWith('Mark as Primary')).run(); assert.equal(h.a.value.getAttribute('manualLinkPrimary'), '1'); assert.equal(h.b.value.getAttribute('manualLinkPrimary'), '1'); assert.equal(h.undoManager.history.length, 1); // CHANGE
    h.undoManager.undo(); assert.equal(h.xml(), before); // CHANGE
}); // CHANGE
