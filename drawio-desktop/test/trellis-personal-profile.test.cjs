/** Personal-profile drafts, project consent, validation and photo-source isolation. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { JSDOM } = require('jsdom'); // NEW
const base = path.join(__dirname, '../drawio/src/main/webapp/js'), tick = async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); }; // NEW
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='; // NEW
function fixture(t) { // NEW
    const dom = new JSDOM('<body></body>', { url: 'https://trellis.test/', runScripts: 'outside-only' }); t.after(() => dom.window.close()); const w = dom.window; let session = { identityId: 'alice', generation: 1, username: 'Alice' }, profile = null, saved = [], status, dialog, closed; // NEW
    w.TrellisSplashEnhancements = { readAvatarRecord: key => JSON.parse(w.localStorage.getItem(key) || 'null'), createAvatarControl(_document, adapter) { const wrap = w.document.createElement('div'), control = w.document.createElement('button'); wrap.className = 'trellis-avatar-wrap'; control.className = 'trellis-avatar-control'; control.adapter = adapter; wrap.append(control); return wrap; }, finishAvatarEditing() {} }; // NEW
    w.trellisIdentity = { getSession: async () => session, getProfile: async () => ({ profile }), saveProfile: async input => { saved.push(input); profile = input.profile; return { profile }; }, onStatus(fn) { status = fn; return () => { status = null; }; } }; // NEW
    for (const name of ['trellis-personal-profile.js', 'trellis-profile-ui.js']) w.eval(fs.readFileSync(path.join(base, name), 'utf8')); // NEW
    const ui = { showDialog(host, _width, _height, _modal, _closable, onClose) { dialog = host; closed = onClose; w.document.body.append(host); }, hideDialog() { dialog?.remove(); closed?.(); } }; // NEW
    return { w, ui, get saved() { return saved; }, get session() { return session; }, get dialog() { return dialog; }, setProfile(value) { profile = value; }, switchIdentity(value) { session = value; status?.({ session }); } }; // NEW
} // NEW
test('project snapshots validate separate contacts and omit the private editing source', t => { // NEW
    const f = fixture(t), core = f.w.TrellisPersonalProfile, value = { displayName: ' Alice ', aboutMe: '<script>not executable</script>', email: 'contact@example.test', phone: '+1 555', website: 'https://example.test', avatar: { version: '1', dataUrl: png, editing: { sourceDataUrl: png, shape: 'hexagon', centerX: 0.5, centerY: 0.5, zoom: 2 } } }; // NEW
    const privateProfile = core.normalize(value), shared = core.snapshot(privateProfile); assert.equal(shared.displayName, 'Alice'); assert.equal(shared.avatar.shape, 'hexagon'); assert.equal(shared.avatar.editing, undefined); assert.equal(shared.phone, '+1 555'); assert.equal(privateProfile.avatar.editing.sourceDataUrl, png); // NEW
    assert.throws(() => core.normalize({ aboutMe: 'Hello\u0000world' }), /control characters/); assert.throws(() => core.normalize({ email: 'bad' }), /contact email/); assert.throws(() => core.normalize({ website: 'javascript:alert(1)' }), /website/); assert.throws(() => core.normalize({ aboutMe: 'x'.repeat(2001) }), /length/); assert.throws(() => core.normalize({ avatar: { version: '1', dataUrl: 'https://example.test/picture.png' } }), /photo/); // NEW
}); // NEW
test('a project review preserves omissions, never saves the private profile, and cancellation has no effect', async t => { // NEW
    const f = fixture(t); f.setProfile({ displayName: 'Alice', email: 'private@example.test', phone: '555', aboutMe: 'Hello' }); // NEW
    const reviewing = f.w.TrellisProfileUI.review(f.ui); await tick(); assert.equal(f.dialog.querySelector('[data-profile-field=email]').value, 'private@example.test'); f.dialog.querySelector('[data-profile-field=email]').value = ''; f.dialog.querySelector('[data-profile-field=phone]').value = ''; // NEW
    [...f.dialog.querySelectorAll('button')].find(button => button.textContent === 'Use these details').click(); const snapshot = await reviewing; assert.equal(snapshot.email, ''); assert.equal(snapshot.phone, ''); assert.equal(snapshot.aboutMe, 'Hello'); assert.equal(f.saved.length, 0); // NEW
    const cancelled = f.w.TrellisProfileUI.review(f.ui, { profile: snapshot }); await tick(); f.ui.hideDialog(); assert.equal(await cancelled, null); assert.equal(f.saved.length, 0); // NEW
}); // NEW
test('profile drafts import only the matching identity-scoped avatar and a saved empty avatar stays empty', async t => { // NEW
    const f = fixture(t), record = { version: '1', dataUrl: png }; f.w.localStorage.setItem('trellis.splash.avatar.v1', JSON.stringify(record)); f.w.localStorage.setItem('trellis.splash.avatar.v1:identity:bob', JSON.stringify(record)); // NEW
    assert.equal((await f.w.TrellisProfileUI.defaults(f.session)).avatar, null); f.w.localStorage.setItem('trellis.splash.avatar.v1:identity:alice', JSON.stringify(record)); assert.equal((await f.w.TrellisProfileUI.defaults(f.session)).avatar.dataUrl, png); // NEW
    f.setProfile({ avatar: null }); assert.equal((await f.w.TrellisProfileUI.defaults(f.session)).avatar, null); assert.equal(f.saved.length, 0); // NEW
}); // NEW
test('settings retains a failed draft for retry and rejects work from a previous login', async t => { // NEW
    const f = fixture(t), host = f.w.document.createElement('section'); f.w.document.body.append(host); const cleanup = f.w.TrellisProfileUI.mountSettings(host); await tick(); // NEW
    host.querySelector('[data-profile-field=aboutMe]').value = 'Keep this draft'; const save = [...host.querySelectorAll('button')].find(button => button.textContent === 'Save profile'), original = f.w.trellisIdentity.saveProfile; f.w.trellisIdentity.saveProfile = async () => { throw new Error('Disk unavailable'); }; save.click(); await tick(); assert.match(host.textContent, /Disk unavailable/); assert.equal(host.querySelector('[data-profile-field=aboutMe]').value, 'Keep this draft'); // NEW
    f.w.trellisIdentity.saveProfile = original; save.click(); await tick(); assert.equal(f.saved.length, 1); assert.equal(f.saved[0].profile.aboutMe, 'Keep this draft'); // NEW
    const oldSave = save; f.switchIdentity({ identityId: 'bob', generation: 2, username: 'Bob' }); await tick(); oldSave.click(); await tick(); assert.equal(f.saved.length, 1); cleanup(); // NEW
}); // NEW
test('a review cannot publish after the active identity changes', async t => { // NEW
    const f = fixture(t), result = f.w.TrellisProfileUI.review(f.ui); await tick(); f.switchIdentity({ identityId: 'bob', generation: 2 }); [...f.dialog.querySelectorAll('button')].find(button => button.textContent === 'Use these details').click(); await tick(); assert.match(f.dialog.textContent, /identity changed/); f.ui.hideDialog(); assert.equal(await result, null); // NEW
}); // NEW
