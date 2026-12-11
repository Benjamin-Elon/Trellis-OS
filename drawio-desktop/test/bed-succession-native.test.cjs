/** Native view-cache, occupancy and stacking checks; no authored model mutations from presentation. */ // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'), path = require('node:path'), test = require('node:test'); // NEW
const { loadPlantTilerMxGraph } = require('./helpers/plant-tiler-mxgraph-harness.cjs'); // NEW

function fixture(t, nested = false) { // NEW
    const h = loadPlantTilerMxGraph(), w = h.window, graph = h.graph, model = graph.getModel(), bed = h.bed(200, 300), groups = []; t.after(() => h.close()); // NEW
    for (let index = 0; index < 2; index++) { // NEW
        const value = w.mxUtils.createXmlDocument().createElement('object'); Object.entries({ tiler_group: '1', plant_name: 'Crop ' + index, plant_count: '1', sow_date: index ? '2026-08-01' : '2026-04-01', harvest_end: index ? '2026-09-01' : '2026-05-01' }).forEach(([key, valueString]) => value.setAttribute(key, valueString)); // NEW
        groups.push(graph.insertVertex(nested ? bed : h.moduleCell, 'succession-' + index, value, nested ? 10 : 210, nested ? 10 : 210, 40, 40, 'fillColor=#ff0000;fillOpacity=100;opacity=100;')); // NEW
    } // NEW
    const frames = new Map(); let sequence = 0; w.requestAnimationFrame = callback => (frames.set(++sequence, callback), sequence); w.cancelAnimationFrame = token => frames.delete(token); // NEW
    function flush() { let count = 0; while (frames.size) { assert.ok(++count < 1000, 'presentation frames settle'); const [token, callback] = frames.entries().next().value; frames.delete(token); callback(w.performance.now()); } } // NEW
    const source = fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins/Bed_Succession_Navigator.js'), 'utf8'); w.eval(source); graph.setSelectionCell(groups[0]); flush(); // NEW
    return { ...h, bedCell: bed, groups, api: graph.__trellisBedSuccessionNavigator, model, flush }; // NEW
} // NEW

test('native bed occupancy includes direct child planting groups', t => { // NEW
    const h = fixture(t, true), occupancy = h.api.getSelectedBedOccupancy(h.groups[0]); // NEW
    assert.equal(occupancy.bedId, h.bedCell.id); assert.deepEqual(Array.from(occupancy.items, item => item.cellId).sort(), h.groups.map(group => group.id).sort()); // NEW
}); // NEW

test('native cached styles reflect succession visibility without changing saved styles', t => { // NEW
    const h = fixture(t), cell = h.groups[1], saved = cell.style, state = h.graph.view.getState(cell); // NEW
    assert.equal(String(h.graph.getCellStyle(cell).fillOpacity), '0'); assert.equal(String(state.style.fillOpacity), '0'); assert.equal(cell.style, saved); // NEW
    h.graph.setSelectionCell(cell); h.flush(); assert.equal(String(h.graph.view.getState(cell).style.fillOpacity), String(h.graph.getCellStyle(cell).fillOpacity)); // NEW
}); // NEW

test('bed selector stacking survives native refresh and later validation', t => { // NEW
    const h = fixture(t), button = [...h.window.document.querySelectorAll('img')].find(node => node.alt === 'Select bed' && node.style.display !== 'none'); assert.ok(button); // NEW
    const order = h.moduleCell.children.slice(); button.click(); h.flush(); h.graph.view.invalidate(); h.graph.view.validate(); // NEW
    const bed = h.graph.view.getState(h.bedCell).shape.node, planting = h.graph.view.getState(h.groups[1]).shape.node; // NEW
    assert.ok(planting.compareDocumentPosition(bed) & h.window.Node.DOCUMENT_POSITION_FOLLOWING, 'selected bed paints after the planting'); assert.deepEqual(h.moduleCell.children, order); // NEW
}); // NEW

test('cluster membership changes retain current dimming and detach retired controls', t => { // NEW
    const h = fixture(t), value = h.groups[1].value.cloneNode(true); value.setAttribute('sow_date', '2026-10-01'); value.setAttribute('harvest_end', '2026-11-01'); // NEW
    const retired = [...h.window.document.querySelectorAll('img')].filter(node => ['Previous planting', 'Next planting'].includes(node.alt)); // NEW
    h.graph.insertVertex(h.moduleCell, 'succession-third', value, 210, 210, 40, 40, 'fillColor=#ff0000;fillOpacity=100;'); h.flush(); // NEW
    assert.equal(String(h.graph.getCellStyle(h.groups[1]).fillOpacity), '0', 'retired cluster cannot restore cells now owned by the new cluster'); // NEW
    assert.ok(retired.every(node => !node.isConnected), 'retiring cluster state also detaches its controls'); // NEW
}); // NEW

test('retired cluster controls are detached even when another cluster reuses its cells', t => { // NEW
    const h = fixture(t), retired = [...h.window.document.querySelectorAll('img')].filter(node => ['Previous planting', 'Next planting'].includes(node.alt)); // NEW
    h.graph.insertVertex(h.moduleCell, 'succession-third', h.groups[1].value.cloneNode(true), 210, 210, 40, 40, ''); h.flush(); // NEW
    assert.ok(retired.length > 0); assert.ok(retired.every(node => !node.isConnected)); // NEW
}); // NEW

test('native graph disposal removes navigator controls from its still-mounted container', t => { // NEW
    const h = fixture(t); assert.ok(h.window.document.querySelector('img[alt="Next planting"]')); h.graph.destroy(); // NEW
    assert.equal(h.window.document.querySelector('img[alt="Next planting"]'), null); assert.equal(h.window.document.querySelector('[data-occupancy-navigator]'), null); // NEW
}); // NEW

test('succession image controls support keyboard focus and activation', t => { // NEW
    const h = fixture(t), next = [...h.window.document.querySelectorAll('img')].find(node => node.alt === 'Next planting' && node.style.display !== 'none'); assert.ok(next); // NEW
    assert.equal(next.tabIndex, 0); assert.equal(next.getAttribute('role'), 'button'); next.focus(); // NEW
    next.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); h.flush(); assert.equal(h.graph.getSelectionCell(), h.groups[1]); // NEW
}); // NEW

test('changing the selected parent detaches controls owned by the old parent', t => { // NEW
    const h = fixture(t), old = [...h.window.document.querySelectorAll('img')].filter(node => ['Previous planting', 'Next planting'].includes(node.alt)); // NEW
    const parent = h.graph.insertVertex(null, 'other-garden', h.moduleCell.value.cloneNode(true), 2500, 0, 2000, 2000); // NEW
    const next = h.groups.map((group, index) => h.graph.insertVertex(parent, 'other-' + index, group.value.cloneNode(true), 210, 210, 40, 40)); // NEW
    h.graph.setSelectionCell(next[0]); h.flush(); assert.ok(old.length); assert.ok(old.every(node => !node.isConnected)); // NEW
}); // NEW
