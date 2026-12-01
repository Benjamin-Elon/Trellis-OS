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

/** Drive the real connector renderer with the read-only Users relationship interface. */ // NEW
function relationshipFixture(t) { // NEW
    const h = fixture(t), w = h.window, graph = h.graph; // NEW
    graph.getModel().setStyle(h.a, 'role_card=1;'); // NEW
    const field = graph.insertVertex(h.a, 'role-name', 'Alice', 0, 0, 20, 10, 'role_name=1;'); // NEW
    const team = graph.insertVertex(null, 'team', 'Growers', 10, 180, 80, 40, 'trellis_team_section=1;'); // NEW
    const scope = graph.insertVertex(null, 'scope', 'North Bed', 200, 180, 80, 40); // NEW
    let relationships = [{ subjectCell: h.a, scopeCell: h.b, kind: 'ownership' }, { subjectCell: team, scopeCell: scope, kind: 'team-access', preset: 'gardener', presetLabel: 'Gardener' }]; // NEW
    graph.__trellisUsers.getSelectedScopeRelationships = selected => relationships.filter(item => selected.includes(item.subjectCell) || selected.includes(item.scopeCell)); // NEW
    const settle = () => new Promise(resolve => w.setTimeout(resolve, 15)); // NEW
    const nodes = () => Array.from(graph.getView().getOverlayPane().querySelectorAll('*')).filter(node => node.__manualLinkMeta); // NEW
    const pairs = () => [...new Set(nodes().map(node => [node.__manualLinkMeta.srcId, node.__manualLinkMeta.trgId].sort().join('|')))].sort(); // NEW
    const labels = () => nodes().filter(node => node.style.pointerEvents === 'all').map(node => node.textContent); // NEW
    function refresh(type = 'trellisUsersStoreChanged') { w.dispatchEvent(new w.CustomEvent(type)); } // NEW
    function replace(items, type) { relationships = items; refresh(type); } // NEW
    return { ...h, field, team, scope, settle, nodes, pairs, labels, refresh, replace }; // NEW
} // NEW

test('ownership and team access reuse selected vertex connectors without model or undo writes', async t => { // NEW
    const h = relationshipFixture(t); await h.settle(); h.undoManager.clear(); const before = h.xml(); // NEW
    h.graph.setSelectionCells([h.a, h.team]); await h.settle(); // NEW
    assert.deepEqual(h.pairs(), ['a|b', 'scope|team']); // NEW
    assert.ok(h.labels().some(label => label.includes('Owns') && label.includes('Plain B'))); // NEW
    assert.ok(h.labels().some(label => label.includes('Team access: Gardener') && label.includes('North Bed'))); // NEW
    assert.equal(h.xml(), before); assert.equal(h.undoManager.history.length, 0); // NEW
    h.graph.clearSelection(); assert.deepEqual(h.pairs(), []); // NEW
    h.graph.setSelectionCell(h.b); assert.deepEqual(h.pairs(), ['a|b']); // NEW
    assert.ok(h.labels().some(label => label.includes('Owned by') && label.includes('Plain A'))); // NEW
    h.graph.setSelectionCells([h.team, h.b]); assert.deepEqual(h.pairs(), ['a|b', 'scope|team']); // NEW
    assert.equal(h.xml(), before); assert.equal(h.undoManager.history.length, 0); // NEW
}); // NEW

test('derived and ordinary links share a connector and labels, visibility, and navigation', async t => { // NEW
    const h = relationshipFixture(t), w = h.window; // NEW
    h.menu([h.a, h.b]).find(item => item.label.startsWith('Link Selected')).run(); await h.settle(); // NEW
    h.graph.setSelectionCell(h.field); await h.settle(); h.undoManager.clear(); const before = h.xml(); // NEW
    assert.deepEqual(h.pairs(), ['a|b']); assert.equal(h.labels().length, 1); // NEW
    assert.match(h.labels()[0], /^Owns · Plain B$/); // NEW
    h.graph.__trellisPlantingLinking.setShowLinks(false); assert.deepEqual(h.pairs(), []); // NEW
    h.graph.__trellisPlantingLinking.setShowLinks(true); assert.deepEqual(h.pairs(), ['a|b']); // NEW
    const label = h.nodes().find(node => node.style.pointerEvents === 'all'); // NEW
    label.dispatchEvent(new w.MouseEvent('mousedown', { button: 0, bubbles: true })); await h.settle(); // NEW
    assert.equal(h.graph.getSelectionCell(), h.b); assert.equal(h.xml(), before); assert.equal(h.undoManager.history.length, 0); // NEW
    h.replace([]); await h.settle(); assert.deepEqual(h.pairs(), ['a|b']); // NEW
    assert.equal(h.labels().some(text => /Owns|Owned by/.test(text)), false); // NEW
}); // NEW

test('relationships refresh after loading Users, policy changes, collapse, undo, and geometry changes', async t => { // NEW
    const h = relationshipFixture(t), w = h.window, graph = h.graph; // NEW
    const query = graph.__trellisUsers.getSelectedScopeRelationships; delete graph.__trellisUsers.getSelectedScopeRelationships; // NEW
    graph.setSelectionCell(h.a); assert.deepEqual(h.pairs(), []); // NEW
    graph.__trellisUsers.getSelectedScopeRelationships = query; h.refresh('trellisGardenToolsReady'); await h.settle(); assert.deepEqual(h.pairs(), ['a|b']); // NEW
    const parent = graph.insertVertex(null, 'parent', 'Container', 200, 0, 160, 100, 'container=1;'); // NEW
    graph.addCell(h.b, parent); await h.settle(); h.undoManager.clear(); graph.getModel().setCollapsed(parent, true); await h.settle(); // NEW
    assert.deepEqual(h.pairs(), []); graph.getModel().setCollapsed(parent, false); await h.settle(); assert.deepEqual(h.pairs(), ['a|b']); // NEW
    assert.equal(h.undoManager.history.length, 0, 'personal folding stays outside authored history'); // NEW
    const path = () => h.nodes().find(node => node.style.pointerEvents === 'stroke')?.innerHTML; // NEW
    const original = path(); graph.moveCells([h.b], 80, 30); await h.settle(); assert.notEqual(path(), original); // NEW
    h.undoManager.undo(); await h.settle(); assert.equal(path(), original); h.undoManager.redo(); await h.settle(); assert.notEqual(path(), original); // NEW
    const moved = path(); graph.getView().setScale(1.5); graph.getView().setTranslate(20, 30); await h.settle(); assert.notEqual(path(), moved); // NEW
    h.undoManager.clear(); const before = h.xml(); h.replace([], 'trellisUsersSessionChanged'); await h.settle(); // NEW
    assert.deepEqual(h.pairs(), []); assert.equal(h.xml(), before); assert.equal(h.undoManager.history.length, 0); // NEW
    h.replace([{ subjectCell: h.team, scopeCell: h.scope, kind: 'team-access', presetLabel: 'Visitor' }]); graph.setSelectionCell(h.team); await h.settle(); // NEW
    assert.ok(h.labels().some(label => label.includes('Team access: Visitor'))); // NEW
    graph.removeCells([h.scope]); await h.settle(); assert.deepEqual(h.pairs(), []); // NEW
    graph.getModel().setRoot(new w.mxGraphModel().getRoot()); await h.settle(); assert.deepEqual(h.pairs(), []); // NEW
}); // NEW

test('production Users ownership transfers and team grant changes update vertex links through undo and redo', async t => { // NEW
    const h = relationshipFixture(t), w = h.window, graph = h.graph; // NEW
    const webapp = path.join(__dirname, '../drawio/src/main/webapp'); // NEW
    for (const file of ['js/trellis-personal-profile.js', 'js/trellis-permission-core.js', 'plugins/garden_planner_plugins/Trellis_Users.js']) w.eval(fs.readFileSync(path.join(webapp, file), 'utf8')); // NEW
    const users = w.Trellis.users, identity = require('./helpers/project-identity-fixture.cjs'); // NEW
    await h.settle(); await users.whenLoginRestored(); // NEW: fixture login follows the startup timer and initial membership restoration.
    identity.register(users, w, graph); const alice = identity.seedProject(users, 'Alice').user, bob = identity.addMember(users, 'Bob', false).user; // NEW
    function value(cell, attributes) { // NEW
        const node = w.mxUtils.createXmlDocument().createElement('object'); // NEW
        Object.entries(attributes).forEach(([key, text]) => node.setAttribute(key, text)); graph.model.setValue(cell, node); // NEW
    } // NEW
    value(h.a, { label: 'Alice', trellis_role_user_id: alice.id }); // NEW
    value(h.b, { label: 'Owned Bed', garden_bed: '1', trellis_owner_user_id: alice.id }); // NEW
    value(h.team, { label: 'Growers', trellis_team_section: '1', trellis_team_id: 'growers' }); // NEW
    value(h.scope, { label: 'Shared Bed', garden_bed: '1', trellis_owner_user_id: bob.id }); // NEW
    assert.equal(users.setTeamScopeGrant(h.scope, h.team, 'gardener').ok, true); // NEW
    graph.setSelectionCells([h.a, h.team]); await h.settle(); h.undoManager.clear(); const before = h.xml(); // NEW
    assert.deepEqual(h.pairs(), ['a|b', 'scope|team']); assert.ok(h.labels().includes('Owns · Owned Bed')); // NEW
    assert.equal(h.xml(), before); assert.equal(h.undoManager.history.length, 0); // NEW
    const transfer = users.setOwner(h.b, bob.id); assert.equal(transfer.ok, true, transfer.reason); await h.settle(); assert.deepEqual(h.pairs(), ['scope|team']); // NEW
    h.undoManager.undo(); await h.settle(); assert.deepEqual(h.pairs(), ['a|b', 'scope|team']); // NEW
    h.undoManager.redo(); await h.settle(); assert.deepEqual(h.pairs(), ['scope|team']); // NEW
    assert.equal(users.removeTeamScopeGrant(h.scope, h.team).ok, true); await h.settle(); assert.deepEqual(h.pairs(), []); // NEW
    h.undoManager.undo(); await h.settle(); assert.deepEqual(h.pairs(), ['scope|team']); // NEW
    h.undoManager.redo(); await h.settle(); assert.deepEqual(h.pairs(), []); // NEW
}); // NEW
