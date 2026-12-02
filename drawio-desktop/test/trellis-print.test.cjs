/** Exercise the shipped Print dialog, native paper controls and real personal preference ownership. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { JSDOM } = require('jsdom'); // NEW
const webapp = path.join(__dirname, '../drawio/src/main/webapp'), read = file => fs.readFileSync(path.join(webapp, file), 'utf8'); // NEW
const bundle = read('js/app.min.js'), preferences = read('js/trellis-personal-preferences.js'), resources = read('resources/dia.txt'); // NEW
async function fixture(t, stored = {}) { // NEW
    const dom = new JSDOM('<!doctype html><body><div id="graph"></div></body>', {url: 'https://trellis.test', runScripts: 'outside-only', pretendToBeVisual: true}), w = dom.window; t.after(() => w.close()); // NEW
    let session = {identityId: 'alice', generation: 1}, status, current; const calls = [], errors = [], file = {}; // NEW
    for (const [key, value] of Object.entries(stored)) w.localStorage.setItem(key, value); // NEW
    w.urlParams = {}; w.mxLoadResources = false; w.mxLoadStylesheets = false; w.HTMLCanvasElement.prototype.getContext = () => null; w.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,'; // NEW: this fixture verifies controls and XML rather than raster export.
    w.trellisIdentity = {startupSession: session, getSession: async () => session, onStatus: listener => { status = listener; }}; w.eval(preferences); await w.TrellisPreferences.bootstrap(); w.eval(bundle); w.mxResources.parse(resources); // NEW
    w.EditorUi.isElectronApp = true; w.PrintDialog.previewEnabled = false; const graph = new w.Graph(w.document.querySelector('#graph')); graph.pageFormat = new w.mxRectangle(0, 0, 827, 1169); // NEW
    const undo = new w.mxUndoManager(); graph.model.addListener(w.mxEvent.UNDO, (_sender, event) => undo.undoableEditHappened(event.getProperty('edit'))); // NEW
    const ui = {editor: {graph, cancelFirst: false, isChromelessView: () => false}, pages: [{id: 'first'}, {id: 'second'}], isOffline: () => true, isPagesEnabled: () => true, getServiceName: () => 'draw.io', getCurrentFile: () => file, print: (preview, args) => calls.push({preview, args}), handleError: error => errors.push(error), hideDialog: () => { current?.remove(); }, showDialog: container => { current = container; w.document.body.append(container); }}; ui.currentPage = ui.pages[0]; // NEW
    function open(fn) { current = new w.PrintDialog(ui, null, fn).container; w.document.body.append(current); return current; } // NEW
    function click(label) { const button = [...current.querySelectorAll('button')].find(button => button.textContent === label); assert.ok(button, label); button.click(); } // NEW
    const paper = () => current.querySelector('[data-trellis-print-paper]'), selectSize = value => { const select = paper().querySelector('[aria-label="Paper size"]'); select.value = value; select.dispatchEvent(new w.Event('change', {bubbles: true})); }; // NEW
    return {w, ui, graph, undo, calls, errors, open, click, paper, selectSize, bucket: () => w.TrellisPreferences.install(ui).bucket('print', [], {global: true}), stored: () => Object.fromEntries(Object.entries(w.localStorage)), identity(value) { session = value; status({session}); }, authored: () => JSON.stringify({xml: w.mxUtils.getXml(new w.mxCodec().encode(graph.model)), format: graph.pageFormat, undo: undo.history.length})}; // NEW
} // NEW
test('Print remembers paper only across projects and restart without editing authored data', async t => { // NEW
    const h = await fixture(t), before = h.authored(); h.open(); h.selectSize('a4'); h.paper().querySelector('[value="landscape"]').click(); h.click('Print'); // NEW
    assert.equal(h.errors.length, 0); assert.equal(h.calls.length, 1); assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0].args.pageFormat)), {x: 0, y: 0, width: 1169, height: 827}); assert.equal(h.authored(), before); // NEW
    assert.deepEqual(Array.from(h.bucket().fields()), ['pageFormat']); h.graph.pageFormat = new h.w.mxRectangle(0, 0, 850, 1400); h.open(); assert.equal(h.paper().querySelector('[value="landscape"]').checked, true); h.click('Cancel'); // NEW
    const restarted = await fixture(t, h.stored()); restarted.open(); restarted.click('Print'); assert.equal(restarted.calls[0].args.pageFormat.width, 1169); assert.equal(restarted.calls[0].args.pageFormat.height, 827); // NEW
}); // NEW
test('Cancel discards paper edits; another identity and stale forms cannot inherit or overwrite defaults', async t => { // NEW
    const h = await fixture(t), originalUnit = h.w.Editor.pageSizeUnit; h.open(); h.selectSize('custom'); const units = h.paper().querySelector('[aria-label="Paper size units"]'); units.value = h.w.mxConstants.MILLIMETERS; units.dispatchEvent(new h.w.Event('change', {bubbles: true})); h.click('Cancel'); assert.equal(h.w.Editor.pageSizeUnit, originalUnit); assert.equal(h.bucket().has('pageFormat'), false); h.open(); assert.equal(h.paper().querySelector('[aria-label="Paper size"]').value, 'a4'); // CHANGE: cancelling Print must not change the canvas paper controls' display units.
    h.identity({identityId: 'bob', generation: 2}); h.click('Print'); assert.equal(h.calls.length, 0); assert.match(h.paper().parentElement.querySelector('[role="alert"]').textContent, /active user or document changed/); assert.equal(h.paper().isConnected, true); // CHANGE: stale forms retain their inputs and display inline guidance.
    h.click('Cancel'); h.open(); assert.equal(h.bucket().has('pageFormat'), false); h.selectSize('legal'); h.click('Print'); h.identity({identityId: 'alice', generation: 3}); assert.equal(h.bucket().has('pageFormat'), false); // NEW
}); // NEW
test('Custom paper validates focused input, supports orientation, and keeps invalid values open', async t => { // NEW
    const h = await fixture(t), before = h.authored(); h.open(); h.selectSize('custom'); const width = h.paper().querySelector('[aria-label="Paper width"]'), height = h.paper().querySelector('[aria-label="Paper height"]'), units = h.paper().querySelectorAll('select')[1]; units.value = h.w.mxConstants.POINTS; // NEW
    for (const invalid of ['', '0', '-2', 'Infinity', '1bad', '0.001']) { width.value = invalid; height.value = '900'; width.dispatchEvent(new h.w.Event('blur')); h.click('Print'); assert.equal(h.calls.length, 0, invalid); assert.equal(h.paper().isConnected, true); assert.equal(h.bucket().has('pageFormat'), false); } // NEW
    width.value = '500'; height.value = '900'; h.paper().querySelector('[value="landscape"]').click(); h.click('Print'); assert.equal(h.calls.length, 1); assert.equal(h.calls[0].args.pageFormat.width, 900); assert.equal(h.calls[0].args.pageFormat.height, 500); assert.equal(h.authored(), before); // NEW
}); // NEW
test('Crop disables paper controls and leaves saved defaults unchanged; PDF export receives no override', async t => { // NEW
    const h = await fixture(t); h.bucket().patch({pageFormat: {width: 850, height: 1400}}); const saved = h.stored(); h.open(); const crop = [...h.w.document.querySelectorAll('span')].find(span => span.textContent === h.w.mxResources.get('crop')); crop.click(); assert.equal(h.paper().disabled, true); h.click('Print'); // NEW
    assert.equal(h.calls[0].args.crop, true); assert.equal(h.calls[0].args.pageFormat, undefined); assert.deepEqual(h.stored(), saved); // NEW
    let exported; h.open((_preview, args) => { exported = args; }); assert.equal(h.paper(), null); h.click('Export'); assert.ok(exported); assert.equal(exported.pageFormat, undefined); assert.deepEqual(h.stored(), saved); // NEW
}); // NEW
test('Invalid saved defaults fall back to diagram paper; native page range and fitting stay job-local', async t => { // NEW
    const h = await fixture(t); h.bucket().patch({pageFormat: {width: -1, height: 0}}); h.open(); assert.equal(h.paper().querySelector('[aria-label="Paper size"]').value, 'a4'); // NEW
    h.ui.lastPrintPagesFromInput = '1'; h.ui.lastPrintPagesToInput = '2'; h.ui.lastPrintPagesRadioChecked = true; h.ui.lastPrintFitRadioChecked = true; h.click('Cancel'); h.open(); h.click('Print'); // NEW
    const args = h.calls[0].args; assert.equal(args.pagesFrom, 1); assert.equal(args.pagesTo, 2); assert.equal(args.fit, true); assert.equal(args.allPages, false); assert.equal(args.pageFormat.width, 827); assert.equal(args.pageFormat.height, 1169); // NEW
}); // NEW
test('standard paper dimensions remain exact in every native display unit and orientation', async t => { // NEW
    const h = await fixture(t), originalUnit = h.w.Editor.pageSizeUnit; // CHANGE
    for (const format of h.w.PageSetupDialog.getFormats().filter(format => format.format)) for (const unit of [h.w.mxConstants.POINTS, h.w.mxConstants.INCHES, h.w.mxConstants.MILLIMETERS]) for (const landscape of [false, true]) { // NEW
        h.open(); h.selectSize(format.key); const units = h.paper().querySelector('[aria-label="Paper size units"]'); units.value = unit; units.dispatchEvent(new h.w.Event('change', {bubbles: true})); h.paper().querySelector('[value="' + (landscape ? 'landscape' : 'portrait') + '"]').click(); h.click('Print'); // NEW
        const actual = h.calls.at(-1).args.pageFormat; assert.equal(actual.width, landscape ? format.format.height : format.format.width, format.key + ':' + unit); assert.equal(actual.height, landscape ? format.format.width : format.format.height, format.key + ':' + unit); // NEW
    } // NEW
    assert.equal(h.w.Editor.pageSizeUnit, originalUnit); // NEW: confirmed jobs persist paper dimensions and orientation only.
}); // NEW
test('existing canvas paper controls retain shared units and their format-change listener', async t => { // NEW
    const h = await fixture(t), host = h.w.document.createElement('div'), changes = [], before = h.authored(); h.w.document.body.append(host); h.w.PageSetupDialog.addPageFormatPanel(host, 'canvas-compatibility', h.graph.pageFormat, format => changes.push(format)); // NEW: existing four-argument callers keep the native behavior.
    const units = host.querySelectorAll('select')[1]; units.value = h.w.mxConstants.MILLIMETERS; units.dispatchEvent(new h.w.Event('change')); assert.equal(h.w.Editor.pageSizeUnit, units.value); host.querySelector('[value="landscape"]').click(); assert.equal(changes.at(-1).width, 1169); assert.equal(changes.at(-1).height, 827); assert.equal(h.authored(), before); // NEW: only the caller's existing listener owns authored canvas changes.
}); // NEW
