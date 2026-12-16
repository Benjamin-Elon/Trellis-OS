const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const test = require('node:test'); // NEW
const { loadPlantTilerMxGraph } = require('./helpers/plant-tiler-mxgraph-harness.cjs'); // NEW
const plugins = path.join(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins'); // NEW

/** Run complete production controllers against the native model, SVG renderer and browser storage. */ // NEW
function fixture(saved = {}, order = ['Vertex_Linking_Standalone.js', 'Garden_Dashboard.js']) { // NEW
    const h = loadPlantTilerMxGraph(), { window, graph, ui } = h, document = window.document; // NEW
    let user = 'alice', diagram = 'document-a', page = 'page-a'; // NEW
    Object.entries(saved).forEach(([key, value]) => window.localStorage.setItem(key, value)); // NEW
    window.Trellis = { users: { getCurrentUser: () => user ? { id: user, portableIdentityId: user } : null, getDiagramKey: () => diagram, isEnabled: () => false } }; // NEW
    const sharedUi = fs.readFileSync(path.join(plugins, 'Trellis_UI_Cleanup.js'), 'utf8'); window.eval(sharedUi.slice(0, sharedUi.indexOf('\nDraw.loadPlugin'))); // NEW: match production's early shared appearance controller.
    ui.currentPage = { root: graph.model.getRoot(), getId: () => page }; ui.pages = [ui.currentPage]; // NEW
    ui.getCurrentFile = () => ({ getId: () => diagram }); // NEW
    ui.toolbar = { container: document.createElement('div') }; ui.toolbar.container.className = 'geToolbar'; // NEW
    const view = document.createElement('button'), zoom = document.createElement('input'); zoom.className = 'geZoomInput'; zoom.value = '100%'; // NEW
    ui.toolbar.container.append(view, zoom); document.body.prepend(ui.toolbar.container); // NEW
    h.value = attrs => { const value = window.mxUtils.createXmlDocument().createElement('object'); Object.entries(attrs).forEach(([key, text]) => value.setAttribute(key, text)); return value; }; // NEW
    h.left = graph.insertVertex(h.moduleCell, 'left', h.value({ label: 'Left', linkedTo: 'right' }), 10, 10, 60, 30); // NEW
    h.right = graph.insertVertex(h.moduleCell, 'right', h.value({ label: 'Right', linkedTo: 'left' }), 200, 10, 60, 30); // NEW
    h.growth = graph.__trellisPlantingGroup.growth; h.load = file => window.eval(fs.readFileSync(path.join(plugins, file), 'utf8')); // NEW
    order.forEach(h.load); // NEW
    h.harvest = () => document.querySelector('[data-trellis-current-growth]'); h.links = () => document.querySelector('[data-trellis-show-links]'); // NEW
    h.linkNodes = () => Array.from(graph.view.getOverlayPane().querySelectorAll('*')).filter(node => node.__manualLinkMeta); // NEW
    h.serialize = () => window.mxUtils.getXml(new window.mxCodec().encode(graph.model)); // NEW
    h.snapshot = () => Object.fromEntries(Array.from({ length: window.localStorage.length }, (_, i) => { const key = window.localStorage.key(i); return [key, window.localStorage.getItem(key)]; })); // NEW
    h.switchUser = value => { user = value; window.dispatchEvent(new window.CustomEvent('trellisUsersSessionChanged')); }; // NEW
    h.context = (nextDiagram, nextPage) => { diagram = nextDiagram; page = nextPage; }; // NEW
    h.installAttribution = () => { window.eval(fs.readFileSync(path.join(plugins, '../../js/trellis-object-attribution.js'), 'utf8')); return window.TrellisObjectAttribution.install(ui); }; // NEW: integrate the real preference owner with the complete dashboard.
    h.authorship = () => document.querySelector('[data-trellis-show-authorship]'); // NEW
    h.settle = () => new Promise(resolve => window.setTimeout(resolve, 30)); // NEW
    return h; // NEW
} // NEW

test('controls live after zoom, follow active gardens in every workspace and survive toolbar swaps once', async () => { // NEW
    const h = fixture(), { graph, window, ui } = h; // NEW
    try { // NEW
        await h.settle(); const harvest = h.harvest(), links = h.links(), wrap = ui.toolbar.container.querySelector('[data-trellis-canvas-view-controls]'); // CHANGE: the trigger and inputs have separate containers.
        assert.equal(ui.toolbar.container.querySelector('.geZoomInput').nextSibling, wrap); // NEW
        assert.equal(window.document.querySelector('.trellis-garden-dashboard-toolbar [data-trellis-current-growth]'), null); // NEW
        assert.equal(harvest.disabled, false); assert.equal(harvest.checked, false); assert.equal(links.checked, true); // NEW
        for (const [attribute, link] of [['task_module', 'trellis_garden_module_id'], ['team_module', 'linkedTo'], ['roadmap_module', 'roadmap_garden_module_id']]) { // NEW
            const workspace = graph.insertVertex(null, attribute, h.value({ [attribute]: '1', [link]: h.moduleCell.id }), 0, 0, 100, 100, 'module=1;'); // NEW
            graph.setSelectionCell(workspace); await h.settle(); assert.equal(harvest.disabled, false, attribute); // NEW
        } // NEW
        const second = graph.insertVertex(null, 'garden-two', h.value({ garden_module: '1', label: 'Second garden' }), 0, 0, 100, 100, 'module=1;'); // NEW
        graph.setSelectionCell(h.moduleCell); await h.settle(); harvest.click(); assert.equal(h.growth.getShowCurrentGrowth(h.moduleCell), true); // NEW
        graph.setSelectionCell(second); await h.settle(); assert.equal(harvest.checked, false); assert.match(harvest.parentElement.title, /Second garden/); // NEW
        graph.clearSelection(); await h.settle(); assert.equal(harvest.disabled, true); assert.equal(links.disabled, false); // NEW
        graph.setSelectionCell(h.moduleCell); await h.settle(); assert.equal(harvest.checked, true); // NEW
        const nodes = Array.from(ui.toolbar.container.childNodes); ui.toolbar.container.replaceChildren(window.document.createElement('button')); await h.settle(); // NEW
        assert.equal(ui.toolbar.container.querySelector('[data-trellis-canvas-view-controls]'), null); assert.equal(window.document.querySelector('[aria-label="Canvas view options"]').hidden, true); // CHANGE: text mode detaches the trigger while retaining the hidden reusable popover.
        ui.toolbar.container.replaceChildren(...nodes); await h.settle(); assert.equal(h.harvest(), harvest); // NEW
        wrap.remove(); await h.settle(); assert.equal(h.harvest(), harvest, 'toolbar rebuild reuses the original controls'); // NEW
        let writes = 0; const setter = h.growth.setShowCurrentGrowth; h.growth.setShowCurrentGrowth = (...args) => { writes++; setter(...args); }; // NEW
        harvest.click(); assert.equal(writes, 1); assert.equal(window.document.querySelectorAll('[data-trellis-current-growth]').length, 1); // NEW
        graph.setEnabled(false); assert.equal(harvest.disabled, false); harvest.click(); assert.equal(writes, 2, 'personal view changes remain usable in read-only graphs'); // NEW
        delete graph.__trellisPlantingGroup.growth; window.dispatchEvent(new window.CustomEvent('trellisPlantGrowthReady')); await h.settle(); assert.equal(harvest.disabled, true); // NEW
        graph.__trellisPlantingGroup.growth = h.growth; window.dispatchEvent(new window.CustomEvent('trellisPlantGrowthReady')); await h.settle(); assert.equal(harvest.disabled, false); // NEW
    } finally { h.close(); } // NEW
}); // NEW

test('authorship reuses the existing action, updates both badge lines and never edits the document', async () => { // NEW
    const h = fixture(), { graph, window, ui } = h; // NEW
    try { // NEW
        await h.settle(); assert.equal(h.authorship().disabled, true); h.installAttribution(); await h.settle(); // NEW
        const input = h.authorship(), action = ui.actions.get('trellisShowObjectAttribution'); // NEW
        assert.equal(input.disabled, false); assert.equal(input.checked, true); assert.equal(action.label, 'Show authorship'); // NEW
        assert.equal(input.parentElement.textContent, 'Show authorship'); assert.equal(input.parentElement.title, 'Show who created and last edited selected or hovered objects. This is your personal view preference.'); // NEW
        assert.deepEqual(Array.from(input.closest('[role="dialog"]').querySelectorAll('label'), label => label.textContent), ['Show current growth', 'Illustrated plants', 'Show links', 'Show structure side lengths', 'Show authorship', 'Night mode']); // CHANGE
        graph.insertVertex(null, 'another-garden', h.value({ garden_module: '1', label: 'Another garden' }), 2500, 0, 100, 100, 'module=1;'); // NEW: clearing selection has no active garden when more than one is available.
        graph.setSelectionCell(h.left); await h.settle(); graph.setEnabled(false); h.undoManager.clear(); // NEW
        ui.editor.modified = false; graph.model.addListener(window.mxEvent.CHANGE, () => { ui.editor.modified = true; }); // NEW: detect changes reaching the editor's document lifecycle.
        const before = h.serialize(), selection = graph.getSelectionCells().slice(), popover = input.closest('[role="dialog"]'); // NEW
        ui.toolbar.container.querySelector('[data-trellis-canvas-view-controls] button').click(); // NEW
        assert.match(window.document.querySelector('[data-trellis-attribution]').textContent, /Created by .*Last edited by /); // NEW
        input.click(); assert.equal(graph.__trellisObjectAttribution.enabled(), false); assert.equal(window.document.querySelector('[data-trellis-attribution]'), null); assert.equal(popover.hidden, false); // NEW
        input.click(); assert.equal(graph.__trellisObjectAttribution.enabled(), true); assert.match(window.document.querySelector('[data-trellis-attribution]').textContent, /Created by .*Last edited by /); // NEW
        let calls = 0; const toggle = action.funct; action.funct = () => { calls++; toggle(); }; // NEW
        input.dispatchEvent(new window.Event('change')); assert.equal(calls, 0, 'an unchanged request must not toggle the action'); // NEW
        action.funct(); await h.settle(); assert.equal(input.checked, false, 'legacy action updates the new checkbox'); // NEW
        graph.clearSelection(); await h.settle(); assert.equal(h.harvest().disabled, true); assert.equal(input.disabled, false); // NEW
        graph.setSelectionCells(selection); assert.equal(h.serialize(), before); assert.equal(h.undoManager.history.length, 0); assert.equal(ui.editor.modified, false); assert.deepEqual(graph.getSelectionCells(), selection); // NEW
        const controller = graph.__trellisObjectAttribution; delete graph.__trellisObjectAttribution; input.dispatchEvent(new window.Event('change')); assert.equal(input.disabled, true); assert.equal(calls, 1); // NEW
        graph.__trellisObjectAttribution = controller; const savedAction = ui.actions.actions.trellisShowObjectAttribution; delete ui.actions.actions.trellisShowObjectAttribution; // NEW
        graph.fireEvent(new window.mxEventObject('trellisObjectAttributionChanged')); await h.settle(); assert.equal(input.disabled, true); // NEW
        ui.actions.actions.trellisShowObjectAttribution = savedAction; graph.fireEvent(new window.mxEventObject('trellisObjectAttributionChanged')); await h.settle(); assert.equal(input.disabled, false); // NEW
    } finally { h.close(); } // NEW
}); // NEW

test('authorship keeps saved user choices and session-only signed-out choices across reloads and storage failures', async () => { // NEW
    const h = fixture({ ['trellis.personal.v1:'+JSON.stringify(['alice','view-controls'])+':'+JSON.stringify('authorship')]: 'false' }, []), { window, graph, ui } = h; // NEW
    let saved; // NEW
    try { // NEW
        h.installAttribution(); h.load('Garden_Dashboard.js'); await h.settle(); assert.equal(h.authorship().checked, false); // NEW: attribution may install before the dashboard.
        const before = h.serialize(); h.undoManager.clear(); // NEW
        h.switchUser('bob'); await h.settle(); assert.equal(h.authorship().checked, true); h.authorship().click(); // NEW
        h.switchUser(null); await h.settle(); assert.equal(h.authorship().checked, true); h.authorship().click(); // NEW
        h.switchUser('alice'); await h.settle(); assert.equal(h.authorship().checked, false); h.authorship().click(); saved = h.snapshot(); // NEW
        h.switchUser('bob'); await h.settle(); assert.equal(h.authorship().checked, false); // NEW
        window.localStorage.setItem('trellis.personal.v1:'+JSON.stringify(['bob','view-controls'])+':'+JSON.stringify('authorship'), 'true'); window.dispatchEvent(new window.StorageEvent('storage', { key: 'trellis.personal.v1:'+JSON.stringify(['bob','view-controls'])+':'+JSON.stringify('authorship'), newValue: 'true' })); // NEW
        await h.settle(); assert.equal(h.authorship().checked, true); assert.equal(graph.__trellisObjectAttribution.enabled(), true); // NEW
        window.localStorage.clear(); window.dispatchEvent(new window.StorageEvent('storage', { key: null })); await h.settle(); assert.equal(h.authorship().checked, true); // NEW
        h.switchUser('blocked'); Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new Error('Storage blocked'); } }); // NEW
        await h.settle(); h.authorship().click(); assert.equal(h.authorship().checked, false); // NEW
        h.switchUser(null); await h.settle(); assert.equal(h.authorship().checked, true); h.authorship().click(); // NEW
        h.switchUser('blocked'); await h.settle(); assert.equal(h.authorship().checked, false); // NEW
        const input = h.authorship(), nodes = Array.from(ui.toolbar.container.childNodes); ui.toolbar.container.replaceChildren(); await h.settle(); ui.toolbar.container.replaceChildren(...nodes); await h.settle(); assert.equal(h.authorship(), input); assert.equal(input.checked, false); // NEW
        for (const name of ['fileLoaded', 'pageSelected']) { ui.toolbar.container.querySelector('[data-trellis-canvas-view-controls] button').click(); ui.editor.fireEvent(new window.mxEventObject(name)); await h.settle(); assert.equal(input.checked, false); assert.equal(input.closest('[role="dialog"]').hidden, true); } // NEW
        assert.equal(h.serialize(), before); assert.equal(h.undoManager.history.length, 0); // NEW
        graph.destroy(); graph.fireEvent(new window.mxEventObject('trellisObjectAttributionChanged')); await h.settle(); assert.equal(h.authorship(), null); // NEW
    } finally { h.close(); } // NEW
    const reopened = fixture(saved); // NEW
    try { // NEW
        reopened.installAttribution(); await reopened.settle(); assert.equal(reopened.authorship().checked, true); // NEW
        for (const user of ['bob', null]) { reopened.switchUser(user); await reopened.settle(); assert.equal(reopened.authorship().checked, user===null); } // CHANGE: signed-out defaults never persist across application sessions. // NEW
    } finally { reopened.close(); } // NEW
}); // NEW

test('link hiding removes lines, labels and hit targets through redraws while retaining highlights and roadmap arrows', async () => { // NEW
    const h = fixture(), { graph, window } = h; // NEW
    try { // NEW
        await h.settle(); graph.setSelectionCell(h.left); await h.settle(); assert.equal(h.linkNodes().length, 2); // NEW
        const roadmap = window.document.createElement('div'); roadmap.className = 'trellis-roadmap-dependency-layer'; graph.container.appendChild(roadmap); // NEW
        h.undoManager.clear(); const before = h.serialize(), highlight = graph.view.getState(h.right).shape.node.outerHTML; // NEW
        h.links().click(); assert.equal(h.linkNodes().length, 0); assert.equal(h.serialize(), before); assert.equal(h.undoManager.history.length, 0); // NEW
        assert.equal(graph.view.getState(h.right).shape.node.outerHTML, highlight); assert.equal(roadmap.isConnected, true); // NEW
        graph.setSelectionCell(h.right); graph.view.setScale(0.75); graph.view.setTranslate(10, 20); // NEW
        graph.model.setGeometry(h.left, Object.assign(graph.model.getGeometry(h.left).clone(), { x: 80 })); // NEW
        window.dispatchEvent(new window.CustomEvent('trellisHistoryAfterRestore')); await h.settle(); assert.equal(h.linkNodes().length, 0); // NEW
        h.undoManager.undo(); await h.settle(); assert.equal(h.linkNodes().length, 0); // NEW
        const current = h.serialize(), historyLength = h.undoManager.history.length; h.links().click(); // NEW
        assert.equal(h.linkNodes().length, 2); assert.equal(h.serialize(), current); assert.equal(h.undoManager.history.length, historyLength); // NEW
        assert.ok(h.linkNodes().every(node => node.__manualLinkMeta.srcId === h.right.id)); // NEW
        h.context('another-document', 'another-page'); assert.equal(graph.__trellisPlantingLinking.getShowLinks(), true); // NEW
    } finally { h.close(); } // NEW
}); // NEW

test('the production details toolbar restores the same controls and their current user values', async () => { // NEW
    const h = fixture(), { window, ui } = h; // NEW
    try { // NEW
        await h.settle(); h.harvest().click(); h.links().click(); const harvest = h.harvest(), links = h.links(); // NEW
        h.load('Trellis_Details_Toolbar.js'); // NEW
        ui.toolbar.createTextToolbar = () => ui.toolbar.container.append(window.document.createElement('button')); // NEW
        ui.toolbar.setFontName = ui.toolbar.setFontSize = () => {}; // NEW
        const adapter = window.TrellisDetailsToolbar.install(ui), field = window.document.createElement('div'); window.document.body.append(field); // NEW
        adapter.activate({ element: field, saveSelection() {}, computedStyle: () => ({ fontFamily: 'Arial', fontSize: '12px' }) }); // NEW
        await h.settle(); assert.equal(ui.toolbar.container.querySelector('[data-trellis-canvas-view-controls]'), null); assert.equal(window.document.querySelector('[aria-label="Canvas view options"]').hidden, true); // CHANGE: the hidden popover retains its inputs during text editing.
        h.switchUser('bob'); await h.settle(); adapter.deactivate(); await h.settle(); // NEW
        assert.equal(h.harvest(), harvest); assert.equal(h.links(), links); assert.equal(harvest.checked, false); assert.equal(links.checked, true); // NEW
        adapter.destroy(); // NEW
        h.graph.destroy(); await h.settle(); h.switchUser('alice'); await h.settle(); assert.equal(h.harvest(), null); // NEW
    } finally { h.close(); } // NEW
}); // NEW

test('both preferences survive restart and stay isolated by user; current growth also isolates diagram, page and garden', async () => { // NEW
    let h = fixture(), saved; // NEW
    try { // NEW
        await h.settle(); h.harvest().click(); h.links().click(); // NEW
        const inactive = h.graph.insertVertex(null, 'inactive', h.value({ garden_module: '1', label: 'Inactive garden' }), 0, 0, 100, 100, 'module=1;'); // NEW
        h.growth.setShowCurrentGrowth(inactive, true); saved = h.snapshot(); // NEW
        h.switchUser('bob'); await h.settle(); assert.equal(h.harvest().checked, false); assert.equal(h.links().checked, true); // NEW
        h.switchUser(null); await h.settle(); assert.equal(h.harvest().checked, false); assert.equal(h.links().checked, true); // NEW
        h.harvest().click(); h.links().click(); h.switchUser('bob'); await h.settle(); assert.equal(h.harvest().checked, false); assert.equal(h.links().checked, true); // NEW
        h.switchUser('alice'); await h.settle(); assert.equal(h.harvest().checked, true); assert.equal(h.links().checked, false); // NEW
        h.context('document-a', 'page-b'); assert.equal(h.growth.getShowCurrentGrowth(h.moduleCell), false); // NEW
        h.context('document-b', 'page-a'); assert.equal(h.growth.getShowCurrentGrowth(h.moduleCell), false); // NEW
        h.context('document-a', 'page-a'); assert.equal(h.growth.getShowCurrentGrowth(h.moduleCell), true); // NEW
    } finally { h.close(); } // NEW
    h = fixture(saved, ['Garden_Dashboard.js', 'Vertex_Linking_Standalone.js']); // NEW
    try { // NEW
        await h.settle(); assert.equal(h.harvest().checked, true); assert.equal(h.links().checked, false); // NEW
        graphOutlineCheck(h); // NEW
    } finally { h.close(); } // NEW
}); // NEW

/** Render an available growth estimate in a garden never selected in the reopened editor. */ // CHANGE
function graphOutlineCheck(h) { // CHANGE
    h.window.eval(fs.readFileSync(path.join(plugins, 'Garden_Scheduler_Shared_Core.js'), 'utf8')); // CHANGE: missing growth data must no longer produce a blue fallback outline.
    const inactive = h.graph.insertVertex(null, 'inactive', h.value({ garden_module: '1', label: 'Inactive garden' }), 0, 0, 100, 100, 'module=1;'); // NEW
    const group = h.graph.insertVertex(inactive, 'planting', h.value({ tiler_group: '1', perennial: '1', lifespan_start: '2000-01-01', days_maturity: '100', season_start_year:String(new h.window.Date().getFullYear()), spacing_cm: '40', veg_diameter_cm: '40' }), 300, 300, 100, 100); // NEW
    h.tiler.retileGroup(h.graph, group); h.growth.refresh(); // NEW
    const tile = h.graph.getChildVertices(group)[0]; // NEW
    assert.ok(h.graph.view.getState(tile).shape.node.querySelector('ellipse[stroke="#2563eb"]')); // NEW
    h.switchUser('bob'); h.growth.refresh(); assert.equal(h.graph.view.getState(tile).shape.node.querySelector('ellipse[stroke="#2563eb"]'), null); // NEW
} // NEW

test('legacy harvest-outline choices do not enable the new current-growth preference', async () => { // CHANGE
    const key = 'trellis.harvestSize.v1:' + JSON.stringify(['user:alice', 'document-a', 'page-a', 'garden']); // CHANGE
    const h = fixture({ [key]: 'true' }); // CHANGE
    try { // CHANGE
        await h.settle(); assert.equal(h.harvest().checked, false); assert.equal(h.growth.getShowCurrentGrowth(h.moduleCell), false); // CHANGE
        h.harvest().click(); const saved = h.snapshot(); // CHANGE
        assert.equal(saved[key], 'true'); assert.equal(saved[key.replace('harvestSize', 'currentGrowth')], 'true'); // CHANGE
    } finally { h.close(); } // CHANGE
}); // CHANGE

test('corrupt or blocked storage defaults safely and preserves session choices without diagram metadata', async () => { // NEW
    const h = fixture(); // NEW
    try { // NEW
        await h.settle(); // NEW
        h.window.localStorage.setItem('trellis.showLinks.v1:' + JSON.stringify('user:corrupt'), '{broken'); // NEW
        h.window.localStorage.setItem('trellis.currentGrowth.v1:' + JSON.stringify(['user:corrupt', 'document-a', 'page-a', 'garden']), '{broken'); h.switchUser('corrupt'); // NEW
        assert.equal(h.graph.__trellisPlantingLinking.getShowLinks(), true); // NEW
        assert.equal(h.growth.getShowCurrentGrowth(h.moduleCell), false); // NEW
        h.switchUser('blocked'); Object.defineProperty(h.window, 'localStorage', { configurable: true, get() { throw new Error('Storage blocked'); } }); // NEW
        assert.equal(h.growth.getShowCurrentGrowth(h.moduleCell), false); assert.equal(h.graph.__trellisPlantingLinking.getShowLinks(), true); // NEW
        const before = h.serialize(); h.undoManager.clear(); h.growth.setShowCurrentGrowth(h.moduleCell, true); h.graph.__trellisPlantingLinking.setShowLinks(false); // NEW
        assert.equal(h.growth.getShowCurrentGrowth(h.moduleCell), true); assert.equal(h.graph.__trellisPlantingLinking.getShowLinks(), false); // NEW
        assert.equal(h.serialize(), before); assert.equal(h.undoManager.history.length, 0); // NEW
        h.context('', 'page-a'); h.growth.setShowCurrentGrowth(h.moduleCell, true); h.switchUser('other'); assert.equal(h.growth.getShowCurrentGrowth(h.moduleCell), false); // NEW
        h.switchUser('blocked'); assert.equal(h.growth.getShowCurrentGrowth(h.moduleCell), true); // NEW
    } finally { h.close(); } // NEW
}); // NEW

test('storage updates from another editor refresh both preferences without diagram edits', async () => { // NEW
    const h = fixture(); // NEW
    try { // NEW
        await h.settle(); h.graph.setSelectionCell(h.left); await h.settle(); h.harvest().click(); h.links().click(); // NEW
        const keys = Object.keys(h.snapshot()), harvestKey = keys.find(key => key.startsWith('trellis.currentGrowth.v1:')), linksKey = keys.find(key => key.startsWith('trellis.personal.v1:') && key.endsWith(':"links"')); // NEW
        const before = h.serialize(); h.undoManager.clear(); // NEW
        for (const [key, value] of [[harvestKey, 'false'], [linksKey, 'true']]) { // NEW
            h.window.localStorage.setItem(key, value); h.window.dispatchEvent(new h.window.StorageEvent('storage', { key, newValue: value })); // NEW
        } // NEW
        await h.settle(); assert.equal(h.harvest().checked, false); assert.equal(h.links().checked, true); assert.equal(h.linkNodes().length, 2); // NEW
        assert.equal(h.serialize(), before); assert.equal(h.undoManager.history.length, 0); // NEW
    } finally { h.close(); } // NEW
}); // NEW

test('unidentified diagrams keep current-growth choices per object and user without requesting metadata creation', () => { // NEW
    const h = fixture({}, []); // NEW
    try { // NEW
        h.window.Trellis.users.getDiagramKey = options => { assert.equal(options.create, false); return ''; }; // NEW
        const before = h.serialize(), other = new h.window.mxCell(); other.id = h.moduleCell.id; // NEW
        h.growth.setShowCurrentGrowth(h.moduleCell, true); assert.equal(h.growth.getShowCurrentGrowth(h.moduleCell), true); assert.equal(h.growth.getShowCurrentGrowth(other), false); // NEW
        h.switchUser('bob'); assert.equal(h.growth.getShowCurrentGrowth(h.moduleCell), false); h.switchUser('alice'); assert.equal(h.growth.getShowCurrentGrowth(h.moduleCell), true); // NEW
        assert.equal(Object.keys(h.snapshot()).length, 0); assert.equal(h.serialize(), before); // NEW
    } finally { h.close(); } // NEW
}); // NEW
