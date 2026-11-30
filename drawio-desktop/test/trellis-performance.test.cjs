/** User/device preference boundaries, cross-window delivery and failure recovery use the production controller. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { JSDOM } = require('jsdom'); // NEW
const source = fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-settings.js'), 'utf8'); // NEW
const tick = () => new Promise(resolve => setTimeout(resolve, 0)); // NEW
function fixture(t, identity = null, getSession) { // NEW
    const dom = new JSDOM('<!doctype html>', { url: 'https://trellis.test', runScripts: 'outside-only' }), w = dom.window, callbacks = new Set(); t.after(() => w.close()); // NEW
    let user = identity ? { id: 'project-user', portableIdentityId: identity } : null, session = identity ? { identityId: identity } : null; // NEW
    w.Trellis = { users: { getCurrentUser: () => user, getDiagramKey: () => 'project-one' } }; // NEW
    w.trellisIdentity = { getSession: getSession || (async () => session), onStatus(callback) { callbacks.add(callback); return () => callbacks.delete(callback); } }; // NEW
    w.eval(fs.readFileSync(path.join(__dirname,'../drawio/src/main/webapp/js/trellis-personal-preferences.js'),'utf8')); // NEW
    w.eval(source); // NEW
    function project(id) { return { editor: { graph: { addListener() {}, getDefaultParent: () => null }, addListener() {}, removeListener() {} }, getCurrentFile: () => ({ fileObject: { path: id } }) }; } // NEW
    const ui = project('one'), api = w.TrellisPerformance.install(ui); // NEW
    return { w, ui, api, project, signIn(id) { user = id ? { id: 'project-user', portableIdentityId: id } : null; session = id ? { identityId: id } : null; for (const callback of callbacks) callback({ session }); } }; // NEW
} // NEW
test('portable users reuse limits across projects locally and keep separate signed-out preferences', async t => { // NEW
    const h = fixture(t, 'alice'); await tick(); h.api.set({ total: 250, expandedGroups: 4 }); // NEW
    const other = h.w.TrellisPerformance.install(h.project('two')); await tick(); assert.equal(other.get().total, 250); // NEW
    h.signIn('bob'); assert.equal(h.api.get().total, 1000); h.api.set({ total: 300 }); // NEW
    h.signIn(null); assert.equal(h.api.get().total, 1000); h.api.set({ total: 0 }); // NEW
    h.signIn('alice'); assert.equal(h.api.get().total, 250); assert.equal(h.api.get().expandedGroups, 4); // NEW
    h.signIn('bob'); assert.equal(h.api.get().total, 300); h.signIn(null); assert.equal(h.api.get().total, 0); // NEW
}); // NEW
test('invalid values never replace the last applied limits', async t => { // NEW
    const h = fixture(t); await tick(); // NEW
    for (const patch of [{ perPlanting: -1 }, { perPlanting: 1001 }, { total: Number.MAX_SAFE_INTEGER + 1 }, { total: 1.5 }, { expandedGroups: 0 }, { expandedGroups: 11 }, { expandedGroups: '2' }]) assert.throws(() => h.api.set(patch), /whole number/); // NEW
    assert.equal(h.api.get().perPlanting, 200); assert.equal(h.api.get().total, 1000); assert.equal(h.api.get().expandedGroups, 2); // NEW
    h.api.set({ perPlanting: 0, total: 0, expandedGroups: 10 }); assert.equal(h.api.get().expandedGroups, 10); // NEW
}); // NEW
test('restart restores saved values while malformed fields and clear-storage events recover safely', async t => { // NEW
    const h = fixture(t, 'alice'); await tick(); h.api.set({ total: 250 }); const key = h.w.TrellisPreferences.global().bucket('performance',[],{global:true}).key('total'); // CHANGE // NEW
    const reopened = fixture(t, 'alice'); reopened.w.localStorage.setItem(key, h.w.localStorage.getItem(key)); // NEW
    reopened.w.dispatchEvent(new reopened.w.StorageEvent('storage', { key })); await tick(); assert.equal(reopened.api.get().total, 250); // NEW
    reopened.w.localStorage.setItem(key, JSON.stringify(500)); // NEW
    reopened.w.dispatchEvent(new reopened.w.StorageEvent('storage', { key })); assert.equal(reopened.api.get().total, 500); assert.equal(reopened.api.get().perPlanting, 200); assert.equal(reopened.api.get().expandedGroups, 2); // NEW
    reopened.w.localStorage.clear(); reopened.w.dispatchEvent(new reopened.w.StorageEvent('storage', { key: null })); assert.equal(reopened.api.get().total, 1000); // NEW
}); // NEW
test('cross-window updates notify renderers and storage failure preserves working session preferences', async t => { // NEW
    const h = fixture(t, 'alice'); await tick(); const observed = []; h.api.subscribe(value => observed.push(value.total)); // NEW
    const key = h.w.TrellisPreferences.global().bucket('performance',[],{global:true}).key('total'); h.w.localStorage.setItem(key, JSON.stringify(600)); h.w.dispatchEvent(new h.w.StorageEvent('storage', { key })); // NEW
    assert.deepEqual(observed, [600]); const original = h.w.Storage.prototype.setItem; h.w.Storage.prototype.setItem = () => { throw new Error('Storage unavailable'); }; // NEW
    h.api.set({ total: 700 }); assert.equal(h.api.get().total, 700); assert.match(h.api.get().warning, /could not be saved/); // NEW
    h.signIn('bob'); h.signIn('alice'); assert.equal(h.api.get().total, 700); h.w.Storage.prototype.setItem = original; h.api.set({ total: 800 }); assert.equal(h.api.get().warning, ''); // NEW
}); // NEW
test('an old asynchronous identity read cannot overwrite a newer sign-in', async t => { // NEW
    let resolve; const h = fixture(t,null,() => new Promise(done => { resolve=done; })); // CHANGE // NEW
    const api = h.w.TrellisPerformance.install(h.project('delayed')); assert.equal(api.get().ready, false); await Promise.resolve(); // CHANGE // NEW
    h.signIn('bob'); api.set({ total: 350 }); resolve({ identityId: 'alice' }); await tick(); assert.equal(api.get().total, 350); // NEW
    h.signIn('alice'); assert.equal(api.get().total, 1000); // NEW
}); // NEW
