const identityFixture = require('./helpers/project-identity-fixture.cjs'); // CHANGE: select authenticated identities in permission fixtures.
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const test = require('node:test'); // NEW
const { loadPlantTilerMxGraph } = require('./helpers/plant-tiler-mxgraph-harness.cjs'); // NEW
const plugins = path.join(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins'); // NEW

/** Build real graph objects; all assertions exercise the production controller and undo manager. */ // NEW
function fixture() { // NEW
    const h = loadPlantTilerMxGraph(); // NEW
    h.value = attrs => { const value = h.window.mxUtils.createXmlDocument().createElement('object'); Object.entries(attrs).forEach(([key, entry]) => value.setAttribute(key, String(entry))); return value; }; // NEW
    h.attrs = (cell, attrs) => { const next = cell.value.cloneNode(true); Object.entries(attrs).forEach(([key, entry]) => entry == null ? next.removeAttribute(key) : next.setAttribute(key, String(entry))); h.graph.model.setValue(cell, next); }; // NEW
    h.group = (id, width = 150, height = 110, garden = h.moduleCell, attrs = {}) => { // NEW
        h.graph.model.beginUpdate(); let group; // NEW
        try { group = h.graph.insertVertex(garden, id, h.value({ tiler_group: '1', plant_abbr: 'RAD', plant_name: 'Radish', spacing_cm: '30', plant_yield: '2', bed_auto_fit: '0', ...attrs }), 200, 200, width, height, 'verticalAlign=top;rotation=30;'); h.tiler.retileGroup(h.graph, group); } finally { h.graph.model.endUpdate(); } // NEW
        return group; // NEW
    }; // NEW
    h.limits = (perPlanting, total) => h.window.TrellisPerformance.install(h.ui).set({ perPlanting, total }); // CHANGE: exercise actual local preferences.
    h.serialize = () => h.window.mxUtils.getXml(h.ui.getXmlFileData()); // CHANGE: assertions compare authored data through the production save boundary.
    h.circles = group => h.graph.getChildVertices(group).filter(child => child.getAttribute('plant_tiler') === '1'); // NEW
    h.count = group => Number(group.getAttribute('plant_count_actual')); // NEW
    h.collapsed = group => group.getAttribute('lod_collapsed') === '1'; // NEW
    h.users = () => { // NEW
        h.window.eval(fs.readFileSync(path.join(plugins, '../../js/trellis-permission-core.js'), 'utf8')); // NEW
        h.window.eval(fs.readFileSync(path.join(plugins, 'Trellis_Users.js'), 'utf8')); // NEW
        identityFixture.register(h.window.Trellis.users, h.window, h.graph); // CHANGE
        const users = h.window.Trellis.users; assert.equal(identityFixture.seedProject(users, 'Alice').ok, true); users.stampCreatedOwner(h.moduleCell); // NEW
        return users; // NEW
    }; // NEW
    return h; // NEW
} // NEW

test('header toggle preserves authored cells and manual layout without save or Undo entries', () => { // CHANGE
    const h = fixture(); // NEW
    try { // NEW
        const group = h.group('crop', 180, 130, h.moduleCell, { disabled_plants: '[[0,0]]' }); // NEW
        assert.ok(h.circles(group).every(child => child.getAttribute('tile_r') !== '0' || child.getAttribute('tile_c') !== '0')); // NEW: verify a genuinely disabled slot, not just persistence of an arbitrary attribute string.
        const tile = h.circles(group)[0], moved = tile.geometry.clone(); moved.x += 2; moved.y += 3; // NEW
        h.graph.model.beginUpdate(); try { h.attrs(tile, { auto: '0', tile_dirty: '1' }); h.graph.model.setGeometry(tile, moved); } finally { h.graph.model.endUpdate(); } // NEW
        h.graph.setSelectionCell(tile); // NEW
        const button = h.window.document.querySelector('.trellis-planting-detail-toggle'); // NEW
        assert.equal(button.getAttribute('aria-label'), 'Show planting summary'); // NEW
        let bubbled = 0; h.graph.container.addEventListener('mousedown', () => bubbled++); // NEW
        button.dispatchEvent(new h.window.MouseEvent('mousedown', { bubbles: true, cancelable: true })); assert.equal(bubbled, 0); // NEW
        const footprint = JSON.stringify(group.geometry), count = h.count(group); h.limits(count, count); h.undoManager.clear(); const before = h.serialize(); // NEW: admission counts only enabled circles, including at the exact hard limit.
        button.click(); assert.equal(h.collapsed(group), true); assert.equal(group.getAttribute('plant_circle_detail_mode'), undefined); assert.equal(h.graph.getSelectionCell(), group); // CHANGE
        assert.equal(JSON.stringify(group.geometry), footprint); assert.equal(h.count(group), count); assert.equal(Number(group.getAttribute('planting_expected_yield_kg')), count * 2); // NEW
        assert.equal(h.serialize(), before); assert.equal(h.undoManager.history.length, 0); // CHANGE
        h.tiler.retileGroup(h.graph, group); assert.equal(h.collapsed(group), true); // NEW
        assert.equal(h.tiler.setPlantingGroupDetail(group, true).ok, true); // NEW
        const restored = h.circles(group).find(child => child.getAttribute('tile_r') === tile.getAttribute('tile_r') && child.getAttribute('tile_c') === tile.getAttribute('tile_c')); // NEW
        assert.ok(Math.abs(restored.geometry.x - moved.x) < 1e-6); assert.ok(Math.abs(restored.geometry.y - moved.y) < 1e-6); assert.equal(restored.getAttribute('auto'), '0'); // NEW: rotation round trips preserve coordinates within floating-point precision.
        assert.equal(group.getAttribute('disabled_plants'), '[[0,0]]'); assert.equal(h.count(group), count); assert.ok(h.circles(group).every(child => child.getAttribute('tile_r') !== '0' || child.getAttribute('tile_c') !== '0')); // NEW
    } finally { h.close(); } // NEW
}); // NEW

test('header follows view changes, remains available to viewers, and is absent from exports', async () => { // CHANGE
    const h = fixture(); // NEW
    try { // NEW
        const group = h.group('crop'); h.graph.setSelectionCell(group); const button = h.window.document.querySelector('.trellis-planting-detail-toggle'), left = button.style.left, before = h.serialize(); // NEW
        h.graph.view.setScale(1.5); h.graph.view.setTranslate(12, 23); await new Promise(resolve => h.window.requestAnimationFrame(resolve)); // NEW
        assert.notEqual(button.style.left, left); assert.equal(button.style.transform, ''); assert.equal(h.serialize(), before); assert.equal(h.graph.view.drawPane.querySelector('.trellis-planting-detail-toggle'), null); // NEW
        h.graph.view.setCurrentRoot(h.moduleCell); await new Promise(resolve => h.window.requestAnimationFrame(resolve)); assert.equal(button.style.display, 'block'); // NEW
        const panLeft = parseInt(button.style.left, 10), panTop = parseInt(button.style.top, 10); h.graph.panGraph(20, 15); await new Promise(resolve => h.window.requestAnimationFrame(resolve)); assert.equal(parseInt(button.style.left, 10), panLeft + 20); assert.equal(parseInt(button.style.top, 10), panTop + 15); h.graph.panGraph(0, 0); // NEW
        h.graph.clearSelection(); assert.equal(button.style.display, 'none'); h.graph.setSelectionCell(group); // NEW
        h.ui.getCurrentFile = () => ({ isEditable: () => false }); h.graph.setEnabled(false); h.graph.__trellisPlantingGroup.overlay.syncSelection(); assert.equal(button.style.display, 'block'); assert.equal(h.tiler.setPlantingGroupDetail(group, false).ok, true); assert.equal(h.serialize(), before); // CHANGE
    } finally { h.close(); } // NEW
}); // NEW

test('local limits handle exact boundaries and zero without changing XML, counts, yield or Undo', () => { // CHANGE
    const h = fixture(); // NEW
    try { // NEW
        const group = h.group('crop'), count = h.count(group), before = h.serialize(), yieldValue = group.getAttribute('planting_expected_yield_kg'); h.undoManager.clear(); // NEW
        h.limits(count, count); h.tiler.setPlantingGroupDetail(group, false); assert.equal(h.tiler.setPlantingGroupDetail(group, true).ok, true); // NEW
        h.limits(count - 1, count); assert.equal(h.collapsed(group), true); assert.match(h.tiler.setPlantingGroupDetail(group, true).reason, /per-planting limit/); // NEW
        h.limits(count, count - 1); assert.match(h.tiler.setPlantingGroupDetail(group, true).reason, /project limit/); // NEW
        h.limits(0, 1000); assert.equal(h.circles(group).length, 0); h.limits(1000, 0); assert.equal(h.circles(group).length, 0); // NEW
        h.limits(count, count); assert.equal(h.collapsed(group), false); assert.equal(h.count(group), count); assert.equal(group.getAttribute('planting_expected_yield_kg'), yieldValue); // NEW
        assert.equal(h.serialize(), before); assert.equal(h.undoManager.canUndo(), false); // NEW
    } finally { h.close(); } // NEW
}); // NEW

test('requested expansion displaces automatic detail and remembered collapses stay collapsed', () => { // CHANGE
    const h = fixture(); // NEW
    try { // NEW
        const first = h.group('a'), second = h.group('b'), count = h.count(first); h.limits(count, count); const before = h.serialize(); // NEW
        assert.equal(h.collapsed(first), false); assert.equal(h.collapsed(second), true); // NEW
        assert.equal(h.tiler.setPlantingGroupDetail(second, true).ok, true); assert.equal(h.collapsed(first), true); assert.equal(h.circles(second).length, count); // NEW
        h.tiler.setPlantingGroupDetail(second, false); h.limits(count, count * 2); assert.equal(h.collapsed(second), true); assert.equal(h.collapsed(first), false); assert.equal(h.serialize(), before); // NEW
    } finally { h.close(); } // NEW
}); // NEW

test('the active garden gets project budget priority and folded gardens release their allowance', () => { // NEW
    const h = fixture(); // NEW
    try { // NEW
        const first = h.group('first'), garden = h.graph.insertVertex(null, 'other', h.value({ garden_module: '1' }), 3000, 0, 2000, 2000, 'swimlane;module=1;'), second = h.group('second', 150, 110, garden); // NEW
        const count = h.count(first); h.limits(count, count); h.graph.setSelectionCell(first); h.tiler.setPlantingGroupDetail(first, true); const before = h.serialize(); h.undoManager.clear(); // NEW
        h.graph.setSelectionCell(second); assert.equal(h.collapsed(second), false); assert.equal(h.collapsed(first), true); // NEW
        h.graph.setSelectionCell(first); assert.equal(h.collapsed(first), false); assert.equal(h.collapsed(second), true); // NEW
        h.graph.foldCells(true, false, [h.moduleCell]); h.graph.__trellisLocalView.refresh(); assert.equal(h.collapsed(second), false); // NEW
        h.graph.view.setTranslate(20, 30); h.graph.view.setScale(.5); assert.equal(h.collapsed(second), false); // NEW
        assert.equal(h.serialize(), before); assert.equal(h.undoManager.canUndo(), false); // NEW
    } finally { h.close(); } // NEW
}); // NEW

test('pointer selection applies the latest garden budget after release without authored edits', async () => { // CHANGE
    const h = fixture(); // CHANGE
    try { // CHANGE
        const first = h.group('gesture-first'), garden = h.graph.insertVertex(null, 'gesture-other', h.value({ garden_module: '1' }), 3000, 0, 2000, 2000, 'swimlane;module=1;'), second = h.group('gesture-second', 150, 110, garden); // CHANGE
        const count = h.count(first); h.limits(count, count); h.graph.setSelectionCell(first); // CHANGE
        const before = h.serialize(); h.undoManager.clear(); // CHANGE
        const surface = h.window.document.createElement('div'); h.graph.container.append(surface); // CHANGE
        surface.addEventListener('mousedown', event => event.stopPropagation()); // CHANGE
        surface.dispatchEvent(new h.window.MouseEvent('mousedown', { bubbles: true, button: 0 })); // CHANGE
        h.graph.setSelectionCell(second); h.graph.setSelectionCell(first); h.graph.setSelectionCell(second); // CHANGE
        await new Promise(resolve => h.window.setTimeout(resolve, 0)); // CHANGE
        assert.equal(h.collapsed(first), false); assert.equal(h.collapsed(second), true); // CHANGE
        h.window.dispatchEvent(new h.window.MouseEvent('mouseup', { bubbles: true, button: 0 })); // CHANGE
        assert.equal(h.collapsed(first), false); assert.equal(h.collapsed(second), true); // CHANGE
        await new Promise(resolve => h.window.setTimeout(resolve, 0)); // CHANGE
        assert.equal(h.collapsed(first), true); assert.equal(h.collapsed(second), false); // CHANGE
        assert.equal(h.serialize(), before); assert.equal(h.undoManager.canUndo(), false); // CHANGE
    } finally { h.close(); } // CHANGE
}); // CHANGE

test('legacy budgets remain serialized but no longer govern detail; exports include automatic summaries', () => { // CHANGE
    const h = fixture(); // NEW
    try { // NEW
        h.attrs(h.moduleCell, { plant_circle_max_per_planting: '0', plant_circle_max_total: '0' }); const group = h.group('legacy'), before = h.serialize(); h.undoManager.clear(); // NEW
        assert.equal(h.collapsed(group), false); h.limits(0, 0); assert.equal(h.collapsed(group), true); // NEW
        const projection = h.graph.getExportVariables().__trellisPlantingProjection['']; assert.ok(projection.some(row => row.id === group.id && row.xml.includes('lod_summary="1"'))); // NEW
        h.limits(200, 1000); assert.equal(h.collapsed(group), false); assert.equal(h.moduleCell.getAttribute('plant_circle_max_total'), '0'); // NEW
        assert.equal(h.serialize(), before); assert.equal(h.undoManager.canUndo(), false); // NEW
    } finally { h.close(); } // NEW
}); // NEW

test('resize and spacing edits preserve local intent while Undo restores only authored layout', () => { // CHANGE
    const h = fixture(); // NEW
    try { // NEW
        const group = h.group('crop'), count = h.count(group); h.limits(count, count); h.tiler.setPlantingGroupDetail(group, true); const before = h.serialize(); // NEW
        h.undoManager.clear(); const geo = group.geometry.clone(); geo.width *= 2; h.graph.resizeCells([group], [geo]); assert.equal(h.collapsed(group), true); assert.equal(h.undoManager.history.length, 1); // NEW
        const resized = h.serialize(); h.undoManager.undo(); assert.equal(h.serialize(), before); assert.equal(h.collapsed(group), false); h.undoManager.redo(); assert.equal(h.serialize(), resized); // NEW
        h.graph.model.beginUpdate(); try { h.attrs(group, { spacing_cm: '60' }); h.tiler.retileGroup(h.graph, group); } finally { h.graph.model.endUpdate(); } // NEW
        assert.equal(h.collapsed(group), false); h.tiler.setPlantingGroupDetail(group, false); h.limits(1000, 1000); assert.equal(h.collapsed(group), true); // NEW
    } finally { h.close(); } // NEW
}); // NEW

test('visitors can set local limits without gaining permission to edit circles', () => { // CHANGE
    const h = fixture(); // NEW
    try { // NEW
        const group = h.group('crop'), users = h.users(), visitor = identityFixture.addMember(users, 'Visitor', false).user; users.stampCreatedOwner(group); // NEW
        users.setScopeGrant(h.moduleCell, { userId: visitor.id, preset: 'visitor' }); users.clearSession(); identityFixture.signIn(users, 'Visitor'); const before = h.serialize(); h.undoManager.clear(); // NEW
        h.limits(0, 0); assert.equal(h.collapsed(group), true); h.limits(200, 1000); assert.equal(h.collapsed(group), false); // NEW
        const tile = h.circles(group)[0], moved = tile.geometry.clone(); moved.x += 3; h.graph.model.setGeometry(tile, moved); // NEW
        assert.equal(h.serialize(), before); assert.equal(h.undoManager.canUndo(), false); // NEW
    } finally { h.close(); } // NEW
}); // NEW
test('folded clusters release circle allowance through the real module controller', () => { // NEW
    const h = fixture(); // NEW
    try { // NEW
        h.window.eval(fs.readFileSync(path.join(plugins, 'Modules_Standalone.js'), 'utf8')); // NEW
        h.attrs(h.moduleCell, { city_id: 'one', city_name: 'First city' }); const first = h.group('first'); // NEW
        const garden = h.graph.insertVertex(null, 'other', h.value({ garden_module: '1', city_id: 'two', city_name: 'Second city' }), 3000, 0, 2000, 2000, 'swimlane;module=1;'), second = h.group('second', 150, 110, garden); // NEW
        h.limits(h.count(first), h.count(first)); h.graph.setSelectionCell(first); h.undoManager.clear(); // NEW
        h.graph.foldCells(true, false, [h.moduleCell]); h.graph.foldCells(false, false, [garden]); h.undoManager.clear(); const folded = h.serialize(); h.graph.__trellisLocalView.refresh(); // CHANGE
        assert.equal(h.graph.isCellCollapsed(h.moduleCell), true); assert.equal(h.collapsed(second), false); // CHANGE
        assert.equal(h.serialize(), folded); assert.equal(h.undoManager.canUndo(), false); // NEW
    } finally { h.close(); } // NEW
}); // NEW
