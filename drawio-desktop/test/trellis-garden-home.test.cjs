// NEW: Splash placement and safe opening use the production home module.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { fullImage, thumbnailImage } = require('./helpers/project-images.cjs'); // NEW
const openHomes = new Set(); test.afterEach(() => { for (const dom of openHomes) dom.window.close(); openHomes.clear(); }); // NEW: window-local snapshots and DOM must not outlive test fixtures.
test('Projects library omits its retired Help entry while retaining creation and joining controls', async () => { // NEW
    for (const open of [false, true]) { // NEW
        const f = fixture(); f.setSession({ identityId: 'alice' }); f.setCurrent(open ? { getTitle: () => 'Open project' } : null); // NEW
        f.window.trellisGardenJoin = { list: async () => ({ requests: [] }) }; // NEW: joining controls mount only when their native service is available.
        f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; // NEW
        const utilities = state.projectsRoot.querySelector('.trellis-library-utilities'); assert.ok(utilities); // NEW
        assert.equal([...utilities.querySelectorAll('button,a')].some(node => node.textContent.trim() === 'Help'), false); // NEW
        assert.ok(state.projectTabs.trash); assert.ok(state.creationButtons.find(node => node.dataset.quickstartProjectKind === 'project')); assert.ok(state.joinButton); // NEW
        assert.equal(state.projectsRoot.dataset.quickstartSurface, 'projects'); // NEW
    } // NEW
}); // NEW

test('standalone diagrams are path-distinct files outside garden categories and keep their own navigation state', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice' }); let reads = 0; // NEW
    f.window.trellisGardenLibrary.list = async () => { reads++; return { gardens: [{ diagramId: 'garden', path: '/managed.drawio', name: 'Managed garden', available: true, source: 'library' }] }; }; // NEW
    f.window.trellisGardenLibrary.listLocal = async () => ({ folder: '/files', gardens: [{ diagramId: 'garden', path: '/managed.drawio', name: 'Managed duplicate', source: 'local', available: true }, { diagramId: 'garden', path: '/files/copy.drawio', name: 'Copy', source: 'local', available: true }, { diagramId: 'garden', path: '/files/second.drawio', name: 'Second', source: 'local', available: true }] }); // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome, before = reads; // NEW
    assert.match(state.allRows.textContent, /Managed garden/); assert.doesNotMatch(state.allRows.textContent, /copy.drawio|second.drawio/); assert.equal(state.projectTabs.local.querySelector('.trellis-library-nav-count').textContent, '2'); // NEW
    state.layoutControls[0].click(); state.setProjectView('local'); assert.equal(state.layoutControls[0].parentElement.hidden, true); assert.equal(state.searchControl.getAttribute('aria-label'), 'Search standalone diagrams'); // NEW
    assert.equal(state.localRows.querySelectorAll('[role=listitem]').length, 2); assert.equal(state.localRows.querySelector('[data-project-refresh],.trellis-project-location,.trellis-project-availability'), null); // NEW
    assert.ok(state.localRows.querySelector('[data-project-focus="/files/copy.drawio:open"]')); assert.ok(state.localRows.querySelector('[data-project-focus="/files/second.drawio:open"]')); // NEW
    state.searchControl.value = 'copy'; state.searchControl.dispatchEvent(new f.window.Event('input')); state.projectsBody.scrollTop = 35; state.setProjectView('private'); assert.equal(state.projectsRoot.dataset.projectLayout, 'cards'); // NEW
    state.setProjectView('local'); assert.equal(state.searchControl.value, 'copy'); assert.equal(state.projectsBody.scrollTop, 35); assert.equal(reads, before); assert.equal(state.localRows.querySelectorAll('[role=listitem]').length, 1); // NEW
}); // NEW

test('only standalone browsing exposes folder controls and Close remains outside the content scroller', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice' }); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; // NEW
    assert.equal(state.projectsBody.contains(state.libraryFooter), false); assert.equal(state.libraryFooter.parentElement.className, 'trellis-library-content'); // NEW
    for (const scope of ['all', 'private', 'shared', 'trash', 'local']) { state.setProjectView(scope); assert.equal(state.folderControls.hidden, scope !== 'local'); assert.equal(state.libraryFooter.hidden, false); } // NEW
    state.creationButtons.find(control => control.dataset.quickstartProjectKind === 'project').click(); assert.equal(state.folderControls.hidden, true); assert.equal(state.libraryFooter.hidden, false); // NEW
    state.libraryFooter.querySelector('[data-trellis-quickstart=mode-close]').click(); assert.equal(state.projectsRoot.isConnected, false); // NEW
}); // NEW

test('standalone reload and folder changes are isolated from garden reads and errors', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice' }); let managedReads = 0, localReads = 0, failLocal = false, changes = 0; // NEW
    f.window.trellisGardenLibrary.list = async () => { managedReads++; throw new Error('Managed offline'); }; // NEW
    f.window.trellisGardenLibrary.listLocal = async () => { localReads++; if (failLocal) throw new Error('Folder unavailable'); return { folder: '/diagrams', gardens: [{ name: 'Sketch', path: '/diagrams/sketch.drawio', source: 'local', available: true }] }; }; // NEW
    f.window.trellisGardenLibrary.selectLocalFolder = async () => { changes++; return { ok: true }; }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome, initialManaged = managedReads; state.setProjectView('local'); // NEW
    assert.match(state.localRows.textContent, /sketch.drawio/); assert.equal(state.projectLoadHeaders.local.status.textContent, ''); assert.match(state.projectLoadHeaders.all.status.textContent, /Managed offline/); // NEW
    failLocal = true; state.projectLoadHeaders.local.reload.click(); await tick(); assert.match(state.projectLoadHeaders.local.status.textContent, /Folder unavailable/); assert.match(state.localRows.textContent, /sketch.drawio/); assert.equal(managedReads, initialManaged); // NEW
    failLocal = false; [...state.folderControls.querySelectorAll('button')].find(control => control.textContent === 'Change folder…').click(); await tick(); assert.equal(changes, 1); assert.equal(state.projectLoadHeaders.local.status.textContent, ''); assert.equal(managedReads, initialManaged); // NEW
    const before = localReads; state.projectLoadHeaders.all.reload.click(); await tick(); assert.equal(localReads, before); assert.ok(managedReads > initialManaged); // NEW
}); // NEW

test('direct garden actions retain community capabilities and remove revoked controls after refresh', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice' }); let admin = true; const garden = { diagramId: 'g', name: 'Plot', source: 'library', available: true, userCount: 1, canRename: true, canEditSuffix: true }; // NEW
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [garden] }); f.window.trellisGardenCommunities = { list: async () => ({ communities: [{ id: 'c', name: 'Community', canAdminister: admin, gardens: [{ ...garden, joined: true, canAdminister: admin }] }] }), listRequests: async () => ({ requests: [] }) }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; const row = projectActions(state, 'g'), labels = node => [...node.querySelectorAll('button')].map(control => control.textContent); // NEW
    for (const label of ['Rename', 'Edit my suffix', 'Duplicate', 'Edit description', 'Detach garden', 'Move to Trash…']) assert.ok(labels(row).includes(label), label); // NEW
    assert.equal(state.activeLibraryDetail, null); assert.equal(row.querySelectorAll('details').length, 1); assert.equal(labels(row).includes('Manage'), false); // NEW
    [...row.querySelectorAll('button')].find(control => control.textContent === 'Edit description').click(); const description = state.activeLibraryDetail; // NEW
    admin = false; state.projectLoadHeaders.communities.reload.click(); await tick(); assert.equal(description.isConnected, false); const refreshed = projectActions(state, 'g'); assert.equal(labels(refreshed).includes('Edit description'), false); assert.equal(labels(refreshed).includes('Detach garden'), false); // NEW
    [...refreshed.querySelectorAll('button')].find(control => control.textContent === 'Edit my suffix').click(); const suffix = state.activeLibraryDetail; garden.canEditSuffix = false; state.projectLoadHeaders.communities.reload.click(); await tick(); assert.equal(suffix.isConnected, false); // NEW
}); // NEW

test('garden locations keep full names and separate distance while Updated explains its meaning accessibly', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice' }); f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'g', name: 'Garden', source: 'library', available: true, distanceKm: 0.4, moduleCities: [{ name: 'Langley', region: 'British Columbia', country: 'Canada' }] }] }); // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome, row = state.allRows.querySelector('.trellis-library-project'), location = row.querySelector('.trellis-project-location'), status = row.querySelector('[data-project-refresh]'); // NEW
    assert.equal(location.firstChild.textContent, 'Langley, British Columbia, Canada'); assert.equal(location.lastChild.textContent, '<1 km from your home city'); assert.equal(location.querySelector('.trellis-project-distance-value').textContent, '<1 km'); // NEW
    assert.equal(status.textContent, 'Updated');
    assert.equal(status.hasAttribute('title'), false);
    assert.match(status.getAttribute('aria-description'), /Library information refreshed/);
    assert.equal(row.querySelector('.trellis-library-open').getAttribute('aria-description'), status.getAttribute('aria-description'));
    assert.match(status.getAttribute('aria-description'), /saving and synchronization/);
    assert.equal(status.hasAttribute('tabindex'), false);
}); // NEW

test('editable project photos and journal buttons are independent in both layouts', async () => {
    const f = await imageLibraryFixture(), opened = []; // NEW
    f.window.trellisJournal = { read: async () => ({ cover: null }) }; // NEW
    f.window.TrellisJournal = { show: options => opened.push(options) }; // NEW
    f.state.projectRowNodes.clear(); f.state.renderedRows = {}; f.state.setProjectView('all'); f.state.setProjectView('private'); await tick(); // NEW
    f.state.layoutControls[1].click();
    const row = f.row(), thumbnail = row.querySelector('.trellis-project-image-thumbnail');
    const frame = thumbnail.querySelector('.trellis-avatar-wrap'), trigger = thumbnail.querySelector('.trellis-journal-trigger');
    assert.equal(thumbnail.querySelectorAll('.trellis-journal-trigger').length, 1);
    assert.equal(frame.nextElementSibling, trigger);
    assert.equal(trigger.tabIndex, 0);
    assert.equal(trigger.textContent, 'View journal →');
    assert.equal(trigger.getAttribute('aria-label'), 'View journal for photo garden');
    const control = await f.edit();
    assert.ok(control.trellisAvatarEdit);
    trigger.click();
    f.choose('Cancel');
    assert.ok(control.trellisAvatarEdit);
    assert.equal(opened.length, 0);
    trigger.click();
    f.choose('Discard');
    assert.ok(!control.trellisAvatarEdit);
    assert.equal(opened.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(opened[0].owner)), { kind: 'project', id: 'photo' }); // NEW
    assert.equal(opened[0].identityId, 'alice'); assert.equal(opened[0].isActive(), true); // NEW
    const host = f.window.document.createElement('div'); f.window.document.body.append(host); opened[0].manageImages(host); // NEW
    host.querySelector('.trellis-project-image-full .trellis-avatar-edit').click(); await tick(); // NEW
    assert.ok(host.querySelector('.trellis-project-image-full .trellis-avatar-control').trellisAvatarEdit, 'Cover cropping remains active even when the underlying library is in List view.'); // NEW
    f.window.TrellisSplashEnhancements.finishAvatarEditing(host.querySelector('.trellis-project-image-full .trellis-avatar-control'), false); // NEW
    host.remove(); // NEW
    f.state.layoutControls[0].click();
    const cover = await f.edit('full');
    assert.ok(cover.trellisAvatarEdit);
    row.querySelector('.trellis-project-image-full .trellis-journal-trigger').click();
    assert.equal(opened.length, 1);
    f.choose('Save'); await tick();
    assert.equal(f.saves[0].target, 'full');
    assert.equal(opened.length, 2);
    assert.equal(opened[1].owner.id, 'photo');
}); // NEW

test('viewers have passive images and a working journal button even after a photo error', async () => {
    const f = await imageLibraryFixture(), opened = [];
    f.admin(false);
    f.window.trellisJournal = {};
    f.window.TrellisJournal = { show: options => opened.push(options.owner.id) };
    f.state.projectLoadHeaders.private.reload.click(); await tick();
    for (const [layout, target] of [[0, 'full'], [1, 'thumbnail']]) {
        f.state.layoutControls[layout].click();
        const host = f.row().querySelector('.trellis-project-image-' + target);
        const frame = host.querySelector('.trellis-project-image-frame');
        assert.equal(frame.tabIndex, -1);
        assert.equal(host.querySelector('.trellis-avatar-control'), null);
        const image = frame.querySelector('img');
        image.click();
        image.dispatchEvent(new f.window.Event('error'));
        assert.match(frame.textContent, /Image unavailable/);
        frame.nextElementSibling.click();
    }
    assert.deepEqual(opened, ['photo', 'photo']);
});

test('community gardens without photos keep their own journal button separate from the community journal', async () => {
    const f = fixture(), opened = [];
    f.setSession({ identityId: 'alice', generation: 1, username: 'Alice' });
    f.window.trellisJournal = { read: async () => ({ cover: null }) };
    f.window.TrellisJournal = { show: options => opened.push(options.owner) };
    f.window.trellisGardenCommunities = {
        onStatus() {}, listRequests: async () => ({ requests: [] }),
        list: async () => ({ communities: [{ id: 'c', name: 'Community', gardens: [{ diagramId: 'g', name: 'Orchard', joined: false }] }] })
    };
    f.window.TrellisGardenHome.showProjects(f.ui);
    await tick();
    const state = f.ui.__trellisGardenHome;
    browseCommunity(state, 'c');
    state.layoutControls[1].click();
    const thumbnail = state.communitiesRows.querySelector('.trellis-project-image-thumbnail');
    assert.match(thumbnail.textContent, /No project image/);
    thumbnail.querySelector('.trellis-project-image-frame').click();
    assert.equal(opened.length, 0);
    thumbnail.querySelector('button').click();
    state.communitiesRows.querySelector('.trellis-community-journal-cover .trellis-journal-trigger').click();
    assert.deepEqual(opened.map(owner => [owner.kind, owner.id]), [['project', 'g'], ['community', 'c']]);
});

test('journal dots remain local to journal controls and refresh after local reads in both layouts', async () => { // NEW
    const f = await imageLibraryFixture(), opened = []; let unread = true, available = true, reads = 0; // NEW
    f.window.trellisJournal = { read: async () => ({ cover: null }), summary: async input => { reads++; return { identityId: 'alice', journals: input.owners.map(owner => ({ owner, tracking: true, unread, complete: available })) }; } }; // NEW
    f.window.TrellisJournal = { show: options => opened.push(options) }; f.state.projectRowNodes.clear(); f.state.renderedRows = {}; // NEW
    f.state.setProjectView('all'); f.state.setProjectView('private'); await new Promise(resolve => f.window.setTimeout(resolve, 0)); await tick(); // NEW
    let trigger = f.row().querySelector('.trellis-project-image-thumbnail .trellis-journal-trigger'); // NEW
    assert.equal(trigger.querySelectorAll('.trellis-journal-unread-dot').length, 1); assert.match(trigger.getAttribute('aria-label'), /Unread journal posts/); // NEW
    trigger.click(); const before = reads; unread = false; await tick(); assert.equal(reads, before); // NEW: incoming changes do not poll.
    available = false; opened[0].onReadChange(); await new Promise(resolve => f.window.setTimeout(resolve, 0)); await tick(); assert.equal(trigger.querySelectorAll('.trellis-journal-unread-dot').length, 1); // NEW
    available = true; opened[0].onReadChange(); await new Promise(resolve => f.window.setTimeout(resolve, 0)); await tick(); assert.equal(trigger.querySelectorAll('.trellis-journal-unread-dot').length, 0); // NEW
    unread = true; f.state.layoutControls[0].click(); await new Promise(resolve => f.window.setTimeout(resolve, 0)); await tick(); trigger = f.row().querySelector('.trellis-project-image-full .trellis-journal-trigger'); // NEW
    assert.equal(trigger.querySelectorAll('.trellis-journal-unread-dot').length, 0); // NEW: switching layout does not refresh incoming changes.
    f.ui.hideDialog(true); f.window.TrellisGardenHome.showProjects(f.ui); await new Promise(resolve => f.window.setTimeout(resolve, 0)); await tick(); trigger = f.row().querySelector('.trellis-project-image-full .trellis-journal-trigger'); // NEW
    assert.equal(trigger.querySelectorAll('.trellis-journal-unread-dot').length, 1); assert.equal(f.state.projectTabs.private.querySelector('.trellis-journal-unread-dot'), null); // NEW
}); // NEW

test('project photos loaded by reference remain visible and editable without reading a private source on browse', async () => {
    const f = await imageLibraryFixture(), w = f.window, requests = [];
    const ref = { version: 1, kind: 'image', hash: 'a'.repeat(64), bytes: 123, scope: { kind: 'project', id: 'photo' } };
    const full = { version: '2', ref, width: 640, height: 360, shape: 'square', mimeType: 'image/png', updatedAt: '' };
    const list = w.trellisGardenLibrary.list, read = w.trellisGardenLibrary.projectImages;
    let privateReads = 0;
    w.trellisGardenLibrary.projectImages = input => { privateReads++; return read(input); };
    w.trellisGardenLibrary.list = async () => {
        const result = await list();
        Object.assign(result.gardens[0], { communityId: 'c', projectImages: { version: 2, full, thumbnail: null } });
        return result;
    };
    w.trellisGardenCommunities = { image: async input => { requests.push(input); return { dataUrl: fullImage.dataUrl }; } };
    f.state.projectLoadHeaders.private.reload.click(); await tick();
    f.state.setProjectView('all'); await tick();
    const row = f.state.allRows.querySelector('[data-project-focus="photo:menu"]').closest('.trellis-library-project');
    assert.equal(row.querySelector('.trellis-project-image-thumbnail img').src, fullImage.dataUrl);
    assert.equal(privateReads, 0);
    assert.ok(requests.length && requests.every(input => input.slot === 'full' && input.ref.hash === ref.hash));
    row.querySelector('.trellis-project-image-thumbnail .trellis-avatar-edit').click(); await tick();
    assert.equal(privateReads, 1);
    assert.ok(row.querySelector('.trellis-avatar-editor'));
});

async function communityPhotoFixture(manager = true) {
    const f = await imageLibraryFixture(), w = f.window, saves = [], reads = [];
    f.ui.hideDialog();
    w.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-journal.js'), 'utf8'));
    let revision = 3, photos = [{ asset: 'cover', thumbnail: 'preview', shape: 'square',
        editing: { source: 'original', centerX: .5, centerY: .5, zoom: 1 } }];
    const entry = () => ({ revision, content: { photos } });
    w.trellisGardenCommunities = {
        onStatus() {}, listRequests: async () => ({ requests: [] }),
        list: async () => ({ communities: [{ id: 'c', name: 'Neighborhood', canAdminister: manager, gardens: [] }] })
    };
    w.TrellisObservationPhotos = { normalize: async () => ({ asset: fullImage.dataUrl, thumbnail: thumbnailImage.dataUrl }) };
    w.trellisJournal = {
        read: async () => ({ canManage: manager, cover: entry() }),
        list: async () => ({ entries: [] }),
        media: async data => { reads.push(data); return { dataUrl: data.index ? thumbnailImage.dataUrl : fullImage.dataUrl }; },
        entry: async () => ({ entry: entry() }),
        upload: async () => ({ asset: 'updated', thumbnail: 'preview', source: 'updated-source' }),
        saveDraft: async data => {
            saves.push(data);
            if (data.expectedRevision !== revision) throw Error('Stale cover');
            revision++;
            photos = data.content.photos;
            return { ok: true, state: 'accepted' };
        }
    };
    w.TrellisGardenHome.showProjects(f.ui); await tick();
    const state = f.ui.__trellisGardenHome;
    state.setProjectView('communities'); await tick();
    const panel = () => state.communitiesRows.querySelector('.trellis-community-journal-cover');
    return { ...f, state, panel, reads, saves, revoke() { manager = false; } };
}

test('community images edit the displayed composition using the journal revision and private source', async () => {
    const f = await communityPhotoFixture(), { state, panel, saves, reads } = f;
    const control = () => panel().querySelector('.trellis-avatar-control');
    assert.equal(control().getAttribute('aria-label'), 'Change community thumbnail');
    assert.ok(!reads.some(request => request.draft), 'browsing only reads published images');
    panel().querySelector('.trellis-avatar-edit').click(); await tick();
    assert.ok(reads.some(request => request.draft && request.source));
    assert.equal(control().trellisAvatarEdit.shape, 'landscape');
    panel().querySelector('[data-avatar-shape=hexagon]').click();
    panel().querySelector('[data-avatar-action=save]').click(); await tick();
    assert.equal(saves.length, 1);
    assert.equal(saves[0].publishCover, true);
    assert.equal(saves[0].expectedRevision, 3);
    assert.equal(saves[0].owner.id, 'c');
    assert.equal(saves[0].owner.kind, 'community');
    assert.equal(saves[0].expectedIdentityId, 'alice');
    assert.equal(saves[0].content.photos[0].asset, 'cover');
    assert.equal(saves[0].content.photos[1].shape, 'hexagon');
    assert.equal(control().dataset.shape, 'hexagon');
    panel().querySelector('.trellis-avatar-remove').click(); await tick();
    assert.equal(saves[1].content.photos.length, 1);
    assert.equal(saves[1].expectedRevision, 4);
    assert.equal(control().dataset.shape, 'landscape');
    browseCommunity(state, 'c'); await tick();
    assert.equal(control().getAttribute('aria-label'), 'Change community cover');
    const calls = [];
    f.window.electron = { request(input, done) {
        calls.push(input.action);
        done(input.action === 'getPicturesFolder' ? '/photos' : input.action === 'showOpenDialog' ? ['cover.png'] : fullImage.dataUrl);
    } };
    control().click(); await tick();
    assert.deepEqual(calls, ['getPicturesFolder', 'showOpenDialog', 'readPhoto']);
    assert.ok(control().trellisAvatarEdit);
    assert.equal(f.window.document.querySelector('.trellis-journal'), null);
    panel().querySelector('.trellis-journal-trigger').click();
    f.choose('Save'); await tick();
    assert.equal(saves[2].content.photos[0].asset, 'updated');
    assert.ok(f.window.document.querySelector('.trellis-journal'));
    f.window.TrellisJournal.close();
});

test('community viewers have one journal button, passive photos and no private reads', async () => {
    const f = await communityPhotoFixture(false);
    for (const view of ['communities', 'community:c']) {
        f.state.setProjectView(view); await tick();
        const panel = f.panel();
        assert.equal(panel.querySelectorAll('button').length, 1);
        assert.equal(panel.querySelector('.trellis-avatar-control'), null);
        panel.querySelector('img').click();
        assert.equal(f.window.document.querySelector('.trellis-journal'), null);
        panel.querySelector('.trellis-journal-trigger').click(); await tick();
        assert.ok(f.window.document.querySelector('.trellis-journal'));
        f.window.TrellisJournal.close();
    }
    assert.ok(!f.reads.some(request => request.draft));
});

test('community permission changes retire the active crop and its navigation prompt', async () => {
    const f = await communityPhotoFixture();
    f.panel().querySelector('.trellis-avatar-edit').click(); await tick();
    f.panel().querySelector('.trellis-journal-trigger').click();
    assert.ok(f.state.confirmation?.imageControl);
    f.revoke(); f.state.projectLoadHeaders.communities.reload.click(); await tick();
    assert.equal(f.panel().querySelector('.trellis-avatar-control'), null);
    assert.ok(!f.state.confirmation);
    assert.equal(f.saves.length, 0);
});

test('a queued community thumbnail keeps the journal available and refreshes on confirmation', async () => {
    const f = await communityPhotoFixture(), w = f.window, bridge = w.trellisJournal;
    const save = bridge.saveDraft, timeout = w.setTimeout;
    let poll, pending;
    w.setTimeout = (fn, delay, ...args) => delay === 1500 ? (poll = fn) : timeout(fn, delay, ...args);
    bridge.saveDraft = async input => {
        pending = input;
        return { ok: true, state: 'pending', operationId: input.operationId };
    };
    bridge.operationStatus = async input => {
        assert.equal(input.operationId, pending.operationId);
        return save(pending);
    };
    f.panel().querySelector('.trellis-avatar-edit').click(); await tick();
    f.panel().querySelector('[data-avatar-shape=circle]').click();
    f.panel().querySelector('[data-avatar-action=save]').click(); await tick();
    assert.match(f.panel().textContent, /confirmation pending/);
    assert.equal(f.panel().querySelector('.trellis-avatar-wrap').inert, true);
    assert.equal(f.panel().querySelector('.trellis-journal-trigger').closest('[inert]'), null);
    await poll(); await tick();
    assert.equal(f.panel().querySelector('.trellis-avatar-control').dataset.shape, 'circle');
    assert.equal(f.panel().querySelector('.trellis-avatar-wrap').inert, false);
    assert.doesNotMatch(f.panel().textContent, /confirmation pending/);
});

/** Use the production crop lifecycle with deterministic decoding and bounded PNG export. */ // CHANGE
async function imageLibraryFixture() { // CHANGE
    const f = fixture(), { window } = f, saves = [], exports = []; f.setSession({ identityId: 'alice', username: 'Alice' }); // CHANGE
    Object.defineProperty(window.HTMLElement.prototype, 'inert', { get() { return this.hasAttribute('inert'); }, set(value) { this.toggleAttribute('inert', !!value); } }); // CHANGE: JSDOM needs the browser's reflected inert property for modal Escape ownership.
    for (const file of ['trellis-content-policy.js', 'trellis-project-images.js', 'trellis-splash.js']) window.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js', file), 'utf8')); // CHANGE
    window.Image = class { constructor() { this.naturalWidth = this.width = 640; this.naturalHeight = this.height = 360; } set src(value) { this.source = value; queueMicrotask(() => this.onload?.()); } }; // CHANGE
    window.HTMLCanvasElement.prototype.getContext = function () { return { drawImage: (...args) => exports.push({ width: this.width, height: this.height, crop: args.slice(1, 5) }) }; }; // CHANGE
    window.HTMLCanvasElement.prototype.toDataURL = function () { return require('./helpers/project-images.cjs').png(this.width, this.height); }; // CHANGE
    let images = { version: 1, full: fullImage, thumbnail: null }, admin = true, fail = false, waitSave; // CHANGE
    f.window.trellisGardenLibrary.list = async () => ({ gardens: ['photo', 'other'].map(diagramId => ({ diagramId, name: diagramId + ' garden', source: 'library', available: true, canRename: admin, canEditImages: admin, projectImages: window.TrellisProjectImages.display(images) })) }); // CHANGE
    f.window.trellisGardenLibrary.projectImages = async () => ({ images, versions: { full: 'full-version', thumbnail: 'thumbnail-version' } }); // CHANGE
    f.window.trellisGardenLibrary.setProjectImage = async input => { // CHANGE
        saves.push(input); if (waitSave) await waitSave; if (fail) throw new Error('Image version conflict'); // CHANGE
        images = { ...images, [input.target]: input.image }; return { images, versions: { full: 'next-full', thumbnail: 'next-thumbnail' } }; // CHANGE
    }; // CHANGE
    window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; state.setProjectView('private'); // CHANGE
    function row(id = 'photo') { return state.privateRows.querySelector('[data-project-focus="' + id + ':menu"]').closest('.trellis-library-project'); } // CHANGE
    async function edit(target = 'thumbnail', id = 'photo') { const node = row(id); node.querySelector('.trellis-project-image-' + target + ' .trellis-avatar-edit').click(); await tick(); return node.querySelector('.trellis-project-image-' + target + ' .trellis-avatar-control'); } // CHANGE
    function choose(label) { const node = [...state.confirmation.panel.querySelectorAll('button')].find(node => node.textContent === label); assert.ok(node, label); node.click(); } // CHANGE
    return { ...f, state, row, edit, choose, saves, exports, images: () => images, fail: value => { fail = value; }, admin: value => { admin = value; }, waitSave: value => { waitSave = value; } }; // CHANGE
} // CHANGE

test('project crops edit library images directly, default wide, and actions retain the library', async () => { // CHANGE
    const f = await imageLibraryFixture(), control = await f.edit(), row = f.row(); // CHANGE
    assert.equal(f.state.activeLibraryDetail, null); assert.equal(control.trellisAvatarEdit.shape, 'landscape'); assert.equal(control.trellisAvatarEdit.aspectRatio, 16 / 9); // CHANGE
    assert.equal(control.trellisAvatarEdit.panel.parentNode, row); assert.equal(row.querySelectorAll('input[type=range]').length, 0); // CHANGE
    row.querySelector('[data-avatar-shape=circle]').click(); assert.equal(control.trellisAvatarEdit.aspectRatio, 1); // CHANGE
    row.querySelector('[data-avatar-shape=landscape]').click(); row.querySelector('[data-avatar-action=save]').click(); await tick(); // CHANGE
    assert.equal(f.saves.length, 1); assert.equal(f.saves[0].expectedVersion, 'thumbnail-version'); assert.equal(f.saves[0].image.editing.shape, 'landscape'); // CHANGE
    assert.deepEqual([f.exports[0].width, f.exports[0].height], [96, 54]); // CHANGE
    const reopened = await f.edit(); assert.equal(reopened.trellisAvatarEdit.shape, 'landscape'); // CHANGE
    reopened.trellisAvatarEdit.panel.querySelector('[data-avatar-action=cancel]').click(); projectActions(f.state, 'photo'); // CHANGE
    assert.equal(f.state.activeLibraryDetail, null); assert.equal(f.row().querySelector('details').open, true); // CHANGE // CHANGE
}); // CHANGE

test('crop navigation Cancel stays, Discard restores and navigates, and Save waits for acceptance', async () => { // CHANGE
    const f = await imageLibraryFixture(), control = await f.edit(); // CHANGE
    f.state.layoutControls[1].click(); f.state.projectTabs.private.click(); assert.equal(f.state.confirmation, undefined); assert.ok(control.trellisAvatarEdit); // CHANGE
    f.state.layoutControls[0].click(); assert.equal(f.state.projectsRoot.dataset.projectLayout, 'list'); f.choose('Cancel'); // CHANGE
    assert.ok(control.trellisAvatarEdit); assert.equal(f.state.projectsRoot.inert, false); // CHANGE
    f.state.layoutControls[0].click(); f.choose('Discard'); assert.equal(control.trellisAvatarEdit, null); assert.equal(f.state.projectsRoot.dataset.projectLayout, 'cards'); assert.equal(f.saves.length, 0); // CHANGE
    const full = await f.edit('full'); let accept; f.waitSave(new Promise(resolve => { accept = resolve; })); // CHANGE
    f.state.setProjectView('shared'); f.choose('Save'); f.choose('Save'); assert.equal(f.saves.length, 1); assert.equal(f.state.projectScope, 'private'); // CHANGE
    assert.equal(full.trellisAvatarEdit.panel.querySelector('[data-avatar-action=cancel]').disabled, true); // CHANGE
    accept(); await tick(); assert.equal(f.state.projectScope, 'shared'); assert.equal(full.trellisAvatarEdit, null); // CHANGE
}); // CHANGE

test('save conflicts preserve crop and prompt, Escape cancels only the prompt, and Actions resumes after retry', async () => { // CHANGE
    const f = await imageLibraryFixture(), control = await f.edit(); f.fail(true); // CHANGE
    f.row().querySelector('[data-project-focus="photo:menu"]').click(); f.choose('Save'); await tick(); // CHANGE
    assert.match(f.state.confirmation.error.textContent, /version conflict/); assert.ok(control.trellisAvatarEdit); assert.equal(f.state.activeLibraryDetail, null); // CHANGE
    f.window.document.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); assert.equal(f.state.confirmation, null); assert.ok(control.trellisAvatarEdit); // CHANGE
    f.fail(false); f.row().querySelector('[data-project-focus="photo:menu"]').click(); f.choose('Save'); await tick(); // CHANGE
    assert.equal(f.state.activeLibraryDetail, null); assert.equal(f.row().querySelector('details').open, true); assert.equal(control.trellisAvatarEdit, null); assert.equal(f.saves.length, 2); // CHANGE
}); // CHANGE

test('search, a second crop, and native library close all resolve the active crop', async () => { // CHANGE
    const f = await imageLibraryFixture(); let control = await f.edit(); // CHANGE
    f.state.searchControl.value = 'other'; f.state.searchControl.dispatchEvent(new f.window.Event('input')); assert.equal(f.state.search, ''); f.choose('Cancel'); // CHANGE
    f.row('other').querySelector('.trellis-project-image-thumbnail .trellis-avatar-edit').click(); f.choose('Cancel'); await tick(); // CHANGE
    assert.equal(f.row('other').querySelector('.trellis-avatar-control').trellisAvatarEdit, undefined); // CHANGE
    f.ui.hideDialog(true); assert.ok(f.state.projectsRoot.isConnected); f.choose('Cancel'); assert.ok(control.trellisAvatarEdit); // CHANGE
    f.ui.hideDialog(true); f.choose('Discard'); assert.equal(f.state.projectsRoot.isConnected, false); // CHANGE
}); // CHANGE

test('refresh preserves an eligible crop while permission and identity loss retire it', async () => { // CHANGE
    const f = await imageLibraryFixture(), control = await f.edit(); // CHANGE
    f.state.projectLoadHeaders.private.reload.click(); await tick(); assert.ok(control.isConnected); assert.ok(control.trellisAvatarEdit); assert.equal(f.state.confirmation, undefined); // CHANGE
    f.state.layoutControls[0].click(); f.admin(false); f.state.projectLoadHeaders.private.reload.click(); await tick(); // CHANGE
    assert.equal(control.isConnected, false); assert.equal(control.trellisAvatarEdit, null); assert.equal(f.state.confirmation, null); // CHANGE
    f.admin(true); f.state.projectLoadHeaders.private.reload.click(); await tick(); const next = await f.edit(); // CHANGE
    f.setSession({ identityId: 'bob', username: 'Bob' }); await f.emitStatus({ session: await f.window.trellisIdentity.getSession() }); await tick(); // CHANGE
    assert.equal(next.trellisAvatarEdit, null); assert.equal(f.saves.length, 0); // CHANGE
}); // CHANGE

test('an image metadata read cannot start a hidden crop after a layout switch', async () => { // CHANGE
    const f = await imageLibraryFixture(); let finish; // CHANGE
    f.window.trellisGardenLibrary.projectImages = () => new Promise(resolve => { finish = resolve; }); // CHANGE
    const control = f.row().querySelector('.trellis-project-image-thumbnail .trellis-avatar-control'); // CHANGE
    f.row().querySelector('.trellis-project-image-thumbnail .trellis-avatar-edit').click(); await tick(); f.state.layoutControls[0].click(); // CHANGE: begin the native image read before switching its presentation. // CHANGE
    finish({ images: f.images(), versions: { full: 'full', thumbnail: 'thumbnail' } }); await tick(); // CHANGE
    assert.equal(control.trellisAvatarEdit, undefined); assert.equal(f.state.projectsRoot.querySelector('.trellis-avatar-editor'), null); // CHANGE
}); // CHANGE

test('cards and list retain result controls and creation drafts without reading the library', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); let reads = 0; // CHANGE
    f.window.trellisGardenLibrary.list = async () => { reads++; return { gardens: Array.from({ length: 6 }, (_, i) => ({ diagramId: 'layout' + i, name: 'Garden ' + i, classification: 'private', source: 'library', available: true })) }; }; // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; state.setProjectView('private'); // CHANGE
    assert.equal(state.projectsRoot.dataset.projectLayout, 'list'); const row = state.privateRows.querySelector('.trellis-library-project'), open = row.querySelector('button'), before = reads; // CHANGE: start with List, then exercise both real layout transitions.
    state.searchControl.value = 'Garden'; state.searchControl.dispatchEvent(new f.window.Event('input')); state.projectsBody.scrollTop = 75; // CHANGE
    state.creationButtons.find(button => button.dataset.quickstartProjectKind === 'project').click(); const form = state.creationForm, field = form.querySelector('input'); field.value = 'Unsaved draft'; // CHANGE
    state.activeLibraryDetail.querySelector('.trellis-library-back').click(); assert.equal(state.projectsBody.scrollTop, 75); state.layoutControls[0].click(); // CHANGE
    assert.equal(state.projectsRoot.dataset.projectLayout, 'cards'); assert.equal(state.layoutControls[0].getAttribute('aria-pressed'), 'true'); state.layoutControls[1].click(); // CHANGE
    assert.equal(state.privateRows.querySelector('.trellis-library-project'), row); assert.equal(row.querySelector('button'), open); // CHANGE
    state.creationButtons.find(button => button.dataset.quickstartProjectKind === 'project').click(); assert.equal(state.creationForm, form); assert.equal(field.value, 'Unsaved draft'); assert.equal(state.searchControl.value, 'Garden'); assert.equal(reads, before); // CHANGE
}); // CHANGE

test('project creation from both membership filters without images completes the existing starter handoff', async () => { // CHANGE
    for (const kind of ['private', 'shared']) { // NEW
        const f = fixture({ imageDraft: null }), mechanics = creationMechanics(f), created = []; f.setSession({ identityId: 'alice', username: 'Alice' }); // NEW
        f.window.trellisGardenLibrary.create = async input => { created.push(input); return { path: '/no-image', entry: { name: input.name } }; }; // NEW
        f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; state.setProjectView(kind); state.layoutControls[1].click(); // NEW
        state.creationButtons.find(button => button.dataset.quickstartProjectKind === 'project').click(); // NEW
        assert.match(state.creationForm.textContent, /Project image \(optional\)/); // NEW
        state.creationForm.querySelector('input').value = 'No image'; state.creationForm.requestSubmit(); await tick(); // NEW
        assert.equal(created.length, 1); assert.equal(created[0].fullImage, null); assert.equal(mechanics.forms.length, 1); // NEW
        await mechanics.forms[0].confirm(); await tick(); assert.deepEqual(mechanics.completed, ['/no-image']); // NEW
    } // NEW
}); // CHANGE

test('successful creation retires its draft even when the native library remains mounted', async () => { // NEW
    const f = fixture({ imageDraft: null }), mechanics = creationMechanics(f); f.setSession({ identityId: 'alice' }); f.window.trellisGardenLibrary.create = async input => ({ path: '/created-once', entry: { diagramId: 'created-once', name: input.name } }); // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome, library = state.projectsRoot, hide = f.ui.hideDialog; f.ui.hideDialog = (...args) => { if (f.ui.dialog?.container.firstChild !== library) hide(...args); }; // NEW: simulate a native parent retained below the starter handoff.
    state.creationButtons.find(button => button.dataset.quickstartProjectKind === 'project').click(); const form = state.creationForm; form.querySelector('input').value = 'First creation'; form.requestSubmit(); await tick(); await mechanics.forms[0].confirm(); await tick(); // NEW
    assert.equal(library.isConnected, true); assert.equal(form.isConnected, false); state.creationButtons.find(button => button.dataset.quickstartProjectKind === 'project').click(); assert.notEqual(state.creationForm, form); assert.equal(state.creationForm.querySelector('input').value, ''); // NEW
}); // NEW

test('an active optional crop must be saved or canceled before creation', async () => { // NEW
    const f = fixture({ imageDraft: null }); creationMechanics(f); f.setSession({ identityId: 'alice', username: 'Alice' }); const created = [], controls = []; // CHANGE: provide the real opening handoff's editor dependencies.
    f.window.TrellisSplashEnhancements.createAvatarControl = (doc, adapter) => { // NEW: model crop ownership without replacing creation validation.
        const host = doc.createElement('div'), control = doc.createElement('button'); control.type = 'button'; control.className = 'trellis-avatar-control'; control.trellisAvatarEdit = {}; host.append(control); controls.push({ control, adapter }); return host; // NEW
    }; // NEW
    f.window.trellisGardenLibrary.create = async input => { created.push(input); throw new Error('Storage fixture stopped'); }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; state.setProjectView('private'); state.creationButtons.find(button => button.dataset.quickstartProjectKind === 'project').click(); // NEW
    const form = state.creationForm; form.querySelector('input').value = 'Optional crop'; form.requestSubmit(); await tick(); // NEW
    assert.equal(created.length, 0); assert.match(form.textContent, /Save or cancel the image crop/); // NEW
    controls[0].control.trellisAvatarEdit = null; form.requestSubmit(); await tick(); assert.equal(created[0].fullImage, null); // NEW: cancel permits image-less creation.
}); // NEW

test('duplicating an image-less project uses the normal copy action without an image prompt', async () => { // NEW
    const f = fixture({ imageDraft: null }); f.setSession({ identityId: 'alice', username: 'Alice' }); const copies = []; // NEW
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'bare', name: 'No image', source: 'library', classification: 'private', available: true }] }); // NEW
    f.window.trellisGardenLibrary.duplicate = async input => { copies.push(input); return {}; }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; state.setProjectView('private'); // NEW
    [...projectActions(state, 'bare').querySelectorAll('button')].find(button => button.textContent === 'Duplicate').click(); await tick(); // NEW
    assert.equal(copies.length, 1); assert.equal(copies[0].diagramId, 'bare'); assert.equal(state.activeLibraryDetail, null); assert.equal(state.projectsRoot.isConnected, true); // NEW
}); // NEW

test('library layout is identity-local, survives reopening, and tolerates blocked storage', async () => { // NEW
    const f = fixture(), alice = { identityId: 'alice', username: 'Alice' }; f.setSession(alice); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; // NEW
    state.layoutControls[0].click(); state.layoutControls[1].click(); assert.equal(f.window.localStorage.getItem('trellis.gardenProjects.layout.v1.alice'), 'list'); // NEW
    f.ui.hideDialog(); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); assert.equal(state.projectsRoot.dataset.projectLayout, 'list'); // NEW
    const bob = { identityId: 'bob', username: 'Bob' }; f.setSession(bob); await f.emitStatus({ session: bob }); await tick(); assert.equal(state.projectsRoot.dataset.projectLayout, 'list'); // CHANGE: identities without a saved preference start with List.
    f.setSession(alice); await f.emitStatus({ session: alice }); await tick(); assert.equal(state.projectsRoot.dataset.projectLayout, 'list'); // NEW
    Object.defineProperty(f.window, 'localStorage', { value: { getItem() { throw Error('blocked'); }, setItem() { throw Error('full'); } } }); // NEW
    state.layoutControls[0].click(); state.setProjectView('private'); assert.equal(state.projectsRoot.dataset.projectLayout, 'cards'); // NEW
}); // NEW

test('library defaults to List while preserving valid stored preferences', async () => { // NEW
    for (const [stored, expected] of [[null, 'list'], ['cards', 'cards'], ['list', 'list'], ['obsolete', 'list']]) { // NEW
        const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); // NEW
        if (stored !== null) f.window.localStorage.setItem('trellis.gardenProjects.layout.v1.alice', stored); // NEW
        f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; // NEW
        assert.equal(state.projectsRoot.dataset.projectLayout, expected, 'stored preference: ' + stored); // NEW
        assert.equal(state.layoutControls[expected === 'cards' ? 0 : 1].getAttribute('aria-pressed'), 'true'); // NEW
    } // NEW
}); // NEW

test('blocked preference storage defaults to List and retains Cards for the session', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); // NEW
    Object.defineProperty(f.window, 'localStorage', { value: { getItem() { throw Error('blocked'); }, setItem() { throw Error('full'); } } }); // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; // NEW
    assert.equal(state.projectsRoot.dataset.projectLayout, 'list'); state.layoutControls[0].click(); // NEW
    f.ui.hideDialog(); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); assert.equal(state.projectsRoot.dataset.projectLayout, 'cards'); // CHANGE
}); // NEW

test('library uses project image metadata and never requests diagram previews', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); let reads = 0; // NEW
    f.window.trellisGardenLibrary.preview = () => { reads++; throw Error('Unexpected diagram read'); }; // NEW
    const images = { version: 1, full: fullImage, thumbnail: { ...thumbnailImage, shape: 'hexagon' } }; // NEW
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'image', name: 'Image', available: true, source: 'library', classification: 'private', projectImages: images }, { diagramId: 'empty', name: 'Empty', available: true, source: 'library', classification: 'private' }] }); // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; state.setProjectView('private'); // NEW
    assert.equal(reads, 0); assert.equal(state.privateRows.querySelectorAll('.trellis-project-image-frame img').length, 2); // NEW
    assert.equal(state.privateRows.querySelector('.trellis-project-image-thumbnail .trellis-project-image-frame[data-shape=hexagon]').dataset.shape, 'hexagon'); // NEW
    assert.match(state.privateRows.textContent, /No project image/); state.layoutControls[1].click(); assert.equal(reads, 0); // NEW
}); // CHANGE

test('library roots and reusable launch options stay Parchment while Night mode is enabled', async () => { // NEW
    const f = fixture(); let menuOptions, exchangeOptions; // CHANGE
    f.window.Trellis.ui.dialogTheme.setNightMode(true); // NEW
    f.window.TrellisInventories = { showMenu(_anchor, options) { menuOptions = options; }, bindExchangeButton(_anchor, getOptions) { exchangeOptions = getOptions(); return { dispose() {} }; } }; // NEW
    f.window.TrellisGardenHome.attachSplash({ container: f.window.document.getElementById('splash'), isTrellisLicenseWizardComplete: () => true }, f.ui); // NEW: Exchange now acquires its fixed palette from the splash.
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); // NEW
    const state = f.ui.__trellisGardenHome; // NEW
    assert.equal(state.projectsRoot.dataset.trellisSurfaceTheme, 'parchment'); assert.equal(f.ui.dialog.container.dataset.trellisSurfaceTheme, 'parchment'); // NEW
    [...state.projectsRoot.querySelectorAll('button')].find(control => control.textContent === 'Inventories ▾').click(); // NEW
    assert.equal(menuOptions.surfaceTheme, 'parchment'); assert.equal(exchangeOptions.surfaceTheme, 'parchment'); // NEW
    for (const panel of state.projectsRoot.querySelectorAll('.trellis-home-panel')) assert.equal(panel.dataset.trellisSurfaceTheme, 'parchment'); // NEW
    f.window.Trellis.ui.dialogTheme.setNightMode(false); f.window.Trellis.ui.dialogTheme.setNightMode(true); f.ui.hideDialog(true); // NEW
    assert.equal(f.window.Trellis.ui.dialogTheme.getNightMode(), true); // NEW
}); // NEW
test('closing the library dismisses its detached inventory menu and resets its launcher', async () => { // NEW
    const f = fixture(); f.window.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Inventories.js'), 'utf8')); // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const anchor = [...f.ui.__trellisGardenHome.projectsRoot.querySelectorAll('button')].find(control => control.textContent === 'Inventories ▾'); // NEW
    anchor.click(); assert.ok(f.window.document.querySelector('[role=menu]')); assert.equal(anchor.getAttribute('aria-expanded'), 'true'); // NEW
    f.ui.hideDialog(true); assert.equal(f.window.document.querySelector('[role=menu]'), null); assert.equal(anchor.getAttribute('aria-expanded'), 'false'); // NEW
}); // NEW

/** Controlled time proves that idle snapshot browsing performs no scheduled work. */ // NEW
/** Open the visible row's direct actions, including the separate standalone destination. */ // CHANGE
function projectActions(state, id) { // CHANGE
    let action = [...state.projectsRoot.querySelectorAll('[data-project-focus]')].find(node => node.getAttribute('data-project-focus') === id + ':menu' && !node.closest('[hidden]')); // CHANGE
    if (!action && state.localRows.querySelector('[data-project-focus="' + id + ':menu"]')) { state.setProjectView('local'); action = state.localRows.querySelector('[data-project-focus="' + id + ':menu"]'); } // NEW
    assert.ok(action, 'Visible Actions control for ' + id); if (!action.parentElement.open) action.click(); return action.closest('.trellis-home-garden'); // CHANGE
} // CHANGE
/** Select a concrete community rather than relying on the removed default Communities tab. */ // NEW
function browseCommunity(state, id) { // NEW
    const key = id ? 'community:' + id : Object.keys(state.projectTabs).find(key => key.startsWith('community:')); assert.ok(key, 'Community navigation is available'); state.setProjectView(key); // NEW
} // NEW
test('All gardens excludes standalone files and discovery while standalone copies retain path identity', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice' }); let reads = 0; // NEW
    const joined = { diagramId: 'joined', name: 'Community plot', path: '/managed.drawio', source: 'library', shared: true, available: true }; // NEW
    f.window.trellisGardenLibrary.list = async () => { reads++; return { gardens: [joined, { diagramId: 'private', name: 'Private plot', available: true }] }; }; // NEW
    f.window.trellisGardenLibrary.listLocal = async () => ({ gardens: [{ ...joined, source: 'local' }, { diagramId: 'joined', name: 'Duplicate ID', path: '/copy.drawio', source: 'local' }, { name: 'Local plot', path: '/local.drawio', source: 'local', available: true }] }); // NEW
    f.window.trellisGardenCommunities = { list: async () => ({ communities: [{ id: 'c', name: 'Growers', gardens: [{ ...joined, joined: true }, { diagramId: 'discovery', name: 'Unjoined plot', joined: false }] }] }), listRequests: async () => ({ requests: [] }) }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome, before = reads; // NEW
    assert.equal(state.projectScope, 'all'); assert.equal(f.window.document.activeElement.getAttribute('data-project-focus'), 'joined:open'); assert.equal(state.allRows.querySelectorAll('.trellis-library-project').length, 2); assert.doesNotMatch(state.allRows.textContent, /Duplicate ID|Unjoined plot|Local plot/); assert.equal(state.privateRows.querySelectorAll('.trellis-library-project').length, 1); assert.equal(state.localRows.querySelectorAll('.trellis-standalone-diagram').length, 2); assert.equal(state.sharedRows.querySelectorAll('.trellis-library-project').length, 0); // NEW
    browseCommunity(state, 'c'); assert.match(state.communitiesRows.textContent, /Joined gardens|Available to join/); state.setProjectView('all'); assert.equal(state.allRows.querySelectorAll('.trellis-library-project').length, 2); assert.equal(reads, before); // NEW
}); // NEW

test('access review keeps permissions and responses scoped to one pending request', async () => {
    const f = fixture(), decisions = [];
    f.setSession({identityId:'alice'});
    const requests = ['Jen','Fran','Pat'].map((name,i) => ({
        id:name, communityId:'c', gardenName:'Plot ' + i, requesterName:name, status:'pending',
        scopes:[{id:'scope' + i, pageId:'page', label:'Beds', canGrantCoordinator:false}], canDecide:i < 2, preset:'gardener'
    }));
    f.window.trellisGardenCommunities = {
        list:async () => ({communities:[]}), listRequests:async () => ({requests}),
        async decideAccess(input) {
            decisions.push(JSON.parse(JSON.stringify(input)));
            requests.find(row => row.id === input.requestId).canDecide = false;
            return {ok:true};
        }
    };
    f.window.TrellisGardenHome.showProjects(f.ui);
    await tick();
    const state = f.ui.__trellisGardenHome;
    state.setProjectView('requests');
    state.projectsRoot.querySelector('[data-project-focus="request:Jen:Review request"]').click();
    const panel = state.activeLibraryDetail, role = () => panel.querySelector('select');
    const approve = () => panel.querySelector('button[type=submit]');
    assert.equal(panel.querySelectorAll('[data-request-id]').length, 2);
    assert.ok(approve().disabled);
    role().value = 'gardener';
    role().dispatchEvent(new f.window.Event('change', {bubbles:true}));
    assert.ok(approve().disabled);
    panel.querySelector('[data-scope-id]').click();
    assert.equal(approve().disabled, false);
    panel.querySelector('[aria-label="Optional response"]').value = 'For Jen';
    role().value = 'coordinator';
    role().dispatchEvent(new f.window.Event('change', {bubbles:true}));
    assert.ok(approve().disabled);
    assert.match(panel.textContent, /cannot grant Coordinator/);
    panel.querySelector('[data-request-id=Fran]').click();
    assert.equal(role().value, '');
    assert.equal(panel.querySelector('[aria-label="Optional response"]').value, '');
    assert.equal(panel.querySelector('[data-scope-id]').checked, false);
    assert.equal(approve().disabled, true);
    role().value = 'visitor';
    panel.querySelector('[data-scope-id]').click();
    approve().click();
    await tick(); await tick();
    assert.deepEqual(decisions, [{requestId:'Fran', approved:true, note:'', preset:'visitor', scopes:[{id:'scope1',pageId:'page'}]}]);
    assert.equal(panel.querySelector('[aria-pressed=true]').dataset.requestId, 'Jen');
    assert.equal(approve().disabled, true);
    [...panel.querySelectorAll('button')].find(control => control.textContent === 'Deny access').click();
    await tick(); await tick();
    assert.deepEqual(decisions[1], {requestId:'Jen', approved:false, note:''});
    assert.equal(panel.isConnected, false);
});

test('community management preserves drafts across navigation while request operations refresh', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice' }); let pending = true, reads = 0; // NEW
    f.window.trellisGardenCommunities = { list: async () => { reads++; return { communities: [{ id: 'c', name: 'Growers', administrators: ['alice'], memberIds: ['alice'], canAdminister: true, gardens: [] }] }; }, listRequests: async () => ({ requests: [{ id: 'r', communityId: 'c', gardenName: 'Plot', requesterName: 'Member', status: pending ? 'pending' : 'approved', scopes: [], canDecide: pending }] }) }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; browseCommunity(state, 'c'); [...state.communitiesRows.querySelectorAll('button')].find(button => button.textContent === 'Manage community').click(); // NEW
    const panel = state.activeLibraryDetail, field = panel.querySelector('[aria-label="Community name"]'), before = reads; field.value = 'Unsaved name'; state.setProjectView('all'); browseCommunity(state, 'c'); assert.equal(state.activeLibraryDetail, panel); assert.equal(field.value, 'Unsaved name'); assert.equal(reads, before); // NEW
    pending = false; state.projectLoadHeaders.requests.reload.click(); await tick(); assert.equal(state.activeLibraryDetail, panel); assert.equal(field.value, 'Unsaved name'); assert.match(panel.textContent, /0 pending access requests/); assert.equal([...panel.querySelectorAll('button')].some(button => button.textContent === 'Review request'), false); // NEW
}); // NEW

test('permission loss retires community management drafts before they can submit', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice' }); let canAdminister = true, updates = 0; // NEW
    f.window.trellisGardenCommunities = { list: async () => ({ communities: [{ id: 'c', name: 'Growers', administrators: ['alice'], memberIds: ['alice'], canAdminister, gardens: [] }] }), listRequests: async () => ({ requests: [] }), update: async () => { updates++; }, setAdministrators: async () => {} }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; browseCommunity(state, 'c'); [...state.communitiesRows.querySelectorAll('button')].find(button => button.textContent === 'Manage community').click(); const form = state.activeLibraryDetail.querySelector('form'); // NEW
    canAdminister = false; state.projectLoadHeaders.communities.reload.click(); await tick(); assert.equal(form.isConnected, false); assert.equal(state.activeLibraryDetail, null); form.dispatchEvent(new f.window.Event('submit', { cancelable: true })); await tick(); assert.equal(updates, 0); // NEW
}); // NEW

test('project action menus update download-dependent operations after an explicit refresh', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice' }); let available = false; f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'remote', name: 'Remote plot', source: 'library', shared: true, available }] }); // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome, panel = projectActions(state, 'remote'), duplicate = () => [...panel.querySelectorAll('button')].find(button => button.textContent === 'Duplicate'); assert.equal(duplicate().disabled, true); // NEW
    available = true; state.projectLoadHeaders.shared.reload.click(); await tick(); assert.equal(state.activeLibraryDetail, null); assert.equal([...state.allRows.querySelectorAll('button')].find(button => button.textContent === 'Duplicate').disabled, false); assert.match(state.allRows.textContent, /Downloaded/); // NEW
}); // NEW

test('restoring the last trashed project replaces the loading placeholder with the empty state', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice' }); let restored = false; const project = { diagramId: 'restored', name: 'Restored plot', source: 'library', userCount: 1, available: true }; // NEW
    f.window.trellisGardenLibrary.list = async () => ({ gardens: restored ? [project] : [] }); f.window.trellisGardenLibrary.listTrash = async () => ({ gardens: restored ? [] : [{ ...project, trashId: 'last-trash' }] }); f.window.trellisGardenLibrary.restore = async () => { restored = true; return { ok: true }; }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; state.setProjectView('trash'); state.trashRows.querySelector('[data-project-focus="last-trash:restore"]').click(); await tick(); await tick(); // NEW
    assert.equal(state.sectionLoads.trash.loading, false); assert.match(state.trashRows.textContent, /Trash is empty/); assert.doesNotMatch(state.trashRows.textContent, /Loading Trash/); assert.match(state.allRows.textContent, /Restored plot/); // NEW
}); // NEW

test('community discovery stays disabled until configured and uses the existing browser handoff', async () => { // NEW
    for (const url of [undefined, null, 'https://directory.example/communities']) { // NEW
        const f = fixture(), launches = []; f.window.trellisApp = { getInfo: async () => ({ communityDirectoryUrl: url }) }; f.window.electron = { request(payload, success) { launches.push(payload); success(true); } }; // NEW
        f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome, control = state.projectsRoot.querySelector('.trellis-library-directory'); assert.equal(control.disabled, !url); assert.equal(state.projectsRoot.querySelector('.trellis-library-coming-soon').hidden, !!url); control.click(); await tick(); // NEW
        assert.equal(launches.length, url ? 1 : 0); if (url) { assert.equal(launches[0].action, 'openExternal'); assert.equal(launches[0].url, url); f.window.electron.request = (_payload, _success, failure) => failure('Browser unavailable'); control.click(); await tick(); assert.match(state.projectsStatus.textContent, /Could not open.*Browser unavailable/); } // NEW
    } // NEW
}); // NEW

function homeClock(f) { // NEW
    let now = 1000, next = 0; const timers = new Map(); f.window.Date.now = () => now; // NEW
    f.window.setTimeout = (action, delay = 0) => { timers.set(++next, { action, at: now + delay }); return next; }; f.window.clearTimeout = id => timers.delete(id); // NEW
    return { timers, async advance(milliseconds) { now += milliseconds; const due = [...timers].filter(([, timer]) => timer.at <= now); for (const [id, timer] of due) { timers.delete(id); timer.action(); } await tick(); } }; // NEW
} // NEW

/** Legacy interaction checks explicitly reload both project sections. */ // CHANGE
function reloadProjects(state) { state.projectLoadHeaders.shared.reload.click(); state.projectLoadHeaders.private.reload.click(); } // CHANGE

const snapshotKey = identity => 'trellis.gardenProjects.snapshot.v1.' + identity; // NEW
const removedNotice = (fields = {}) => ({ entityType: 'garden', entityId: 'g', lossId: 'loss-1', cycle: 1, display: { name: 'Cached garden', classification: 'shared', communityId: 'c', communityName: 'Cached community', distanceKm: 10 }, dismissed: false, restored: false, request: null, canRequest: true, requestCommunityId: 'c', ...fields }); // NEW

test('confirmed removals retain red accessible labels and restricted controls in their original community', async () => { // NEW
    const f = await persistedLibraryFixture(), state = f.ui.__trellisGardenHome; // NEW
    f.window.trellisJournal = { read: async () => ({ cover: null }) };
    f.window.TrellisJournal = { show: () => assert.fail('Removed gardens cannot open journals') };
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [], accessRemovedDiagramIds: ['g'], accessNotices: [removedNotice()] }); // NEW
    f.window.trellisGardenCommunities.list = async () => ({ communities: [{ id: 'c', name: 'Cached community', gardens: [{ diagramId: 'g', name: 'Cached garden', joined: false, people: { userCount: 900, onlineCount: 900 } }] }], accessNotices: [removedNotice()] }); // NEW
    state.projectLoadHeaders.communities.reload.click(); await tick(); // NEW
    const row = state.communitiesRows.querySelector('[data-access-loss="loss-1"]'), indicator = row.querySelector('[data-project-refresh-state="access-removed"]'); // NEW
    assert.ok(row.closest('[data-project-details="community:c:joined"]')); assert.equal(indicator.textContent, 'Access removed'); assert.equal(indicator.querySelector('.trellis-project-refresh-dot').getAttribute('aria-hidden'), 'true'); // NEW
    assert.deepEqual([...row.querySelectorAll('button')].map(control => control.textContent), ['Request access', 'Remove from library']); assert.equal(row.querySelector('.trellis-project-menu'), null); // NEW
    assert.equal(state.communitiesRows.querySelectorAll('[data-access-loss]').length, 1); assert.doesNotMatch(state.communitiesRows.textContent, /900/); assert.match(state.projectSectionCounts.communities.textContent, /1 access removed/); // NEW
    const before = row; state.projectLoadHeaders.communities.reload.click(); await tick(); assert.equal(state.communitiesRows.querySelector('[data-access-loss]'), before); assert.equal(indicator.textContent, 'Access removed'); // NEW
    state.searchControl.value = 'unmatched'; state.searchControl.dispatchEvent(new f.window.Event('input')); assert.equal(state.communitiesRows.querySelector('[data-access-loss]'), null); assert.equal(state.searchControl.value, 'unmatched'); // CHANGE // NEW
    state.searchControl.value = 'Cached'; state.searchControl.dispatchEvent(new f.window.Event('input')); assert.ok(state.projectsRoot.querySelector('[data-access-loss]')); // NEW
}); // NEW

test('single-use recovery uses the existing role and note form, persists request status, and stays red after approval', async () => { // NEW
    const f = await persistedLibraryFixture(), state = f.ui.__trellisGardenHome; let submitted; // NEW
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [], accessRemovedDiagramIds: ['g'], accessNotices: [removedNotice()] }); // NEW
    f.window.trellisGardenCommunities.list = async () => ({ communities: [], accessNotices: [removedNotice()] }); // NEW
    f.window.trellisGardenCommunities.requestAccess = async input => { submitted = input; return { ok: true, id: 'request-1', status: 'queued' }; }; // NEW
    f.window.trellisGardenCommunities.listRequests = async () => ({ requests: [] }); // NEW
    state.projectLoadHeaders.communities.reload.click(); await tick(); [...state.projectsRoot.querySelector('[data-access-loss]').querySelectorAll('button')].find(b => b.textContent === 'Request access').click(); // NEW
    const form = state.actionPanel.querySelector('form') || state.actionPanel; const role = form.querySelector('select[aria-label="Access role"]'); assert.ok(role); role.value = 'visitor'; const note = form.querySelector('input,textarea'); note.value = 'Please restore read access'; // NEW
    form.querySelector('button[type="submit"]').click(); await tick(); // NEW
    assert.equal(submitted.lossId, 'loss-1'); assert.equal(submitted.communityId, 'c'); assert.equal(submitted.preset, 'visitor'); assert.equal(submitted.note, 'Please restore read access'); // NEW
    assert.match(state.projectsRoot.querySelector('[data-access-loss]').textContent, /Access request queued/); assert.equal([...state.projectsRoot.querySelector('[data-access-loss]').querySelectorAll('button')].some(b => b.textContent === 'Request access'), false); // NEW
    const raw = JSON.parse(f.window.localStorage.getItem(snapshotKey('alice'))); assert.equal(raw.accessNotices[0].request.id, 'request-1'); // NEW
    f.window.trellisGardenCommunities.listRequests = async () => ({ requests: [{ id: 'request-1', diagramId: 'g', requesterIdentityId: 'alice', status: 'approved' }] }); state.projectLoadHeaders.requests.reload.click(); await tick(); // NEW
    assert.equal(state.projectsRoot.querySelector('[data-project-refresh-state="access-removed"]').textContent, 'Access removed'); assert.match(state.projectsRoot.querySelector('[data-access-loss]').textContent, /Access request approved/); // NEW
}); // NEW

test('synchronized dismissal suppresses discovery and late responses, while a subsequent cycle remains visible', async () => { // NEW
    const f = await persistedLibraryFixture(), state = f.ui.__trellisGardenHome; let dismissed; // NEW
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [], accessNotices: [removedNotice()] }); // NEW
    f.window.trellisGardenCommunities.list = async () => ({ communities: [{ id: 'c', name: 'Cached community', gardens: [{ diagramId: 'g', name: 'Cached garden', joined: false }] }], accessNotices: [removedNotice()] }); // NEW
    f.window.trellisGardenLibrary.dismissAccessNotice = async input => { dismissed = input; return { ok: true, dismissedLossIds: ['loss-1'] }; }; // NEW
    state.projectLoadHeaders.communities.reload.click(); await tick(); [...state.projectsRoot.querySelector('[data-access-loss]').querySelectorAll('button')].find(b => b.textContent === 'Remove from library').click(); await tick(); // NEW
    assert.equal(dismissed.lossId, 'loss-1'); assert.equal(dismissed.entityType, 'garden'); assert.equal(state.projectsRoot.querySelector('[data-access-loss]'), null); assert.equal(state.communitiesRows.textContent.includes('Cached garden'), false); // NEW
    state.projectLoadHeaders.communities.reload.click(); await tick(); assert.equal(state.communitiesRows.textContent.includes('Cached garden'), false); // NEW
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [], accessNotices: [removedNotice({ lossId: 'loss-2', cycle: 2, canRequest: false })] }); f.window.trellisGardenCommunities.list = async () => ({ communities: [], accessNotices: [removedNotice({ lossId: 'loss-2', cycle: 2, canRequest: false })] }); // NEW
    state.projectLoadHeaders.communities.reload.click(); await tick(); assert.ok(state.projectsRoot.querySelector('[data-access-loss="loss-2"]')); assert.match(state.projectsRoot.querySelector('[data-access-loss]').textContent, /New invitation required/); // NEW
}); // NEW

test('red communities retain revoked gardens and remove all management controls, with restoration fenced against stale loss responses', async () => { // NEW
    const f = await persistedLibraryFixture(), state = f.ui.__trellisGardenHome, group = removedNotice({ entityType: 'community', entityId: 'c', lossId: 'community-loss', display: { name: 'Cached community', gardenIds: ['g'] } }); // NEW
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [], accessNotices: [removedNotice({ canRequest: false })] }); f.window.trellisGardenCommunities.list = async () => ({ communities: [], accessNotices: [group, removedNotice({ canRequest: false })] }); // NEW
    state.projectLoadHeaders.communities.reload.click(); await tick(); const community = state.communitiesRows.querySelector('[data-community-id="c"]'); // NEW
    assert.ok(community.querySelector('[data-access-loss]')); assert.equal(community.querySelectorAll('[data-project-refresh-state="access-removed"]').length, 2); assert.equal([...community.querySelectorAll('button')].some(b => /Add garden|Manage|Request access|backup/i.test(b.textContent)), false); // NEW
    f.window.trellisGardenLibrary.dismissAccessNotice = async () => ({ ok: true, dismissedLossIds: ['community-loss', 'loss-1'] }); [...community.querySelectorAll(':scope > button')].find(b => b.textContent === 'Remove from library').click(); await tick(); assert.equal(state.communitiesRows.querySelector('[data-community-id="c"]'), null); // NEW
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [], accessNotices: [removedNotice({ restored: true })] }); f.window.trellisGardenCommunities.list = async () => ({ communities: [{ id: 'c', name: 'Cached community', gardens: [{ diagramId: 'g', name: 'Cached garden', joined: true }] }], accessNotices: [{ ...group, restored: true }, removedNotice({ restored: true })] }); // CHANGE
    state.projectLoadHeaders.communities.reload.click(); await tick(); assert.equal(state.projectsRoot.querySelector('[data-access-loss]'), null); assert.equal(state.projectsRoot.querySelector('[data-project-focus="g:open"]').textContent, 'Download & open'); assert.equal(state.libraryProjects.length, 0); // CHANGE: public verified restoration remains usable while the managed replica is still loading.
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [], accessRemovedDiagramIds: ['g'], accessNotices: [removedNotice()] }); f.window.trellisGardenCommunities.list = async () => ({ communities: [], accessNotices: [group, removedNotice()] }); state.projectLoadHeaders.communities.reload.click(); await tick(); assert.equal(state.projectsRoot.querySelector('[data-access-loss]'), null); assert.ok(state.projectsRoot.querySelector('[data-project-focus="g:open"]')); // CHANGE: an older loss response cannot erase a verified restoration.
}); // NEW

test('red cached entries remain visible offline without a distance filter', async () => { // NEW
    const seed = await persistedLibraryFixture(), saved = JSON.parse(seed.raw); saved.accessNotices = [removedNotice({ canRequest: false })]; const f = fixture(); f.setSession(seed.session); f.window.localStorage.setItem(snapshotKey('alice'), JSON.stringify(saved)); // NEW
    f.window.trellisGardenLibrary.list = () => new Promise(() => {}); f.window.trellisGardenCommunities = { list: () => new Promise(() => {}), listRequests: () => new Promise(() => {}) }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; assert.ok(state.projectsRoot.querySelector('[data-access-loss]')); assert.equal(state.projectsRoot.querySelector('[data-project-refresh-state="access-removed"]').textContent, 'Access removed'); // CHANGE
    await tick(); state.referenceCity = { cityId: 'home' }; state.maxDistanceKm = 5; state.searchControl.dispatchEvent(new f.window.Event('input')); assert.ok(state.projectsRoot.querySelector('[data-access-loss]')); // CHANGE: geographic grouping never hides a retained entry. // NEW
    state.maxDistanceKm = 20; state.searchControl.dispatchEvent(new f.window.Event('input')); assert.ok(state.projectsRoot.querySelector('[data-access-loss]')); assert.equal(state.projectsRoot.querySelector('[data-access-loss] [data-project-focus="g:open"]'), null); // NEW
}); // NEW
/** Seed storage through a successful production publication, then reuse it in a separate renderer. */ // NEW
async function persistedLibraryFixture() { // NEW
    const f = fixture(), session = { identityId: 'alice', generation: 1, username: 'Alice' }; f.setSession(session); // NEW
    const project = { diagramId: 'g', path: '/old.drawio', name: 'Cached garden', source: 'library', classification: 'shared', available: true, people: { userCount: 2, onlineCount: 2, memberKeys: ['live-token'], onlineMemberKeys: ['live-token'], membershipComplete: true, presenceComplete: true }, summary: { members: [{ secret: 'private-roster' }] }, secret: 'never-persist' }; // NEW
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [project] }); // NEW
    f.window.trellisGardenLibrary.listLocal = async () => ({ gardens: [{ path: '/local.drawio', name: 'Cached local', source: 'local', available: true }], folder: '/' }); // NEW
    f.window.trellisGardenCommunities = { list: async () => ({ communities: [{ id: 'c', name: 'Cached community', gardens: [{ diagramId: 'g', name: project.name, joined: true }] }] }), listRequests: async () => ({ requests: [] }) }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); // NEW
    browseCommunity(f.ui.__trellisGardenHome, 'c'); return { ...f, session, project, raw: f.window.localStorage.getItem(snapshotKey('alice')) }; // NEW
} // NEW

test('garden refresh dots and standalone loading follow their sources independently, including folded discovery rows', async () => { // NEW
    const f = await persistedLibraryFixture(), state = f.ui.__trellisGardenHome, managed = state.libraryProjects.slice(), communities = state.communities.slice(), local = state.localProjects.slice(); // NEW
    let finishLibrary, finishCommunity, finishLocal; f.window.trellisGardenLibrary.list = () => new Promise(resolve => { finishLibrary = resolve; }); f.window.trellisGardenCommunities.list = () => new Promise(resolve => { finishCommunity = resolve; }); f.window.trellisGardenLibrary.listLocal = () => new Promise(resolve => { finishLocal = resolve; }); // NEW
    f.ui.hideDialog(); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); // NEW
    const indicator = key => state.projectsRoot.querySelector('[data-project-refresh="' + key + '"]'); // NEW
    for (const key of ['community:c', 'project:g']) { assert.equal(indicator(key).dataset.projectRefreshState, 'checking'); assert.equal(indicator(key).textContent, 'Checking…'); } // NEW
    finishCommunity({ communities: [{ ...communities[0], gardens: [...communities[0].gardens, { diagramId: 'discovered', name: 'Discovery only', joined: false }] }] }); await tick(); // NEW
    assert.equal(indicator('community:c').textContent, 'Updated'); assert.equal(indicator('discovery:c:discovered').textContent, 'Updated'); assert.equal(indicator('project:g').textContent, 'Checking…'); // NEW
    const group = state.communitiesRows.querySelector('.trellis-project-group'); group.open = false; assert.ok(state.communitiesRows.querySelector('[data-project-refresh="community:c"]')); // NEW
    finishLibrary({ gardens: managed }); await tick(); assert.equal(indicator('project:g').textContent, 'Updated'); assert.equal(state.localRows.querySelector('[data-project-refresh]'), null); assert.equal(state.sectionLoads.local.loading, true); assert.equal(state.sectionLoads.private.loading, false); // NEW
    finishLocal({ gardens: local, folder: '/' }); await tick(); assert.equal(state.sectionLoads.local.loading, false); assert.match(state.localRows.textContent, /local.drawio/); // NEW
    for (const node of state.projectsRoot.querySelectorAll('.trellis-project-refresh-dot')) { assert.equal(node.getAttribute('aria-hidden'), 'true'); assert.equal(node.hasAttribute('tabindex'), false); } // NEW
    assert.equal(state.trashRows.querySelector('[data-project-refresh]'), null); assert.equal(state.communityRequestRows.querySelector('[data-project-refresh]'), null); assert.doesNotMatch(f.window.localStorage.getItem(snapshotKey('alice')), /rowRefresh|refreshSequence|refreshResults/); // NEW
}); // NEW

test('dot-only status transitions preserve unchanged rows, menus, focus and scroll, and section reloads leave unrelated rows green', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice', generation: 1 }); // NEW
    const gardens = [{ diagramId: 'shared', name: 'Shared', source: 'library', classification: 'shared', available: true }, { diagramId: 'private', name: 'Private', source: 'library', available: true }]; // NEW
    f.window.trellisGardenLibrary.list = async () => ({ gardens }); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; // NEW
    state.setProjectView('shared'); const row = projectActions(state, 'shared'), indicator = row.querySelector('[data-project-refresh]'), open = row.querySelector('[data-project-focus="shared:open"]'), menu = row.querySelector('details'); // NEW
    let finish; f.window.trellisGardenLibrary.list = () => new Promise(resolve => { finish = resolve; }); state.projectLoadHeaders.shared.reload.click(); await tick(); // NEW
    menu.open = true; menu.querySelector('summary').focus(); state.projectsBody.scrollTop = 75; assert.equal(indicator.textContent, 'Checking…'); assert.equal(state.privateRows.querySelector('[data-project-refresh]').textContent, 'Updated'); // NEW
    finish({ gardens }); await tick(); assert.equal(state.sharedRows.querySelector('.trellis-home-garden'), row); assert.equal(row.querySelector('[data-project-refresh]'), indicator); assert.equal(indicator.textContent, 'Updated'); assert.equal(f.window.document.activeElement, menu.querySelector('summary')); assert.equal(menu.open, true); assert.equal(state.projectsBody.scrollTop, 75); // NEW
    f.window.trellisGardenLibrary.list = async () => { throw new Error('Offline'); }; state.projectLoadHeaders.shared.reload.click(); await tick(); assert.equal(indicator.dataset.projectRefreshState, 'last-known'); assert.equal(indicator.textContent, 'Last-known'); assert.equal(state.sharedRows.querySelector('.trellis-home-garden'), row); // NEW
}); // NEW

test('individual metadata failures stay yellow without blocking updated neighbors or ordinary not-downloaded records', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice', generation: 1 }); // NEW
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'good', name: 'Current', source: 'library', available: true }, { diagramId: 'bad', name: 'Unreadable metadata', source: 'library', metadataError: 'Read failed', available: true }, { diagramId: 'remote', name: 'Remote', source: 'library', available: false, metadataStale: true }] }); // NEW
    f.window.trellisGardenLibrary.listLocal = async () => ({ gardens: [{ name: 'Bad local', path: '/bad.drawio', source: 'local', available: false, reason: 'Invalid XML' }] }); // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const root = f.ui.__trellisGardenHome.projectsRoot; // NEW
    assert.equal(root.querySelector('[data-project-refresh="project:good"]').dataset.projectRefreshState, 'updated'); assert.equal(root.querySelector('[data-project-refresh="project:bad"]').dataset.projectRefreshState, 'last-known'); assert.equal(root.querySelector('[data-project-refresh="local:/bad.drawio"]'), null); assert.match(f.ui.__trellisGardenHome.localRows.textContent, /Invalid XML/); // NEW
    assert.equal(root.querySelector('[data-project-refresh="project:remote"]').dataset.projectRefreshState, 'updated'); assert.match(root.textContent, /Last-known project details/); assert.match(root.textContent, /Read failed/); // NEW
}); // NEW

test('a local-folder refresh cannot mark retained managed rows green before their source has loaded', async () => { // NEW
    const f = await persistedLibraryFixture(), state = f.ui.__trellisGardenHome; let reads = 0; // NEW
    f.window.trellisIdentity.getSession = () => new Promise(() => {}); f.window.trellisIdentity.list = () => new Promise(() => {}); f.window.trellisGardenLibrary.list = async () => { reads++; return { gardens: [] }; }; f.window.trellisGardenLibrary.selectLocalFolder = async () => ({ ok: true }); // NEW
    f.ui.hideDialog(); f.window.TrellisGardenHome.showProjects(f.ui); [...state.projectsRoot.querySelectorAll('button')].find(button => button.textContent === 'Change folder…').click(); await tick(); // NEW
    assert.equal(reads, 0); assert.equal(state.projectsRoot.querySelector('[data-project-refresh="project:g"]').textContent, 'Checking…'); assert.equal(state.sectionLoads.local.loading, false); assert.equal(state.localRows.querySelector('[data-project-refresh]'), null); // NEW
}); // NEW

test('a discovery placeholder becomes last-known when its project source completes even if access requests remain pending', async () => { // NEW
    const f = await persistedLibraryFixture(), state = f.ui.__trellisGardenHome; f.window.trellisGardenLibrary.list = async () => ({ gardens: [] }); f.window.trellisGardenCommunities.listRequests = () => new Promise(() => {}); // NEW
    f.ui.hideDialog(); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); // NEW
    assert.equal(state.sectionLoads.requests.loading, true); assert.equal(state.projectsRoot.querySelector('[data-project-refresh="community:c"]').textContent, 'Updated'); assert.equal(state.projectsRoot.querySelector('[data-project-refresh="project:g"]').textContent, 'Last-known'); // NEW
}); // NEW

test('restored and revisited dots reset to checking, failures retain yellow labels and empty success removes obsolete indicators', async () => { // NEW
    const seed = await persistedLibraryFixture(), f = fixture(); f.setSession(seed.session); f.window.localStorage.setItem(snapshotKey('alice'), seed.raw); // NEW
    let finish; f.window.trellisGardenLibrary.list = () => new Promise(resolve => { finish = resolve; }); f.window.trellisGardenCommunities = { list: async () => ({ communities: [] }), listRequests: async () => ({ requests: [] }) }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; assert.equal(state.projectsRoot.querySelector('[data-project-refresh="project:g"]').textContent, 'Checking…'); // NEW
    finish({ gardens: [seed.project] }); await tick(); assert.equal(state.projectsRoot.querySelector('[data-project-refresh="project:g"]').textContent, 'Updated'); // NEW
    f.ui.hideDialog(); f.window.TrellisGardenHome.showProjects(f.ui); assert.equal(state.projectsRoot.querySelector('[data-project-refresh="project:g"]').textContent, 'Checking…'); await tick(); // NEW
    finish({ gardens: [], errors: ['Unavailable catalog'] }); await tick(); assert.equal(state.projectsRoot.querySelector('[data-project-refresh="project:g"]').textContent, 'Last-known'); // NEW
    state.projectLoadHeaders.shared.reload.click(); await tick(); finish({ gardens: [] }); await tick(); assert.equal(state.projectsRoot.querySelector('[data-project-refresh="project:g"]'), null); // NEW
}); // NEW

test('persisted communities and projects display before identity listing and open before live library loading finishes', async () => { // NEW
    const seed = await persistedLibraryFixture(); assert.ok(seed.raw); assert.doesNotMatch(seed.raw, /live-token|private-roster|never-persist|communityRequests|trashedProjects/); // NEW
    const f = fixture(), saved = JSON.parse(seed.raw); delete saved.updatedAt; f.setSession(seed.session); f.window.localStorage.setItem(snapshotKey('alice'), JSON.stringify(saved)); // NEW: a local action can persist rows before any complete section timestamp exists.
    let finishLibrary, finishIdentities, finishCommunity, selected; // NEW
    f.window.trellisIdentity.list = () => new Promise(resolve => { finishIdentities = resolve; }); // NEW
    f.window.trellisGardenLibrary.list = () => new Promise(resolve => { finishLibrary = resolve; }); // NEW
    f.window.trellisGardenLibrary.listLocal = () => new Promise(() => {}); // NEW
    f.window.trellisGardenCommunities = { list: () => new Promise(resolve => { finishCommunity = resolve; }), listRequests: async () => ({ requests: [] }) }; // NEW
    f.window.trellisGardenLibrary.prepareOpen = async input => { selected = input; return { ok: true, diagramId: 'g', path: '/renamed.drawio', managed: true }; }; // NEW
    f.ui.readGraphFile = (success, _error, filename) => { assert.equal(filename, '/renamed.drawio'); success({ path: filename }, '<mxGraphModel><root/></mxGraphModel>', {}, 'Renamed'); }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; // NEW
    browseCommunity(state, 'c'); assert.match(state.communitiesRows.textContent, /Cached community/); assert.match(state.communitiesRows.textContent, /Cached garden/); assert.match(state.localRows.textContent, /local.drawio/); assert.match(state.communitiesRows.textContent, /online unknown/); // NEW
    assert.match(state.projectLoadHeaders.communities.status.textContent, /Last-known list · Updating/); assert.equal(state.communityRequests.length, 0); assert.equal(state.trashedProjects.length, 0); // NEW
    state.projectsRoot.querySelector('[data-project-focus="g:open"]').click(); await tick(); // NEW
    assert.equal(selected.diagramId, 'g'); assert.equal(selected.path, '/old.drawio'); assert.equal(f.ui.getCurrentFile().fileObject.path, '/renamed.drawio'); assert.equal(state.sectionLoads.shared.loading, true); // NEW
    finishLibrary({ gardens: [] }); finishCommunity({ communities: [] }); finishIdentities({ identities: [], session: seed.session }); await tick(); // NEW
    assert.ok(f.ui.getCurrentFile()); assert.equal(state.libraryProjects.length, 0); // NEW: omission alone never forces the active document to close.
}); // NEW

test('failed refreshes retain arbitrarily old cached rows and timestamps, while storage failures fall back to memory', async () => { // NEW
    const seed = await persistedLibraryFixture(), saved = JSON.parse(seed.raw); saved.updatedAt = { communities: 1, shared: 1, private: 1 }; // NEW
    const f = fixture(); f.setSession(seed.session); f.window.localStorage.setItem(snapshotKey('alice'), JSON.stringify(saved)); // NEW
    const fail = async () => { throw new Error('Offline'); }; f.window.trellisGardenLibrary.list = fail; f.window.trellisGardenLibrary.listLocal = fail; f.window.trellisGardenCommunities = { list: fail, listRequests: async () => ({ requests: [] }) }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; // NEW
    browseCommunity(state, 'c'); assert.match(state.communitiesRows.textContent, /Cached garden/); assert.match(state.localRows.textContent, /local.drawio/); assert.equal(state.sectionLoads.shared.updatedAt, 1); assert.match(state.projectLoadHeaders.shared.status.textContent, /Last-known list.*Offline/); // NEW
    Object.defineProperty(f.window, 'localStorage', { value: { getItem() { throw new Error('Blocked'); }, setItem() { throw new Error('Quota'); } } }); // NEW
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ ...seed.project, diagramId: 'fresh', classification: 'private', name: 'Fresh in memory' }] }); reloadProjects(state); await tick(); assert.ok(state.libraryProjects.some(project => project.name === 'Fresh in memory')); // NEW
}); // NEW

test('corrupt, unsupported and cross-identity caches are ignored and logout hides persisted identity rows', async () => { // NEW
    const seed = await persistedLibraryFixture(); // NEW
    for (const raw of ['{', JSON.stringify({ ...JSON.parse(seed.raw), version: 99 }), JSON.stringify({ ...JSON.parse(seed.raw), scope: 'bob' }), JSON.stringify({ ...JSON.parse(seed.raw), libraryProjects: [null] })]) { // NEW
        const f = fixture(); f.setSession(seed.session); f.window.localStorage.setItem(snapshotKey('alice'), raw); f.window.trellisGardenLibrary.list = () => new Promise(() => {}); // NEW
        f.window.TrellisGardenHome.showProjects(f.ui); await tick(); assert.doesNotMatch(f.ui.__trellisGardenHome.projectsRoot.textContent, /Cached garden/); // NEW
    } // NEW
    const f = fixture(); f.window.localStorage.setItem(snapshotKey('alice'), seed.raw); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; assert.doesNotMatch(state.projectsRoot.textContent, /Cached garden/); // NEW
    f.setSession(seed.session); f.window.trellisGardenLibrary.list = () => new Promise(() => {}); await f.emitStatus({ session: seed.session }); await tick(); assert.equal(state.libraryProjects[0].name, 'Cached garden'); // NEW
    f.setSession(null); await f.emitStatus({ session: null }); await tick(); assert.doesNotMatch(state.projectsRoot.textContent, /Cached garden/); assert.ok(f.window.localStorage.getItem(snapshotKey('alice'))); // NEW
}); // NEW

test('revoked cached selection reports access removal without reading a file or replacing the current document', async () => { // NEW
    const f = await persistedLibraryFixture(), state = f.ui.__trellisGardenHome, current = { isModified: () => false }; f.setCurrent(current); // NEW
    let reads = 0; f.ui.readGraphFile = () => { reads++; }; f.window.trellisGardenLibrary.prepareOpen = async () => ({ ok: false, code: 'PROJECT_ACCESS_REMOVED', diagramId: 'g' }); // NEW
    const opened = await f.window.TrellisGardenHome.openPath(f.ui, '/old.drawio', { diagramId: 'g' }); // NEW
    assert.equal(opened, false); assert.equal(reads, 0); assert.equal(f.ui.getCurrentFile(), current); assert.match(state.projectsStatus.textContent, /access.*removed/); assert.equal(state.libraryProjects.length, 0); // NEW
    assert.equal(state.communities[0].gardens[0].joined, false); assert.equal(JSON.parse(f.window.localStorage.getItem(snapshotKey('alice'))).libraryProjects.length, 0); // NEW
}); // NEW

test('late confirmed revocation discards unsaved work and returns once, while stale community data cannot restore access', async () => { // NEW
    const f = await persistedLibraryFixture(), state = f.ui.__trellisGardenHome; let finishLibrary, finishCommunity, saves = 0, prompts = 0, closes = 0; // NEW
    f.window.trellisGardenLibrary.list = () => new Promise(resolve => { finishLibrary = resolve; }); f.window.trellisGardenCommunities.list = () => new Promise(resolve => { finishCommunity = resolve; }); // NEW
    f.ui.hideDialog(); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); // NEW
    f.window.trellisGardenLibrary.prepareOpen = async () => ({ ok: true, diagramId: 'g', path: '/old.drawio' }); // NEW
    f.ui.readGraphFile = success => success({ path: '/old.drawio' }, '<mxGraphModel><root/></mxGraphModel>', {}, 'Garden'); // NEW
    assert.equal(await f.window.TrellisGardenHome.openPath(f.ui, '/old.drawio', { diagramId: 'g' }), true); const opened = f.ui.getCurrentFile(); // NEW
    opened.isModified = () => true; opened.save = () => { saves++; }; f.ui.confirm = () => { prompts++; }; // NEW
    const load = f.ui.fileLoaded; f.ui.fileLoaded = (next, ...args) => { if (!next) closes++; return load(next, ...args); }; // NEW
    finishLibrary({ gardens: [], accessRemovedDiagramIds: ['g'] }); await tick(); // NEW
    assert.equal(f.ui.getCurrentFile(), null); assert.equal(saves, 0); assert.equal(prompts, 0); assert.equal(closes, 1); assert.ok(state.projectsRoot.isConnected); assert.match(state.projectsStatus.textContent, /access.*removed/); // NEW
    finishCommunity({ communities: [{ id: 'c', name: 'Community', gardens: [{ diagramId: 'g', name: 'Cached garden', joined: true, canAdminister: true }] }] }); await tick(); // NEW
    assert.equal(state.libraryProjects.length, 0); assert.equal(state.communities[0].gardens[0].joined, false); assert.equal(state.communities[0].gardens[0].canAdminister, false); // NEW
    f.window.dispatchEvent(new f.window.CustomEvent('trellisSharingStatusChanged', { detail: { file: opened, status: { diagramPath: '/old.drawio', revoked: true } } })); await tick(); assert.equal(closes, 1); // NEW
}); // NEW

test('sharing notifications affect only the current document and identity generation, and offline status never discards work', async () => { // NEW
    const f = await persistedLibraryFixture(), state = f.ui.__trellisGardenHome; // NEW
    const current = { fileObject: { path: '/old.drawio' }, __trellisLibraryProject: { diagramId: 'g', login: 'alice:1' }, isModified: () => true }; f.setCurrent(current); // NEW
    const notify = (file, status) => f.window.dispatchEvent(new f.window.CustomEvent('trellisSharingStatusChanged', { detail: { file, status: { diagramPath: '/old.drawio', ...status } } })); // NEW
    notify(current, { state: 'unavailable' }); notify({}, { revoked: true }); await tick(); assert.equal(f.ui.getCurrentFile(), current); // NEW
    current.__trellisLibraryProject.login = 'alice:0'; notify(current, { revoked: true }); await tick(); assert.equal(f.ui.getCurrentFile(), current); // NEW
    current.__trellisLibraryProject.login = 'alice:1'; notify(current, { revoked: true }); await tick(); assert.equal(f.ui.getCurrentFile(), null); assert.match(state.projectsStatus.textContent, /access.*removed/); // NEW
}); // NEW

test('every visit refreshes grouped project paths and availability before community loading finishes', async () => { // NEW
    const f = await persistedLibraryFixture(), state = f.ui.__trellisGardenHome; // NEW
    f.window.trellisGardenCommunities.list = () => new Promise(() => {}); f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ ...f.project, path: '/current.drawio', available: false }] }); // NEW
    f.ui.hideDialog(); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); // NEW
    assert.equal(state.libraryProjects[0].path, '/current.drawio'); assert.equal(state.libraryProjects[0].available, false); assert.equal(state.projectsRoot.querySelector('[data-project-focus="g:open"]').textContent, 'Download & open'); // NEW
    assert.equal(state.sectionLoads.communities.loading, true); assert.equal(JSON.parse(f.window.localStorage.getItem(snapshotKey('alice'))).libraryProjects[0].path, '/current.drawio'); // NEW
}); // NEW

test('signed-out standalone projects survive restart and blocked storage still permits fresh browsing', async () => { // NEW
    const seed = fixture(); seed.window.trellisGardenLibrary.listLocal = async () => ({ gardens: [{ name: 'Standalone cached', source: 'local', path: '/standalone.drawio', available: true }], folder: '/' }); // NEW
    seed.window.TrellisGardenHome.showProjects(seed.ui); await tick(); const raw = seed.window.localStorage.getItem(snapshotKey('signed-out')); // NEW
    const f = fixture(); f.window.localStorage.setItem(snapshotKey('signed-out'), raw); f.window.trellisGardenLibrary.listLocal = () => new Promise(() => {}); // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); assert.match(f.ui.__trellisGardenHome.localRows.textContent, /standalone.drawio/); await tick(); // NEW
    const blocked = fixture(); Object.defineProperty(blocked.window, 'localStorage', { value: { getItem() { throw new Error('Blocked'); }, setItem() { throw new Error('Quota'); } } }); // NEW
    blocked.window.trellisGardenLibrary.listLocal = seed.window.trellisGardenLibrary.listLocal; blocked.window.TrellisGardenHome.showProjects(blocked.ui); await tick(); assert.match(blocked.ui.__trellisGardenHome.localRows.textContent, /standalone.drawio/); // NEW
}); // NEW

for (const count of [0, 1, 10, 11, 50, 51]) test('snapshot of ' + count + ' gardens refreshes once per visit and makes no requests on idle, status or tabs', async () => { // CHANGE
    const f = fixture(), clock = homeClock(f); f.setSession({ identityId: 'alice', generation: 1, username: 'Alice' }); let calls = 0, local = 0, cities = 0; // CHANGE
    f.window.trellisGardenLibrary.list = async () => { calls++; return { gardens: Array.from({ length: count }, (_, index) => ({ diagramId: 'g' + index, name: 'Garden ' + index, classification: 'private' })) }; }; // CHANGE
    f.window.trellisGardenLibrary.listLocal = async () => { local++; return { gardens: [], folder: '/local' }; }; f.window.trellisGardenLibrary.cities = async () => { cities++; return { cities: [] }; }; // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; assert.equal(calls, 1); // CHANGE
    await clock.advance(300000); await f.emitStatus({ session: await f.window.trellisIdentity.getSession() }); state.setProjectView('trash'); state.setProjectView('active'); assert.equal(calls, 1); f.ui.hideDialog(); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); // CHANGE
    assert.equal(calls, 2); assert.equal(local, 2); assert.equal(cities, 0); // CHANGE: sorting reads the signed origin, not a full catalog. assert.equal(clock.timers.size, 0); // CHANGE
}); // CHANGE

test('sections load independently, suppress repeat clicks, retain failed rows and timestamp, and retry explicitly', async () => { // CHANGE
    const f = fixture(), clock = homeClock(f); f.setSession({ identityId: 'alice', generation: 1, username: 'Alice' }); let releaseCommunity, releaseRequests, calls = 0, fail = false, releaseLibrary; // CHANGE
    f.window.trellisGardenLibrary.list = async () => { calls++; if (fail) throw new Error('Offline'); if (releaseLibrary === null) return new Promise(resolve => { releaseLibrary = resolve; }); return { gardens: [{ diagramId: 'g', name: 'Ready', classification: 'private' }] }; }; // CHANGE
    f.window.trellisGardenCommunities = { onStatus() {}, list: () => new Promise(resolve => { releaseCommunity = resolve; }), listRequests: () => new Promise(resolve => { releaseRequests = resolve; }) }; // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome, header = state.projectLoadHeaders.private, row = state.privateRows.querySelector('strong'), timestamp = header.updated.textContent; // CHANGE
    assert.equal(row.textContent, 'Ready'); assert.equal(header.status.textContent, ''); assert.match(header.updated.getAttribute('aria-label'), /Updated at/); assert.equal(state.projectLoadHeaders.communities.status.textContent, 'Loading…'); state.setProjectView('communities'); // CHANGE
    releaseCommunity({ communities: [] }); await tick(); assert.equal(state.privateRows.querySelector('strong'), row); assert.equal(state.projectLoadHeaders.requests.status.textContent, 'Loading…'); releaseRequests({ requests: [] }); await tick(); // CHANGE
    fail = true; header.reload.click(); await tick(); assert.equal(header.updated.textContent, timestamp); assert.match(header.status.textContent, /Offline/); assert.equal(state.privateRows.querySelector('strong'), row); assert.equal(header.reload.disabled, false); // CHANGE
    fail = false; releaseLibrary = null; header.reload.click(); header.reload.click(); await clock.advance(300000); assert.equal(calls, 3); assert.equal(header.reload.disabled, true); assert.equal(state.projectLoadHeaders.shared.reload.disabled, false); // CHANGE
    releaseLibrary({ gardens: [{ diagramId: 'g', name: 'Ready', classification: 'private' }] }); await tick(); assert.equal(header.reload.disabled, false); assert.notEqual(header.updated.textContent, timestamp); assert.equal(state.privateRows.querySelector('strong'), row); // CHANGE
}); // CHANGE

test('pending initial requests survive closure and reopen without duplication or detached UI updates', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice', generation: 1, username: 'Alice' }); let calls = 0, finish; f.window.trellisGardenLibrary.list = () => { calls++; return new Promise(resolve => { finish = resolve; }); }; // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const old = f.ui.__trellisGardenHome.privateRows; f.ui.hideDialog(); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); assert.equal(calls, 1); f.ui.hideDialog(); finish({ gardens: [{ diagramId: 'g', name: 'Cached while closed', classification: 'private' }] }); await tick(); assert.doesNotMatch(old.textContent, /Cached while closed/); // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); assert.equal(calls, 2); assert.match(f.ui.__trellisGardenHome.privateRows.textContent, /Cached while closed/); // CHANGE: a completed refresh while closed seeds the next visit, which starts a fresh read.
}); // CHANGE

test('identity snapshots survive logout and return, while obsolete generations cannot publish', async () => { // CHANGE
    const f = fixture(); let name = 'Alice garden', finish; const alice = { identityId: 'alice', generation: 1, username: 'Alice' }; f.setSession(alice); // CHANGE
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'g', name, classification: 'private' }] }); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; // CHANGE
    f.window.trellisGardenLibrary.list = () => new Promise(resolve => { finish = resolve; }); state.projectLoadHeaders.private.reload.click(); await tick(); f.setSession(null); await f.emitStatus({ session: null }); await tick(); assert.doesNotMatch(state.projectsRoot.textContent, /Alice garden/); // CHANGE
    finish({ gardens: [{ diagramId: 'late', name: 'Obsolete', classification: 'private' }] }); await tick(); name = 'Bob garden'; f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'b', name, classification: 'private' }] }); const bob = { identityId: 'bob', generation: 2, username: 'Bob' }; f.setSession(bob); await f.emitStatus({ session: bob }); await tick(); assert.match(state.privateRows.textContent, /Bob garden/); // CHANGE
    let returnedReads = 0, finishReturn; f.window.trellisGardenLibrary.list = () => { returnedReads++; return new Promise(resolve => { finishReturn = resolve; }); }; const returned = { ...alice, generation: 3 }; f.setSession(returned); await f.emitStatus({ session: returned }); await tick(); assert.equal(returnedReads, 1); assert.match(state.privateRows.textContent, /Alice garden/); assert.doesNotMatch(state.privateRows.textContent, /Obsolete/); finishReturn({ gardens: [] }); await tick(); assert.doesNotMatch(state.privateRows.textContent, /Alice garden/); // CHANGE
}); // CHANGE

test('community Reload refreshes discovery explicitly and unjoined rows omit active counts', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice', generation: 1, username: 'Alice' }); let calls = 0, fail = true; // CHANGE
    f.window.trellisGardenCommunities = { onStatus() {}, list: async () => { calls++; if (fail) throw new Error('Discovery failed'); return { communities: [{ id: 'c', name: 'Community', gardens: [{ diagramId: 'g', name: 'Unjoined', joined: false, people: { userCount: 2, onlineCount: 1 } }] }] }; }, listRequests: async () => ({ requests: [] }) }; // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; assert.match(state.projectLoadHeaders.communities.status.textContent, /Discovery failed/); f.ui.hideDialog(); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); assert.equal(calls, 2); // CHANGE
    fail = false; state.projectLoadHeaders.communities.reload.click(); await tick(); assert.equal(calls, 3); browseCommunity(state, 'c'); assert.match(state.communitiesRows.textContent, /Unjoined/); assert.doesNotMatch(state.communitiesRows.textContent, /online/); state.projectLoadHeaders.requests.reload.click(); await tick(); assert.equal(calls, 3); // CHANGE
}); // CHANGE

test('section-only reload moves changed categories and preserves unrelated garden DOM', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); let moved = false; // CHANGE
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'a', name: 'Transfer', classification: moved ? 'shared' : 'private' }, { diagramId: 'b', name: moved ? 'Incoming unrelated edit' : 'Unchanged', classification: 'shared' }] }); // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome, unchanged = state.sharedRows.querySelector('strong'); moved = true; state.projectLoadHeaders.private.reload.click(); await tick(); assert.doesNotMatch(state.privateRows.textContent, /Transfer/); assert.match(state.sharedRows.textContent, /Transfer/); assert.match(state.sharedRows.textContent, /Unchanged/); assert.doesNotMatch(state.sharedRows.textContent, /Incoming unrelated edit/); assert.equal([...state.sharedRows.querySelectorAll('strong')].find(node => node.textContent === 'Unchanged'), unchanged); // CHANGE
}); // CHANGE

test('separate windows own independent identity snapshots', async () => { // CHANGE
    for (const name of ['Window one', 'Window two']) { const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'g', name, classification: 'private' }] }); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); assert.match(f.ui.__trellisGardenHome.privateRows.textContent, new RegExp(name)); } // CHANGE
}); // CHANGE

test('managed projects publish before local Trash recovery and standalone scans', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); let finishTrash, scans = 0; // CHANGE
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'g', name: 'Managed', classification: 'private' }] }); f.window.trellisGardenLibrary.listTrash = () => new Promise(resolve => { finishTrash = resolve; }); f.window.trellisGardenLibrary.listLocal = async () => { scans++; return { gardens: [], folder: '/local' }; }; // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; assert.match(state.privateRows.textContent, /Managed/); assert.equal(scans, 0); finishTrash({ gardens: [] }); await tick(); assert.equal(scans, 1); // CHANGE
}); // CHANGE

test('community reload transfers gardens in both directions while preserving unrelated project metadata', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); let grouped = false, reads = 0; // CHANGE
    f.window.trellisGardenLibrary.list = async () => { reads++; return { gardens: [{ diagramId: 'g', name: 'Transfer', classification: 'shared', available: true }, { diagramId: 'p', name: reads === 1 ? 'Unrelated snapshot' : 'Incoming unrelated edit', classification: 'private' }] }; }; // CHANGE
    f.window.trellisGardenCommunities = { onStatus() {}, list: async () => ({ communities: grouped ? [{ id: 'c', name: 'Community', gardens: [{ diagramId: 'g', name: 'Transfer', joined: true }] }] : [] }), listRequests: async () => ({ requests: [] }) }; // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome, untouched = state.privateRows.querySelector('strong'), timestamp = state.projectLoadHeaders.private.updated.textContent; grouped = true; state.projectLoadHeaders.communities.reload.click(); await tick(); // CHANGE
    browseCommunity(state, 'c'); assert.doesNotMatch(state.sharedRows.textContent, /Transfer/); assert.match(state.communitiesRows.textContent, /Transfer/); assert.equal(state.libraryProjects.filter(project => project.diagramId === 'g').length, 1); assert.equal(state.privateRows.querySelector('strong'), untouched); assert.equal(state.projectLoadHeaders.private.updated.textContent, timestamp); // CHANGE
    grouped = false; state.projectLoadHeaders.communities.reload.click(); await tick(); assert.match(state.sharedRows.textContent, /Transfer/); assert.doesNotMatch(state.communitiesRows.textContent, /Transfer/); assert.equal(state.privateRows.querySelector('strong'), untouched); // CHANGE
}); // CHANGE

test('window unload releases all snapshots and suppresses pending publication', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); let finish; f.window.trellisGardenLibrary.list = () => new Promise(resolve => { finish = resolve; }); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; // CHANGE
    f.window.dispatchEvent(new f.window.Event('unload')); assert.equal(state.projectSnapshots.size, 0); finish({ gardens: [{ diagramId: 'g', name: 'Late', classification: 'private' }] }); await tick(); assert.doesNotMatch(state.privateRows.textContent, /Late/); // CHANGE
}); // CHANGE

test('a successful targeted edit stays immediate and survives an older pending section response', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); const original = { diagramId: 'g', name: 'Before', projectName: 'Before', classification: 'private', available: true, canEditSuffix: true }, other = { diagramId: 'other', name: 'Other', classification: 'private' }; // CHANGE
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [original, other] }); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; let finish; // CHANGE
    f.window.trellisGardenLibrary.list = input => input?.diagramId ? Promise.resolve({ gardens: [{ ...original, name: 'Edited locally', suffix: 'Me' }] }) : new Promise(resolve => { finish = resolve; }); f.window.trellisGardenLibrary.setSuffix = async () => ({ ok: true }); // CHANGE
    [...projectActions(state, 'g').querySelectorAll('button')].find(control => control.textContent === 'Edit my suffix').click(); const form = state.actionPanel; state.projectLoadHeaders.private.reload.click(); await tick(); form.querySelector('input').value = 'Me'; [...form.querySelectorAll('button')].find(control => control.textContent === 'Save suffix').click(); await tick(); // CHANGE
    assert.match(state.privateRows.textContent, /Edited locally/); assert.equal(state.projectLoadHeaders.private.status.textContent, 'Last-known list · Updating…'); assert.equal(state.privateRows.querySelector('[data-project-refresh="project:g"]').textContent, 'Updated'); assert.equal(state.privateRows.querySelector('[data-project-refresh="project:other"]').textContent, 'Checking…'); finish({ gardens: [original, { ...other, name: 'Other incoming update' }] }); await tick(); assert.match(state.privateRows.textContent, /Edited locally/); assert.match(state.privateRows.textContent, /Other incoming update/); assert.doesNotMatch(state.privateRows.textContent, /BeforeDownloaded/); assert.equal(state.privateRows.querySelector('[data-project-refresh="project:g"]').textContent, 'Updated'); // CHANGE
}); // CHANGE

for (const section of ['shared', 'trash']) test(section + ' reload transfers a restored garden out of cached Trash', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); let restored = false, targeted = 0; const garden = { diagramId: 'g', name: 'Restored', classification: 'shared', available: true }; // CHANGE
    f.window.trellisGardenLibrary.list = async input => { if (input?.diagramId) targeted++; return { gardens: restored ? [garden] : [] }; }; f.window.trellisGardenLibrary.listTrash = async () => ({ gardens: restored ? [] : [{ ...garden, source: 'library', trashId: 't' }] }); // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; assert.equal(state.trashedProjects.length, 1); restored = true; state.projectLoadHeaders[section].reload.click(); await tick(); assert.equal(state.trashedProjects.length, 0); assert.match(state.sharedRows.textContent, /Restored/); assert.equal(state.libraryProjects.length, 1); assert.equal(targeted, section === 'trash' ? 1 : 0); assert.equal(state.sharedRows.querySelector('[data-project-refresh="project:g"]').textContent, 'Updated'); // CHANGE
}); // CHANGE

test('Trash reload removes community projects from the unified catalog and management', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice' }); let trashed = false; const garden = { diagramId: 'g', name: 'Community garden', source: 'library', shared: true, available: true }; // CHANGE
    f.window.trellisGardenLibrary.list = async () => ({ gardens: trashed ? [] : [garden] }); f.window.trellisGardenLibrary.listTrash = async () => ({ gardens: trashed ? [{ ...garden, trashId: 'trash-g' }] : [] }); // CHANGE
    f.window.trellisGardenCommunities = { list: async () => ({ communities: [{ id: 'c', name: 'Community', gardens: [{ ...garden, joined: true }] }] }), listRequests: async () => ({ requests: [] }) }; // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; assert.match(state.allRows.textContent, /Community garden/); projectActions(state, 'g'); // CHANGE
    trashed = true; state.projectLoadHeaders.trash.reload.click(); await tick(); assert.equal(state.libraryProjects.length, 0); assert.equal(state.trashedProjects.length, 1); assert.equal(state.activeLibraryDetail, null); assert.doesNotMatch(state.allRows.textContent, /Community garden/); // CHANGE
}); // CHANGE

test('flat garden rows sort by distance, retain unknown locations and deduplicate people', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); const city = (cityId, name, longitude) => ({ cityId, name, latitude: 0, longitude, country: 'Country' }); // CHANGE
    const people = keys => ({ userCount: keys.length, memberKeys: keys, onlineMemberKeys: keys, onlineCount: keys.length, membershipComplete: true, presenceComplete: true }); // CHANGE
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'far', name: 'Far', classification: 'shared', moduleCities: [city('far', 'A far city', 2)], people: people(['alice', 'bob']) }, { diagramId: 'near', name: 'Near', classification: 'shared', moduleCities: [city('near', 'Z near city', 0)], people: people(['alice', 'carol']) }, { diagramId: 'unknown', name: 'Unknown', classification: 'shared' }] }); // CHANGE
    f.window.trellisGardenLibrary.getReferenceCity = async () => ({ city: city('origin', 'Home', 0) }); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; // CHANGE
    assert.deepEqual([...state.sharedRows.querySelectorAll('.trellis-project-info>strong')].map(node => node.textContent), ['Near', 'Far', 'Unknown']); assert.equal(state.sharedRows.querySelector('.trellis-city-group'), null); assert.match(state.sharedRows.textContent, /<1 km from your home city/); assert.match(state.sharedRows.textContent, /Location unavailable/); // CHANGE
    assert.match(state.projectSectionCounts.shared.textContent, /3 projects.*3 online/); // CHANGE
}); // CHANGE

test('community membership folds persist independently and search reveals matches temporarily', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice' }); f.window.trellisGardenCommunities = { list: async () => ({ communities: [{ id: 'one', name: 'Community', gardens: [{ diagramId: 'a', name: 'Joined', joined: true }, { diagramId: 'b', name: 'Orchids', joined: false }] }] }), listRequests: async () => ({ requests: [] }) }; // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; browseCommunity(state, 'one'); // CHANGE
    const find = key => state.communitiesRows.querySelector('[data-project-details="community:one' + key + '"]'); assert.equal(find(':joined').open, true); assert.equal(find(':not-joined').open, false); find(':not-joined').querySelector('summary').click(); // CHANGE
    f.ui.hideDialog(); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); assert.equal(state.projectScope, 'community:one'); assert.equal(find(':not-joined').open, true); // CHANGE
    find(':not-joined').querySelector('summary').click(); state.searchControl.value = 'orchids'; state.searchControl.dispatchEvent(new f.window.Event('input')); assert.equal(find(':not-joined').open, true); assert.equal(find(':joined'), null); // CHANGE
    state.searchControl.value = ''; state.searchControl.dispatchEvent(new f.window.Event('input')); assert.equal(find(':not-joined').open, false); assert.equal(find(':joined').open, true); // CHANGE
}); // CHANGE

test('management popovers dismiss outside and Escape restores their trigger focus', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'a', name: 'A', shared: true }] }); // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; const actionRow = projectActions(state, 'a'); const menu = actionRow.querySelector('.trellis-project-menu'), summary = menu.querySelector('summary'); // CHANGE
    summary.focus(); menu.open = true; state.projectsRoot.querySelector('h2').dispatchEvent(new f.window.MouseEvent('click', { bubbles: true })); assert.equal(menu.open, false); // CHANGE
    menu.open = true; summary.focus(); const event = new f.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }); summary.dispatchEvent(event); assert.equal(menu.open, false); assert.equal(event.defaultPrevented, true); assert.equal(f.window.document.activeElement, summary); // CHANGE
    menu.open = true; state.setProjectView('private'); assert.equal(menu.open, false); assert.equal(state.accountHost.parentNode.className, 'trellis-projects-top'); // CHANGE
}); // CHANGE
test('library Actions stay concealed before toggle delivery and hide before their command runs', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'atomic-menu', name: 'Atomic menu', source: 'library', available: true, canEditSuffix: true }] }); // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome, details = state.projectsRoot.querySelector('details[data-library-actions]'), menu = details.querySelector('.trellis-project-menu-items'), summary = details.querySelector('summary'); // NEW
    assert.equal(menu.hidden, true); assert.equal(menu.style.display, 'none'); assert.equal(menu.getAttribute('popover'), 'manual'); // NEW
    const hold = event => { if (event.target === details) event.stopImmediatePropagation(); }; f.window.document.addEventListener('toggle', hold, true); summary.click(); await new Promise(resolve => f.window.setTimeout(resolve, 30)); // NEW
    assert.equal(details.open, true); assert.equal(menu.hidden, true); assert.equal(menu.style.display, 'none'); // NEW
    f.window.document.removeEventListener('toggle', hold, true); details.dispatchEvent(new f.window.Event('toggle')); assert.equal(menu.hidden, false); assert.equal(menu.style.visibility, ''); // NEW
    state.projectsRoot.querySelector('h2').dispatchEvent(new f.window.MouseEvent('click', { bubbles: true })); assert.equal(details.open, false); assert.equal(menu.hidden, true); details.open = true; details.dispatchEvent(new f.window.Event('toggle')); // NEW: preserve outside dismissal even without pointerdown/focus events.
    const file = { data: 'unapplied parent draft', isModified: () => true }; f.setCurrent(file); let hiddenBeforeCommand = false; const suffix = [...menu.querySelectorAll('button')].find(button => button.textContent === 'Edit my suffix'); // NEW
    suffix.addEventListener('click', () => { hiddenBeforeCommand = menu.hidden && !details.open; }, { capture: true }); suffix.click(); // NEW
    assert.equal(hiddenBeforeCommand, true); assert.ok(state.actionPanel); assert.equal(f.ui.getCurrentFile(), file); assert.equal(file.data, 'unapplied parent draft'); // NEW
}); // NEW
test('library Actions follow resize and retire stale controllers before a cached row is reused', async () => { // NEW
    const f = fixture(), active = new Set(), BaseObserver = f.window.MutationObserver; f.window.MutationObserver = class extends BaseObserver { observe(...args) { active.add(this); return super.observe(...args); } disconnect() { active.delete(this); return super.disconnect(); } }; // NEW
    f.setSession({ identityId: 'alice', username: 'Alice' }); f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'cached-menu', name: 'Cached menu', available: true }] }); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); // NEW
    const panel = f.ui.__trellisGardenHome.projectsRoot, details = panel.querySelector('details[data-library-actions]'), parent = details.parentElement, menu = details.querySelector('.trellis-project-menu-items'); // NEW
    details.open = true; await new Promise(resolve => f.window.setTimeout(resolve, 30)); assert.equal(menu.hidden, false); f.window.dispatchEvent(new f.window.Event('resize')); await new Promise(resolve => f.window.setTimeout(resolve, 30)); assert.equal(details.open, true); // NEW
    menu.style.width = '90px'; menu.style.maxHeight = '40px'; details.remove(); await tick(); assert.equal(menu.hidden, true); assert.equal(menu.hasAttribute('popover'), false); assert.equal(details.__trellisActionsDispose, undefined); // NEW
    parent.append(details); details.open = true; await new Promise(resolve => f.window.setTimeout(resolve, 30)); assert.equal(menu.hidden, false); assert.equal(menu.style.width, '240px'); assert.equal(menu.style.maxHeight, ''); // NEW
    f.ui.hideDialog(); assert.equal(panel.__trellisProjectActionPopups, undefined); assert.equal(menu.hidden, true); assert.equal(menu.hasAttribute('popover'), false); assert.equal(active.size, 0); // NEW
}); // NEW
test('library Actions refresh their authority without retaining a former menu or identity', async () => { // NEW
    const f = fixture({ rowControls: true }); let canEditSuffix = true; f.setSession({ identityId: 'alice', username: 'Alice' }); f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'authority-menu', name: 'Authority menu', available: true, canEditSuffix }] }); // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; state.setProjectView('private'); await tick(); const original = state.privateRows.querySelector('details[data-library-actions]'), originalMenu = original.querySelector('.trellis-project-menu-items'); // NEW
    original.querySelector('summary').focus(); original.open = true; await new Promise(resolve => f.window.setTimeout(resolve, 30)); assert.equal(originalMenu.hidden, false); canEditSuffix = false; await f.window.TrellisGardenHome.refreshProjects(f.ui, state, { only: ['library'], diagramId: 'authority-menu' }); // NEW: a background update retains focus; a deliberate outside Reload click dismisses the menu.
    for (let i = 0; i < 20 && state.privateRows.querySelector('details[data-library-actions]') === original; i++) await new Promise(resolve => f.window.setTimeout(resolve, 10)); // NEW
    const refreshed = state.privateRows.querySelector('details[data-library-actions]'); await new Promise(resolve => f.window.setTimeout(resolve, 30)); assert.notEqual(refreshed, original); assert.equal(originalMenu.hidden, true); assert.equal(original.__trellisActionsDispose, undefined); assert.equal(refreshed.open, true); assert.equal(refreshed.querySelector('.trellis-project-menu-items').hidden, false); assert.equal([...refreshed.querySelectorAll('button')].some(button => button.textContent === 'Edit my suffix'), false); // NEW
    const session = { identityId: 'bob', username: 'Bob' }; f.setSession(session); await f.emitStatus({ session }); await tick(); assert.equal(refreshed.open, false); assert.equal(refreshed.__trellisActionsDispose, undefined); assert.equal([...state.projectsRoot.querySelectorAll('details[data-library-actions]')].some(details => details.open), false); // NEW
}); // NEW

test('User settings city picker searches geography, preserves drafts on refresh and saves the new origin', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); const city = { cityId: 'langley', name: 'Langley', region: 'British Columbia', country: 'Canada', latitude: 49, longitude: -122 }; let selected = null; // CHANGE
    f.window.trellisGardenLibrary.cities = async () => ({ cities: [city, { ...city, cityId: 'seattle', name: 'Seattle', region: 'Washington', country: 'United States' }] }); f.window.trellisGardenLibrary.setReferenceCity = async () => ({ city: selected = city }); // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; state.accountHost.querySelector('summary').click(); [...state.accountHost.querySelectorAll('button')].find(node => node.textContent === 'User settings').click(); // CHANGE
    const picker = state.accountHost.querySelector('.trellis-city-picker'); picker.open = true; await tick(); const search = picker.querySelector('input'); search.value = 'British Columbia'; search.dispatchEvent(new f.window.Event('input')); // CHANGE
    assert.match(picker.textContent, /Canada.*British Columbia.*Langley/); assert.doesNotMatch(picker.querySelector('.trellis-city-tree').textContent, /Seattle/); await f.emitStatus({ session: state.session }); await tick(); assert.equal(picker.querySelector('input'), search); assert.equal(search.value, 'British Columbia'); // CHANGE
    [...picker.querySelectorAll('button')].find(node => node.textContent === 'Langley').click(); assert.equal(selected, null); [...state.accountHost.querySelectorAll('button')].find(node => node.textContent === 'Save settings').click(); await tick(); assert.equal(selected.cityId, city.cityId); assert.equal(state.referenceCity.cityId, city.cityId); // CHANGE
}); // CHANGE // NEW

test('community navigation separates joined projects, discovery and ungrouped categories', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice' }); f.window.trellisGardenCommunities = { list: async () => ({ communities: [{ id: 'community', name: 'Neighborhood', description: 'Grow together', gardens: [{ diagramId: 'joined', name: 'Joined garden', joined: true }, { diagramId: 'discover', name: 'Hidden garden', description: 'Rare orchids', joined: false }] }] }), listRequests: async () => ({ requests: [] }) }; // CHANGE
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'joined', name: 'Joined garden - My role', available: false, source: 'library' }, { diagramId: 'shared', name: 'Old shared garden', shared: true }, { diagramId: 'private', name: 'My private garden' }] }); // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; assert.equal(state.projectScope, 'all'); assert.match(state.sharedRows.textContent, /Old shared garden/); assert.match(state.privateRows.textContent, /My private garden/); assert.doesNotMatch(state.privateRows.textContent, /Joined garden/); assert.doesNotMatch(state.allRows.textContent, /Hidden garden/); // CHANGE
    browseCommunity(state, 'community'); assert.match(state.communitiesRows.textContent, /Rare orchids/); assert.equal([...state.communitiesRows.querySelectorAll('button')].filter(button => button.textContent === 'Request access').length, 1); // CHANGE
    state.searchControl.value = 'orchids'; state.searchControl.dispatchEvent(new f.window.Event('input')); assert.match(state.communitiesRows.textContent, /Hidden garden/); assert.doesNotMatch(state.communitiesRows.textContent, /Joined garden/); assert.equal(state.searchField.hidden, false); // CHANGE
}); // CHANGE

test('request forms retain typed notes during refresh and report server errors without losing input', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); let changed, received; // NEW
    f.window.trellisGardenCommunities = { onStatus(listener) { changed = listener; }, list: async () => ({ communities: [{ id: 'community', name: 'Community', description: '', gardens: [{ diagramId: 'garden', name: 'Garden', description: '', joined: false }], admissions: [] }] }), listRequests: async () => ({ requests: [] }), requestAccess: async payload => { received = payload; throw new Error('Garden membership changed.'); } }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; browseCommunity(state, 'community'); [...state.communitiesRows.querySelectorAll('button')].find(b => b.textContent === 'Request access').click(); // NEW
    const panel = state.actionPanel, note = panel.querySelector('input[aria-label="Optional note"]'); note.value = 'Let me help'; note.focus(); changed?.(); await tick(); assert.equal(state.actionPanel, panel); assert.equal(f.window.document.activeElement, note); assert.equal(note.value, 'Let me help'); // NEW
    panel.querySelector('form').dispatchEvent(new f.window.Event('submit', { bubbles: true, cancelable: true })); await tick(); assert.equal(received.note, 'Let me help'); assert.match(panel.textContent, /Garden membership changed/); assert.equal(note.value, 'Let me help'); assert.equal(panel.querySelector('button[type="submit"]').disabled, false); // NEW
}); // NEW

test('personal access requests remain visible when no community membership remains', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); // NEW
    f.window.trellisGardenCommunities = { onStatus() {}, list: async () => ({ communities: [] }), listRequests: async () => ({ requests: [{ id: 'request', gardenName: 'Another garden', requesterName: 'Alice', requesterIdentityId: 'alice', note: 'Still waiting', status: 'queued', scopes: [], canDecide: false }] }) }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; state.setProjectView('requests'); assert.match(state.communityRequestRows.textContent, /Another garden/); assert.match(state.communityRequestRows.textContent, /Still waiting/); assert.match(state.communityRequestRows.textContent, /queued/); // NEW
}); // NEW
test('local invitation files require review and cannot submit after the text changes', async () => {
    const f = fixture(), requests = [];
    f.setSession({ identityId:'member', generation:1, username:'Member' });
    const block = '-----BEGIN TRELLIS INVITE-----\nfixture';
    f.window.trellisGardenJoin = {
        list: async () => ({ requests: [] }),
        preview: async input => {
            assert.equal(input.text, block);
            return { label: 'Private project', email: 'member@example.org' };
        },
        start: async input => { requests.push(input); return { label:'Private project', state:'waiting', email:'member@example.org' }; }
    };
    f.window.TrellisGardenHome.showProjects(f.ui, { focus:'join' });
    await tick();
    const state = f.ui.__trellisGardenHome, guide = state.projectsRoot.querySelector('.trellis-join-guide');
    state.reviewInvitation({text:block}); await tick();
    const request = guide.querySelector('[data-trellis-quickstart="join-request"]');
    assert.ok(request); assert.equal(requests.length, 0);
    const text = guide.querySelector('textarea');
    text.value = ''; text.dispatchEvent(new f.window.Event('input')); request.click(); await tick();
    assert.equal(requests.length, 0);
    state.reviewInvitation({text:block}); await tick();
    guide.querySelector('[data-trellis-quickstart="join-request"]').click(); await tick();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].identityId, state.session.identityId);
    assert.equal(requests[0].text, block);
    assert.match(guide.textContent, /Waiting for approval/);
});

test('Home accepts an invitation link with native paste behavior and delegates identity review', async () => { // CHANGE
    const f = fixture(), opened = []; f.window.trellisGardenJoin = { list: async () => ({ requests: [] }) }; f.window.TrellisInvitations = { open: async (ui, link) => { assert.equal(ui, f.ui); opened.push(link); } }; // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui, { focus: 'join' }); await tick(); const guide = f.ui.__trellisGardenHome.projectsRoot.querySelector('.trellis-join-guide'), text = guide.querySelector('textarea'); // CHANGE
    text.value = 'https://connections.example/connect#invitation'; text.dispatchEvent(new f.window.Event('input')); const paste = new f.window.KeyboardEvent('keydown', { key: 'v', ctrlKey: true, bubbles: true, cancelable: true }); text.dispatchEvent(paste); assert.equal(paste.defaultPrevented, false); // CHANGE
    guide.querySelector('[data-trellis-quickstart="join-continue"]').click(); await tick(); assert.deepEqual(opened, ['https://connections.example/connect#invitation']); assert.equal(text.value, ''); assert.equal(guide.querySelector('input[type=password]'), null); // CHANGE
}); // CHANGE

test('pending invitations survive closure and filters, and deliver results without copied approval replies', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice', generation: 1, username: 'Alice' }); let phase = 'waiting'; const request = () => ({ id: 'request', label: 'Invited garden', email: 'member@example.org', state: phase, path: '/joined.drawio' }); // CHANGE
    f.window.trellisGardenJoin = { list: async () => ({ requests: [request()] }), resume: async () => request() }; f.window.TrellisGardenHome.showProjects(f.ui); await tick(); f.ui.hideDialog(); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); // CHANGE
    const state = f.ui.__trellisGardenHome, guide = state.projectsRoot.querySelector('.trellis-join-guide'); state.searchControl.value = 'Nothing matches'; state.searchControl.dispatchEvent(new f.window.Event('input')); assert.match(guide.textContent, /Invited garden/); // CHANGE
    [...guide.querySelectorAll('button')].find(button => button.textContent === 'Resume invitation').click(); await tick(); assert.equal(guide.querySelector('textarea[readonly]'), null); assert.match(guide.textContent, /delivered automatically/); // CHANGE
    phase = 'ready'; await f.emitStatus({ session: await f.window.trellisIdentity.getSession() }); await tick(); assert.ok([...guide.querySelectorAll('button')].find(button => button.textContent === 'Open project')); assert.equal(f.calls.some(call => Array.isArray(call) && call[0] === 'loaded'), false); // CHANGE
}); // CHANGE

test('Open project retries identity acceptance under the watched file and saves before library registration', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice', generation: 1, username: 'Alice' }); const order = []; let reads = 0; // NEW
    const request = { id: 'request', label: 'Garden', email: 'member@example.org', displayName: 'Member', state: 'ready', path: '/joined.drawio' }; // NEW
    f.window.trellisGardenJoin = { list: async () => ({ requests: [request] }), resume: async () => request, prepareOpen: async input => { assert.equal(input.id, request.id); order.push('verify'); return { ok: true, path: request.path }; }, prepare: async () => { order.push('prepare'); assert.equal(f.ui.getCurrentFile().fileObject.path, request.path); return { ...request, identityId: 'alice', userId: 'member' }; }, complete: async () => { order.push('register'); return { state: 'complete' }; } }; // CHANGE
    f.window.Trellis = { users: { async finishIdentityJoin(input) { if (!order.includes('retry')) { order.push('retry'); return { ok: false, reason: 'Project access is still loading. Retry joining.' }; } assert.equal(Object.hasOwn(input, 'pin'), false); order.push('authenticate'); return { ok: true }; } }, sharing: { async refresh() { order.push('refresh'); } } }; // NEW
    f.window.LocalFile.prototype.save = function(_revision, success) { order.push('save'); success(); }; // NEW
    f.ui.readGraphFile = success => { reads++; success({ path: request.path }, '<mxGraphModel><root><mxCell id="0"/></root></mxGraphModel>', {}, 'Joined.drawio'); }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); let guide = f.ui.__trellisGardenHome.projectsRoot.querySelector('.trellis-join-guide'); [...guide.querySelectorAll('button')].find(b => b.textContent === 'Resume invitation').click(); await tick(); [...guide.querySelectorAll('button')].find(b => b.textContent === 'Open project').click(); await tick(); await tick(); // NEW
    guide = f.ui.__trellisGardenHome.projectsRoot.querySelector('.trellis-join-guide'); assert.equal(guide.querySelector('input[type=password]'), null); [...guide.querySelectorAll('button')].find(b => b.textContent === 'Retry finishing join').click(); await tick(); await tick(); // NEW
    assert.deepEqual(order, ['verify', 'prepare', 'retry', 'prepare', 'authenticate', 'refresh', 'save', 'register']); assert.equal(reads, 1); assert.equal(f.ui.dialog, null); // CHANGE
}); // NEW

test('identity switching clears invitation drafts and ignores late preview and request results', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice', generation: 1, username: 'Alice' }); let resolvePreview; f.window.trellisGardenJoin = { list: async () => ({ requests: [] }) }; f.window.TrellisInvitations = { open: () => new Promise(resolve => { resolvePreview = resolve; }) }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui, { focus: 'join' }); await tick(); const guide = f.ui.__trellisGardenHome.projectsRoot.querySelector('.trellis-join-guide'), text = guide.querySelector('textarea'); text.value = 'Private email'; text.dispatchEvent(new f.window.Event('input')); [...guide.querySelectorAll('button')].find(b => b.textContent === 'Continue').click(); // NEW
    const bob = { identityId: 'bob', generation: 2, username: 'Bob' }; f.setSession(bob); await f.emitStatus({ session: bob }); resolvePreview({ label: 'Late private project' }); await tick(); assert.equal(text.value, ''); assert.doesNotMatch(guide.textContent, /Late private project/); // NEW
}); // NEW

test('splash Exchange owns one shared controller and releases it when replaced or removed; the library has no Exchange', async () => { // CHANGE
    const f = fixture(), subscriptions = new Set(); f.setSession({ identityId: 'alice', generation: 1, username: 'Alice' }); f.window.TrellisGardenHome.install(f.ui); // NEW
    f.window.trellisIdentity.onStatus = callback => { subscriptions.add(callback); return () => subscriptions.delete(callback); }; // NEW
    f.window.trellisExchange = { status: async () => ({ qualified: false, reason: 'Exchange is not ready.' }) }; // NEW
    f.window.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Inventories.js'), 'utf8')); // NEW
    const permanent = new Set(subscriptions); assert.equal(permanent.size, 1); // NEW: distinguish the window's draft-privacy guardian from disposable entry controls.
    const splash = { container: f.window.document.getElementById('splash'), isTrellisLicenseWizardComplete: () => true }; f.window.TrellisGardenHome.attachSplash(splash, f.ui); await tick(); const first = splash.container.querySelector('.trellis-exchange-button'); // CHANGE
    first.getClientRects = () => first.isConnected ? [{}] : []; assert.equal(first.disabled, false); assert.equal(first.getAttribute('aria-disabled'), 'true'); first.focus(); assert.match(f.window.document.querySelector('[role="tooltip"]').textContent, /not ready/); // NEW
    f.window.TrellisGardenHome.attachSplash(splash, f.ui); assert.equal(subscriptions.size, permanent.size + 1); assert.equal(splash.container.querySelectorAll('.trellis-splash-exchange').length, 1); // CHANGE
    splash.container.remove(); await tick(); assert.deepEqual(subscriptions, permanent); assert.equal(f.window.document.querySelector('[role="tooltip"]'), null); // CHANGE
    f.window.document.body.append(splash.container); f.window.TrellisGardenHome.attachSplash(splash, f.ui); await tick(); const second = splash.container.querySelector('.trellis-exchange-button'); second.getClientRects = () => second.isConnected ? [{}] : []; assert.equal(subscriptions.size, permanent.size + 1); assert.equal(splash.container.querySelectorAll('.trellis-splash-account-row').length, 1); assert.equal(second.querySelectorAll('svg').length, 1); // CHANGE
    f.window.trellisExchange.status = async () => ({ qualified: true }); f.window.dispatchEvent(new f.window.Event('focus')); await tick(); assert.equal(second.getAttribute('aria-disabled'), 'false'); // NEW
    second.click(); await tick(); assert.equal(f.window.document.querySelectorAll('[role="dialog"]').length, 1); assert.equal(f.window.document.querySelectorAll('#trellis-exchange-button-styles').length, 1); // NEW
    [...f.window.document.querySelectorAll('[role="dialog"] button')].find(node => node.textContent === 'Back to splash').click(); assert.equal(f.window.document.activeElement, second); // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); assert.equal(f.ui.__trellisGardenHome.projectsRoot.querySelector('.trellis-exchange-button'), null); assert.deepEqual(subscriptions, permanent); // CHANGE
}); // NEW
/** Exercise the real splash binding and workspace without requiring service transport. */ // NEW
async function exchangeSplashFixture() { // NEW
    const f = fixture(); f.window.trellisExchange = { status: async () => ({ qualified: true }) }; // NEW
    f.window.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Inventories.js'), 'utf8')); // NEW
    const splash = { container: f.window.document.getElementById('splash'), isTrellisLicenseWizardComplete: () => true }; // NEW
    f.window.TrellisGardenHome.attachSplash(splash, f.ui); const anchor = splash.container.querySelector('.trellis-splash-exchange'); anchor.getClientRects = () => anchor.isConnected ? [{}] : []; await tick(); // NEW
    return { ...f, splash, anchor }; // NEW
} // NEW
test('signed-out splash Exchange opens an interactive login prompt with keyboard and outside dismissal', async () => { // NEW
    const f = await exchangeSplashFixture(), document = f.window.document; // NEW
    assert.equal(f.anchor.textContent, 'Exchange'); assert.ok(f.anchor.querySelector('svg[aria-hidden=true]')); // NEW
    f.anchor.click(); f.anchor.click(); await tick(); let prompt = document.querySelector('[role=dialog]'); // NEW
    assert.equal(document.querySelectorAll('[role=dialog]').length, 1); assert.equal(prompt.getAttribute('aria-label'), 'Log in to use Exchange'); assert.equal(prompt.dataset.trellisSurfaceTheme, 'parchment'); assert.equal(document.activeElement.textContent, 'Log in'); // NEW
    document.activeElement.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); assert.equal(prompt.isConnected, false); assert.equal(document.activeElement, f.anchor); // NEW
    f.anchor.click(); await tick(); prompt = document.querySelector('[role=dialog]'); document.body.dispatchEvent(new f.window.Event('pointerdown', { bubbles: true })); assert.equal(prompt.isConnected, false); // NEW
    f.anchor.click(); await tick(); prompt = document.querySelector('[role=dialog]'); document.activeElement.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })); assert.equal(prompt.isConnected, false); assert.equal(document.activeElement, f.anchor); // NEW
}); // NEW
test('Exchange login reuses the identity screen, retries failure, waits for licensing, and opens once above the splash', async () => { // NEW
    const f = await exchangeSplashFixture(), w = f.window; let accepted = false, attempts = 0, wizard; // NEW
    w.trellisIdentity.list = async () => ({ session: await w.trellisIdentity.getSession(), identities: [{ id: 'alice', username: 'Alice' }] }); // NEW
    w.trellisIdentity.getStartupState = async () => ({ session: await w.trellisIdentity.getSession(), licenseStatus: accepted ? 'accepted' : 'required' }); // NEW
    w.trellisIdentity.unlock = async () => { if (++attempts === 1) throw new Error('Incorrect password'); const session = { identityId: 'alice', username: 'Alice', generation: 1 }; f.setSession(session); await f.emitStatus({ session }); return { session }; }; // NEW
    w.trellisIdentity.acceptLicense = async () => { accepted = true; }; // NEW
    w.SplashDialog = function(_ui, options) { wizard = options; this.container = w.document.createElement('div'); }; // NEW
    w.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-identity-gate.js'), 'utf8')); // NEW
    f.anchor.click(); await tick(); w.document.querySelector('[role=dialog] button').click(); await tick(); const form = w.document.querySelector('.trellis-identity-gate form'); // NEW
    form.querySelector('[type=password]').value = 'wrong'; form.requestSubmit(); await tick(); assert.match(w.document.body.textContent, /Incorrect password/); assert.equal(w.document.querySelector('.trellis-exchange-workspace'), null); // NEW
    form.querySelector('[type=password]').value = 'correct'; form.requestSubmit(); await tick(); assert.ok(wizard); assert.equal(w.document.querySelector('.trellis-exchange-workspace'), null); // NEW
    await wizard.onComplete({ accepted: true }); await tick(); await new Promise(resolve => setTimeout(resolve, 10)); await tick(); // NEW
    assert.equal(w.document.querySelectorAll('.trellis-exchange-workspace').length, 1); assert.ok(f.splash.container.isConnected); assert.equal(w.document.querySelector('.trellis-splash-account-host .trellis-account-name').textContent, 'Alice'); assert.equal(f.splash.container.querySelector('.trellis-splash-exchange'), f.anchor); // CHANGE
    [...w.document.querySelectorAll('.exchange-header button')].find(node => node.textContent === 'Back to splash').click(); assert.equal(w.document.activeElement, f.anchor); assert.equal(w.document.querySelector('.trellis-projects-root'), null); // NEW
}); // NEW
test('abandoning the splash during login or an availability read cannot open Exchange later', async () => { // NEW
    for (const stage of ['login', 'availability']) { // NEW
        const f = await exchangeSplashFixture(); let finish; // NEW
        if (stage === 'login') { f.window.TrellisIdentityGate = { enabled: () => true, ensure: () => new Promise(resolve => { finish = resolve; }) }; f.anchor.click(); await tick(); f.window.document.querySelector('[role=dialog] button').click(); await tick(); } // NEW
        else { f.setSession({ identityId: 'alice', generation: 1 }); f.window.trellisExchange.status = () => new Promise(resolve => { finish = resolve; }); f.anchor.click(); await tick(); } // NEW
        f.splash.container.remove(); await tick(); f.setSession({ identityId: 'alice', generation: 1 }); finish({ qualified: true }); await tick(); await new Promise(resolve => setTimeout(resolve, 10)); // NEW
        assert.equal(f.window.document.querySelector('.trellis-exchange-workspace'), null); assert.equal(f.window.document.querySelector('[role=dialog]'), null); // NEW
    } // NEW
}); // NEW
test('splash unread badge and identity updates preserve the compact label and icon', async () => { // NEW
    const f = await exchangeSplashFixture(), session = { identityId: 'alice', generation: 1, username: 'Alice' }, icon = f.anchor.querySelector('svg'); f.setSession(session); // NEW
    f.window.trellisExchange.status = async () => ({ qualified: true, identityId: 'alice', online: false, workflows: { activity: true } }); f.window.trellisExchange.inbox = async () => ({ unread: 3, complete: false }); // NEW
    await f.emitStatus({ session }); await tick(); assert.equal(f.anchor.textContent, 'Exchange (3+)'); assert.match(f.anchor.getAttribute('aria-label'), /3.*incomplete/); assert.equal(f.anchor.querySelector('svg'), icon); assert.equal(f.anchor.getAttribute('aria-disabled'), 'false'); // NEW
    f.setSession(null); await f.emitStatus({ session: null }); await tick(); assert.equal(f.anchor.textContent, 'Exchange'); assert.equal(f.anchor.querySelector('svg'), icon); assert.equal(f.window.document.querySelector('.trellis-splash-login-status').textContent, 'Not logged in'); // NEW
}); // NEW
test('a splash constructed before the inventories plugin binds once when that plugin becomes ready', async () => { // NEW
    const f = fixture(), splash = { container: f.window.document.getElementById('splash'), isTrellisLicenseWizardComplete: () => true }; splash.container.remove(); // NEW
    f.window.TrellisGardenHome.attachSplash(splash, f.ui); const anchor = splash.container.querySelector('.trellis-splash-exchange'); assert.equal(anchor.disabled, true); // NEW
    f.window.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Inventories.js'), 'utf8')); f.window.document.body.append(splash.container); await tick(); // NEW
    assert.equal(anchor.disabled, false); f.window.TrellisGardenHome.attachSplash(splash, f.ui); assert.equal(splash.container.querySelectorAll('.trellis-splash-exchange').length, 1); // NEW
}); // NEW
function fixture({ sharedButtons = true, rowControls = false, imageDraft = fullImage } = {}) { // CHANGE
    const dom = new JSDOM('<body><div id="splash" class="trellis-splash-root"><div class="trellis-splash-center"><div class="trellis-license-contact-panel">License</div></div><div class="trellis-splash-actions"><button>Create New Garden</button><button>Open Existing Garden</button><button>Explore and Support Trellis</button></div></div></body>', { runScripts: 'outside-only', url: 'https://trellis.test/' }); // CHANGE: match the base splash labels before desktop integration attaches.
    openHomes.add(dom); const window = dom.window, calls = [], actions = new Map(); // CHANGE
    let current = null, session = null; const statusListeners = new Set(); // CHANGE: exercise multiple real consumers of identity status.
    window.trellisIdentity = { list: async () => ({ identities: [], session }), getSession: async () => session, getStartupState: async () => ({ session, license: { name: 'Alice Gardener' } }), onStatus(listener) { statusListeners.add(listener); return () => statusListeners.delete(listener); }, onLocked() {} }; // CHANGE
    window.trellisGardenLibrary = { list: async () => ({ gardens: [] }), listLocal: async () => ({ gardens: [], folder: '/local' }), cities: async () => ({ cities: [{ cityId: 'test-home', name: 'Test home', country: 'Test country', region: 'Test region', latitude: 0, longitude: 0 }] }), getReferenceCity: async () => ({ city: null }) }; // CHANGE
    window.mxResources = { get: key => key };
    window.mxUtils = { parseXml: text => new window.DOMParser().parseFromString(text, 'text/xml') };
    window.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8')); // NEW: load the shared preference dependency before the production UI plugin.
    window.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-project-location.js'), 'utf8')); // NEW: community creation uses the current shared home-location validator.
    window.LocalFile = class { constructor(ui, data, name) { this.data = data; this.name = name; } setModified(value) { this.modified = value; } };
    const ui = { pickFile() { calls.push('local-picker'); }, actions: { get: id => actions.get(id), addAction(id, funct) { const action = { funct }; actions.set(id, action); return action; } }, menus: { get: () => null }, getCurrentFile: () => current, showSplash() {}, hideDialog() { calls.push('hide'); }, fileLoaded(file) { calls.push(['loaded', file]); current = file; }, confirm(_text, cancel, ok) { ok(); }, readGraphFile(success, error, filename) { error(new Error('Missing ' + filename)); }, handleError() {} };
    const splash = dom.window.document.getElementById('splash'); // NEW
    ui.showSplash = () => dom.window.document.body.append(splash); // NEW
    ui.dialogs = []; // CHANGE: exercise the same stacked ownership and close veto as EditorUi.
    ui.showDialog = (panel, width, height, _modal, closable, onClose, _noScroll, _transparent, _minSize, ignoreBgClick) => { // CHANGE
        const container = window.document.createElement('div'), bg = window.document.createElement('div'); container.className = 'geDialog'; bg.className = 'geBackground'; container.append(panel); // CHANGE
        if (closable) { const close = window.document.createElement('div'); close.className = 'geButton'; close.title = 'close'; close.addEventListener('click', () => ui.hideDialog(true)); container.append(close); } // CHANGE
        if (!ignoreBgClick) bg.addEventListener('click', () => ui.hideDialog(true)); // CHANGE
        window.document.body.append(bg, container); ui.dialog = { container, bg, onClose, width, height, ignoreBgClick }; ui.dialogs.push(ui.dialog); // CHANGE
    }; // CHANGE
    ui.hideDialog = (cancel, isEsc, matchContainer) => { // CHANGE
        calls.push('hide'); const dialog = ui.dialog; // CHANGE
        if (!dialog) { splash.remove(); return; } // CHANGE
        if (matchContainer && matchContainer !== dialog.container.firstChild || dialog.onClose?.(cancel, isEsc) === false) return; // CHANGE
        dialog.container.remove(); dialog.bg.remove(); ui.dialogs.splice(ui.dialogs.indexOf(dialog), 1); ui.dialog = ui.dialogs.at(-1) || null; // CHANGE
    }; // CHANGE
    if (sharedButtons) { window.Draw = { loadPlugin() {} }; window.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8')); } // CHANGE: use production style tokens rather than a test imitation.
    actions.set('new', { funct: () => calls.push('new') }); // NEW
    // NEW: unrelated creation tests supply a saved photo draft without exercising a browser canvas.
    window.TrellisSplashEnhancements = { decorateOuterDialog() {}, createAvatarControl(_doc, adapter, options = {}) { const host = window.document.createElement('div'); if (options.label === 'project image' && !options.beforeEdit && imageDraft) adapter.write(imageDraft); return host; } }; // NEW
    window.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-popup.js'), 'utf8')); // NEW: shared city fields exercise desktop popup ownership and dismissal.
    window.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-loading.js'), 'utf8')); // CHANGE: opening and first-save checks use the same paint scheduler as the shipped page.
    window.scheduler = { yield: async () => {} }; // CHANGE: provide the browser's cooperative task boundary without real-time delays in a hidden JSDOM document.
    const homeSource = ['trellis-project-access', 'trellis-garden-home'].map(file => fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/' + file + '.js'), 'utf8')).join('\n'); // CHANGE
    window.eval(rowControls ? homeSource.replace('root.TrellisGardenHome = {', 'root.TrellisGardenHome = { projectRow, refreshProjects,') : homeSource); // CHANGE: exercise actual row builders and background refresh without manufacturing an outside click.
    return { dom, window, ui, calls, setCurrent: value => { current = value; }, setSession: value => { session = value; }, emitStatus: value => Promise.all([...statusListeners].map(listener => listener(value))) }; // CHANGE
}
test('Home, Field and Member Hub release their subscriptions on editor destruction', async () => {
    const { window: w, ui } = fixture();
    const active = new Set();
    function subscribe(listener) {
        active.add(listener);
        return () => active.delete(listener);
    }
    w.trellisIdentity.onStatus = w.trellisIdentity.onLocked = subscribe;
    w.trellisMemberHub = { onStatus: subscribe, onOpen: subscribe, summary: async () => ({}) };
    w.trellisShare = { onStatus: subscribe };
    w.trellisField = {};
    w.mxEvent = { CHANGE: 'change' };
    ui.editor = { graph: { getModel: () => ({ addListener() {} }) } };
    for (const file of ['trellis-field-runtime.js', 'trellis-member-hub.js']) {
        w.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js', file), 'utf8'));
    }
    w.TrellisGardenHome.install(ui);
    w.TrellisGardenHome.install(ui);
    await tick();
    assert.equal(active.size, 8); // Home 3, Field 1, Member Hub 4
    for (const dispose of ui.destroyFunctions) dispose();
    assert.equal(active.size, 0);
});

/** Observe navigation ordering while retaining the real Home installation and file save contract. */ // NEW
function homeFixture(modified = false) { // NEW
    const f = fixture(), events = [], errors = []; let dirty = modified; // NEW
    f.window.document.getElementById('splash').remove(); // NEW
    const file = { isModified: () => dirty, save(_revision, success) { events.push('save'); dirty = false; success(); } }; // NEW
    const graph = { isEditing: () => false, stopEditing() { events.push('edit'); }, __trellisReferences: { async flushDrafts() { events.push('references'); } } }; // NEW
    f.setCurrent(file); f.ui.editor = { graph }; f.ui.handleError = error => errors.push(error); // NEW
    f.ui.showSplash = () => events.push('splash'); // NEW
    f.ui.fileLoaded = async (next, noDialogs) => { events.push(['close', next, noDialogs]); f.setCurrent(next); }; // NEW
    const state = f.window.TrellisGardenHome.install(f.ui); // NEW
    return { ...f, file, graph, state, events, errors, dirty: value => { dirty = value; } }; // NEW
} // NEW
test('Home closes clean and untouched blank documents without saving and flushes references first', async () => { // NEW
    const f = homeFixture(); await f.ui.showSplash(true); // NEW
    assert.deepEqual(f.events, ['references', ['close', null, true], 'splash']); assert.equal(f.ui.getCurrentFile(), null); assert.equal(f.state.homeTransition, null); assert.equal(f.state.savedFile, null); // CHANGE
    f.dom.window.close(); // NEW
}); // NEW
test('Home commits active editing and saves the entire modified document before closing', async () => { // NEW
    const f = homeFixture(), pages = ['page one', 'page two']; let editing = true; // NEW
    f.graph.isEditing = () => editing; f.graph.stopEditing = () => { editing = false; f.dirty(true); f.events.push('edit'); }; // NEW
    f.file.save = (_revision, success) => { f.events.push(['save', ...pages]); f.dirty(false); success(); }; // NEW
    await f.ui.showSplash(true); // NEW
    assert.deepEqual(f.events, ['edit', 'references', ['save', ...pages], ['close', null, true], 'splash']); assert.deepEqual(f.errors, []); // NEW
    f.dom.window.close(); // NEW
}); // NEW
test('canceled and failed Home saves keep the document and allow a later retry', async () => { // NEW
    for (const canceled of [true, false]) { // NEW
        const f = homeFixture(true); f.file.draft = 'recovery'; // NEW
        f.file.save = (_revision, _success, error, _unloading, _overwrite, cancel) => canceled ? cancel() : error(new Error('Permission denied')); // NEW
        await f.ui.showSplash(true); // NEW
        assert.equal(f.ui.getCurrentFile(), f.file); assert.equal(f.file.draft, 'recovery'); assert.equal(f.file.isModified(), true); assert.equal(f.state.homeTransition, null); // NEW
        assert.equal(f.errors.length, canceled ? 0 : 1); assert.equal(f.events.includes('splash'), false); // NEW
        f.file.save = (_revision, success) => { f.dirty(false); success(); }; await f.ui.showSplash(true); // NEW
        assert.equal(f.ui.getCurrentFile(), null); assert.equal(f.events.filter(event => event === 'splash').length, 1); f.dom.window.close(); // NEW
    } // NEW
}); // NEW
test('Home requests share one save and late callbacks cannot close a replacement or changed document', async () => { // NEW
    for (const change of ['none', 'replacement', 'edit']) { // NEW
        const f = homeFixture(true); let saved, saves = 0; // NEW
        f.file.save = (_revision, success) => { saves++; saved = success; }; // NEW
        const first = f.ui.showSplash(true), second = f.ui.showSplash(true); assert.equal(first, second); await tick(); assert.equal(saves, 1); // NEW
        f.dirty(false); const replacement = { isModified: () => false }; // NEW
        if (change === 'replacement') f.setCurrent(replacement); // NEW
        if (change === 'edit') { f.graph.isEditing = () => true; f.graph.stopEditing = () => f.dirty(true); } // NEW
        saved(); await first; // NEW
        assert.equal(f.ui.getCurrentFile(), change === 'none' ? null : change === 'replacement' ? replacement : f.file); // NEW
        assert.equal(f.events.filter(event => event === 'splash').length, change === 'none' ? 1 : 0); assert.equal(f.errors.length, change === 'edit' ? 1 : 0); f.dom.window.close(); // NEW
    } // NEW
}); // NEW
test('Home refuses in-flight saves, renames, retirement, and closing without touching the document', async () => { // NEW
    for (const busy of ['savingFile', '__trellisCollaborativeSaving', '__trellisNamingMove', 'retirement', 'closing']) { // NEW
        const f = homeFixture(true); // NEW
        if (busy === 'retirement') f.state.retirement = {}; else if (busy === 'closing') f.window.__trellisClosing = true; else f.file[busy] = true; // NEW
        await f.ui.showSplash(true); assert.equal(f.ui.getCurrentFile(), f.file); assert.deepEqual(f.events, []); assert.match(f.errors[0].message, /finish/); assert.equal(f.state.homeTransition, null); f.dom.window.close(); // NEW
    } // NEW
}); // NEW
test('reference persistence failures abort Home before saving or closing', async () => { // NEW
    const f = homeFixture(true); f.graph.__trellisReferences.flushDrafts = async () => { throw new Error('Reference storage unavailable'); }; // NEW
    await f.ui.showSplash(true); assert.equal(f.ui.getCurrentFile(), f.file); assert.deepEqual(f.events, []); assert.match(f.errors[0].message, /Reference/); f.dom.window.close(); // NEW
}); // NEW
test('Home operates only on its own window and does not replace an existing splash', async () => { // NEW
    const first = homeFixture(true), second = homeFixture(true); await first.ui.showSplash(true); // NEW
    assert.equal(second.ui.getCurrentFile(), second.file); assert.deepEqual(second.events, []); // NEW
    const panel = first.window.document.createElement('div'); panel.className = 'trellis-splash-root'; first.ui.showDialog(panel, 700, 630, true, false); // NEW
    await first.ui.showSplash(true); assert.equal(first.events.filter(event => event === 'splash').length, 1); first.dom.window.close(); second.dom.window.close(); // NEW
}); // NEW
test('personal suffix controls preserve the shared prefix and expose server validation errors', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); // NEW
    const project = { diagramId: 'garden', source: 'library', projectName: 'Community Garden', suffix: '', name: 'Community Garden', available: false, canRename: false, canEditSuffix: true }; // NEW
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [project] }); // NEW
    const received = []; f.window.trellisGardenLibrary.setSuffix = async value => { received.push(value); throw new Error('Use at most 80 characters.'); }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); // NEW
    const root = f.ui.__trellisGardenHome.projectsRoot; assert.equal([...root.querySelectorAll('button')].some(control => control.textContent === 'Rename'), false); // NEW
    projectActions(f.ui.__trellisGardenHome, 'garden'); [...root.querySelectorAll('button')].find(control => control.textContent === 'Edit my suffix').click(); // NEW
    const panel = f.ui.__trellisGardenHome.activeLibraryDetail, control = panel.querySelector('input'); assert.match(panel.textContent, /Project: Community Garden/); // NEW
    control.value = 'Volunteer'; control.dispatchEvent(new f.window.Event('input')); assert.match(panel.textContent, /Community Garden - Volunteer.drawio/); // NEW
    [...panel.querySelectorAll('button')].find(control => control.textContent === 'Save suffix').click(); await tick(); // NEW
    assert.equal(received[0].suffix, 'Volunteer'); assert.match(panel.textContent, /at most 80/); assert.equal(control.value, 'Volunteer'); // NEW
}); // NEW
test('two open editors update handles without replacing their unsaved documents and cancel safely while saving', async () => { // NEW
    const frames = [fixture(), fixture()]; // NEW
    for (const f of frames) { // NEW
        const file = { fileObject: { path: '/garden/Old.drawio', name: 'Old.drawio', draftFileName: '/garden/old.draft' }, isModified: () => true, data: 'unsaved data', descriptorChanged() {} }; f.setCurrent(file); // NEW
        let receive; f.window.trellisGardenLibrary.onNaming = callback => { receive = callback; }; f.window.electron = { request(_input, success) { success({ mtimeMs: 42 }); } }; // NEW
        let watched; f.ui.watchFile = async current => { watched = current.fileObject.path; }; f.window.TrellisGardenHome.install(f.ui); // NEW
        const message = { oldPath: '/garden/Old.drawio', path: '/garden/New - Role.drawio', filename: 'New - Role.drawio', displayName: 'New - Role', diagramId: 'garden' }; // NEW
        file.savingFile = true; await assert.rejects(receive({ ...message, phase: 'prepare' }), /finish saving/); file.savingFile = false; // NEW
        await receive({ ...message, phase: 'prepare' }); assert.ok(file.__trellisNamingMove); // NEW
        await receive({ ...message, phase: 'commit', drafts: [['/garden/old.draft', '/garden/new.draft']] }); // NEW
        assert.equal(file.fileObject.path, message.path); assert.equal(file.fileObject.draftFileName, '/garden/old.draft'); assert.equal(watched, message.path); assert.equal(file.stat.mtimeMs, 42); // NEW
        assert.equal(file.data, 'unsaved data'); assert.equal(file.isModified(), true); assert.equal(file.__trellisNamingMove, null); assert.equal(f.ui.getCurrentFile(), file); // NEW
        await receive({ ...message, oldPath: message.path, phase: 'prepare' }); const waiting = file.__trellisNamingMove; await receive({ ...message, phase: 'cancel' }); await waiting; // NEW
        file.fileObject.path = message.oldPath; const retry = { ...message, oldPath: message.path, previousPaths: [message.oldPath] }; // NEW
        f.ui.editor = { graph: { getModel: () => ({ getCell: () => ({ value: { getAttribute: () => 'another-project' } }) }) } }; // NEW
        await assert.rejects(receive({ ...retry, phase: 'prepare' }), /open project changed/); // NEW
        f.ui.editor.graph.getModel = () => ({ getCell: () => ({ value: { getAttribute: () => message.diagramId } }) }); // NEW
        await receive({ ...retry, phase: 'prepare' }); await receive({ ...retry, phase: 'commit' }); assert.equal(file.fileObject.path, message.path); assert.equal(file.data, 'unsaved data'); // NEW
    } // NEW
}); // NEW
/** Native filename completion must not update a replacement identity's personal history. */ // NEW
test('naming callbacks fence the portable owner before commit and after asynchronous file watching', async () => { // NEW
    for (const timing of ['before commit','during watch']) { // NEW
        const f=fixture(); f.setSession({identityId:'alice',generation:1}); let receive, additions=0; // NEW
        const file={fileObject:{path:'/garden/Old.drawio'},isModified:() => true,addToRecent(){additions++;},descriptorChanged(){}}; f.setCurrent(file); // NEW
        f.window.trellisGardenLibrary.onNaming=callback => {receive=callback;}; f.window.electron={request(_input,success){success({mtimeMs:42});}}; f.window.TrellisGardenHome.install(f.ui); await f.window.TrellisPreferences.bootstrap(); // NEW
        const message={oldPath:'/garden/Old.drawio',path:'/garden/New.drawio',filename:'New.drawio',diagramId:'garden'}; await receive({...message,phase:'prepare'}); // NEW
        const replace=async () => {const session={identityId:'bob',generation:2}; f.setSession(session); await f.emitStatus({session});}; if (timing==='before commit') await replace(); else f.ui.watchFile=replace; // CHANGE // NEW
        await assert.rejects(receive({...message,phase:'commit'}),/active user or document changed/); assert.equal(additions,0); assert.equal(file.__trellisNamingMove,null); // NEW
        if (timing==='before commit') assert.equal(file.fileObject.path,message.oldPath); // NEW
        assert.equal(f.window.localStorage.getItem(f.window.TrellisPreferences.pathKey('.recent')),null); // NEW
    } // NEW
}); // NEW

test('splash combines library actions after licensing and attaches exactly three actions once', async () => { // CHANGE
    const f = fixture(), container = f.window.document.getElementById('splash'); // CHANGE
    f.window.trellisGardenJoin = { list: async () => ({ requests: [] }) }; // CHANGE
    f.window.TrellisGardenHome.attachSplash({ container, isTrellisLicenseWizardComplete: () => false }, f.ui); // CHANGE
    assert.equal(container.querySelector('.trellis-splash-login-status'), null); // CHANGE
    const splash = { container, isTrellisLicenseWizardComplete: () => true }; // CHANGE
    f.window.TrellisGardenHome.attachSplash(splash, f.ui); await new Promise(resolve => setImmediate(resolve)); // CHANGE
    assert.equal(container.querySelector('.trellis-splash-login-status').textContent, 'Not logged in'); // CHANGE
    assert.equal(container.querySelector('.trellis-home-panel'), null); // CHANGE
    const actions = container.querySelector('.trellis-splash-actions'), labels = () => [...actions.querySelectorAll('button')].map(node => node.textContent); // CHANGE
    assert.deepEqual(labels(), ['Create or Open a Garden Project', 'Join a Garden Project', 'Explore and Support Trellis']); // CHANGE
    f.window.TrellisGardenHome.attachSplash(splash, f.ui); // CHANGE
    assert.equal(container.querySelectorAll('.trellis-splash-login-status').length, 1); // CHANGE
    assert.equal(container.querySelectorAll('.trellis-splash-local-create').length, 0); // CHANGE: repeated splash attachment must not add local creation.
    assert.deepEqual(labels(), ['Create or Open a Garden Project', 'Join a Garden Project', 'Explore and Support Trellis']); // CHANGE
    assert.equal(actions.querySelectorAll('[data-project-launcher]').length, 1); // CHANGE
}); // CHANGE

test('splash preserves base Create and Open actions when either desktop bridge is unavailable', () => { // NEW
    for (const bridge of ['trellisIdentity', 'trellisGardenLibrary']) { // NEW
        const f = fixture(), container = f.window.document.getElementById('splash'); delete f.window[bridge]; // NEW
        f.window.TrellisGardenHome.attachSplash({ container, isTrellisLicenseWizardComplete: () => true }, f.ui); // NEW
        assert.deepEqual([...container.querySelectorAll('.trellis-splash-actions button')].map(node => node.textContent), ['Create New Garden', 'Open Existing Garden', 'Explore and Support Trellis']); // NEW
        assert.equal(container.querySelector('[data-project-launcher]'), null); // NEW
    } // NEW
}); // NEW

test('splash identity status follows login and logout without exposing identity forms', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); // CHANGE
    f.window.TrellisGardenHome.attachSplash({ container: f.window.document.getElementById('splash'), isTrellisLicenseWizardComplete: () => true }, f.ui); // CHANGE
    await new Promise(resolve => setImmediate(resolve)); // CHANGE
    assert.equal(f.window.document.querySelector('.trellis-splash-account-host .trellis-account-name').textContent, 'Alice'); // CHANGE
    f.setSession(null); await f.emitStatus({ session: null }); // CHANGE
    assert.equal(f.window.document.querySelector('.trellis-splash-login-status').textContent, 'Not logged in'); // CHANGE
    assert.equal(f.window.document.querySelector('.trellis-home-panel'), null); // CHANGE
}); // CHANGE

test('missing and malformed files never replace the current document or hide the dialog', async () => {
    const f = fixture(), old = { isModified: () => false }; f.setCurrent(old);
    await assert.rejects(f.window.TrellisGardenHome.openPath(f.ui, 'missing.drawio'), /Missing/);
    assert.deepEqual(f.calls, []);
    f.ui.readGraphFile = success => success({}, '<not-a-diagram/>', {}, '', false);
    await assert.rejects(f.window.TrellisGardenHome.openPath(f.ui, 'bad.drawio'), /valid diagram/);
    assert.deepEqual(f.calls, []);
});
test('unsaved navigation cancellation leaves draft and document untouched', async () => {
    const f = fixture(); f.setCurrent({ isModified: () => true }); f.ui.confirm = (_text, cancel) => cancel();
    assert.equal(await f.window.TrellisGardenHome.openPath(f.ui, 'garden.drawio'), false);
    assert.deepEqual(f.calls, []);
});

test('desktop opening reuses the current garden without a prompt, read, or reload', async () => { // NEW
    const f = fixture(), file = { fileObject: { path: 'C:\\Gardens\\Current.drawio' }, isModified: () => true, savingFile: true }; f.setCurrent(file); // NEW
    let prompts = 0, reads = 0; f.ui.confirm = () => prompts++; f.ui.readGraphFile = () => reads++; // NEW
    assert.equal(await f.window.TrellisGardenHome.openRequested(f.ui, { path: 'c:/gardens/current.drawio' }), true); // NEW
    assert.equal(f.ui.getCurrentFile(), file); assert.equal(prompts, 0); assert.equal(reads, 0); // NEW
}); // NEW

test('rapid desktop openings share no prompts or queued navigation, and retry works after Cancel', async () => { // NEW
    const f = fixture(), file = { isModified: () => true }; f.setCurrent(file); let cancel, prompts = 0, reads = 0; // NEW
    f.ui.confirm = (_message, no) => { prompts++; cancel = no; }; f.ui.readGraphFile = success => { reads++; success({ path: '/retry' }, '<mxGraphModel><root/></mxGraphModel>', {}, 'Retry', false); }; // NEW
    const first = f.window.TrellisGardenHome.openRequested(f.ui, { path: '/first' }); await tick(); // NEW
    assert.equal(await f.window.TrellisGardenHome.openRequested(f.ui, { path: '/second' }), false); cancel(); assert.equal(await first, false); await tick(); // NEW
    assert.equal(prompts, 1); assert.equal(reads, 0); assert.equal(f.ui.getCurrentFile(), file); // NEW
    f.ui.confirm = (_message, _no, yes) => yes(); assert.equal(await f.window.TrellisGardenHome.openRequested(f.ui, { path: '/retry' }), true); // NEW
    assert.equal(reads, 1); assert.equal(f.ui.getCurrentFile().fileObject.path, '/retry'); assert.equal(f.window.document.querySelector('.trellis-editor-open-notice'), null); // NEW
}); // NEW

test('changes to an already dirty garden during verification invalidate the discard approval', async () => { // NEW
    const f = fixture(), file = { isModified: () => true }; f.setCurrent(file); let content = 'before', finish, reads = 0; // NEW
    f.ui.getXmlFileData = () => content; f.window.mxUtils.getXml = value => value; f.window.trellisGardenLibrary.prepareOpen = () => new Promise(resolve => { finish = resolve; }); // NEW
    f.ui.readGraphFile = () => reads++; const opening = f.window.TrellisGardenHome.openRequested(f.ui, { path: '/next' }); await tick(); content = 'new unsaved edit'; finish({ path: '/next' }); // NEW
    await assert.rejects(opening, /current garden changed/); assert.equal(reads, 0); assert.equal(f.ui.getCurrentFile(), file); assert.equal(f.ui.__trellisGardenOpening, false); // NEW
}); // NEW

test('document changes and renewed label editing during a file read preserve the current garden', async () => { // NEW
    for (const change of ['document', 'typing']) { // NEW
        const f = fixture(), file = { isModified: () => false }, replacement = { isModified: () => true }; f.setCurrent(file); let finish, editing = false; // NEW
        f.ui.editor = { graph: { isEditing: () => editing } }; f.ui.readGraphFile = success => { finish = success; }; // NEW
        const opening = f.window.TrellisGardenHome.openRequested(f.ui, { path: '/next' }); await tick(); if (change === 'document') f.setCurrent(replacement); else editing = true; // NEW
        finish({ path: '/next' }, '<mxGraphModel><root/></mxGraphModel>', {}, 'Next', false); await assert.rejects(opening, /current garden changed/); // NEW
        assert.equal(f.ui.getCurrentFile(), change === 'document' ? replacement : file); assert.equal(f.ui.__trellisGardenOpening, false); // NEW
    } // NEW
}); // NEW

test('busy saves, renames, retirement, loading, and dialogs reject desktop opens without stacking notices', async () => { // NEW
    for (const reason of ['savingFile', '__trellisCollaborativeSaving', '__trellisNamingMove', 'retirement', 'spinner', 'startup', 'dialog']) { // NEW
        const f = fixture(), file = { isModified: () => false }; f.setCurrent(file); const state = f.window.TrellisGardenHome.install(f.ui); let reads = 0; f.ui.readGraphFile = () => reads++; // NEW
        if (reason === 'retirement') state.retirement = {}; else if (reason === 'spinner') f.ui.spinner = { active: true }; else if (reason === 'startup') f.ui.__trellisCheckingDrafts = true; else if (reason === 'dialog') f.ui.showDialog(f.window.document.createElement('form'), 200, 100, true, true); else file[reason] = true; // NEW
        const dialog = f.ui.dialog; assert.equal(await f.window.TrellisGardenHome.openRequested(f.ui, { path: '/next' }), false); assert.equal(await f.window.TrellisGardenHome.openRequested(f.ui, { path: '/another' }), false); // NEW
        assert.equal(f.ui.dialog, dialog); assert.equal(f.ui.getCurrentFile(), file); assert.equal(reads, 0); assert.equal(f.window.document.querySelectorAll('.trellis-editor-open-notice').length, 1); // NEW
    } // NEW
}); // NEW

test('New reuses Garden Projects from Trash and focuses visible garden creation without discarding', async () => { // NEW
    const f = fixture(), file = { isModified: () => true }; f.setCurrent(file); f.setSession({ identityId: 'alice', username: 'Alice' }); let prompts = 0; f.ui.confirm = () => prompts++; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome, root = state.projectsRoot; state.setProjectView(state.projectTab === 'private' ? 'shared' : 'private'); state.setProjectView('trash'); // NEW
    await f.ui.actions.get('new').funct(); await tick(); const create = state.creationButtons.find(control => control.dataset.quickstartProjectKind === 'project'); // NEW
    assert.equal(state.projectsRoot, root); assert.equal(state.view, 'active'); assert.equal(f.window.document.activeElement, state.creationForm.querySelector('input')); assert.ok(state.creationForm.isConnected); assert.equal(prompts, 0); assert.equal(f.ui.getCurrentFile(), file); // NEW
}); // NEW

test('desktop IPC installs once and reports opening failures without replacing the garden', async () => { // NEW
    const f = fixture(), listeners = new Map(), errors = [], file = { isModified: () => false }; f.setCurrent(file); // NEW
    f.window.electron = { registerMsgListener(name, listener) { assert.equal(listeners.has(name), false); listeners.set(name, listener); } }; f.ui.handleError = error => errors.push(error); // NEW
    f.window.TrellisGardenHome.install(f.ui); f.window.TrellisGardenHome.install(f.ui); assert.equal(listeners.size, 2); listeners.get('trellisEditorOpen')({ path: '/missing' }); await tick(); // NEW
    assert.match(errors[0].message, /Missing/); assert.equal(f.ui.getCurrentFile(), file); listeners.get('trellisEditorBusy')(); assert.match(f.window.document.querySelector('[role=status]').textContent, /open the garden again/); // NEW
}); // NEW
test('native invitation links wait for existing dialogs and use automatic review without joining', async () => { // NEW
    const f = fixture(), clock = homeClock(f), listeners = new Map(), openedFile = { isModified: () => true }, reviewed = []; let starts = 0; // NEW
    f.setCurrent(openedFile); // NEW
    f.window.electron = { registerMsgListener: (name, listener) => listeners.set(name, listener) }; // NEW
    f.window.trellisGardenJoin = { // NEW
        openFile: async () => ({ text: 'Picked attachment' }), list: async () => ({ requests: [] }), // NEW
        preview: async ({ text }) => { reviewed.push(text); return { label: text, email: 'member@example.org', expiresAt: Date.now() + 60000 }; }, // NEW
        start: async () => { starts++; } // NEW
    }; // NEW
    f.window.TrellisInvitations = { open: async (_ui, link) => reviewed.push(link) }; // CHANGE
    f.window.TrellisGardenHome.install(f.ui); // NEW
    f.ui.showDialog(f.window.document.createElement('div'), 400, 200, true, true); // NEW
    const activeDialog = f.ui.dialog; // NEW
    const open = listeners.get('trellisEditorOpen'), native = { invitation: { text: 'Native attachment' } }; // NEW
    open(native); open(native); await clock.advance(200); // NEW
    assert.equal(f.ui.dialog, activeDialog); assert.deepEqual(reviewed, []); // NEW
    f.ui.hideDialog(); await clock.advance(200); await clock.advance(200); // CHANGE: native delivery follows the initial project-account read.
    const guide = f.ui.__trellisGardenHome.projectsRoot.querySelector('.trellis-join-guide'); // NEW
    assert.deepEqual(reviewed, ['Native attachment']); // NEW
    open(native); await clock.advance(200); assert.deepEqual(reviewed, ['Native attachment', 'Native attachment']); // CHANGE: reopening the same link is a new review; durable request delivery remains idempotent. // NEW
    assert.equal([...guide.querySelectorAll('button')].some(button => button.textContent === 'Open invitation file'), false); // CHANGE
    assert.equal(f.ui.getCurrentFile(), openedFile); assert.equal(starts, 0); // NEW
}); // NEW
test('Browse opening failures show an error dialog and restore focus without replacing library state', async () => { // NEW
    for (const failure of [new Error('File not found'), new Error('Permission denied'), 'Read failed', null, {}]) { // NEW
        const f = fixture(), previous = { isModified: () => false }; f.setCurrent(previous); // NEW
        f.window.electron = { request(_payload, success) { success(['/chosen.drawio']); } }; // NEW
        f.ui.readGraphFile = (_success, reject) => reject(failure); // NEW
        let notification; f.ui.handleError = (error, title, onClose, invokeOnClose) => { notification = { error, title, onClose, invokeOnClose }; }; // NEW
        f.window.TrellisGardenHome.showProjects(f.ui); await tick(); // NEW
        const state = f.ui.__trellisGardenHome, library = state.projectsRoot, browse = [...library.querySelectorAll('button')].find(button => button.textContent === 'Browse files…'); // NEW
        state.searchControl.value = 'keep this search'; state.searchControl.dispatchEvent(new f.window.Event('input')); state.projectsBody.scrollTop = 150; // NEW
        browse.click(); await tick(); // NEW
        assert.equal(notification.title, 'Couldn’t open this file'); assert.equal(notification.invokeOnClose, true); // NEW
        assert.equal(notification.error.message, failure?.message || (typeof failure === 'string' ? failure : 'The file could not be opened. Try again or choose another file.')); // NEW
        assert.equal(f.ui.getCurrentFile(), previous); assert.equal(state.projectsRoot, library); assert.equal(library.isConnected, true); // NEW
        notification.onClose(); await new Promise(resolve => f.window.setTimeout(resolve, 10)); // NEW
        assert.equal(f.window.document.activeElement, browse); assert.equal(state.searchControl.value, 'keep this search'); // CHANGE: search stays visible and retains its query. assert.equal(state.projectsBody.scrollTop, 150); // NEW
        f.ui.hideDialog(); notification.onClose(); await tick(); assert.equal(library.isConnected, false); // NEW: stale dismissal never reopens a closed library.
    } // NEW
}); // NEW
test('Browse picker cancellation is silent and malformed page errors are visible', async () => { // NEW
    const f = fixture(), previous = { isModified: () => false }; f.setCurrent(previous); let selected = [], reads = 0; const errors = []; // NEW
    f.window.electron = { request(_payload, success) { success(selected); } }; // NEW
    f.ui.handleError = (error, title) => errors.push({ error, title }); // NEW
    f.ui.readGraphFile = success => { reads++; success({}, '<mxfile><diagram><bad/></diagram></mxfile>', {}, 'bad.drawio', false); }; // NEW
    f.window.Editor = { parseDiagramNode: page => page.firstElementChild }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); // NEW
    const library = f.ui.__trellisGardenHome.projectsRoot, browse = [...library.querySelectorAll('button')].find(button => button.textContent === 'Browse files…'); // NEW
    browse.click(); await tick(); assert.equal(reads, 0); assert.equal(errors.length, 0); assert.equal(library.isConnected, true); // NEW
    selected = ['/bad.drawio']; browse.click(); await tick(); // NEW
    assert.equal(errors.length, 1); assert.equal(errors[0].title, 'Couldn’t open this file'); assert.match(errors[0].error.message, /invalid diagram page/); // NEW
    assert.equal(f.ui.getCurrentFile(), previous); assert.equal(library.isConnected, true); // NEW
}); // NEW
test('creation retains the explicit reminder copy action after identity controls are replaced', async () => { // NEW
    const f = fixture(), copied = [];
    f.window.electron = { request(payload, success) { copied.push(payload); success(); } };
    f.window.trellisIdentity.create = async () => { f.setSession({ identityId: 'alice', username: 'Alice' }); };
    f.window.TrellisGardenHome.attachSplash({ container: f.window.document.getElementById('splash'), isTrellisLicenseWizardComplete: () => true }, f.ui);
    f.window.TrellisGardenHome.showProjects(f.ui); // NEW
    await new Promise(resolve => setImmediate(resolve));
    const find = label => [...f.window.document.querySelectorAll('button')].find(button => button.textContent === label);
    find('Create identity').click();
    f.window.document.querySelector('input[aria-label="Username"]').value = 'Alice';
    f.window.document.querySelector('input[aria-label="Password"]').value = 'secret';
    await chooseHomeCity(f); find('Create identity').click(); // CHANGE
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(find('Copy login reminder'));
    assert.equal(copied.length, 0);
    find('Copy login reminder').click(); await new Promise(resolve => setImmediate(resolve));
    assert.match(copied[0].data, /^Username: Alice\nPassword: secret\nDate: /);
    assert.equal(copied[0].data.split('\n').length, 3);
});

/** Mount the production Home account controls independently of the project library. */ // CHANGE
async function splashAccountFixture() { // CHANGE
    const f = fixture(), session = { identityId: 'alice', generation: 1, username: 'Alice' }; f.setSession(session); // CHANGE
    const splash = { container: f.window.document.getElementById('splash'), isTrellisLicenseWizardComplete: () => true }; // CHANGE
    f.window.TrellisGardenHome.attachSplash(splash, f.ui); await tick(); // CHANGE
    const state = f.ui.__trellisGardenHome, host = splash.container.querySelector('.trellis-splash-account-host'), account = host.querySelector('details'), summary = account.querySelector('summary'); // CHANGE
    const find = label => [...host.querySelectorAll('button')].find(control => (control.querySelector('.trellis-member-action-label')?.textContent || control.firstChild?.nodeValue) === label); // CHANGE
    summary.click(); await tick(); return { ...f, session, splash, state, host, account, summary, find }; // CHANGE
} // CHANGE

test('Home opens the full account panel directly and invitation updates preserve an active password form', async () => { // CHANGE
    const f = await splashAccountFixture(); // CHANGE
    for (const label of ['User settings', 'Change password', 'Connect a device', 'Invitations', 'Manage devices', 'Log out']) assert.ok(f.find(label), label); // CHANGE
    assert.equal(f.find('Switch user'), undefined); assert.equal(f.summary.querySelector('svg').getAttribute('aria-hidden'), 'true'); // CHANGE
    assert.equal(f.summary.getAttribute('aria-label'), 'Member hub: Alice'); assert.equal(f.summary.getAttribute('aria-expanded'), 'true'); // CHANGE
    f.find('Change password').click(); const form = f.account.querySelector('form'), field = form.querySelector('input'); field.value = 'private draft'; field.focus(); // CHANGE
    f.window.trellisGardenJoin = { list: async () => ({ requests: [{ id: 'pending', state: 'waiting', label: 'Invited garden' }] }) }; // CHANGE
    await f.emitStatus({ session: f.session }); await tick(); // CHANGE
    assert.equal(f.splash.container.querySelector('.trellis-splash-login-status').textContent, '1 pending invitation'); // CHANGE
    assert.equal(f.account.querySelector('form'), form); assert.equal(field.value, 'private draft'); assert.equal(f.window.document.activeElement, field); // CHANGE
    f.window.TrellisGardenHome.attachSplash(f.splash, f.ui); assert.equal(f.splash.container.querySelectorAll('.trellis-account-menu').length, 1); assert.equal(f.account.querySelector('form'), form); // CHANGE
}); // CHANGE

for (const dismissal of ['escape', 'outside', 'username']) test('Home clears password drafts on ' + dismissal, async () => { // CHANGE
    const f = await splashAccountFixture(); f.find('Change password').click(); const field = f.account.querySelector('input'); field.value = 'private'; field.focus(); // CHANGE
    if (dismissal === 'escape') { const event = new f.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }); field.dispatchEvent(event); assert.equal(event.defaultPrevented, true); assert.equal(f.window.document.activeElement, f.summary); } // CHANGE
    else if (dismissal === 'outside') f.splash.container.querySelector('.trellis-splash-exchange').dispatchEvent(new f.window.MouseEvent('click', { bubbles: true })); else f.summary.click(); // CHANGE
    assert.equal(f.account.open, false); assert.equal(field.value, ''); assert.equal(f.account.querySelector('form'), null); await tick(); assert.equal(f.summary.getAttribute('aria-expanded'), 'false'); // CHANGE
}); // CHANGE

test('Home loads and saves the existing home city without opening the library and retries read errors', async () => { // CHANGE
    const f = await splashAccountFixture(); let attempts = 0, saved; const city = (await f.window.trellisGardenLibrary.cities()).cities[0]; // CHANGE
    f.window.trellisGardenLibrary.getReferenceCity = async () => { if (++attempts === 1) throw Error('Home city offline'); return { city }; }; // CHANGE
    f.window.trellisGardenLibrary.setReferenceCity = async input => { saved = input; return { city }; }; // CHANGE
    f.find('User settings').click(); await tick(); assert.match(f.account.textContent, /Home city offline/); assert.equal(f.find('Save settings').disabled, true); // CHANGE
    f.find('Retry user settings').click(); await tick(); assert.equal(f.account.querySelector('.trellis-city-picker>summary').textContent, 'Test home, Test region, Test country'); // CHANGE
    assert.equal(f.find('Retry user settings'), undefined); // CHANGE: successful reads must remove the fallback action.
    f.find('Save settings').click(); await tick(); assert.equal(saved.cityId, city.cityId); assert.match(f.account.textContent, /Settings saved/); assert.equal(f.state.projectsRoot, undefined); // CHANGE
}); // CHANGE

for (const change of ['dismiss', 'detach', 'identity']) test('Home ignores a late settings read after ' + change, async () => { // CHANGE
    const f = await splashAccountFixture(); let release; f.window.trellisGardenLibrary.getReferenceCity = () => new Promise(resolve => { release = resolve; }); // CHANGE
    f.find('User settings').click(); const form = f.account.querySelector('form'); // CHANGE
    if (change === 'dismiss') f.summary.click(); else if (change === 'detach') f.splash.container.remove(); else { const session = { identityId: 'bob', generation: 2, username: 'Bob' }; f.setSession(session); await f.emitStatus({ session }); } // CHANGE
    await tick(); release({ city: { cityId: 'obsolete', name: 'Obsolete city' } }); await tick(); // CHANGE
    assert.equal(form.querySelector('.trellis-city-picker'), null); assert.doesNotMatch(f.host.textContent, /Obsolete city/); // CHANGE
    if (change === 'detach') assert.equal(f.state.splashAccountPopover, null); // CHANGE
}); // CHANGE

test('Home bounds the account panel and repositions it on scroll and resize', async () => { // CHANGE
    const f = await splashAccountFixture(), menu = f.account.querySelector('.trellis-account-panel'); // CHANGE
    Object.defineProperties(f.window, { innerWidth: { value: 360, configurable: true }, innerHeight: { value: 640, configurable: true } }); // CHANGE
    f.splash.container.getBoundingClientRect = () => ({ left: 10, right: 350, top: 20, bottom: 620 }); // CHANGE
    let top = 520; f.summary.getBoundingClientRect = () => ({ left: 220, right: 320, top, bottom: top + 32 }); Object.defineProperty(menu, 'scrollHeight', { value: 300 }); // CHANGE
    f.window.dispatchEvent(new f.window.Event('resize')); assert.equal(menu.style.width, '316px'); assert.equal(menu.style.left, '22px'); assert.equal(menu.style.top, '214px'); // CHANGE
    top = 100; f.splash.container.dispatchEvent(new f.window.Event('scroll')); assert.equal(menu.style.top, '138px'); assert.equal(menu.style.maxHeight, '474px'); // CHANGE
    menu.getBoundingClientRect = () => ({ left: 100, top: 50 }); f.window.dispatchEvent(new f.window.Event('resize')); assert.equal(menu.style.left, '-78px'); assert.equal(menu.style.top, '88px'); // CHANGE: translated dialog origins must not shift or clip the floating panel.
}); // CHANGE

test('Home logout keeps the session on cancellation or failure and prevents duplicate submissions', async () => { // CHANGE
    const f = await splashAccountFixture(); let calls = 0, release; f.window.trellisIdentity.lock = () => { calls++; return new Promise(resolve => { release = resolve; }); }; // CHANGE
    const logout = f.find('Log out'); logout.click(); logout.click(); assert.equal(calls, 1); release({ ok: false, canceled: true }); await tick(); // CHANGE
    assert.equal(f.state.session, f.session); assert.equal(f.account.open, true); assert.equal(f.find('Log out').disabled, false); // CHANGE
    f.window.trellisIdentity.lock = async () => { throw Error('Could not save garden changes'); }; f.find('Log out').click(); await tick(); // CHANGE
    assert.match(f.account.textContent, /Could not save garden changes/); assert.equal(f.state.session, f.session); // CHANGE
}); // CHANGE

test('Home attention refreshes preserve password focus, update permissions and retire detached hosts', async t => { // CHANGE
    const f = fixture(), session = { identityId: 'alice', generation: 1, username: 'Alice' }; f.setSession(session); t.after(() => f.dom.window.close()); // CHANGE
    let snapshot = { identityId: 'alice', groups: [], count: 0, complete: true, canManageAccess: false }; // CHANGE
    f.window.trellisMemberHub = { summary: async () => snapshot, onStatus() {}, onOpen() {} }; // CHANGE
    f.window.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-member-hub.js'), 'utf8')); // CHANGE
    const container = f.window.document.getElementById('splash'); f.window.TrellisGardenHome.attachSplash({ container, isTrellisLicenseWizardComplete: () => true }, f.ui); await tick(); // CHANGE
    const host = container.querySelector('.trellis-splash-account-host'), account = host.querySelector('details'), summary = account.querySelector('summary'), hub = f.window.TrellisMemberHub.install(f.ui); // CHANGE
    const find = label => [...account.querySelectorAll('button')].find(control => (control.querySelector('.trellis-member-action-label')?.textContent || control.firstChild?.nodeValue) === label); // CHANGE
    assert.equal(summary.querySelector('.trellis-member-badge'), null); assert.equal(find('Manage access'), undefined); // CHANGE
    summary.click(); find('Change password').click(); const form = account.querySelector('form'), field = form.querySelector('input'); field.value = 'private draft'; field.focus(); // CHANGE
    snapshot = { ...snapshot, count: 3, complete: false, canManageAccess: true }; await hub.refresh(); // CHANGE
    assert.equal(summary.querySelector('.trellis-member-badge').textContent, '3'); assert.match(summary.getAttribute('aria-label'), /3 known items/); assert.doesNotMatch(summary.getAttribute('aria-label'), /incomplete/); // CHANGE
    assert.equal(account.querySelector('form'), form); assert.equal(field.value, 'private draft'); assert.equal(f.window.document.activeElement, field); // CHANGE
    find('Cancel').click(); assert.ok(find('Manage access')); assert.equal(find('Messages').querySelector('.trellis-member-badge').textContent, '3'); // CHANGE
    snapshot = { ...snapshot, count: 0, canManageAccess: false }; await hub.refresh(); assert.equal(find('Manage access'), undefined); assert.equal(summary.querySelector('.trellis-member-badge'), null); // CHANGE
    snapshot = { ...snapshot, complete: true }; await hub.refresh(); assert.equal(summary.querySelector('.trellis-member-badge'), null); // CHANGE
    container.remove(); await tick(); const retiredText = summary.textContent; snapshot = { ...snapshot, count: 9, canManageAccess: true }; await hub.refresh(); // CHANGE
    assert.equal(f.ui.__trellisGardenHome.splashAccountPopover, null); assert.equal(summary.textContent, retiredText); // CHANGE
}); // CHANGE

test('Home and library combine attention, direct Messages and permitted access with their originating menu', async t => { // CHANGE
    const f = fixture(), session = { identityId: 'alice', generation: 1, username: 'Alice' }; f.setSession(session); // CHANGE
    t.after(() => f.dom.window.close()); // CHANGE
    f.window.trellisMemberHub = { summary: async () => ({ identityId: 'alice', groups: [], count: 2, complete: true, canManageAccess: true }), inbox: async () => ({ identityId: 'alice', groups: [], rows: [], count: 2, complete: true, canManageAccess: true }), notificationPreferences: async () => ({ desktop: false }), onStatus() {}, onOpen() {} }; // CHANGE
    f.window.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-member-hub.js'), 'utf8')); // CHANGE
    const splash = { container: f.window.document.getElementById('splash'), isTrellisLicenseWizardComplete: () => true }; f.window.TrellisGardenHome.attachSplash(splash, f.ui); await tick(); // CHANGE
    for (const surface of ['home', 'library']) { // CHANGE
        if (surface === 'library') { f.window.TrellisGardenHome.showProjects(f.ui); await tick(); } // CHANGE
        const host = surface === 'home' ? splash.container.querySelector('.trellis-splash-account-host') : f.ui.__trellisGardenHome.accountHost, account = host.querySelector('.trellis-account-menu'), summary = account.querySelector('summary'); // CHANGE
        assert.equal(account.open, false); assert.equal(summary.querySelector('.trellis-member-badge').textContent, '2'); assert.match(summary.textContent, /Member hub ·Alice/); assert.equal(account.querySelector('h3').textContent, 'Member hub'); // CHANGE
        summary.click(); await tick(); assert.equal(account.open, true); assert.equal(f.window.document.querySelector('.trellis-member-hub:not([hidden])'), null); // CHANGE
        const messages = [...host.querySelectorAll('button')].find(control => (control.querySelector('.trellis-member-action-label')?.textContent || control.firstChild?.nodeValue) === 'Messages'); assert.equal(messages.querySelector('.trellis-member-badge').textContent, '2'); // CHANGE
        messages.click(); await tick(); const hub = f.window.document.querySelector('.trellis-member-hub'); assert.equal(hub.hidden, false); assert.equal(account.open, false); assert.equal(f.window.TrellisMemberHub.install(f.ui).getState().view, 'inbox'); // CHANGE
        hub.querySelector('.trellis-member-back').click(); await tick(); assert.equal(account.open, true); assert.equal(hub.hidden, true); // CHANGE
        [...host.querySelectorAll('button')].find(control => control.textContent === 'Manage access').click(); await tick(); assert.equal(account.open, false); assert.equal(f.window.TrellisMemberHub.install(f.ui).getState().view, 'manage'); // CHANGE
        hub.querySelector('.trellis-member-back').click(); await tick(); assert.equal(account.open, true); assert.equal(hub.hidden, true); assert.equal(f.window.document.activeElement.querySelector('.trellis-member-action-label').textContent, 'Messages'); // CHANGE
        summary.click(); await tick(); // CHANGE
    } // CHANGE
}); // CHANGE

test('account triggers await dirty hub dismissal and leave the menu closed when editing continues', async t => { // CHANGE
    const f = fixture(), session = { identityId: 'alice', generation: 1, username: 'Alice' }; f.setSession(session); t.after(() => f.dom.window.close()); // CHANGE
    f.window.trellisIdentity.getProfile = async () => ({ profile: { displayName: 'Alice' } }); f.window.trellisIdentity.saveProfile = async input => ({ profile: input.profile }); // CHANGE
    f.window.trellisMemberHub = { summary: async () => ({ identityId: 'alice', groups: [], count: 0, complete: true }), onStatus() {}, onOpen() {} }; // CHANGE
    for (const name of ['trellis-personal-profile.js', 'trellis-profile-ui.js', 'trellis-member-hub.js']) f.window.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js', name), 'utf8')); // CHANGE
    const splash = { container: f.window.document.getElementById('splash'), isTrellisLicenseWizardComplete: () => true }; f.window.TrellisGardenHome.attachSplash(splash, f.ui); await tick(); // CHANGE
    const host = splash.container.querySelector('.trellis-splash-account-host'), account = host.querySelector('details'), summary = account.querySelector('summary'), hub = f.window.TrellisMemberHub.install(f.ui); // CHANGE
    await hub.open({ view: 'profile', anchor: summary }); await tick(); const field = f.window.document.querySelector('[data-profile-field=aboutMe]'); field.value = 'Unfinished profile'; field.focus(); // CHANGE
    const choose = label => [...f.window.document.querySelectorAll('.trellis-member-exit-prompt button')].find(button => button.textContent === label).click(); // CHANGE
    summary.click(); await tick(); assert.equal(account.open, false); assert.equal(hub.getState().visible, true); choose('Continue editing'); await tick(); assert.equal(account.open, false); assert.equal(field.isConnected, true); assert.equal(f.window.document.activeElement, field); // CHANGE
    summary.click(); await tick(); choose('Discard'); await tick(); assert.equal(account.open, true); assert.equal(hub.getState().visible, false); // CHANGE
}); // CHANGE

/** Render the real Home controls with a connected identity fixture. */ // NEW
async function loginFixture() { // NEW
    const f = fixture(); // NEW
    f.window.trellisIdentity.list = async () => ({ identities: [{ id: 'alice', username: 'Alice' }], session: await f.window.trellisIdentity.getSession() }); // NEW
    f.window.TrellisGardenHome.attachSplash({ container: f.window.document.getElementById('splash'), isTrellisLicenseWizardComplete: () => true }, f.ui); // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); // NEW
    await new Promise(resolve => setImmediate(resolve)); f.calls.length = 0; // CHANGE
    f.find = label => [...f.window.document.querySelectorAll('button')].find(button => button.textContent === label); // NEW
    f.tick = () => new Promise(resolve => setImmediate(resolve)); // NEW
    return f; // NEW
} // NEW

/** Drive the real disclosure and account bridge without depending on its internal view state. */ // NEW
async function accountFixture(session = { identityId: 'alice', generation: 1, username: 'Alice' }) { // NEW
    const f = fixture(); f.setSession(session); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); // NEW
    const state = f.ui.__trellisGardenHome, account = state.accountHost.querySelector('details'), summary = account.querySelector('summary'); // NEW
    const find = label => [...state.accountHost.querySelectorAll('button')].find(control => control.textContent === label); // NEW
    summary.click(); await tick(); return { ...f, state, account, summary, find }; // NEW
} // NEW

test('account actions replace their views without duplicating controls, devices, or library state', async () => { // NEW
    const f = await accountFixture(); let reads = 0, release; // NEW
    f.window.trellisIdentity.getDevices = () => { reads++; return new Promise(resolve => { release = resolve; }); }; // NEW
    f.state.searchControl.value = 'draft filter'; f.state.searchControl.dispatchEvent(new f.window.Event('input')); f.state.projectsBody.scrollTop = 73; // NEW
    const rows = f.state.privateRows, menu = f.account.querySelector('.trellis-account-panel'); // NEW
    assert.match(menu.textContent, /Member hub/); assert.equal(f.find('Identity settings'), undefined); assert.equal(f.state.panel.hidden, true); // CHANGE
    const manage = f.find('Manage devices'); manage.click(); manage.click(); assert.equal(reads, 1); // NEW
    release([{ id: 'one', name: 'My laptop', kind: 'desktop' }]); await tick(); // NEW
    assert.equal(menu.querySelectorAll('.trellis-account-device').length, 1); f.find('Back').click(); // NEW
    for (let index = 0; index < 3; index++) { f.summary.click(); f.summary.click(); await tick(); } // NEW
    assert.equal([...menu.querySelectorAll('button')].filter(node => node.textContent === 'Change password').length, 1); // NEW
    f.find('Manage devices').click(); assert.equal(reads, 2); release([{ id: 'one', name: 'My laptop', kind: 'desktop' }]); await tick(); // NEW
    assert.equal(menu.querySelectorAll('.trellis-account-device').length, 1); assert.equal(f.state.privateRows, rows); // NEW
    assert.equal(f.state.searchControl.value, 'draft filter'); // CHANGE assert.equal(f.state.projectsBody.scrollTop, 73); assert.equal(f.ui.dialogs.length, 1); // NEW
}); // NEW

for (const dismissal of ['escape', 'outside', 'username', 'cancel', 'focus']) test('account password drafts clear on ' + dismissal + ' while dismissal preserves its target', async () => { // NEW
    const f = await accountFixture(); f.find('Change password').click(); // NEW
    const fields = [...f.account.querySelectorAll('input')]; fields.forEach(field => { field.value = 'draft secret'; }); fields[0].focus(); // NEW
    if (dismissal === 'escape') { // NEW
        const event = new f.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }); fields[0].dispatchEvent(event); // NEW
        assert.equal(event.defaultPrevented, true); assert.equal(f.window.document.activeElement, f.summary); // NEW
    } else if (dismissal === 'outside') { f.state.trashTab.click(); assert.equal(f.state.view, 'trash'); } // NEW
    else if (dismissal === 'username') f.summary.click(); // NEW
    else if (dismissal === 'focus') f.state.searchControl.focus(); // NEW
    else f.find('Cancel').click(); // NEW
    assert.ok(fields.every(field => field.value === '')); assert.equal(f.account.querySelector('form'), null); // NEW
    assert.equal(f.account.open, dismissal === 'cancel'); assert.equal(f.state.panel.hidden, true); // NEW
    if (!f.account.open) f.summary.click(); f.find('Change password').click(); // NEW
    assert.ok([...f.account.querySelectorAll('input')].every(field => field.value === '')); // NEW
}); // NEW

test('background account refresh preserves a password draft and its focus', async () => { // NEW
    const f = await accountFixture(); f.find('Change password').click(); const field = f.account.querySelector('input'); field.value = 'draft'; field.focus(); // NEW
    const session = { identityId: 'alice', generation: 1, username: 'Alice', passwordConflict: true }; f.setSession(session); await f.emitStatus({ session }); // NEW
    assert.equal(f.state.accountHost.querySelector('input'), field); assert.equal(field.value, 'draft'); assert.equal(f.window.document.activeElement, field); // NEW
    assert.match(f.state.accountHost.querySelector('[role=status]').textContent, /Password changes conflict/); // NEW
    assert.ok(f.find('Resolve password conflict')); // NEW
}); // NEW

test('submitted password changes survive dismissal and report completion without reopening or duplicate submission', async () => { // NEW
    const f = await accountFixture(); let release, calls = 0; const copied = []; // NEW
    f.window.electron = { request(payload, success) { copied.push(payload); success(); } }; // NEW
    f.window.trellisIdentity.changePassword = payload => { calls++; assert.equal(payload.password, 'new secret'); return new Promise(resolve => { release = resolve; }); }; // NEW
    f.find('Change password').click(); const form = f.account.querySelector('form'), fields = [...form.querySelectorAll('input')]; // NEW
    fields[0].value = 'old secret'; fields[1].value = 'new secret'; fields[0].focus(); form.dispatchEvent(new f.window.Event('submit', { cancelable: true })); form.dispatchEvent(new f.window.Event('submit', { cancelable: true })); // NEW
    assert.equal(calls, 1); assert.ok(f.account.contains(f.window.document.activeElement)); // NEW
    f.window.document.activeElement.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); // NEW
    assert.equal(f.account.open, false); assert.ok(fields.every(field => field.value === '')); f.summary.click(); // NEW
    assert.match(f.account.textContent, /Changing password/); assert.equal(f.find('Change password').disabled, true); f.summary.click(); // NEW
    release({ persistenceWarning: 'Remembered login unavailable.' }); await tick(); // NEW
    assert.equal(f.account.open, false); assert.match(f.account.textContent, /Password changed/); assert.equal(f.find('Change password').disabled, false); // NEW
    assert.equal(f.state.accountHost.querySelector('[role=status]').textContent, 'Remembered login unavailable.'); // NEW
    f.find('Copy login reminder').click(); await tick(); assert.match(copied[0].data, /Password: new secret/); assert.equal(f.state.reminder, null); // NEW
}); // NEW

test('failed password submissions retain an open form and can be retried to resolve conflicts', async () => { // NEW
    const session = { identityId: 'alice', generation: 1, username: 'Alice', passwordConflict: true }, f = await accountFixture(session); let calls = 0; // NEW
    f.window.trellisIdentity.changePassword = async payload => { calls++; assert.equal(payload.resolveConflict, true); if (calls === 1) throw new Error('Incorrect password.'); return { session: { ...session, passwordConflict: false } }; }; // NEW
    f.find('Change password').click(); const form = f.account.querySelector('form'); form.querySelector('input').value = 'typed'; // NEW
    f.find('Resolve password conflict').click(); await tick(); assert.match(f.account.textContent, /Incorrect password/); // NEW
    assert.equal(f.account.querySelector('form'), form); assert.equal(form.querySelector('input').value, 'typed'); assert.equal(f.find('Resolve password conflict').disabled, false); // NEW
    f.find('Resolve password conflict').click(); await tick(); assert.equal(calls, 2); assert.equal(f.account.querySelector('form'), null); assert.equal(f.state.session.passwordConflict, false); // NEW
}); // NEW

for (const change of ['logout', 'identity', 'generation', 'library']) test('obsolete account work is ignored after ' + change, async () => { // NEW
    const f = await accountFixture(); let release; f.window.trellisIdentity.changePassword = () => new Promise(resolve => { release = resolve; }); // NEW
    f.find('Change password').click(); const form = f.account.querySelector('form'); form.querySelectorAll('input')[1].value = 'obsolete'; form.dispatchEvent(new f.window.Event('submit', { cancelable: true })); // NEW
    if (change === 'library') f.ui.hideDialog(); // NEW
    else { const session = change === 'logout' ? null : { identityId: change === 'identity' ? 'bob' : 'alice', generation: 2, username: 'Current' }; f.setSession(session); await f.emitStatus({ session }); } // NEW
    release({ persistenceWarning: 'Obsolete warning.' }); await tick(); // NEW
    assert.equal(f.state.reminder, null); assert.doesNotMatch(f.state.projectsRoot.textContent, /Obsolete warning|Password changed/); // NEW
    assert.ok([...form.querySelectorAll('input')].every(field => field.value === '')); // NEW
}); // NEW

test('account device setup mounts the native QR workflow without file dialogs', async () => { // CHANGE
    const f = await accountFixture(), mounted = []; f.window.TrellisConnections = { mount(host, options) { mounted.push({ host, options }); host.textContent = 'Matching confirmation code'; return () => {}; } }; // CHANGE
    f.window.electron = { request() { throw Error('Manual file dialogs must not be used.'); } }; f.find('Connect a device').click(); await tick(); assert.equal(mounted[0].options.role, 'author'); assert.match(f.account.textContent, /Matching confirmation code/); assert.equal(f.find('Approve a device request'), undefined); // CHANGE
}); // CHANGE

test('device lists handle empty, failed, and successful reads and retain removal confirmation', async () => { // NEW
    const f = await accountFixture(); let attempt = 0, removes = 0, confirmed = false; // NEW
    f.window.confirm = () => confirmed; f.window.trellisIdentity.getDevices = async () => { attempt++; if (attempt === 1) throw new Error('Device list unavailable.'); return attempt === 2 ? [] : [{ id: 'one', name: 'Laptop', kind: 'desktop' }]; }; // NEW
    f.window.trellisIdentity.removeDevice = async () => { removes++; }; // NEW
    f.find('Manage devices').click(); await tick(); assert.match(f.account.textContent, /Device list unavailable/); f.find('Back').click(); // NEW
    f.find('Manage devices').click(); await tick(); assert.match(f.account.textContent, /No paired devices/); f.find('Back').click(); // NEW
    f.find('Manage devices').click(); await tick(); f.find('Remove device').click(); await tick(); assert.equal(removes, 0); // NEW
    confirmed = true; f.find('Remove device').click(); await tick(); assert.equal(removes, 1); assert.equal(f.account.querySelectorAll('.trellis-account-device').length, 0); // NEW
    assert.match(f.account.textContent, /Device removed/); // NEW
}); // NEW

test('account invalidation removes the current device-connection presentation', async () => { // CHANGE
    const f = await accountFixture(); let host; f.window.TrellisConnections = { mount(value) { host = value; host.textContent = 'Private confirmation code'; return () => {}; } }; f.find('Connect a device').click(); await tick(); f.setSession(null); await f.emitStatus({ session: null }); assert.equal(host.isConnected, false); assert.doesNotMatch(f.window.document.body.textContent, /Private confirmation code/); // CHANGE
}); // CHANGE

test('dismissed device reads cannot repopulate the overview and logout remains directly available', async () => { // NEW
    const f = await accountFixture(); let release, locks = 0; f.window.trellisIdentity.getDevices = () => new Promise(resolve => { release = resolve; }); // NEW
    f.window.trellisIdentity.lock = async () => { locks++; }; f.find('Manage devices').click(); f.find('Back').click(); // NEW
    release([{ id: 'late', name: 'Late device', kind: 'desktop' }]); await tick(); // NEW
    assert.equal(f.account.querySelector('.trellis-account-device'), null); assert.equal(f.find('Manage devices').disabled, false); // NEW
    f.find('Log out').click(); await tick(); assert.equal(locks, 1); // NEW
}); // NEW

for (const flow of ['Log in', 'Create identity']) { // NEW
    for (const checked of [true, false]) { // NEW
        test(`${flow} defaults to remembered login, sends ${checked}, and retains a failure notice`, async () => { // NEW
            const f = await loginFixture(), calls = []; // NEW
            const warning = 'You’re logged in, but Trellis couldn’t keep you logged in. Enter your password next time.'; // NEW
            const authenticate = async payload => { calls.push(payload); f.setSession({ identityId: 'alice', username: 'Alice' }); return { ok: true, persistenceWarning: warning }; }; // NEW
            f.window.trellisIdentity.create = authenticate; f.window.trellisIdentity.unlock = authenticate; // NEW
            f.window.trellisIdentity.importSetup = async payload => { assert.equal(payload.password, 'sample-password'); return { identityId: 'alice' }; }; // NEW
            f.window.electron = { request(payload, success) { if (payload.action === 'showOpenDialog') success(['approved.json']); else if (payload.action === 'readFile') success('{}'); else success(); } }; // NEW
            f.find(flow).click(); // NEW
            const keep = f.window.document.querySelector('input[type=checkbox]'), password = f.window.document.querySelector('input[type=password]'); // NEW
            assert.equal(keep.checked, true); assert.equal(keep.getAttribute('aria-label'), 'Keep me logged in on this device'); // NEW
            assert.equal(keep.parentNode.tagName, 'LABEL'); assert.match(keep.parentNode.textContent, /Keep me logged in on this device/); assert.equal(keep.parentNode.querySelector('small').textContent, 'Clear this on a shared computer.'); // NEW
            assert.equal(password.closest('form'), keep.closest('form')); assert.equal(keep.parentNode.previousElementSibling, flow === 'Create identity' ? password.parentNode.nextElementSibling : password.parentNode); // NEW
            keep.parentNode.click(); assert.equal(keep.checked, false); // NEW: native label activation toggles the control.
            keep.focus(); assert.equal(f.window.document.activeElement, keep); // NEW: the native checkbox remains keyboard focusable.
            keep.checked = checked; password.value = 'sample-password'; // NEW
            const name = f.window.document.querySelector('input[aria-label=Username]'); if (name) name.value = 'Alice'; // NEW
            if (flow === 'Create identity') await chooseHomeCity(f); // CHANGE
            const form = keep.closest('form'); // NEW
            form.dispatchEvent(new f.window.Event('submit', { bubbles: true, cancelable: true })); await f.tick(); // NEW: Enter uses the form's submit event.
            assert.equal(calls.length, 1); assert.equal(calls[0].keepLoggedIn, checked); assert.equal(calls[0].password, 'sample-password'); // NEW
            if (flow === 'Create identity') assert.equal(calls[0].username, 'Alice'); else assert.equal(calls[0].identityId, 'alice'); // NEW
            assert.equal(password.value, ''); assert.match(f.ui.__trellisGardenHome.accountHost.textContent, /Alice/); // NEW
            assert.equal(f.window.document.querySelector('[role=status]').textContent, warning); // NEW
            f.ui.__trellisGardenHome.projectLoadHeaders.private.reload.click(); await f.tick(); // NEW
            assert.equal(f.window.document.querySelector('[role=status]').textContent, warning); // NEW: subsequent logged-in redraws retain the notice.
            if (flow === 'Create identity') assert.ok(f.find('Copy login reminder')); // CHANGE: refreshing projects preserves the explicit reminder action. // NEW: navigating away uses the existing reminder lifetime.
        }); // NEW
    } // NEW
} // NEW

test('login button sends the checkbox value and authentication failure leaves the form usable', async () => { // NEW
    const f = await loginFixture(); let attempts = 0; // NEW
    f.window.trellisIdentity.unlock = async payload => { attempts++; assert.equal(payload.keepLoggedIn, true); if (attempts === 1) throw new Error('Incorrect password.'); f.setSession({ identityId: 'alice', username: 'Alice' }); return { ok: true }; }; // NEW
    f.find('Log in').click(); const password = f.window.document.querySelector('input[type=password]'); password.value = 'sample'; // NEW
    f.find('Log in').click(); await f.tick(); // NEW
    assert.match(f.window.document.querySelector('.trellis-home-panel').textContent, /Incorrect password/); assert.equal(password.value, 'sample'); // NEW
    f.find('Log in').click(); await f.tick(); assert.equal(attempts, 2); assert.equal(password.value, ''); // NEW
    assert.equal(f.window.document.querySelector('[role=status]'), null); // NEW
}); // NEW

test('connecting an existing identity uses automatic enrollment without asking for its password', async () => { // CHANGE
    const f = await loginFixture(); let mounted; f.window.TrellisConnections = { mount(host, options) { mounted = { host, options }; host.append(f.window.document.createElement('section')); return () => {}; } }; f.window.electron = { request() { throw Error('Manual setup import must not be used.'); } }; // CHANGE
    f.find('Connect existing identity').click(); await f.tick(); assert.equal(mounted.options.role, 'requester'); assert.equal(f.window.document.querySelector('input[type=password]'), null); assert.equal(f.find('Import approved setup'), undefined); assert.equal(typeof mounted.options.onComplete, 'function'); // CHANGE
}); // CHANGE

test('received identity invalidation returns settings to login and preserves the unsaved document', async () => { // NEW
    const f = await loginFixture(), draft = { isModified: () => true }; let logouts = 0; // NEW
    f.setCurrent(draft); f.setSession({ identityId: 'alice', username: 'Alice' }); // NEW
    await f.emitStatus({ session: await f.window.trellisIdentity.getSession() }); // NEW
    f.window.Trellis = { users: { getCurrentUser: () => ({ portableIdentityId: 'alice' }), clearSession: () => { logouts++; } } }; // NEW
    f.ui.__trellisGardenHome.accountHost.querySelector('summary').click(); f.setSession(null); await f.emitStatus({ session: null }); // CHANGE
    assert.equal(logouts, 1); assert.equal(f.ui.getCurrentFile(), draft); assert.deepEqual(f.calls, []); // NEW
    assert.ok(f.find('Log in')); assert.equal(f.window.document.querySelector('[role=status]'), null); // NEW
}); // NEW

test('a delayed identity-list response cannot erase an opened login form', async () => { // NEW
    const f = await loginFixture(); let release; // NEW
    f.window.trellisIdentity.list = () => new Promise(resolve => { release = resolve; }); // NEW
    const refreshing = f.emitStatus({ session: { identityId: 'changed', username: 'Changed' } }); // NEW
    f.find('Log in').click(); const password = f.window.document.querySelector('input[type=password]'), keep = f.window.document.querySelector('input[type=checkbox]'); // NEW
    password.value = 'typed-password'; keep.checked = false; // NEW
    release({ identities: [{ id: 'alice', username: 'Alice' }], session: null }); await refreshing; // NEW
    assert.equal(password.isConnected, true); assert.equal(password.value, 'typed-password'); assert.equal(keep.isConnected, true); assert.equal(keep.checked, false); // NEW
}); // NEW

/** Select a catalog city through the production country/region picker. */ // CHANGE
async function chooseHomeCity(f, host = f.window.document) { // CHANGE
    const picker = host.querySelector('.trellis-city-picker'); picker.open = true; await tick(); // CHANGE
    const search = picker.querySelector('input'); search.value = 'Test home'; search.dispatchEvent(new f.window.Event('input')); // CHANGE
    [...picker.querySelectorAll('button')].find(node => node.textContent === 'Test home').click(); // CHANGE
} // CHANGE
const tick = () => new Promise(resolve => setImmediate(resolve)); // CHANGE: the shared scheduler drains hidden-window work; visible-frame tests supply their own animation frames.

/** Keep library reads replaceable so empty-state tests exercise real refresh and identity transitions. */ // NEW
async function emptyLibraryFixture() { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); // NEW
    f.window.trellisGardenCommunities = { list: async () => ({ communities: [] }), listRequests: async () => ({ requests: [] }) }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); return { ...f, state: f.ui.__trellisGardenHome }; // NEW
} // NEW

test('empty library controls use one garden action across filters and keep communities separate', async () => {
    const f = await emptyLibraryFixture(), state = f.state, trigger = state.allRows.querySelector('.trellis-library-empty-action');
    assert.equal(trigger.getAttribute('aria-label'), 'Create Garden Project');
    assert.deepEqual(Array.from(state.creationButtons, control => control.textContent), ['Create Garden Project', 'Garden community']);
    trigger.focus(); state.projectLoadHeaders.requests.reload.click(); await tick();
    assert.equal(state.allRows.querySelector('.trellis-library-empty-action'), trigger); assert.equal(f.window.document.activeElement, trigger);
    for (const kind of ['all', 'private', 'shared']) {
        state.setProjectView(kind);
        const link = state[kind + 'Rows'].querySelector('.trellis-library-empty-action');
        assert.equal(link.tagName, 'BUTTON'); assert.equal(link.type, 'button'); assert.equal(link.textContent, '＋ Create Garden Project');
        link.focus(); link.click(); assert.equal(state.creationForm.closest('[role=group]').getAttribute('aria-label'), 'Create Garden Project');
        [...state.creationForm.querySelectorAll('button')].find(control => control.textContent === 'Cancel').click(); assert.equal(f.window.document.activeElement, link);
    }
    const communityLink = state.communityNavigation.querySelector('.trellis-library-empty-action'); communityLink.click(); // NEW
    assert.equal(state.actionPanel.getAttribute('aria-label'), 'Create Garden Community'); // NEW
    [...state.actionPanel.querySelectorAll('button')].find(control => control.textContent === 'Cancel').click(); // NEW
    state.communitiesRows.querySelector('.trellis-library-empty-action').click(); assert.equal(state.actionPanel.getAttribute('aria-label'), 'Create Garden Community'); // NEW
    assert.equal(state.creationButtons.length, 2); assert.equal(state.requestsRows.querySelector('.trellis-library-empty-action'), null); assert.equal(state.trashRows.querySelector('.trellis-library-empty-action'), null); // NEW
}); // NEW

test('empty creation links wait for successful relevant reads and disappear immediately on reload', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice' }); let finishLibrary, finishRequests; // NEW
    f.window.trellisGardenLibrary.list = () => new Promise(resolve => { finishLibrary = resolve; }); // NEW
    f.window.trellisGardenCommunities = { list: async () => ({ communities: [] }), listRequests: () => new Promise(resolve => { finishRequests = resolve; }) }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; // NEW
    for (const kind of ['all', 'private', 'shared']) assert.equal(state[kind + 'Rows'].querySelector('.trellis-library-empty-action'), null); // NEW
    assert.ok(state.communityNavigation.querySelector('.trellis-library-empty-action')); // NEW
    finishLibrary({ gardens: [] }); await tick(); // NEW
    assert.equal(state.sectionLoads.requests.loading, true); for (const kind of ['all', 'private', 'shared']) assert.ok(state[kind + 'Rows'].querySelector('.trellis-library-empty-action')); // NEW
    f.window.trellisGardenLibrary.list = async () => { throw Error('offline'); }; state.projectLoadHeaders.private.reload.click(); // NEW
    assert.equal(state.privateRows.querySelector('.trellis-library-empty-action'), null); assert.equal(state.allRows.querySelector('.trellis-library-empty-action'), null); await tick(); // NEW
    assert.match(state.projectLoadHeaders.private.status.textContent, /Reload failed: offline/); assert.equal(state.privateRows.querySelector('.trellis-library-empty-action'), null); assert.match(state.privateRows.textContent, /Use Reload/); // NEW
    assert.ok(state.sharedRows.querySelector('.trellis-library-empty-action')); // NEW
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [] }); state.projectLoadHeaders.private.reload.click(); await tick(); // NEW
    assert.ok(state.privateRows.querySelector('.trellis-library-empty-action')); assert.ok(state.allRows.querySelector('.trellis-library-empty-action')); finishRequests({ requests: [] }); await tick(); // NEW
}); // NEW

test('community load completion and failed empty retries update sidebar and unified creation links', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice' }); let finishCommunities; // NEW
    f.window.trellisGardenCommunities = { list: () => new Promise(resolve => { finishCommunities = resolve; }), listRequests: async () => ({ requests: [] }) }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; // NEW
    assert.equal(state.communityNavigation.querySelector('.trellis-library-empty-action'), null); assert.equal(state.allRows.querySelector('.trellis-library-empty-action'), null); assert.ok(state.privateRows.querySelector('.trellis-library-empty-action')); // NEW
    finishCommunities({ communities: [] }); await tick(); assert.ok(state.communityNavigation.querySelector('.trellis-library-empty-action')); assert.ok(state.allRows.querySelector('.trellis-library-empty-action')); // NEW
    f.window.trellisGardenCommunities.list = async () => ({ communities: [], errors: ['directory unavailable'] }); state.projectLoadHeaders.communities.reload.click(); // NEW
    assert.equal(state.communityNavigation.querySelector('.trellis-library-empty-action'), null); await tick(); // NEW
    assert.equal(state.communityNavigation.querySelector('.trellis-library-empty-action'), null); assert.equal(state.allRows.querySelector('.trellis-library-empty-action'), null); // NEW
    f.window.trellisGardenCommunities.list = async () => ({ communities: [] }); state.projectLoadHeaders.communities.reload.click(); await tick(); assert.ok(state.communityNavigation.querySelector('.trellis-library-empty-action')); // NEW
}); // NEW

test('search misses clear the current query and populated or access-removed sections have no create link', async () => { // NEW
    const f = await emptyLibraryFixture(), state = f.state; let gardens = [{ diagramId: 'private', name: 'Kitchen garden' }, { diagramId: 'shared', name: 'Shared plot', shared: true }]; // NEW
    f.window.trellisGardenLibrary.list = async () => ({ gardens }); state.projectLoadHeaders.all.reload.click(); await tick(); // NEW
    for (const kind of ['all', 'private', 'shared']) { // NEW
        state.setProjectView(kind); assert.equal(state[kind + 'Rows'].querySelector('.trellis-library-empty-action'), null); // NEW
        state.searchControl.value = 'missing'; state.searchControl.dispatchEvent(new f.window.Event('input')); // NEW
        const clear = state[kind + 'Rows'].querySelector('.trellis-library-empty-action'); assert.equal(clear.textContent, 'Clear search'); clear.click(); // NEW
        assert.equal(state.searchControl.value, ''); assert.equal(f.window.document.activeElement, state.searchControl); assert.ok(state[kind + 'Rows'].querySelector('.trellis-library-project')); // NEW
    } // NEW
    gardens = []; state.projectLoadHeaders.all.reload.click(); await tick(); assert.ok(state.allRows.querySelector('.trellis-library-empty-action')); // NEW
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [], accessNotices: [removedNotice({ display: { name: 'Removed plot', classification: 'shared' } })] }); state.projectLoadHeaders.shared.reload.click(); await tick(); // NEW
    assert.ok(state.sharedRows.querySelector('[data-access-loss]')); assert.equal(state.sharedRows.querySelector('.trellis-library-empty-action'), null); assert.equal(state.allRows.querySelector('.trellis-library-empty-action'), null); // NEW
}); // NEW

test('community subsection links independently reuse admission, clear searches and follow loading state', async () => { // NEW
    const f = await emptyLibraryFixture(), state = f.state; let joined = false; // NEW
    f.window.trellisGardenCommunities.list = async () => ({ communities: [{ id: 'c', name: 'Neighborhood', gardens: [{ diagramId: 'g', name: 'Community plot', joined }] }] }); // NEW
    state.projectLoadHeaders.communities.reload.click(); await tick(); browseCommunity(state, 'c'); // NEW
    for (const value of [false, true]) { // NEW
        joined = value; state.projectLoadHeaders.communities.reload.click(); assert.equal(state.communitiesRows.querySelector('.trellis-library-empty-action'), null); await tick(); // NEW
        const links = state.communitiesRows.querySelectorAll('.trellis-library-empty-action'); assert.equal(links.length, 1); assert.equal(links[0].textContent, 'Click to add a garden'); // NEW
        assert.ok(links[0].closest('[data-project-details="community:c:' + (joined ? 'not-joined' : 'joined') + '"]')); links[0].click(); // NEW
        assert.equal(state.actionPanel.getAttribute('aria-label'), 'Add garden to Neighborhood'); assert.ok([...state.actionPanel.querySelector('select').options].some(option => option.value === '__new')); // NEW
        [...state.actionPanel.querySelectorAll('button')].find(control => control.textContent === 'Cancel').click(); // NEW
    } // NEW
    state.searchControl.value = 'missing'; state.searchControl.dispatchEvent(new f.window.Event('input')); const clear = state.communitiesRows.querySelector('.trellis-library-empty-action'); // NEW
    assert.equal(clear.textContent, 'Clear search'); clear.click(); assert.equal(state.searchControl.value, ''); assert.ok(state.communitiesRows.querySelector('[data-community-id=c]')); // NEW
    f.window.trellisGardenCommunities.list = async () => { throw Error('offline'); }; state.projectLoadHeaders.communities.reload.click(); await tick(); assert.equal(state.communitiesRows.querySelector('.trellis-library-empty-action'), null); // NEW
}); // NEW

test('empty-state creation follows identity changes and remains available without the community bridge', async () => { // NEW
    const f = await emptyLibraryFixture(), state = f.state; f.setSession(null); await f.emitStatus({ session: null }); await tick(); // NEW
    assert.equal(state.projectsRoot.querySelector('.trellis-library-empty-action'), null); // NEW
    const bob = { identityId: 'bob', username: 'Bob' }; f.setSession(bob); await f.emitStatus({ session: bob }); await tick(); assert.ok(state.allRows.querySelector('.trellis-library-empty-action')); // NEW
    const standalone = fixture(); standalone.setSession(bob); standalone.window.TrellisGardenHome.showProjects(standalone.ui); await tick(); // NEW
    assert.ok(standalone.ui.__trellisGardenHome.allRows.querySelector('.trellis-library-empty-action')); // NEW
}); // NEW
const foldStorageKey = identity => 'trellis.gardenProjects.folds.v1.' + (identity ? 'identity:' + identity : 'signed-out'); // NEW
test('sidebar navigation preserves mounted drafts and scrolling with accessible keyboard navigation', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice' }); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; // CHANGE
    state.setProjectView('private'); state.creationButtons.find(control => control.dataset.quickstartProjectKind === 'project').click(); const form = state.creationForm; form.querySelector('input').value = 'Unsaved garden'; state.projectsBody.scrollTop = 42; // CHANGE
    state.projectTabs.shared.click(); assert.ok(form.closest('[hidden]')); state.projectTabs.private.click(); assert.equal(state.creationForm, form); assert.equal(form.querySelector('input').value, 'Unsaved garden'); assert.equal(state.projectsBody.scrollTop, 42); // CHANGE
    state.projectTabs.private.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true })); assert.equal(f.window.document.activeElement, state.projectTabs.trash); state.projectTabs.trash.click(); // CHANGE
    assert.equal(state.projectTab, 'trash'); assert.deepEqual([...state.projectsRoot.querySelectorAll('[aria-current=page]')].map(node => node.dataset.libraryTab), ['trash']); assert.deepEqual(Object.entries(state.projectSections).filter(([, node]) => !node.hidden).map(([key]) => key), ['trash']); // CHANGE
}); // CHANGE

test('last garden tab survives reopening, storage failure and identity changes without remembering Trash', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); let state = f.ui.__trellisGardenHome; // CHANGE
    state.setProjectView('private'); state.setProjectView('trash'); f.ui.hideDialog(); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); assert.equal(state.projectTab, 'private'); // CHANGE
    const bob = { identityId: 'bob', username: 'Bob' }; f.setSession(bob); await f.emitStatus({ session: bob }); await tick(); assert.equal(state.projectTab, 'all'); // CHANGE
    const alice = { identityId: 'alice', username: 'Alice' }; f.setSession(alice); await f.emitStatus({ session: alice }); await tick(); assert.equal(state.projectTab, 'private'); // CHANGE
    const restarted = fixture(); restarted.setSession(alice); restarted.window.localStorage.setItem('trellis.gardenProjects.tab.v1.alice', 'private'); restarted.window.TrellisGardenHome.showProjects(restarted.ui); await tick(); assert.equal(restarted.ui.__trellisGardenHome.projectTab, 'private'); // CHANGE
    Object.defineProperty(f.window, 'localStorage', { value: { getItem() { throw Error('blocked'); }, setItem() { throw Error('full'); } } }); state.setProjectView('shared'); f.ui.hideDialog(); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); assert.equal(state.projectTab, 'shared'); // CHANGE
}); // CHANGE

test('search remains visible, remembers each scope query and survives smaller catalogs', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice' }); let gardens = Array.from({ length: 12 }, (_, i) => ({ diagramId: 'g' + i, name: (i % 2 ? 'Apple ' : 'Pear ') + i, classification: i < 6 ? 'private' : 'shared' })); // CHANGE
    f.window.trellisGardenLibrary.list = async () => ({ gardens }); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; // CHANGE
    state.setProjectView('private'); state.searchControl.value = 'Apple'; state.searchControl.dispatchEvent(new f.window.Event('input')); assert.equal(state.privateRows.querySelectorAll('.trellis-home-garden').length, 3); // CHANGE
    state.setProjectView('shared'); assert.equal(state.searchControl.value, ''); state.searchControl.value = 'Pear'; state.searchControl.dispatchEvent(new f.window.Event('input')); state.setProjectView('private'); assert.equal(state.searchControl.value, 'Apple'); // CHANGE
    gardens = gardens.filter(garden => garden.diagramId !== 'g5'); state.projectLoadHeaders.private.reload.click(); await tick(); assert.equal(state.searchField.hidden, false); assert.equal(state.searchControl.value, 'Apple'); assert.equal(state.privateRows.querySelectorAll('.trellis-home-garden').length, 2); // CHANGE
    state.setProjectView('shared'); assert.equal(state.searchControl.value, 'Pear'); // CHANGE
}); // CHANGE

test('explicit New reveals All gardens from Trash without discarding its mounted library', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome, panel = state.projectsRoot; // CHANGE
    state.setProjectView('trash'); f.window.TrellisGardenHome.showProjects(f.ui, { focus: 'create' }); await tick(); assert.equal(state.projectsRoot, panel); assert.equal(state.projectTab, 'all'); assert.equal(f.window.document.activeElement, state.creationForm.querySelector('input')); // CHANGE
}); // CHANGE

test('combined splash action opens the library once and preserves local access, creation gates, focus and origin', async () => { // CHANGE
    for (const signedIn of [false, true]) { // CHANGE
        const f = fixture(); if (signedIn) f.setSession({ identityId: 'alice', username: 'Alice' }); // CHANGE
        f.window.trellisGardenLibrary.listLocal = async () => ({ folder: '/local', gardens: [{ path: '/local/garden', name: 'Local garden', source: 'local', available: true }] }); // CHANGE
        const container = f.window.document.getElementById('splash'); f.window.TrellisGardenHome.attachSplash({ container, isTrellisLicenseWizardComplete: () => true }, f.ui); await tick(); // NEW
        f.window.TrellisGardenHome.attachSplash({ container, isTrellisLicenseWizardComplete: () => true }, f.ui); // CHANGE
        const launcher = container.querySelector('[data-project-launcher=open]'); let baseNew = 0; launcher.addEventListener('click', () => { baseNew++; }); launcher.focus(); assert.equal(f.window.document.activeElement, launcher); // CHANGE
        launcher.click(); await tick(); // CHANGE
        assert.equal(f.window.document.querySelectorAll('.trellis-projects-root').length, 1); // NEW
        const state = f.ui.__trellisGardenHome; assert.equal(state.focus, 'open'); assert.equal(baseNew, 0); assert.equal(f.calls.filter(call => call === 'hide').length, 1); // CHANGE
        assert.match(state.localRows.textContent, /garden/); assert.equal(f.window.document.activeElement.closest('[hidden]'), null); // CHANGE // CHANGE
        assert.ok(state.creationButtons.every(node => node.disabled === !signedIn)); // CHANGE
        f.ui.__trellisGardenHome.libraryFooter.querySelector('[data-trellis-quickstart=mode-close]').click(); await new Promise(resolve => setTimeout(resolve, 10)); // NEW
        assert.equal(f.window.document.querySelector('.trellis-projects-root'), null); assert.ok(f.window.document.getElementById('splash')); // NEW
    } // NEW
}); // NEW
test('shared rows, private sources, deduplication, and Unknown seeds render without distance bands', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); // NEW
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [ // NEW
        { diagramId: 'near', path: '/near', name: 'Nearby', available: true, classification: 'shared', userCount: 2, seeds: 3, distanceKm: 24.9 }, // NEW
        { diagramId: 'far', path: '/far', name: 'Far away', available: true, classification: 'shared', userCount: 4, seeds: null, distanceKm: 100 }, // NEW
        { diagramId: 'unknown', name: 'No location', available: false, classification: 'shared', userCount: null, seeds: null, distanceKm: null }, // NEW
        { diagramId: 'private', path: '/private', name: 'Private library', available: true, classification: 'private', source: 'library' } // NEW
    ] }); // NEW
    f.window.trellisGardenLibrary.listLocal = async () => ({ folder: '/local', gardens: [{ path: '/private', name: 'Duplicate file', source: 'local', available: true }, { path: '/local/file', name: 'Local file', source: 'local', available: true }, { diagramId: 'private', path: '/copied', name: 'Duplicate project identity', source: 'local', available: true }] }); // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); // NEW
    const root = f.window.document.querySelector('.trellis-projects-root'), shared = f.ui.__trellisGardenHome.sharedRows; // NEW
    assert.equal(shared.querySelector('.trellis-city-group > h4'), null); // CHANGE // CHANGE // NEW
    assert.match(shared.textContent, /2 users · 3 seeds/); assert.match(shared.textContent, /Seeds: Unknown/); // NEW
    assert.match(f.ui.__trellisGardenHome.localRows.textContent, /file/); assert.doesNotMatch(f.ui.__trellisGardenHome.privateRows.textContent, /Local file/); assert.match(f.ui.__trellisGardenHome.privateRows.textContent, /Private library.*Downloaded/); // NEW
    assert.equal(root.textContent.includes('Duplicate project identity'), false); assert.equal(root.textContent.includes('Duplicate file'), false); // CHANGE assert.equal(root.querySelector('.trellis-home-list'), null); // NEW
    const protocol = f.window.TrellisGardenHome; assert.deepEqual([0, 25, 100, 500, null].map(protocol.distanceBand), [0, 1, 2, 3, 4]); // NEW
}); // NEW
test('availability refresh preserves search input, row focus, expanded details, scroll, and login form input', async () => { // NEW
    const f = await loginFixture(), state = f.ui.__trellisGardenHome; // NEW
    f.window.trellisGardenLibrary.listLocal = async () => ({ folder: '/local', gardens: [{ path: '/local/a', name: 'Apple', source: 'local', available: true }] }); // NEW
    f.ui.__trellisGardenHome.projectLoadHeaders.local.reload.click(); await tick(); // NEW
    state.setProjectView('local'); const search = state.searchControl; search.value = 'a'; search.dispatchEvent(new f.window.Event('input')); // NEW
    assert.ok(state.localRows.querySelector('details[data-library-actions]')); // NEW
    const open = state.localRows.querySelector('button'); open.focus(); state.projectsBody.scrollTop = 123; // NEW
    f.ui.__trellisGardenHome.projectLoadHeaders.local.reload.click(); await tick(); assert.equal(f.window.document.activeElement.getAttribute('data-project-focus'), '/local/a:open'); // NEW
    assert.equal(search.value, 'a'); // CHANGE assert.equal(state.localRows.querySelector('details').open, true); assert.equal(state.projectsBody.scrollTop, 123); // NEW
    f.find('Log in').click(); const password = f.window.document.querySelector('input[type=password]'); password.value = 'keep typing'; // NEW
    await f.emitStatus({ session: null }); await tick(); assert.equal(password.isConnected, true); assert.equal(password.value, 'keep typing'); // NEW
}); // NEW
test('a failed identity library does not hide signed-out-capable local browsing', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); // NEW
    f.window.trellisGardenLibrary.list = async () => { throw new Error('Metadata unavailable'); }; // NEW
    f.window.trellisGardenLibrary.listLocal = async () => ({ folder: '/local', gardens: [{ path: '/local/a', name: 'Local project', source: 'local', available: true }] }); // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); // NEW
    assert.match(f.ui.__trellisGardenHome.localRows.textContent, /a/); assert.match(f.ui.__trellisGardenHome.projectLoadHeaders.private.status.textContent, /Metadata unavailable/); // CHANGE: failures remain section-local.
}); // NEW
function creationMechanics(f) { // NEW
    const children = [], seeded = [], invited = [], saved = [], completed = [], forms = []; // CHANGE
    const admin = { id: 'project-admin', name: 'Alice', admin: true }; // NEW
    f.window.trellisGardenLibrary.completeStarter = async input => { completed.push(input.path); if (mechanics.completeError) throw new Error(mechanics.completeError); return { ok: true }; }; // CHANGE
    const graph = { __trellisTaskManager: {}, __trellisRoadmapManager: {}, getDefaultParent: () => ({}), model: { getChildren: () => children }, setSelectionCell: garden => { graph.selected = garden; }, __trellisModules: { createModuleAtPoint: (_point, type, options) => { seeded.push(type); const garden = { starterAdminId: options?.starterAdminId, creationKind: graph.__trellisEditContext.current()?.kind, value: { getAttribute: name => name === 'garden_module' ? '1' : null } }; children.push(garden); return garden; } } }; // CHANGE
    let creationContext = null; graph.__trellisEditContext = { current: () => creationContext, scope(kind, operation) { const previous = creationContext; creationContext = { kind }; try { return operation(); } finally { creationContext = previous; } } }; // CHANGE: observe the factory's synchronous provenance through the real project creation orchestration.
    graph.__trellisStarterSettings = { isConfigured: garden => !!garden.configured, open: async (garden, setup, close) => { // CHANGE: model the mounted-and-focused readiness contract, independently of completion.
        if (mechanics.beforeSettings) await mechanics.beforeSettings(); setup.assertCurrent(); // NEW
        const panel = f.window.document.createElement('section'), name = f.window.document.createElement('input'); panel.append(name); // NEW
        f.ui.showDialog(panel, 460, 640, true, false); setup.onSettingsReady?.(); name.focus(); // NEW
        forms.push({ garden, name, setup, confirm: async () => { await setup.finish(); f.ui.hideDialog(); close(true); } }); // CHANGE
    } }; // CHANGE
    f.ui.editor = { graph }; f.window.Trellis = { users: { restorePortableLogin: async () => ({ ok: true, user: admin }), getCurrentUser: () => admin, isLoggedIn: () => true } }; // CHANGE
    f.ui.actions.addAction('trellisShareGardenProject', () => invited.push(graph.selected)); // NEW
    f.window.LocalFile.prototype.save = function (_force, success, error, _unloading, _overwrite, _manual, _cancel, setup) { // CHANGE
        assert.equal(setup, this.__trellisStarterSetup); // CHANGE
        saved.push(true); if (mechanics.saveError) error(new Error(mechanics.saveError)); else success(); // CHANGE
    }; // CHANGE
    f.ui.readGraphFile = (success, _error, filename) => success({ path: filename }, '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>', {}, filename, false); // NEW
    const mechanics = { children, seeded, invited, saved, completed, forms }; return mechanics; // CHANGE
} // NEW
test('library and Quickstart restore the creator and leave invitations optional', async () => { // CHANGE
    for (const kind of ['Library', 'Quickstart']) { // CHANGE
        const f = await loginFixture(), mechanics = creationMechanics(f), created = []; // NEW
        f.setSession({ identityId: 'alice', username: 'Alice' }); await f.emitStatus({ session: await f.window.trellisIdentity.getSession() }); await tick(); // NEW
        f.window.trellisGardenLibrary.create = async input => { created.push(input); return { path: '/created', entry: { name: input.name } }; }; // NEW
        if (kind === 'Quickstart') { // NEW
            f.window.TrellisGardenHome.showProjects(f.ui, { highlight: 'create-project' }); // NEW
            f.window.document.querySelector('[data-trellis-quickstart="create-project"]').click(); // NEW
        } else f.find('Create Garden Project').click(); // CHANGE
        f.window.document.querySelector('input[aria-label="Project name"]').value = 'Named project'; f.find('Create project').click(); await tick(); // NEW
        assert.equal(created.length, 1); assert.equal(created[0].name, 'Named project'); assert.deepEqual(mechanics.seeded, ['garden']); // CHANGE
        assert.equal(mechanics.children[0].starterAdminId, 'project-admin'); // NEW
        assert.equal(mechanics.children[0].creationKind, 'generated-content'); // CHANGE: Shared, Private, and Quickstart all create their starter without a manual team action.
        assert.equal(mechanics.forms.length, 1); assert.equal(mechanics.saved.length, 0); assert.equal(mechanics.completed.length, 0); assert.equal(mechanics.invited.length, 0); // CHANGE
        await mechanics.forms[0].confirm(); await tick(); // CHANGE
        assert.equal(mechanics.saved.length, 1); assert.deepEqual(mechanics.completed, ['/created']); // CHANGE
        assert.equal(mechanics.invited.length, 0); assert.equal(f.ui.getCurrentFile().fileObject.path, '/created'); // NEW
    } // NEW
}); // NEW
test('pending starter refuses unrelated content without overwriting it', async () => {
    const f = fixture(), mechanics = creationMechanics(f), object = { id: 'user-content' };
    mechanics.children.push(object);
    const opening = f.window.TrellisGardenHome.openPath(f.ui, '/pending', { starterPending: true });
    await tick();
    const cover = f.window.document.querySelector('.trellis-garden-loading');
    assert.match(cover.textContent, /page already contains objects/);
    Array.from(cover.querySelectorAll('button')).find(b => b.textContent === 'Garden Projects').click();
    assert.equal(await opening, false);
    assert.deepEqual(mechanics.children, [object]);
    assert.deepEqual(mechanics.saved, []);
    assert.deepEqual(mechanics.completed, []);
});

test('starter verifies document and actor, reports a refusal and retries the same project exactly once', async () => {
    const f = fixture(), mechanics = creationMechanics(f), graph = f.ui.editor.graph;
    const create = graph.__trellisModules.createModuleAtPoint, phases = [];
    f.window.TrellisGardenCreationTiming = sample => phases.push(sample.phase);
    let attempts = 0, userId = 'old-project-admin';
    graph.__trellisSharedPolicy = { diagramId: 'old-project' };
    f.window.Trellis.sharing = { whenDocumentReady: async () => ({
        managed: true, file: f.ui.getCurrentFile(), userId, diagramId: 'pending'
    }) };
    graph.__trellisModules.createModuleAtPoint = (...args) => {
        if (++attempts === 1) throw new Error('Wait for the pending editing hold.');
        return create(...args);
    };
    const opening = f.window.TrellisGardenHome.openPath(f.ui, '/pending', { starterPending: true });
    await tick();
    const file = f.ui.getCurrentFile();
    const retry = async message => {
        const cover = f.window.document.querySelector('.trellis-garden-loading');
        assert.match(cover.textContent, message);
        assert.deepEqual(mechanics.completed, []);
        assert.equal(f.ui.getCurrentFile(), file);
        Array.from(cover.querySelectorAll('button')).find(b => b.textContent === 'Retry').click();
        await tick();
    };
    graph.__trellisSharedPolicy = { diagramId: 'pending' };
    await retry(/permissions do not match/);
    userId = 'project-admin';
    assert.equal(attempts, 0);
    await retry(/permissions do not match/);
    assert.ok(phases.includes('starter-factory:failed'));
    assert.equal(phases.includes('starter-factory:ready'), false);
    await retry(/Wait for the pending editing hold/);
    await mechanics.forms[0].confirm();
    assert.equal(await opening, true);
    assert.deepEqual(mechanics.seeded, ['garden']);
    assert.deepEqual(mechanics.completed, ['/pending']);
    assert.equal(f.ui.getCurrentFile(), file);
});

test('starter creation retries when the active account differs from the restored admin', async () => { // NEW
    const f = fixture(), mechanics = creationMechanics(f); // NEW
    const users = f.window.Trellis.users, getAdmin = users.getCurrentUser; // NEW
    users.getCurrentUser = () => ({ id: 'different-admin', admin: true }); // NEW
    const opening = f.window.TrellisGardenHome.openPath(f.ui, '/pending', { starterPending: true }); // NEW
    await tick(); // NEW
    const retry = [...f.window.document.querySelectorAll('.trellis-garden-loading button')].find(button => button.textContent === 'Retry' && !button.hidden); // NEW
    assert.ok(retry); // NEW
    assert.deepEqual(mechanics.seeded, []); // NEW
    users.getCurrentUser = getAdmin; // NEW
    retry.click(); await tick(); // NEW
    assert.deepEqual(mechanics.children.map(garden => garden.starterAdminId), ['project-admin']); // NEW
    assert.equal(mechanics.children[0].creationKind, 'generated-content'); // CHANGE: resumed starter setup retains automatic provenance.
    await mechanics.forms[0].confirm(); // NEW
    assert.equal(await opening, true); // NEW
}); // NEW

test('starter initialization waits for coordinator readiness and cancels after a document change', async () => { // NEW
    for (const changeDocument of [false, true]) { // NEW
        const f = await loginFixture(), mechanics = creationMechanics(f), clock = homeClock(f); let available = false; // NEW
        f.window.Trellis.sharing = { whenDocumentReady: async () => {}, getInfo: () => ({ editingAvailability: { available } }), getStatus: () => ({ editingAvailability: { available } }), refresh: async () => {} }; // NEW
        f.setSession({ identityId: 'alice', username: 'Alice' }); await f.emitStatus({ session: await f.window.trellisIdentity.getSession() }); await tick(); // NEW
        f.window.trellisGardenLibrary.create = async () => ({ path: '/waiting-for-coordinator', entry: { name: 'Waiting garden' } }); // NEW
        f.find('Create Garden Project').click(); f.window.document.querySelector('input[aria-label="Project name"]').value = 'Waiting garden'; f.find('Create project').click(); await tick(); // NEW
        assert.deepEqual(mechanics.seeded, []); if (changeDocument) f.setCurrent({ isModified: () => false }); else available = true; // NEW
        await clock.advance(100); await tick(); assert.deepEqual(mechanics.seeded, changeDocument ? [] : ['garden']); assert.equal(mechanics.saved.length, 0); // CHANGE: coordinator readiness opens required settings before the first save.
        if (!changeDocument) { assert.equal(mechanics.forms.length, 1); await mechanics.forms[0].confirm(); await tick(); assert.equal(mechanics.saved.length, 1); } // CHANGE
    } // NEW
}); // NEW


test('creation stays covered through storage, tool readiness and settings preparation, then releases native input', async () => { // NEW
    const f = await loginFixture(), mechanics = creationMechanics(f); let releaseCreate, releaseSettings; // NEW
    f.setSession({ identityId: 'alice', username: 'Alice' }); await f.emitStatus({ session: await f.window.trellisIdentity.getSession() }); await tick(); // NEW
    const settings = f.ui.editor.graph.__trellisStarterSettings; f.ui.editor.graph.__trellisStarterSettings = null; // NEW
    mechanics.beforeSettings = () => new Promise(resolve => { releaseSettings = resolve; }); // NEW
    f.window.trellisGardenLibrary.create = () => new Promise(resolve => { releaseCreate = resolve; }); // NEW
    f.find('Create Garden Project').click(); f.window.document.querySelector('input[aria-label="Project name"]').value = 'Covered'; f.find('Create project').click(); await tick(); // NEW
    const cover = f.window.document.querySelector('.trellis-garden-loading-starter'); assert.ok(cover); assert.match(cover.textContent, /Creating garden project/); // NEW
    assert.equal(cover.querySelector('ol').hidden, true); assert.equal(cover.querySelector('progress').hasAttribute('value'), false); // NEW
    const escape = new f.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }); cover.dispatchEvent(escape); assert.equal(escape.defaultPrevented, true); // NEW
    releaseCreate({ path: '/covered', entry: { diagramId: 'covered' } }); await tick(); assert.equal(f.window.document.querySelector('.trellis-garden-loading'), cover); assert.equal(mechanics.seeded.length, 0); // NEW
    f.ui.editor.graph.__trellisStarterSettings = settings; f.window.dispatchEvent(new f.window.Event('trellisGardenToolsReady')); await tick(); // NEW
    assert.equal(f.window.document.querySelector('.trellis-garden-loading'), cover); assert.match(cover.textContent, /Loading Garden Settings/); assert.equal(mechanics.forms.length, 0); // NEW
    releaseSettings(); await tick(); assert.equal(f.window.document.querySelector('.trellis-garden-loading'), null); assert.equal(f.window.document.activeElement, mechanics.forms[0].name); // NEW
    assert.equal(!!mechanics.forms[0].name.closest('.geDialog').inert, false); assert.equal(f.ui.__trellisGardenOpening, false); // CHANGE
    mechanics.forms[0].name.value = 'Ready for typing'; await mechanics.forms[0].confirm(); await tick(); assert.equal(f.ui.getCurrentFile().__trellisStarterSetup, undefined); // NEW
}); // NEW

test('creation timeout retries the same unresolved storage request and never navigates after returning to Projects', async () => { // NEW
    for (const retry of [true, false]) { // NEW
        const f = await loginFixture(), mechanics = creationMechanics(f), clock = homeClock(f); let release, creates = 0; // NEW
        f.setSession({ identityId: 'alice', username: 'Alice' }); await f.emitStatus({ session: await f.window.trellisIdentity.getSession() }); await tick(); // NEW
        f.window.trellisGardenLibrary.create = () => { creates++; return new Promise(resolve => { release = resolve; }); }; // NEW
        f.find('Create Garden Project').click(); f.window.document.querySelector('input[aria-label="Project name"]').value = 'Slow'; f.find('Create project').click(); await tick(); // NEW
        await clock.advance(10000); assert.match(f.window.document.querySelector('.trellis-garden-loading').textContent, /longer than usual/); // NEW
        await clock.advance(20000); assert.ok(f.find('Retry')); assert.equal(creates, 1); assert.match(f.window.document.querySelector('.trellis-garden-loading-starter').textContent, /stopped responding/); // NEW
        f.find(retry ? 'Retry' : 'Garden Projects').click(); await tick(); assert.equal(creates, 1); // NEW
        release({ path: '/slow', entry: { diagramId: 'slow', name: 'Slow', starterPending: true } }); await tick(); // NEW
        assert.equal(creates, 1); assert.equal(mechanics.forms.length, retry ? 1 : 0); // NEW
        if (retry) { assert.equal(f.ui.getCurrentFile().fileObject.path, '/slow'); await mechanics.forms[0].confirm(); } else { assert.equal(f.ui.getCurrentFile(), null); assert.equal(f.ui.__trellisGardenHome.projectSnapshot.libraryProjects.some(project => project.diagramId === 'slow'), true); } // NEW
        await tick(); assert.equal(f.window.document.querySelector('.trellis-garden-loading'), null); assert.equal(clock.timers.size, 0); // NEW
    } // NEW
}); // NEW

test('a timed-out Settings preparation cannot mount late or overlap its retry', async () => { // NEW
    const f = fixture(), mechanics = creationMechanics(f), clock = homeClock(f); let release, attempts = 0; // NEW
    mechanics.beforeSettings = () => { attempts++; return new Promise(resolve => { release = resolve; }); }; // NEW
    const opening = f.window.TrellisGardenHome.openPath(f.ui, '/pending', { starterPending: true }); await tick(); const file = f.ui.getCurrentFile(); // NEW
    await clock.advance(30000); f.window.document.querySelector('.trellis-garden-loading button:not([hidden])').click(); await tick(); // NEW
    assert.equal(attempts, 1); assert.equal(mechanics.seeded.length, 1); mechanics.beforeSettings = () => { attempts++; }; release(); await tick(); // NEW
    assert.equal(attempts, 2); assert.equal(mechanics.forms.length, 1); assert.equal(f.ui.getCurrentFile(), file); assert.equal(mechanics.seeded.length, 1); // NEW
    assert.deepEqual(mechanics.children.map(garden => garden.starterAdminId), ['project-admin']); // NEW
    await mechanics.forms[0].confirm(); assert.equal(await opening, true); assert.equal(clock.timers.size, 0); // NEW
}); // NEW

test('leaving failed starter preparation closes only its document and leaves obsolete drafts untouched', async () => { // NEW
    const f = fixture(), mechanics = creationMechanics(f), deleted = []; f.window.electron = { request: (input, done) => { deleted.push(input.file); done(); } }; // NEW
    f.ui.chooseGardenDraft = async input => ({ ...input, modified: true, draftPath: '/recovered.dtmp' }); // NEW
    mechanics.beforeSettings = async () => { throw new Error('City loading failed'); }; // NEW
    const opening = f.window.TrellisGardenHome.openPath(f.ui, '/pending', { starterPending: true }); await tick(); // NEW
    assert.ok(f.ui.getCurrentFile().__trellisStarterSetup); assert.deepEqual(deleted, []); // NEW
    [...f.window.document.querySelectorAll('.trellis-garden-loading button')].find(node => node.textContent === 'Garden Projects').click(); // NEW
    assert.equal(await opening, false); assert.equal(f.ui.getCurrentFile(), null); assert.deepEqual(deleted, []); assert.equal(f.ui.__trellisGardenOpening, false); // NEW
}); // NEW

test('retrying a downloaded starter reuses its loaded file without downloading or reading it again', async () => { // NEW
    const f = fixture(), mechanics = creationMechanics(f); let downloads = 0, reads = 0; const read = f.ui.readGraphFile; // NEW
    f.ui.readGraphFile = (...args) => { reads++; return read(...args); }; // NEW
    f.window.trellisGardenLibrary.download = async () => { downloads++; }; f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'pending', path: '/downloaded', available: true, starterPending: true }] }); // NEW
    mechanics.beforeSettings = async () => { throw new Error('Reference lookup failed'); }; // NEW
    const opening = f.window.TrellisGardenHome.openPath(f.ui, null, { download: 'pending' }); await tick(); const file = f.ui.getCurrentFile(); // NEW
    mechanics.beforeSettings = null; [...f.window.document.querySelectorAll('.trellis-garden-loading button')].find(node => node.textContent === 'Retry').click(); await tick(); // NEW
    assert.equal(f.ui.getCurrentFile(), file); assert.equal(downloads, 1); assert.equal(reads, 1); assert.equal(mechanics.seeded.length, 1); // NEW
    await mechanics.forms[0].confirm(); assert.equal(await opening, true); // NEW
}); // NEW


test('starter opening ignores obsolete draft selection and leaves old files untouched', async () => { // NEW
    const f = fixture(), mechanics = creationMechanics(f), deleted = []; f.window.electron = { request: (input, done) => { deleted.push(input.file); done(); } }; // NEW
    f.ui.chooseGardenDraft = async input => ({ ...input, modified: true, draftPath: '/recovered.dtmp' }); // NEW
    const opening = f.window.TrellisGardenHome.openPath(f.ui, '/pending', { starterPending: true }); await tick(); assert.deepEqual(deleted, []); // NEW
    mechanics.completeError = 'Library unavailable'; await assert.rejects(mechanics.forms[0].confirm(), /Library unavailable/); assert.deepEqual(deleted, []); // NEW
    mechanics.completeError = null; await mechanics.forms[0].confirm(); assert.equal(await opening, true); assert.deepEqual(deleted, []); // NEW
}); // NEW

test('starter confirmation retries diagram and library failures independently', async () => { // CHANGE
    const f = await loginFixture(), mechanics = creationMechanics(f); // CHANGE
    f.setSession({ identityId: 'alice', username: 'Alice' }); await f.emitStatus({ session: await f.window.trellisIdentity.getSession() }); await tick(); // CHANGE
    f.window.trellisGardenLibrary.create = async () => ({ path: '/retry', entry: { name: 'Retry' } }); // CHANGE
    f.find('Create Garden Project').click(); f.window.document.querySelector('input[aria-label="Project name"]').value = 'Retry'; f.find('Create project').click(); await tick(); // CHANGE
    const form = mechanics.forms[0]; // CHANGE
    mechanics.saveError = 'diagram unavailable'; await assert.rejects(form.confirm(), /diagram unavailable/); // CHANGE
    assert.equal(mechanics.completed.length, 0); // CHANGE
    mechanics.saveError = null; mechanics.completeError = 'library unavailable'; await assert.rejects(form.confirm(), /library unavailable/); // CHANGE
    assert.ok(f.ui.getCurrentFile().__trellisStarterSetup); assert.equal(mechanics.invited.length, 0); // CHANGE
    mechanics.completeError = null; await form.confirm(); await tick(); // CHANGE
    assert.equal(mechanics.saved.length, 2); assert.deepEqual(mechanics.completed, ['/retry', '/retry']); // CHANGE
    assert.equal(mechanics.invited.length, 0); assert.equal(f.ui.getCurrentFile().__trellisStarterSetup, undefined); // CHANGE
}); // CHANGE
test('ordinary Settings reuses the non-cancelable saving screen beyond thirty seconds and restores focus', async () => { // NEW
    const f = fixture(), file = {}; f.setCurrent(file); // NEW
    const form = f.window.document.createElement('section'), field = f.window.document.createElement('input'); form.append(field); f.ui.showDialog(form, 700, 600, true, true); field.focus(); // NEW
    const clock = homeClock(f), presentation = f.window.TrellisGardenHome.beginSaving(f.ui, () => f.ui.getCurrentFile() === file); // NEW
    const cover = f.window.document.querySelector('.trellis-garden-loading'); // NEW
    assert.ok(cover); assert.equal(cover.querySelector('[role=status]').textContent, 'Saving your garden project…'); assert.equal(cover.querySelector('progress').hasAttribute('value'), false); // NEW
    assert.equal(f.ui.dialog.container.inert, true); assert.equal(cover.querySelector('button').hidden, true); // NEW
    const escape = new f.window.KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true }); cover.dispatchEvent(escape); assert.equal(escape.defaultPrevented, true); // NEW
    await clock.advance(31000); assert.equal(cover.isConnected, true); assert.match(cover.textContent, /taking longer than usual/); // NEW
    presentation.dispose(); assert.equal(cover.isConnected, false); assert.equal(!!f.ui.dialog.container.inert, false); assert.equal(f.window.document.activeElement, field); assert.equal(f.ui.__trellisGardenOpening, false); // NEW
}); // NEW
for (const replacement of ['identity', 'document', 'unload']) test('ordinary Settings saving releases its screen after ' + replacement, async () => { // NEW
    const f = fixture(), file = {}, listeners = new Set(); let current = true, finishSave; f.setCurrent(file); // NEW
    f.ui.editor = { addListener: (_name, listener) => listeners.add(listener), removeListener: listener => listeners.delete(listener) }; // NEW
    const presentation = f.window.TrellisGardenHome.beginSaving(f.ui, () => current && f.ui.getCurrentFile() === file); // NEW
    const saving = presentation.wait(new Promise(resolve => { finishSave = resolve; })), rejected = assert.rejects(saving, /project or signed-in user changed/); // NEW
    if (replacement === 'document') { f.setCurrent({}); for (const listener of listeners) listener(); } // NEW
    else if (replacement === 'unload') f.window.dispatchEvent(new f.window.Event('unload')); // NEW
    else { current = false; f.window.document.body.append(f.window.document.createElement('section')); } // NEW: identity invalidation updates form/access DOM in production.
    await rejected; assert.equal(f.window.document.querySelector('.trellis-garden-loading'), null); assert.equal(listeners.size, 0); assert.equal(f.ui.__trellisGardenOpening, false); // NEW
    finishSave(); await tick(); assert.equal(f.window.document.querySelector('.trellis-garden-loading'), null); presentation.dispose(); // NEW
}); // NEW
test('first save paints the shared loader, blocks duplicate submissions, and stays pending beyond thirty seconds', async () => { // NEW
    const f = fixture(), mechanics = creationMechanics(f), samples = []; // NEW
    const opening = f.window.TrellisGardenHome.openPath(f.ui, '/initial-save', { starterPending: true }); await tick(); // NEW
    const form = mechanics.forms[0], dialog = f.ui.dialog; form.name.value = 'Retained garden'; form.name.focus(); // NEW
    const clock = homeClock(f); let saveDone, setupDone, frames = 0; // NEW
    Object.defineProperty(f.window.document, 'hidden', { value: false, configurable: true }); // NEW
    f.window.requestAnimationFrame = callback => setImmediate(() => { frames++; callback(); }); f.window.cancelAnimationFrame = clearImmediate; // NEW
    f.window.TrellisGardenCreationTiming = sample => { samples.push(sample); throw Error('Observer failure'); }; // NEW
    f.window.LocalFile.prototype.save = (_force, done) => { mechanics.saved.push(true); saveDone = done; }; // NEW
    f.window.trellisGardenLibrary.completeStarter = () => { mechanics.completed.push(true); return new Promise(resolve => { setupDone = resolve; }); }; // NEW
    const confirmation = form.confirm(), duplicate = form.setup.finish(); // NEW
    const cover = f.window.document.querySelector('.trellis-garden-loading'); // NEW
    assert.ok(cover); assert.equal(cover.querySelector('[role=status]').textContent, 'Saving your garden project…'); assert.equal(mechanics.saved.length, 0); // NEW
    assert.equal(cover.querySelector('progress').hasAttribute('value'), false); assert.equal(dialog.container.isConnected, true); assert.equal(dialog.container.inert, true); // NEW
    await tick(); await tick(); await tick(); assert.ok(frames >= 2); assert.equal(mechanics.saved.length, 1); assert.equal(cover.contains(f.window.document.activeElement), true); // NEW
    const escape = new f.window.KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true }); cover.dispatchEvent(escape); assert.equal(escape.defaultPrevented, true); // NEW
    await clock.advance(31000); assert.equal(cover.isConnected, true); assert.match(cover.textContent, /taking longer than usual/); assert.equal(cover.querySelector('button').hidden, true); // NEW
    saveDone(); await tick(); await tick(); await tick(); assert.equal(cover.querySelector('[role=status]').textContent, 'Finishing project setup…'); assert.equal(mechanics.completed.length, 1); assert.equal(form.name.value, 'Retained garden'); // NEW
    setupDone({ ok: true }); await duplicate; await confirmation; assert.equal(await opening, true); // NEW
    assert.equal(cover.isConnected, false); assert.equal(!!dialog.container.inert, false); assert.equal(f.ui.__trellisGardenOpening, false); // NEW
    const phases = samples.filter(sample => sample.phase.startsWith('first-save:')); // NEW
    assert.deepEqual(phases.map(sample => sample.phase), ['first-save:start', 'first-save:paint', 'first-save:document', 'first-save:setup', 'first-save:total']); // NEW
    assert.equal(new Set(phases.map(sample => sample.requestId)).size, 1); assert.ok(phases.every(sample => sample.parentRequestId && !('xml' in sample) && !('path' in sample))); // NEW
    assert.ok(phases.filter(sample => 'durationMs' in sample).every(sample => sample.durationMs >= 0)); assert.equal(phases.at(-1).outcome, 'completed'); // NEW
}); // NEW
test('failed first-save stages restore the mounted Settings draft and retry only unfinished work', async () => { // NEW
    const f = fixture(), mechanics = creationMechanics(f), samples = []; // NEW
    const opening = f.window.TrellisGardenHome.openPath(f.ui, '/retry-save', { starterPending: true }); await tick(); // NEW
    const form = mechanics.forms[0], dialog = f.ui.dialog; form.name.value = 'Keep this value'; form.name.focus(); // NEW
    f.window.TrellisGardenCreationTiming = sample => samples.push(sample); // NEW
    mechanics.saveError = 'Document write failed'; await assert.rejects(form.confirm(), /Document write failed/); // NEW
    assert.equal(f.window.document.querySelector('.trellis-garden-loading'), null); assert.equal(!!dialog.container.inert, false); assert.equal(form.name.value, 'Keep this value'); assert.equal(f.window.document.activeElement, form.name); // NEW
    mechanics.saveError = null; mechanics.completeError = 'Library update failed'; await assert.rejects(form.confirm(), /Library update failed/); // NEW
    assert.equal(f.ui.dialog, dialog); assert.equal(form.name.value, 'Keep this value'); assert.equal(mechanics.saved.length, 2); // NEW
    mechanics.completeError = null; await form.confirm(); assert.equal(await opening, true); // NEW
    assert.equal(mechanics.saved.length, 2); assert.equal(mechanics.completed.length, 2); // NEW
    assert.deepEqual(samples.filter(sample => sample.phase === 'first-save:total').map(sample => [sample.outcome, sample.documentSkipped]), [['failed', false], ['failed', false], ['completed', true]]); // NEW
}); // NEW
for (const replacement of ['identity', 'document', 'unload']) test('a stalled first save releases its cover after ' + replacement + ' without finishing stale setup', async () => { // NEW
    const f = fixture(), mechanics = creationMechanics(f), listeners = new Set(); let saveDone; // NEW
    f.ui.editor.addListener = (event, listener) => { if (event === 'fileLoaded') listeners.add(listener); }; f.ui.editor.removeListener = listener => listeners.delete(listener); // NEW
    f.window.TrellisGardenHome.install(f.ui); await tick(); // NEW
    const opening = f.window.TrellisGardenHome.openPath(f.ui, '/obsolete-save', { starterPending: true }); await tick(); // NEW
    const form = mechanics.forms[0], baselineListeners = new Set(listeners); f.window.LocalFile.prototype.save = (_force, done) => { saveDone = done; }; // NEW
    const result = form.confirm(); const rejected = assert.rejects(result, /project or signed-in user changed/); await tick(); // NEW
    if (replacement === 'identity') { const session = { identityId: 'replacement', generation: 2 }; f.setSession(session); await f.emitStatus({ session }); } // NEW
    else if (replacement === 'document') { f.setCurrent({}); for (const listener of listeners) if (!baselineListeners.has(listener)) listener(); } // NEW
    else f.window.dispatchEvent(new f.window.Event('unload')); // NEW
    await rejected; assert.equal(f.window.document.querySelector('.trellis-garden-loading'), null); assert.equal(f.ui.__trellisGardenOpening, false); // NEW
    saveDone(); await tick(); assert.equal(mechanics.completed.length, 0); assert.equal(listeners.size, baselineListeners.size); // NEW
    // The old opening remains owned by its original Settings dialog; releasing that dialog cannot complete a replacement project. // NEW
    f.dom.window.close(); void opening; // NEW
}); // NEW
test('first-save access recovery stays above the opaque cover and reblocks Settings when dismissed', async () => { // NEW
    const f = fixture(), mechanics = creationMechanics(f); let saveDone; // NEW
    const opening = f.window.TrellisGardenHome.openPath(f.ui, '/access-save', { starterPending: true }); await tick(); // NEW
    const form = mechanics.forms[0]; f.window.LocalFile.prototype.save = (_force, done) => { saveDone = done; }; // NEW
    const confirmation = form.confirm(); await tick(); const cover = f.window.document.querySelector('.trellis-garden-loading'); // NEW
    const access = f.window.document.createElement('div'), control = f.window.document.createElement('button'); access.className = 'trellis-users-access-error'; access.append(control); f.window.document.body.append(access); await tick(); // NEW
    assert.equal(cover.hidden, false); assert.equal(cover.firstElementChild.hidden, true); assert.equal(access.style.zIndex, '2000000002'); assert.equal(f.window.document.activeElement, control); // NEW
    access.remove(); await tick(); assert.equal(cover.firstElementChild.hidden, false); assert.equal(f.ui.dialog.container.inert, true); // NEW
    saveDone(); await confirmation; assert.equal(await opening, true); assert.equal(cover.isConnected, false); // NEW
}); // NEW
test('reopening a configured pending starter completes only the library flag', async () => { // CHANGE
    const f = await loginFixture(), mechanics = creationMechanics(f); // CHANGE
    const garden = { id: 'saved-starter', configured: true, value: { getAttribute: name => name === 'garden_module' ? '1' : null } }; // CHANGE
    mechanics.children.push(garden); // CHANGE
    assert.equal(await f.window.TrellisGardenHome.openPath(f.ui, '/saved', { starterPending: true }), true); // CHANGE
    assert.deepEqual(mechanics.completed, ['/saved']); // CHANGE
    assert.equal(mechanics.seeded.length, 0); assert.equal(mechanics.saved.length, 0); assert.equal(mechanics.forms.length, 0); assert.equal(mechanics.invited.length, 0); // CHANGE
}); // CHANGE
test('a configured pending starter keeps its original cover while a slow library completion is in flight', async () => { // NEW
    const f = fixture(), mechanics = creationMechanics(f), clock = homeClock(f); let complete; // NEW
    mechanics.children.push({ id: 'configured', configured: true, value: { getAttribute: name => name === 'garden_module' ? '1' : null } }); // NEW
    f.window.trellisGardenLibrary.completeStarter = () => new Promise(resolve => { complete = resolve; }); // NEW
    const opening = f.window.TrellisGardenHome.openPath(f.ui, '/configured-pending', { starterPending: true }); await tick(); // NEW
    const cover = f.window.document.querySelector('.trellis-garden-loading'); assert.equal(cover.querySelector('[role=status]').textContent, 'Finishing project setup…'); // NEW
    await clock.advance(31000); assert.equal(cover.isConnected, true); assert.match(cover.textContent, /taking longer than usual/); assert.equal(cover.querySelectorAll('button').length, 1); // NEW
    complete({ ok: true }); assert.equal(await opening, true); assert.equal(mechanics.saved.length, 0); assert.equal(cover.isConnected, false); // NEW
}); // NEW
test('community creation waits for its new starter garden to finish setup', async () => { // CHANGE
    const f = fixture(), mechanics = creationMechanics(f), communities = []; // CHANGE
    f.setSession({ identityId: 'alice', username: 'Alice' }); // CHANGE
    f.window.trellisGardenLibrary.create = async () => ({ path: '/community-garden', entry: { diagramId: 'first-garden', name: 'First garden' } }); // CHANGE: remounting feedback renders the production library entry.
    f.window.trellisGardenCommunities = { onStatus() {}, listRequests: async () => ({ requests: [] }), list: async () => ({ communities: [] }), create: async input => { communities.push(input); return { ok: true }; } }; // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); // CHANGE
    const state = f.ui.__trellisGardenHome; // CHANGE
    state.creationButtons.find(node => node.dataset.quickstartProjectKind === 'communities').click(); // CHANGE
    const form = state.actionPanel.querySelector('form'); // CHANGE
    form.querySelector('input[aria-label="Community name"]').value = 'Neighborhood'; // CHANGE
    form.querySelector('[aria-label="Garden project"]').value = '__new'; await selectCommunityHome(form); // CHANGE
    form.querySelector('input[aria-label="New garden name"]').value = 'First garden'; // CHANGE
    form.querySelector('button[type=submit]').click(); await tick(); // CHANGE
    assert.equal(mechanics.forms.length, 1); assert.equal(communities.length, 0); // CHANGE
    assert.equal(mechanics.forms[0].setup.initialCityId, 'test-home'); // CHANGE: the new community also prefills its founding garden.
    await mechanics.forms[0].confirm(); await tick(); // CHANGE
    assert.deepEqual(communities.map(community => community.diagramId), ['first-garden']); // CHANGE
    assert.equal(mechanics.invited.length, 0); // CHANGE
}); // CHANGE
/** Exercise creation through the production form with a controllable native request. */ // NEW
async function selectCommunityHome(form) { // CHANGE
    await tick(); // CHANGE: let the shared catalog load before choosing through the real picker.
    const picker = form.querySelector('.trellis-city-picker'), search = picker.querySelector('input'); // CHANGE
    picker.open = true; search.value = 'Test home'; search.dispatchEvent(new form.ownerDocument.defaultView.Event('input')); // CHANGE
    const city = [...picker.querySelectorAll('.trellis-city-tree button')].find(node => node.textContent === 'Test home'); // CHANGE
    assert.ok(city, 'community catalog includes the selected home city'); city.click(); // CHANGE
} // CHANGE

async function communityProgressFixture(options = {}) { // CHANGE: allow the first-garden regression to omit its image.
    const f = fixture(options); f.setSession({ identityId: 'alice', generation: 1, username: 'Alice' }); // CHANGE
    const calls = []; let resolve, reject; // NEW
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'existing', name: 'Existing garden', available: true, canRename: true }] }); // NEW
    f.window.trellisGardenCommunities = { listRequests: async () => ({ requests: [] }), list: async () => ({ communities: [] }), create(input) { calls.push(input); return new Promise((yes, no) => { resolve = yes; reject = no; }); } }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); // NEW
    const state = f.ui.__trellisGardenHome; state.creationButtons.find(node => node.dataset.quickstartProjectKind === 'communities').click(); // NEW
    const panel = state.actionPanel, form = panel.querySelector('form'), submit = form.querySelector('button[type=submit]'); // NEW
    await tick(); await selectCommunityHome(form); // NEW: let catalog loading settle before selecting the required location.
    form.querySelector('input[aria-label="Community name"]').value = 'Neighborhood'; // NEW
    return { ...f, state, panel, form, submit, calls, resolve: value => resolve(value), reject: error => reject(error), send: () => form.dispatchEvent(new f.window.Event('submit', { cancelable: true })) }; // NEW
} // NEW

test('community preview captures community and existing garden display data while retaining hidden fields', async () => { // NEW
    const f = await communityProgressFixture(), description = f.form.querySelector('[aria-label="Community description"]'), gardenDescription = f.form.querySelector('[aria-label="Garden description"]'); // NEW
    description.value = '<b>Neighbors</b>\n' + 'A'.repeat(950); gardenDescription.value = 'Our first garden'; f.state.libraryProjects[0].summary = { projectImages: { full: fullImage } }; // CHANGE: native library snapshots expose saved display images through their summary.
    f.state.layoutControls[1].click(); f.send(); const card = f.form.querySelector('.trellis-community-creation-preview'); // NEW
    assert.ok(card); assert.equal(card.querySelector('h4').textContent, 'Neighborhood'); assert.equal(card.querySelector('p').textContent, description.value); assert.equal(card.querySelector('b'), null); // NEW
    assert.match(card.textContent, /Test home.*Test region.*Test country/); assert.match(card.textContent, /First gardenExisting gardenOur first garden/); assert.equal(card.querySelector('img').src, fullImage.dataUrl); // NEW
    assert.equal(card.querySelectorAll('input,select,textarea,button').length, 0); assert.equal(card.nextElementSibling.querySelector('[data-trellis-quickstart=community-status]').textContent, 'Creating your community…'); // NEW
    for (const control of f.form.querySelectorAll('input,select,textarea,button')) assert.ok(control.closest('[hidden]')); // NEW
    assert.equal(f.panel.querySelector('.trellis-library-back').disabled, false); assert.equal(f.window.document.activeElement, f.panel.querySelector('h3')); // CHANGE
    description.value = 'Changed after submission'; assert.notEqual(card.querySelector('p').textContent, description.value); // NEW
    f.state.layoutControls[0].click(); assert.equal(f.form.querySelector('.trellis-community-creation-preview'), card); assert.equal(card.hidden, false); // NEW
    card.querySelector('img').dispatchEvent(new f.window.Event('error')); assert.match(card.textContent, /Image unavailable/); assert.equal(f.calls.length, 1); // NEW
}); // NEW

test('community preview without an image omits empty descriptions and Back preserves the pending draft', async () => { // NEW
    const f = await communityProgressFixture(); f.send(); const card = f.form.querySelector('.trellis-community-creation-preview'); // NEW
    assert.equal(card.querySelectorAll('p').length, 1); assert.equal(card.querySelector('img'), null); assert.match(card.textContent, /No project image/); // NEW
    f.panel.querySelector('.trellis-library-back').click(); assert.equal(f.panel.hidden, true); // NEW
    f.state.creationButtons.find(node => node.dataset.quickstartProjectKind === 'communities').click(); assert.equal(f.state.actionPanel, f.panel); assert.equal(f.panel.hidden, false); // NEW
    assert.equal(f.form.querySelector('.trellis-community-creation-preview'), card); assert.equal(f.window.document.activeElement, f.panel.querySelector('h3')); f.send(); assert.equal(f.calls.length, 1); // CHANGE
}); // NEW

test('community validation failures keep the form editable without showing a pending preview', async () => { // NEW
    const f = await communityProgressFixture(); f.form.querySelector('[aria-label="Garden project"]').value = '__new'; f.send(); await tick(); // NEW
    assert.equal(f.form.querySelector('.trellis-community-creation-preview'), null); assert.equal(f.submit.disabled, false); assert.match(f.form.textContent, /Enter a name for the first garden/); assert.equal(f.calls.length, 0); // NEW
    f.form.querySelector('[aria-label="New garden name"]').value = 'First'; const photo = f.form.querySelector('.trellis-project-image-field').lastElementChild, crop = f.window.document.createElement('button'); crop.className = 'trellis-avatar-control'; crop.trellisAvatarEdit = {}; photo.append(crop); // NEW
    f.send(); await tick(); assert.equal(f.form.querySelector('.trellis-community-creation-preview'), null); assert.equal(f.submit.disabled, false); assert.match(f.form.textContent, /Save or cancel the image crop/); assert.equal(f.calls.length, 0); // NEW
}); // NEW

test('canceling first-garden preparation restores the form and its original field visibility', async () => { // NEW
    const f = await communityProgressFixture(); f.form.querySelector('[aria-label="Garden project"]').value = '__new'; f.form.querySelector('[aria-label="New garden name"]').value = 'First'; f.setCurrent({ isModified: () => true }); f.ui.confirm = (_text, cancel) => cancel(); // NEW
    const visibility = new Map([...f.form.children].map(node => [node, node.hidden])); f.send(); await tick(); // NEW
    assert.equal(f.form.querySelector('.trellis-community-creation-preview'), null); assert.equal(f.submit.disabled, false); assert.equal(f.calls.length, 0); assert.equal(f.form.querySelector('[data-trellis-quickstart=community-status]').textContent, ''); // CHANGE: canceled preparation must not still announce creation.
    for (const [node, hidden] of visibility) assert.equal(node.hidden, hidden); // NEW
}); // NEW

test('community progress handles keyboard submission, captures values, prevents duplicates and announces success before refresh', async () => { // NEW
    const f = await communityProgressFixture(), clock = homeClock(f), controls = [...f.form.querySelectorAll('input,select,textarea,button')]; // NEW
    f.submit.focus(); f.send(); f.send(); // NEW: Enter reaches this same submit event.
    assert.equal(f.calls.length, 1); assert.ok(controls.every(control => control.disabled)); // NEW
    assert.deepEqual(JSON.parse(JSON.stringify(f.calls[0].homeLocation)), { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }); // CHANGE: creation retains the existing community location wire shape.
    assert.equal(f.form.querySelector('[data-trellis-quickstart=community-status]').textContent, 'Creating your community…'); // NEW
    const spinner = f.form.querySelector('.is-loading'); assert.equal(spinner.hidden, false); assert.equal(spinner.getAttribute('aria-hidden'), 'true'); // NEW
    f.form.querySelector('input').value = 'Changed programmatically'; assert.equal(f.calls[0].name, 'Neighborhood'); // NEW
    await clock.advance(9999); assert.doesNotMatch(f.form.textContent, /longer than usual/); await clock.advance(1); assert.match(f.form.textContent, /longer than usual/); // NEW
    f.window.trellisGardenCommunities.list = () => new Promise(() => {}); f.resolve({ status: 'completed' }); await tick(); // NEW
    assert.equal(f.panel.isConnected, false); assert.equal(f.state.projectsStatus.textContent, 'Community created.'); assert.equal(spinner.hidden, true); // NEW
    assert.equal([...clock.timers.values()].filter(timer => timer.at >= 11000).length, 0); // NEW
}); // NEW

test('community timing separates the native response from the refreshed display and ignores observer failures', async () => { // NEW
    const f = await communityProgressFixture(), timings = []; let release; // NEW
    f.window.TrellisGardenHomeTiming = sample => { if (sample.phase.startsWith('community-create:')) { timings.push(sample); throw new Error('Timing observer failed'); } }; // NEW
    f.window.trellisGardenCommunities.list = () => new Promise(resolve => { release = resolve; }); // NEW
    f.send(); f.resolve({ status: 'completed' }); await tick(); // NEW
    assert.equal(f.panel.isConnected, false); assert.equal(f.state.projectsStatus.textContent, 'Community created.'); // NEW
    assert.deepEqual(timings.map(sample => sample.phase), ['community-create:response']); // NEW
    release({ communities: [] }); await tick(); // NEW
    assert.deepEqual(timings.map(sample => sample.phase), ['community-create:response', 'community-create:total']); // NEW
    assert.equal(timings[1].outcome, 'completed'); assert.equal(timings[1].displayed, true); assert.ok(timings[1].milliseconds >= timings[0].milliseconds); // NEW
}); // NEW

test('community linking wait stops foreground progress without implying another community approval', async () => { // NEW
    const f = await communityProgressFixture(); f.send(); f.resolve({ status: 'waiting', reason: 'Waiting for the garden coordinator.' }); await tick(); // NEW
    assert.equal(f.panel.isConnected, false); assert.equal(f.state.projectsStatus.textContent, 'Waiting for your garden’s coordinating device to finish linking it.'); // NEW
    assert.equal(f.form.querySelector('.is-loading'), null); assert.doesNotMatch(f.state.projectsStatus.textContent, /approval|Community created/); // NEW
}); // NEW

test('community progress failure restores original disabled states, retains the draft and supports retry', async () => { // NEW
    const f = await communityProgressFixture(), clock = homeClock(f), description = f.form.querySelector('[aria-label="Community description"]'); description.disabled = true; // NEW
    f.send(); f.reject(new Error('Storage unavailable')); await tick(); // NEW
    assert.equal(f.panel.isConnected, true); assert.equal(f.submit.disabled, false); assert.equal(description.disabled, true); // NEW
    assert.equal([...f.form.querySelectorAll('button')].find(control => control.textContent === 'Cancel').disabled, false); // NEW
    assert.equal(f.form.querySelector('[data-trellis-quickstart=community-status]').textContent, 'Storage unavailable'); assert.equal(f.state.communityDraft.name, 'Neighborhood'); // NEW
    assert.equal(f.form.querySelector('.trellis-community-creation-preview'), null); assert.equal(description.closest('.trellis-home-field').hidden, false); assert.equal(f.form.querySelector('.trellis-project-image-field').hidden, true); assert.equal(f.form.querySelector('.trellis-library-form-actions').hidden, false); assert.equal(f.window.document.activeElement, f.form.querySelector('[data-trellis-quickstart=community-status]')); // NEW
    await clock.advance(10000); assert.doesNotMatch(f.form.textContent, /longer than usual/); // NEW
    f.send(); assert.equal(f.calls.length, 2); assert.equal(f.form.querySelector('[data-trellis-quickstart=community-status]').textContent, 'Creating your community…'); // NEW
    f.resolve({ status: 'completed' }); await tick(); assert.equal(f.state.communityDraft, null); // NEW
}); // NEW

for (const change of ['dismissal', 'identity']) for (const failure of [false, true]) test('community progress ignores late ' + (failure ? 'failure' : 'success') + ' after ' + change, async () => { // NEW
    const f = await communityProgressFixture(), clock = homeClock(f); f.send(); // NEW
    if (change === 'dismissal') f.ui.hideDialog(true); // NEW
    else { const session = { identityId: 'bob', generation: 2, username: 'Bob' }; f.setSession(session); await f.emitStatus({ session }); } // NEW
    await tick(); assert.equal(f.form.querySelector('.is-loading'), null); // NEW
    if (failure) f.reject(new Error('Obsolete error')); else f.resolve({ status: 'completed' }); await tick(); await clock.advance(10000); // NEW
    assert.doesNotMatch(f.window.document.body.textContent, /Obsolete error|Community created|longer than usual/); // NEW
    if (change === 'dismissal') assert.equal(f.state.projectsRoot.isConnected, false); // NEW
}); // NEW

test('new first garden restores the same progress form after settings and retries without another garden', async () => { // NEW
    const f = await communityProgressFixture({ imageDraft: null }), mechanics = creationMechanics(f); let gardens = 0; // CHANGE: a new community's first garden needs no image.
    f.window.LocalFile.prototype.isModified = () => false; // NEW: reopening the retained file uses the production replacement guard.
    f.window.trellisGardenLibrary.create = async input => { assert.equal(input.fullImage, null); gardens++; return { path: '/first-garden', entry: { diagramId: 'first', name: 'First' } }; }; // CHANGE
    f.form.querySelector('[aria-label="Garden project"]').value = '__new'; f.form.querySelector('[aria-label="New garden name"]').value = 'First'; f.send(); await tick(); // NEW
    assert.equal(f.calls.length, 0); assert.equal(mechanics.forms.length, 1); mechanics.forms[0].garden.configured = true; await mechanics.forms[0].confirm(); await tick(); // NEW
    assert.equal(f.form.isConnected, true); assert.equal(f.state.actionPanel, f.panel); assert.equal(f.form.querySelector('.is-loading').hidden, false); assert.equal(f.calls[0].diagramId, 'first'); // NEW
    assert.match(f.form.querySelector('.trellis-community-creation-preview').textContent, /First gardenFirstNo project image/); assert.equal(f.form.querySelector('.trellis-library-form-actions').hidden, true); // NEW
    f.reject(new Error('Community request failed')); await tick(); assert.match(f.form.textContent, /Community request failed/); // NEW
    f.send(); await tick(); assert.equal(gardens, 1); assert.equal(f.calls.length, 2); f.resolve({ status: 'completed' }); await tick(); // NEW
    assert.equal(f.state.projectsStatus.textContent, 'Community created.'); // NEW
}); // NEW

test('new first-garden preview shows the submitted image before Settings takes over', async () => { // NEW
    const f = await communityProgressFixture(), mechanics = creationMechanics(f); let saved; f.window.trellisGardenLibrary.create = async input => { saved = input; return { path: '/photo-first', entry: { diagramId: 'photo-first', name: 'Photo first' } }; }; // NEW
    f.form.querySelector('[aria-label="Garden project"]').value = '__new'; f.form.querySelector('[aria-label="New garden name"]').value = 'Photo first'; f.send(); // NEW
    const card = f.form.querySelector('.trellis-community-creation-preview'); assert.equal(card.querySelector('img').src, fullImage.dataUrl); assert.equal(f.calls.length, 0); // NEW
    await tick(); assert.equal(saved.fullImage.dataUrl, fullImage.dataUrl); assert.equal(mechanics.forms.length, 1); await mechanics.forms[0].confirm(); await tick(); // NEW
    assert.equal(f.form.querySelector('.trellis-community-creation-preview'), card); assert.equal(card.querySelector('img').src, fullImage.dataUrl); f.resolve({ status: 'completed' }); await tick(); // NEW
}); // NEW

test('creation cancellation does not create, and a failed opening retries without duplicate creation', async () => { // NEW
    const f = await loginFixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); await f.emitStatus({ session: await f.window.trellisIdentity.getSession() }); await tick(); // NEW
    let created = 0; f.window.trellisGardenLibrary.create = async () => { created++; return { path: '/created' }; }; // NEW
    f.setCurrent({ isModified: () => true }); f.ui.confirm = (_text, cancel) => cancel(); // NEW
    f.find('Create Garden Project').click(); f.window.document.querySelector('input[aria-label="Project name"]').value = 'One project'; f.find('Create project').click(); await tick(); assert.equal(created, 0); // NEW
    f.ui.confirm = (_text, _cancel, ok) => ok(); f.find('Create project').click(); await tick(); assert.equal(created, 1); assert.ok(f.find('Retry')); // CHANGE
    creationMechanics(f); f.find('Retry').click(); await tick(); assert.equal(created, 1); assert.equal(f.ui.getCurrentFile().fileObject.path, '/created'); // CHANGE
}); // NEW

test('constructor-time detached splash status remains registered until mounting', async () => { // NEW
    const f = fixture(), container = f.window.document.getElementById('splash'); container.remove(); // NEW
    f.setSession({ identityId: 'alice', username: 'Alice' }); // NEW
    f.window.TrellisGardenHome.attachSplash({ container, isTrellisLicenseWizardComplete: () => true }, f.ui); // NEW
    f.window.document.body.append(container); await tick(); // NEW
    assert.equal(container.querySelector('.trellis-splash-account-host .trellis-account-name').textContent, 'Alice'); // CHANGE
    f.setSession(null); await f.emitStatus({ session: null }); assert.equal(container.querySelector('.trellis-splash-login-status').textContent, 'Not logged in'); // NEW
}); // NEW

test('closing a browser before a read finishes preserves the document and suppresses late read errors', async () => { // NEW
    for (const fail of [false, true]) { // NEW
        const f = fixture(), previous = { isModified: () => false }; f.setCurrent(previous); // NEW
        let release, active = true; f.ui.readGraphFile = (success, error) => { release = fail ? error : success; }; // NEW
        const opening = f.window.TrellisGardenHome.openPath(f.ui, '/late', { isActive: () => active }); await tick(); active = false; // NEW
        if (fail) release(new Error('Late missing file')); else release({ path: '/late' }, '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>', {}, 'Late', false); // NEW
        assert.equal(await opening, false); assert.equal(f.ui.getCurrentFile(), previous); assert.deepEqual(f.calls, []); // NEW
    } // NEW
}); // NEW
test('closing during creation keeps the previous document and opening the retained pending project seeds it once', async () => { // NEW
    const f = fixture(), previous = { isModified: () => false }; f.setCurrent(previous); f.setSession({ identityId: 'alice', username: 'Alice' }); // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); // NEW
    const find = label => [...f.window.document.querySelectorAll('button')].find(button => button.textContent === label); // NEW
    let release, creates = 0; f.window.trellisGardenLibrary.create = () => { creates++; return new Promise(resolve => { release = resolve; }); }; // NEW
    find('Create Garden Project').click(); f.window.document.querySelector('input[aria-label="Project name"]').value = 'Retained'; find('Create project').click(); await tick(); // NEW
    find('Close').click(); release({ path: '/retained', entry: { diagramId: 'retained', name: 'Retained', starterPending: true } }); await tick(); // NEW
    assert.equal(f.ui.getCurrentFile(), previous); assert.equal(creates, 1); assert.equal(f.calls.some(call => Array.isArray(call) && call[0] === 'loaded'), false); // NEW
    const mechanics = creationMechanics(f); // NEW
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'retained', name: 'Retained', source: 'library', path: '/retained', available: true, starterPending: true, classification: 'private', conflicts: [] }] }); // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); find('Open').click(); await tick(); // NEW
    assert.equal(f.ui.getCurrentFile().fileObject.path, '/retained'); assert.deepEqual(mechanics.seeded, ['garden']); assert.equal(creates, 1); // NEW
}); // NEW
test('Reload removes cached old projects while current projects remain visible and open normally', async () => { // CHANGE
    const f = await loginFixture(), mechanics = creationMechanics(f); f.setSession({ identityId: 'alice', username: 'Alice' }); // CHANGE
    let includeOld = true; const old = { diagramId: 'old', name: 'Retained local garden', path: '/old', source: 'library', available: true, starterPending: false, classification: 'private', localOnly: true, userCount: 3 }, current = { diagramId: 'current', name: 'Current garden', path: '/current', source: 'library', available: true, starterPending: false, classification: 'private', protocolVersion: 3 }; // CHANGE
    f.window.trellisGardenLibrary.list = async () => ({ gardens: includeOld ? [old, current] : [current] }); // CHANGE: simulate a cached response followed by the filtered library listing.
    await f.emitStatus({ session: await f.window.trellisIdentity.getSession() }); await tick(); // CHANGE
    const state = f.ui.__trellisGardenHome; assert.match(state.privateRows.textContent, /Retained local garden/); // CHANGE
    includeOld = false; state.projectLoadHeaders.private.reload.click(); await tick(); // CHANGE
    assert.doesNotMatch(state.projectsRoot.textContent, /Retained local garden|Local only · Sharing off/); assert.match(state.privateRows.textContent, /Current garden/); // CHANGE
    f.ui.hideDialog(); f.window.TrellisGardenHome.showProjects(f.ui); await tick(); assert.doesNotMatch(state.projectsRoot.textContent, /Retained local garden/); // CHANGE
    state.privateRows.querySelector('button').click(); await tick(); assert.equal(f.ui.getCurrentFile().fileObject.path, '/current'); assert.equal(mechanics.seeded.length, 0); // CHANGE
}); // CHANGE

test('an older empty project is opened without starter initialization', async () => { // NEW
    const f = await loginFixture(), mechanics = creationMechanics(f); f.setSession({ identityId: 'alice', username: 'Alice' }); // NEW
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'old', name: 'Old empty', path: '/old', source: 'library', available: true, starterPending: false, classification: 'private', conflicts: [] }] }); // NEW
    await f.emitStatus({ session: await f.window.trellisIdentity.getSession() }); await tick(); f.find('Open').click(); await tick(); // NEW
    assert.equal(f.ui.getCurrentFile().fileObject.path, '/old'); assert.equal(mechanics.seeded.length, 0); // NEW
}); // NEW

/** User-visible lifecycle actions exercise the same production dialog callbacks. */ // NEW
test('delete removes the active row, exposes Trash, restores it, and omits the old device controls', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); let active = true; // NEW
    const project = { diagramId: 'garden', name: 'Kitchen garden', source: 'library', userCount: 1, available: false }; // NEW
    f.window.trellisGardenLibrary.list = async () => ({ gardens: active ? [project] : [] }); // NEW
    f.window.trellisGardenLibrary.listTrash = async () => ({ gardens: active ? [] : [{ ...project, trashId: 'trash-one' }] }); // NEW
    f.window.trellisGardenLibrary.actions = async () => ({ canDelete: true }); // NEW
    f.window.trellisGardenLibrary.trash = async payload => { assert.equal(payload.confirm, true); active = false; return { ok: true }; }; // NEW
    f.window.trellisGardenLibrary.restore = async () => { active = true; return { ok: true }; }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); // NEW
    const root = f.window.document.querySelector('.trellis-projects-root'); assert.doesNotMatch(root.textContent, /Keep available offline|Remove from this device|Remove download/); // NEW
    projectActions(f.ui.__trellisGardenHome, 'garden'); assert.equal(root.querySelector('[aria-label="Actions for Kitchen garden"]').textContent, 'Actions ▾'); // NEW
    if (!f.ui.__trellisGardenHome.activeLibraryDetail) projectActions(f.ui.__trellisGardenHome, 'garden'); root.querySelector('[data-project-focus="garden:remove"]').click(); await tick(); // NEW
    assert.match(f.ui.__trellisGardenHome.confirmation.panel.textContent, /paired devices.*invitations/); // NEW
    [...f.ui.__trellisGardenHome.confirmation.panel.querySelectorAll('button')].find(b => b.textContent === 'Move to Trash').click(); await tick(); await tick(); // NEW
    assert.equal(f.ui.__trellisGardenHome.privateRows.querySelector('.trellis-home-garden'), null); // NEW
    [...root.querySelectorAll('button')].find(b => b.textContent === 'Trash').click(); await tick(); // NEW
    assert.equal(f.ui.__trellisGardenHome.trashSection.hidden, false); root.querySelector('[data-project-focus="trash-one:restore"]').click(); await tick(); // NEW
    [...root.querySelectorAll('button')].find(b => b.dataset.libraryTab === 'private').click(); await tick(); assert.match(f.ui.__trellisGardenHome.privateRows.textContent, /Kitchen garden/); // NEW
}); // NEW

test('leaving requires a selected connected successor and remains visible while acknowledgement is pending', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); let departing = false, submitted; // NEW
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'shared', name: 'Community', source: 'library', classification: 'shared', available: true, path: '/community', userCount: 2, departing }] }); // NEW
    f.window.trellisGardenLibrary.actions = async () => ({ canDelete: false, canLeave: true, requiresSuccessor: true, requiresCoordinator: true, successors: [{ id: 'bob', name: 'Connected Bob' }] }); // NEW
    f.window.trellisGardenLibrary.leave = async payload => { submitted = payload; departing = true; return { ok: true, complete: false, reason: 'Leaving… Waiting for acknowledgement.' }; }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const root = f.window.document.querySelector('.trellis-projects-root'); // NEW
    if (!f.ui.__trellisGardenHome.activeLibraryDetail) projectActions(f.ui.__trellisGardenHome, 'shared'); root.querySelector('[data-project-focus="shared:remove"]').click(); await tick(); // NEW
    const panel = f.ui.__trellisGardenHome.confirmation.panel, select = panel.querySelector('select'); assert.deepEqual([...select.options].map(o => o.textContent), ['Choose a connected member', 'Connected Bob']); // NEW
    [...panel.querySelectorAll('button')].find(b => b.textContent === 'Leave project').click(); await tick(); assert.equal(submitted, undefined); // NEW
    select.value = 'bob'; [...panel.querySelectorAll('button')].find(b => b.textContent === 'Leave project').click(); await tick(); await tick(); // NEW
    assert.equal(submitted.successorUserId, 'bob'); assert.match(f.ui.__trellisGardenHome.sharedRows.textContent, /Leaving/); assert.equal(root.querySelector('[data-project-focus="shared:open"]').disabled, true); // NEW
}); // NEW

test('cancelling deletion keeps the unsaved file and Save and move to Trash saves before the mutation', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); const order = []; let dirty = true; // NEW
    const file = { fileObject: { path: '/garden' }, isModified: () => dirty, save(_force, success) { order.push('save'); dirty = false; success(); } }; f.setCurrent(file); // NEW
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'dirty', name: 'Draft', source: 'library', userCount: 1, available: true, path: '/garden' }] }); // NEW
    f.window.trellisGardenLibrary.actions = async () => ({ canDelete: true }); f.window.trellisGardenLibrary.trash = async () => { order.push('trash'); return { ok: true }; }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const root = f.window.document.querySelector('.trellis-projects-root'); // NEW
    if (!f.ui.__trellisGardenHome.activeLibraryDetail) projectActions(f.ui.__trellisGardenHome, 'dirty'); root.querySelector('[data-project-focus="dirty:remove"]').click(); await tick(); [...f.ui.__trellisGardenHome.confirmation.panel.querySelectorAll('button')].find(b => b.textContent === 'Cancel').click(); assert.equal(f.ui.getCurrentFile(), file); assert.equal(dirty, true); assert.deepEqual(order, []); // NEW
    if (!f.ui.__trellisGardenHome.activeLibraryDetail) projectActions(f.ui.__trellisGardenHome, 'dirty'); root.querySelector('[data-project-focus="dirty:remove"]').click(); await tick(); [...f.ui.__trellisGardenHome.confirmation.panel.querySelectorAll('button')].find(b => b.textContent === 'Save and move to Trash').click(); await tick(); await tick(); assert.deepEqual(order, ['save', 'trash']); // NEW
}); // NEW

test('remote retirement omits unfinished content, detects intervening edits, and unfreezes on cancellation', async () => { // NEW
    const f = fixture(); let retiring, changed, enabled = true; f.window.trellisGardenLibrary.onRetiring = listener => { retiring = listener; }; // NEW
    const model = { addListener(_event, listener) { changed = listener; }, removeListener() {} }; f.ui.editor = { graph: { getModel: () => model, isEnabled: () => enabled, setEnabled: value => { enabled = value; } }, addListener() {} }; // NEW
    const file = { fileObject: { path: '/remote.drawio' }, isModified: () => true }; f.setCurrent(file); f.ui.getFileData = () => '<draft/>'; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const prepared = await retiring({ phase: 'prepare', path: '/remote.drawio' }); // NEW
    assert.equal(prepared.xml, undefined); // CHANGE
     assert.equal(enabled, false); changed(); await assert.rejects(retiring({ phase: 'commit', path: '/remote.drawio' }), /changed/); // NEW
    assert.equal(f.ui.getCurrentFile(), file); await retiring({ phase: 'cancel' }); assert.equal(enabled, true); // NEW
}); // NEW

/** A single project keeps lifecycle cases focused on the real controls and bridge boundary. */ // CHANGE
async function removalFixture(overrides = {}, options) { // CHANGE
    const f = fixture(options); f.setSession({ identityId: 'alice', username: 'Alice' }); // CHANGE
    const project = { diagramId: 'garden', name: 'Apple garden', source: 'library', userCount: 1, available: true, path: '/garden', ...overrides }; // CHANGE
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [project] }); // CHANGE
    f.window.trellisGardenLibrary.actions = async () => ({ canDelete: true }); // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); // CHANGE
    f.ui.__trellisGardenHome.setProjectView('private'); projectActions(f.ui.__trellisGardenHome, project.diagramId); return { ...f, project, state: f.ui.__trellisGardenHome }; // CHANGE // CHANGE
} // CHANGE

test('library, creation and management controls retain production semantic styles', async () => { // CHANGE
    const f = await removalFixture({ canRename: true, canEditSuffix: true, projectName: 'Apple garden' }), root = f.state.projectsRoot; // CHANGE
    const find = label => [...root.querySelectorAll('button')].find(node => node.textContent === label); // CHANGE
    for (const node of root.querySelectorAll('button')) { // CHANGE: inline actions intentionally use link presentation with native button semantics.
        if (node.matches('.trellis-library-empty-action')) { assert.equal(node.type, 'button'); assert.ok(node.getAttribute('aria-label')); } else assert.ok(node.classList.contains('trellis-button'), node.textContent); // CHANGE
    } // CHANGE
    for (const [label, variant] of [['Open', 'open'], ['Create Garden Project', 'add'], ['Move to Trash…', 'danger'], ['Log out', 'close'], ['Reload', 'neutral']]) assert.equal(find(label).dataset.trellisButtonVariant, variant, label); // CHANGE
    assert.equal(root.querySelector('.trellis-library-create>summary').dataset.trellisButtonVariant, 'add'); assert.equal(f.state.privateRows.querySelector('.trellis-project-menu>summary').dataset.trellisButtonVariant, 'neutral'); // CHANGE
    assert.equal(f.state.projectTabs.private.getAttribute('aria-current'), 'page'); f.state.projectTabs.trash.click(); assert.equal(f.state.projectTabs.trash.getAttribute('aria-current'), 'page'); assert.equal(f.state.projectTabs.private.hasAttribute('aria-current'), false); // CHANGE
    f.state.projectTabs.private.click(); find('Create Garden Project').click(); assert.equal(f.state.creationForm.querySelector('button[type=submit]').dataset.trellisButtonVariant, 'add'); f.state.creationForm.querySelector('button:last-of-type').click(); // CHANGE
    find('Edit my suffix').click(); assert.equal(f.state.activeLibraryDetail.querySelector('button').dataset.trellisButtonVariant, 'open'); find('Save suffix'); // CHANGE
}); // CHANGE

test('community creation, requests and destructive submissions retain their semantic variants', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice' }); f.window.trellisGardenCommunities = { listRequests: async () => ({ requests: [] }), list: async () => ({ communities: [{ id: 'community', name: 'Neighborhood', canAdminister: true, administrators: ['alice'], memberIds: ['alice'], gardens: [{ diagramId: 'garden', name: 'Apple garden', joined: false }], admissions: [{ id: 'admission', name: 'New garden' }] }] }) }; // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome, find = label => [...state.activeLibraryDetail.querySelectorAll('button')].find(node => node.textContent === label); // CHANGE
    state.creationButtons.find(node => node.dataset.quickstartProjectKind === 'communities').click(); assert.equal(state.actionPanel.querySelector('button[type=submit]').dataset.trellisButtonVariant, 'add'); find('Cancel').click(); // CHANGE
    browseCommunity(state, 'community'); [...state.communitiesRows.querySelectorAll('button')].find(node => node.textContent === 'Manage community').click(); // CHANGE
    for (const label of ['Detach garden', 'Decline garden']) { find(label).click(); assert.equal(state.actionPanel.querySelector('button[type=submit]').dataset.trellisButtonVariant, 'danger'); find('Cancel').click(); } // CHANGE
    state.activeLibraryDetail.querySelector('.trellis-library-back').click(); [...state.communitiesRows.querySelectorAll('button')].find(node => node.textContent === 'Request access').click(); assert.equal(state.actionPanel.querySelector('button[type=submit]').dataset.trellisButtonVariant, 'add'); // CHANGE
}); // CHANGE

test('lifecycle prompts retain functional host button fallbacks before the shared helper loads', async () => { // CHANGE
    const f = await removalFixture({}, { sharedButtons: false }); if (!f.ui.__trellisGardenHome.activeLibraryDetail) projectActions(f.ui.__trellisGardenHome, 'garden'); f.state.projectsRoot.querySelector('[data-project-focus="garden:remove"]').click(); await tick(); // CHANGE
    const panel = f.state.confirmation.panel; assert.equal(panel.querySelector('button').className, 'geBtn'); panel.querySelector('button:last-child').click(); assert.equal(f.ui.dialogs.length, 1); // CHANGE
}); // CHANGE

test('modal cancellation preserves the library, traps focus, and resolves refreshed origins', async () => { // CHANGE
    for (const dismissal of ['cancel', 'escape', 'close']) { // CHANGE
        const f = await removalFixture(), root = f.state.projectsRoot; // CHANGE
        const search = f.state.searchControl; search.value = 'Apple'; search.dispatchEvent(new f.window.Event('input')); // CHANGE
        root.querySelector('.trellis-project-menu').open = true; root.scrollTop = 123; // CHANGE
        root.querySelector('.trellis-project-menu').open = true; if (!f.ui.__trellisGardenHome.activeLibraryDetail) projectActions(f.ui.__trellisGardenHome, 'garden'); root.querySelector('[data-project-focus="garden:remove"]').click(); await tick(); // CHANGE
        const prompt = f.state.confirmation, cancel = prompt.controls.lastChild; assert.equal(f.ui.dialogs.length, 2); assert.equal(f.state.activeLibraryDetail, null); assert.equal(f.state.projectsRoot.isConnected, true); assert.equal(root.inert, true); // CHANGE
        assert.equal(f.window.document.activeElement, cancel); assert.equal(prompt.panel.getAttribute('role'), 'alertdialog'); assert.equal(f.window.document.getElementById(prompt.panel.getAttribute('aria-labelledby')), prompt.heading); // CHANGE
        const key = (name, shiftKey = false) => f.window.document.activeElement.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: name, shiftKey, bubbles: true, cancelable: true })); // CHANGE
        key('Tab'); assert.equal(f.window.document.activeElement, prompt.controls.firstChild); key('Tab', true); assert.equal(f.window.document.activeElement, cancel); // CHANGE
        search.focus(); assert.equal(f.window.document.activeElement, cancel); f.ui.dialog.bg.click(); assert.equal(f.state.confirmation, prompt); // CHANGE
        reloadProjects(f.ui.__trellisGardenHome); await tick(); assert.equal(f.window.document.activeElement, cancel); // CHANGE
        if (dismissal === 'cancel') cancel.click(); else if (dismissal === 'escape') key('Escape'); else f.ui.dialog.container.querySelector('.geButton').click(); // CHANGE
        await new Promise(resolve => setTimeout(resolve, 5)); assert.equal(f.ui.dialogs.length, 1); assert.equal(f.ui.dialog.container.firstChild, root); assert.equal(root.inert, false); // CHANGE
        assert.equal(f.window.document.activeElement.getAttribute('data-project-focus'), 'garden:menu'); assert.equal(search.value, 'Apple'); // CHANGE assert.equal(root.scrollTop, 123); assert.equal(root.querySelector('details[data-project-details="garden:locations"]').open, true); // CHANGE
    } // CHANGE
}); // CHANGE

test('confirmation focus containment includes only its active Quickstart companion', async () => { // CHANGE
    const f = await removalFixture(); if (!f.ui.__trellisGardenHome.activeLibraryDetail) projectActions(f.ui.__trellisGardenHome, 'garden'); f.state.projectsRoot.querySelector('[data-project-focus="garden:remove"]').click(); await tick(); // CHANGE
    const prompt = f.state.confirmation, owner = f.ui.dialog.container, companion = f.window.document.createElement('section'); // CHANGE
    companion.innerHTML = '<button>Move Quickstart</button><div hidden><button>Hidden guidance</button></div><button>Close Quickstart</button>'; f.window.document.body.appendChild(companion); // CHANGE
    f.ui.editor = { graph: { __trellisQuickstart: { getCompanion: element => element === owner ? companion : null } } }; // CHANGE
    const key = shiftKey => f.window.document.activeElement.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true })); // CHANGE
    prompt.controls.lastChild.focus(); key(false); assert.equal(f.window.document.activeElement, companion.firstChild); // CHANGE
    key(false); assert.equal(f.window.document.activeElement, companion.lastChild); key(false); assert.equal(f.window.document.activeElement, prompt.controls.firstChild); // CHANGE
    key(true); assert.equal(f.window.document.activeElement, companion.lastChild); // CHANGE
    f.state.searchControl.focus(); assert.equal(f.window.document.activeElement, prompt.controls.lastChild); // CHANGE
    prompt.controls.lastChild.click(); // CHANGE
}); // CHANGE

test('cancelling after the originating project disappears falls back to library search', async () => { // CHANGE
    const f = await removalFixture(); if (!f.ui.__trellisGardenHome.activeLibraryDetail) projectActions(f.ui.__trellisGardenHome, 'garden'); f.state.projectsRoot.querySelector('[data-project-focus="garden:remove"]').click(); await tick(); // CHANGE
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [] }); await f.emitStatus({ session: await f.window.trellisIdentity.getSession() }); reloadProjects(f.state); await tick(); // CHANGE: status signals defer data changes until cadence or explicit refresh.
    f.state.confirmation.controls.lastChild.click(); await new Promise(resolve => setTimeout(resolve, 5)); assert.equal(f.window.document.activeElement, f.state.searchControl); // CHANGE
}); // CHANGE

test('cancelled or identity-invalidated membership responses cannot modify another dialog', async () => { // CHANGE
    for (const invalidate of ['cancel', 'identity']) { // CHANGE
        const f = await removalFixture(); let release; f.window.trellisGardenLibrary.actions = () => new Promise(resolve => { release = resolve; }); // CHANGE
        if (!f.ui.__trellisGardenHome.activeLibraryDetail) projectActions(f.ui.__trellisGardenHome, 'garden'); f.state.projectsRoot.querySelector('[data-project-focus="garden:remove"]').click(); const panel = f.state.confirmation.panel; // CHANGE
        if (invalidate === 'cancel') f.state.confirmation.controls.lastChild.click(); else await f.emitStatus({ session: { identityId: 'bob', username: 'Bob' } }); // CHANGE
        const other = f.window.document.createElement('section'); f.ui.showDialog(other, 200, 100, true, true); release({ canDelete: true }); await tick(); // CHANGE
        assert.equal(panel.isConnected, false); assert.equal(f.ui.dialog.container.firstChild, other); assert.equal(other.textContent, ''); // CHANGE
    } // CHANGE
}); // CHANGE

test('membership failures and ineligible actions stay cancellable without exposing a destructive button', async () => { // CHANGE
    for (const fail of [false, true]) { // CHANGE
        const f = await removalFixture(); f.window.trellisGardenLibrary.actions = async () => { if (fail) throw new Error('Membership unavailable'); return { canDelete: false, canLeave: false, reason: 'No connected successor' }; }; // CHANGE
        if (!f.ui.__trellisGardenHome.activeLibraryDetail) projectActions(f.ui.__trellisGardenHome, 'garden'); f.state.projectsRoot.querySelector('[data-project-focus="garden:remove"]').click(); await tick(); const prompt = f.state.confirmation; // CHANGE
        assert.match(prompt.error.textContent, fail ? /Membership unavailable/ : /No connected successor/); assert.equal(prompt.controls.children.length, 1); prompt.controls.lastChild.click(); assert.equal(f.ui.dialogs.length, 1); // CHANGE
    } // CHANGE
}); // CHANGE

test('pending mutations block duplicate submission and dismissal; bridge failures remain retryable', async () => { // CHANGE
    const f = await removalFixture(); let reject, calls = 0; f.window.trellisGardenLibrary.trash = () => { calls++; return new Promise((_resolve, failure) => { reject = failure; }); }; // CHANGE
    if (!f.ui.__trellisGardenHome.activeLibraryDetail) projectActions(f.ui.__trellisGardenHome, 'garden'); f.state.projectsRoot.querySelector('[data-project-focus="garden:remove"]').click(); await tick(); const prompt = f.state.confirmation; // CHANGE
    prompt.controls.firstChild.click(); prompt.controls.firstChild.click(); prompt.controls.lastChild.click(); f.ui.dialog.container.querySelector('.geButton').click(); // CHANGE
    prompt.panel.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); // CHANGE
    assert.equal(calls, 1); assert.equal(prompt.busy, true); assert.equal(prompt.panel.getAttribute('aria-busy'), 'true'); assert.equal(f.ui.dialogs.length, 2); // CHANGE
    reject(new Error('Project is busy')); await tick(); assert.equal(prompt.busy, false); assert.match(prompt.error.textContent, /Project is busy/); assert.equal(prompt.controls.firstChild.disabled, false); // CHANGE
    f.window.trellisGardenLibrary.trash = async () => { calls++; return { ok: true }; }; prompt.controls.firstChild.click(); await tick(); // CHANGE
    assert.equal(calls, 2); assert.equal(f.state.confirmation, null); assert.equal(f.ui.dialogs.length, 1); // CHANGE
}); // CHANGE

test('save failures preserve the dirty editor; discard skips saving before moving to Trash', async () => { // CHANGE
    for (const discard of [false, true]) { // CHANGE
        const f = await removalFixture(); let saves = 0, moves = 0; const file = { fileObject: { path: '/garden' }, isModified: () => true, save(_force, _ok, fail) { saves++; fail(new Error('Disk full')); } }; f.setCurrent(file); // CHANGE
        f.window.trellisGardenLibrary.trash = async () => { moves++; return { ok: true }; }; if (!f.ui.__trellisGardenHome.activeLibraryDetail) projectActions(f.ui.__trellisGardenHome, 'garden'); f.state.projectsRoot.querySelector('[data-project-focus="garden:remove"]').click(); await tick(); // CHANGE
        const prompt = f.state.confirmation; (discard ? prompt.controls.children[1] : prompt.controls.firstChild).click(); await tick(); // CHANGE
        if (discard) { assert.equal(saves, 0); assert.equal(moves, 1); assert.equal(f.ui.getCurrentFile(), null); } // CHANGE
        else { assert.equal(saves, 1); assert.equal(moves, 0); assert.equal(f.ui.getCurrentFile(), file); assert.match(prompt.error.textContent, /Disk full/); assert.equal(prompt.controls.firstChild.disabled, false); } // CHANGE
    } // CHANGE
}); // CHANGE

test('a delayed save cannot authorize a mutation after the identity changes', async () => { // CHANGE
    const f = await removalFixture(); let finishSave, moves = 0; const file = { fileObject: { path: '/garden' }, isModified: () => true, save(_force, success) { finishSave = success; } }; f.setCurrent(file); // CHANGE
    f.window.trellisGardenLibrary.trash = async () => { moves++; return { ok: true }; }; if (!f.ui.__trellisGardenHome.activeLibraryDetail) projectActions(f.ui.__trellisGardenHome, 'garden'); f.state.projectsRoot.querySelector('[data-project-focus="garden:remove"]').click(); await tick(); // CHANGE
    f.state.confirmation.controls.firstChild.click(); await f.emitStatus({ session: null }); finishSave(); await tick(); assert.equal(moves, 0); assert.equal(f.ui.getCurrentFile(), file); assert.equal(f.state.confirmation, null); // CHANGE
}); // CHANGE

test('a delayed bridge completion cannot close the editor after identity invalidation', async () => { // CHANGE
    const f = await removalFixture(); let finishMove; const file = { fileObject: { path: '/garden' }, isModified: () => false }; f.setCurrent(file); // CHANGE
    f.window.trellisGardenLibrary.trash = () => new Promise(resolve => { finishMove = resolve; }); if (!f.ui.__trellisGardenHome.activeLibraryDetail) projectActions(f.ui.__trellisGardenHome, 'garden'); f.state.projectsRoot.querySelector('[data-project-focus="garden:remove"]').click(); await tick(); // CHANGE
    f.state.confirmation.controls.firstChild.click(); await f.emitStatus({ session: null }); finishMove({ ok: true }); await tick(); assert.equal(f.ui.getCurrentFile(), file); assert.equal(f.state.confirmation, null); // CHANGE
}); // CHANGE

test('editor changes invalidate an unsubmitted prompt and a delayed save cannot retire a replacement document', async () => { // CHANGE
    for (const saving of [false, true]) { // CHANGE
        const f = fixture(); let onFileLoaded, finishSave, moves = 0; // CHANGE
        f.ui.editor = { addListener(name, callback) { if (name === 'fileLoaded') onFileLoaded = callback; } }; // CHANGE
        const original = { fileObject: { path: '/garden' }, isModified: () => saving, save(_force, success) { finishSave = success; } }, replacement = { isModified: () => true }; f.setCurrent(original); // CHANGE
        f.setSession({ identityId: 'alice', username: 'Alice' }); f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'garden', name: 'Apple garden', source: 'library', userCount: 1, available: true, path: '/garden' }] }); // CHANGE
        f.window.trellisGardenLibrary.actions = async () => ({ canDelete: true }); f.window.trellisGardenLibrary.trash = async () => { moves++; return { ok: true }; }; // CHANGE
        f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; if (!f.ui.__trellisGardenHome.activeLibraryDetail) projectActions(f.ui.__trellisGardenHome, 'garden'); state.projectsRoot.querySelector('[data-project-focus="garden:remove"]').click(); await tick(); // CHANGE
        if (saving) state.confirmation.controls.firstChild.click(); f.setCurrent(replacement); onFileLoaded(); if (saving) finishSave(); await tick(); // CHANGE
        assert.equal(moves, 0); assert.equal(f.ui.getCurrentFile(), replacement); assert.equal(state.confirmation, null); assert.equal(f.ui.dialogs.length, 1); // CHANGE
    } // CHANGE
}); // CHANGE

test('retiring the current editor suppresses its automatic splash and leaves only the library', async () => { // CHANGE
    for (const remoteCommit of [false, true]) { // CHANGE
        const f = fixture(); let retiring, suppressed; f.window.trellisGardenLibrary.onRetiring = listener => { retiring = listener; }; // CHANGE
        const file = { fileObject: { path: '/garden' }, isModified: () => false }; f.setCurrent(file); f.setSession({ identityId: 'alice', username: 'Alice' }); // CHANGE
        f.ui.fileLoaded = (value, noDialogs) => { suppressed = noDialogs; f.setCurrent(value); if (!value && !noDialogs) f.ui.showDialog(f.window.document.createElement('section'), 200, 100, true, true); }; // CHANGE
        f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'garden', name: 'Apple garden', source: 'library', userCount: 1, path: '/garden', available: true }] }); // CHANGE
        f.window.trellisGardenLibrary.actions = async () => ({ canDelete: true }); // CHANGE
        f.window.trellisGardenLibrary.trash = async () => { if (remoteCommit) { await retiring({ phase: 'prepare', path: '/garden' }); await retiring({ phase: 'commit', path: '/garden' }); } return { ok: true }; }; // CHANGE
        f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; if (!f.ui.__trellisGardenHome.activeLibraryDetail) projectActions(f.ui.__trellisGardenHome, 'garden'); state.projectsRoot.querySelector('[data-project-focus="garden:remove"]').click(); await tick(); // CHANGE
        state.confirmation.controls.firstChild.click(); await tick(); assert.equal(suppressed, true); assert.equal(f.ui.dialogs.length, 1); assert.equal(f.ui.dialog.container.firstChild, state.projectsRoot); assert.equal(state.confirmation, null); // CHANGE
    } // CHANGE
}); // CHANGE

test('standalone Trash works while signed out and names its device-only consequences', async () => { // CHANGE
    const f = fixture(); let payload; f.window.trellisGardenLibrary.listLocal = async () => ({ folder: '/local', gardens: [{ source: 'local', name: 'Standalone', path: '/local/file.drawio', available: true }] }); // CHANGE
    f.window.trellisGardenLibrary.trash = async input => { payload = input; return { ok: true }; }; f.window.TrellisGardenHome.showProjects(f.ui); await tick(); // CHANGE
    const state = f.ui.__trellisGardenHome; if (!f.ui.__trellisGardenHome.activeLibraryDetail) projectActions(f.ui.__trellisGardenHome, '/local/file.drawio'); state.projectsRoot.querySelector('[data-project-focus="/local/file.drawio:remove"]').click(); await tick(); // CHANGE
    assert.match(state.confirmation.description.textContent, /on this device.*Neighboring files and assets/); state.confirmation.controls.firstChild.click(); await tick(); // CHANGE
    assert.equal(payload.path, '/local/file.drawio'); assert.equal(payload.source, 'local'); assert.equal(payload.confirm, true); // CHANGE
}); // CHANGE

test('permanent deletion uses explicit modal confirmation and retains local and paired-device copy', async () => { // CHANGE
    for (const source of ['local', 'library']) { // CHANGE
        const f = await removalFixture(); let payload, calls = 0; f.window.trellisGardenLibrary.listTrash = async () => ({ gardens: [{ trashId: 'retained', diagramId: 'garden', name: 'Retained Apple garden', source }] }); // CHANGE
        f.window.trellisGardenLibrary.purge = async input => { calls++; payload = input; if (calls === 1) throw new Error('Retry deletion'); return { ok: true }; }; // CHANGE
        f.state.projectLoadHeaders.trash.reload.click(); await tick(); await f.state.setProjectView('trash'); f.state.trashRows.querySelector('[data-project-focus="retained:purge"]').click(); const prompt = f.state.confirmation; // CHANGE
        assert.match(prompt.heading.textContent, /Retained Apple garden/); assert.match(prompt.description.textContent, source === 'local' ? /retained local file/ : /paired devices/); assert.equal(prompt.panel.querySelector('input'), null); // CHANGE
        assert.equal(f.window.document.activeElement, prompt.controls.lastChild); assert.equal(prompt.controls.firstChild.getAttribute('data-trellis-button-variant'), 'danger'); // CHANGE
        prompt.controls.firstChild.click(); await tick(); assert.match(prompt.error.textContent, /Retry deletion/); prompt.controls.firstChild.click(); await tick(); // CHANGE
        assert.equal(payload.confirm, true); assert.equal(payload.trashId, 'retained'); assert.equal(f.state.confirmation, null); assert.equal(f.ui.dialogs.length, 1); // CHANGE
    } // CHANGE
}); // CHANGE

/** Guide requests are scoped to an existing project and preserve live project-browser forms. */ // NEW
async function quickstartProjectFixture() {
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' });
    const records = [], token = { diagramId: 'target' };
    f.ui.editor = { graph: { __trellisQuickstart: { capture: () => token, record: (kind, captured) => records.push({ kind, captured }) } } };
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [
        { diagramId: 'first', name: 'First project', available: true, canRename: true, source: 'library' },
        { diagramId: 'target', name: 'Current project', available: true, canRename: true, source: 'library' }
    ] });
    f.window.trellisGardenCommunities = { onStatus() {}, listRequests: async () => ({ requests: [] }), list: async () => ({ communities: [
        { id: 'community', name: 'Neighborhood', description: '', gardens: [{ diagramId: 'unrelated', name: 'Other garden', description: '', joined: false }], admissions: [] }
    ] }) };
    f.window.TrellisGardenHome.showProjects(f.ui, { highlight: 'community-sharing', diagramId: 'target' }); await tick();
    return { ...f, records, state: f.ui.__trellisGardenHome };
}

test('quickstart highlights communities after loading and reuses open dialogs without losing drafts or focus', async () => { // NEW
    const f = await quickstartProjectFixture(), original = f.state.projectsRoot;
    assert.equal(original.dataset.quickstartSurface, 'projects');
    f.window.TrellisGardenHome.showProjects(f.ui, { highlight: 'community-sharing', diagramId: 'target', communityPath: 'create' });
    const create = original.querySelector('[data-trellis-quickstart="community-sharing"]'); assert.equal(create.textContent, 'Garden community'); create.click();
    const form = f.state.actionPanel.querySelector('form'), name = form.querySelector('input[aria-label="Community name"]'); name.value = 'My unsent community'; name.focus();
    assert.equal(form.querySelector('[aria-label="Garden project"]').value, 'target'); // CHANGE: the location picker is also a select.
    f.window.TrellisGardenHome.showProjects(f.ui, { highlight: 'community-sharing', diagramId: 'target', communityPath: 'existing' }); await tick();
    assert.equal(f.state.projectsRoot, original); assert.equal(f.state.actionPanel.querySelector('form'), form); assert.equal(name.value, 'My unsent community'); assert.equal(f.window.document.activeElement, name);
    f.ui.hideDialog(); assert.equal(f.state.quickstartHighlight, null);
});

test('both community paths preselect the requested project and record only successful submission', async () => { // NEW
    for (const route of ['create', 'existing']) {
        const f = await quickstartProjectFixture(); let sent, fail = true;
        const action = async payload => { sent = payload; if (fail) throw new Error('Try again'); return { status: 'pending' }; };
        f.window.trellisGardenCommunities.create = action; f.window.trellisGardenCommunities.addGarden = action;
        if (route === 'create') f.state.creationButtons.find(node => node.dataset.quickstartProjectKind === 'communities').click();
        else { const group = f.state.communitiesRows.querySelector('.trellis-community-card'); group.querySelector('[data-quickstart-community-add]').click(); }
        const form = f.state.actionPanel.querySelector('form');
        assert.equal(form.querySelector('[aria-label="Garden project"]').value, 'target'); // CHANGE
        assert.equal(form.dataset.quickstartForm, route === 'create' ? 'community-create' : 'community-admit'); // NEW
        assert.equal(form.querySelector('[data-trellis-quickstart="community-gardenDescription"]').getAttribute('aria-label'), 'Garden description'); // NEW
        assert.equal(form.querySelector('[data-trellis-quickstart="community-submit"]').type, 'submit'); // NEW
        const name = form.querySelector('input[aria-label="Community name"]'); if (name) name.value = 'Shared neighborhood';
        if (route === 'create') { await tick(); await selectCommunityHome(form); } // NEW: submit valid details through the current native form.
        form.requestSubmit(); await tick(); assert.match(form.textContent, /Try again/); assert.equal(f.records.length, 0); // CHANGE
        fail = false; form.requestSubmit(); await tick(); assert.equal(sent.diagramId, 'target'); assert.equal(f.records.length, 1); assert.equal(f.records[0].kind, 'community');
    }
});

test('community guide requests are cleared on identity changes', async () => { // NEW
    const f = await quickstartProjectFixture(); f.setSession({ identityId: 'bob', username: 'Bob' }); await f.emitStatus({ session: { identityId: 'bob', username: 'Bob' } }); await tick();
    assert.equal(f.state.quickstartHighlight, null);
});

test('switching community paths during a descriptor read retains its completion and pending project selection', async () => { // NEW
    const f = await quickstartProjectFixture(); let release;
    f.window.trellisGardenLibrary.list = async options => options?.diagramId === 'late' ? new Promise(resolve => { release = resolve; }) : { gardens: [] };
    f.window.TrellisGardenHome.showProjects(f.ui, { highlight: 'community-sharing', diagramId: 'late' }); await tick();
    const request = f.state.quickstartHighlight; assert.equal(request.loading, true);
    f.window.TrellisGardenHome.showProjects(f.ui, { highlight: 'community-sharing', diagramId: 'late', communityPath: 'create' });
    assert.equal(f.state.quickstartHighlight, request);
    f.state.creationButtons.find(node => node.dataset.quickstartProjectKind === 'communities').click();
    const form = f.state.actionPanel.querySelector('form'), select = form.querySelector('[aria-label="Garden project"]'); // CHANGE
    assert.equal(select.value, 'late'); assert.equal(select.selectedOptions[0].disabled, true); assert.equal(form.querySelector('[type=submit]').disabled, true);
    release({ gardens: [{ diagramId: 'late', name: 'Loaded current garden', available: true, canRename: true, source: 'library' }] }); await tick(); await tick();
    assert.equal(request.loading, false); assert.equal(select.value, 'late'); assert.equal(select.selectedOptions[0].disabled, false); assert.equal(form.querySelector('[type=submit]').disabled, false);
});

test('directory reviews page safely and redo preserves the form until durable acceptance', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice', generation: 1, username: 'Alice' }); let accepted, sent, pages = 0; // CHANGE
    const community = { id: 'community', name: 'Current name', description: 'Current description', canAdminister: true, administrators: ['alice'], memberIds: ['alice'], gardens: [], admissions: [] }; // CHANGE
    f.window.trellisGardenCommunities = { onStatus() {}, listRequests: async () => ({ requests: [] }), list: async () => ({ communities: [community] }), listDirectoryReviews: async input => { pages++; return input.after ? { entries: [], next: null } : { entries: [{ id: 'review-id', sourceId: 'source', actorIdentityId: '<img src=x onerror=alert(1)>', kind: 'details', data: { name: '<script>unsafe</script>' }, canRedo: true }], next: 'review-id' }; }, resolveDirectoryReview: async input => { sent = input; return new Promise(resolve => { accepted = resolve; }); } }; // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; // CHANGE
    const find = (root, label) => [...root.querySelectorAll('button')].find(button => button.textContent === label); // CHANGE
    assert.equal(pages, 0); browseCommunity(state, 'community'); find(state.communitiesRows, 'Manage community').click(); find(state.activeLibraryDetail, 'Review changes').click(); await tick(); // CHANGE
    assert.equal(pages, 1); assert.equal(state.actionPanel.querySelector('img,script'), null); assert.match(state.actionPanel.textContent, /<script>unsafe/); // CHANGE
    find(state.actionPanel, 'More changes').click(); await tick(); assert.equal(pages, 2); // CHANGE
    find(state.actionPanel, 'Redo').click(); const form = state.actionPanel.querySelector('form'); // CHANGE
    assert.equal(form.querySelector('[aria-label="Community name"]').value, 'Current name'); // CHANGE
    form.querySelector('[aria-label="Community name"]').value = 'Reviewed name'; await tick(); await selectCommunityHome(form); form.requestSubmit(); await tick(); // CHANGE
    assert.equal(form.isConnected, true); assert.equal(sent.reviewId, 'review-id'); assert.equal(sent.data.name, 'Reviewed name'); assert.equal(sent.action, 'redo'); // CHANGE
    accepted({ ok: true }); await tick(); assert.equal(form.isConnected, false); // CHANGE
}); // CHANGE

/** Controlled real opening boundaries verify presentation, replacement safety, and observer cleanup. */ // NEW
function loadingFixture() { // NEW
    const f = fixture(); let finishRead, finishPrepare, receive, detached = 0, preparations = 0; // NEW
    f.window.trellisGardenLibrary.onOpenProgress = listener => { receive = listener; return () => detached++; }; // NEW
    f.window.trellisGardenLibrary.prepareOpen = () => { preparations++; return new Promise(resolve => { finishPrepare = resolve; }); }; // NEW
    f.ui.readGraphFile = (success, _failure, _filename, noDraft, options) => { assert.equal(noDraft, true); assert.equal(options.prepared, true); finishRead = success; }; // NEW
    return { ...f, preparations: () => preparations, detached: () => detached, prepare: () => finishPrepare({ path: '/garden.drawio' }), progress: value => receive({ requestId: f.ui.__trellisOpenOperation.requestId, ...value }), read: () => finishRead({ path: '/garden.drawio' }, '<mxGraphModel><root/></mxGraphModel>', {}, 'Garden', false) }; // NEW
} // NEW
test('loading shows measured stage progress, survives the switch, and waits for access readiness', async () => { // NEW
    const f = loadingFixture(); let ready; f.window.Trellis = { sharing: { whenOpenReady: () => new Promise(resolve => { ready = resolve; }) } }; // NEW
    const opening = f.window.TrellisGardenHome.openPath(f.ui, '/garden.drawio'); await tick(); // NEW
    const card = f.window.document.querySelector('.trellis-garden-loading'), bar = card.querySelector('progress'); // NEW
    assert.ok(card.isConnected); assert.equal(bar.hasAttribute('value'), false); assert.equal(f.preparations(), 1); // NEW
    f.progress({ completed: 2, total: 4 }); assert.equal(bar.value, 2); assert.equal(bar.max, 4); // NEW
    f.prepare(); await tick(); assert.equal(card.querySelector('[data-open-stage=read]').dataset.state, 'active'); assert.equal(bar.hasAttribute('value'), false); // NEW
    f.read(); await tick(); assert.equal(card.isConnected, true); assert.equal(card.querySelector('button').hidden, true); assert.equal(card.querySelector('[data-open-stage=prepare]').dataset.state, 'active'); // NEW
    ready(); assert.equal(await opening, true); assert.equal(card.isConnected, false); assert.equal(f.detached(), 1); assert.equal(f.ui.__trellisGardenOpening, false); // NEW
}); // NEW
test('opening keeps its loader through access verification and hands terminal access screens keyboard ownership', async () => { // NEW
    for (const state of ['unavailable', 'error']) { // NEW
        const f = loadingFixture(); let restore; f.window.Trellis = { users: { whenLoginRestored: () => new Promise(resolve => { restore = resolve; }) } }; // NEW
        const editor = f.window.document.createElement('button'); editor.textContent = 'Editor'; f.window.document.body.append(editor); f.ui.diagramContainer = editor; // NEW
        const opening = f.window.TrellisGardenHome.openPath(f.ui, '/garden.drawio'); await tick(); f.prepare(); await tick(); f.read(); await tick(); // NEW
        const loader = f.window.document.querySelector('.trellis-garden-loading'); assert.equal(loader.hidden, false); assert.ok(loader.contains(f.window.document.activeElement)); // NEW
        assert.equal(f.window.document.querySelector('.trellis-users-access-unavailable'), null); // NEW
        const surface = f.window.document.createElement('div'), retry = f.window.document.createElement('button'); surface.className = 'trellis-users-access-overlay trellis-users-access-' + state; retry.textContent = state === 'error' ? 'Retry' : 'Return Home'; surface.append(retry); f.window.document.body.append(surface); await tick(); // NEW
        assert.equal(loader.hidden, true); assert.equal(f.window.document.activeElement, retry); assert.notEqual(surface.inert, true); // NEW
        restore({ ok: false }); assert.equal(await opening, true); assert.equal(loader.isConnected, false); assert.equal(f.window.document.activeElement, retry); assert.notEqual(editor.inert, true); // NEW
    } // NEW
}); // NEW
test('retrying access restores the existing loading screen while verification remains pending', async () => { // NEW
    const f = loadingFixture(); let restore; f.window.Trellis = { users: { whenLoginRestored: () => new Promise(resolve => { restore = resolve; }) } }; // NEW
    const opening = f.window.TrellisGardenHome.openPath(f.ui, '/garden.drawio'); await tick(); f.prepare(); await tick(); f.read(); await tick(); // NEW
    const loader = f.window.document.querySelector('.trellis-garden-loading'), surface = f.window.document.createElement('div'); surface.className = 'trellis-users-access-overlay trellis-users-access-error'; surface.innerHTML = '<button>Retry</button>'; f.window.document.body.append(surface); await tick(); // NEW
    assert.equal(loader.hidden, true); surface.remove(); await tick(); assert.equal(loader.hidden, false); assert.ok(loader.contains(f.window.document.activeElement)); // NEW
    restore({ ok: true }); assert.equal(await opening, true); // NEW
}); // NEW
test('canceling a slow verification immediately restores the editor and ignores late progress and results', async () => { // NEW
    const f = loadingFixture(), previous = { isModified: () => false }; f.setCurrent(previous); // NEW
    const opening = f.window.TrellisGardenHome.openPath(f.ui, '/garden.drawio'); await tick(); // NEW
    const card = f.window.document.querySelector('.trellis-garden-loading'); card.querySelector('button').click(); // NEW
    assert.equal(await opening, false); assert.equal(f.ui.getCurrentFile(), previous); assert.equal(f.detached(), 1); // NEW
    f.prepare(); await tick(); assert.equal(card.isConnected, false); assert.deepEqual(f.calls, []); // NEW
}); // NEW
test('identity invalidation and unload cancel pending opening without waiting for verification', async () => { // NEW
    for (const reason of ['identity', 'unload']) { // NEW
        const f = loadingFixture(); f.window.TrellisGardenHome.install(f.ui); // NEW
        const opening = f.window.TrellisGardenHome.openPath(f.ui, '/garden.drawio'); await tick(); // NEW
        if (reason === 'identity') await f.emitStatus({ session: { identityId: 'new', generation: 2 } }); else f.window.dispatchEvent(new f.window.Event('unload')); // NEW
        assert.equal(await opening, false); assert.equal(f.detached(), 1); assert.equal(f.ui.__trellisGardenOpening, false); // NEW
        f.prepare(); await tick(); assert.equal(f.ui.getCurrentFile(), null); // NEW
    } // NEW
}); // NEW
test('a stalled final stage keeps waiting and displays its slow notice without a timeout', async () => { // NEW
    const f = loadingFixture(), clock = homeClock(f); let ready; // NEW
    f.window.Trellis = { sharing: { whenOpenReady: () => new Promise(resolve => { ready = resolve; }) } }; // NEW
    const opening = f.window.TrellisGardenHome.openPath(f.ui, '/garden.drawio'); await tick(); f.prepare(); await tick(); f.read(); await tick(); // NEW
    await clock.advance(10000); const card = f.window.document.querySelector('.trellis-garden-loading'); assert.match(card.textContent, /taking longer than usual/); // NEW
    await clock.advance(300000); assert.equal(card.isConnected, true); assert.equal(f.ui.__trellisGardenOpening, true); // NEW
    ready(); assert.equal(await opening, true); assert.equal(clock.timers.size, 0); // NEW
}); // NEW
test('fileLoaded internal failures clear the card and never report a successful opening', async () => { // NEW
    const f = loadingFixture(); f.ui.fileLoaded = () => { f.ui.fileLoadedError = new Error('Decode failed'); }; // NEW
    const opening = f.window.TrellisGardenHome.openPath(f.ui, '/garden.drawio'); await tick(); f.prepare(); await tick(); f.read(); // NEW
    await assert.rejects(opening, /Decode failed/); assert.equal(f.window.document.querySelector('.trellis-garden-loading'), null); assert.equal(f.ui.__trellisGardenOpening, false); // NEW
}); // NEW
test('download and opening use one card and canceling leaves the library mounted', async () => { // NEW
    const f = fixture(); let download; f.window.TrellisGardenHome.showProjects(f.ui); await tick(); // NEW
    f.window.trellisGardenLibrary.download = () => new Promise(resolve => { download = resolve; }); // NEW
    const browser = f.ui.__trellisGardenHome.projectsRoot; // NEW
    const opening = f.window.TrellisGardenHome.openPath(f.ui, null, { download: 'garden', isActive: () => browser.isConnected }); await tick(); // NEW
    const card = f.window.document.querySelector('.trellis-garden-loading'); assert.match(card.textContent, /Waiting for an approved peer/); // NEW
    card.querySelector('button').click(); assert.equal(await opening, false); assert.equal(browser.isConnected, true); download({}); await tick(); // NEW
    assert.equal(f.ui.getCurrentFile(), null); // NEW
}); // NEW

test('download continues into the same card and validates saved data without touching drafts', async () => { // NEW
    const f = loadingFixture(); let deliver, reads = 0; // NEW
    f.window.trellisGardenLibrary.download = async () => ({}); f.window.trellisGardenLibrary.list = () => new Promise(resolve => { deliver = resolve; }); // NEW
    f.ui.chooseGardenDraft = async input => ({ ...input, draftPath: '/retained.draft' }); // NEW
    f.window.electron = { request(value, resolve) { assert.equal(value.action, 'deleteFile'); reads++; resolve(true); } }; // NEW
    const opening = f.window.TrellisGardenHome.openPath(f.ui, null, { download: 'garden' }); await tick(); // NEW
    const card = f.window.document.querySelector('.trellis-garden-loading'); deliver({ gardens: [{ diagramId: 'garden', available: true, path: '/garden.drawio' }] }); await tick(); // NEW
    assert.equal(f.window.document.querySelector('.trellis-garden-loading'), card); f.prepare(); await tick(); assert.equal(reads, 0); f.read(); // NEW
    assert.equal(await opening, true); assert.equal(reads, 0); // CHANGE
    const bad = loadingFixture(); bad.ui.readGraphFile = callback => callback({ path: '/garden.drawio' }, '<invalid/>'); // CHANGE // NEW
    bad.window.electron = { request() { assert.fail('Invalid recovery XML must not consume its draft'); } }; // NEW
    const failed = bad.window.TrellisGardenHome.openPath(bad.ui, '/garden.drawio'); await tick(); const rejected = assert.rejects(failed, /valid diagram/); bad.prepare(); await rejected; // CHANGE // NEW
    assert.equal(bad.ui.getCurrentFile(), null); // NEW
}); // NEW

test('garden opening suppresses native drafts and never consults the obsolete draft chooser', async () => { // CHANGE
    const f = loadingFixture(); f.ui.chooseGardenDraft = () => assert.fail('Garden draft chooser removed'); // CHANGE
    const opening = f.window.TrellisGardenHome.openPath(f.ui, '/garden.drawio'); await tick(); f.prepare(); await tick(); f.read(); // CHANGE
    assert.equal(await opening, true); assert.equal(f.ui.getCurrentFile().__trellisDisableDrafts, true); assert.equal(f.ui.getCurrentFile().modified, false); // CHANGE
}); // CHANGE

test('ordinary files opened from the library retain native draft recovery', async () => { // CHANGE
    const f = loadingFixture(), obsolete = '/ordinary.dtmp', removed = []; // CHANGE
    f.ui.chooseOrdinaryDraft = async input => ({ ...input, modified: true, draftPath: obsolete }); // CHANGE
    f.window.electron = { request(input, done) { if (input.action === 'deleteFile') removed.push(input.file); done(true); } }; // CHANGE
    const opening = f.window.TrellisGardenHome.openPath(f.ui, '/ordinary.drawio', { garden: false }); await tick(); f.prepare(); await tick(); f.read(); // CHANGE
    assert.equal(await opening, true); assert.equal(f.ui.getCurrentFile().__trellisDisableDrafts, undefined); // CHANGE
    assert.equal(f.ui.getCurrentFile().modified, true); assert.deepEqual(removed, [obsolete]); // CHANGE
}); // CHANGE

test('project and community links share review without manual invitation fields', async () => { // CHANGE
    for (const kind of ['project', 'community']) { const f = fixture(), opened = []; f.setSession({ identityId: 'alice', generation: 1, username: 'Alice' }); f.window.trellisGardenJoin = { list: async () => ({ requests: [] }) }; f.window.TrellisInvitations = { open: async (_ui, link) => opened.push(link) }; // CHANGE
        f.window.TrellisGardenHome.showProjects(f.ui, { focus: 'join' }); await tick(); const guide = f.ui.__trellisGardenHome.projectsRoot.querySelector('.trellis-join-guide'), input = guide.querySelector('textarea'); input.value = 'https://connections.example/connect#' + kind; input.dispatchEvent(new f.window.Event('input')); guide.querySelector('[data-trellis-quickstart="join-continue"]').click(); await tick(); assert.deepEqual(opened, ['https://connections.example/connect#' + kind]); assert.equal(guide.querySelector('[data-trellis-quickstart="join-name"]'), null); assert.equal(guide.querySelector('[data-trellis-quickstart="join-sender"]'), null); // CHANGE
    } // CHANGE
}); // CHANGE

test('project Duplicate waits for download and refresh restores availability', async () => { // CHANGE
    const f = fixture({ rowControls: true }); let copies = 0; // CHANGE
    const state = { session: { identityId: 'alice', username: 'Alice' }, projectRowNodes: new Map(), communities: [] }, project = { diagramId: 'garden', source: 'library', name: 'Remote garden', available: false, userCount: 1 }; // CHANGE
    const host = f.window.document.createElement('div'); f.window.document.body.append(host); // CHANGE
    f.window.trellisGardenLibrary.duplicate = async () => { copies++; return {}; }; // CHANGE
    host.append(f.window.TrellisGardenHome.projectRow(f.ui, state, project, 'management', true)); // CHANGE
    const duplicate = () => [...host.querySelectorAll('button')].find(button => button.textContent === 'Duplicate'); // CHANGE
    assert.equal(duplicate().disabled, true); assert.match(duplicate().parentElement.textContent, /Download this project first/); duplicate().click(); assert.equal(copies, 0); // CHANGE
    project.available = true; host.replaceChildren(f.window.TrellisGardenHome.projectRow(f.ui, state, project, 'management', true)); assert.equal(duplicate().disabled, false); // CHANGE
}); // CHANGE

/** Community admission exercises the actual starter handoff and existing admission bridge together. */ // NEW
test('Add garden creates and configures once, retains admission failure, and retries the same garden', async () => { // NEW
    const f = fixture({ imageDraft: null }); f.setSession({ identityId: 'alice', generation: 1, username: 'Alice' }); const mechanics = creationMechanics(f); let creates = 0, attempts = 0; const admitted = []; // CHANGE
    f.window.trellisGardenLibrary.create = async input => { assert.equal(input.fullImage, null); creates++; return { path: '/new-community-garden', entry: { diagramId: 'new-garden', name: 'New garden' } }; }; // CHANGE
    f.window.trellisGardenCommunities = { list: async () => ({ communities: [{ id: 'c', name: 'Neighborhood', homeLocation: { kind: 'city', cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }, gardens: [] }] }), listRequests: async () => ({ requests: [] }), addGarden: async input => { attempts++; admitted.push(input); if (attempts === 1) throw Error('Admission unavailable'); return { status: 'pending' }; } }; // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; browseCommunity(state); state.communitiesRows.querySelector('[data-quickstart-community-add]').click(); // NEW
    const form = state.actionPanel.querySelector('form'), garden = form.querySelector('select'); assert.equal(garden.options[0].textContent, 'Create a new garden…'); garden.value = '__new'; garden.dispatchEvent(new f.window.Event('change')); // NEW
    form.querySelector('[aria-label="New garden name"]').value = 'New garden'; form.querySelector('[aria-label="Garden description"]').value = 'A new plot'; form.requestSubmit(); await tick(); assert.equal(creates, 1); assert.equal(attempts, 0); // NEW
    assert.equal(mechanics.forms[0].setup.initialCityId, 'test-home'); // CHANGE: the parent community reaches the real starter handoff.
    await mechanics.forms[0].confirm(); await tick(); assert.equal(attempts, 1); assert.equal(state.projectTab, 'communities'); assert.match(state.actionPanel.textContent, /Admission unavailable/); // NEW
    state.actionPanel.querySelector('form').requestSubmit(); await tick(); assert.equal(creates, 1); assert.equal(attempts, 2); assert.deepEqual(admitted.map(input => input.diagramId), ['new-garden', 'new-garden']); assert.equal(admitted[1].description, 'A new plot'); assert.match(state.projectsStatus.textContent, /waiting for community approval/); // NEW
}); // NEW

test('canceling new garden admission before replacement creates nothing and preserves its form', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); const file = { isModified: () => true }; f.setCurrent(file); f.ui.confirm = (_text, cancel) => cancel(); let creates = 0, admissions = 0; // NEW
    f.window.trellisGardenLibrary.create = async () => { creates++; }; f.window.trellisGardenCommunities = { list: async () => ({ communities: [{ id: 'c', name: 'Community', gardens: [] }] }), listRequests: async () => ({ requests: [] }), addGarden: async () => { admissions++; } }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; browseCommunity(state); state.communitiesRows.querySelector('[data-quickstart-community-add]').click(); const form = state.actionPanel.querySelector('form'); form.querySelector('[aria-label="New garden name"]').value = 'Keep this name'; form.requestSubmit(); await tick(); // NEW
    assert.equal(creates, 0); assert.equal(admissions, 0); assert.equal(form.isConnected, true); assert.equal(form.querySelector('[aria-label="New garden name"]').value, 'Keep this name'); assert.equal(f.ui.getCurrentFile(), file); // NEW
}); // NEW

test('community navigation sorts names and keeps home locations, garden locations and pending requests distinct', async () => { // CHANGE
    const f = fixture(); f.setSession({ identityId: 'alice' }); const city = (cityId, name, longitude) => ({ cityId, name, country: 'Country', latitude: 0, longitude }); // CHANGE
    f.window.trellisGardenCommunities = { list: async () => ({ communities: [{ id: 'far', name: 'A far community', canAdminister: true, administrators: ['alice'], memberIds: ['alice'], homeLocation: { kind: 'city', cityId: 'far-city', name: 'Community city', country: 'Country', region: '' }, gardens: [{ diagramId: 'one', name: 'Near garden', joined: false, moduleCities: [city('near-city', 'Garden city', 0)] }], admissions: [{ id: 'admit', name: 'Pending garden' }] }, { id: 'near', name: 'Z near community', gardens: [] }] }), listRequests: async () => ({ requests: [{ id: 'owned', communityId: 'far', gardenName: 'Near garden', requesterName: 'Bob', status: 'pending' }, { id: 'other', communityId: 'missing', gardenName: 'Unlisted garden', requesterName: 'Carol', status: 'waiting' }] }) }; // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; assert.equal(state.projectTab, 'all'); assert.deepEqual([...state.communityNavigation.children].map(node => node.dataset.libraryTab), ['community:far', 'community:near']); // CHANGE
    browseCommunity(state, 'far'); assert.match(state.communitiesRows.textContent, /Community city/); assert.match(state.communitiesRows.textContent, /Garden city/); assert.equal(state.communitiesRows.querySelector('.trellis-city-group'), null); assert.match(state.projectTabs['community:far'].textContent, /2 pending/); // CHANGE
    [...state.communitiesRows.querySelectorAll('button')].find(node => node.textContent === 'Manage community').click(); assert.match(state.activeLibraryDetail.textContent, /Bob/); assert.doesNotMatch(state.activeLibraryDetail.textContent, /Carol/); state.setProjectView('requests'); assert.match(state.communityRequestRows.textContent, /Carol/); // CHANGE
}); // CHANGE

test('community search threshold counts gardens and explicit guide routing reveals Communities without reads on selection', async () => { // NEW
    const f = fixture(); f.setSession({ identityId: 'alice', username: 'Alice' }); let calls = 0; f.window.trellisGardenCommunities = { list: async () => { calls++; return { communities: [{ id: 'c', name: 'Community', gardens: Array.from({ length: 6 }, (_, i) => ({ diagramId: 'g' + i, name: 'Garden ' + i, joined: false })) }] }; }, listRequests: async () => ({ requests: [] }) }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; assert.equal(state.searchField.hidden, false); state.setProjectView('private'); assert.equal(state.searchField.hidden, false); // NEW
    f.window.TrellisGardenHome.showProjects(f.ui, { highlight: 'community-sharing', communityPath: 'create' }); await tick(); assert.equal(state.projectTab, 'communities'); assert.equal(state.searchField.hidden, false); assert.equal(calls, 1); // NEW
}); // NEW

/** A failed geographic lookup or save must leave the real form and its unsaved fields usable. */ // NEW
test('shared city picker sorts geography, searches all levels and retains stable selections', async t => { // CHANGE
    const f = fixture(); t.after(() => f.window.close()); // CHANGE
    const rows = [ // CHANGE
        { cityId: 'z', name: 'A city', country: 'Zulu', region: 'North' }, // CHANGE
        { cityId: 'south', name: 'Springfield', country: 'Canada', region: 'South' }, // CHANGE
        { cityId: 'north', name: 'Springfield', country: 'Canada', region: 'North' }, // CHANGE
        { cityId: 'accent', name: 'Montréal', country: 'Canada', region: 'Québec' }, // CHANGE
        { cityId: 'none', name: 'Island', country: 'Canada', region: '' } // CHANGE
    ]; // CHANGE
    const field = f.window.TrellisGardenHome.homeCityField({}, rows[2], { loadCities: async () => ({ cities: rows }) }); // CHANGE
    f.window.document.body.append(field.wrap); const dispose = field.installDismissal(); t.after(dispose); await tick(); // CHANGE
    const picker = field.wrap.querySelector('.trellis-city-picker'), tree = picker.querySelector('.trellis-city-tree'), search = picker.querySelector('input'); // CHANGE
    picker.open = true; await tick(); // CHANGE
    assert.deepEqual([...tree.children].map(group => group.firstChild.textContent), ['Canada', 'Zulu']); // CHANGE
    assert.deepEqual([...tree.firstChild.children].filter(node => node.tagName === 'DETAILS').map(group => group.firstChild.textContent), ['North', 'Other regions', 'Québec', 'South']); // CHANGE
    function find(query) { search.value = query; search.dispatchEvent(new f.window.Event('input')); return [...tree.querySelectorAll('button')]; } // CHANGE
    assert.equal(find('canada').length, 4); assert.equal(find('NORTH').length, 2); // CHANGE
    assert.deepEqual(find('quebec').map(node => node.textContent), ['Montréal']); // CHANGE
    assert.deepEqual(find('montreal').map(node => node.textContent), ['Montréal']); // CHANGE
    const duplicates = find('Springfield'); assert.equal(duplicates.length, 2); duplicates[1].click(); // CHANGE
    assert.equal(field.value(), 'south'); assert.equal(field.control.textContent, 'Springfield, South, Canada'); // CHANGE
    assert.equal(picker.open, false); assert.equal(f.window.document.activeElement, field.control); // CHANGE
    picker.open = true; await tick(); assert.equal(tree.querySelector('[aria-pressed=true]').getAttribute('aria-label'), 'Springfield, South, Canada'); // CHANGE
    assert.equal(find('absent city').length, 0); assert.match(tree.textContent, /No matching cities/); // CHANGE
    search.dispatchEvent(new f.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); // CHANGE
    assert.equal(picker.open, false); assert.equal(f.window.document.activeElement, field.control); // CHANGE
}); // CHANGE

test('community creation rejects a missing city before sending its request', async t => { // CHANGE
    const f = fixture(); t.after(() => f.window.close()); f.setSession({ identityId: 'alice', username: 'Alice' }); let requests = 0; // CHANGE
    f.window.trellisGardenLibrary.list = async () => ({ gardens: [{ diagramId: 'existing', name: 'Existing garden', available: true, canRename: true }] }); // CHANGE
    f.window.trellisGardenCommunities = { list: async () => ({ communities: [] }), listRequests: async () => ({ requests: [] }), create: async () => { requests++; } }; // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; // CHANGE
    state.creationButtons.find(node => node.dataset.quickstartProjectKind === 'communities').click(); await tick(); // CHANGE
    const form = state.actionPanel.querySelector('form'); form.querySelector('[aria-label="Community name"]').value = 'Neighborhood'; form.requestSubmit(); await tick(); // CHANGE
    assert.equal(requests, 0); assert.match(form.querySelector('[data-trellis-quickstart=community-status]').textContent, /Choose a home city/); // CHANGE
    assert.equal(form.isConnected, true); assert.equal(form.querySelector('[aria-label="Community name"]').value, 'Neighborhood'); // CHANGE
}); // CHANGE

test('community management retains a saved city outside the catalog and saves the existing payload', async t => { // CHANGE
    const f = fixture(); t.after(() => f.window.close()); f.setSession({ identityId: 'alice', generation: 1, username: 'Alice' }); // CHANGE
    const homeLocation = { kind: 'city', cityId: 'retained', name: 'Retained city', country: 'Canada', region: '' }, updates = []; // CHANGE
    f.window.trellisGardenCommunities = { // CHANGE
        list: async () => ({ communities: [{ id: 'community', name: 'Neighborhood', canAdminister: true, administrators: ['alice'], memberIds: ['alice'], homeLocation, gardens: [] }] }), // CHANGE
        listRequests: async () => ({ requests: [] }), update: async value => updates.push(value), setAdministrators: async () => {} // CHANGE
    }; // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); browseCommunity(f.ui.__trellisGardenHome, 'community'); [...f.window.document.querySelectorAll('button')].find(node => node.textContent === 'Manage community').click(); await tick(); // CHANGE
    const form = f.ui.__trellisGardenHome.actionPanel.querySelector('form'), picker = form.querySelector('.trellis-city-picker'), search = picker.querySelector('input'); // CHANGE
    assert.match(picker.querySelector('summary').textContent, /Retained city, Canada/); assert.equal(picker.querySelector('select'), null); // CHANGE
    picker.open = true; search.value = 'Retained'; search.dispatchEvent(new f.window.Event('input')); // CHANGE
    assert.equal(picker.querySelector('.trellis-city-tree details details').open, true); // CHANGE: missing region uses the same expandable fallback group.
    picker.querySelector('.trellis-city-tree button').click(); form.requestSubmit(); await tick(); // CHANGE
    assert.deepEqual(JSON.parse(JSON.stringify(updates[0].homeLocation)), homeLocation); // CHANGE
}); // CHANGE

test('late city catalog results preserve the newer selection and ignore detached forms', async t => { // CHANGE
    const f = fixture(); t.after(() => f.window.close()); let release; // CHANGE
    const first = { cityId: 'first', name: 'First', country: 'Canada', region: 'BC' }, second = { ...first, cityId: 'second', name: 'Second' }; // CHANGE
    const field = f.window.TrellisGardenHome.homeCityField({}, first, { loadCities: () => new Promise(resolve => { release = resolve; }) }); // CHANGE
    f.window.document.body.append(field.wrap); await tick(); field.setCities([first, second], second.cityId); // CHANGE
    release({ cities: [first, second] }); await tick(); assert.equal(field.value(), second.cityId); assert.match(field.control.textContent, /^Second/); // CHANGE
    const detached = f.window.TrellisGardenHome.homeCityField({}, first, { loadCities: () => new Promise(resolve => { release = resolve; }) }); // CHANGE
    f.window.document.body.append(detached.wrap); await tick(); detached.wrap.remove(); release({ cities: [second] }); await tick(); // CHANGE
    assert.equal(detached.wrap.querySelector('.trellis-city-tree').children.length, 0); // CHANGE
}); // CHANGE

test('a queued city disclosure event preserves keyboard focus on a search result', async t => { // CHANGE
    const f = fixture(); t.after(() => f.window.close()); // CHANGE
    const field = f.window.TrellisGardenHome.homeCityField({}, null, { loadCities: async () => ({ cities: [{ cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country' }] }) }); // CHANGE
    f.window.document.body.append(field.wrap); await tick(); // CHANGE
    const picker = field.wrap.querySelector('.trellis-city-picker'), search = picker.querySelector('input'); picker.open = true; await tick(); // CHANGE
    search.value = 'Test home'; search.dispatchEvent(new f.window.Event('input')); // CHANGE
    const result = [...picker.querySelectorAll('.trellis-city-tree button')].find(button => button.textContent === 'Test home'); result.focus(); // CHANGE
    picker.dispatchEvent(new f.window.Event('toggle')); assert.equal(f.window.document.activeElement, result); // CHANGE
    result.click(); assert.equal(picker.open, false); assert.equal(f.window.document.activeElement, field.control); // CHANGE
}); // CHANGE

test('account creation retains fields while a failed city catalog retries and rejects a missing city', async () => { // NEW
    const f = fixture(); let reads = 0, creates = 0; f.window.trellisGardenLibrary.cities = async () => { reads++; if (reads === 1) throw Error('Catalog offline'); return { cities: [{ cityId: 'test-home', name: 'Test home', region: 'Test region', country: 'Test country', latitude: 0, longitude: 0 }] }; }; f.window.trellisIdentity.create = async () => { creates++; throw Error('Save unavailable'); }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; [...state.panel.querySelectorAll('button')].find(node => node.textContent === 'Create identity').click(); const form = state.panel.querySelector('form'); form.querySelector('[aria-label=Username]').value = 'Keep Alice'; form.querySelector('[type=password]').value = 'Keep secret'; await tick(); // NEW
    form.requestSubmit(); await tick(); assert.equal(creates, 0); assert.match(state.panel.textContent, /Choose a home city/); assert.match(form.textContent, /Catalog offline/); form.querySelector('.trellis-city-picker').open = true; [...form.querySelectorAll('button')].find(node => node.textContent === 'Retry city catalog').click(); await tick(); await chooseHomeCity(f, form); form.requestSubmit(); await tick(); // NEW
    assert.equal(creates, 1); assert.equal(form.isConnected, true); assert.equal(form.querySelector('[aria-label=Username]').value, 'Keep Alice'); assert.equal(form.querySelector('[type=password]').value, 'Keep secret'); assert.match(state.panel.textContent, /Save unavailable/); // NEW
}); // NEW

test('failed home-city settings save preserves the selected city and search draft', async () => { // NEW
    const f = await accountFixture(); f.window.trellisGardenLibrary.setReferenceCity = async () => { throw Error('City save unavailable'); }; f.find('User settings').click(); await chooseHomeCity(f, f.state.accountHost); const picker = f.state.accountHost.querySelector('.trellis-city-picker'), search = picker.querySelector('input'); // NEW
    f.find('Save settings').click(); await tick(); assert.equal(picker.isConnected, true); assert.equal(search.value, 'Test home'); assert.match(picker.querySelector('summary').textContent, /Test home/); assert.match(f.account.textContent, /City save unavailable/); assert.equal(f.find('Save settings').disabled, false); // NEW
}); // NEW


test('account My profile shares the form, preserves drafts on refresh and cleans up on dismissal', async () => { // NEW
    const f = fixture(), session = { identityId: 'alice', generation: 1, username: 'Alice' }; f.setSession(session); let profile = { displayName: 'Alice', phone: '555' }, saves = 0; f.window.trellisIdentity.getProfile = async () => ({ profile }); f.window.trellisIdentity.saveProfile = async input => { saves++; profile = input.profile; return { profile }; }; // NEW
    for (const name of ['trellis-personal-profile.js', 'trellis-profile-ui.js']) f.window.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js', name), 'utf8')); f.window.TrellisGardenHome.showAccount(f.ui, { view: 'profile' }); for (let attempt = 0; attempt < 12 && !f.ui.__trellisGardenHome.accountHost?.querySelector('[data-profile-field=phone]'); attempt++) await tick(); // CHANGE
    const host = f.ui.__trellisGardenHome.accountHost, control = label => [...host.querySelectorAll('button')].find(button => button.textContent === label), field = host.querySelector('[data-profile-field=phone]'); assert.ok(field, host.textContent); assert.ok(control('Back')); field.value = 'Unsaved phone'; // NEW
    await f.emitStatus({ session }); await tick(); assert.equal(host.querySelector('[data-profile-field=phone]'), field); assert.equal(field.value, 'Unsaved phone'); control('Save profile').click(); await tick(); assert.equal(saves, 1); assert.equal(profile.phone, 'Unsaved phone'); // NEW
    field.value = 'Discard me'; control('Back').click(); await tick(); assert.equal(field.isConnected, false); control('My profile').click(); await tick(); assert.equal(host.querySelector('[data-profile-field=phone]').value, 'Unsaved phone'); host.querySelector('summary').click(); await tick(); assert.equal(host.querySelector('[data-profile-field=phone]'), null); // NEW
}); // NEW

test('shared profile creation reads My profile without opening a project-specific preview', async () => { // CHANGE
    const f = fixture({ imageDraft: null }), mechanics = creationMechanics(f), created = [], profile = { displayName: 'Shared Alice', email: 'contact@example.test' }; f.setSession({ identityId: 'alice', generation: 1, username: 'Alice' }); let reads = 0; // CHANGE
    f.window.TrellisProfileUI = { current: async () => { reads++; return profile; }, review: () => assert.fail('The project-specific profile preview was removed.') }; // CHANGE
    f.window.trellisGardenLibrary.create = async input => { created.push(input); return { path: '/shared-profile', entry: { name: input.name } }; }; // CHANGE
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; state.setProjectView('private'); state.creationButtons.find(button => button.dataset.quickstartProjectKind === 'project').click(); // CHANGE
    state.creationForm.querySelector('input').value = 'Shared profile garden'; state.creationForm.requestSubmit(); await tick(); assert.equal(reads, 1); assert.deepEqual(created[0].projectProfile, profile); assert.equal(mechanics.forms.length, 1); // CHANGE
}); // CHANGE

test('native invitations remain queued until identity onboarding finishes', async () => { // CHANGE
    const f = fixture(), clock = homeClock(f), listeners = new Map(), reviewed = []; let ready = false, starts = 0, release; const onboarding = new Promise(resolve => { release = resolve; }); // CHANGE
    f.setSession({ identityId: 'alice', username: 'Alice', generation: 1 }); // CHANGE
    f.window.TrellisIdentityGate = { install() {}, enabled: () => true, isReady: () => ready, ensure: () => ready ? Promise.resolve(true) : onboarding }; // CHANGE
    f.window.electron = { registerMsgListener: (name, listener) => listeners.set(name, listener) }; // CHANGE
    f.window.trellisGardenJoin = { list: async () => ({ requests: [] }), preview: async ({ text }) => { reviewed.push(text); return { label: text, email: 'member@example.org', expiresAt: Date.now() + 60000 }; }, start: async () => { starts++; } }; // CHANGE
    f.window.TrellisInvitations = { open: async (_ui, link) => reviewed.push(link) }; // CHANGE
    f.window.TrellisGardenHome.install(f.ui); // CHANGE
    listeners.get('trellisEditorOpen')({ invitation: { text: 'Retained cold invitation' } }); // CHANGE
    await clock.advance(400); // CHANGE
    assert.deepEqual(reviewed, []); assert.equal(f.ui.__trellisGardenHome.nativeInvitations.length, 1); // CHANGE
    ready = true; release(true); await clock.advance(200); await clock.advance(200); // CHANGE
    assert.deepEqual(reviewed, ['Retained cold invitation']); assert.equal(f.ui.__trellisGardenHome.nativeInvitations.length, 0); assert.equal(starts, 0); // CHANGE
    assert.equal(f.ui.getCurrentFile(), null); // CHANGE: review does not replace the current document.
}); // CHANGE

/** Enter through the paginated renderer on the first draw, as an authenticated desktop does. */ // NEW
async function pagedLibraryFixture({ stored = 'cards', browse, snapshot } = {}) {
    const f = fixture(), session = { identityId: 'alice', username: 'Alice' }; f.setSession(session); // NEW
    if (snapshot) f.window.localStorage.setItem(snapshotKey(session.identityId), snapshot);
    f.window.TrellisSyncContract = { community: 3, capabilities: {} }; // NEW
    let notifyDirectory;
    f.window.trellisGardenCommunities = { onStatus(fn) { notifyDirectory = fn; }, listRequests: async () => ({ requests: [] }), browse: browse || (async () => ({ ok: true, status: 'ready', gardens: [{ diagramId: 'first', name: 'First garden', available: true, classification: 'private', path: '/first' }], communities: [], total: 1, counts: { all: 1, private: 1 }, next: null, errors: [] })) }; // NEW
    const state = f.window.TrellisGardenHome.install(f.ui); await f.emitStatus({ session }); // NEW
    if (stored !== null) f.window.localStorage.setItem('trellis.gardenProjects.layout.v1.alice', stored); // NEW
    return { ...f, state, notifyDirectory };
} // NEW

function directoryPage(gardens, extra = {}) {
    return { status: 'ready', gardens, total: gardens.length, communities: [], counts: { all: gardens.length, private: gardens.length }, next: null, errors: [], ...extra };
}

function numberedGardenPage(number, last = 3, fields = {}) {
    const garden = { diagramId: 'p' + number, name: 'Plot ' + number, source: 'library', available: true, classification: 'private', ...fields };
    return directoryPage([garden], { total: last, counts: { all: last, private: last }, root: 'directory', next: number < last ? { offset: number } : null });
}

async function openPagedGardens(browse, stored = 'list') {
    const f = await pagedLibraryFixture({ browse, stored });
    const clock = homeClock(f), { state } = f;
    f.window.TrellisGardenHome.showProjects(f.ui);
    await tick();
    const control = direction => state[state.projectTab + 'Rows'].querySelector('.trellis-directory-pages [data-direction="' + direction + '"]');
    return { ...f, clock, control };
}

for (const layout of ['cards', 'list']) test('paging in ' + layout + ' shares one early Next and reuses both neighbors without clearing the list', async () => {
    const second = Promise.withResolvers(), third = Promise.withResolvers(), calls = [];
    const { state, clock, control, window } = await openPagedGardens(async input => {
        calls.push(input);
        return input.cursor?.offset === 1 ? second.promise : input.cursor ? third.promise : numberedGardenPage(1);
    }, layout);
    const row = state.allRows.querySelector('.trellis-home-garden'), badge = row.querySelector('[data-project-refresh]');
    const before = window.localStorage.getItem(snapshotKey('alice'));
    assert.equal(badge.textContent, 'Updated');
    assert.equal(calls.length, 1);
    await clock.advance(0);
    assert.equal(calls[1].prefetch, true);
    assert.equal(control('next').disabled, false);
    assert.equal(state.allRows.querySelector('[role=status]').textContent, '');
    state.projectsBody.scrollTop = 33;
    control('next').focus();
    control('next').click();
    await tick();
    assert.equal(control('next').disabled, true);
    assert.equal(row.isConnected, true);
    assert.equal(state.projectsBody.scrollTop, 33);
    assert.match(state.allRows.textContent, /Loading next page/);
    assert.equal(badge.textContent, 'Updated');
    assert.equal(state.projectLoadHeaders.all.status.textContent, '');
    assert.equal(state.projectLoadHeaders.private.reload.disabled, false);
    assert.equal(window.localStorage.getItem(snapshotKey('alice')), before);
    assert.equal(calls.length, 2);
    second.resolve(numberedGardenPage(2));
    await tick();
    assert.match(state.allRows.textContent, /Plot 2Updated/);
    assert.equal(window.document.activeElement, control('next'));
    await clock.advance(0);
    assert.deepEqual(calls.map(input => input.cursor?.offset), [undefined, 1, 2]);
    control('previous').click();
    assert.match(state.allRows.textContent, /Plot 1Updated/);
    third.resolve(numberedGardenPage(3));
    await tick();
    assert.match(state.allRows.textContent, /Plot 1Updated/);
    control('next').click();
    assert.match(state.allRows.textContent, /Plot 2Updated/);
    assert.equal(calls.length, 3);
    await clock.advance(0);
    control('next').click();
    assert.match(state.allRows.textContent, /Plot 3Updated/);
    assert.equal(control('next').disabled, true);
    await clock.advance(0);
    assert.equal(calls.length, 4);
});

test('an idle prefetch never chains, changes badges, refreshes the header or overwrites the saved page', async () => {
    const requests = [];
    const { state, control, clock, window } = await openPagedGardens(async input => {
        requests.push(input);
        return numberedGardenPage((input.cursor?.offset || 0) + 1);
    });
    const before = window.localStorage.getItem(snapshotKey('alice')), updated = state.sectionLoads.all.updatedAt;
    await clock.advance(0);
    await clock.advance(10000);
    assert.equal(requests.length, 2);
    assert.equal(state.sectionLoads.all.updatedAt, updated);
    assert.equal(state.projectSnapshot.rowRefresh.has('project:p2'), false);
    assert.equal(window.localStorage.getItem(snapshotKey('alice')), before);
    control('next').click();
    assert.match(state.allRows.textContent, /Plot 2Updated/);
    assert.equal(requests.length, 2);
});

test('unused prefetch failures are silent and a failed page turn keeps the same rows for Retry', async () => {
    const calls = [];
    const { state, clock, control } = await openPagedGardens(async input => {
        calls.push(input);
        if (!input.cursor) return numberedGardenPage(1);
        if (calls.length < 4) throw new Error('offline');
        return numberedGardenPage(2);
    });
    const row = state.allRows.querySelector('.trellis-home-garden');
    await clock.advance(0);
    assert.equal(control('retry').hidden, true);
    assert.doesNotMatch(state.allRows.textContent, /offline|Couldn’t|Loading/);
    control('next').click();
    await tick();
    assert.match(state.allRows.textContent, /Couldn’t load the next page/);
    assert.equal(state.allRows.querySelector('.trellis-home-garden'), row);
    assert.equal(row.querySelector('[data-project-refresh]').textContent, 'Updated');
    assert.equal(control('retry').hidden, false);
    assert.equal(control('previous').disabled, true);
    control('retry').click();
    await tick();
    assert.match(state.allRows.textContent, /Plot 2Updated/);
    assert.deepEqual(calls.map(input => input.cursor?.offset), [undefined, 1, 1, 1]);
    assert.equal(control('retry').hidden, true);
});

test('Previous beyond the retained page retries in the same direction and restores the forward page', async () => {
    let attempts = 0;
    const { state, control } = await openPagedGardens(async ({ cursor }) => {
        if (!cursor && ++attempts === 2) return { status: 'pending' };
        return numberedGardenPage((cursor?.offset || 0) + 1);
    });
    control('next').click(); await tick();
    control('next').click(); await tick();
    control('previous').click();
    control('previous').click(); await tick();
    assert.match(state.allRows.textContent, /Plot 2Updated.*Couldn’t load the previous page/);
    control('retry').click(); await tick();
    assert.match(state.allRows.textContent, /Plot 1Updated/);
    control('next').click();
    assert.match(state.allRows.textContent, /Plot 2Updated/);
});

test('a new search, section, reload and account cannot reuse a prepared page from an earlier view', async () => {
    const pending = Promise.withResolvers();
    let version = 0;
    const { state, control, clock, window, setSession, emitStatus } = await openPagedGardens(async input => {
        const n = (input.cursor?.offset || 0) + 1;
        if (!version && input.prefetch) return pending.promise;
        return numberedGardenPage(n, 2, { name: input.view + '-' + version + '-' + n, classification: input.view });
    });
    await clock.advance(0);
    control('next').click();
    version++;
    state.searchControl.value = 'one';
    state.searchControl.dispatchEvent(new window.Event('input'));
    await clock.advance(200);
    pending.resolve(numberedGardenPage(2)); await tick();
    await clock.advance(0);
    assert.match(state.allRows.textContent, /all-1-1/);
    for (const scope of ['private', 'shared']) {
        version++;
        state.setProjectView(scope); await tick(); await clock.advance(0);
        control('next').click();
        assert.ok(state[scope + 'Rows'].textContent.includes(scope + '-' + version + '-2'));
        control('previous').click();
    }
    version++;
    state.projectLoadHeaders.shared.reload.click(); await tick();
    control('next').click(); await tick();
    assert.match(state.sharedRows.textContent, /shared-4-2/);
    control('previous').click();
    const session = { identityId: 'bob', username: 'Bob' };
    version++;
    setSession(session); await emitStatus({ session }); await tick();
    control('next').click(); await tick();
    assert.match(state.allRows.textContent, /all-5-2/);
});

test('a page request already adopted by Next reports failure locally and retries that cursor once', async () => {
    const deferred = Promise.withResolvers(), seen = [];
    const { state, control, clock } = await openPagedGardens(async input => {
        seen.push(input);
        if (input.prefetch) return deferred.promise;
        return numberedGardenPage(input.cursor ? 2 : 1, 2);
    });
    await clock.advance(0);
    control('next').click();
    deferred.reject(new Error('offline')); await tick();
    assert.equal(seen.length, 2);
    assert.equal(control('retry').hidden, false);
    assert.equal(state.projectLoadHeaders.all.status.textContent, '');
    control('retry').click(); await tick();
    assert.equal(seen.length, 3);
    assert.equal(seen[2].cursor.offset, 1);
    assert.match(state.allRows.textContent, /Plot 2Updated/);
});

test('a deferred background read yields to a manual request without asking the user to retry', async () => {
    const delayed = Promise.withResolvers(), calls = [];
    const { state, control, clock } = await openPagedGardens(async input => {
        calls.push(input);
        if (input.prefetch) return delayed.promise;
        return numberedGardenPage(input.cursor ? 2 : 1, 2);
    });
    await clock.advance(0);
    control('next').click();
    delayed.resolve({ status: 'deferred' }); await tick();
    assert.equal(calls.length, 3);
    assert.equal(calls[2].prefetch, undefined);
    assert.match(state.allRows.textContent, /Plot 2Updated/);
});

test('an expired cursor in a prepared request recovers on Next and cannot reuse an earlier version on Previous', async () => {
    const delayed = Promise.withResolvers();
    let changed = false;
    const { state, control, clock } = await openPagedGardens(async input => {
        if (input.prefetch) return delayed.promise;
        const n = input.cursor ? 2 : 1;
        return { ...numberedGardenPage(n, 2, { name: (changed ? 'New' : 'Old') + n }), root: changed ? 'new' : 'old' };
    });
    await clock.advance(0);
    control('next').click();
    changed = true;
    delayed.reject(Object.assign(new Error('Directory changed'), { code: 'PROOF_ROOT_CHANGED' })); await tick();
    assert.match(state.allRows.textContent, /New2Updated/);
    control('previous').click(); await tick();
    assert.match(state.allRows.textContent, /New1Updated/);
});

test('a revoked garden disappears and invalidates its prepared neighbor even across a late response', async () => {
    const pending = Promise.withResolvers();
    const { state, control, clock, window, ui } = await openPagedGardens(async input => {
        if (input.prefetch) return pending.promise;
        return numberedGardenPage(input.cursor ? 2 : 1, 2);
    });
    await clock.advance(0);
    window.trellisGardenLibrary.prepareOpen = async () => ({ ok: false, code: 'PROJECT_ACCESS_REMOVED', diagramId: 'p1' });
    assert.equal(await window.TrellisGardenHome.openPath(ui, '/old.drawio', { diagramId: 'p1' }), false);
    pending.resolve(numberedGardenPage(2, 2, { name: 'Obsolete' })); await tick();
    assert.doesNotMatch(state.allRows.textContent, /Plot 1/);
    control('next').click(); await tick();
    assert.match(state.allRows.textContent, /Plot 2Updated/);
    control('previous').click(); await tick();
    assert.doesNotMatch(state.allRows.textContent, /Plot 1|Obsolete/);
});

test('paged refresh tracks individual errors, community headers, joined projects and discovery separately', async () => {
    const rows = [
        { diagramId: 'ok', name: 'Available', available: true, joined: true, metadataStale: true },
        { diagramId: 'err', name: 'Unreadable', joined: true, metadataError: 'invalid' },
        { diagramId: 'invite', name: 'Join me', joined: false, catalogOnly: true }
    ].map(row => ({ ...row, communityId: 'c' }));
    const groups = [{ id: 'c', name: 'Community', gardens: rows }];
    const { state } = await openPagedGardens(async () => directoryPage(rows, { communities: groups }));
    const status = (host, key) => host.querySelector('[data-project-refresh="' + key + '"]').textContent;
    assert.equal(status(state.allRows, 'project:ok'), 'Updated');
    assert.equal(status(state.allRows, 'project:err'), 'Last-known');
    assert.equal(status(state.allRows, 'discovery:c:invite'), 'Updated');
    state.setProjectView('community:c'); await tick();
    assert.equal(status(state.communitiesRows, 'community:c'), 'Updated');
    assert.equal(status(state.communitiesRows, 'project:ok'), 'Updated');
    assert.equal(status(state.communitiesRows, 'discovery:c:invite'), 'Updated');
});

function gardenBadgeCounts(state) {
    return ['all', 'private', 'shared'].map(key => state.projectTabs[key].querySelector('.trellis-library-nav-count').textContent);
}

function firstGardenPage() {
    const gardens = Array.from({ length: 30 }, (_, index) => ({
        diagramId: 'garden-' + index, name: 'Garden ' + index, classification: 'private', available: true
    }));
    return directoryPage(gardens, { total: 100, counts: { all: 100, private: 72, shared: 28 }, next: { offset: 30 } });
}

test('paged sidebar restores full totals before the first page reloads and keeps the results heading separate', async () => {
    const seed = await pagedLibraryFixture({ browse: async () => firstGardenPage() });
    seed.window.TrellisGardenHome.showProjects(seed.ui); await tick();
    assert.equal(seed.state.projectSectionCounts.all.textContent, '30 of 100 projects');
    const snapshot = seed.window.localStorage.getItem(snapshotKey('alice'));
    const refresh = Promise.withResolvers();
    const f = await pagedLibraryFixture({ snapshot, browse: () => refresh.promise });
    f.window.TrellisGardenHome.showProjects(f.ui);
    assert.deepEqual(gardenBadgeCounts(f.state), ['100', '72', '28']);
    await tick();
    assert.match(f.state.allRows.textContent, /Loading gardens/);
    assert.deepEqual(gardenBadgeCounts(f.state), ['100', '72', '28']);
    refresh.resolve({ ...firstGardenPage(), total: 101, counts: { all: 101, private: 73, shared: 28 } });
    await tick();
    assert.deepEqual(gardenBadgeCounts(f.state), ['101', '73', '28']);
    assert.equal(f.state.projectSectionCounts.all.textContent, '30 of 101 projects');
});

test('paged sidebar keeps confirmed totals when changing tabs, searching and handling a failed refresh', async () => {
    const refresh = Promise.withResolvers(), search = Promise.withResolvers();
    const f = await pagedLibraryFixture({ browse: async input => {
        if (input.search) return search.promise;
        return input.view === 'private' ? refresh.promise : firstGardenPage();
    } });
    const { state, window } = f, clock = homeClock(f);
    window.TrellisGardenHome.showProjects(f.ui); await tick();
    state.setProjectView('private'); await tick();
    assert.deepEqual(gardenBadgeCounts(state), ['100', '72', '28']);
    refresh.resolve({ ...firstGardenPage(), total: 72 }); await tick();
    assert.equal(state.projectSectionCounts.private.textContent, '30 of 72 projects');
    state.searchControl.value = 'Garden 1';
    state.searchControl.dispatchEvent(new window.Event('input')); await clock.advance(200);
    assert.deepEqual(gardenBadgeCounts(state), ['100', '72', '28']);
    search.reject(new Error('Directory offline')); await tick();
    assert.match(state.projectLoadHeaders.private.status.textContent, /Directory offline/);
    assert.deepEqual(gardenBadgeCounts(state), ['100', '72', '28']);
});

test('paged sidebar distinguishes unknown totals from zero and ignores late replies after switching accounts', async () => {
    const old = { version: 1, scope: 'alice', libraryProjects: firstGardenPage().gardens, localProjects: [], communities: [] };
    const alice = Promise.withResolvers(), bob = Promise.withResolvers();
    let reply = alice;
    const f = await pagedLibraryFixture({ snapshot: JSON.stringify(old), browse: () => reply.promise });
    const { state, window } = f;
    window.TrellisGardenHome.showProjects(f.ui); await tick();
    assert.deepEqual(gardenBadgeCounts(state), ['…', '…', '…']);
    alice.resolve(firstGardenPage()); await tick();
    assert.deepEqual(gardenBadgeCounts(state), ['100', '72', '28']);
    const late = Promise.withResolvers();
    reply = late;
    state.projectLoadHeaders.all.reload.click(); await tick();
    reply = bob;
    const session = { identityId: 'bob', username: 'Bob' };
    f.setSession(session); await f.emitStatus({ session }); await tick();
    assert.deepEqual(gardenBadgeCounts(state), ['…', '…', '…']);
    bob.resolve(directoryPage([], { counts: { all: 0, private: 0, shared: 0 } })); await tick();
    late.resolve(firstGardenPage()); await tick();
    assert.deepEqual(gardenBadgeCounts(state), ['0', '0', '0']);
    state.setProjectView('shared');
    assert.deepEqual(gardenBadgeCounts(state), ['0', '0', '0']);
});

test('paged sidebar ignores invalid saved totals and leaves standalone and request counts independent', async () => {
    const snapshot = JSON.stringify({
        version: 1, scope: 'alice', libraryProjects: [], communities: [],
        localProjects: [{ name: 'Sketch', path: '/sketch.drawio', source: 'local' }],
        gardenCounts: { all: -1, private: '4', shared: 0, local: 30, requests: 30 }
    });
    const f = await pagedLibraryFixture({ snapshot, browse: async () => ({ status: 'pending' }) });
    f.window.TrellisGardenHome.showProjects(f.ui); await tick();
    assert.deepEqual(gardenBadgeCounts(f.state), ['…', '…', '0']);
    assert.equal(f.state.projectTabs.local.querySelector('.trellis-library-nav-count').textContent, '1');
    assert.equal(f.state.projectTabs.requests.querySelector('.trellis-library-nav-count').textContent, '0');
});

async function confirmPagedRemoval(state, id, action) {
    projectActions(state, id).querySelector('[data-project-focus="' + id + ':remove"]').click();
    await tick();
    [...state.confirmation.panel.querySelectorAll('button')].find(control => control.textContent === action).click();
    await tick();
}

test('paged removal updates the visible list, counts and Trash before the directory responds, then restores without Reload', async () => {
    const garden = { diagramId: 'g', source: 'library', name: 'Kitchen garden', classification: 'private', available: true, userCount: 1 };
    let active = true, finish;
    const f = await pagedLibraryFixture({ browse: async () => active ? directoryPage([{ ...garden }]) : new Promise(resolve => { finish = resolve; }) });
    const { state, window } = f, library = window.trellisGardenLibrary;
    library.list = async () => ({ gardens: active ? [{ ...garden }] : [] });
    library.listTrash = async () => ({ gardens: active ? [] : [{ ...garden, trashId: 'retired' }] });
    library.actions = async () => ({ canDelete: true });
    library.trash = async () => { active = false; return { ok: true }; };
    library.restore = async () => { active = true; return { ok: true }; };
    window.TrellisGardenHome.showProjects(f.ui); await tick();
    await confirmPagedRemoval(state, 'g', 'Move to Trash');
    assert.equal(state.trashedProjects.length, 1);
    assert.doesNotMatch(state.allRows.textContent, /Kitchen garden/);
    assert.equal(state.projectTabs.private.querySelector('.trellis-library-nav-count').textContent, '0');
    state.setProjectView('trash'); await tick();
    state.trashRows.querySelector('[data-project-focus="retired:restore"]').click(); await tick();
    assert.doesNotMatch(state.trashRows.textContent, /Kitchen garden/);
    state.setProjectView('private'); await tick();
    finish(directoryPage([])); await tick();
    assert.match(state.privateRows.textContent, /Kitchen garden/);
    assert.equal(state.projectTabs.all.querySelector('.trellis-library-nav-count').textContent, '1');
});

test('paged journal saves update the thumbnail, inherited image and cover even if the directory refresh fails', async () => {
    const f = await imageLibraryFixture(), { state, window } = f, library = window.trellisGardenLibrary;
    let journal, fail = false;
    window.TrellisSyncContract = { community: 3, capabilities: {} };
    window.trellisGardenCommunities = { browse: async () => {
        if (fail) throw new Error('Directory offline');
        return directoryPage((await library.list()).gardens);
    } };
    window.trellisJournal = { read: async () => ({ cover: null }), summary: async () => ({ journals: [] }) };
    window.TrellisJournal = { show: options => { journal = options; } };
    state.projectRowNodes.clear(); state.setProjectView('all'); await tick(); state.setProjectView('private'); await tick();
    const thumbnail = () => f.row().querySelector('.trellis-project-image-thumbnail .trellis-avatar-control');
    f.row().querySelector('.trellis-project-image-thumbnail .trellis-journal-trigger').click(); await tick();
    const host = window.document.createElement('div'); window.document.body.append(host); journal.manageImages(host);
    const settle = async () => { await tick(); await new Promise(resolve => window.setTimeout(resolve, 0)); await tick(); };
    host.querySelector('.trellis-project-image-thumbnail .trellis-avatar-edit').click(); await tick();
    host.querySelector('[data-avatar-shape=circle]').click(); host.querySelector('[data-avatar-action=save]').click(); await settle();
    assert.equal(thumbnail().dataset.shape, 'circle');
    fail = true;
    host.querySelector('.trellis-project-image-thumbnail .trellis-avatar-remove').click(); await settle();
    assert.equal(thumbnail().dataset.shape, 'landscape');
    const replacement = require('./helpers/project-images.cjs').photo('full', [210, 100, 12]).dataUrl;
    window.HTMLCanvasElement.prototype.toDataURL = () => replacement;
    host.querySelector('.trellis-project-image-full .trellis-avatar-edit').click(); await tick();
    host.querySelector('[data-avatar-action=save]').click(); await settle();
    assert.equal(f.saves.length, 3);
    assert.equal(journal.getCover(), replacement);
    assert.equal(thumbnail().querySelector('img').src, replacement);
    state.layoutControls[0].click();
    assert.equal(f.row().querySelector('.trellis-project-image-full img').src, replacement);
    assert.match(state.projectLoadHeaders.private.status.textContent, /Directory offline/);
    assert.doesNotMatch(window.localStorage.getItem(snapshotKey('alice')), /sourceDataUrl/);
});

test('paged mutations recover a changed cursor, preserve search and scroll, and fall back when the last page disappears', async () => {
    const project = id => ({ diagramId: id, name: 'Garden ' + id, source: 'library', available: true, userCount: 1 });
    const queries = [];
    let version = 1;
    const f = await pagedLibraryFixture({ stored: 'list', browse: async ({ cursor, search }) => {
        queries.push({ cursor, search });
        if (cursor && cursor.version !== version) throw Object.assign(new Error('Directory changed'), { code: 'PROOF_ROOT_CHANGED' });
        const all = 4 - version;
        return directoryPage(cursor ? (version === 1 ? [project('b'), project('c')] : [project('c')]) : [project('a')],
            { counts: { all, private: all }, total: all, next: !cursor && all > 1 ? { version } : null });
    } });
    const { state, window } = f, clock = homeClock(f);
    window.trellisGardenLibrary.actions = async () => ({ canDelete: true });
    window.trellisGardenLibrary.trash = async () => { version++; return { ok: true }; };
    window.TrellisGardenHome.showProjects(f.ui); await tick();
    state.searchControl.value = 'Garden';
    state.searchControl.dispatchEvent(new window.Event('input')); await clock.advance(200);
    state.allRows.querySelector('.trellis-directory-pages button:last-child').click(); await tick();
    state.projectsBody.scrollTop = 42;
    await confirmPagedRemoval(state, 'b', 'Move to Trash');
    assert.deepEqual(queries.slice(-3).map(q => q.cursor?.version), [1, undefined, 2]);
    assert.ok(queries.slice(-3).every(q => q.search === 'Garden'));
    assert.match(state.allRows.textContent, /Garden c/);
    assert.equal(state.projectsBody.scrollTop, 42);
    assert.equal(state.projectsRoot.dataset.projectLayout, 'list');
    await confirmPagedRemoval(state, 'c', 'Move to Trash');
    assert.match(state.allRows.textContent, /Garden a/);
    assert.equal(state.allRows.querySelector('.trellis-directory-pages'), null);
    assert.equal(state.searchControl.value, 'Garden');
});

test('paged departure stays pending until confirmation and failed removals keep the original project', async () => {
    let complete = false, fail = true;
    const garden = { diagramId: 'g', name: 'Joined garden', source: 'library', classification: 'shared', userCount: 2, available: true };
    const f = await pagedLibraryFixture({ browse: async () => directoryPage(complete ? [] : [{ ...garden }], { counts: { all: +!complete, shared: +!complete } }) });
    const { state, window } = f;
    window.trellisGardenLibrary.actions = async () => ({ canLeave: true });
    window.trellisGardenLibrary.leave = async () => {
        if (fail) throw new Error('Unable to leave');
        return { complete, reason: complete ? '' : 'Waiting for a peer' };
    };
    window.TrellisGardenHome.showProjects(f.ui); await tick();
    await confirmPagedRemoval(state, 'g', 'Leave project');
    assert.match(state.confirmation.error.textContent, /Unable to leave/);
    assert.match(state.allRows.textContent, /Joined garden/);
    fail = false; state.confirmation.controls.firstChild.click(); await tick();
    assert.match(state.allRows.textContent, /Check departure/);
    assert.equal(state.projectSnapshot.pagedDirectory.counts.shared, 1);
    complete = true; await confirmPagedRemoval(state, 'g', 'Check departure');
    assert.doesNotMatch(state.allRows.textContent, /Joined garden/);
    assert.equal(state.projectSnapshot.pagedDirectory.counts.shared, 0);
});

test('paged rename, suffix and duplicate share the visible directory and ignore a late response from a prior edit', async () => {
    const garden = { diagramId: 'g', name: 'Before', source: 'library', available: true, canRename: true, canEditSuffix: true };
    let rename, finish, delay = false, copy;
    const f = await pagedLibraryFixture({ browse: async () => {
        const page = directoryPage(copy ? [{ ...garden }, copy] : [{ ...garden }]);
        return delay ? new Promise(resolve => { finish = () => resolve(page); }) : page;
    } });
    const { state, window } = f, library = window.trellisGardenLibrary;
    window.FilenameDialog = class {
        constructor(ui, name, label, submit) { this.container = window.document.createElement('div'); rename = submit; }
        init() {}
    };
    library.rename = async ({ name }) => { garden.name = garden.projectName = name; return { name }; };
    library.setSuffix = async ({ suffix }) => { garden.name = garden.projectName + ' - ' + suffix; return { name: garden.name, suffix }; };
    library.duplicate = async () => { copy = { ...garden, name: 'Copy', diagramId: 'copy' }; return { entry: copy }; };
    const action = label => [...projectActions(state, 'g').querySelectorAll('button')].find(button => button.textContent === label).click();
    window.TrellisGardenHome.showProjects(f.ui); await tick();
    action('Rename'); f.ui.hideDialog(); delay = true;
    const pending = rename('After'); await tick();
    assert.match(state.allRows.textContent, /After/);
    delay = false; action('Edit my suffix'); state.actionPanel.querySelector('input').value = 'Me';
    [...state.actionPanel.querySelectorAll('button')].find(button => button.textContent === 'Save suffix').click(); await tick();
    finish(); await pending;
    assert.match(state.allRows.textContent, /After - Me/);
    action('Duplicate'); await tick();
    assert.match(state.allRows.textContent, /Copy/);
    assert.equal(state.projectSnapshot.pagedDirectory.counts.all, 2);
    f.ui.hideDialog(); window.TrellisGardenHome.showProjects(f.ui); await tick();
    assert.match(state.allRows.textContent, /After - Me/);
});

test('paged description edits refresh the selected community and keep local display names and covers', async () => {
    const garden = {
        diagramId: 'g', communityId: 'group', source: 'library', name: 'Public name', displayName: 'Public name - Me',
        suffix: 'Me', description: 'Before', available: true, joined: true, canAdminister: true, canEditImages: true,
        projectImages: { full: { version: '2' } }, summary: { projectImages: { full: fullImage } }
    };
    const f = await pagedLibraryFixture({ browse: async () => directoryPage([{ ...garden }], {
        communities: [{ id: 'group', name: 'Group', gardens: [{ ...garden }] }]
    }) });
    const { state, window } = f;
    window.trellisGardenCommunities.describeGarden = async ({ description }) => { garden.description = description; return { ok: true }; };
    window.TrellisGardenHome.showProjects(f.ui); await tick(); browseCommunity(state, 'group'); await tick();
    const edit = () => [...projectActions(state, 'g').querySelectorAll('button')].find(button => button.textContent === 'Edit description').click();
    edit(); state.actionPanel.querySelector('textarea').value = 'Updated';
    state.actionPanel.querySelector('button[type=submit]').click(); await tick();
    assert.equal(state.projectScope, 'community:group');
    assert.equal(state.communities[0].gardens[0].description, 'Updated');
    assert.match(state.communitiesRows.textContent, /Public name - Me/);
    assert.equal(state.communitiesRows.querySelector('.trellis-project-image-full img').src, fullImage.dataUrl);
    edit(); assert.equal(state.actionPanel.querySelector('textarea').value, 'Updated');
});

test('paged mutations keep keyboard focus and cannot publish across a change of identity', async () => {
    const alice = { diagramId: 'alice-garden', source: 'library', name: 'Alice garden', available: true };
    const bob = { diagramId: 'bob-garden', source: 'library', name: 'Bob garden', available: true };
    let finish, current = alice, delay = false;
    const f = await pagedLibraryFixture({ browse: async () => {
        if (current === alice && delay) return new Promise(resolve => { finish = () => resolve(directoryPage([alice])); });
        return directoryPage([{ ...current }]);
    } });
    const { state, window } = f;
    window.trellisGardenLibrary.duplicate = async () => ({ entry: { diagramId: 'copy' } });
    window.TrellisGardenHome.showProjects(f.ui); await tick();
    const row = projectActions(state, alice.diagramId), menu = row.querySelector('[data-project-focus="alice-garden:menu"]');
    menu.focus(); delay = true;
    [...row.querySelectorAll('button')].find(button => button.textContent === 'Duplicate').click(); await tick();
    assert.equal(window.document.activeElement, menu);
    current = bob; const session = { identityId: 'bob', username: 'Bob' };
    f.setSession(session); await f.emitStatus({ session }); await tick();
    finish(); await tick();
    assert.match(state.allRows.textContent, /Bob garden/);
    assert.doesNotMatch(state.allRows.textContent, /Alice garden/);
    assert.doesNotMatch(window.localStorage.getItem(snapshotKey('bob')), /Alice garden/);
});

test('signed-in paginated opening applies saved layout before data arrives or any toggle is clicked', async () => { // NEW
    for (const [stored, expected] of [['cards', 'cards'], ['list', 'list'], [null, 'list'], ['obsolete', 'list']]) { // NEW
        const f = await pagedLibraryFixture({ stored }), state = f.state; f.window.TrellisGardenHome.showProjects(f.ui); // NEW
        assert.equal(state.projectsRoot.dataset.projectLayout, expected, 'initial layout for ' + stored); // NEW
        assert.equal(state.layoutControls[expected === 'cards' ? 0 : 1].getAttribute('aria-pressed'), 'true'); // NEW
        assert.equal(state.libraryToolbar.parentElement, state.projectSections.all.querySelector('.trellis-library-browse-header')); // NEW
        assert.equal(state.folderControls.hidden, true); // NEW
        for (let i = 0; i < 5; i++) await tick(); // NEW
        assert.equal(state.allRows.querySelectorAll('.trellis-library-project').length, 1); assert.equal(state.projectsRoot.dataset.projectLayout, expected); // NEW
        assert.equal(state.allRows.querySelector('.trellis-library-empty-action'), null);
        f.ui.hideDialog(); f.window.TrellisGardenHome.showProjects(f.ui); assert.equal(state.projectsRoot.dataset.projectLayout, expected, 'reopened layout for ' + stored); // NEW
        for (let i = 0; i < 5; i++) await tick(); // NEW: let the reopened catalog finish before fixture teardown.
    } // NEW
}); // NEW

test('paginated layout remains identity-local and survives blocked preference storage in memory', async () => { // NEW
    const f = await pagedLibraryFixture({ stored: null }), state = f.state; // NEW
    Object.defineProperty(f.window, 'localStorage', { value: { getItem() { throw Error('blocked'); }, setItem() { throw Error('full'); } } }); // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); assert.equal(state.projectsRoot.dataset.projectLayout, 'list'); // NEW
    state.layoutControls[0].click(); f.ui.hideDialog(); f.window.TrellisGardenHome.showProjects(f.ui); assert.equal(state.projectsRoot.dataset.projectLayout, 'cards'); // NEW
    const bob = { identityId: 'bob', username: 'Bob' }; f.setSession(bob); await f.emitStatus({ session: bob }); assert.equal(state.projectsRoot.dataset.projectLayout, 'list'); // NEW
    const alice = { identityId: 'alice', username: 'Alice' }; f.setSession(alice); await f.emitStatus({ session: alice }); assert.equal(state.projectsRoot.dataset.projectLayout, 'cards'); // NEW
    for (let i = 0; i < 5; i++) await tick(); // NEW: retire pending identity refreshes before fixture teardown.
}); // NEW

test('empty paginated sections open the selected garden form in cards and list layouts', async () => {
    for (const stored of ['cards', 'list']) {
        const browse = async () => ({ status: 'ready', gardens: [], communities: [], total: 0, counts: { all: 0, private: 0, shared: 0 } });
        const f = await pagedLibraryFixture({ stored, browse }), state = f.state;
        f.window.TrellisGardenHome.showProjects(f.ui);
        const cancel = () => [...state.creationForm.querySelectorAll('button')].find(control => control.textContent === 'Cancel').click();
        for (const kind of ['private', 'shared']) {
            await tick();
            const create = state.allRows.querySelector('.trellis-library-empty-action');
            assert.equal(create.textContent, '＋ Create Garden Project');
            create.click();
            await tick();
            assert.equal(state.projectScope, 'all');
            assert.equal(state.activeLibraryDetail.getAttribute('aria-label'), 'Create Garden Project');
            cancel();
            state.setProjectView(kind);
            await tick();
            const rows = state[kind + 'Rows'], action = rows.querySelector('.trellis-library-empty-action');
            assert.ok(rows.textContent.includes('No ' + kind + ' gardens yet.'));
            assert.equal(action.textContent, '＋ Create Garden Project');
            action.focus(); action.click();
            assert.equal(state.activeLibraryDetail.getAttribute('aria-label'), 'Create Garden Project');
            cancel();
            assert.equal(f.window.document.activeElement, action);
            assert.equal(state.projectsRoot.dataset.projectLayout, stored);
            if (kind === 'private') state.setProjectView('all');
        }
    }
});

test('empty paginated search offers Clear search and returns focus to the search field', async () => {
    const browse = async () => ({ status: 'ready', gardens: [], communities: [], total: 0, counts: { all: 0 } });
    const f = await pagedLibraryFixture({ browse }), state = f.state, clock = homeClock(f);
    f.window.TrellisGardenHome.showProjects(f.ui); await tick();
    state.searchControl.value = 'missing';
    state.searchControl.dispatchEvent(new f.window.Event('input'));
    await clock.advance(200);
    const actions = state.allRows.querySelectorAll('.trellis-library-empty-action');
    assert.equal(actions.length, 1); assert.equal(actions[0].textContent, 'Clear search');
    actions[0].click();
    assert.equal(state.searchControl.value, '');
    assert.equal(f.window.document.activeElement, state.searchControl);
    await clock.advance(200);
    assert.ok(state.allRows.querySelector('[data-empty-action=create]'));
});

test('paginated loading, empty, pending and failed views keep the toolbar and folder visibility initialized', async () => { // NEW
    let finish, response = new Promise(resolve => { finish = resolve; }); // NEW
    const f = await pagedLibraryFixture({ browse: async () => { const result = await response; if (result instanceof Error) throw result; return result; } }), state = f.state; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); for (let i = 0; i < 5; i++) await tick(); // NEW
    assert.match(state.allRows.textContent, /Loading gardens/); assert.equal(state.projectsRoot.dataset.projectLayout, 'cards'); // NEW
    assert.equal(state.allRows.querySelector('.trellis-library-empty-action'), null);
    assert.equal(state.libraryToolbar.parentElement, state.projectSections.all.querySelector('.trellis-library-browse-header')); assert.equal(state.folderControls.hidden, true); // NEW
    const empty = { ok: true, status: 'ready', gardens: [], communities: [], total: 0, counts: { all: 0 }, next: null, errors: [] }; finish(empty); // NEW
    for (let i = 0; i < 5; i++) await tick(); assert.match(state.allRows.textContent, /No gardens yet/);
    for (const [result, message] of [[{ status: 'pending' }, /Waiting for directory evidence/], [new Error('Directory unavailable'), /Directory unavailable/], [{ ...empty, total: 1 }, /No gardens on this page/], [empty, /No gardens yet/]]) {
        response = Promise.resolve(result); state.projectLoadHeaders.all.reload.click(); for (let i = 0; i < 5; i++) await tick(); // NEW
        assert.equal(!!state.allRows.querySelector('.trellis-library-empty-action'), result === empty);
        assert.match(state.allRows.textContent, message); assert.equal(state.projectsRoot.dataset.projectLayout, 'cards'); // NEW
        assert.equal(state.libraryToolbar.hidden, false); assert.equal(state.libraryResults.hidden, false); assert.equal(state.libraryDetailHost.hidden, true); assert.equal(state.folderControls.hidden, true); // NEW
    } // NEW
}); // NEW

test('paginated scopes restore toolbar and folder visibility when returning from standalone browsing or a creation detail', async () => { // NEW
    const f = await pagedLibraryFixture(), state = f.state; f.window.TrellisGardenHome.showProjects(f.ui); for (let i = 0; i < 5; i++) await tick(); // NEW
    for (const scope of ['private', 'shared', 'communities', 'local', 'all']) { // NEW
        state.setProjectView(scope); for (let i = 0; i < 5; i++) await tick(); // NEW
        assert.equal(state.libraryToolbar.parentElement, state.projectSections[scope].querySelector('.trellis-library-browse-header')); // NEW
        assert.equal(state.folderControls.hidden, scope !== 'local'); assert.equal(state.layoutControls[0].parentElement.hidden, scope === 'local'); assert.equal(state.projectsRoot.dataset.projectLayout, 'cards'); // NEW
    } // NEW
    state.creationButtons.find(control => control.dataset.quickstartProjectKind === 'project').click(); // NEW
    assert.equal(state.libraryToolbar.hidden, true); assert.equal(state.libraryResults.hidden, true); assert.equal(state.libraryDetailHost.hidden, false); // NEW
    state.setProjectView('local'); assert.equal(state.folderControls.hidden, false); assert.equal(state.libraryToolbar.hidden, false); // NEW
    state.setProjectView('all'); assert.equal(state.libraryToolbar.hidden, true); assert.equal(state.folderControls.hidden, true); // NEW
    [...state.creationForm.querySelectorAll('button')].find(control => control.textContent === 'Cancel').click(); // NEW
    assert.equal(state.libraryToolbar.hidden, false); assert.equal(state.libraryResults.hidden, false); assert.equal(state.libraryDetailHost.hidden, true); assert.equal(state.folderControls.hidden, true); // NEW
    assert.equal(state.projectsRoot.dataset.projectLayout, 'cards'); assert.equal(state.layoutControls[0].getAttribute('aria-pressed'), 'true'); // NEW
}); // NEW

test('activated directory UI renders native global order and follows root-bound pages', async () => { // NEW
    const f = fixture(), requests = []; f.setSession({ identityId: 'alice' }); f.window.TrellisSyncContract = { community: 3, capabilities: {} }; // NEW
    f.window.trellisGardenCommunities = { listRequests: async () => ({ requests: [] }), browse: async input => { requests.push(input); return { ok: true, status: 'ready', gardens: input.cursor ? [{ diagramId: 'second', name: 'Second page', available: true, classification: 'private', path: '/second' }] : [{ diagramId: 'z', name: 'Z first by distance', available: true, classification: 'private', path: '/z' }, { diagramId: 'a', name: 'A farther away', available: true, classification: 'private', path: '/a' }], communities: [], total: 3, counts: { all: 3 }, next: input.cursor ? null : { root: 'pinned', offset: 2 }, errors: [] }; } }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); for (let i = 0; i < 5; i++) await tick(); // NEW
    const state = f.ui.__trellisGardenHome; assert.ok(state.projectsRoot.textContent.indexOf('Z first by distance') < state.projectsRoot.textContent.indexOf('A farther away')); // NEW
    const next = [...state.projectsRoot.querySelectorAll('button')].find(button => button.textContent === 'Next page'); assert.ok(next); next.click(); for (let i = 0; i < 5; i++) await tick(); // NEW
    assert.ok(state.projectsRoot.textContent.includes('Second page')); assert.ok(!state.projectsRoot.textContent.includes('Z first by distance')); assert.equal(requests.at(-1).cursor.root, 'pinned'); // NEW
}); // NEW

/** The backup subview owns its asynchronous pages after replacing its parent management view. */ // NEW
test('backup status opens and follows bounded pages within its own active view', async () => { // NEW
    const f = fixture(), requests = []; f.setSession({ identityId: 'alice' }); f.window.TrellisSyncContract = { capabilities: { backup: true } }; // NEW
    f.window.trellisGardenCommunities = { listRequests: async () => ({ requests: [] }), list: async () => ({ communities: [{ id: 'community', name: 'Neighborhood', canAdminister: true, administrators: ['alice'], memberIds: ['alice'], gardens: [], admissions: [] }] }), listBackups: async input => { requests.push(input); return { backups: [{ shareId: input.cursor ? 'second' : 'first', name: input.cursor ? 'Second backup' : 'First backup', enabled: true, ready: true }], proof: { hash: 'root' }, next: input.cursor ? null : { root: 'root', after: 'first' } }; } }; // NEW
    f.window.TrellisGardenHome.showProjects(f.ui); await tick(); const state = f.ui.__trellisGardenHome; browseCommunity(state, 'community'); [...state.communitiesRows.querySelectorAll('button')].find(node => node.textContent === 'Manage community').click(); // NEW
    async function waitForPage(name) {
        const deadline = Date.now() + 2000;
        while (!state.activeLibraryDetail.textContent.includes(name) && Date.now() < deadline) {
            await new Promise(resolve => setTimeout(resolve, 5));
        }
        assert.ok(state.activeLibraryDetail.textContent.includes(name), 'Expected backup page ' + name);
    }
    [...state.activeLibraryDetail.querySelectorAll('button')].find(node => node.textContent === 'Community backups').click();
    await waitForPage('First backup');
    assert.match(state.activeLibraryDetail.textContent, /First backup/); const more = [...state.activeLibraryDetail.querySelectorAll('button')].find(node => node.textContent === 'More backups'); assert.ok(more); more.click(); await waitForPage('Second backup');
    assert.match(state.activeLibraryDetail.textContent, /Second backup/); assert.doesNotMatch(state.activeLibraryDetail.textContent, /First backup/); assert.equal(requests[1].proof.hash, 'root'); assert.equal(requests[1].cursor.after, 'first'); assert.equal(more.hidden, true); // NEW
}); // NEW
test('View my communities refreshes an already open library after a directory join', async () => {
    const f = fixture();
    f.setSession({ identityId: 'alice', generation: 1, username: 'Alice' });
    let joined = false;
    f.window.trellisGardenCommunities = {
        onStatus() {},
        list: async () => ({ communities: joined ? [{ id: 'orchard', name: 'Orchard', gardens: [] }] : [] }),
        listRequests: async () => ({ requests: [] })
    };
    f.window.TrellisGardenHome.showProjects(f.ui);
    await tick();
    joined = true;
    await f.window.TrellisGardenHome.showCommunities(f.ui);
    await tick();
    const state = f.ui.__trellisGardenHome;
    assert.equal(state.projectScope, 'communities');
    assert.match(state.communityNavigation.textContent, /Orchard/);
});

test('project access choices persist locally, and search reveals only this query without changing the filter', async () => {
    const f = fixture(), { window: w } = f;
    f.setSession({ identityId:'alice', generation:1 });
    const project = (name, accessRole, distanceKm) => ({ name, diagramId:name, distanceKm, projectOwnership:1,
        accessRole, source:'library', available:false });
    const records = [project('Mission', 'coordinator', 23), project('Acre', 'visitor', 22),
        project('Delta', 'gardener', 50), project('Zucchini', 'owner', 95)];
    w.trellisGardenLibrary.list = async () => ({ gardens:records });
    const gardens = [{ diagramId:'Redbud', name:'Redbud', projectOwnership:1, joined:false, distanceKm:34 }];
    w.trellisGardenCommunities = {list:async()=>({communities:[{id:'c',name:'Market',gardens}]}),
        listRequests:async()=>({requests:[]})};
    w.TrellisGardenHome.showProjects(f.ui); await tick();
    const state=f.ui.__trellisGardenHome, {filter,sort,offer}=state.browseControls;
    const change=(el,value)=>{el.value=value; el.dispatchEvent(new w.Event('change'));};
    const names=()=>[...state.allRows.querySelectorAll('.trellis-project-info strong')].map(el=>el.textContent);
    const search=value=>{state.searchControl.value=value;state.searchControl.dispatchEvent(new w.Event('input'));};
    assert.deepEqual(names(),['Zucchini','Mission','Delta','Acre','Redbud']);
    change(sort,'nearest');
    assert.deepEqual(names(),['Acre','Mission','Redbud','Delta','Zucchini']);
    change(sort,'name');
    assert.deepEqual(names(),['Acre','Delta','Mission','Redbud','Zucchini']);
    change(filter,'accessible');
    search('REDBUD');
    assert.deepEqual(names(),[]);
    assert.equal(offer.textContent,'Show 1 other match');
    offer.click();
    assert.deepEqual(names(),['Redbud']);
    assert.match(state.allRows.textContent,/No access/);
    assert.match(state.allRows.textContent,/Request access/);
    assert.equal(filter.value,'accessible');
    state.layoutControls[0].click();
    assert.deepEqual(names(),['Redbud']);
    search('red');
    assert.deepEqual(names(),[]);
    search('');
    assert.deepEqual(names(),['Acre','Delta','Mission','Zucchini']);
    change(filter,'coordinator');
    assert.deepEqual(names(),['Mission']);
    assert.deepEqual(JSON.parse(w.localStorage.getItem('trellis.gardenProjects.browse.v1.alice')),
        {accessFilter:'coordinator',sort:'name'});
    f.setSession({ identityId:'bob',generation:2 });await f.emitStatus({session:{identityId:'bob',generation:2}});await tick();
    assert.equal(filter.value,'all');
    assert.equal(sort.value,'access');
    f.setSession({ identityId:'alice',generation:3 });await f.emitStatus({session:{identityId:'alice',generation:3}});await tick();
    assert.equal(filter.value,'coordinator');
    assert.equal(sort.value,'name');
});

test('refreshing filtered results keeps unchanged Actions menus mounted and removes demoted rows', async () => {
    let role = 'owner', reads = 0;
    const { state, window: w, notifyDirectory } = await openPagedGardens(async ({ accessFilter }) => {
        reads++;
        const row = { diagramId: 'orchard', name: 'Orchard', source: 'library', available: true,
            projectOwnership: 1, accessRole: role, classification: 'private' };
        return directoryPage(accessFilter === 'all' || accessFilter === role ? [row] : []);
    });
    const filter = state.browseControls.filter;
    filter.value = 'owner';
    filter.dispatchEvent(new w.Event('change'));
    await tick();
    const row = state.allRows.querySelector('.trellis-home-garden');
    const summary = row.querySelector('details[data-library-actions] summary');
    summary.focus();
    const list = row.parentElement, detached = [];
    const observer = new w.MutationObserver(changes => {
        for (const change of changes) for (const node of change.removedNodes) if (node === list || node === row || node.contains(summary)) detached.push(node);
    });
    observer.observe(state.allRows, { childList: true, subtree: true });
    const before = reads;
    notifyDirectory();
    await tick();
    observer.disconnect();
    assert.ok(reads > before);
    assert.equal(detached.length, 0);
    assert.equal(w.document.activeElement, summary);
    role = 'visitor';
    notifyDirectory();
    await tick();
    assert.equal(row.isConnected, false);
    assert.doesNotMatch(state.allRows.textContent, /Orchard/);
});

test('a filter change supersedes a pending paged response and editing the query ends reveal', async () => {
    const late=Promise.withResolvers(), calls=[];
    const {state,window:w,clock}=await openPagedGardens(async input=>{
        calls.push(input);
        if(input.accessFilter==='owner') return late.promise;
        const row={name:'Mission',diagramId:'m',projectOwnership:1,accessRole:'coordinator',source:'library'};
        return directoryPage(input.search && !input.reveal ? [] : [row],{otherMatches:input.search?1:0});
    });
    const {filter,offer}=state.browseControls;
    const change=async value=>{filter.value=value;filter.dispatchEvent(new w.Event('change'));await tick();};
    await change('owner');await change('coordinator');
    late.resolve(numberedGardenPage(1));await tick();
    assert.match(state.allRows.textContent,/Mission/);
    const search=async value=>{state.searchControl.value=value;state.searchControl.dispatchEvent(new w.Event('input'));await clock.advance(220);await tick();};
    await search('Red');offer.click();await tick();
    assert.equal(calls.at(-1).reveal,true);
    assert.equal(calls.at(-1).accessFilter,'coordinator');
    await search('Redbud');
    assert.equal(calls.at(-1).reveal,false);
    assert.equal(calls.at(-1).cursor,null);
});
