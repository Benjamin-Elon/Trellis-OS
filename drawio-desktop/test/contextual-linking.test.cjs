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
/** Write authored test references through the native model, outside selection assertions. */ // CHANGE
function references(h, cell, ids, attrs = {}) { // CHANGE
    const node = h.window.mxUtils.createXmlDocument().createElement('object'); node.setAttribute('label', cell.id); node.setAttribute('linkedTo', ids.join(',')); // CHANGE
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value)); h.graph.model.setValue(cell, node); // CHANGE
} // CHANGE
const settle = h => new Promise(resolve => h.window.setTimeout(resolve, 10)); // CHANGE

/** Read the same native shape border that selection highlighting paints. */ // CHANGE
function outlineNode(h, cell) { // CHANGE
    const node = h.graph.view.getState(cell)?.shape?.node; // CHANGE
    assert.ok(node, 'Expected a rendered cell: ' + cell.id); // CHANGE
    return node.querySelector('path, rect') || node; // CHANGE
} // CHANGE

test('native shape redraw preserves link outlines synchronously without layout or connector work', async t => { // CHANGE
    const h = fixture(t), { graph } = h; references(h, h.a, [h.b.id]); await settle(h); graph.setSelectionCell(h.a); // CHANGE
    const before = h.xml(), history = h.undoManager.history.length; // CHANGE
    const connectors = [...graph.container.querySelectorAll('*')].filter(node => node.__manualLinkMeta); // CHANGE
    assert.ok(connectors.length, 'The regression must include existing connectors'); // CHANGE
    let writes = 0, validations = 0, redraws = 0; // CHANGE
    const execute = graph.model.execute, validate = graph.view.validate, redraw = graph.cellRenderer.doRedrawShape; // CHANGE
    graph.model.execute = function () { writes++; return execute.apply(this, arguments); }; // CHANGE
    graph.view.validate = function () { validations++; return validate.apply(this, arguments); }; // CHANGE
    graph.cellRenderer.doRedrawShape = function () { redraws++; return redraw.apply(this, arguments); }; // CHANGE
    for (const cell of [h.a, h.b]) { // CHANGE
        graph.cellRenderer.redraw(graph.view.getState(cell), true); // CHANGE
        assert.equal(outlineNode(h, cell).style.stroke, '#2563eb', 'A native paint must return with its highlight restored'); // CHANGE
        assert.equal(outlineNode(h, cell).style.strokeWidth, '3px'); // CHANGE
    } // CHANGE
    assert.deepEqual({ writes, validations, redraws }, { writes: 0, validations: 0, redraws: 2 }); // CHANGE
    assert.deepEqual([...graph.container.querySelectorAll('*')].filter(node => node.__manualLinkMeta), connectors); // CHANGE
    assert.equal(graph.getSelectionCell(), h.a); assert.equal(h.undoManager.history.length, history); assert.equal(h.xml(), before); // CHANGE
}); // CHANGE

test('local presentation and graph refresh retain outlines and deselection restores replacement nodes', async t => { // CHANGE
    const h = fixture(t), { graph } = h; references(h, h.a, [h.b.id]); await settle(h); // CHANGE
    const normal = outlineNode(h, h.b).style.stroke; graph.setSelectionCell(h.a); // CHANGE
    graph.__trellisLocalView.refresh(); // CHANGE
    assert.equal(outlineNode(h, h.b).style.stroke, '#2563eb'); // CHANGE
    const previous = outlineNode(h, h.b); graph.refresh(h.b); // CHANGE
    assert.notEqual(outlineNode(h, h.b), previous, 'Exercise a replacement SVG border'); // CHANGE
    assert.equal(outlineNode(h, h.b).style.stroke, '#2563eb'); // CHANGE
    graph.clearSelection(); assert.equal(outlineNode(h, h.b).style.stroke, normal); // CHANGE
}); // CHANGE

test('deselection restores a border style edited while its cell is highlighted', async t => { // CHANGE
    const h = fixture(t), { graph } = h; references(h, h.a, [h.b.id]); await settle(h); graph.setSelectionCell(h.a); // CHANGE
    graph.setCellStyles('strokeColor', '#aa3300', [h.b]); graph.setCellStyles('strokeWidth', '5', [h.b]); // CHANGE
    assert.equal(outlineNode(h, h.b).style.stroke, '#2563eb'); // CHANGE
    graph.clearSelection(); // CHANGE
    assert.equal(outlineNode(h, h.b).style.stroke, '#aa3300'); // CHANGE
    assert.equal(outlineNode(h, h.b).style.strokeWidth, ''); assert.equal(outlineNode(h, h.b).getAttribute('stroke-width'), '5'); // CHANGE: native width belongs to the SVG attribute; the highlight's inline override must be removed.
}); // CHANGE

test('role multi-selection preserves primary colors after revalidation and clears unsupported selections', async t => { // CHANGE
    const h = fixture(t), { graph } = h; graph.setCellStyles('role_card', '1', [h.a, h.b]); // CHANGE
    references(h, h.a, [h.b.id], { manualLinkPrimary: '1' }); references(h, h.b, [h.a.id]); await settle(h); // CHANGE
    graph.setSelectionCells([h.a, h.b]); graph.view.revalidate(); // CHANGE
    assert.equal(outlineNode(h, h.a).style.stroke, '#ffd400'); assert.equal(outlineNode(h, h.b).style.stroke, '#2563eb'); // CHANGE
    graph.setSelectionCells([h.a, h.moduleCell]); // CHANGE
    assert.notEqual(outlineNode(h, h.a).style.stroke, '#ffd400'); assert.notEqual(outlineNode(h, h.b).style.stroke, '#2563eb'); // CHANGE
}); // CHANGE

test('preview states do not steal the live outline cache and graph destruction respects later hooks', async t => { // CHANGE
    const h = fixture(t), { graph } = h; references(h, h.a, [h.b.id]); await settle(h); // CHANGE
    const normal = outlineNode(h, h.a).style.stroke; graph.setSelectionCell(h.a); // CHANGE
    const state = graph.view.getState(h.a), preview = state.clone(); // CHANGE
    preview.shape = graph.cellRenderer.createShape(preview); graph.cellRenderer.initializeShape(preview); // CHANGE
    graph.cellRenderer.redraw(preview, true); // CHANGE
    assert.equal((preview.shape.node.querySelector('path, rect') || preview.shape.node).style.stroke, normal); // CHANGE
    assert.equal(outlineNode(h, h.a).style.stroke, '#2563eb'); // CHANGE
    graph.cellRenderer.destroy(preview); // CHANGE
    const retired = state.clone(); retired.cell = h.a.clone(); retired.cell.id = h.a.id; // CHANGE: a stale state can carry the ID of a different live cell.
    retired.shape = graph.cellRenderer.createShape(retired); graph.cellRenderer.initializeShape(retired); graph.cellRenderer.redraw(retired, true); // CHANGE
    assert.equal((retired.shape.node.querySelector('path, rect') || retired.shape.node).style.stroke, normal); graph.cellRenderer.destroy(retired); // CHANGE
    const painted = outlineNode(h, h.a), installed = graph.cellRenderer.doRedrawShape; // CHANGE
    function laterRendererHook() { return installed.apply(this, arguments); } // CHANGE
    graph.cellRenderer.doRedrawShape = laterRendererHook; graph.destroy(); // CHANGE
    assert.equal(graph.cellRenderer.doRedrawShape, laterRendererHook, 'Destroy must preserve a later plugin hook'); // CHANGE
    assert.equal(painted.style.stroke, normal, 'Destroy must release the live visual override'); // CHANGE
}); // CHANGE

test('graph destruction releases the highlight renderer hook when it still owns the method', async t => { // CHANGE
    const h = fixture(t), { graph } = h; references(h, h.a, [h.b.id]); await settle(h); graph.setSelectionCell(h.a); // CHANGE
    const installed = graph.cellRenderer.doRedrawShape; graph.destroy(); // CHANGE
    assert.notEqual(graph.cellRenderer.doRedrawShape, installed); // CHANGE
}); // CHANGE

test('same-board task sibling outlines retain their thinner width after redraw', async t => { // CHANGE
    const h = fixture(t), { graph } = h; // CHANGE
    const board = graph.insertVertex(null, 'sibling-board', 'Board', 100, 100, 300, 200); // CHANGE
    const group = graph.insertVertex(null, 'sibling-source', 'Planting', 500, 100, 80, 60); // CHANGE
    references(h, board, [], { board_key: 'KANBAN_BOARD' }); references(h, group, [h.a.id, h.b.id], { tiler_group: '1' }); // CHANGE
    graph.model.add(board, h.a); graph.model.add(board, h.b); // CHANGE
    references(h, h.a, [group.id], { kanban_card: '1' }); references(h, h.b, [group.id], { kanban_card: '1' }); await settle(h); // CHANGE
    graph.setSelectionCell(h.a); assert.equal(outlineNode(h, h.b).style.strokeWidth, '1.5px'); // CHANGE
    graph.cellRenderer.redraw(graph.view.getState(h.b), true); // CHANGE
    assert.equal(outlineNode(h, h.b).style.stroke, '#2563eb'); assert.equal(outlineNode(h, h.b).style.strokeWidth, '1.5px'); // CHANGE
}); // CHANGE

test('style undo and redo preserve the active outline and restore the current authored border on deselection', async t => { // CHANGE
    const h = fixture(t), { graph } = h; references(h, h.a, [h.b.id]); await settle(h); // CHANGE
    const normal = outlineNode(h, h.b).style.stroke; h.undoManager.clear(); graph.setSelectionCell(h.a); // CHANGE
    graph.setCellStyles('strokeColor', '#aa3300', [h.b]); h.undoManager.undo(); // CHANGE
    assert.equal(outlineNode(h, h.b).style.stroke, '#2563eb'); graph.clearSelection(); assert.equal(outlineNode(h, h.b).style.stroke, normal); // CHANGE
    graph.setSelectionCell(h.a); h.undoManager.redo(); // CHANGE
    assert.equal(outlineNode(h, h.b).style.stroke, '#2563eb'); graph.clearSelection(); assert.equal(outlineNode(h, h.b).style.stroke, '#aa3300'); // CHANGE
}); // CHANGE

test('hidden and deleted linked cells do not leave an outline on a later cell with the same ID', async t => { // CHANGE
    const h = fixture(t), { graph } = h; references(h, h.a, [h.b.id]); await settle(h); // CHANGE
    const normal = outlineNode(h, h.b).style.stroke; graph.setSelectionCell(h.a); graph.model.setVisible(h.b, false); // CHANGE
    graph.clearSelection(); graph.model.setVisible(h.b, true); assert.equal(outlineNode(h, h.b).style.stroke, normal); // CHANGE
    graph.removeCells([h.b]); // CHANGE
    const replacement = graph.insertVertex(null, h.b.id, 'Replacement', 60, 10, 30, 30, 'strokeColor=#993388;'); graph.view.revalidate(); // CHANGE
    assert.equal(outlineNode(h, replacement).style.stroke, '#993388'); // CHANGE
}); // CHANGE

test('selection, role highlights, refresh and zoom never transact or repair authored references', async t => { // CHANGE
    const h = fixture(t), { graph, window: w } = h, model = graph.model; // CHANGE
    const edge = graph.insertEdge(null, 'not-a-vertex', '', h.a, h.b); model.setVisible(h.b, false); // CHANGE
    references(h, h.a, [h.b.id, edge.id, 'missing'], { manualLinkPrimary: '1' }); references(h, h.b, ['missing-too']); // CHANGE
    const role = graph.insertVertex(null, 'role', 'Role', 100, 80, 50, 40, 'role_card=1;'); references(h, role, [h.a.id, 'missing-role']); // CHANGE
    graph.setCellStyles('role_card', '1', [h.a]); await settle(h); graph.clearSelection(); await settle(h); // CHANGE
    const surface = w.document.createElement('div'); graph.container.append(surface); surface.addEventListener('mousedown', event => event.stopPropagation()); // CHANGE
    surface.dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true, button: 0 })); // CHANGE: isolate highlighting from the independently tested planting-budget refresh.
    h.undoManager.clear(); const before = h.xml(); let transactions = 0, writes = 0, changes = 0, history = 0, refreshes = 0, revalidations = 0; // CHANGE
    const begin = model.beginUpdate, execute = model.execute, refresh = graph.__trellisLocalView.refresh, revalidate = graph.view.revalidate; // CHANGE
    model.beginUpdate = function () { transactions++; return begin.apply(this, arguments); }; model.execute = function () { writes++; return execute.apply(this, arguments); }; // CHANGE
    model.addListener(w.mxEvent.CHANGE, () => changes++); graph.__trellisLocalView.refresh = function () { refreshes++; return refresh.apply(this, arguments); }; // CHANGE
    graph.view.revalidate = function () { revalidations++; return revalidate.apply(this, arguments); }; // CHANGE
    w.Trellis = { ...w.Trellis, history: { run(metadata, operation) { history++; return operation(); } } }; // CHANGE
    for (const selection of [[h.a], [h.a, role], [h.b], []]) { // CHANGE
        graph.setSelectionCells(selection); graph.fireEvent(new w.mxEventObject('trellisSelectionVisualsRefresh')); await settle(h); // CHANGE
    } // CHANGE
    assert.equal(revalidations, 0, 'highlighting revalidated local view'); // CHANGE
    graph.view.setScale(0.8); await settle(h); const baseline = revalidations; // CHANGE
    graph.setSelectionCells([h.a, role]); graph.view.setScale(1.2); await settle(h); // CHANGE
    assert.equal(revalidations - baseline, baseline, 'selected zoom added a highlight-triggered revalidation'); // CHANGE
    assert.deepEqual({ transactions, writes, changes, history, refreshes }, { transactions: 0, writes: 0, changes: 0, history: 0, refreshes: 0 }); // CHANGE
    assert.equal(h.xml(), before); assert.equal(h.undoManager.history.length, 0); assert.equal(h.b.value.getAttribute('linkedTo'), 'missing-too'); // CHANGE
}); // CHANGE

test('explicit cleanup removes dangling-only and mixed links atomically with complete Undo and Redo', t => { // CHANGE
    for (const mixed of [false, true]) { // CHANGE
        const h = fixture(t), edge = h.graph.insertEdge(null, 'edge', '', h.a, h.b); // CHANGE
        references(h, h.a, ['missing', edge.id, ...(mixed ? [h.b.id] : [])]); if (mixed) references(h, h.b, [h.a.id, 'keep-missing']); // CHANGE
        h.undoManager.clear(); const before = h.xml(), remove = h.menu([h.a]).find(item => item.label.startsWith('Remove Links')); // CHANGE
        assert.ok(remove); assert.notEqual(remove.enabled, false); assert.equal(h.xml(), before, 'opening the menu repaired links'); remove.run(); // CHANGE
        assert.equal(h.a.value.getAttribute('linkedTo'), ''); if (mixed) assert.equal(h.b.value.getAttribute('linkedTo'), 'keep-missing'); // CHANGE
        const after = h.xml(); assert.equal(h.undoManager.history.length, 1); h.undoManager.undo(); assert.equal(h.xml(), before); h.undoManager.redo(); assert.equal(h.xml(), after); // CHANGE
        h.undoManager.clear(); remove.run(); assert.equal(h.xml(), after); assert.equal(h.undoManager.history.length, 0, 'stale no-op cleanup recorded an edit'); // CHANGE
    } // CHANGE
}); // CHANGE

test('cleanup re-resolves live partners at execution and rejects denied, locked or deleted sources', t => { // CHANGE
    const h = fixture(t); references(h, h.a, ['missing']); const stale = h.menu([h.a]).find(item => item.label.startsWith('Remove Links')); // CHANGE
    references(h, h.a, ['missing', h.b.id]); references(h, h.b, [h.a.id]); h.denied.add(h.b.id); h.undoManager.clear(); const before = h.xml(); // CHANGE
    stale.run(); assert.equal(h.xml(), before); assert.equal(h.undoManager.history.length, 0); // CHANGE
    h.denied.clear(); h.denied.add(h.a.id); stale.run(); assert.equal(h.xml(), before); // CHANGE
    h.denied.clear(); const locked = h.graph.isCellLocked; h.graph.isCellLocked = cell => cell === h.b || locked.call(h.graph, cell); stale.run(); assert.equal(h.xml(), before); // CHANGE
    h.graph.isCellLocked = locked; h.graph.removeCells([h.a]); h.undoManager.clear(); const deleted = h.xml(); stale.run(); assert.equal(h.xml(), deleted); assert.equal(h.undoManager.history.length, 0); // CHANGE
}); // CHANGE

test('hidden one-way partners remain valid for rendering data and cleanup permissions', t => { // CHANGE
    const h = fixture(t); references(h, h.a, [h.b.id, 'missing']); h.graph.model.setVisible(h.b, false); h.denied.add(h.b.id); h.undoManager.clear(); // CHANGE
    const before = h.xml(), remove = h.menu([h.a]).find(item => item.label.startsWith('Remove Links')); assert.equal(h.xml(), before); assert.equal(remove.enabled, false); // CHANGE
    remove.run(); assert.equal(h.xml(), before); h.denied.clear(); h.menu([h.a]).find(item => item.label.startsWith('Remove Links')).run(); // CHANGE
    assert.equal(h.a.value.getAttribute('linkedTo'), ''); assert.equal(h.b.value, 'Plain B'); h.undoManager.undo(); assert.equal(h.xml(), before); // CHANGE
}); // CHANGE
test('rendering ignores missing and non-vertex references while retaining one-way and folded targets', async t => { // CHANGE
    const h = fixture(t), { graph, window: w } = h; // CHANGE
    const edge = graph.insertEdge(null, 'edge-reference', '', h.a, h.b), folded = graph.insertVertex(null, 'folded-target', 'Folded', 130, 20, 50, 40, 'collapsible=1;'); // CHANGE
    graph.insertVertex(folded, 'folded-child', 'Child', 5, 10, 10, 10); graph.foldCells(true, false, [folded]); // CHANGE
    references(h, h.a, [h.b.id, folded.id, edge.id, 'missing']); await settle(h); const before = h.xml(); // CHANGE
    graph.setSelectionCell(h.a); graph.view.validate(); await settle(h); // CHANGE
    const targets = Array.from(w.document.querySelectorAll('*')).map(node => node.__manualLinkMeta).filter(Boolean).map(meta => meta.trgId).sort(); // CHANGE
    assert.deepEqual([...new Set(targets)], [h.b.id, folded.id].sort()); assert.equal(h.xml(), before); assert.equal(h.b.value, 'Plain B'); // CHANGE
}); // CHANGE
