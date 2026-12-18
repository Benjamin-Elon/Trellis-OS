const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");
const { parse } = require('@babel/parser'), traverse = require('@babel/traverse').default; // CHANGE: metadata values are semantic literals, independent of source quote style.

const projectRoot = path.resolve(__dirname, "..");
const pluginPath = path.join(projectRoot, "drawio/src/main/webapp/plugins/garden_planner_plugins/Created_Change_Map.js");
const pluginDir = path.join(projectRoot, "drawio/src/main/webapp/plugins/garden_planner_plugins");

class TestCell {
    constructor(id, value = null, style = "") {
        this.id = id;
        this.value = value;
        this.style = style;
        this.children = [];
        this.geometry = { x: 0, y: 0, width: 80, height: 40 };
    }
    getId() { return this.id; }
    getStyle() { return this.style; }
    setStyle(value) { this.style = value; } // NEW: native mxStyleChange contract.
    getValue() { return this.value; } // NEW: native mxValueChange contract.
    setValue(value) { this.value = value; } // NEW
    valueChanged(value) { const previous = this.value; this.value = value; return previous; } // NEW: mxGraphModel swaps values through mxCell.valueChanged.
    getAttribute(key) { return this.value && this.value.nodeType === 1 ? this.value.getAttribute(key) : null; }
    setAttribute(key, value) { if (this.value && this.value.nodeType === 1) this.value.setAttribute(key, value); }
    removeAttribute(key) { if (this.value && this.value.nodeType === 1) this.value.removeAttribute(key); }
}

class TestModel {
    constructor(root) {
        this.root = root;
        this.listeners = new Map();
        this.cells = new Map();
        this.index(root);
    }
    index(cell) { this.cells.set(cell.id, cell); (cell.children || []).forEach(child => this.index(child)); }
    getRoot() { return this.root; }
    getParent(cell) { return cell && cell.parent ? cell.parent : null; }
    getChildCount(cell) { return cell && cell.children ? cell.children.length : 0; }
    getChildAt(cell, index) { return cell.children[index]; }
    getCell(id) { return this.cells.get(id) || null; }
    isVertex(cell) { return !!cell && cell !== this.root; }
    isEdge() { return false; }
    beginUpdate() {}
    endUpdate() {}
    setValue(cell, value) { cell.value = value; }
    setStyle(cell, style) { cell.style = style; }
    addListener(name, fn) { if (!this.listeners.has(name)) this.listeners.set(name, []); this.listeners.get(name).push(fn); }
    fireChange(edit) { (this.listeners.get("change") || []).forEach(fn => fn(this, { getProperty: key => key === "edit" ? edit : null })); }
}

function appendChild(parent, child) {
    child.parent = parent;
    parent.children.push(child);
    return child;
}

function makeXmlCell(document, id, attrs = {}) {
    const node = document.implementation.createDocument("", "", null).createElement("object");
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
    return new TestCell(id, node);
}

test("change map stamps Trellis user actor metadata before deferred history recording", () => {
    const source = fs.readFileSync(pluginPath, "utf8");
    assert.match(source, /function stampActor\(cell, kind, edit\)[\s\S]*stampActorIntoEdit\(edit, cell, kind\)/);
    assert.match(source, /const capturedMetadata = historyRecorder\.captureActiveTransactionMetadata\(\);[\s\S]*const createdStamped = stampCreatedOnInsert\(edit\);[\s\S]*Promise\.resolve\(\)\.then/);
    assert.doesNotMatch(source, /Promise\.resolve\(\)\.then\(function \(\) \{[\s\S]{0,900}stampCreatedOnInsert\(edit\)/);
});

// NEW: run the renderer against the real transactional history implementation.
const { DatabaseSync } = require('node:sqlite');
const { createHistoryService } = require('../src/main/trellis-history-service.js');
const { encodeRevision, normalizeDocument } = require('../src/main/trellis-history-codec.js');
function createDbBridge() {
    const service = createHistoryService({ Database: DatabaseSync, dbPath: ':memory:' });
    const state = { get events() { return service._test.database.prepare('SELECT * FROM history_v2_revisions ORDER BY timestamp,rowid').all().map(row => ({ ...JSON.parse(row.metadata), metadata_json: row.metadata, affected_cell_ids: JSON.stringify(JSON.parse(row.metadata).affectedCellIds || []), tags_json: JSON.stringify(JSON.parse(row.metadata).tags || []) })); } };
    return { service, state, request(method, payload) { return service.request(1, method, payload); }, corrupt(id) { service._test.database.prepare('UPDATE history_v2_revisions SET payload=? WHERE id=?').run(Buffer.from('broken'), id); } };
}

function loadPlugin(options = {}) {
    const dom = new JSDOM("<!doctype html><body><div id='menubar' class='geMenubar'><button>Open</button><button>Edit</button><button>View</button></div><div id='toolbar'><button class='trellis-users-login-button'>User</button></div><div id='host'><div id='format'><div id='native-format'>Format</div></div><div id='graph'></div></div></body>", { url: "https://app.test/" }); // CHANGE: model separate menu and tool rows.
    const document = dom.window.document;
    document.getElementById('menubar').getClientRects = () => [{ width: 900 }]; // NEW: JSDOM has no layout engine.
    const root = new TestCell("root");
    const layer = appendChild(root, makeXmlCell(document, "layer", { label: "Layer" }));
    const cell = appendChild(layer, makeXmlCell(document, "cell-a", { label: "A" }));
    cell.geometry = { x: 10, y: 20, width: 80, height: 40 };
    const model = new TestModel(root);
    let serialized = options.serialized || "<mxGraphModel><root><mxCell id='0'/><mxCell id='1' parent='0'/><mxCell id='cell-a' parent='1'><mxGeometry x='10' y='20' width='80' height='40' as='geometry'/></mxCell></root></mxGraphModel>";
    let restoredXml = null;
    const graphListeners = new Map();
    const editorListeners = new Map();
    const graph = {
        container: document.getElementById("graph"),
        popupMenuHandler: {},
        view: { getState: target => ({ x: target.geometry.x, y: target.geometry.y, width: target.geometry.width, height: target.geometry.height }), addListener() {} },
        getCellStyle(cell) { return Object.fromEntries(String(cell.style || "").split(";").filter(token => token.includes("=")).map(token => token.split("="))); },
        getModel() { return model; },
        getDefaultParent() { return layer; },
        getSelectionCells() { return []; },
        setSelectionCells(cells) { graph.selected = cells; },
        setSelectionCell(cell) { graph.selected = [cell]; },
        scrollCellToVisible(cellArg) { graph.scrolled = cellArg; },
        fitWindow(bounds, border) { graph.fitted = { bounds: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }, border }; },
        scrollRectToVisible(bounds) { graph.scrolledRect = { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }; },
        addListener(name, fn) { if (!graphListeners.has(name)) graphListeners.set(name, []); graphListeners.get(name).push(fn); },
        refresh() { graph.refreshed = true; },
        __trellisHistoryTestSerialize() { return serialized; },
        __trellisHistoryTestRestore(xml) { restoredXml = xml; serialized = xml; }
    };
    const actions = {};
    const formatContainer = document.getElementById("format");
    const firedEvents = [];
    const nativeFormat = {
        container: formatContainer, // NEW: mirror the native renderer's mutable content root.
        refreshCalls: 0,
        clearCalls: 0,
        refresh() {
            this.refreshCalls += 1;
            this.clear();
            const div = document.createElement("div");
            div.id = "native-format";
            div.textContent = 'Format ' + (graph.selected?.[0]?.id || 'diagram'); // CHANGE: expose the current selection after a refresh.
            this.container.appendChild(div); // CHANGE
        },
        immediateRefresh() { this.refresh(); },
        clear() { this.clearCalls += 1; this.container.textContent = ''; } // CHANGE
    };
    const editor = {
        graph,
        undoManager: { clear() { ui.undoCleared = true; } },
        addListener(name, fn) { if (!editorListeners.has(name)) editorListeners.set(name, []); editorListeners.get(name).push(fn); }
    };
    const ui = {
        editor,
        toolbarContainer: document.getElementById("toolbar"), // NEW
        menubar: options.noMenubar ? null : { container: document.getElementById('menubar') }, // NEW
        getCurrentFile() { return options.file || null; }, // NEW
        actions: { addAction(id, fn) { actions[id] = { funct: fn }; }, get(id) { return actions[id]; } }, // CHANGE
        menus: { get() { return null; }, addMenuItems() {} },
        formatContainer,
        format: nativeFormat,
        formatWidth: options.formatWidth ?? 0, // CHANGE: cover positive native widths during first installation.
        refresh(sizeDidChange) { ui.refreshed = sizeDidChange; },
        fireEvent(evt) {
            const name = evt && evt.name ? evt.name : evt;
            firedEvents.push(name);
            if (name === "formatWidthChanged" && ui.format && typeof ui.format.refresh === "function") ui.format.refresh();
        }
    };
    const dbBridge = options.dbBridge === false ? null : createDbBridge();
    const context = {
        window: dom.window, document, console, Promise, Error, String, Number, Math, Date, Set, Map, JSON, Graph: options.Graph,
        setTimeout: options.instantTimers ? fn => { fn(); return 1; } : setTimeout,
        clearTimeout,
        Draw: { loadPlugin(callback) { callback(ui); } },
        mxEvent: { CHANGE: 'change', CELLS_ADDED: 'cellsAdded', PASTE: 'paste', SCALE: 'scale', getClientX: event => event.clientX, consume(event) { event.preventDefault(); event.stopPropagation(); }, // CHANGE
            addGestureListeners(node, down, move, up) { for (const [name, fn] of [['mousedown', down], ['mousemove', move], ['mouseup', up]]) if (fn) node.addEventListener(name, fn); }, // NEW
            removeGestureListeners(node, down, move, up) { for (const [name, fn] of [['mousedown', down], ['mousemove', move], ['mouseup', up]]) if (fn) node.removeEventListener(name, fn); } }, // NEW
        mxEventObject: function mxEventObject(name) { this.name = name; },
        mxUtils: { createXmlDocument() { return document.implementation.createDocument("", "", null); }, parseXml(xml) { return new dom.window.DOMParser().parseFromString(xml, "text/xml"); }, getXml(node) { return new dom.window.XMLSerializer().serializeToString(node); } },
        requestAnimationFrame(fn) { fn(); }
    };
    context.window.trellisHistory = dbBridge; // CHANGE
    context.window.confirm = () => true;
    if (options.users) context.window.Trellis = { users: options.users };
    let session = { identityId: 'sidebar-alice', generation: 1 }, receiveSession; // NEW
    context.window.trellisIdentity = { startupSession: session, getSession: async () => session, onStatus(fn) { receiveSession = fn; } }; // NEW
    for (const [key, value] of options.storage || []) dom.window.localStorage.setItem(key, value); // NEW
    vm.runInNewContext(fs.readFileSync(path.join(projectRoot, 'drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8'), context); // NEW
    vm.runInNewContext(fs.readFileSync(path.join(projectRoot, 'drawio/src/main/webapp/js/trellis-popup.js'), 'utf8'), context); // CHANGE: match the desktop's native popup dependency.
    if (options.storageFails) dom.window.Storage.prototype.setItem = () => { throw Error('Storage full'); }; // NEW
    if (options.floating) ui.formatWindow = {}; // NEW
    actions.format = { funct: () => ui.toggleFormatPanel() }; // NEW: exercise the same route as the toolbar and shortcut.
    vm.runInNewContext(require('./helpers/fixture-source.cjs').pluginRuntime(), context);
    vm.runInNewContext(fs.readFileSync(pluginPath, "utf8"), context, { filename: pluginPath });
    const storageButton = document.querySelector('.trellis-history-storage-button'); // CHANGE: JSDOM needs a visible anchor for the production popup's visibility checks.
    if (storageButton) storageButton.getBoundingClientRect = () => ({ left: 760, top: 10, right: 880, bottom: 30, width: 120, height: 20 }); // CHANGE
    return { context, document, graph, model, cell, layer, dbBridge, actions, restoredXml: () => restoredXml, setSerialized(xml) { serialized = xml; }, ui, formatContainer, firedEvents, fireEditorEvent(name) { (editorListeners.get(name) || []).forEach(fn => fn(editor, { name })); }, // CHANGE
        signIn(identityId) { session = { identityId, generation: session.generation + 1 }; receiveSession({ session }); }, // NEW
        stored() { return Array.from({ length: dom.window.localStorage.length }, (_, i) => { const key = dom.window.localStorage.key(i); return [key, dom.window.localStorage.getItem(key)]; }); } }; // NEW
}

async function settle(ms = 0) {
    await Promise.resolve();
    await new Promise(resolve => setTimeout(resolve, ms));
    await Promise.resolve();
}

/** Keep native transaction boundaries while controlling only the renderer's scheduled work. */ // NEW
function batchedMapFixture(t) { // NEW
    const h = loadPlugin(), native = new JSDOM('<body></body>', { runScripts: 'outside-only' }); // NEW
    native.window.mxLoadResources = false; native.window.mxLoadStylesheets = false; native.window.HTMLCanvasElement.prototype.getContext = () => null; // NEW
    native.window.eval(fs.readFileSync(path.join(projectRoot, 'drawio/src/main/webapp/mxgraph/mxClient.js'), 'utf8')); // NEW
    const tx = new native.window.mxGraphModel(), edits = [], frames = [], timers = new Map(); let nextTimer = 0; // NEW
    tx.addListener(native.window.mxEvent.UNDO, (_sender, event) => edits.push({ edit: event.getProperty('edit'), internal: h.graph.__ccMapInternalChange })); // NEW
    h.model.beginUpdate = () => tx.beginUpdate(); h.model.endUpdate = () => tx.endUpdate(); // NEW
    h.model.setStyle = (cell, value) => tx.setStyle(cell, value); h.model.setValue = (cell, value) => tx.setValue(cell, value); // NEW
    h.context.requestAnimationFrame = fn => frames.push(fn); // NEW
    const timeout = h.context.setTimeout, clear = h.context.clearTimeout; // NEW
    h.context.setTimeout = (fn, ms) => ms === 1000 ? (timers.set(++nextTimer, fn), nextTimer) : timeout(fn, ms); // NEW
    h.context.clearTimeout = token => { if (!timers.delete(token)) clear(token); }; // NEW
    for (let index = 0; index < 305; index++) { const cell = appendChild(h.layer, makeXmlCell(h.document, 'batch-' + index)); h.model.index(cell); } // NEW
    h.layer.style = 'fillColor=#fff;'; h.layer.children.forEach(cell => { cell.style = 'fillColor=#fff;'; }); // NEW: isolate cancellation/scope behavior from empty-style restoration.
    const renderer = h.context.window.Trellis.history._test.components.ChangeMapRenderer; // NEW
    const start = () => { renderer.enable('createdmap'); for (const [token, fn] of [...timers]) { timers.delete(token); fn(); } }; // NEW
    t.after(async () => { await settle(); h.dbBridge.service.close(); h.context.window.close(); native.window.close(); }); // NEW: let baseline initialization finish before closing its database.
    return { ...h, renderer, tx, edits, frames, timers, start }; // NEW
} // NEW

test('map batches close native transactions before another user edit can run', t => { // NEW
    const h = batchedMapFixture(t); h.start(); // NEW
    assert.equal(h.tx.updateLevel, 0, 'queued frames cannot own an open transaction'); // NEW
    h.frames.shift()(); assert.equal(h.tx.updateLevel, 0); assert.equal(h.graph.__ccMapInternalChange, false); // NEW
    h.model.setValue(h.cell, 'user edit'); // NEW
    const authored = h.edits.at(-1); assert.equal(authored.internal, false); assert.equal(authored.edit.changes.length, 1); // NEW
    while (h.frames.length) h.frames.shift()(); // NEW
    assert.equal(h.tx.updateLevel, 0); authored.edit.undo(); assert.equal(h.cell.getAttribute('label'), 'A'); authored.edit.redo(); assert.equal(h.cell.value, 'user edit'); // NEW
}); // NEW

test('disabling a map cancels frames and debounce work without recoloring restored cells', t => { // NEW
    const h = batchedMapFixture(t); h.start(); h.frames.shift()(); h.renderer.refresh(); h.renderer.clear(); // NEW
    while (h.frames.length) h.frames.shift()(); for (const fn of h.timers.values()) fn(); // NEW
    assert.equal(h.cell.style, 'fillColor=#fff;'); assert.equal(h.tx.updateLevel, 0); // NEW
    assert.ok(h.layer.children.every(cell => cell.style === 'fillColor=#fff;')); // NEW
}); // NEW

test('clearing a map restores cells outside a subsequently selected scope', t => { // NEW
    const h = batchedMapFixture(t); h.start(); while (h.frames.length) h.frames.shift()(); // NEW
    h.graph.__ccScope = 'selection'; h.graph.getSelectionCells = () => [h.cell]; h.renderer.clear(); // NEW
    assert.ok(h.layer.children.every(cell => cell.style === 'fillColor=#fff;')); // NEW
}); // NEW

test('map clearing preserves an authored empty style', t => { // NEW
    const h = batchedMapFixture(t); h.cell.style = ''; h.start(); while (h.frames.length) h.frames.shift()(); h.renderer.clear(); // NEW
    assert.equal(h.cell.style, ''); // NEW
}); // NEW

test('history page replies cannot replace a newer request in the same document', async t => { // NEW
    const h = loadPlugin(); t.after(() => { h.dbBridge.service.close(); h.context.window.close(); }); await settle(); // NEW
    const request = h.dbBridge.request, pending = []; // NEW
    h.dbBridge.request = (method, input) => method === 'list' ? new Promise(resolve => pending.push({ input, resolve })) : request(method, input); // NEW
    h.graph.__ccHistoryOffset = 100; const older = h.context.window.Trellis.history.refresh(); // NEW
    h.graph.__ccHistoryOffset = 0; const newer = h.context.window.Trellis.history.refresh(); // NEW
    assert.equal(pending.length, 2); pending[1].resolve([]); await newer; pending[0].resolve([{ id: 'obsolete-page', timestamp: 1 }]); await older; // NEW
    assert.equal(h.graph.__ccHistoryRevisions.length, 0); // NEW
}); // NEW

test('compact storage readout lives in the menu row and opens History only through its popover', async () => { // CHANGE
    const harness = loadPlugin(); assert.match(harness.document.querySelector('.trellis-history-storage-button').textContent, /^unsaved \/ starting/); await settle(); // CHANGE: loading remains explicit before statistics arrive.
    const button = harness.document.querySelector('.trellis-history-storage-button'), popover = harness.document.getElementById(button.getAttribute('aria-controls')); // CHANGE
    assert.equal(button.parentNode, harness.ui.menubar.container); assert.equal(harness.ui.toolbarContainer.contains(button), false); // CHANGE
    assert.match(button.textContent, /^unsaved \/ /); assert.match(button.getAttribute('aria-label'), /Diagram unsaved.*History.*Show storage details/); // CHANGE
    assert.equal(button.hasAttribute('title'), false); assert.equal(popover.hidden, true); button.click(); await settle(); // CHANGE
    assert.equal(popover.hidden, false); assert.equal(button.getAttribute('aria-expanded'), 'true'); // NEW
    assert.deepEqual(Array.from(popover.querySelectorAll('.trellis-history-storage-row'), row => row.firstChild.textContent), ['Diagram', 'History']); // NEW
    assert.equal(harness.document.querySelector('.trellis-history-storage-details'), null); // NEW: opening the explanation must not open History.
    popover.querySelector('.trellis-history-storage-link').click(); await settle(); // NEW
    assert.equal(popover.hidden, true); // NEW
    assert.match(harness.document.body.textContent, /Storage details/);
    harness.context.window.innerWidth = 700; harness.context.window.dispatchEvent(new harness.context.window.Event('resize'));
    assert.match(button.textContent, /^unsaved \/ /); assert.match(button.getAttribute('aria-label'), /Diagram unsaved/); // CHANGE
    harness.dbBridge.service.close(); harness.context.window.close(); // NEW
}); // CHANGE

test('storage popover supports hover travel, click pinning, outside dismissal, and keyboard focus', async () => { // NEW
    const h = loadPlugin(); await settle(); const { window } = h.context, button = h.document.querySelector('.trellis-history-storage-button'), popover = h.document.getElementById(button.getAttribute('aria-controls')), link = popover.querySelector('button'); // NEW
    button.dispatchEvent(new window.MouseEvent('mouseenter')); assert.equal(popover.hidden, false); // NEW
    button.dispatchEvent(new window.MouseEvent('mouseleave')); popover.dispatchEvent(new window.MouseEvent('mouseenter')); await settle(180); assert.equal(popover.hidden, false); // NEW
    popover.dispatchEvent(new window.MouseEvent('mouseleave')); await settle(180); assert.equal(popover.hidden, true); // NEW
    button.click(); button.dispatchEvent(new window.MouseEvent('mouseleave')); await settle(180); assert.equal(popover.hidden, false); // NEW
    button.click(); assert.equal(popover.hidden, true); button.click(); // NEW
    h.document.body.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true })); assert.equal(popover.hidden, true); // NEW
    button.focus(); assert.equal(popover.hidden, false); link.focus(); await settle(180); assert.equal(popover.hidden, false); // NEW
    link.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); // NEW
    assert.equal(popover.hidden, true); assert.equal(h.document.activeElement, button); assert.equal(button.getAttribute('aria-expanded'), 'false'); // NEW
    button.blur(); button.focus(); assert.equal(popover.hidden, false); button.blur(); await settle(180); assert.equal(popover.hidden, true); // NEW
    h.dbBridge.service.close(); window.close(); // NEW
}); // NEW

test('storage popover updates live values and closes at document boundaries', async () => { // NEW
    const file = { fileObject: { path: '/garden' }, stat: { size: 2048 }, isModified: () => true }, h = loadPlugin({ file }); await settle(); // NEW
    const button = h.document.querySelector('.trellis-history-storage-button'), popover = h.document.getElementById(button.getAttribute('aria-controls')); button.click(); // NEW
    assert.match(button.textContent, /^2.0 KiB \/ /); assert.match(popover.textContent, /last saved file.*unsaved changes/); // NEW
    file.stat.size = 4096; await h.context.window.Trellis.history.refreshStorage(); // NEW
    assert.match(button.textContent, /^4.0 KiB \/ /); assert.match(popover.querySelector('.trellis-history-storage-row').textContent, /Diagram4.0 KiB/); assert.equal(popover.hidden, false); // NEW
    h.fireEditorEvent('fileLoaded'); assert.equal(popover.hidden, true); await settle(); h.dbBridge.service.close(); h.context.window.close(); // NEW
}); // NEW

test('Storage releases popup presentation for dialogs and hidden triggers, then reopens deliberately', async t => { // CHANGE
    const h = loadPlugin(), { window } = h.context; t.after(() => { h.dbBridge.service.close(); window.close(); }); await settle(); // CHANGE
    const button = h.document.querySelector('.trellis-history-storage-button'), popover = h.document.getElementById(button.getAttribute('aria-controls')); // CHANGE
    let promotions = 0, dismissals = 0; popover.showPopover = () => { promotions++; }; popover.hidePopover = () => { dismissals++; }; // CHANGE
    button.click(); assert.equal(popover.hidden, false); assert.equal(popover.parentNode, button.parentNode); // CHANGE
    const modal = h.document.createElement('div'); modal.innerHTML = '<section class="geDialog" aria-modal="true"><button>Dialog action</button></section>'; h.document.body.appendChild(modal); // CHANGE
    const action = modal.querySelector('button'); action.focus(); await settle(); // CHANGE
    assert.equal(popover.hidden, true); assert.equal(button.getAttribute('aria-expanded'), 'false'); assert.equal(h.document.activeElement, action); // CHANGE
    modal.remove(); await settle(); assert.equal(popover.hidden, true); // CHANGE
    button.click(); assert.equal(popover.hidden, false); button.hidden = true; h.document.dispatchEvent(new window.Event('scroll')); await settle(); // CHANGE
    assert.equal(popover.hidden, true); assert.equal(button.getAttribute('aria-expanded'), 'false'); // CHANGE
    button.hidden = false; button.click(); assert.equal(popover.hidden, false); // CHANGE
    popover.querySelector('button').focus(); window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); // CHANGE
    assert.equal(popover.hidden, true); assert.equal(h.document.activeElement, button); assert.equal(promotions, 3); assert.equal(dismissals, 3); // CHANGE
}); // CHANGE

test('storage readout yields to menus in narrow windows and never falls back to the tool row', async () => { // NEW
    const h = loadPlugin(); await settle(); const host = h.ui.menubar.container, button = host.querySelector('.trellis-history-storage-button'); // NEW
    let width = 900; Object.defineProperty(host, 'clientWidth', { get: () => width }); Object.defineProperty(button, 'scrollWidth', { get: () => 110 }); // NEW
    Array.from(host.children).filter(child => child.tagName === 'BUTTON' && child !== button).forEach(menu => { menu.getBoundingClientRect = () => ({ width: 70 }); }); // NEW
    button.click(); width = 300; h.context.window.dispatchEvent(new h.context.window.Event('resize')); assert.equal(button.hidden, true); assert.equal(button.getAttribute('aria-expanded'), 'false'); // NEW
    width = 900; h.context.window.dispatchEvent(new h.context.window.Event('resize')); assert.equal(button.hidden, false); // NEW
    h.dbBridge.service.close(); h.context.window.close(); // NEW
    const absent = loadPlugin({ noMenubar: true }); await settle(); assert.equal(absent.document.querySelector('.trellis-history-storage-button'), null); absent.dbBridge.service.close(); absent.context.window.close(); // NEW
}); // NEW

test('recorded history events keep lightweight references instead of queued whole-document copies', async () => { // NEW
    const harness = loadPlugin(); await settle(); let recorded;
    harness.context.window.addEventListener('trellisHistoryRevisionRecorded', event => { recorded = event.detail; });
    await harness.context.window.Trellis.history.createCheckpoint('Reference checkpoint');
    assert.equal(recorded.snapshot.snapshotId, recorded.revision.id);
    assert.equal(recorded.snapshot.compressedXml, undefined); assert.equal(recorded.snapshot.compressedKind, undefined);
    assert.ok(recorded.snapshot.byteSize > 0); assert.equal(recorded.snapshot.storageKind, 'full');
}); // NEW

test('whole-document comparison distinguishes identical object IDs on different pages and wrapper attributes', async () => { // NEW
    const harness = loadPlugin(); await settle();
    const page = (id, label) => `<diagram id="${id}"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><object id="bed" label="${label}"><mxCell parent="1" vertex="1"/></object></root></mxGraphModel></diagram>`;
    const before = '<mxfile>' + page('a', 'One') + page('b', 'Two') + '</mxfile>', after = '<mxfile>' + page('a', 'One') + page('b', 'Changed') + '</mxfile>';
    const diff = harness.context.window.Trellis.history._test.diffSnapshotWithCurrent(before, after);
    assert.deepEqual(Array.from(diff.changed), [JSON.stringify(['b', 'bed'])]);
}); // NEW

test('shared checkpoints record accepted objects while the displayed canvas remains stale', async () => { // NEW
    const harness = loadPlugin(); await settle();
    const viewed = "<mxGraphModel><root><mxCell id='0'/><mxCell id='1' parent='0'/><mxCell id='b' parent='1' value='B0'/></root></mxGraphModel>", accepted = viewed.replace('B0', 'B1');
    harness.setSerialized(viewed); harness.graph.__trellisSharing = { isExplicitRefresh: () => true, historyXml: async () => accepted };
    const saved = await harness.context.window.Trellis.history.createCheckpoint('Accepted shared state');
    const snapshot = await harness.context.window.Trellis.history._test.components.HistoryStore.loadSnapshot(saved.revision.id);
    assert.match(snapshot.compressed_xml || snapshot.xml || snapshot.compressedXml, /B1/); assert.equal(harness.restoredXml(), null);
});

test("history API records a baseline and exposes a side-panel action", async () => {
    const harness = loadPlugin();
    await settle();
    assert.ok(harness.context.window.Trellis.history.run);
    assert.ok(harness.context.window.Trellis.history.getLastRestoreAudit);
    assert.ok(harness.context.window.Trellis.history._test.components.ChangeMapRenderer);
    assert.ok(harness.context.window.Trellis.history._test.components.HistoryRecorder);
    assert.ok(harness.context.window.Trellis.history._test.components.HistoryStore);
    assert.ok(harness.context.window.Trellis.history._test.components.HistoryRail);
    assert.ok(harness.actions.trellisChangeMapHistory);
    assert.match(harness.document.body.textContent, /History/);
    assert.equal(harness.dbBridge.state.events[0].category, "System");
    assert.equal(harness.layer.getAttribute("trellis_history_id").startsWith("diagram_"), true);
});

test('shared history imports are idempotent and retain original attribution without re-export events', async () => { // NEW
    const harness = loadPlugin();
    await settle(20);
    const history = harness.context.window.Trellis.history;
    const compressedXml = '<mxGraphModel><root><mxCell id="0"/></root></mxGraphModel>';
    const encoded = encodeRevision(compressedXml); // NEW
    const entry = { version: 2, generation: 'local-v2', // CHANGE
        revision: { id: 'remote-revision', diagramHistoryId: history.getDiagramId(), actorUserId: 'remote-user', actorName: 'Remote', actorRole: 'regular', timestamp: Date.now(), category: 'Diagram', action: 'change', origin: 'remote', title: 'Remote saved work', parentRevisionId: 'not-yet-arrived' },
        record: { ...encoded, payload: encoded.payload.toString('base64'), hash: encoded.contentHash }
    };
    await harness.dbBridge.service.run('import', { entry }); // NEW: the transport verifies and stores before notifying the renderer.
    let exported = 0;
    harness.context.window.addEventListener('trellisHistoryRevisionRecorded', () => exported++);
    await history.importShared(entry);
    await history.importShared(entry);
    assert.equal(harness.dbBridge.state.events.filter(row => row.id === 'remote-revision').length, 1);
    assert.equal(history.list().find(row => row.id === 'remote-revision').actorUserId, 'remote-user');
    assert.equal(history.list().find(row => row.id === 'remote-revision').parentRevisionId, 'not-yet-arrived');
    assert.equal(exported, 0);
});

test('sidebar tabs survive native Format refresh and retain History context', async () => { // CHANGE
    const harness = loadPlugin();
    await settle();
    const nativeFormat = harness.document.getElementById("native-format");
    const originalRefresh = harness.ui.format.refresh;
    const originalImmediateRefresh = harness.ui.format.immediateRefresh;
    const originalClear = harness.ui.format.clear;
    assert.equal(nativeFormat.parentNode, harness.ui.format.container); // CHANGE
    assert.equal(harness.ui.formatWidth, 240); // NEW
    assert.equal(harness.document.querySelector('.trellis-changemap-history-button'), null); // NEW
    harness.actions.trellisChangeMapHistory.funct();
    assert.equal(harness.ui.formatWidth, 340);
    assert.equal(harness.ui.refreshed, true);
    assert.ok(harness.firedEvents.includes("formatWidthChanged"));
    assert.match(harness.formatContainer.textContent, /ChangeMap History/);
    assert.notEqual(nativeFormat.parentNode, harness.formatContainer);
    assert.equal(harness.ui.format.refresh, originalRefresh); // CHANGE
    assert.equal(harness.ui.format.immediateRefresh, originalImmediateRefresh); // CHANGE
    assert.equal(harness.ui.format.clear, originalClear); // CHANGE
    harness.ui.format.refresh();
    harness.ui.format.immediateRefresh();
    harness.ui.format.clear();
    assert.match(harness.formatContainer.textContent, /ChangeMap History/);
    assert.equal(harness.document.querySelectorAll('[role=tab]').length, 2); // NEW
    assert.equal(harness.graph.__ccPanelVisible, true); // NEW
    const panel = harness.ui.__trellisRightSidebar.historyHost.firstChild; panel.scrollTop = 80; // NEW
    harness.graph.__ccHistorySelectedId = 'remember-me'; harness.graph.__ccHistoryFilter = 'History'; // NEW
    const overlay = harness.document.createElement('div'); harness.document.body.appendChild(overlay); harness.graph.__ccHistoryCompareOverlays = [overlay]; // NEW
    harness.graph.setSelectionCell(harness.cell); // NEW
    harness.document.getElementById('trellis-sidebar-tab-format').click(); // CHANGE
    assert.equal(harness.ui.formatWidth, 240); // CHANGE
    assert.equal(harness.ui.format.refresh, originalRefresh);
    assert.equal(harness.ui.format.immediateRefresh, originalImmediateRefresh);
    assert.equal(harness.ui.format.clear, originalClear);
    assert.equal(harness.document.getElementById('native-format').parentNode, harness.ui.format.container); // CHANGE
    assert.match(harness.ui.format.container.textContent, /cell-a/); assert.equal(overlay.parentNode, null); // NEW
    assert.equal(harness.graph.__ccHistorySelectedId, 'remember-me'); assert.equal(harness.graph.__ccHistoryFilter, 'History'); // NEW
    harness.document.getElementById('trellis-sidebar-tab-history').click(); assert.equal(panel.scrollTop, 80); // NEW
    harness.actions.trellisChangeMapHistory.funct(); assert.equal(harness.graph.__ccPanelVisible, true); // NEW: repeated openers never collapse History.
});

test('fileLoaded clears document history context and preserves the selected sidebar', async () => { // CHANGE
    const harness = loadPlugin();
    await settle();
    const originalRefresh = harness.ui.format.refresh;
    const originalImmediateRefresh = harness.ui.format.immediateRefresh;
    const originalClear = harness.ui.format.clear;
    harness.actions.trellisChangeMapHistory.funct();
    harness.context.window.Trellis.history._test.components.ChangeMapRenderer.enable("createdmap");
    harness.graph.__ccHistorySelectedId = "old-revision";
    harness.graph.__ccFiltered = [{ cell: harness.cell, ts: 1 }];
    harness.graph.__ccNavIndex = 0;
    const overlay = harness.document.createElement("div");
    harness.document.body.appendChild(overlay);
    harness.graph.__ccHistoryCompareOverlays = [overlay];
    assert.equal(harness.graph.__ccMode, "createdmap");
    assert.ok(harness.graph.__ccApplyTimer);
    assert.match(harness.formatContainer.textContent, /ChangeMap History/);
    harness.fireEditorEvent("fileLoaded");
    await settle();
    assert.equal(harness.graph.__ccMode, "none");
    assert.equal(harness.graph.__ccPanelVisible, true); // CHANGE
    assert.equal(harness.graph.__ccApplyTimer, null);
    assert.equal(harness.graph.__ccFiltered.length, 0);
    assert.equal(harness.graph.__ccHistorySelectedId, null);
    assert.equal(harness.graph.__ccHistoryCompareOverlays.length, 0);
    assert.equal(overlay.parentNode, null);
    assert.equal(harness.ui.formatWidth, 340); // CHANGE
    assert.equal(harness.ui.format.refresh, originalRefresh);
    assert.equal(harness.ui.format.immediateRefresh, originalImmediateRefresh);
    assert.equal(harness.ui.format.clear, originalClear);
    assert.equal(harness.document.getElementById('native-format').parentNode, harness.ui.format.container); // CHANGE
    assert.match(harness.formatContainer.textContent, /ChangeMap History/); // CHANGE
    harness.fireEditorEvent("fileLoaded");
    await settle();
    assert.equal(harness.graph.__ccMode, "none");
    assert.equal(harness.graph.__ccPanelVisible, true); // CHANGE
    assert.match(harness.formatContainer.textContent, /ChangeMap History/); // CHANGE
});

test('sidebar remembers separate widths, visibility and selected tab across renderer restarts', async t => { // NEW
    const first = loadPlugin({ formatWidth: 260 }); await settle(); const sidebar = first.ui.__trellisRightSidebar; assert.equal(first.ui.formatWidth, 260); // NEW
    sidebar.resize(280); sidebar.select('history'); sidebar.resize(470); first.actions.format.funct(); // NEW
    assert.equal(first.ui.formatWidth, 0); assert.equal(sidebar.state().activeTab, 'history'); // NEW
    const second = loadPlugin({ storage: first.stored() }); await settle(); // NEW
    t.after(() => { for (const h of [first, second]) { h.dbBridge.service.close(); h.context.window.close(); } }); // NEW
    assert.equal(second.ui.formatWidth, 0); second.actions.format.funct(); assert.equal(second.ui.formatWidth, 470); // NEW
    second.document.getElementById('trellis-sidebar-tab-format').click(); assert.equal(second.ui.formatWidth, 280); // NEW
    second.context.window.innerWidth = 260; second.context.window.dispatchEvent(new second.context.window.Event('resize')); // NEW
    assert.equal(second.ui.formatWidth, 220); assert.equal(second.ui.__trellisRightSidebar.state().widths.format, 280); // NEW
    second.context.window.innerWidth = 1000; second.context.window.dispatchEvent(new second.context.window.Event('resize')); assert.equal(second.ui.formatWidth, 280); // NEW
    second.ui.hsplitPosition = 800; second.context.window.dispatchEvent(new second.context.window.Event('resize')); assert.equal(second.ui.formatWidth, 160); // NEW: reserve canvas space beside an open shapes sidebar.
}); // NEW

test('sidebar preferences follow identity, reset safely, and tolerate unavailable storage', async t => { // NEW
    const h = loadPlugin(); await settle(); const sidebar = h.ui.__trellisRightSidebar; // NEW
    const failed = loadPlugin({ storageFails: true }); await settle(); // NEW
    t.after(() => { for (const fixture of [h, failed]) { fixture.dbBridge.service.close(); fixture.context.window.close(); } }); // NEW
    sidebar.select('history'); sidebar.resize(460); sidebar.setVisible(false); // NEW
    h.signIn('sidebar-bob'); assert.equal(h.ui.formatWidth, 240); assert.equal(sidebar.state().activeTab, 'format'); // NEW
    sidebar.resize(290); h.signIn('sidebar-alice'); assert.equal(h.ui.formatWidth, 0); assert.equal(sidebar.state().widths.history, 460); // NEW
    h.context.window.TrellisPreferences.resetCurrent(); assert.equal(h.ui.formatWidth, 240); assert.equal(sidebar.state().activeTab, 'format'); // NEW
    failed.ui.__trellisRightSidebar.select('history'); failed.ui.__trellisRightSidebar.resize(430); failed.actions.format.funct(); failed.actions.format.funct(); // NEW
    assert.equal(failed.ui.formatWidth, 430); assert.equal(failed.graph.__ccPanelVisible, true); // NEW
}); // NEW

test('sidebar keyboard tabs and resize handle expose accessible selection and independent widths', async t => { // NEW
    const h = loadPlugin(); await settle(); t.after(() => { h.dbBridge.service.close(); h.context.window.close(); }); // NEW
    const format = h.document.getElementById('trellis-sidebar-tab-format'), history = h.document.getElementById('trellis-sidebar-tab-history'); // NEW
    format.dispatchEvent(new h.context.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); // NEW
    assert.equal(history.getAttribute('aria-selected'), 'true'); assert.equal(format.tabIndex, -1); assert.equal(h.document.activeElement, history); // NEW
    const handle = h.document.querySelector('[role=separator]'); handle.dispatchEvent(new h.context.window.KeyboardEvent('keydown', { key: 'ArrowLeft' })); // NEW
    assert.equal(h.ui.formatWidth, 350); history.dispatchEvent(new h.context.window.KeyboardEvent('keydown', { key: 'Home', bubbles: true })); // NEW
    assert.equal(h.ui.formatWidth, 240); assert.equal(format.getAttribute('aria-selected'), 'true'); // NEW
}); // NEW

test('floating Format windows retain the independent History fallback', async t => { // NEW
    const h = loadPlugin({ floating: true }); await settle(); t.after(() => { h.dbBridge.service.close(); h.context.window.close(); }); // NEW
    assert.equal(h.ui.__trellisRightSidebar, undefined); h.actions.trellisChangeMapHistory.funct(); // NEW
    assert.equal(h.graph.__ccPanelVisible, true); assert.equal(h.document.getElementById('native-format').parentNode, h.formatContainer); // NEW
    h.context.window.Trellis.history._test.components.HistoryRail.hide(); assert.equal(h.graph.__ccPanelVisible, false); // NEW
}); // NEW

test('sidebar mouse resizing persists the active width and retires a previous owner drag', async t => { // NEW
    const h = loadPlugin(); await settle(); t.after(() => { h.dbBridge.service.close(); h.context.window.close(); }); // NEW
    const sidebar = h.ui.__trellisRightSidebar, handle = h.document.querySelector('[role=separator]'); sidebar.select('history'); // NEW
    const send = (node, type, clientX) => node.dispatchEvent(new h.context.window.MouseEvent(type, { clientX, bubbles: true, cancelable: true })); // NEW
    send(handle, 'mousedown', 600); send(h.document, 'mousemove', 530); send(h.document, 'mouseup', 530); assert.equal(h.ui.formatWidth, 410); // NEW
    send(handle, 'mousedown', 530); h.signIn('sidebar-bob'); send(h.document, 'mousemove', 400); send(h.document, 'mouseup', 400); // NEW
    assert.equal(h.ui.formatWidth, 240); h.signIn('sidebar-alice'); assert.equal(h.ui.formatWidth, 410); // NEW
    sidebar.applyFormatWidth(530); assert.equal(h.ui.formatWidth, 530); sidebar.select('format'); assert.equal(h.ui.formatWidth, 240); // NEW
    sidebar.setVisible(false); sidebar.restore(); assert.equal(h.ui.formatWidth, 0); // NEW
}); // NEW

test('sidebar layout preserves the native camera and scrolling through width changes', async t => { // NEW
    const h = loadPlugin(); await settle(); t.after(() => { h.dbBridge.service.close(); h.context.window.close(); }); // NEW
    const view = h.graph.view, canvas = h.graph.container; view.scale = 1.5; view.translate = { x: 15, y: 25 }; canvas.scrollLeft = 80; canvas.scrollTop = 90; // NEW
    view.scaleAndTranslate = (scale, x, y) => { view.scale = scale; view.translate = { x, y }; }; // NEW
    h.ui.refresh = () => { view.scale = 2; view.translate = { x: 100, y: 200 }; canvas.scrollLeft = 0; canvas.scrollTop = 0; }; // NEW
    h.ui.__trellisRightSidebar.select('history'); h.ui.__trellisRightSidebar.resize(440); h.ui.toggleFormatPanel(false); h.ui.toggleFormatPanel(true); // NEW
    assert.deepEqual({ scale: view.scale, x: view.translate.x, y: view.translate.y, left: canvas.scrollLeft, top: canvas.scrollTop }, { scale: 1.5, x: 15, y: 25, left: 80, top: 90 }); // NEW
    const frames = []; h.context.window.requestAnimationFrame = fn => frames.push(fn); h.graph.getPagePadding = () => ({ x: 0, y: 0 }); h.ui.__trellisRightSidebar.select('format'); // NEW
    canvas.dispatchEvent(new h.context.window.Event('wheel')); view.translate.x = 45; canvas.scrollTop = 120; // NEW
    const newerPadding = () => ({ x: 10, y: 10 }); h.graph.getPagePadding = newerPadding; // NEW
    while (frames.length) frames.shift()(); assert.equal(view.translate.x, 45); assert.equal(canvas.scrollTop, 120); assert.equal(h.graph.getPagePadding, newerPadding); // NEW: new navigation wins over queued camera restoration.
}); // NEW

test("semantic run records outer category and nested category as a tag", async () => {
    const harness = loadPlugin({ instantTimers: true });
    await settle();
    harness.setSerialized("<mxGraphModel><root><mxCell id='0'/><mxCell id='1' parent='0'/><mxCell id='cell-a' parent='1' value='changed'><mxGeometry x='10' y='20' width='80' height='40' as='geometry'/></mxCell></root></mxGraphModel>");
    harness.context.window.Trellis.history.run({ category: "Garden scheduling", action: "generate", title: "Generate schedule" }, () => {
        harness.context.window.Trellis.history.run({ category: "Tasks", action: "sync", title: "Sync tasks" }, () => {
            harness.model.fireChange({ changes: [{ constructor: { name: "mxValueChange" }, cell: harness.cell }] });
        });
    });
    await settle();
    const event = harness.dbBridge.state.events[harness.dbBridge.state.events.length - 1];
    assert.equal(event.category, "Garden scheduling");
    assert.equal(event.title, "Generate schedule");
    assert.deepEqual(JSON.parse(event.tags_json), ["Tasks"]);
    assert.deepEqual(JSON.parse(event.affected_cell_ids), ["cell-a"]);
    const metadata = JSON.parse(event.metadata_json);
    assert.deepEqual(metadata.bounds, { x: 10, y: 20, width: 80, height: 40 });
    assert.deepEqual(metadata.center, { x: 50, y: 40 });
});

test("history metadata includes the active Trellis user actor", async () => {
    const harness = loadPlugin({
        instantTimers: true,
        users: {
            withActorMetadata(metadata) { return Object.assign({}, metadata, { actorUserId: "user_alice", actorName: "Alice", actorRole: "admin" }); },
            listUsers() { return [{ id: "user_alice", name: "Alice", admin: true }]; }
        }
    });
    await settle();
    harness.setSerialized("<mxGraphModel><root><mxCell id='0'/><mxCell id='1' parent='0'/><mxCell id='cell-a' parent='1' value='actor'><mxGeometry x='10' y='20' width='80' height='40' as='geometry'/></mxCell></root></mxGraphModel>");
    harness.context.window.Trellis.history.run({ category: "Tasks", action: "actor", title: "Actor change" }, () => {
        harness.model.fireChange({ changes: [{ constructor: { name: "mxValueChange" }, cell: harness.cell }] });
    });
    await settle();
    const event = harness.dbBridge.state.events[harness.dbBridge.state.events.length - 1];
    const metadata = JSON.parse(event.metadata_json);
    assert.equal(metadata.actorUserId, "user_alice");
    assert.equal(metadata.actorName, "Alice");
    assert.equal(metadata.actorRole, "admin");
});

test("history event targets accept explicit semantic bounds and union multi-cell model bounds", async () => {
    const harness = loadPlugin({ instantTimers: true });
    await settle();
    harness.setSerialized("<mxGraphModel><root><mxCell id='0'/><mxCell id='1' parent='0'/><mxCell id='cell-a' parent='1' value='changed'/><mxCell id='cell-b' parent='1' value='changed'/></root></mxGraphModel>");
    const cellB = appendChild(harness.layer, makeXmlCell(harness.document, "cell-b", { label: "B" }));
    cellB.geometry = { x: 120, y: 70, width: 30, height: 20 };
    harness.model.index(cellB);
    harness.context.window.Trellis.history.run({ category: "Tasks", action: "bulk", title: "Bulk task update" }, () => {
        harness.model.fireChange({ changes: [{ constructor: { name: "mxGeometryChange" }, cell: harness.cell }, { constructor: { name: "mxGeometryChange" }, cell: cellB }] });
    });
    await settle();
    let metadata = JSON.parse(harness.dbBridge.state.events[harness.dbBridge.state.events.length - 1].metadata_json);
    assert.deepEqual(metadata.bounds, { x: 10, y: 20, width: 140, height: 70 });
    assert.deepEqual(metadata.center, { x: 80, y: 55 });

    harness.setSerialized("<mxGraphModel><root><mxCell id='0'/><mxCell id='1' parent='0'/><mxCell id='cell-a' parent='1' value='explicit'/></root></mxGraphModel>");
    harness.context.window.Trellis.history.run({ category: "Tasks", action: "explicit", title: "Explicit target", bounds: { x: 200, y: 300, width: 40, height: 60 }, center: { x: 220, y: 330 } }, () => {
        harness.model.fireChange({ changes: [{ constructor: { name: "mxValueChange" }, cell: harness.cell }] });
    });
    await settle();
    metadata = JSON.parse(harness.dbBridge.state.events[harness.dbBridge.state.events.length - 1].metadata_json);
    assert.deepEqual(metadata.bounds, { x: 200, y: 300, width: 40, height: 60 });
    assert.deepEqual(metadata.center, { x: 220, y: 330 });
});

test('history pages retain access to old revisions while recording stays bounded', async t => { // NEW
    const h = loadPlugin({ instantTimers: true }); // NEW
    t.after(() => { h.dbBridge.service.close(); h.context.window.close(); }); // NEW
    await settle(); const api = h.context.window.Trellis.history, diagramId = api.getDiagramId(); // NEW
    for (let index = 0; index < 125; index++) { // NEW
        const xml = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><object id="a" label="Edit '+index+'"><mxCell parent="1" vertex="1"/></object></root></mxGraphModel>'; // NEW
        await h.dbBridge.service.run('record',{diagramId,xml,metadata:{id:'old-'+index,title:'Edit '+index,timestamp:1000+index}}); // NEW
    } // NEW
    await api.refresh(); assert.equal(api.list().length,100); // NEW
    h.actions.trellisChangeMapHistory.funct(); await settle(); // NEW
    const older = Array.from(h.document.querySelectorAll('button')).find(button => button.textContent === 'Older revisions'); // NEW
    assert.ok(older); assert.equal(older.disabled,false); older.click(); await settle(); // NEW
    assert.equal(h.graph.__ccHistoryOffset,100); assert.ok(api.list().some(revision => revision.id === 'old-0')); // NEW
    const oldPage = api.list().map(revision => revision.id).join(','); // NEW
    await api.createCheckpoint('New checkpoint while browsing'); // NEW
    assert.equal(api.list().map(revision => revision.id).join(','),oldPage); // NEW
    const newer = Array.from(h.document.querySelectorAll('button')).find(button => button.textContent === 'Newer revisions'); // NEW
    newer.click(); await settle(); assert.equal(api.list().length,100); assert.ok(api.list().some(revision => revision.title === 'New checkpoint while browsing')); // NEW
}); // NEW

test("history panel filters revisions and restore loads the selected snapshot", async () => {
    const harness = loadPlugin({ instantTimers: true });
    const lifecycle = [];
    const audits = [];
    harness.context.window.addEventListener("trellisHistoryBeforeRestore", ev => { lifecycle.push("before"); audits.push(ev.detail.audit); assert.equal(harness.context.window.Trellis.history.isRestoring(), true); });
    harness.context.window.addEventListener("trellisHistoryAfterRestore", ev => { lifecycle.push("after"); audits.push(ev.detail.audit); assert.equal(harness.context.window.Trellis.history.isRestoring(), true); });
    harness.context.window.addEventListener("trellisHistoryCompareCleared", () => lifecycle.push("cleared"));
    await settle();
    harness.actions.trellisChangeMapHistory.funct();
    harness.setSerialized("<mxGraphModel><root><mxCell id='0'/><mxCell id='1' parent='0'/><mxCell id='cell-a' parent='1' value='restored'><mxGeometry x='30' y='40' width='90' height='45' as='geometry'/></mxCell></root></mxGraphModel>");
    await harness.context.window.Trellis.history.createCheckpoint("Manual checkpoint");
    await settle();
    const filter = harness.document.querySelector("select:last-of-type");
    filter.value = "History";
    filter.dispatchEvent(new harness.context.window.Event("change"));
    assert.match(harness.document.body.textContent, /Manual checkpoint/);
    const revision = harness.context.window.Trellis.history.list().find(entry => entry.title === "Manual checkpoint");
    assert.ok(revision, "missing checkpoint revision");
    harness.context.window.Trellis.history._test.components.HistoryRail.select(revision.id);
    assert.deepEqual(harness.graph.fitted.bounds, revision.bounds);
    assert.equal(harness.graph.fitted.border, 16);
    assert.equal(harness.graph.scrolled, undefined);
    const restoreResult = await harness.context.window.Trellis.history.restore(revision.id);
    await settle();
    assert.equal(restoreResult, true);
    assert.equal(harness.context.window.Trellis.history.isRestoring(), false);
    assert.match(harness.restoredXml(), /value='restored'|value="restored"/);
    assert.equal(harness.ui.undoCleared, true);
    assert.deepEqual(lifecycle.filter(name => name === "before" || name === "after"), ["before", "after"]);
    assert.ok(lifecycle.includes("cleared"));
    assert.equal(audits.length, 2);
    assert.equal(audits[0], audits[1]);
    const audit = harness.context.window.Trellis.history.getLastRestoreAudit();
    assert.equal(audit.sourceRevisionId, revision.id);
    assert.equal(audit.loadedHash, audit.afterRehydrateHash);
    assert.equal(audit.warnings.length, 0);
    assert.match(harness.document.body.textContent, /Graph restored\. External Trellis data was not rolled back\./);
    const restoreRevision = harness.context.window.Trellis.history.list().find(entry => entry.restoredFromRevisionId === revision.id);
    assert.ok(restoreRevision, "missing restore revision");
    assert.equal(restoreRevision.restoreAudit.sourceRevisionId, revision.id);
});

test("history compare reports added changed and deleted revisions", async () => {
    const harness = loadPlugin();
    await settle();
    const oldXml = "<mxGraphModel><root><mxCell id='0'/><mxCell id='1' parent='0'/><mxCell id='cell-a' parent='1' value='old'><mxGeometry x='10' y='20' width='80' height='40' as='geometry'/></mxCell><mxCell id='cell-deleted' parent='1'><mxGeometry x='70' y='80' width='25' height='25' as='geometry'/></mxCell></root></mxGraphModel>";
    const currentXml = "<mxGraphModel><root><mxCell id='0'/><mxCell id='1' parent='0'/><mxCell id='cell-a' parent='1' value='new'><mxGeometry x='10' y='20' width='80' height='40' as='geometry'/></mxCell><mxCell id='cell-added' parent='1'><mxGeometry x='100' y='120' width='30' height='30' as='geometry'/></mxCell></root></mxGraphModel>";
    const diff = harness.context.window.Trellis.history._test.diffSnapshotWithCurrent(oldXml, currentXml);
    assert.deepEqual(Array.from(diff.added), ["cell-added"]);
    assert.deepEqual(Array.from(diff.changed), ["cell-a"]);
    assert.deepEqual(Array.from(diff.deleted).map(entry => entry.id), ["cell-deleted"]);
});

test("history event targets preserve deleted-cell and diff fallback bounds", async () => {
    const oldXml = "<mxGraphModel><root><mxCell id='0'/><mxCell id='1' parent='0'/><mxCell id='cell-a' parent='1'><mxGeometry x='10' y='20' width='80' height='40' as='geometry'/></mxCell><mxCell id='cell-deleted' parent='1'><mxGeometry x='70' y='80' width='25' height='25' as='geometry'/></mxCell></root></mxGraphModel>";
    const currentXml = "<mxGraphModel><root><mxCell id='0'/><mxCell id='1' parent='0'/><mxCell id='cell-a' parent='1'><mxGeometry x='10' y='20' width='80' height='40' as='geometry'/></mxCell></root></mxGraphModel>";
    const harness = loadPlugin({ instantTimers: true, serialized: oldXml });
    await settle();
    harness.setSerialized(currentXml);
    harness.model.fireChange({ changes: [{ constructor: { name: "mxChildChange" }, previous: { id: "cell-deleted" } }] });
    await settle();
    let metadata = JSON.parse(harness.dbBridge.state.events[harness.dbBridge.state.events.length - 1].metadata_json);
    assert.deepEqual(metadata.bounds, { x: 70, y: 80, width: 25, height: 25 });
    assert.deepEqual(metadata.center, { x: 82.5, y: 92.5 });

    const fallback = loadPlugin({ instantTimers: true, serialized: oldXml });
    await settle();
    fallback.setSerialized("<mxGraphModel><root><mxCell id='0'/><mxCell id='1' parent='0'/><mxCell id='cell-a' parent='1' value='changed'><mxGeometry x='30' y='40' width='90' height='45' as='geometry'/></mxCell><mxCell id='cell-deleted' parent='1'><mxGeometry x='70' y='80' width='25' height='25' as='geometry'/></mxCell></root></mxGraphModel>");
    fallback.model.fireChange({ changes: [{ constructor: { name: "mxValueChange" } }] });
    await settle();
    metadata = JSON.parse(fallback.dbBridge.state.events[fallback.dbBridge.state.events.length - 1].metadata_json);
    assert.deepEqual(metadata.bounds, { x: 30, y: 40, width: 90, height: 45 });
    assert.deepEqual(metadata.center, { x: 75, y: 62.5 });
});

test("history compare handles corrupt compressed snapshots without throwing", async () => {
    const harness = loadPlugin({ instantTimers: true, Graph: { decompress() { throw new Error("bad snapshot"); } } });
    await settle();
    await harness.context.window.Trellis.history.createCheckpoint("Corrupt checkpoint");
    await settle();
    const revision = harness.context.window.Trellis.history.list().find(entry => entry.title === "Corrupt checkpoint");
    harness.dbBridge.corrupt(revision.id); // CHANGE: corrupt the actual stored payload.
    harness.context.window.Trellis.history._test.components.HistoryRail.select(revision.id);
    await harness.context.window.Trellis.history._test.components.ChangeMapRenderer.compare();
    assert.match(harness.graph.__ccHistoryWarning, /unreadable/);
});

test("history restore rejects corrupt snapshots without replacing graph or recording restore", async () => {
    const harness = loadPlugin({ instantTimers: true, Graph: { decompress() { throw new Error("bad snapshot"); } } });
    await settle();
    await harness.context.window.Trellis.history.createCheckpoint("Corrupt restore checkpoint");
    await settle();
    const revision = harness.context.window.Trellis.history.list().find(entry => entry.title === "Corrupt restore checkpoint");
    harness.dbBridge.corrupt(revision.id); // CHANGE: corrupt the actual stored payload.
    const node = harness.document.createElement("div");
    harness.document.body.appendChild(node);
    harness.graph.__ccHistoryCompareOverlays = [node];
    const beforeCount = harness.context.window.Trellis.history.list().length;
    const result = await harness.context.window.Trellis.history.restore(revision.id);
    await settle();
    assert.equal(result, false);
    assert.equal(harness.restoredXml(), null);
    assert.equal(harness.context.window.Trellis.history.list().length, beforeCount);
    assert.equal(harness.context.window.Trellis.history.list().some(entry => entry.restoredFromRevisionId === revision.id), false);
    assert.equal(node.parentNode, null);
    const audit = harness.context.window.Trellis.history.getLastRestoreAudit();
    assert.equal(audit.sourceRevisionId, revision.id);
    assert.equal(audit.warnings[0].code, "unreadableSnapshot");
    assert.match(harness.graph.__ccHistoryWarning, /unreadable/);
});

test('history membership review cancels restoration and rechecks consent after capture', async t => { // CHANGE
    const h = loadPlugin({ instantTimers: true }); t.after(() => { h.dbBridge.service.close(); h.context.window.close(); }); // CHANGE
    await settle(); const api = h.context.window.Trellis.history; await api.createCheckpoint('Membership review'); await settle(); // CHANGE
    const revision = api.list().find(entry => entry.title === 'Membership review'), beforeCount = api.list().length; // CHANGE
    h.context.window.Trellis.users = { reviewTeamMembershipRestore: async () => ({ allowed: false }) }; // CHANGE
    assert.equal(await api.restore(revision.id), false); assert.equal(h.restoredXml(), null); assert.equal(api.list().length, beforeCount); // CHANGE
    h.context.window.Trellis.users = { reviewTeamMembershipRestore: async () => ({ allowed: true, isCurrent: () => false }) }; // CHANGE
    assert.equal(await api.restore(revision.id), false); assert.equal(h.restoredXml(), null); assert.match(h.graph.__ccHistoryWarning, /Team access changed/); // CHANGE
}); // CHANGE

test("history restore warns when after-restore rehydration mutates the graph", async () => {
    const harness = loadPlugin({ instantTimers: true });
    await settle();
    harness.setSerialized("<mxGraphModel><root><mxCell id='0'/><mxCell id='1' parent='0'/><mxCell id='cell-a' parent='1' value='restore-target'><mxGeometry x='10' y='20' width='80' height='40' as='geometry'/></mxCell></root></mxGraphModel>");
    await harness.context.window.Trellis.history.createCheckpoint("Mutation checkpoint");
    await settle();
    const revision = harness.context.window.Trellis.history.list().find(entry => entry.title === "Mutation checkpoint");
    harness.context.window.addEventListener("trellisHistoryAfterRestore", () => {
        assert.equal(harness.context.window.Trellis.history.isRestoring(), true);
        harness.setSerialized("<mxGraphModel><root><mxCell id='0'/><mxCell id='1' parent='0'/><mxCell id='cell-a' parent='1' value='mutated-after-restore'><mxGeometry x='10' y='20' width='80' height='40' as='geometry'/></mxCell></root></mxGraphModel>");
    });
    const result = await harness.context.window.Trellis.history.restore(revision.id);
    await settle();
    assert.equal(result, true);
    const audit = harness.context.window.Trellis.history.getLastRestoreAudit();
    assert.notEqual(audit.loadedHash, audit.afterRehydrateHash);
    assert.equal(audit.warnings.some(entry => entry.code === "rehydrationMutatedGraph"), true);
    assert.match(harness.graph.__ccHistoryWarning, /Plugin rehydration changed the graph/);
    const restoreRevision = harness.context.window.Trellis.history.list().find(entry => entry.restoredFromRevisionId === revision.id);
    assert.equal(restoreRevision.restoreAudit.warnings.some(entry => entry.code === "rehydrationMutatedGraph"), true);
});

test("history degrades when dbBridge is unavailable", async () => {
    const harness = loadPlugin({ dbBridge: false });
    await settle();
    harness.actions.trellisChangeMapHistory.funct();
    assert.match(harness.document.body.textContent, /History storage is unavailable/);
});

test("rejected user edits are not recorded even when rejection is marked by a later listener", async () => {
    const harness = loadPlugin({ instantTimers: true });
    await settle();
    const before = harness.dbBridge.state.events.length;
    harness.model.addListener("change", (_sender, evt) => {
        const edit = evt && evt.getProperty && evt.getProperty("edit");
        if (edit) edit.__trellisUsersRejected = true;
    });
    harness.model.fireChange({ changes: [{ constructor: { name: "mxValueChange" }, cell: harness.cell }] });
    await settle();
    assert.equal(harness.dbBridge.state.events.length, before);
});

test("user map filter dims nonmatching cells when time slicing is disabled", async () => {
    const harness = loadPlugin({ instantTimers: true });
    await settle();
    const cellB = appendChild(harness.layer, makeXmlCell(harness.document, "cell-b", { label: "B" }));
    cellB.geometry = { x: 120, y: 20, width: 80, height: 40 };
    harness.model.index(cellB);
    harness.cell.setAttribute("createdAt", "1000");
    harness.cell.setAttribute("createdByUserId", "alice");
    cellB.setAttribute("createdAt", "2000");
    cellB.setAttribute("createdByUserId", "bob");
    harness.graph.__ccWindowValue = 0;
    harness.graph.__ccUserFilter = "user:alice";
    harness.context.window.Trellis.history._test.components.ChangeMapRenderer.enable("createdmap");
    await settle();
    assert.equal(harness.graph.getCellStyle(harness.cell).strokeOpacity, '100');
    assert.equal(harness.graph.getCellStyle(cellB).strokeColor, '#c7c7cc');
    assert.equal(harness.graph.getCellStyle(cellB).strokeOpacity, '25');
});

test("domain plugins declare semantic history transactions and restore listeners", () => {
    const scheduler = fs.readFileSync(path.join(pluginDir, "Garden_Scheduler_Dialog.js"), "utf8");
    const taskManager = fs.readFileSync(path.join(pluginDir, "Garden_Task_Manager.js"), "utf8");
    const irrigation = fs.readFileSync(path.join(pluginDir, "Garden_Irrigation_Planner.js"), "utf8");
    const linking = fs.readFileSync(path.join(pluginDir, "Vertex_Linking_Standalone.js"), "utf8");
    const metadata = []; // CHANGE
    traverse(parse(scheduler), { ObjectExpression({ node }) { const values = Object.fromEntries(node.properties.filter(property => property.type === 'ObjectProperty' && property.value.type === 'StringLiteral').map(property => [property.key.name || property.key.value, property.value.value])); if (values.category && values.action) metadata.push(values); } }); // CHANGE
    assert.ok(metadata.some(value => value.category === 'Garden scheduling' && value.action === 'saveSchedule')); // CHANGE
    assert.match(taskManager, /category:\s*"Assignments"[\s\S]*action:\s*"assign"/);
    assert.match(taskManager, /category:\s*replacement\.mode === 'sync' \? "Garden scheduling" : "Tasks"/);
    assert.match(irrigation, /category:\s*"Irrigation"[\s\S]*action:\s*label/);
    assert.match(linking, /category:\s*"Data"[\s\S]*tags:\s*\["Links"\]/);
    assert.match(taskManager, /trellisHistoryBeforeRestore[\s\S]*cancelPendingKanbanRepairs/);
    assert.match(taskManager, /if \(isTrellisHistoryRestoring\(\)\) \{ cancelPendingKanbanRepairs\(\); return; \}/);
    assert.match(taskManager, /function repairChangedCards[\s\S]*if \(isTrellisHistoryRestoring\(\)\) return;/);
    assert.match(irrigation, /trellisHistoryBeforeRestore[\s\S]*cancelPendingHudGraphStateSync/);
    assert.match(irrigation, /function syncHudGraphState[\s\S]*if \(isTrellisHistoryRestoring\(\)\) return \[\];/);
    assert.match(linking, /trellisHistoryBeforeRestore[\s\S]*clearAllHighlights/);
    assert.match(taskManager, /trellisHistoryAfterRestore/);
    assert.match(irrigation, /trellisHistoryAfterRestore/);
    assert.match(linking, /trellisHistoryAfterRestore/);
});

/** Deferred XML is owned by the document that requested it, not the document current when it resolves. */ // NEW
test('late history XML cannot initialize a replacement document or overwrite its successful state', async () => { // NEW
    const first = { fileObject: { path: '/first' }, stat: { size: 1024 } }, next = { fileObject: { path: '/next' }, stat: { size: 2048 } }, h = loadPlugin({ file: first }); // NEW
    let current = first, release, reads = 0; const gate = new Promise(resolve => { release = resolve; }), requests = [], request = h.dbBridge.request; // NEW
    h.ui.getCurrentFile = () => current; h.dbBridge.request = (method, input) => { requests.push({ method, input }); return request(method, input); }; // NEW
    const xml = label => '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><object id="note" label="'+label+'"><mxCell parent="1" vertex="1"/></object></root></mxGraphModel>'; // NEW
    h.graph.__trellisSharing = { whenDocumentReady: async () => {}, isExplicitRefresh: () => true, historyXml: async () => ++reads === 1 ? gate : xml('Second') }; // NEW
    await settle(); current = next; h.layer.setAttribute('trellis_history_id', 'next-document'); h.fireEditorEvent('fileLoaded'); await settle(); // NEW
    release(xml('First')); await settle(); await h.context.window.Trellis.history.refresh(); // NEW
    const initialized = requests.filter(item => item.method === 'initialize'); assert.equal(initialized.length, 1); assert.equal(initialized[0].input.diagramId, 'next-document'); assert.match(initialized[0].input.xml, /Second/); // NEW
    assert.doesNotMatch(h.document.body.textContent, /History initialization failed/); h.dbBridge.service.close(); h.context.window.close(); // NEW
}); // NEW

/** Fix the initialization failure, then verify recovery and independent diagram accounting. */ // NEW
test('history refresh retries failed initialization and keeps diagram size when statistics fail', async () => { // NEW
    const file = { fileObject: { path: '/garden' }, stat: { size: 2048 } }, h = loadPlugin({ file }), request = h.dbBridge.request; let fail = true, statisticsFail = false; // NEW
    h.dbBridge.request = (method, input) => { if (method === 'initialize' && fail) return Promise.reject(new Error('Injected initialization failure')); if (method === 'statistics' && statisticsFail) return Promise.reject(new Error('Injected statistics failure')); return request(method, input); }; // NEW
    await settle(); assert.match(h.document.querySelector('.trellis-history-storage-button').textContent, /^2.0 KiB \/ error$/); // CHANGE
    fail = false; await h.context.window.Trellis.history.refresh(); assert.ok(h.context.window.Trellis.history.list().length); // NEW
    statisticsFail = true; await h.context.window.Trellis.history.refreshStorage(); assert.match(h.document.querySelector('.trellis-history-storage-button').textContent, /^2.0 KiB \/ error$/); // CHANGE
    assert.match(h.document.querySelector('.trellis-history-storage-warning').textContent, /Injected statistics failure/); // NEW
    statisticsFail = false; await h.context.window.Trellis.history.refreshStorage(); assert.doesNotMatch(h.document.querySelector('.trellis-history-storage-button').textContent, /error/); h.dbBridge.service.close(); h.context.window.close(); // CHANGE
}); // NEW

/** A fresh visit to A has a new generation even if the same File and diagram IDs are reused. */ // NEW
test('rapid A to B to A switching discards old successes and failures', async () => { // NEW
    const a = { fileObject: { path: '/a' } }, b = { fileObject: { path: '/b' } }, h = loadPlugin({ file: a }); let current = a, releaseA, rejectB, reads = 0; // NEW
    const oldA = new Promise(resolve => { releaseA = resolve; }), oldB = new Promise((_resolve, reject) => { rejectB = reject; }), requests = [], request = h.dbBridge.request; // NEW
    h.ui.getCurrentFile = () => current; h.dbBridge.request = (method, input) => { requests.push({ method, input }); return request(method, input); }; // NEW
    const xml = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><object id="note" label="Latest A"><mxCell parent="1" vertex="1"/></object></root></mxGraphModel>'; // NEW
    h.graph.__trellisSharing = { whenDocumentReady: async () => {}, isExplicitRefresh: () => true, historyXml: async () => ++reads === 1 ? oldA : reads === 2 ? oldB : xml }; // NEW
    await settle(); const id = h.layer.getAttribute('trellis_history_id'); current = b; h.layer.setAttribute('trellis_history_id', 'document-b'); h.fireEditorEvent('fileLoaded'); await settle(); // NEW
    current = a; h.layer.setAttribute('trellis_history_id', id); h.fireEditorEvent('fileLoaded'); await settle(); rejectB(new Error('Obsolete B failed')); releaseA(xml.replace('Latest A', 'Obsolete A')); await settle(); // NEW
    await h.context.window.Trellis.history.refresh(); const initialized = requests.filter(item => item.method === 'initialize'); assert.equal(initialized.length, 1); assert.match(initialized[0].input.xml, /Latest A/); assert.doesNotMatch(h.document.body.textContent, /Obsolete/); // NEW
    h.dbBridge.service.close(); h.context.window.close(); // NEW
}); // NEW

/** Same-actor policy updates are common during open-view and must not repeatedly bind history. */ // NEW
test('permission revalidation preserves the existing history context and recording warnings survive statistics refresh', async () => { // NEW
    const h = loadPlugin(), request = h.dbBridge.request; let initialized = 0, failRecording = false; // NEW
    h.dbBridge.request = (method, input) => { if (method === 'initialize') initialized++; if (method === 'record' && failRecording) return Promise.reject(new Error('Recording disk full')); return request(method, input); }; // NEW
    await settle(); const count = initialized; h.context.window.dispatchEvent(new h.context.window.CustomEvent('trellisUsersSessionChanged')); await settle(); assert.equal(initialized, count); // NEW
    failRecording = true; await h.context.window.Trellis.history.createCheckpoint('Rejected checkpoint'); await h.context.window.Trellis.history.refreshStorage(); // NEW
    assert.match(h.document.querySelector('.trellis-history-storage-warning').textContent, /History recording failed: Recording disk full/); // CHANGE
    failRecording = false; await h.context.window.Trellis.history.createCheckpoint('Recovered checkpoint'); assert.doesNotMatch(h.document.querySelector('.trellis-history-storage-warning').textContent, /Recording disk full/); assert.doesNotMatch(h.graph.__ccHistoryWarning || '', /Recording disk full/); // CHANGE
    h.dbBridge.service.close(); h.context.window.close(); // NEW
}); // NEW

/** Main-process replies may reject after the renderer has already initialized another document. */ // NEW
test('an old latest-revision failure cannot overwrite the replacement document warning', async () => { // NEW
    const a = { fileObject: { path: '/a' } }, b = { fileObject: { path: '/b' } }, h = loadPlugin({ file: a }), request = h.dbBridge.request; let rejectOld, held = false, current = a; // NEW
    h.ui.getCurrentFile = () => current; h.dbBridge.request = (method, input) => { if (method === 'latest' && !held) { held = true; return new Promise((_resolve, reject) => { rejectOld = reject; }); } return request(method, input); }; // NEW
    await settle(); assert.ok(rejectOld); current = b; h.layer.setAttribute('trellis_history_id', 'new-document'); h.fireEditorEvent('fileLoaded'); await settle(); rejectOld(new Error('Obsolete native failure')); await settle(); // NEW
    assert.doesNotMatch(h.graph.__ccHistoryWarning || '', /Obsolete/); assert.doesNotMatch(h.document.body.textContent, /Obsolete/); h.dbBridge.service.close(); h.context.window.close(); // NEW
}); // NEW
