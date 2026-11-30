/** Avatar projection tests keep project publication separate from card model data. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { JSDOM } = require('jsdom'); // NEW
const source = name => fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js', name), 'utf8'); // NEW
const tick = async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); }; // NEW
function fixture(t, { authorized = true } = {}) { // NEW
    const dom = new JSDOM('<body></body>', { url: 'https://trellis.test/', runScripts: 'outside-only' }); t.after(() => dom.window.close()); const w = dom.window; w.eval(source('trellis-personal-profile.js')); const core = w.TrellisPersonalProfile; // NEW
    const photo = (shape = 'circle', data = 'AAAA') => ({ version: '1', dataUrl: 'data:image/png;base64,' + data, shape }); // NEW
    let session = { identityId: 'identity-alice', generation: 1 }, actorId = 'alice', root = {}, file = {}, diagram = 'first', privatePhoto = photo(), privateDetails = { displayName: 'Personal Alice', email: 'canonical@example.test', aboutMe: 'Personal introduction' }, getProfile, reads = 0; // NEW
    const members = [{ id: 'alice', portableIdentityId: 'identity-alice', projectProfile: core.snapshot({ displayName: 'Project Alice', email: 'public@example.test', aboutMe: 'Keep this project introduction', avatar: photo('square', 'BBBB') }) }, { id: 'bob', portableIdentityId: 'identity-bob', projectProfile: core.snapshot({ avatar: photo('hexagon', 'CCCC') }) }], cells = [], listeners = new Set(), statusListeners = new Set(), publications = [], refreshes = []; // NEW
    function cell(style, parent, userId) { const value = w.document.createElement('object'); if (userId) value.setAttribute('trellis_role_user_id', userId); const result = { id: 'cell-' + cells.length, style, parent, value, image: 'old-card-image', label: 'old-card-label' }; cells.push(result); return result; } // NEW
    const role = cell('role_card=1;', null, 'alice'), nameField = cell('role_name=1;', role), row = cell('role_imagerow=1;', role), oldAvatar = cell('role_avatar=1;', row), otherRole = cell('role_card=1;', null, 'bob'), independent = cell('role_card=1;', null), independentRow = cell('role_imagerow=1;', independent), independentAvatar = cell('role_avatar=1;', independentRow); // NEW
    const model = { getRoot: () => root, getParent: value => value.parent, getStyle: value => value.style, addListener(_event, callback) { listeners.add(callback); }, removeListener(callback) { listeners.delete(callback); } }; // NEW
    const graph = { getModel: () => model, getCellStyle: value => ({ image: value.image, preservedHook: true }), getLabel: value => value.label, isCellVisible: () => true, refresh: value => refreshes.push(value), addListener() {}, __trellisModules: { getRoleFallbackImageSource: () => 'initials' } }, ui = { editor: { graph }, getCurrentFile: () => file }; // NEW
    const users = { avatarRosterKey: () => JSON.stringify(members), listUsers: () => members, listRoleCards: () => [role, otherRole, independent].map(cell => ({ cell })), getCurrentUser: () => authorized ? members.find(value => value.id === actorId) : null, getDiagramKey: () => diagram, updateProjectAvatar(avatar, expected) { // NEW
        const actor = this.getCurrentUser(); if (!actor || actor.portableIdentityId !== expected.identityId) return { ok: false, reason: 'Unauthorized member' }; if (core.avatarKey(actor.projectProfile.avatar) === core.avatarKey(avatar)) return { ok: true, changed: false }; publications.push({ diagram, member: actor.id, avatar }); actor.projectProfile = { ...actor.projectProfile, avatar }; return { ok: true, changed: true }; // NEW
    } }; // NEW
    users.updateProjectProfile = function (input, revision, expected) { const actor = this.getCurrentUser(); if (!actor || actor.portableIdentityId !== expected.identityId) return { ok: false, reason: 'Unauthorized member' }; const profile = core.snapshot(input); if (JSON.stringify(actor.projectProfile) === JSON.stringify(profile)) return { ok: true, changed: false }; publications.push({ diagram, member: actor.id, avatar: profile.avatar, profile, revision }); actor.projectProfile = profile; return { ok: true, changed: true }; }; // CHANGE
    graph.isCellEditable = () => true; graph.startEditingAtCell = () => { throw Error('Linked personal text must not open a canvas editor.'); }; // CHANGE
    w.trellisIdentity = { getSession: async () => session, getProfile: async () => { reads++; return getProfile ? getProfile() : { profile: { ...privateDetails, avatar: privatePhoto } }; }, onStatus(callback) { statusListeners.add(callback); return () => statusListeners.delete(callback); } }; // NEW
    w.eval(source('trellis-role-avatars.js')); const controller = w.TrellisRoleAvatars.install(ui, users); t.after(() => controller.dispose()); // NEW
    return { w, core, photo, controller, graph, role, nameField, setDetails(value) { privateDetails = value; }, row, oldAvatar, otherRole, independent, independentAvatar, cells, members, publications, refreshes, get reads() { return reads; }, setPhoto(value) { privatePhoto = value; }, failRead() { getProfile = async () => { throw new Error('Profile unavailable'); }; }, deferRead(callback) { getProfile = callback; }, resumeReads() { getProfile = null; }, notify() { for (const callback of statusListeners) callback({ session }); }, switchIdentity() { session = { identityId: 'identity-bob', generation: 2 }; actorId = 'bob'; for (const callback of statusListeners) callback({ session }); }, openProject(id) { diagram = id; file = {}; root = {}; for (const callback of listeners) callback(); } }; // NEW
} // NEW
test('one resolver projects linked photos and shapes without rewriting card cells while personal text follows the identity', async t => { // NEW
    const f = fixture(t), before = JSON.stringify(f.cells.map(({ style, image, label }) => ({ style, image, label }))); await f.controller.refresh(); // NEW
    const resolved = f.controller.resolve(f.role), style = f.graph.getCellStyle(f.row); assert.equal(resolved.own, true); assert.equal(style.image, resolved.imageSource); assert.equal(style.preservedHook, true); assert.equal(style.shape, 'label'); assert.equal(f.graph.getLabel(f.row), ''); assert.equal(f.graph.isCellVisible(f.oldAvatar), false); assert.equal(f.graph.isCellVisible(f.independentAvatar), true); assert.equal(f.graph.getCellStyle(f.independent).image, 'old-card-image'); // NEW
    assert.match(decodeURIComponent(f.graph.getCellStyle(f.role).image), /<circle/); assert.match(decodeURIComponent(f.controller.resolve(f.otherRole).imageSource), /polygon/); assert.equal(JSON.stringify(f.cells.map(({ style, image, label }) => ({ style, image, label }))), before); // NEW
    assert.equal(f.members[0].projectProfile.email, 'canonical@example.test'); assert.equal(f.members[0].projectProfile.aboutMe, 'Personal introduction'); assert.equal(f.graph.getLabel(f.nameField), 'Personal Alice'); assert.equal(f.publications[0].avatar.editing, undefined); assert.equal(f.publications[0].diagram, 'first'); // NEW
}); // NEW
test('replacement, crop, shape and removal refresh consistently while unchanged notifications do no work', async t => { // NEW
    const f = fixture(t); await f.controller.refresh(); const initial = f.controller.resolve(f.role).imageSource, count = f.refreshes.length, published = f.publications.length; await f.controller.refresh(); assert.equal(f.refreshes.length, count); assert.equal(f.publications.length, published); // NEW
    f.setPhoto(f.photo('square')); await f.controller.refresh(); assert.notEqual(f.controller.resolve(f.role).imageSource, initial); f.setPhoto(f.photo('square', 'DDDD')); await f.controller.refresh(); assert.match(decodeURIComponent(f.controller.resolve(f.role).imageSource), /DDDD/); // NEW
    f.setPhoto(null); await f.controller.refresh(); assert.equal(f.controller.resolve(f.role).imageSource, ''); assert.equal(f.graph.getCellStyle(f.role).image, 'initials'); assert.equal(f.graph.getCellStyle(f.row).image, null); assert.match(f.graph.getLabel(f.row), /profile photo/); assert.equal(f.members[0].projectProfile.avatar, null); // CHANGE: only the graph presentation normalizes absence to null.
    f.failRead(); await f.controller.refresh(); assert.equal(f.controller.resolve(f.role).imageSource, ''); assert.match(f.controller.getStatus().error, /unavailable/); f.openProject('second'); await tick(); await f.controller.refresh(); assert.equal(f.controller.resolve(f.role).imageSource, ''); assert.equal(f.graph.getCellStyle(f.row).image, null); // CHANGE: reopening cannot revive an empty image URL.
}); // NEW

test('empty linked photos suppress graph images without changing labels, authored cells or unlinked cards', async t => { // CHANGE
    const f = fixture(t); f.setPhoto(null); f.members[1].projectProfile = f.core.snapshot({}); await f.controller.refresh(); // CHANGE
    const otherRow = { style: 'role_imagerow=1;', parent: f.otherRole, value: f.w.document.createElement('object'), image: 'old-card-image' }; // CHANGE
    const before = JSON.stringify(f.cells); // CHANGE
    assert.equal(f.graph.getCellStyle(f.row).image, null); assert.equal(f.graph.getLabel(f.row), 'click to add profile photo'); // CHANGE
    assert.equal(f.graph.getCellStyle(otherRow).image, null); assert.equal(f.graph.getLabel(otherRow), 'No photo'); // CHANGE
    f.graph.__trellisModules.getRoleFallbackImageSource = () => ''; assert.equal(f.graph.getCellStyle(f.otherRole).image, null); // CHANGE
    assert.equal(f.graph.getCellStyle(f.independentAvatar).image, 'old-card-image'); assert.equal(JSON.stringify(f.cells), before); // CHANGE
}); // CHANGE
test('failed reads retain the last verified image and retry updates only the currently open project', async t => { // NEW
    const f = fixture(t); await f.controller.refresh(); const verified = f.controller.resolve(f.role).imageSource; f.failRead(); await f.controller.refresh(); assert.equal(f.controller.resolve(f.role).imageSource, verified); // NEW
    f.openProject('second'); f.resumeReads(); f.setPhoto(f.photo('hexagon', 'EEEE')); await f.controller.refresh(); assert.equal(f.publications.at(-1).diagram, 'second'); assert.equal(f.controller.getStatus().error, ''); // NEW
}); // NEW
test('late replies cannot publish into another identity or a replaced document', async t => { // NEW
    const f = fixture(t); await f.controller.refresh(); let release; f.deferRead(() => new Promise(resolve => { release = resolve; })); const pending = f.controller.refresh(); await tick(); const count = f.publications.length; // NEW
    f.openProject('second'); f.switchIdentity(); f.resumeReads(); f.setPhoto(f.photo('hexagon', 'FFFF')); release({ profile: { avatar: f.photo('square', 'AAAA') } }); await pending; // NEW
    assert.equal(f.publications.slice(count).some(value => value.member === 'alice'), false); assert.equal(f.controller.resolve(f.role).own, false); assert.equal(f.controller.resolve(f.otherRole).own, true); assert.match(decodeURIComponent(f.controller.resolve(f.otherRole).imageSource), /FFFF/); // NEW
}); // NEW
test('unverified memberships and unknown role bindings never read or publish the private profile', async t => { // NEW
    const f = fixture(t, { authorized: false }); await f.controller.refresh(); assert.equal(f.reads, 0); assert.equal(f.publications.length, 0); f.role.value.setAttribute('trellis_role_user_id', 'forged'); assert.equal(f.controller.resolve(f.role).imageSource, ''); assert.equal(f.graph.getCellStyle(f.role).image, 'initials'); // NEW
    f.controller.dispose(); assert.equal(f.graph.getCellStyle(f.role).image, 'old-card-image'); assert.equal(f.graph.isCellVisible(f.oldAvatar), true); // NEW
}); // NEW


test('a confirmed photo removal remains removed even when the immediate verification read fails', async t => { // NEW
    const f = fixture(t); await f.controller.refresh(); f.failRead(); f.w.dispatchEvent(new f.w.CustomEvent('trellisPersonalProfileChanged', { detail: { identityId: 'identity-alice', generation: 1, avatar: null } })); await tick(); await f.controller.refresh(); assert.equal(f.controller.resolve(f.role).avatar, null); assert.equal(f.graph.getCellStyle(f.role).image, 'initials'); assert.equal(f.members[0].projectProfile.avatar, null); // NEW
}); // NEW

test('linked text editing opens My profile and confirmed clearings survive failed verification', async t => { // CHANGE
    const f = fixture(t); await f.controller.refresh(); let opened; f.w.TrellisProfileUI = { openProfile(_ui, options) { opened = options; } }; // CHANGE
    assert.equal(f.graph.isCellEditable(f.nameField), false); f.graph.startEditingAtCell(f.nameField); assert.equal(opened.focusField, 'displayName'); // CHANGE
    f.failRead(); f.w.dispatchEvent(new f.w.CustomEvent('trellisPersonalProfileChanged', { detail: { identityId: 'identity-alice', generation: 1, profile: f.core.snapshot({}), avatar: null } })); await tick(); // CHANGE
    assert.equal(f.graph.getLabel(f.nameField), ''); assert.equal(f.members[0].projectProfile.email, ''); assert.equal(f.controller.resolve(f.role).avatar, null); // CHANGE
}); // CHANGE
