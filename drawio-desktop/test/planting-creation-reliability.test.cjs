const assert = require('node:assert/strict'); // CHANGE
const fs = require('node:fs'); // CHANGE
const path = require('node:path'); // CHANGE
const test = require('node:test'); // CHANGE
const { loadPlantTilerMxGraph } = require('./helpers/plant-tiler-mxgraph-harness.cjs'); // CHANGE
const plugins = path.join(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins'); // CHANGE

/** Run real deferred module parenting alongside the production planting factory and mxGraph history. */ // CHANGE
function fixture() { // CHANGE
    const h = loadPlantTilerMxGraph(); // CHANGE
    h.window.eval(fs.readFileSync(path.join(plugins, 'Modules_Standalone.js'), 'utf8')); // CHANGE
    h.bedCell = h.bed(150, 300); // CHANGE
    h.proposal = h.tiler.proposePlantingGeometry({ bedCell: h.bedCell, fillAvailableBed: true, spacingXCm: 30, spacingYCm: 30 }); // CHANGE
    h.circles = () => Object.values(h.graph.model.cells).filter(cell => cell.getAttribute?.('plant_tiler') === '1'); // CHANGE
    h.create = (proposal = h.proposal) => h.tiler.createPlantingFromProposal({ moduleCell: h.moduleCell, proposal, attributes: { plant_name: 'Basil', plant_abbr: 'BAS', plant_yield: '0.1' } }, { select: false }); // CHANGE
    h.flush = () => new Promise(resolve => h.window.setTimeout(resolve, 40)); // CHANGE
    return h; // CHANGE
} // CHANGE

test('queued Garden Settings reports missing reference setup through the host error handler', async t => { // NEW
    const h = loadPlantTilerMxGraph(); t.after(() => h.close()); const jobs = [], errors = []; h.ui.handleError = error => errors.push(error.message); // NEW
    const timeout = h.window.setTimeout.bind(h.window); h.window.setTimeout = (fn, ms, ...args) => ms === 0 ? (jobs.push(() => fn(...args)), jobs.length) : timeout(fn, ms, ...args); // NEW
    h.graph.fireEvent(new h.window.mxEventObject('usl:gardenModuleNeedsSettings', 'cell', h.moduleCell)); // NEW
    while (jobs.length) jobs.shift()(); await new Promise(resolve => setImmediate(resolve)); // NEW
    assert.ok(errors.some(message => /Reference data is still loading/.test(message))); // NEW
}); // NEW

test('one proposal creates only final circles, honors deferred selection, and round-trips with LOD and history', async () => { // CHANGE
    const h = fixture(); // CHANGE
    try { // CHANGE
        h.graph.setSelectionCell(h.bedCell); h.undoManager.clear(); // CHANGE
        const added = []; // CHANGE
        h.graph.addListener(h.window.mxEvent.CELLS_ADDED, (_sender, event) => added.push(...event.getProperty('cells').filter(cell => cell.getAttribute?.('plant_tiler') === '1'))); // CHANGE
        const group = h.create(); // CHANGE
        assert.equal(added.length, h.proposal.plantCount); assert.ok(added.every(cell => cell.getAttribute('label') === 'BAS')); // CHANGE
        await h.flush(); // CHANGE
        assert.equal(h.graph.getSelectionCell(), h.bedCell); // CHANGE
        assert.equal(h.circles().length, h.proposal.plantCount); assert.ok(h.circles().every(cell => cell.parent === group)); // CHANGE
        h.undoManager.undo(); await h.flush(); assert.equal(h.graph.model.getCell(group.id), undefined); assert.equal(h.circles().length, 0); // CHANGE
        h.undoManager.redo(); await h.flush(); assert.equal(h.circles().length, h.proposal.plantCount); // CHANGE
        h.tiler.setPlantingGroupDetail(group, false); await h.flush(); assert.equal(h.circles().length, 0); // CHANGE
        h.tiler.setPlantingGroupDetail(group, true); await h.flush(); assert.equal(h.circles().length, h.proposal.plantCount); // CHANGE
        const xml = h.window.mxUtils.getXml(new h.window.mxCodec().encode(h.graph.model)); // CHANGE
        const restored = new h.window.mxGraphModel(); new h.window.mxCodec().decode(h.window.mxUtils.parseXml(xml).documentElement, restored); // CHANGE
        const circles = Object.values(restored.cells).filter(cell => cell.getAttribute?.('plant_tiler') === '1'); // CHANGE
        assert.equal(circles.length, h.proposal.plantCount); assert.ok(circles.every(cell => cell.parent.id === group.id)); // CHANGE
    } finally { h.close(); } // CHANGE
}); // CHANGE

test('deferred module callbacks cannot resurrect circles replaced by retile, removed groups, or immediate Undo', async () => { // CHANGE
    const h = fixture(); // CHANGE
    try { // CHANGE
        const group = h.create(); // CHANGE
        h.tiler.retileGroup(h.graph, group); // CHANGE: replace the first set before its deferred parenting runs.
        await h.flush(); // CHANGE
        assert.equal(h.circles().length, h.proposal.plantCount); assert.ok(h.circles().every(cell => cell.parent === group)); // CHANGE
        h.graph.removeCells([group]); await h.flush(); assert.equal(h.circles().length, 0); // CHANGE
        h.undoManager.clear(); const next = h.create(); h.undoManager.undo(); await h.flush(); // CHANGE
        assert.equal(h.graph.model.getCell(next.id), undefined); assert.equal(h.circles().length, 0); // CHANGE
    } finally { h.close(); } // CHANGE
}); // CHANGE

test('proposals above the personal circle budget generate one summary without first expanding circles', async () => { // CHANGE: current rendering admission is a personal setting rather than an authored proposal flag.
    const h = fixture(); // CHANGE
    try { // CHANGE
        h.window.TrellisPerformance.install(h.ui).set({ perPlanting: 1, total: 1 }); // CHANGE: exercise the actual production admission boundary.
        const added = []; h.graph.addListener(h.window.mxEvent.CELLS_ADDED, (_sender, event) => added.push(...event.getProperty('cells'))); // CHANGE
        const group = h.create({ ...h.proposal, lodCollapsed: true }); await h.flush(); // CHANGE
        assert.equal(added.filter(cell => cell.getAttribute?.('plant_tiler') === '1').length, 0); // CHANGE
        assert.equal(h.graph.getChildVertices(group).filter(cell => cell.getAttribute('lod_summary') === '1').length, 1); // CHANGE
    } finally { h.close(); } // CHANGE
}); // CHANGE

test('a layout save repairs duplicate slots and Undo restores exactly the previous children', t => { // NEW
    const h = fixture(); t.after(() => h.close()); // NEW
    const group = h.create(), original = h.circles(); // NEW
    h.graph.addCells(h.graph.cloneCells(original), group); // NEW
    assert.equal(group.getChildCount(), original.length * 2); // NEW
    const before = h.window.mxUtils.getXml(h.ui.getXmlFileData()); h.undoManager.clear(); // NEW
    h.tiler.retileGroup(h.graph, group, { preferInPlace: true }); // NEW
    assert.equal(group.getChildCount(), original.length); // NEW
    assert.equal(new Set(group.children.map(c => c.getAttribute('tile_r') + ',' + c.getAttribute('tile_c'))).size, original.length); // NEW
    h.undoManager.undo(); assert.equal(h.window.mxUtils.getXml(h.ui.getXmlFileData()), before); // NEW
    h.undoManager.redo(); assert.equal(group.getChildCount(), original.length); // NEW
}); // NEW

test('failed or incomplete child replacement restores the previous layout without an undo entry', t => { // NEW
    const h = fixture(); t.after(() => h.close()); // NEW
    const group = h.create(), graph = h.graph, first = group.getChildAt(0); // NEW
    const snapshot = () => h.window.mxUtils.getXml(h.ui.getXmlFileData()); // NEW
    const before = snapshot(); h.undoManager.clear(); // NEW
    const { removeCells, addCells, isCellDeletable } = graph; // NEW
    for (const failure of ['denied', 'partial', 'throw', 'missing', 'duplicate']) { // NEW
        graph.isCellDeletable = failure === 'denied' ? () => false : isCellDeletable; // NEW
        graph.removeCells = function (cells) { // NEW
            if (failure === 'partial') return removeCells.call(this, cells.slice(1)); // NEW
            if (failure === 'throw') throw new Error('Injected removal failure'); // NEW
            return removeCells.apply(this, arguments); // NEW
        }; // NEW
        graph.addCells = function (cells, parent) { // NEW
            if (failure === 'missing') return addCells.call(this, cells.slice(1), parent); // NEW
            if (failure === 'duplicate') cells[1].setAttribute('tile_c', '0'); // NEW
            return addCells.apply(this, arguments); // NEW
        }; // NEW
        assert.throws(() => h.tiler.retileGroup(graph, group), /planting layout|Injected removal failure/i, failure); // NEW
        assert.equal(snapshot(), before, failure); assert.equal(group.getChildAt(0), first); // NEW
        assert.equal(h.undoManager.history.length, 0); // NEW
    } // NEW
    Object.assign(graph, { removeCells, addCells, isCellDeletable }); // NEW
    h.tiler.retileGroup(graph, group); assert.equal(group.getChildCount(), h.proposal.plantCount); // NEW
}); // NEW

test('failed circle generation removes the provisional group and its pending additions', async () => { // CHANGE
    const h = fixture(); // CHANGE
    try { // CHANGE
        const addCells = h.graph.addCells; // CHANGE
        h.graph.addCells = function (cells) { const result = addCells.apply(this, arguments); if (cells.some(cell => cell.getAttribute?.('plant_tiler') === '1')) throw new Error('Injected rendering failure'); return result; }; // CHANGE
        assert.throws(() => h.create(), /Injected rendering failure/); // CHANGE
        h.graph.addCells = addCells; await h.flush(); // CHANGE
        assert.equal(h.circles().length, 0); assert.equal(Object.values(h.graph.model.cells).filter(cell => cell.getAttribute?.('tiler_group') === '1').length, 0); // CHANGE
        const group = h.create(); await h.flush(); assert.ok(h.circles().every(cell => cell.parent === group)); // CHANGE
    } finally { h.close(); } // CHANGE
}); // CHANGE
