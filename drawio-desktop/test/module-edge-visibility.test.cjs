/** Exercise cluster eligibility on the shipped model, renderer, attachment guard and XML codec. */ // CHANGE
const test = require('node:test'); // CHANGE
const assert = require('node:assert/strict'); // CHANGE
const fs = require('node:fs'); // CHANGE
const path = require('node:path'); // CHANGE
const { JSDOM } = require('jsdom'); // CHANGE
const webapp = path.resolve(__dirname, '../drawio/src/main/webapp'); // CHANGE
const runtime = fs.readFileSync(path.join(webapp, 'js/app.min.js'), 'utf8'); // CHANGE

/** Stub browser layout only; insertion, filtering, undo and rendering use production mechanics. */ // CHANGE
function fixture(t, install = true) { // CHANGE
    const dom = new JSDOM('<!doctype html><div id="graph" style="position:relative;width:1000px;height:800px"></div>', { url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true }); // CHANGE
    const w = dom.window; w.mxLoadResources = false; w.mxLoadStylesheets = false; w.urlParams = {}; // CHANGE
    w.HTMLCanvasElement.prototype.getContext = () => ({ fillRect() {}, getImageData: () => ({ data: [0, 0, 0, 255] }) }); // CHANGE
    w.HTMLCanvasElement.prototype.toDataURL = () => ''; w.SVGElement.prototype.getBBox = () => ({ x: 0, y: 0, width: 100, height: 24 }); // CHANGE
    w.HTMLElement.prototype.scrollIntoView = function () {}; w.eval(fs.readFileSync(path.join(webapp,'js/trellis-personal-preferences.js'),'utf8')); w.eval(runtime); // CHANGE: load the same prerequisite as the production shell. // CHANGE
    const graph = new w.Graph(w.document.getElementById('graph')), model = graph.model, editor = new w.mxEventSource(), undo = new w.mxUndoManager(); // CHANGE
    editor.graph = graph; editor.undoManager = undo; // CHANGE
    const ui = { editor, actions: { get: () => null, addAction: () => ({}) }, menus: { get: () => null }, hoverIcons: new w.HoverIcons(graph) }; // CHANGE
    ui.getXmlFileData = () => new w.mxCodec().encode(model); ui.getFileData = () => w.mxUtils.getXml(ui.getXmlFileData()); const xml = () => ui.getFileData(); // CHANGE: read through the installed authored-view encoder after personal folding.
    w.eval(require('./helpers/fixture-source.cjs').pluginRuntime());
    w.eval(fs.readFileSync(path.join(webapp, 'js/trellis-local-view.js'), 'utf8')); w.TrellisLocalView.install(ui); // CHANGE: production folds and filter changes stay outside document Undo/Redo.
    w.Draw = { loadPlugin: callback => callback(ui) }; // CHANGE
    const load = () => { for (const name of ['Modules_Standalone.js', 'Trellis_UI_Cleanup.js']) w.eval(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins', name), 'utf8')); }; // CHANGE
    if (install) load(); // CHANGE
    model.addListener(w.mxEvent.UNDO, (_sender, event) => undo.undoableEditHappened(event.getProperty('edit'))); // CHANGE
    t.after(() => { ui.hoverIcons.reset(); graph.destroy(); w.close(); }); // CHANGE
    const point = (x, y) => new w.mxPoint(x, y); // CHANGE
    function transaction(operation) { model.beginUpdate(); try { return operation(); } finally { model.endUpdate(); } } // CHANGE
    function vertex(parent = null, x = 100) { return graph.insertVertex(parent, null, '', x, 100, 100, 60); } // CHANGE
    function module(id, city, x) { // CHANGE
        const value = w.mxUtils.createXmlDocument().createElement('object'); // CHANGE
        for (const [key, entry] of Object.entries({ label: id, garden_module: '1', city_id: city, city_name: city })) value.setAttribute(key, entry); // CHANGE
        return graph.insertVertex(null, id, value, x, 20, 500, 400, 'swimlane;module=1;collapsible=1;'); // CHANGE
    } // CHANGE
    function edge(source = null, target = null, parent = null, style = 'edgeStyle=orthogonalEdgeStyle;') { // CHANGE
        return transaction(() => { // CHANGE
            const cell = graph.insertEdge(parent, null, '', source, target, style), geometry = cell.geometry.clone(); // CHANGE
            if (!source) geometry.setTerminalPoint(point(250, 220), true); // CHANGE
            if (!target) geometry.setTerminalPoint(point(380, 270), false); // CHANGE
            model.setGeometry(cell, geometry); return cell; // CHANGE
        }); // CHANGE
    } // CHANGE
    function template(style) { const cell = new w.mxCell('', new w.mxGeometry(), style); cell.setEdge(true); cell.geometry.relative = true; cell.geometry.setTerminalPoint(point(0, 0), true); cell.geometry.setTerminalPoint(point(100, 50), false); return cell; } // CHANGE
    function reopen(saved) { const document = w.mxUtils.parseXml(saved); model.setRoot(new w.mxCodec(document).decode(document.documentElement).getRoot()); graph.refresh(); } // CHANGE
    return { w, graph, model, ui, undo, load, xml, point, transaction, vertex, module, edge, template, reopen, clusters: () => graph.__trellisModules.clusters }; // CHANGE
} // CHANGE

/** Eligibility must reach the SVG renderer, rather than merely leave a cell in the document. */ // CHANGE
function painted(h, edge, expected = true) { // CHANGE
    h.graph.view.validate(); const state = h.graph.view.getState(edge); // CHANGE
    assert.equal(!!state?.shape?.node?.isConnected, expected, 'painted edge ' + edge.id); // CHANGE
    if (expected) { // CHANGE
        assert.ok(state.absolutePoints.length >= 2); // CHANGE
        assert.ok(state.absolutePoints.every(p => p && Number.isFinite(p.x) && Number.isFinite(p.y))); // CHANGE
        assert.ok(Array.from(state.shape.node.querySelectorAll('path')).some(node => node.getAttribute('d'))); // CHANGE
    } // CHANGE
} // CHANGE

for (const style of ['edgeStyle=none;', 'edgeStyle=orthogonalEdgeStyle;']) test('loose endpoint combinations and palette imports render: ' + style, t => { // CHANGE
    const h = fixture(t), parent = h.module('visible', 'one', 0), a = h.vertex(parent), b = h.vertex(parent, 300); // CHANGE
    for (const container of [null, parent]) { // CHANGE
        for (const [source, target] of [[a, null], [null, b], [null, null], [a, b]]) painted(h, h.edge(source, target, container, style)); // CHANGE
        const imported = h.graph.importCells([h.template(style)], 30, 40, container)[0]; painted(h, imported); // CHANGE
        assert.equal(h.model.getTerminal(imported, true), null); assert.equal(h.model.getTerminal(imported, false), null); // CHANGE
    } // CHANGE
}); // CHANGE

test('legacy city metadata never excludes containing modules or terminals', t => { // CHANGE
    const h = fixture(t), one = h.module('one', 'one', 0), two = h.module('two', 'two', 650), a = h.vertex(one), b = h.vertex(two); // CHANGE
    const edges = [h.edge(a), h.edge(), h.edge(null, null, two), h.edge(b), h.edge(null, b), h.edge(a, b)]; // CHANGE
    h.graph.clearSelection(); h.undo.clear(); const saved = h.xml(); // CHANGE
    for (const cell of edges) { assert.equal(h.clusters().isRendered(cell), true); painted(h, cell); } // CHANGE
    assert.equal(h.undo.history.length, 0); assert.equal(h.xml(), saved); // CHANGE
}); // CHANGE

/** Exercise the retained neighborhood budget instead of the retired city filter. */ // CHANGE
function excludeDistantModule(h, distant) { // CHANGE
    h.transaction(() => { // CHANGE
        h.graph.foldCells(true, false, [distant]); // CHANGE
        for (let index = 0; index < 1000; index++) { // CHANGE
            const cell = new h.w.mxCell('', new h.w.mxGeometry(0, 0, 1, 1), 'swimlane;module=1;'); // CHANGE
            cell.id = 'neighbor-' + index; cell.vertex = true; cell.collapsed = true; h.model.add(h.graph.getDefaultParent(), cell); // CHANGE
        } // CHANGE
    }); // CHANGE
    assert.equal(h.clusters().isRendered(distant), false); h.undo.clear(); // CHANGE
} // CHANGE

test('collapsed parents and explicit visibility retain native behavior', t => { // CHANGE
    const h = fixture(t), parent = h.module('folded', 'one', 0), child = h.edge(null, null, parent), outside = h.edge(); // CHANGE
    painted(h, child); h.graph.foldCells(true, false, [parent]); painted(h, child, false); painted(h, outside); // CHANGE
    h.graph.foldCells(false, false, [parent]); painted(h, child); // CHANGE
    h.model.setVisible(outside, false); painted(h, outside, false); h.model.setVisible(outside, true); painted(h, outside); // CHANGE
}); // CHANGE

test('neighborhood exclusion also hides loose edges owned by or attached to excluded modules', t => { // CHANGE
    const h = fixture(t), root = new h.w.mxCell(), layer = new h.w.mxCell(); root.insert(layer); // CHANGE
    h.graph.view.setRendering(false); // CHANGE: exercise the real 1,000-cluster policy without painting a large fixture.
    for (let index = 0; index < 1001; index++) { // CHANGE
        const value = h.w.mxUtils.createXmlDocument().createElement('object'); value.setAttribute('label', 'Module ' + index); // CHANGE
        const cell = new h.w.mxCell(value, new h.w.mxGeometry(index * 600, 0, 500, 400), 'swimlane;module=1;'); cell.id = 'module-' + index; cell.setVertex(true); cell.collapsed = true; layer.insert(cell); // CHANGE
    } // CHANGE
    h.model.setRoot(root); // CHANGE
    const modules = h.clusters().listModules(), visible = modules.find(cell => h.clusters().isRendered(cell)), excluded = modules.find(cell => !h.clusters().isRendered(cell)); // CHANGE
    assert.ok(visible && excluded); assert.equal(h.clusters().snapshot().rendered.length, 1000); // CHANGE
    assert.equal(h.clusters().isRendered(h.edge()), true); assert.equal(h.clusters().isRendered(h.edge(null, null, visible)), true); // CHANGE
    for (const edge of [h.edge(null, null, excluded), h.edge(excluded), h.edge(null, excluded), h.edge(visible, excluded)]) assert.equal(h.clusters().isRendered(edge), false); // CHANGE
}); // CHANGE

test('native reconnection and disconnection replace painted states without hiding loose ends', t => { // CHANGE
    const h = fixture(t), a = h.vertex(), b = h.vertex(null, 450), edge = h.edge(a), constraint = new h.w.mxConnectionConstraint(); // CHANGE
    const original = h.graph.view.getState(edge).shape.node; // CHANGE
    h.graph.connectCell(edge, b, false, constraint); painted(h, edge); // CHANGE
    h.transaction(() => { const geometry = edge.geometry.clone(); geometry.setTerminalPoint(h.point(450, 250), false); h.model.setGeometry(edge, geometry); h.graph.connectCell(edge, null, false, constraint); }); // CHANGE
    painted(h, edge); assert.equal(edge.target, null); // CHANGE
    h.graph.connectCell(edge, b, false, constraint); painted(h, edge); h.graph.refresh(); painted(h, edge); // CHANGE
    assert.equal(original.isConnected, false); // CHANGE
    assert.equal(h.graph.view.states.getValues().filter(state => state.cell === edge).length, 1); // CHANGE
}); // CHANGE

test('loose edge creation and preceding movement undo and redo independently', t => { // CHANGE
    const h = fixture(t), a = h.vertex(); h.undo.clear(); // CHANGE
    h.graph.moveCells([a], 20, 0); const edge = h.edge(a), id = edge.id; painted(h, edge); // CHANGE
    assert.equal(h.undo.history.length, 2); h.undo.undo(); assert.equal(h.model.getCell(id), undefined); assert.equal(a.geometry.x, 120); // CHANGE
    h.undo.undo(); assert.equal(a.geometry.x, 100); h.undo.redo(); h.undo.redo(); assert.equal(h.model.getCell(id), edge); painted(h, edge); // CHANGE
}); // CHANGE

test('zoom, refresh and save/reopen preserve loose endpoint geometry and SVG paths', t => { // CHANGE
    const h = fixture(t), a = h.vertex(), edges = [h.edge(a), h.edge(null, a), h.edge()]; // CHANGE
    const geometries = edges.map(cell => cell.geometry.clone()), serialized = edges.map(cell => JSON.stringify(cell.geometry)), saved = h.xml(); // CHANGE
    for (const scale of [0.5, 2, 1]) { h.graph.view.scaleAndTranslate(scale, 17, -9); h.graph.refresh(); edges.forEach(cell => painted(h, cell)); } // CHANGE
    assert.deepEqual(edges.map(cell => JSON.stringify(cell.geometry)), serialized); assert.equal(h.xml(), saved); // CHANGE
    h.reopen(saved); edges.forEach((cell, index) => { const reopened = h.model.getCell(cell.id); painted(h, reopened); assert.ok(reopened.geometry.equals(geometries[index])); }); // CHANGE: the native codec represents persisted booleans as 0/1.
}); // CHANGE

test('filtered exports include eligible loose edges while normal saves retain excluded cells', t => { // CHANGE
    const h = fixture(t), one = h.module('one', 'one', 0), two = h.module('two', 'two', 650), a = h.vertex(one), b = h.vertex(two); // CHANGE
    const keep = [h.edge(a), h.edge(null, a), h.edge()], exclude = [h.edge(b), h.edge(null, b), h.edge(null, null, two), h.edge(a, b)]; // CHANGE
    excludeDistantModule(h, two); // CHANGE
    const node = h.clusters().exportModel(), exported = new h.w.mxCodec(node.ownerDocument).decode(node), saved = h.xml(); // CHANGE
    keep.forEach(cell => assert.ok(exported.getCell(cell.id), cell.id)); // CHANGE
    exclude.forEach(cell => assert.equal(exported.getCell(cell.id), undefined, cell.id)); // CHANGE
    for (const cell of [...keep, ...exclude]) assert.ok(saved.includes('id="' + cell.id + '"')); // CHANGE
    h.reopen(saved); for (const cell of [...keep, ...exclude]) assert.ok(h.model.getCell(cell.id)); // CHANGE
}); // CHANGE

test('hit testing finds visible free edges and skips edges in excluded modules', t => { // CHANGE
    const h = fixture(t), one = h.module('one', 'one', 0), two = h.module('two', 'two', 650); // CHANGE
    const free = h.edge(null, null, null, 'edgeStyle=none;'), owned = h.edge(null, null, two, 'edgeStyle=none;'); // CHANGE
    assert.equal(h.graph.getCellAt(315, 245, null, false, true), free); // CHANGE
    assert.equal(h.graph.getCellAt(965, 265, null, false, true), owned); // CHANGE
    excludeDistantModule(h, two); // CHANGE
    assert.equal(h.graph.getCellAt(315, 245, null, false, true), free); // CHANGE
    assert.equal(h.graph.getCellAt(965, 265, null, false, true), null); // CHANGE
}); // CHANGE

test('a preexisting saved diagram recovers loose edges when the plugins load', t => { // CHANGE
    const old = fixture(t, false), a = old.vertex(), edges = [old.edge(a), old.edge(null, a), old.edge()], saved = old.xml(); // CHANGE
    const h = fixture(t); h.reopen(saved); h.undo.clear(); // CHANGE
    for (const cell of edges) painted(h, h.model.getCell(cell.id)); // CHANGE
    assert.ok(h.w.mxUtils.parseXml(h.xml()).documentElement.isEqualNode(h.w.mxUtils.parseXml(saved).documentElement)); assert.equal(h.undo.history.length, 0); // CHANGE: XML attribute ordering is not document content.
}); // CHANGE

test('missing endpoint geometry remains invalid for native rendering', t => { // CHANGE
    const h = fixture(t), edge = h.graph.insertEdge(null, null, '', null, null); // CHANGE
    assert.equal(h.clusters().isRendered(edge), true); painted(h, edge, false); // CHANGE
}); // CHANGE
