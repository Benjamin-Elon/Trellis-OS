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
    assert.throws(() => core.normalize({ avatar: { ...value.avatar, editing: { ...value.avatar.editing, shape: 'landscape' } } }), /crop/); // CHANGE: Landscape remains exclusive to project thumbnails.
    assert.throws(() => core.normalize({ aboutMe: 'Hello\u0000world' }), /control characters/); assert.throws(() => core.normalize({ email: 'bad' }), /contact email/); assert.throws(() => core.normalize({ website: 'javascript:alert(1)' }), /website/); assert.throws(() => core.normalize({ aboutMe: 'x'.repeat(2001) }), /length/); assert.throws(() => core.normalize({ avatar: { version: '1', dataUrl: 'https://example.test/picture.png' } }), /photo/); // NEW
}); // NEW

test('website validation preserves scheme-free addresses and rejects malformed or unsupported URLs', t => { // NEW
    const core = fixture(t).w.TrellisPersonalProfile; // NEW
    for (const website of ['', 'example.com', 'www.example.com', 'example.com:8443/garden?q=soil#beds', 'example.com/path?next=https://other.test/#section', 'https://example.com', 'http://example.com/garden', 'HTTPS://EXAMPLE.COM', 'münchen.example/garten']) { // NEW
        assert.equal(core.normalize({ website: '  ' + website + '  ' }).website, website); assert.equal(core.snapshot({ website }).website, website); // NEW
    } // NEW
    for (const website of ['not a website', 'example', '.', '..', '.example.com', 'example..com', '/garden', '//example.com', 'example.com\\garden', 'example.com\n/path', 'https://', 'https://exa mple.com', 'ftp://example.com', 'file:///garden', 'mailto:alice@example.com', 'javascript:alert(1)', 'data:text/html,hello', 'alice@example.com', 'example.com:bad']) assert.throws(() => core.normalize({ website }), /website/, website); // NEW
}); // NEW

test('scheme-free websites survive settings saves and project reviews without browser URL validation', async t => { // NEW
    const f = fixture(t), host = f.w.document.createElement('section'); f.w.document.body.append(host); const cleanup = f.w.TrellisProfileUI.mountSettings(host); t.after(cleanup); await tick(); // NEW
    const input = host.querySelector('[data-profile-field=website]'); assert.equal(input.type, 'text'); assert.equal(input.inputMode, 'url'); input.value = 'www.example.com/garden?q=soil#beds'; assert.equal(input.checkValidity(), true); // NEW
    [...host.querySelectorAll('button')].find(button => button.textContent === 'Save profile').click(); await tick(); assert.equal(f.saved[0].profile.website, input.value); // NEW
    const reviewing = f.w.TrellisProfileUI.review(f.ui); await tick(); const reviewInput = f.dialog.querySelector('[data-profile-field=website]'); assert.equal(reviewInput.value, input.value); reviewInput.value = 'example.com/community'; // NEW
    [...f.dialog.querySelectorAll('button')].find(button => button.textContent === 'Use these details').click(); assert.equal((await reviewing).website, 'example.com/community'); assert.equal(f.saved.length, 1); // NEW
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

test('settings exposes dirty and save controls without changing its cleanup contract', async t => { // CHANGE
    const f = fixture(t), host = f.w.document.createElement('section'); f.w.document.body.append(host); let controller; const cleanup = f.w.TrellisProfileUI.mountSettings(host, { onController: value => { controller = value; } }); t.after(cleanup); await tick(); assert.equal(typeof cleanup, 'function'); assert.equal(controller.isDirty(), false); // CHANGE
    const email = host.querySelector('[data-profile-field=email]'); email.value = 'invalid'; assert.equal(controller.isDirty(), true); assert.equal(await controller.save(), false); assert.equal(controller.isDirty(), true); email.value = ''; // CHANGE
    const photo = host.querySelector('.trellis-avatar-control'); photo.trellisAvatarEdit = {}; assert.equal(controller.isDirty(), true); assert.equal(await controller.save(), false); assert.match(host.textContent, /Save or cancel the photo crop/); photo.trellisAvatarEdit = null; assert.equal(controller.isDirty(), false); // CHANGE
    photo.adapter.write({ version: '1', dataUrl: png }); assert.equal(controller.isDirty(), true); let finish; const original = f.w.trellisIdentity.saveProfile; f.w.trellisIdentity.saveProfile = input => new Promise(resolve => { finish = () => resolve(original(input)); }); const saving = controller.save(); await tick(); assert.equal(controller.isSaving(), true); assert.equal(controller.save(), saving); // CHANGE
    host.querySelector('[data-profile-field=aboutMe]').value = 'Edited during save'; finish(); assert.equal(await saving, true); assert.equal(controller.isSaving(), false); assert.equal(controller.isDirty(), true); f.w.trellisIdentity.saveProfile = original; assert.equal(await controller.save(), true); assert.equal(controller.isDirty(), false); assert.equal(f.saved.length, 2); // CHANGE
}); // CHANGE

test('profile publication status and manual retry stay separate from the editable personal draft', async t => { // CHANGE
    const f = fixture(t), host = f.w.document.createElement('section'); f.w.document.body.append(host); let retries = 0, publish; // CHANGE
    f.w.trellisIdentity.getProfileSyncStatus = async () => ({ identityId: 'alice', generation: 1, updated: 2, pending: [{ name: 'Busy garden', reason: 'Editing busy' }], running: false }); // CHANGE
    f.w.trellisIdentity.onProfileSyncStatus = callback => { publish = callback; return () => { publish = null; }; }; // CHANGE
    f.w.trellisIdentity.retryProfileSync = async () => { retries++; return { identityId: 'alice', generation: 1, updated: 3, pending: [], running: false }; }; // CHANGE
    const cleanup = f.w.TrellisProfileUI.mountSettings(host); t.after(cleanup); await tick(); const input = host.querySelector('[data-profile-field=aboutMe]'); input.value = 'Unfinished personal draft'; // CHANGE
    assert.match(host.textContent, /Updated 2 projects; 1 pending/); assert.match(host.textContent, /Busy garden: Editing busy/); // CHANGE
    [...host.querySelectorAll('button')].find(button => button.textContent === 'Retry pending updates').click(); await tick(); assert.equal(retries, 1); assert.match(host.textContent, /Updated 3 projects; 0 pending/); assert.equal(input.value, 'Unfinished personal draft'); assert.equal(f.saved.length, 0); // CHANGE
    publish({ identityId: 'bob', generation: 2, updated: 99, pending: [], running: false }); await tick(); assert.doesNotMatch(host.textContent, /99 projects/); // CHANGE
}); // CHANGE
