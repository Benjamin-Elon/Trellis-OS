const { runElectronFixture } = require('./helpers/electron-shutdown.cjs');
/** Exercise the production startup controller and identity forms against controlled IPC races. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { JSDOM } = require('jsdom'); // NEW
const license = { version: '3', termsVersion: '3', declaration: 'ordinary', name: 'Alice', email: 'alice@example.test', signature: 'Alice', oathCompletedAt: '2026-11-24T12:00:00.000Z' }; // NEW
const alice = { identityId: 'alice', username: 'Alice', generation: 1 }; // NEW
const tick = async () => { for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve)); }; // NEW
test('login loading dots, reduced motion and responsive reveal work in Chromium', { timeout: 90000 + 100000 }, async () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = await runElectronFixture([path.join(__dirname, 'helpers/identity-loading-electron.cjs')], { env, timeout: 85000 }); // NEW
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); assert.match(result.stdout, /IDENTITY_LOADING_OK/); // NEW
}); // NEW
function fixture(t, initial = { session: null, licenseStatus: 'required', license: null }) { // NEW
    const dom = new JSDOM('<body><main id="editor"></main></body>', { url: 'https://trellis.test/', runScripts: 'outside-only' }); t.after(() => dom.window.close()); const w = dom.window, calls = [], actions = new Map(); let state = initial, listener, current = null, wizard; // NEW
    w.Trellis = { ui: { applyButtonStyle(control, variant) { control.dataset.variant = variant; } } }; // NEW
    w.trellisIdentity = { getStartupState: async () => state, getSession: async () => state.session, list: async () => ({ session: state.session, identities: [{ id: 'alice', username: 'Alice' }] }), onStatus(fn) { listener = fn; }, onLocked() {}, async unlock(input) { calls.push(['unlock', input]); state = { session: alice, licenseStatus: 'accepted', license }; listener?.({ session: alice }); return { session: alice }; }, async create(input) { calls.push(['create', input]); state = { session: alice, licenseStatus: 'accepted', license: input.license }; listener?.({ session: alice }); return { session: alice }; }, async acceptLicense(input) { calls.push(['license', input]); state = { ...state, licenseStatus: 'accepted', license: input.license }; listener?.({ session: state.session }); }, async lock() { state = { session: null, licenseStatus: 'required', license: null }; listener?.({ session: null }); return { ok: true }; } }; // NEW
    w.trellisGardenLibrary = { cities: async () => ({ cities: [{ cityId: 'test-home', name: 'Test home', region: 'Region', country: 'Country', latitude: 0, longitude: 0 }] }), list: async () => ({ gardens: [] }), listLocal: async () => ({ gardens: [] }) }; // NEW
    w.electron = { request(input, done, failed) { calls.push(['request', input]); done?.({}); }, registerMsgListener() {} }; // NEW
    w.SplashDialog = function(_ui, options) { wizard = options; this.container = w.document.createElement('div'); this.container.className = 'trellis-splash-root'; this.stopNarration = () => calls.push('stopNarration'); }; // NEW: the actual oath renderer has separate source/bundle tests.
    const ui = { container: w.document.getElementById('editor'), actions: { get: id => actions.get(id), addAction(id, funct) { actions.set(id, { funct }); return actions.get(id); } }, menus: { get: () => null }, editor: { graph: {}, addListener() {} }, getCurrentFile: () => current, showSplash() { calls.push('home'); }, checkDrafts() { calls.push('recovery'); }, fileLoaded(value) { calls.push(['loaded', value]); current = value; }, hideDialog() {}, handleError(error) { calls.push(['error', error.message]); } }; // NEW
    for (const name of ['trellis-project-location.js', 'trellis-garden-home.js', 'trellis-identity-gate.js']) w.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js', name), 'utf8')); w.TrellisGardenHome.install(ui); // NEW
    const find = label => [...w.document.querySelectorAll('button')].find(control => control.textContent === label); // NEW
    return { w, ui, calls, find, gate: w.TrellisIdentityGate, setState(value) { state = value; }, setFile(value) { current = value; }, notify: value => listener(value), wizard: () => wizard }; // NEW
} // NEW

test('minimized startup pauses scheduling for login and releases every scope after authentication', { timeout: 5000 }, async t => { // NEW
    const f = fixture(t), phases = new Map(); let sequence = 0; // NEW
    f.w.trellisLoading = { async request(method, payload) { if (method === 'begin') { const id = String(++sequence); phases.set(id, { kind: payload.kind, waiting: false }); return { id }; } if (method === 'finish') phases.delete(payload.id); else if (method === 'pause') phases.get(payload.id).waiting = true; else if (method === 'resume') phases.get(payload.id).waiting = false; }, onState(callback) { callback({ visible: true, minimized: true }); return () => {}; } }; // NEW
    f.w.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-loading.js'), 'utf8')); const ready = f.gate.ensure(f.ui); await tick(); // NEW
    assert.ok(phases.size); assert.ok([...phases.values()].find(value => value.kind === 'startup')?.waiting, JSON.stringify([...phases.values()])); assert.equal(f.w.TrellisLoading.backgrounded(), true); // CHANGE
    const password = f.w.document.querySelector('input[type=password]'), visibility = password.parentElement.querySelector('button'); assert.match(visibility.title, /^Show /); visibility.click(); assert.equal(password.type, 'text'); assert.match(visibility.title, /^Hide /); visibility.click(); assert.equal(password.type, 'password'); assert.match(visibility.title, /^Show /); password.value = 'secret'; f.find('Log in').click(); await ready; await tick(); // CHANGE: P2 tooltip follows both visibility transitions without submitting the login form.
    assert.equal(f.gate.isReady(f.ui), true); assert.equal(phases.size, 0); // NEW
}); // NEW

test('a reloaded renderer reaches login when its older main process has no loading handler', async t => { // NEW
    const f = fixture(t); f.w.trellisLoading = { request: async () => ({ id: null, supported: false }), onState: () => () => {} }; // NEW
    f.w.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-loading.js'), 'utf8')); void f.gate.ensure(f.ui); await tick(); // NEW
    assert.ok(f.find('Log in')); assert.doesNotMatch(f.w.document.body.textContent, /Unable to open Trellis|No handler registered/); // NEW
}); // NEW

test('identity loss cancels the previous opening while the next login still resolves startup', async t => { // NEW
    const f = fixture(t, { session: alice, licenseStatus: 'accepted', license }); let release; f.w.TrellisPreferences = { prepareSession: () => new Promise(resolve => { release = resolve; }) }; // NEW
    let resumed = 0; const oldOpening = f.gate.openRequested(f.ui, { path: '/old.drawio' }, () => { resumed++; }); await tick(); // NEW
    f.setState({ session: null, licenseStatus: 'required', license: null }); await f.notify({ session: null, reason: 'logout' }); f.w.TrellisPreferences.prepareSession = async () => ({ state: 'ready' }); release({ state: 'ready' }); // NEW
    f.w.document.querySelector('input[type=password]').value = 'sample'; f.w.document.querySelector('form').requestSubmit(); assert.equal(await oldOpening, false); assert.equal(resumed, 0); // NEW
}); // NEW

test('loading spans credential checks, identity discovery and visuals without exposing a partial form', async t => { // NEW
    const f = fixture(t); let credentials, identities, visuals; // NEW
    f.w.trellisIdentity.getStartupState = () => new Promise(resolve => { credentials = resolve; }); // NEW
    f.w.trellisIdentity.list = () => new Promise(resolve => { identities = resolve; }); // NEW
    f.w.TrellisSplashEnhancements = { decorateOuterDialog(_ui, _dialog, outer, options) { assert.equal(options.waitForVisuals, true); outer.trellisSplashVisualReady = new Promise(resolve => { visuals = resolve; }); } }; // NEW
    void f.ui.showSplash(true); void f.ui.checkDrafts(); const overlay = f.w.document.querySelector('.trellis-identity-gate'), backdrop = overlay.firstChild; // NEW
    assert.equal(overlay.querySelector('.trellis-identity-gate-body').getAttribute('aria-busy'), 'true'); assert.equal(overlay.hasAttribute('aria-busy'), false); assert.equal(overlay.querySelector('h1').getAttribute('aria-label'), 'Loading user credentials…'); // CHANGE
    assert.equal(overlay.querySelector('h1').textContent, 'Loading user credentials...'); assert.equal(overlay.querySelector('h1').getAttribute('aria-live'), 'polite'); assert.equal(overlay.querySelector('h1').getAttribute('aria-atomic'), 'true'); // CHANGE
    const intro = overlay.querySelector('.trellis-identity-gate-intro'), dots = overlay.querySelector('.trellis-identity-loading-dots'); assert.equal(intro.hidden, true); assert.equal(intro.textContent, ''); assert.doesNotMatch(overlay.textContent, /Opening Trellis/); // NEW
    assert.equal(overlay.querySelector('.trellis-identity-loading-dots').getAttribute('aria-hidden'), 'true'); assert.equal(overlay.querySelectorAll('.trellis-identity-loading-dots>span').length, 3); // NEW
    assert.deepEqual([...overlay.querySelectorAll('button')].map(button => button.textContent), ['Quit Trellis']); assert.equal(overlay.querySelector('form'), null); // NEW
    const loadingTimer = f.ui.__trellisIdentityGate.loadingTimer; // NEW
    credentials({ session: null, licenseStatus: 'required', license: null }); await tick(); assert.equal(overlay.querySelector('h1').textContent, 'Loading user credentials...'); assert.equal(overlay.querySelector('h1').getAttribute('aria-label'), 'Loading user credentials…'); assert.equal(overlay.querySelector('.trellis-identity-loading-dots'), dots); assert.equal(f.ui.__trellisIdentityGate.loadingTimer, loadingTimer); assert.equal(intro.textContent, ''); assert.doesNotMatch(overlay.textContent, /Loading your identities/); assert.equal(overlay.querySelector('form'), null); // CHANGE
    identities({ session: null, identities: [{ id: 'alice', username: 'Alice' }] }); await tick(); assert.equal(overlay.querySelector('form'), null); assert.equal(f.find('Create identity'), undefined); assert.equal(overlay.querySelector('h1').textContent, 'Loading user credentials...'); assert.equal(overlay.querySelector('.trellis-identity-loading-dots'), dots); assert.equal(f.ui.__trellisIdentityGate.loadingTimer, loadingTimer); // CHANGE
    visuals(); await tick(); assert.equal(f.w.document.querySelector('.trellis-identity-gate'), overlay); assert.equal(overlay.firstChild, backdrop); assert.equal(overlay.querySelector('.trellis-identity-gate-body').hasAttribute('aria-busy'), false); // NEW
    assert.ok(f.find('Log in')); assert.ok(f.find('Create identity')); assert.equal(f.w.document.activeElement, overlay.querySelector('select')); assert.equal(overlay.querySelector('.trellis-identity-loading-dots'), null); // NEW
    assert.equal(intro.hidden, false); assert.equal(overlay.querySelector('h1').hasAttribute('aria-live'), false); assert.equal(overlay.querySelector('h1').hasAttribute('aria-label'), false); // NEW
    assert.equal(f.calls.includes('home'), false); assert.equal(f.calls.includes('recovery'), false); // NEW
}); // NEW
test('visual readiness alone cannot reveal an unfinished empty-device welcome screen', async t => { // NEW
    const f = fixture(t); let identities; f.w.trellisIdentity.list = () => new Promise(resolve => { identities = resolve; }); // NEW
    f.w.TrellisSplashEnhancements = { decorateOuterDialog(_ui, _dialog, outer) { outer.trellisSplashVisualReady = Promise.resolve(); } }; // NEW
    void f.gate.ensure(f.ui); await tick(); assert.equal(f.find('Create identity'), undefined); // NEW
    identities({ session: null, identities: [] }); await tick(); assert.match(f.w.document.body.textContent, /No identity is installed/); assert.equal(f.find('Log in'), undefined); assert.equal(f.w.document.activeElement, f.find('Create identity')); // NEW
}); // NEW
test('a slow read continues waiting with Quit and clears its notice timer when login is ready', async t => { // NEW
    const f = fixture(t), timers = []; let identities; // NEW
    f.w.setTimeout = (callback, delay) => { const timer = { callback, delay, cleared: false }; timers.push(timer); return timer; }; f.w.clearTimeout = timer => { if (timer) timer.cleared = true; }; // NEW
    f.w.trellisIdentity.list = () => new Promise(resolve => { identities = resolve; }); void f.gate.ensure(f.ui); await tick(); // NEW
    const slow = timers.find(timer => timer.delay === 15000); assert.ok(slow); slow.callback(); assert.match(f.w.document.body.textContent, /taking longer than expected/); assert.equal(f.find('Retry'), undefined); assert.equal(f.w.document.querySelector('.trellis-identity-loading-slow').closest('[aria-busy=true]'), null); // NEW
    f.find('Quit Trellis').click(); assert.equal(f.calls.find(call => call[0] === 'request')[1].action, 'exit'); // NEW
    identities({ session: null, identities: [{ id: 'alice', username: 'Alice' }] }); await tick(); assert.equal(slow.cleared, true); assert.equal(f.w.document.body.textContent.includes('taking longer'), false); assert.ok(f.find('Log in')); // NEW
}); // NEW
for (const phase of ['credentials', 'identities']) test(phase + ' read failure stops loading and retries the complete startup flow', async t => { // NEW
    const f = fixture(t); const method = phase === 'credentials' ? 'getStartupState' : 'list', original = f.w.trellisIdentity[method]; let attempts = 0, disposed = 0; // NEW
    f.w.trellisIdentity[method] = async () => { if (++attempts === 1) throw new Error('Storage unavailable'); return original(); }; // NEW
    f.w.TrellisSplashEnhancements = { decorateOuterDialog(_ui, _dialog, outer) { outer.trellisSplashVisualReady = Promise.resolve(); outer.trellisSplashVisualCleanup = () => { disposed++; }; } }; // NEW
    void f.gate.ensure(f.ui); await tick(); assert.match(f.w.document.body.textContent, /Storage unavailable/); assert.equal(f.w.document.querySelector('.trellis-identity-loading-dots'), null); // NEW
    assert.equal(f.w.document.querySelector('.trellis-identity-gate-body').hasAttribute('aria-busy'), false); assert.ok(f.find('Retry')); assert.ok(f.find('Quit Trellis')); assert.equal(disposed, 1); // NEW
    assert.equal(f.w.document.querySelector('.trellis-identity-gate-intro').hidden, false); assert.equal(f.w.document.querySelector('h1').hasAttribute('aria-live'), false); // NEW
    f.find('Retry').click(); await tick(); assert.equal(attempts, 2); assert.ok(f.find('Log in')); assert.equal(f.find('Retry'), undefined); // NEW
}); // NEW
test('a superseded identity-list response cannot reveal login or restore a session after forced logout', async t => { // NEW
    const f = fixture(t); let stale, count = 0; f.w.trellisIdentity.list = () => ++count === 1 ? new Promise(resolve => { stale = resolve; }) : Promise.resolve({ session: null, identities: [] }); // NEW
    void f.gate.ensure(f.ui); await tick(); f.setFile({ setModified() {} }); await f.notify({ session: null, reason: 'device-revoked' }); await tick(); // NEW
    const screen = f.w.document.querySelector('.trellis-identity-gate'); assert.match(screen.textContent, /No identity is installed/); // NEW
    stale({ session: alice, identities: [{ id: 'alice', username: 'Alice' }] }); await tick(); assert.equal(f.w.document.querySelector('.trellis-identity-gate'), screen); assert.equal(f.gate.isReady(f.ui), false); assert.equal(f.find('Log in'), undefined); // NEW
}); // NEW
test('a valid remembered identity bypasses unfinished visuals and cleans up loading', async t => { // NEW
    const f = fixture(t, { session: alice, licenseStatus: 'accepted', license }); let disposed = false; // NEW
    f.w.TrellisSplashEnhancements = { decorateOuterDialog(_ui, _dialog, outer) { outer.trellisSplashVisualReady = new Promise(() => {}); outer.trellisSplashCleanup = () => { disposed = true; }; } }; // NEW
    await f.ui.showSplash(true); assert.equal(disposed, true); assert.equal(f.ui.__trellisIdentityGate.loadingTimer, null); assert.equal(f.w.document.querySelector('.trellis-identity-gate'), null); // NEW
}); // NEW
test('a superseded visual-readiness reply cannot reveal a replacement loading screen', async t => { // NEW
    const f = fixture(t), visuals = []; f.w.TrellisSplashEnhancements = { decorateOuterDialog(_ui, _dialog, outer, options) { if (options.waitForVisuals) outer.trellisSplashVisualReady = new Promise(resolve => { visuals.push(resolve); }); } }; // NEW
    void f.gate.ensure(f.ui); await tick(); f.setFile({ setModified() {} }); const locked = f.notify({ session: null, reason: 'device-revoked' }); await tick(); // NEW
    assert.equal(visuals.length, 2); const screen = f.w.document.querySelector('.trellis-identity-gate'); visuals[0](); await tick(); // NEW
    assert.equal(f.w.document.querySelector('.trellis-identity-gate'), screen); assert.equal(f.find('Log in'), undefined); assert.equal(screen.querySelector('.trellis-identity-gate-body').getAttribute('aria-busy'), 'true'); // NEW
    visuals[1](); await locked; await tick(); assert.ok(f.find('Log in')); assert.equal(screen.querySelector('.trellis-identity-gate-body').hasAttribute('aria-busy'), false); // NEW
}); // NEW
test('a valid remembered identity bypasses the gate and exposes its own license', async t => { // NEW
    const f = fixture(t, { session: alice, licenseStatus: 'accepted', license }); await f.ui.showSplash(true); assert.deepEqual(f.calls, ['home']); assert.equal(f.w.document.querySelector('.trellis-identity-gate'), null); assert.equal(f.ui.__trellisIdentityLicense, license); // NEW
}); // NEW
test('logged-out startup blocks Home and recovery, and Escape cannot dismiss it', async t => { // NEW
    const f = fixture(t); void f.ui.showSplash(true); void f.ui.checkDrafts(); await tick(); const overlay = f.w.document.querySelector('.trellis-identity-gate'); assert.ok(overlay); assert.equal(overlay.getAttribute('aria-modal'), 'true'); assert.equal(f.calls.includes('home'), false); assert.equal(f.calls.includes('recovery'), false); assert.ok(f.find('Log in')); assert.ok(f.find('Create identity')); assert.ok(f.find('Connect existing identity')); // NEW
    overlay.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); assert.equal(overlay.isConnected, true); assert.equal(f.w.document.querySelector('.trellis-projects-root'), null); // NEW
    const quit = f.find('Quit Trellis'); quit.focus(); quit.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })); assert.equal(f.w.document.activeElement.tagName, 'SELECT'); // NEW
}); // NEW
test('an empty device offers identity creation and connection without a dead login form', async t => { // NEW
    const f = fixture(t); f.w.trellisIdentity.list = async () => ({ session: null, identities: [] }); void f.gate.ensure(f.ui); await tick(); assert.match(f.w.document.body.textContent, /No identity is installed/); assert.equal(f.find('Log in'), undefined); assert.ok(f.find('Create identity')); assert.ok(f.find('Connect existing identity')); // NEW
}); // NEW
test('logged-out information and new identity forms never reuse another signers details', async t => { // NEW
    const f = fixture(t); f.w.localStorage.setItem('trellis.licenseWizard.v3', JSON.stringify(license)); f.ui.__trellisIdentityLicense = license; void f.gate.ensure(f.ui); await tick(); // NEW
    assert.match(f.w.document.body.textContent, /License information & support/); assert.match(f.w.document.body.textContent, /Written approval/); assert.equal(f.w.document.body.textContent.includes(license.email), false); // NEW
    f.find('Create identity').click(); assert.equal(f.wizard().personalAcceptance, true); assert.equal(f.wizard().prefill, null); // NEW
}); // NEW
test('renewal explains identity continuity on introduction and Back, without signup instructions', async t => {
    const f = fixture(t, { session: alice, licenseStatus: 'required', license: null });
    const ready = f.gate.ensure(f.ui); await tick();
    const panel = f.w.document.querySelector('.trellis-identity-gate');
    const check = () => {
        assert.equal(panel.querySelector('h1').textContent, 'Updated License & Terms');
        assert.match(panel.textContent, /Your gardens and account information will be preserved/);
        assert.ok(panel.querySelector('.trellis-splash-root').closest('[hidden]'));
        assert.equal(panel.querySelector('input[type=password]'), null);
    };
    check();
    f.wizard().onStage('oath', []);
    assert.equal(panel.querySelector('.trellis-splash-root').closest('[hidden]'), null);
    f.wizard().onStage('introduction', []);
    check();
    await f.wizard().onComplete(license); await ready;
    assert.equal(f.calls.some(call => call[0] === 'create'), false);
});

test('old identities authenticate before completing licensing, and the Home wait resumes afterward', async t => { // NEW
    const f = fixture(t, { session: alice, licenseStatus: 'required', license: null }); const opening = f.ui.showSplash(true); await tick(); assert.equal(f.calls.includes('home'), false); assert.ok(f.wizard()); await f.wizard().onComplete(license); await opening; assert.deepEqual(JSON.parse(JSON.stringify(f.calls.find(call => call[0] === 'license')[1])), { identityId: 'alice', generation: 1, license }); assert.equal(f.calls.filter(call => call === 'home').length, 1); // NEW
}); // NEW
test('new project preference follows the created identity without changing the signed license', async t => {
    const f = fixture(t), { w, ui } = f;
    for (const script of ['trellis-personal-preferences.js', 'trellis-project-license.js'])
        w.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js', script), 'utf8'));
    void f.gate.ensure(ui); await tick(); f.find('Create identity').click();
    f.wizard().onStage('oath', []);
    const choice = w.document.querySelector('option[value=commercial]').parentElement;
    assert.equal(choice.value, 'personal');
    choice.value = 'commercial'; choice.dispatchEvent(new w.Event('change'));
    await f.wizard().onComplete(license); await tick();
    const form = w.document.querySelector('form');
    form.querySelector('[aria-label=Username]').value = 'Alice';
    for (const input of form.querySelectorAll('input[type=password]')) input.value = 'test-password';
    const city = form.querySelector('.trellis-city-picker');
    city.open = true; await tick();
    const search = city.querySelector('input');
    search.value = 'Test home'; search.dispatchEvent(new w.Event('input'));
    city.querySelector('.trellis-city-tree button').click();
    form.requestSubmit(); await tick();
    assert.equal(f.calls.find(call => call[0] === 'create')[1].license, license);
    assert.equal(w.TrellisProjectLicense.preferenceField(ui).input.value, 'commercial');
});
test('creation stages licensing before password fields and preserves drafts on failed creation', async t => { // NEW
    const f = fixture(t); void f.gate.ensure(f.ui); await tick(); f.find('Create identity').click(); assert.equal(f.w.document.querySelector('input[type=password]'), null); assert.equal(f.calls.some(call => call[0] === 'create'), false); // NEW
    await f.wizard().onComplete(license); await tick(); const form = f.w.document.querySelector('form'); form.querySelector('[aria-label=Username]').value = 'Alice'; form.querySelector('[aria-label=Password]').value = 'secret'; form.querySelector('[aria-label="Confirm password"]').value = 'different'; form.requestSubmit(); await tick(); assert.match(f.w.document.body.textContent, /passwords do not match/); // NEW
    form.querySelector('[aria-label="Confirm password"]').value = 'secret'; const picker = form.querySelector('.trellis-city-picker'); picker.open = true; await tick(); const search = picker.querySelector('input'); search.value = 'Test home'; search.dispatchEvent(new f.w.Event('input')); picker.querySelector('.trellis-city-tree button').click(); // NEW
    f.w.trellisIdentity.create = async input => { f.calls.push(['create', input]); throw new Error('Storage unavailable'); }; form.requestSubmit(); await tick(); assert.match(f.w.document.body.textContent, /Storage unavailable/); assert.equal(form.isConnected, true); assert.equal(form.querySelector('[aria-label=Username]').value, 'Alice'); assert.equal(f.calls.find(call => call[0] === 'create')[1].license, license); // NEW
    await f.notify({ session: null }); assert.equal(form.isConnected, true); assert.equal(form.querySelector('[aria-label=Password]').value, 'secret'); f.find('Cancel').click(); await tick(); assert.equal(f.ui.__trellisIdentityGate.draftLicense, null); // NEW
}); // NEW
test('the first file request resumes once after login, while additional requests stay rejected', async t => { // NEW
    const f = fixture(t), opened = []; const first = f.gate.openRequested(f.ui, { path: '/first.drawio' }, () => opened.push('first')); await tick(); assert.equal(await f.gate.openRequested(f.ui, { path: '/second.drawio' }, () => opened.push('second')), false); assert.deepEqual(opened, []); // NEW
    const password = f.w.document.querySelector('input[type=password]'); password.value = 'secret'; f.w.document.querySelector('form').requestSubmit(); await first; assert.deepEqual(opened, ['first']); assert.equal(f.calls.includes('home'), false); assert.equal(f.ui.__trellisIdentityGate.pendingOpen, false); // NEW
}); // NEW
test('resumed native startup can discover drafts and reach Home before releasing its request', async t => { // NEW
    const f = fixture(t); const startup = f.gate.openRequested(f.ui, {}, () => f.ui.checkDrafts()); await tick(); f.w.document.querySelector('input[type=password]').value = 'secret'; f.w.document.querySelector('form').requestSubmit(); await startup; assert.equal(f.calls.filter(call => call === 'recovery').length, 1); // NEW
}); // NEW
test('an empty startup yields to the first file selected while the login gate is open', async t => { // NEW
    const f = fixture(t), opened = []; const startup = f.gate.openRequested(f.ui, {}, () => f.ui.checkDrafts()); await tick(); const selected = f.gate.openRequested(f.ui, { path: '/selected.drawio' }, () => opened.push('selected')); f.w.document.querySelector('input[type=password]').value = 'secret'; f.w.document.querySelector('form').requestSubmit(); await Promise.all([startup, selected]); // NEW
    assert.deepEqual(opened, ['selected']); assert.equal(f.calls.includes('recovery'), false); // NEW
}); // NEW
test('duplicate submissions and navigation are blocked while login is pending', async t => { // NEW
    const f = fixture(t); void f.gate.ensure(f.ui); await tick(); let finish, attempts = 0; f.w.trellisIdentity.unlock = async () => { attempts++; await new Promise(resolve => { finish = resolve; }); throw new Error('Incorrect password'); }; // NEW
    const form = f.w.document.querySelector('form'); form.querySelector('[type=password]').value = 'secret'; form.requestSubmit(); form.requestSubmit(); assert.equal(attempts, 1); assert.equal(f.find('Create identity').disabled, true); finish(); await tick(); assert.match(f.w.document.body.textContent, /Incorrect password/); assert.equal(f.find('Create identity').disabled, false); assert.equal(form.isConnected, true); // NEW
}); // NEW
test('forced logout discards the active draft and document, then returns to the login gate', async t => { // NEW
    const f = fixture(t, { session: alice, licenseStatus: 'accepted', license }); await f.gate.ensure(f.ui); let modified = true, forced; f.w.Trellis.users = { logout(options) { forced = options.forced; } }; const file = { fileObject: { path: '/garden.drawio', draftFileName: '/garden.drawio.draft' }, setModified(value) { modified = value; }, saveDraft() { throw new Error('A discarded draft must not be written'); } }; f.setFile(file); f.setState({ session: null, licenseStatus: 'required', license: null }); await f.notify({ session: null }); await tick(); assert.equal(forced, true); assert.match(f.w.document.body.textContent, /Unsaved changes were discarded/); // NEW
    assert.equal(modified, false); assert.equal(f.ui.getCurrentFile(), null); assert.equal(f.gate.isReady(f.ui), false); assert.ok(f.find('Log in')); assert.deepEqual(JSON.parse(JSON.stringify(f.calls.filter(call => call[0] === 'request').map(call => call[1]))), [{ action: 'deleteFile', file: '/garden.drawio.draft' }]); assert.equal(f.calls.includes('home'), false); // NEW
    f.w.document.querySelector('form').requestSubmit(); await tick(); assert.equal(f.calls.filter(call => call === 'home').length, 1); // NEW
}); // NEW
test('failed draft cleanup blocks login and opening until cleanup is retried', async t => { // NEW
    const f = fixture(t, { session: alice, licenseStatus: 'accepted', license }); await f.gate.ensure(f.ui); f.setFile({ fileObject: { draftFileName: '/draft' }, setModified() {} }); f.setState({ session: null, licenseStatus: 'required', license: null }); f.w.electron.request = (_input, _done, fail) => fail(new Error('Draft is locked')); await f.notify({ session: null }); assert.match(f.w.document.body.textContent, /Draft is locked/); assert.equal(f.find('Log in'), undefined); assert.equal(f.gate.isReady(f.ui), false); // NEW
    f.w.electron.request = (_input, done) => done(); f.find('Retry cleanup').click(); await tick(); assert.ok(f.find('Log in')); assert.equal(f.ui.getCurrentFile(), null); // NEW
}); // NEW
test('a lock event fences a delayed remembered-session reply without erasing logged-out form drafts', async t => { // NEW
    const f = fixture(t); let finish, count = 0; f.w.trellisIdentity.getStartupState = () => ++count === 1 ? new Promise(resolve => { finish = resolve; }) : Promise.resolve({ session: null, licenseStatus: 'required', license: null }); void f.gate.ensure(f.ui); await tick(); await f.notify({ session: null }); finish({ session: alice, licenseStatus: 'accepted', license }); await tick(); assert.equal(f.gate.isReady(f.ui), false); const password = f.w.document.querySelector('input[type=password]'); password.value = 'draft'; await f.notify({ session: null }); assert.equal(password.isConnected, true); assert.equal(password.value, 'draft'); // NEW
}); // NEW
test('password visibility never submits the login form or changes its value', async t => { // NEW
    const f = fixture(t); void f.gate.ensure(f.ui); await tick(); const password = f.w.document.querySelector('[aria-label=Password]'), toggle = f.w.document.querySelector('button[aria-label="Show password"]'); password.value = 'secret'; assert.equal(password.type, 'password'); assert.equal(toggle.getAttribute('aria-controls'), password.id); toggle.click(); assert.equal(password.type, 'text'); assert.equal(password.value, 'secret'); assert.equal(toggle.getAttribute('aria-pressed'), 'true'); assert.equal(f.calls.some(call => call[0] === 'unlock'), false); toggle.click(); assert.equal(password.type, 'password'); // NEW
}); // NEW
test('username follows the signer name until edited and respects the username limit', async t => { // NEW
    const f = fixture(t), username = () => f.w.document.querySelector('[aria-label=Username]'); // NEW
    void f.gate.ensure(f.ui); await tick(); f.find('Create identity').click(); // NEW
    await f.wizard().onComplete({ ...license, name: 'Alice Gardener', signature: 'AG' }); // NEW
    assert.equal(username().value, 'Alice Gardener'); assert.equal(username().readOnly, false); // NEW
    f.find('Back').click(); await f.wizard().onComplete({ ...license, name: 'Alice Green' }); // NEW
    assert.equal(username().value, 'Alice Green'); // NEW
    username().value = ''; f.find('Back').click(); await f.wizard().onComplete(license); // NEW
    assert.equal(username().value, ''); // NEW
    f.find('Cancel').click(); await tick(); f.find('Create identity').click(); // NEW
    await f.wizard().onComplete({ ...license, name: 'A'.repeat(81) }); // NEW
    assert.equal(username().value, ''); assert.equal(username().required, true); // NEW
}); // NEW

test('footer creation submits natively and Back retains only nonsecret drafts', async t => { // NEW
    const f = fixture(t); void f.gate.ensure(f.ui); await tick(); f.find('Create identity').click(); await f.wizard().onComplete(license); await tick(); const form = f.w.document.querySelector('form'), create = f.find('Create identity'); assert.ok(create.closest('footer')); assert.equal(create.form, form); // NEW
    form.querySelector('[aria-label=Username]').value = 'Draft name'; form.querySelector('[aria-label=Password]').value = 'secret'; form.querySelector('[aria-label="Confirm password"]').value = 'secret'; form.querySelector('[type=checkbox]').checked = false; f.find('Back').click(); await f.wizard().onComplete(license); await tick(); const next = f.w.document.querySelector('form'); assert.equal(next.querySelector('[aria-label=Username]').value, 'Draft name'); assert.equal(next.querySelector('[aria-label=Password]').value, ''); assert.equal(next.querySelector('[type=checkbox]').checked, false); // NEW
    const picker = next.querySelector('.trellis-city-picker'); picker.open = true; await tick(); const search = picker.querySelector('input'); search.value = 'Test home'; search.dispatchEvent(new f.w.Event('input')); picker.querySelector('.trellis-city-tree button').click(); next.querySelector('[aria-label=Password]').value = next.querySelector('[aria-label="Confirm password"]').value = 'secret'; f.find('Create identity').click(); await tick(); assert.equal(f.calls.filter(call => call[0] === 'create').length, 1); assert.equal(f.calls.find(call => call[0] === 'create')[1].keepLoggedIn, false); // NEW
}); // NEW
test('connecting an identity lets the requester retry cancellation and refreshes login only after completion', async t => {
    const f = fixture(t);
    f.w.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-connections.js'), 'utf8'));
    const ready = f.gate.ensure(f.ui);
    await tick();
    let attempts = 0, starts = 0;
    f.w.trellisConnections = {
        async resume({ role }) {
            assert.equal(role, 'requester');
            if (!starts) return null;
            f.setState({ session: alice, licenseStatus: 'accepted', license });
            return { phase: 'complete' };
        },
        async begin({ role }) {
            starts++;
            return { id: 'pair', role, phase: 'waiting', link: 'https://trellis.test/connect' };
        },
        async cancel({ id }) {
            assert.equal(id, 'pair');
            if (++attempts === 1) throw Error('Try again');
        }
    };
    f.find('Connect existing identity').click();
    await tick();
    const link = f.w.document.querySelector('.trellis-identity-gate input[readonly]');
    assert.equal(link.value, 'https://trellis.test/connect');
    f.find('Cancel connection').click();
    await tick();
    assert.match(f.w.document.body.textContent, /Try again/);
    assert.ok(link.isConnected);
    assert.equal(f.gate.isReady(f.ui), false);
    f.find('Cancel connection').click();
    await tick();
    assert.match(f.w.document.body.textContent, /Connection cancelled/);
    assert.equal(link.isConnected, false);
    f.find('Back to log in').click();
    await tick();
    f.find('Connect existing identity').click();
    await tick();
    assert.equal(f.gate.isReady(f.ui), true);
    await ready;
    assert.equal(starts, 1);
    assert.equal(attempts, 2);
});
test('JSON picker preserves its default shape and optionally includes the display filename', async t => { // NEW
    const f = fixture(t); f.w.electron.request = (input, done) => done(input.action === 'showOpenDialog' ? ['C:\\private\\approved.json'] : '{"approved":true}'); assert.deepEqual(JSON.parse(JSON.stringify(await f.w.TrellisGardenHome.chooseJson())), { approved: true }); assert.deepEqual(JSON.parse(JSON.stringify(await f.w.TrellisGardenHome.chooseJson(() => true, { includeFilename: true }))), { value: { approved: true }, filename: 'approved.json' }); // NEW
}); // NEW


for (const choice of ['save', 'name-only', 'quit', 'retry']) test('required profile after committed identity creation: ' + choice, async t => { // CHANGE
    const f = fixture(t); let saves = 0, profile = null; const create = f.w.trellisIdentity.create; f.w.trellisIdentity.create = async input => { const result = await create(input); f.setState({ session: alice, licenseStatus: 'accepted', license, profileRequired: true }); return result; }; // CHANGE
    for (const name of ['trellis-personal-profile.js', 'trellis-profile-ui.js']) f.w.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js', name), 'utf8')); // NEW
    f.w.trellisIdentity.getProfile = async () => ({ profile }); f.w.trellisIdentity.saveProfile = async input => { saves++; if (choice === 'retry' && saves === 1) throw new Error('Profile disk unavailable'); assert.equal(input.identityId, 'alice'); assert.equal(input.profile.aboutMe, choice === 'name-only' ? '' : 'I grow food.'); assert.equal(input.profile.displayName, 'Alice'); profile = input.profile; f.setState({ session: alice, licenseStatus: 'accepted', license, profileRequired: false }); return { profile }; }; // CHANGE
    const ready = f.gate.ensure(f.ui); await tick(); f.find('Create identity').click(); await f.wizard().onComplete(license); await tick(); // NEW
    const form = f.w.document.querySelector('form'); assert.equal(form.querySelector('[aria-label=Username]').value, license.name); form.querySelector('[aria-label=Password]').value = form.querySelector('[aria-label="Confirm password"]').value = 'secret'; // CHANGE
    const picker = form.querySelector('.trellis-city-picker'); picker.open = true; await tick(); const search = picker.querySelector('input'); search.value = 'Test home'; search.dispatchEvent(new f.w.Event('input')); picker.querySelector('.trellis-city-tree button').click(); form.requestSubmit(); await tick(); // NEW
    assert.ok(f.find('Save profile')); assert.equal(f.gate.isReady(f.ui), false); assert.equal(f.calls.filter(call => call[0] === 'create').length, 1); // NEW
    assert.equal(f.find('Skip'), undefined); assert.equal(f.w.document.querySelector('[data-profile-field=displayName]').readOnly, true); // NEW
    const email = f.w.document.querySelector('[data-profile-field=email]'); // NEW
    assert.equal(email.value, license.email); assert.equal(email.readOnly, false); assert.equal(email.required, false); // NEW
    if (choice === 'name-only') email.value = ''; // NEW
    if (choice === 'retry') email.value = 'garden@example.test'; // NEW
    if (choice === 'quit') { f.find('Quit Trellis').click(); assert.equal(f.calls.at(-1)[1].action, 'exit'); assert.equal(f.gate.isReady(f.ui), false); assert.equal(saves, 0); return; } // CHANGE
    if (choice !== 'name-only') f.w.document.querySelector('[data-profile-field=aboutMe]').value = 'I grow food.'; // CHANGE
    f.find('Save profile').click(); await tick(); // CHANGE
    if (choice === 'retry') { // CHANGE
        assert.match(f.w.document.body.textContent, /Profile disk unavailable/); assert.equal(f.w.document.querySelector('[data-profile-field=aboutMe]').value, 'I grow food.'); // CHANGE
        assert.equal(email.value, 'garden@example.test'); f.find('Save profile').click(); // NEW
    } // NEW
    await ready; assert.equal(f.gate.isReady(f.ui), true); assert.equal(saves, choice === 'retry' ? 2 : 1); assert.equal(f.calls.filter(call => call[0] === 'create').length, 1); // CHANGE
    assert.equal(profile.email, choice === 'name-only' ? '' : choice === 'retry' ? 'garden@example.test' : license.email); // NEW
}); // NEW

test('restored unfinished setup blocks startup and preserves nickname and crop drafts after save failure', async t => { // NEW
    const f = fixture(t, { session: alice, licenseStatus: 'accepted', license, profileRequired: true }); for (const name of ['trellis-personal-profile.js', 'trellis-profile-ui.js']) f.w.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js', name), 'utf8')); // NEW
    let dispose = 0; f.w.TrellisSplashEnhancements = { decorateOuterDialog() {}, readAvatarRecord: () => null, createAvatarControl(document) { const wrap = document.createElement('div'), control = document.createElement('button'); control.className = 'trellis-avatar-control'; wrap.append(control); return wrap; }, finishAvatarEditing(control) { dispose++; control.trellisAvatarEdit = null; } }; // CHANGE
    f.w.trellisIdentity.getProfile = async () => ({ profile: null }); f.w.trellisIdentity.saveProfile = async () => { throw Error('Disk unavailable'); }; void f.gate.ensure(f.ui); await tick(); // NEW
    assert.equal(f.w.document.querySelector('[data-onboarding-screen]').dataset.onboardingScreen, 'profile'); assert.equal(f.gate.isReady(f.ui), false); assert.equal(f.calls.includes('home'), false); assert.equal(f.calls.filter(call => call[0] === 'create').length, 0); // NEW
    assert.equal(f.w.document.querySelector('[data-profile-field=email]').value, license.email); // NEW
    f.w.document.querySelector('[data-profile-name=nickname]').click(); const name = f.w.document.querySelector('[data-profile-field=displayName]'); f.find('Save profile').click(); assert.match(f.w.document.body.textContent, /Enter a display name/); name.value = 'Garden friend'; // NEW
    const photo = f.w.document.querySelector('.trellis-avatar-control'); photo.trellisAvatarEdit = { unsaved: true }; f.find('Save profile').click(); assert.match(f.w.document.body.textContent, /Save or cancel the photo crop/); assert.ok(photo.trellisAvatarEdit); photo.trellisAvatarEdit = null; // NEW
    f.find('Save profile').click(); await tick(); assert.match(f.w.document.body.textContent, /Disk unavailable/); assert.equal(name.value, 'Garden friend'); assert.equal(f.gate.isReady(f.ui), false); assert.equal(dispose, 0); // NEW
    photo.trellisAvatarEdit = { unsaved: true }; f.setState({ session: null, licenseStatus: 'required', license: null }); await f.gate.statusChanged(f.ui, { session: null, reason: 'logout' }); await tick(); assert.equal(dispose, 1); assert.equal(photo.trellisAvatarEdit, null); assert.equal(name.isConnected, false); // CHANGE: invoke the gate directly because this legacy fixture keeps only one transport listener.
}); // NEW

test('startup hands focus to the identity panel before the editor has initialized', async t => {
    const f = fixture(t), doc = f.w.document;
    const loading = doc.createElement('div');
    loading.id = 'geInfo';
    loading.className = 'trellis-startup-splash';
    doc.body.prepend(loading);
    let target;
    f.w.TrellisStartupSplash = { ready(info) {
        target = doc.querySelector('.trellis-identity-gate-panel');
        info.remove();
    } };
    void f.gate.ensure(f.ui);
    await tick();
    assert.equal(loading.isConnected, false);
    assert.ok(target?.isConnected);
    assert.ok(f.find('Create identity'));
});
