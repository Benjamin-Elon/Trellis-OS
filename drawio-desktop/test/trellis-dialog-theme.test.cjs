/** Verify local personal appearance independently of diagram data and editor theme. */ // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const test = require('node:test'); // NEW
const { JSDOM } = require('jsdom'); // NEW
const source = fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8'); // NEW
const preferenceKey = actor => 'trellis.personal.v1:'+JSON.stringify([actor,'appearance'])+':'+JSON.stringify('night'); // CHANGE // NEW

function fixture(t, saved = {}, initialUser = null) { // NEW
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://trellis.test/', runScripts: 'outside-only' }), w = dom.window; // NEW
    t.after(() => w.close()); let user = initialUser; // NEW
    for (const [key, value] of Object.entries(saved)) w.localStorage.setItem(key, value); // NEW
    w.Trellis = { users: { getCurrentUser: () => user && { id: 'project-member', portableIdentityId: user } } }; w.Draw = { loadPlugin() {} }; // NEW
    w.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8')); // NEW
    w.eval(source); // NEW
    return { w, api: w.Trellis.ui.dialogTheme, mode: () => w.document.documentElement.dataset.trellisDialogTheme, switchUser(value) { user = value; w.dispatchEvent(new w.CustomEvent('trellisUsersSessionChanged')); } }; // NEW
} // NEW

test('Parchment is the default regardless of the editor or operating system scheme', t => { // NEW
    const f = fixture(t); f.w.document.documentElement.style.colorScheme = 'dark'; f.w.document.body.className = 'geDarkMode'; // NEW
    assert.equal(f.api.getNightMode(), false); assert.equal(f.mode(), 'parchment'); // NEW
    assert.equal(f.w.localStorage.length, 0, 'reading defaults must not persist anything'); // NEW
}); // NEW

test('portable users retain choices across restarts while signed-out choices stay in session', t => { // NEW
    const f = fixture(t); f.api.setNightMode(true); f.switchUser('alice'); assert.equal(f.mode(), 'parchment'); // NEW
    f.api.setNightMode(true); f.switchUser('bob'); assert.equal(f.mode(), 'parchment'); f.api.setNightMode(false); // NEW
    f.switchUser('alice'); assert.equal(f.mode(), 'midnight'); f.switchUser(null); assert.equal(f.mode(), 'midnight'); // NEW
    const saved = {}; for (let i = 0; i < f.w.localStorage.length; i++) { const key = f.w.localStorage.key(i); saved[key] = f.w.localStorage.getItem(key); } // NEW
    const restarted = fixture(t, saved, 'alice'); assert.equal(restarted.mode(), 'midnight'); restarted.switchUser('bob'); assert.equal(restarted.mode(), 'parchment'); // NEW
}); // NEW

test('late user readiness and malformed preferences use the right scope', t => { // NEW
    const f = fixture(t, { [preferenceKey('alice')]: 'true', [preferenceKey('bob')]: 'invalid', 'trellis.dialogNightMode.v1:shared': 'true' }); // NEW
    assert.equal(f.mode(), 'parchment'); f.switchUser('alice'); assert.equal(f.mode(), 'midnight'); // NEW
    f.switchUser('bob'); assert.equal(f.mode(), 'parchment'); // NEW
    f.w.Trellis.users = { getCurrentUser: () => ({ id: 'other-project-member', portableIdentityId:'alice' }) }; f.w.dispatchEvent(new f.w.CustomEvent('trellisGardenToolsReady')); assert.equal(f.mode(), 'midnight'); // NEW
    f.w.Trellis.users = { getCurrentUser: () => null }; f.w.dispatchEvent(new f.w.CustomEvent('trellisUsersStoreChanged')); assert.equal(f.mode(), 'parchment'); // NEW
}); // NEW

test('unavailable storage retains independent in-memory preferences', t => { // NEW
    const f = fixture(t); Object.defineProperty(f.w, 'localStorage', { get() { throw new Error('Storage blocked'); } }); // NEW
    f.api.setNightMode(true); f.switchUser('alice'); assert.equal(f.mode(), 'parchment'); f.api.setNightMode(true); // NEW
    f.switchUser('bob'); assert.equal(f.mode(), 'parchment'); f.switchUser('alice'); assert.equal(f.mode(), 'midnight'); // NEW
    f.switchUser(null); assert.equal(f.mode(), 'midnight'); // NEW
}); // NEW

test('storage events update the active user without leaking another user preference', t => { // NEW
    const f = fixture(t, {}, 'alice'); // NEW
    f.w.localStorage.setItem(preferenceKey('alice'), 'true'); f.w.dispatchEvent(new f.w.StorageEvent('storage', { key: preferenceKey('alice') })); assert.equal(f.mode(), 'midnight'); // NEW
    f.w.localStorage.setItem(preferenceKey('bob'), 'false'); f.w.dispatchEvent(new f.w.StorageEvent('storage', { key: preferenceKey('bob') })); assert.equal(f.mode(), 'midnight'); // NEW
    f.w.localStorage.clear(); f.w.dispatchEvent(new f.w.StorageEvent('storage', { key: null })); assert.equal(f.mode(), 'parchment'); // NEW
}); // NEW

test('repeat installation keeps one controller and updates independent owner documents in place', t => { // NEW
    const f = fixture(t), second = new JSDOM(); t.after(() => second.window.close()); // NEW
    f.w.eval(source); assert.equal(f.w.Trellis.ui.dialogTheme, f.api); // NEW
    f.w.Trellis.ui.ensureSurfaceStyles(second.window.document); f.w.Trellis.ui.ensureSurfaceStyles(second.window.document); // NEW
    const input = f.w.document.createElement('input'); input.value = 'Unfinished draft'; f.w.document.body.append(input); input.focus(); // NEW
    let events = 0; f.w.addEventListener('trellisDialogThemeChanged', () => events++); f.api.setNightMode(true); f.api.setNightMode(true); // NEW
    assert.equal(events, 1); assert.equal(second.window.document.documentElement.dataset.trellisDialogTheme, 'midnight'); // NEW
    assert.equal(second.window.document.querySelectorAll('#trellis-shared-surface-styles').length, 1); // NEW
    assert.equal(f.w.document.activeElement, input); assert.equal(input.value, 'Unfinished draft'); // NEW
}); // NEW

test('canvas colors are independent per theme and identity and survive restart', t => { // NEW
    const f = fixture(t, {}, 'alice'); // NEW
    assert.equal(f.api.getCanvasColor('light'), '#ffffff'); assert.equal(f.api.getCanvasColor('midnight'), '#202729'); // NEW
    f.api.setCanvasColor('light', '#FAF7F0'); f.api.setCanvasColor('midnight', '#485153'); // NEW
    assert.equal(f.api.getCanvasColor('light'), '#faf7f0'); assert.equal(f.api.getNightMode(), false); // NEW
    f.switchUser('bob'); assert.equal(f.api.getCanvasColor('light'), '#ffffff'); f.api.setCanvasColor('light', '#272521'); // NEW
    f.switchUser('alice'); assert.equal(f.api.getCanvasColor('midnight'), '#485153'); // NEW
    const saved = Object.fromEntries(Object.keys(f.w.localStorage).map(key => [key, f.w.localStorage.getItem(key)])); // NEW
    const restarted = fixture(t, saved, 'alice'); assert.equal(restarted.api.getCanvasColor('light'), '#faf7f0'); assert.equal(restarted.api.getCanvasColor('midnight'), '#485153'); // NEW
    restarted.api.resetCanvasColor('midnight'); assert.equal(restarted.api.getCanvasColor('midnight'), '#202729'); assert.equal(restarted.api.getCanvasColor('light'), '#faf7f0'); // NEW
}); // NEW

test('canvas validation, storage updates and reset notify only on effective appearance changes', t => { // NEW
    const key = field => 'trellis.personal.v1:' + JSON.stringify(['alice', 'appearance']) + ':' + JSON.stringify(field); // NEW
    const f = fixture(t, { [key('canvasLight')]: JSON.stringify('url(invalid)'), [key('canvasMidnight')]: '42' }, 'alice'); // NEW
    assert.equal(f.api.getCanvasColor('light'), '#ffffff'); assert.equal(f.api.getCanvasColor('midnight'), '#202729'); // NEW
    for (const value of ['red', '#fff', '#12345g', 'transparent', null]) assert.throws(() => f.api.setCanvasColor('light', value), /hex color/); // NEW
    assert.throws(() => f.api.getCanvasColor('unknown'), /light or midnight/); // NEW
    let events = 0; f.w.addEventListener('trellisDialogThemeChanged', () => events++); // NEW
    f.api.setCanvasColor('midnight', '#485153'); f.api.setCanvasColor('midnight', '#485153'); assert.equal(events, 1); // NEW
    f.w.localStorage.setItem(key('canvasMidnight'), JSON.stringify('#272521')); f.w.dispatchEvent(new f.w.StorageEvent('storage', { key: key('canvasMidnight') })); // NEW
    assert.equal(f.api.getCanvasColor('midnight'), '#272521'); assert.equal(events, 2); // NEW
    f.w.TrellisPreferences.resetCurrent(); assert.equal(f.api.getCanvasColor('midnight'), '#202729'); assert.equal(events, 3); // NEW
}); // NEW

test('canvas preferences remain usable in memory when storage is blocked', t => { // NEW
    const f = fixture(t, {}, 'alice'); Object.defineProperty(f.w, 'localStorage', { get() { throw new Error('Storage blocked'); } }); // NEW
    f.api.setCanvasColor('midnight', '#272521'); f.switchUser('bob'); assert.equal(f.api.getCanvasColor('midnight'), '#202729'); // NEW
    f.switchUser('alice'); assert.equal(f.api.getCanvasColor('midnight'), '#272521'); f.api.resetCanvasColor('midnight'); assert.equal(f.api.getCanvasColor('midnight'), '#202729'); // NEW
}); // NEW
