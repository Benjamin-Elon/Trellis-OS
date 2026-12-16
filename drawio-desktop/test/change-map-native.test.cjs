/** Authored formatting, native Undo history and rendering-only map projections. */
const test = require('node:test'), assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'), path = require('node:path'); // NEW
const { loadPlantTilerMxGraph } = require('./helpers/plant-tiler-mxgraph-harness.cjs'); // NEW
const plugins = path.resolve(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins'); // NEW
function fixture(t, count = 3, navigatorFirst = null) { // NEW
    const h = loadPlantTilerMxGraph(), w = h.window, model = h.graph.model, frames = new Map(), timers = new Map(); let sequence = 10000; // NEW
    t.after(() => h.close()); h.ui.menus = { get: () => null }; // NEW
    model.beginUpdate(); try { for (let i = 0; i < count; i++) { const value = w.mxUtils.createXmlDocument().createElement('object'); value.setAttribute('label', 'original'); h.graph.insertVertex(h.moduleCell, 'map-' + i, value, i * 20, 20, 10, 10, 'fillColor=#ff0000;strokeColor=#222222;strokeWidth=1;'); } } finally { model.endUpdate(); } // NEW
    const timeout = w.setTimeout.bind(w), clear = w.clearTimeout.bind(w); // NEW
    w.setTimeout = (fn, ms, ...args) => ms === 1000 ? (timers.set(++sequence, () => fn(...args)), sequence) : timeout(fn, ms, ...args); // NEW
    w.clearTimeout = id => { if (!timers.delete(id)) clear(id); }; // NEW
    w.requestAnimationFrame = fn => (frames.set(++sequence, fn), sequence); w.cancelAnimationFrame = id => frames.delete(id); // NEW
    const load = name => w.eval(fs.readFileSync(path.join(plugins, name), 'utf8')); // NEW
    if (navigatorFirst === true) load('Bed_Succession_Navigator.js'); load('Created_Change_Map.js'); if (navigatorFirst === false) load('Bed_Succession_Navigator.js'); // NEW
    h.undoManager.clear(); const renderer = w.Trellis.history._test.components.ChangeMapRenderer; // NEW
    const flush = () => { let limit = 0; while (frames.size) { assert.ok(++limit < 1000); const [id, fn] = frames.entries().next().value; frames.delete(id); fn(); } }; // NEW
    const start = () => { renderer.enable('createdmap'); for (const [id, fn] of [...timers]) { timers.delete(id); fn(); } }; // NEW
    return { ...h, renderer, frames, timers, start, flush, cell: model.getCell('map-0') }; // NEW
} // NEW
test('map rendering preserves authored formatting and the canonical saved model', t => { // NEW
    const h = fixture(t), style = h.cell.style, before = h.window.mxUtils.getXml(h.ui.getXmlFileData()); h.start(); h.flush(); // NEW
    assert.equal(h.cell.style, style); assert.equal(h.window.mxUtils.getXml(h.ui.getXmlFileData()), before); assert.equal(h.undoManager.history.length, 0); // NEW
    assert.notEqual(h.graph.getCellStyle(h.cell).strokeColor, '#222222'); // NEW
    h.graph.setCellStyles('fillColor', '#00ff00', [h.cell]); h.graph.setCellStyles('strokeColor', '#123456', [h.cell]); h.renderer.refresh(); // NEW
    for (const [id, fn] of [...h.timers]) { h.timers.delete(id); fn(); } h.flush(); // NEW
    assert.match(h.cell.style, /fillColor=#00ff00/); assert.match(h.cell.style, /strokeColor=#123456/); h.renderer.clear(); // NEW
    assert.equal(h.graph.getCellStyle(h.cell).fillColor, '#00ff00'); assert.equal(h.graph.getCellStyle(h.cell).strokeColor, '#123456'); // NEW
    const xml = h.window.mxUtils.getXml(h.ui.getXmlFileData()), decoded = new h.window.mxGraphModel(); new h.window.mxCodec().decode(h.window.mxUtils.parseXml(xml).documentElement, decoded); // NEW
    assert.match(decoded.getCell(h.cell.id).style, /fillColor=#00ff00/); assert.match(decoded.getCell(h.cell.id).style, /strokeColor=#123456/); assert.equal(h.cell.value.hasAttribute('origStyle'), false); // NEW
}); // NEW
test('the first native Undo reverses a user edit between production-sized map batches', t => { // NEW
    const h = fixture(t, 305); h.start(); const [id, frame] = h.frames.entries().next().value; h.frames.delete(id); frame(); // NEW
    const value = h.cell.value.cloneNode(true); value.setAttribute('label', 'authored'); h.graph.model.setValue(h.cell, value); h.flush(); // NEW
    assert.equal(h.graph.model.updateLevel, 0); assert.equal(h.graph.__ccMapInternalChange, false); h.undoManager.undo(); assert.equal(h.cell.getAttribute('label'), 'original'); h.undoManager.redo(); assert.equal(h.cell.getAttribute('label'), 'authored'); // NEW
}); // NEW
test('cancelled map frames cannot repaint cleared overrides or mutate authored empty styles', t => { // NEW
    const h = fixture(t, 305); h.cell.style = ''; h.start(); const [id, frame] = h.frames.entries().next().value; h.frames.delete(id); frame(); h.renderer.clear(); h.flush(); // NEW
    assert.equal(h.cell.style, ''); assert.equal(h.graph.getCellStyle(h.cell).strokeColor, h.graph.getStylesheet().getDefaultVertexStyle().strokeColor); assert.equal(h.undoManager.history.length, 0); // NEW
}); // NEW
test('map export projection is transient and page-scoped', t => { // NEW
    const h = fixture(t); h.start(); h.flush(); const vars = h.graph.getExportVariables(), projection = vars.__trellisChangeMapProjection; // NEW
    assert.ok(projection); const rows = Object.values(projection).flat(); assert.ok(rows.some(row => row.id === h.cell.id)); // NEW
    const xml = h.window.mxUtils.getXml(h.ui.getXmlFileData()); assert.ok(!xml.includes('origStyle')); assert.match(xml, /strokeColor=#222222/); // NEW
    h.renderer.clear(); assert.deepEqual(Object.values(h.graph.getExportVariables().__trellisChangeMapProjection).flat(), []); // NEW
}); // NEW
for (const navigatorFirst of [true, false]) test('map strokes compose beneath succession visibility; Navigator first: ' + navigatorFirst, t => { // NEW
    const h = fixture(t, 0, navigatorFirst), w = h.window, groups = []; // NEW
    for (let i = 0; i < 2; i++) { const value = w.mxUtils.createXmlDocument().createElement('object'); // NEW
        for (const [key, text] of Object.entries({ tiler_group: '1', plant_name: 'Crop', plant_count: '1', sow_date: i ? '2026-08-01' : '2026-04-01', harvest_end: i ? '2026-09-01' : '2026-05-01' })) value.setAttribute(key, text); // NEW
        groups.push(h.graph.insertVertex(h.moduleCell, 'succession-' + i, value, 100, 100, 40, 40, 'fillColor=#ff0000;')); // NEW
    } // NEW
    h.graph.setSelectionCell(groups[0]); h.flush(); h.start(); h.flush(); // NEW
    assert.equal(String(h.graph.getCellStyle(groups[1]).fillOpacity), '0'); // NEW
    assert.equal(String(h.graph.getCellStyle(groups[1]).strokeOpacity), '100'); // NEW
    const xml = h.window.mxUtils.getXml(h.ui.getXmlFileData()); // NEW
    const copy = new w.mxGraph(w.document.createElement('div')); new w.mxCodec().decode(w.mxUtils.parseXml(xml).documentElement, copy.model); // NEW
    const projection = h.graph.getExportVariables().__trellisChangeMapProjection; // NEW
    w.TrellisLocalView.applyMapProjection(copy, projection, ''); // NEW
    assert.equal(String(copy.getCellStyle(copy.model.getCell(groups[1].id)).strokeOpacity), '100'); // NEW
    assert.ok(!xml.includes('origStyle')); assert.equal(groups[1].style, 'fillColor=#ff0000;'); copy.destroy(); // NEW
}); // NEW
test('named authored styles survive maps and export styling is isolated by page', t => { // NEW
    const h = fixture(t); h.graph.getStylesheet().putCellStyle('named', { fillColor: '#abcdef', strokeColor: '#123456' }); // NEW
    h.graph.model.setStyle(h.cell, 'named;rounded=1;'); h.undoManager.clear(); h.start(); h.flush(); // NEW
    assert.equal(h.cell.style, 'named;rounded=1;'); assert.equal(h.graph.getCellStyle(h.cell).fillColor, '#abcdef'); // NEW
    const projection = h.graph.getExportVariables().__trellisChangeMapProjection, copy = new h.window.mxGraph(h.window.document.createElement('div')); // NEW
    const value = copy.insertVertex(null, h.cell.id, '', 0, 0, 10, 10, 'strokeColor=#123456;'); // NEW
    h.window.TrellisLocalView.applyMapProjection(copy, projection, 'other-page'); assert.equal(value.style, 'strokeColor=#123456;'); // NEW
    h.window.TrellisLocalView.applyMapProjection(copy, projection, ''); assert.notEqual(copy.getCellStyle(value).strokeColor, '#123456'); // NEW
    h.renderer.clear(); assert.equal(h.graph.getCellStyle(h.cell).strokeColor, '#123456'); assert.equal(h.undoManager.history.length, 0); copy.destroy(); // NEW
}); // NEW

test('scope replacement and owner disposal retire outstanding production batches', t => { // NEW
    const h = fixture(t, 305), other = h.graph.model.getCell('map-304'); h.start(); const [id, frame] = h.frames.entries().next().value; h.frames.delete(id); frame(); // NEW
    h.graph.__ccScope = 'selection'; h.graph.setSelectionCell(h.cell); h.renderer.refresh(); for (const [id, fn] of [...h.timers]) { h.timers.delete(id); fn(); } h.flush(); // NEW
    const projection = Object.values(h.graph.getExportVariables().__trellisChangeMapProjection).flat(); assert.deepEqual(projection.map(item => item.id), [h.cell.id]); assert.equal(h.graph.getCellStyle(other).strokeColor, '#222222'); // NEW
    h.graph.setCellStyles('strokeColor', '#987654', [h.cell]); h.undoManager.undo(); assert.equal(h.cell.style.includes('#987654'), false); h.undoManager.redo(); assert.match(h.cell.style, /#987654/); // NEW
    h.graph.__ccScope = 'diagram'; h.renderer.refresh(); for (const [id, fn] of [...h.timers]) { h.timers.delete(id); fn(); } h.graph.destroy(); h.flush(); // NEW
    assert.equal(h.graph.__ccMode, 'none'); assert.equal(h.graph.getCellStyle(h.cell).strokeColor, '#987654'); assert.equal(h.undoManager.history.length, 1); // NEW
}); // NEW
