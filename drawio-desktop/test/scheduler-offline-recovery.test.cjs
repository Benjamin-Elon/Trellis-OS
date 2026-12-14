/** Reproduce expiry through the real scheduler, renderer lifecycle, and native activity service. */ // CHANGE
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto'); // CHANGE
const { schedulerFixture } = require('./helpers/scheduler-managed-fixture.cjs'); // CHANGE
const { makeCity } = require('./helpers/garden-scheduler-harness.cjs'); // CHANGE
async function until(predicate) { const deadline = Date.now() + 15000; while (!predicate() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10)); assert.ok(predicate(), 'native recovery should settle'); } // CHANGE
async function nativeScheduler(t, bedFirst) { // CHANGE
    const h = await schedulerFixture(t); // CHANGE
    const crop = await h.saveSchedule(); await h.settle(); await h.save(); h.graph.clearSelection(); await h.settle(); // CHANGE
    const root = h.api.__testWindow, dom = root.document.defaultView; t.after(() => dom.close()); // CHANGE
    const method = { method_id: crop.getAttribute('method_id'), method_category_id: crop.getAttribute('method_category_id'), method_name: 'Direct sow', tasks_required_json: '{}' }, city = Object.assign(makeCity(h.api), { city_id: 1, city_name: 'Test City' }); // CHANGE
    h.w.eval(require('node:fs').readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-project-location.js'), 'utf8')); root.TrellisProjectLocation = h.w.TrellisProjectLocation; // CHANGE: recovery opens against the saved project climate, not retired module city fields.
    const C = h.w.TrellisReferenceCore, row = JSON.parse(JSON.stringify(city)), cityStore = C.capture({ schema: { Cities: { pk: ['city_id'], foreignKeys: [], columns: Object.keys(row).map(name => ({ name, type: typeof row[name] === 'number' ? 'REAL' : 'TEXT', pk: name === 'city_id' ? 1 : 0 })) } }, tables: { Cities: [row] } }); // CHANGE
    root.TrellisProjectLocation.write(h.ui, root.TrellisProjectLocation.capture(1, cityStore)); await h.save(); // CHANGE
    const scopes = new Map(); // CHANGE: test-mode hooks omit the application facade; retain explicit climate views through the production scoped builder.
    root.USL.scheduler.forGarden = (_garden, options = {}) => { // CHANGE
        const store = options.store || h.api.__referenceScope.store; // CHANGE
        if (!scopes.has(store.current)) { // CHANGE
            const publicApi = root.USL.scheduler; // CHANGE
            try { scopes.set(store.current, h.api.forReferenceScope({ ...h.api.__referenceScope, garden: h.garden, store, manifestId: store.current }).schedulerApi); } // CHANGE
            finally { root.USL.scheduler = publicApi; } // CHANGE: creating a test scope must not replace the original dialog API.
        } // CHANGE
        return scopes.get(store.current); // CHANGE
    }; // CHANGE
    root.dbBridge.query = async (_id, sql) => ({ rows: /FROM\s+Plants\b/i.test(sql) ? [h.inputs.plant] : /FROM\s+Cities\b/i.test(sql) ? [city] : /FROM\s+PlantAllowedMethodCategories\b/i.test(sql) ? [{ plant_id: 1, method_category_id: method.method_category_id, method_category_name: 'Direct sow' }] : /FROM\s+PlantingMethods\b/i.test(sql) ? [method] : [] }); // CHANGE
    let dialog, onClose, editor, config; const register = h.w.Trellis.sharing.registerEditor; // CHANGE
    h.w.Trellis.sharing.registerEditor = value => { config = value; editor = register(value); return editor; }; // CHANGE
    h.ui.showDialog = (node, _width, _height, _modal, _closable, close) => { dialog = node; onClose = close; const container = root.document.createElement('div'); container.className = 'geDialog'; container.append(node); root.document.body.append(container); h.ui.dialog = { container }; }; // CHANGE
    h.ui.hideDialog = () => { h.ui.dialog?.container.remove(); h.ui.dialog = null; onClose?.(); }; // CHANGE
    const { createActivityService, LEASE_MS } = await import('../src/main/trellis-activity-service.js'), { writeAtomic } = await import('../src/main/trellis-syncthing-service.js'); // CHANGE
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-scheduler-recovery-')), pair = crypto.generateKeyPairSync('ed25519'); // CHANGE
    const keys = { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) }, userId = h.users.getCurrentUser().id; let clock = 0; // CHANGE
    const service = createActivityService({ canvas: { protocolVersion: 6, shareId: 'private', diagramId: 'recovery', folderPath: path.join(directory, 'project'), members: [{ deviceId: 'device', userId, publicKey: keys.publicKey }] }, deviceId: 'device', keys, writeAtomic, sessionFor: () => 'local', authorize: id => id === userId, monotonic: () => clock }); // CHANGE
    t.after(async () => { await service.close(); const resolved = path.resolve(directory); assert.ok(resolved.startsWith(path.resolve(os.tmpdir()) + path.sep)); await fs.rm(resolved, { recursive: true, force: true, maxRetries: 5 }); }); // CHANGE
    const calls = []; h.bridge.activityAction = async input => { const result = await service.action(1, userId, input); calls.push({ input, result }); return result; }; // CHANGE
    for (let i = 0; i < 100; i++) service.snapshot('local', userId); h.observe(service.snapshot('local', userId)); await h.settle(); // CHANGE: native observations must supersede the fixture's earlier synthetic setup observations.
    const target = bedFirst ? h.bed : crop, open = () => bedFirst ? root.USL.scheduler.openBedScheduleDialog(h.ui, target) : root.USL.scheduler.openScheduleDialog(h.ui, target); // CHANGE
    function type(value) { const field = dialog.querySelector('[aria-label="Season start year"]'); assert.ok(field, dialog.textContent); field.value = value; field.dispatchEvent(new dom.Event('input', { bubbles: true })); } // CHANGE
    return { ...h, root, service, calls, target, open, type, get dialog() { return dialog; }, get editor() { return editor; }, get config() { return config; }, expire() { clock += LEASE_MS + 1; return service.snapshot('local', userId); }, notice: () => h.w.document.querySelector('[data-trellis-draft-recovery]'), restore: () => h.w.document.querySelector('[data-trellis-draft-recovery] button') }; // CHANGE
} // CHANGE
for (const bedFirst of [false, true]) test(`${bedFirst ? 'bed-first' : 'existing'} scheduler releases an expired claim and restores a dirty draft under a fresh claim`, async t => { // CHANGE
    const h = await nativeScheduler(t, bedFirst); // CHANGE
    if (bedFirst) { // NEW: recovering a planting draft does not require permission to change the physical bed.
        const canEdit = h.users.canEditCell; h.users.canEditCell = cell => cell !== h.bed && canEdit(cell); // NEW
        assert.equal(h.users.getBedSchedulingDecision(h.bed).allowed, true); // NEW
    } // NEW
    await h.open(); h.type('2027'); await h.editor.acquire(); const original = h.calls.filter(call => call.input.kind === 'claim').at(-1).result.collaboration.holds.find(hold => hold.key === h.key(h.target)).claimId; // CHANGE
    h.expire(); h.type('2028'); await h.editor.acquire().catch(() => {}); await until(() => !h.dialog.isConnected && h.restore() && !h.restore().disabled); // CHANGE
    const release = h.calls.find(call => call.input.kind === 'release' && call.input.claimIds.includes(original)); assert.ok(release, 'field-only loss retires its native generation'); // CHANGE
    h.restore().click(); await until(() => !h.notice() || h.notice().textContent.includes('waiting:') && !h.restore().disabled); assert.equal(h.notice(), null, h.notice()?.textContent); assert.equal(h.dialog.isConnected, true); assert.equal(h.dialog.querySelector('[aria-label="Season start year"]').value, '2028'); assert.equal(h.editor.dirty(), true); // CHANGE
    const fresh = h.calls.filter(call => call.input.kind === 'claim').at(-1).result; assert.equal(fresh.ok, true); assert.notEqual(fresh.collaboration.holds.find(hold => hold.key === h.key(h.target)).claimId, original); assert.equal(h.file.isModified(), false); // CHANGE
    h.ui.hideDialog(); await h.settle(); // CHANGE
}); // CHANGE
test('a pre-expired bed claim no longer traps every newly opened scheduler', async t => { // CHANGE
    const h = await nativeScheduler(t, true), key = h.key(h.target); await h.service.action(1, h.users.getCurrentUser().id, { kind: 'claim', targets: [key] }); h.expire(); // CHANGE
    await h.open(); h.type('2027'); await h.editor.acquire().catch(() => {}); await until(() => !h.dialog.isConnected && h.restore() && !h.restore().disabled); // CHANGE
    await h.open(); h.type('2028'); await h.editor.acquire(); assert.equal(h.dialog.isConnected, true); assert.equal(h.calls.filter(call => call.input.kind === 'claim').at(-1).result.ok, true); assert.equal(h.notice(), null); h.ui.hideDialog(); await h.settle(); // CHANGE
}); // CHANGE
