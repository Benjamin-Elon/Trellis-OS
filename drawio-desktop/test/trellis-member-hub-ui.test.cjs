/** Real browser controller behavior with a narrow native fixture, including session and draft boundaries. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { JSDOM } = require('jsdom'); // NEW
const source = fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-member-hub.js'), 'utf8'); // NEW
const { assertButtonContract } = require('./helpers/button-contract.cjs'); // CHANGE
const settle = () => new Promise(resolve => setTimeout(resolve, 30)); // NEW
function fixture(t, { profiles = false, editor } = {}) { // NEW
    const dom = new JSDOM('<!doctype html><button id="account">Alex</button><textarea id="editor">Unsaved garden draft</textarea>', { url: 'https://trellis.test', runScripts: 'outside-only', pretendToBeVisual: true });
    t.after(() => dom.window.close()); const w = dom.window, calls = [], listeners = {}, group = { key: 'garden-key', kind: 'project', id: 'garden', name: 'Willow Garden', count: 1, canSend: true, canManageAccess: false };
    let identity = { identityId: 'alex', username: 'Alex', generation: 1 }, count = 1;
    const item = { id: 'conversation', groupKey: group.key, kind: 'conversation', label: 'Maya', participants: ['alex', 'maya'], unread: true };
    Object.defineProperty(w.document, 'hasFocus', { value: () => true });
    const identityListeners = new Set(); listeners.identity = (value = { session: identity }) => Promise.all([...identityListeners].map(listener => listener(value))); // NEW
    w.trellisIdentity = { getSession: async () => identity, onLocked: fn => { listeners.lock = fn; }, onStatus: fn => { identityListeners.add(fn); return () => identityListeners.delete(fn); }, lock: async () => { identity = null; listeners.lock(); } }; // CHANGE
    let personalProfile = { displayName: 'Alex', aboutMe: 'Original introduction' }; // NEW
    if (profiles) { w.trellisIdentity.getStartupState = async () => ({ session: identity, license: { name: 'Alex Gardener' } }); w.trellisIdentity.getProfile = async () => ({ profile: personalProfile }); w.trellisIdentity.saveProfile = async input => { calls.push(['profile', input]); personalProfile = input.profile; return { profile: personalProfile }; }; for (const name of ['trellis-personal-profile.js', 'trellis-profile-ui.js']) w.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js', name), 'utf8')); } // CHANGE
    w.trellisMemberHub = {
        summary: async () => ({ identityId: identity?.identityId, groups: [group], count, complete: true, canManageAccess: false }),
        inbox: async () => ({ identityId: identity?.identityId, groups: [group], rows: [item], count, complete: true }),
        conversation: async input => ({ identityId: identity.identityId, groupKey: group.key, groupName: group.name, conversationId: item.id, label: item.label, participants: item.participants, version: 3, canSend: true, messages: [{ id: 'first', author: 'maya', authorName: 'Maya', text: '<script>not executable</script> https://example.com/garden', acceptedAt: Date.now() - 1000, editUntil: Date.now() + 299000 }], outbox: [], next: null }),
        markRead: async args => { calls.push(['read', args]); count = 0; },
        beginEdit: async args => { calls.push(['begin', args]); return { state: 'accepted', sessionId: args.operationId, remainingMs: 240000, expiresAt: Date.now() + 30000 }; }, // CHANGE
        renewEdit: async args => { calls.push(['renew', args]); return { state: 'accepted', expiresAt: Date.now() + 30000 }; }, // CHANGE
        endEdit: async args => { calls.push(['end', args]); return { state: 'accepted' }; }, edit: async args => { calls.push(['edit', args]); return { state: 'accepted' }; }, // CHANGE
        notificationPreferences: async () => ({ desktop: false }), refresh: async args => { calls.push(['refresh', args]); }, send: async args => { calls.push(['send', args]); return { state: 'queued' }; }, onStatus: fn => { listeners.status = fn; }, onOpen: fn => { listeners.open = fn; }, // CHANGE
        members: async () => [{ id: 'alex', name: 'Alex' }, { id: 'maya', name: 'Maya' }], startConversation: async () => ({ id: 'conversation', participants: item.participants })
    };
    w.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8')); // NEW
    w.Draw = { loadPlugin() {} }; w.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8')); // CHANGE: exercise the real shared style contract.
    w.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-quickstart-catalog.js'), 'utf8')); // NEW
    w.eval(source); const ui = { getCurrentFile: () => null, editor }, controller = w.TrellisMemberHub.install(ui), anchor = w.document.getElementById('account'); controller.bind(anchor);
    const click = label => { const control = [...w.document.querySelectorAll('.trellis-member-hub button')].find(button => button.textContent.trim().startsWith(label)); assert.ok(control, 'missing button: ' + label); control.click(); };
    return { w, ui, controller, anchor, click, calls, listeners, identity: value => { identity = value; } }; // CHANGE
} // NEW

/** Directory fixtures expose only already-authorized data while exercising the production controller. */ // NEW
test('editor Share follows selection even without Manage access, then hands focus to the invitation', async t => {
    let notifySelection, reason = 'Select at least one area.', project = null;
    const selection = { addListener(key, fn) { assert.equal(key, 'change'); notifySelection = fn; }, removeListener(fn) { assert.equal(fn, notifySelection); notifySelection = null; } };
    const f = fixture(t, { editor: { graph: { getSelectionModel: () => selection } } });
    const opened = [], share = {
        isEnabled: () => !reason,
        getAvailability: () => ({ ok: !reason, reason }),
        funct() { opened.push({ visible: f.controller.getState().visible, focus: f.w.document.activeElement }); }
    };
    f.ui.actions = { get: key => key === 'trellisShareGardenProject' ? share : null };
    f.ui.getCurrentFile = () => project;
    f.anchor.classList.add('trellis-users-login-button');
    await settle();
    await f.controller.open({ anchor: f.anchor });
    const findShare = () => f.w.document.querySelector('[data-trellis-quickstart="share"]');
    assert.equal(findShare(), null, 'no selection sharing without an open file');
    project = {};
    await f.controller.open({ anchor: f.anchor });
    assert.equal(f.anchor.dataset.trellisQuickstart, 'member-hub');
    const control = findShare();
    assert.equal(control.textContent, 'Share selected areas');
    assert.ok(control.querySelector('svg[aria-hidden="true"]'));
    assert.equal(control.disabled, true);
    assert.equal(control.getAttribute('aria-description'), reason);
    reason = 'Invitation access denied.';
    notifySelection();
    assert.equal(control.title, reason);
    control.click();
    assert.equal(opened.length, 0);
    reason = '';
    f.w.dispatchEvent(new f.w.Event('trellisUsersStoreChanged'));
    assert.equal(control.disabled, false);
    assert.equal(control.hasAttribute('aria-description'), false);
    control.focus();
    control.click();
    await settle();
    assert.deepEqual(opened, [{ visible: false, focus: f.anchor }]);
    for (const dispose of f.ui.destroyFunctions) dispose();
    assert.equal(notifySelection, null);
});

test('Messages routes current-project drafts to its existing workflow and preserves the inbox return state', async t => { // NEW
    const f = fixture(t), file = {}; f.ui.getCurrentFile = () => file; f.ui.editor = {graph: {__trellisReferences: {}}}; let opened = 0; f.w.Trellis = {users: {openWorkflowMessagesDialog() {opened++; return {ok: true};}}}; await settle(); await f.controller.open({view: 'inbox', groupKey: 'garden-key'}); // NEW
    f.click('Reference changes in current project'); await settle(); assert.equal(opened, 1); assert.equal(f.controller.getState().visible, false); await f.controller.open(); assert.equal(f.controller.getState().view, 'inbox'); // NEW
    f.ui.getCurrentFile = () => null; await f.controller.open({view: 'inbox'}); assert.equal([...f.w.document.querySelectorAll('button')].some(button => button.textContent === 'Reference changes in current project'), false); // NEW
}); // NEW
function directoryFixture(t, community = false) { // NEW
    const f = fixture(t), group = { key: 'members-group', id: 'members', kind: community ? 'community' : 'project', name: 'Members garden', canSend: true }, people = [{ id: 'alex', name: 'Alex', plantings: 2, scopes: 1, since: null, canMessage: false }, { id: 'maya', name: 'Maya', plantings: 3, scopes: 1, since: 1000, canMessage: true }, { id: 'nora', name: 'Nora', plantings: null, scopes: null, since: null, canMessage: true }].map(person => ({ ...person, projects: [{ id: person.id === 'nora' ? 'unjoined' : 'joined', name: person.id === 'nora' ? 'Unjoined project' : 'Joined project', joined: person.id !== 'nora' }] })); // NEW
    f.w.trellisMemberHub.summary = async () => ({ identityId: 'alex', groups: [group], count: 0, complete: true }); // NEW
    f.w.trellisMemberHub.directory = async input => { f.calls.push(['directory', input]); return { groupKey: group.key, group, rows: people.filter(person => !input.query || person.name.toLowerCase().includes(input.query.toLowerCase())), total: 3, filteredTotal: input.query ? 1 : 3, memberIds: people.map(person => person.id), overview: community ? [{ id: 'joined', name: 'Joined project', joined: true, members: 2, plantings: 5 }, { id: 'unjoined', name: 'Unjoined project', joined: false, members: 1, plantings: 9 }] : [{ id: 'module', label: 'Kitchen garden', beds: 2, plantings: 5 }], coverage: { total: 2, joined: 1, available: 1 }, complete: true }; }; // NEW
    f.w.trellisMemberHub.memberDetails = async input => { f.calls.push(['details', input]); return { member: { ...people.find(person => person.id === input.memberId), ownership: [], profile: input.memberId === 'maya' ? { aboutMe: 'Shared profile text' } : null } }; }; // NEW
    f.w.trellisMemberHub.startConversation = async input => { f.calls.push(['startConversation', input]); return { id: 'conversation', participants: ['alex', ...input.participants] }; }; // NEW
    return { ...f, group }; // NEW
} // NEW

test('Members exposes sort icons, one selection bar and a right profile replacing the overview', async t => { // NEW
    const f = directoryFixture(t); await settle(); await f.controller.open({ view: 'directory', groupKey: f.group.key }); // NEW
    assert.equal(f.controller.getState().expanded, true); assert.match(f.w.document.querySelector('.trellis-directory-overview').textContent, /Kitchen garden.*2 beds.*5 planting groups/); assert.equal(f.w.document.querySelector('th[aria-sort="ascending"]').textContent, 'Member↑'); assert.equal(f.w.document.querySelector('.trellis-directory-selection button').disabled, true); assert.equal(f.w.document.querySelectorAll('tbody button').length, 0); // NEW
    f.click('Scopes owned'); await settle(); assert.equal(f.calls.at(-1)[1].sort, 'scopes'); assert.equal(f.calls.at(-1)[1].direction, 'desc'); f.click('Scopes owned'); await settle(); assert.equal(f.calls.at(-1)[1].direction, 'asc'); // NEW
    f.w.document.querySelector('[data-member-id="maya"]').click(); f.click('Open profile'); await settle(); const overview = f.w.document.querySelector('.trellis-directory-overview'); assert.match(overview.textContent, /Shared profile text/); assert.equal(overview.textContent.includes('Kitchen garden'), false); assert.equal(overview.previousElementSibling.className, 'trellis-directory-main'); assert.ok([...overview.querySelectorAll('button')].some(button => button.textContent === 'Message')); // NEW
    f.click('← Back to overview'); assert.match(f.w.document.querySelector('.trellis-directory-overview').textContent, /Kitchen garden/); // NEW
}); // NEW

test('community multiselection messages the chosen people and returns without losing selection or filters', async t => { // NEW
    const f = directoryFixture(t, true); await settle(); await f.controller.open({ view: 'directory', groupKey: f.group.key }); // NEW
    for (const id of ['maya', 'nora']) f.w.document.querySelector('[data-member-id="' + id + '"] input').click(); // NEW
    assert.match(f.w.document.querySelector('.trellis-directory-selection').textContent, /2 members selected/); assert.equal([...f.w.document.querySelectorAll('.trellis-directory-selection button')].some(button => button.textContent === 'Open profile'), false); f.click('Message selected (2)'); await settle(); assert.deepEqual(Array.from(f.calls.find(call => call[0] === 'startConversation')[1].participants), ['maya', 'nora']); // NEW
    f.click('← Members'); await settle(); assert.equal(f.controller.getState().view, 'directory'); assert.equal(f.w.document.querySelectorAll('tbody input:checked').length, 2); // NEW
    f.w.document.querySelector('[data-member-id="nora"]').click(); f.click('Open profile'); await settle(); assert.match(f.w.document.querySelector('.trellis-directory-overview').textContent, /No profile shared/); f.listeners.lock(); assert.equal(f.w.document.querySelector('.trellis-directory-overview'), null); // NEW
}); // NEW

test('optional conversation names share send retries and explicit rename drafts survive rejection', async t => { // NEW
    const f = fixture(t); await settle(); let named = '', reject = true; f.w.trellisMemberHub.conversation = async () => ({ groupName: 'Willow', conversationId: 'new', participants: ['alex', 'maya'], participantLabel: 'Maya', label: named || 'Maya', name: named, nameVersion: named ? 1 : 0, canSend: true, messages: named ? [{ id: 'sent', author: 'maya', authorName: 'Maya', text: 'Hello', acceptedAt: Date.now() }] : [], latestOrdinal: named ? 1 : 0, outbox: [] }); // NEW
    f.w.trellisMemberHub.send = async input => { f.calls.push(['namedSend', input]); if (reject) { reject = false; throw Object.assign(Error('Unknown outcome'), { code: 'MEMBER_OUTCOME_UNCERTAIN' }); } named = input.name; return { state: 'queued' }; }; // NEW
    await f.controller.open({ view: 'conversation', groupKey: 'garden-key', conversationId: 'new', participants: ['alex', 'maya'] }); const name = f.w.document.querySelector('[data-conversation-name]'); name.value = 'Seed swap'; name.dispatchEvent(new f.w.Event('input')); const message = f.w.document.querySelector('.trellis-member-composer textarea'); message.value = 'Hello'; message.dispatchEvent(new f.w.Event('input')); f.click('Send'); await settle(); f.click('Confirm send'); await settle(); const sends = f.calls.filter(call => call[0] === 'namedSend'); assert.equal(sends.length, 2); assert.equal(sends[0][1].operationId, sends[1][1].operationId); assert.equal(sends[1][1].name, 'Seed swap'); // NEW
    f.click('Rename conversation'); const rename = f.w.document.querySelector('[data-conversation-name]'); rename.value = 'Retained name'; rename.dispatchEvent(new f.w.Event('input')); f.w.trellisMemberHub.renameConversation = async () => { throw Object.assign(Error('Stale title'), { code: 'MEMBER_MESSAGE_REJECTED' }); }; f.click('Save name'); await settle(); assert.equal(f.w.document.querySelector('[data-conversation-name]').value, 'Retained name'); assert.match(f.w.document.querySelector('.trellis-member-status').textContent, /Stale title/); // NEW
}); // NEW

test('summary subscriptions publish cached attention, source failures and resets without accepting late results', async t => { // CHANGE
    const f = fixture(t); await settle(); const updates = []; // CHANGE
    const stop = f.w.TrellisMemberHub.subscribeSummary(f.ui, value => updates.push(value)); assert.equal(updates.at(-1).count, 1); // CHANGE
    f.w.trellisMemberHub.summary = async () => { throw Error('Offline source'); }; await f.controller.refresh(); // CHANGE
    assert.equal(updates.at(-1).complete, false); assert.equal(f.w.TrellisMemberHub.attentionLabel(updates.at(-1)), 1); // CHANGE
    let finish; f.w.trellisMemberHub.summary = () => new Promise(resolve => { finish = resolve; }); const pending = f.controller.refresh(); // CHANGE
    f.identity(null); f.listeners.lock(); assert.equal(updates.at(-1), null); const afterReset = updates.length; // CHANGE
    finish({ identityId: 'alex', count: 99, complete: true, canManageAccess: true }); await pending; assert.equal(updates.length, afterReset); // CHANGE
    stop(); f.listeners.lock(); assert.equal(updates.length, afterReset); // CHANGE
}); // CHANGE

test('source recovery updates closed anchors and subscribers without a focus or navigation change', async t => { // CHANGE
    const f = fixture(t); await settle(); const updates = []; f.controller.subscribeSummary(value => updates.push(value)); // CHANGE
    let complete = false; f.w.trellisMemberHub.summary = async () => ({ identityId: 'alex', groups: [], count: 0, complete }); // CHANGE
    await f.controller.refresh(); assert.equal(f.anchor.querySelector('.trellis-member-badge'), null); // CHANGE
    const editor = f.w.document.getElementById('editor'); editor.focus(); complete = true; f.listeners.status(); // CHANGE
    await new Promise(resolve => setTimeout(resolve, 200)); // CHANGE
    assert.equal(f.anchor.querySelector('.trellis-member-badge'), null); assert.equal(updates.at(-1).complete, true); // CHANGE
    assert.equal(f.controller.getState().visible, false); assert.equal(f.w.document.activeElement, editor); assert.equal(editor.value, 'Unsaved garden draft'); // CHANGE
}); // CHANGE

test('older summary responses and failures cannot replace a newer confirmed count', async t => { // CHANGE
    const f = fixture(t); await settle(); const updates = []; f.controller.subscribeSummary(value => updates.push(value)); // CHANGE
    for (const fails of [false, true]) { // CHANGE
        let finish, reject; f.w.trellisMemberHub.summary = () => new Promise((resolve, fail) => { finish = resolve; reject = fail; }); // CHANGE
        const old = f.controller.refresh(); // CHANGE
        f.w.trellisMemberHub.summary = async () => ({ identityId: 'alex', count: 0, complete: true }); await f.controller.refresh(); // CHANGE
        const before = updates.length; if (fails) reject(Error('Old source failed')); else finish({ identityId: 'alex', count: 9, complete: false }); await old; // CHANGE
        assert.equal(updates.length, before); assert.equal(f.anchor.querySelector('.trellis-member-badge'), null); // CHANGE
    } // CHANGE
}); // CHANGE

test('a source hint fences an old response before the debounce and disposal fences pending results', async t => { // CHANGE
    const f = fixture(t); await settle(); const updates = []; f.controller.subscribeSummary(value => updates.push(value)); // CHANGE
    let finish; f.w.trellisMemberHub.summary = () => new Promise(resolve => { finish = resolve; }); // CHANGE
    const old = f.controller.refresh(); f.listeners.status(); const before = updates.length; finish({ identityId: 'alex', count: 9, complete: false }); await old; // CHANGE
    assert.equal(updates.length, before); // CHANGE
    const pending = f.controller.refresh(); for (const cleanup of f.ui.destroyFunctions) cleanup(); const afterDispose = updates.length; // CHANGE
    finish({ identityId: 'alex', count: 9, complete: true }); await pending; assert.equal(updates.length, afterDispose); assert.equal(updates.at(-1), null); // CHANGE
}); // CHANGE

test('a pending summary from the previous account cannot restore that account badge', async t => { // CHANGE
    const f = fixture(t); await settle(); const updates = []; f.controller.subscribeSummary(value => updates.push(value)); // CHANGE
    let finish; f.w.trellisMemberHub.summary = () => new Promise(resolve => { finish = resolve; }); const old = f.controller.refresh(); // CHANGE
    f.identity({ identityId: 'maya', username: 'Maya', generation: 2 }); f.w.trellisMemberHub.summary = async () => ({ identityId: 'maya', count: 0, complete: true }); await f.listeners.identity(); await settle(); // CHANGE: native identity hints launch their refresh asynchronously.
    const before = updates.length; finish({ identityId: 'alex', count: 9, complete: false }); await old; // CHANGE
    assert.equal(updates.length, before); assert.equal(updates.at(-1).identityId, 'maya'); assert.equal(f.anchor.querySelector('.trellis-member-badge'), null); // CHANGE
}); // CHANGE

test('inbox-derived counts reach combined-menu summary subscribers', async t => { // CHANGE
    const f = fixture(t); await settle(); const updates = []; f.controller.subscribeSummary(value => updates.push(value)); // CHANGE
    f.w.trellisMemberHub.inbox = async () => ({ identityId: 'alex', groups: [], rows: [], count: 0, complete: false }); // CHANGE
    await f.controller.open({ view: 'inbox' }); assert.equal(updates.at(-1).complete, false); assert.equal(updates.at(-1).count, 0); // CHANGE
}); // CHANGE

test('badges show only positive known counts independently of completeness', t => { // CHANGE
    const f = fixture(t), label = f.w.TrellisMemberHub.attentionLabel; // CHANGE
    for (const complete of [true, false]) { assert.equal(label({ count: 0, complete }), ''); assert.equal(label({ count: 3, complete }), 3); } // CHANGE
    for (const value of [null, undefined, {}, { count: -1 }, { count: NaN }, { count: '3' }]) assert.equal(label(value), ''); // CHANGE
}); // CHANGE

test('initial checking is separate from counts and routine background checks stay quiet', async t => { // CHANGE
    const f = fixture(t); let finish; const states = []; f.w.trellisMemberHub.summary = () => new Promise(resolve => { finish = resolve; }); // CHANGE
    f.controller.subscribeSourceStatus(state => states.push(state)); await settle(); assert.equal(states.at(-1), 'checking'); assert.equal(f.anchor.querySelector('.trellis-member-badge'), null); // CHANGE
    finish({ identityId: 'alex', count: 0, complete: true }); await settle(); assert.equal(states.at(-1), 'idle'); // CHANGE
    const before = states.length, pending = f.controller.refresh(); await settle(); assert.equal(states.length, before); // CHANGE
    finish({ identityId: 'alex', count: 0, complete: false }); await pending; assert.equal(states.at(-1), 'incomplete'); // CHANGE
}); // CHANGE

test('Retry shares one operation, preserves known counts, and restores focus when recovery hides its row', async t => { // CHANGE
    const f = fixture(t); await settle(); let healthy = false, finish, calls = 0; // CHANGE
    f.w.trellisMemberHub.summary = async () => ({ identityId: 'alex', groups: [], count: healthy ? 0 : 3, complete: healthy }); // CHANGE
    f.w.trellisMemberHub.refresh = () => { calls++; return new Promise(resolve => { finish = () => { healthy = true; resolve(); }; }); }; // CHANGE
    await f.controller.open(); const row = f.w.document.querySelector('.trellis-member-source-status'), retry = row.querySelector('button'), messages = row.previousElementSibling; // CHANGE
    assert.equal(messages.querySelector('.trellis-member-action-label').textContent, 'Messages'); assert.equal(row.hidden, false); assert.equal(f.anchor.querySelector('.trellis-member-badge').textContent, '3'); // CHANGE
    retry.focus(); const first = f.controller.retrySources(), second = f.controller.retrySources(); assert.equal(first, second); await settle(); // CHANGE
    assert.equal(calls, 1); assert.equal(retry.disabled, true); assert.match(row.textContent, /Checking for new activity/); assert.equal(f.anchor.querySelector('.trellis-member-badge').textContent, '3'); // CHANGE
    finish(); assert.equal(await first, true); assert.equal(row.hidden, true); assert.equal(f.w.document.activeElement, messages); // CHANGE
    assert.equal(f.anchor.querySelector('.trellis-member-badge'), null); assert.equal(messages.querySelector('.trellis-member-badge'), null); // CHANGE
}); // CHANGE

test('failed Retry retains known activity and does not replace operation feedback', async t => { // CHANGE
    const f = fixture(t); await settle(); await f.controller.open(); const states = []; f.controller.subscribeSourceStatus(state => states.push(state)); // CHANGE
    const operation = f.w.document.querySelector('.trellis-member-status'); operation.textContent = 'Existing operation result'; // CHANGE
    f.w.trellisMemberHub.refresh = async () => { throw Error('Source path is private'); }; // CHANGE
    assert.equal(await f.controller.retrySources(), false); assert.deepEqual(states, ['idle', 'checking', 'incomplete']); // CHANGE
    assert.equal(f.anchor.querySelector('.trellis-member-badge').textContent, '1'); assert.equal(operation.textContent, 'Existing operation result'); // CHANGE
    assert.match(f.w.document.querySelector('.trellis-member-source-status').textContent, /Some sources couldn’t be checked/); // CHANGE
}); // CHANGE

test('source status stays out of profile and conversation views and Retry preserves drafts', async t => { // CHANGE
    const f = fixture(t, { profiles: true }); await settle(); await f.controller.open(); f.click('My profile'); await settle(); // CHANGE
    const field = f.w.document.querySelector('[data-profile-field=aboutMe]'); type(f, field, 'Keep profile text'); field.focus(); // CHANGE
    f.w.trellisMemberHub.refresh = async () => { throw Error('Offline'); }; await f.controller.retrySources(); // CHANGE
    assert.equal(f.w.document.querySelector('.trellis-member-source-status')?.hidden ?? true, true); assert.equal(field.value, 'Keep profile text'); assert.equal(f.w.document.activeElement, field); // CHANGE
    f.listeners.lock(); await f.controller.open({ view: 'conversation', groupKey: 'garden-key', conversationId: 'conversation' }); // CHANGE
    const draft = composer(f); type(f, draft, 'Keep conversation text'); draft.focus(); await f.controller.retrySources(); // CHANGE
    assert.equal(f.w.document.querySelector('.trellis-member-source-status')?.hidden ?? true, true); assert.equal(draft.value, 'Keep conversation text'); assert.equal(f.w.document.activeElement, draft); // CHANGE
}); // CHANGE

test('inbox Retry disables Refresh and an incomplete empty view does not claim a confirmed zero', async t => { // CHANGE
    const f = fixture(t); await settle(); let finish; f.w.trellisMemberHub.summary = async () => ({ identityId: 'alex', groups: [], count: 0, complete: false }); // CHANGE
    f.w.trellisMemberHub.inbox = async () => ({ identityId: 'alex', groups: [], rows: [], count: 0, complete: false }); // CHANGE
    f.w.trellisMemberHub.refresh = () => new Promise(resolve => { finish = resolve; }); await f.controller.open({ view: 'inbox', groupKey: 'garden-key' }); // CHANGE
    assert.match(f.w.document.querySelector('.trellis-member-list').textContent, /No known unread activity/); // CHANGE
    const pending = f.controller.retrySources(); await settle(); const refresh = [...f.w.document.querySelectorAll('button')].find(control => control.textContent === 'Refresh'); assert.equal(refresh.disabled, true); // CHANGE
    finish(); assert.equal(await pending, false); assert.equal([...f.w.document.querySelectorAll('button')].find(control => control.textContent === 'Refresh').disabled, false); // CHANGE
}); // CHANGE

test('Retry completion after an identity reset cannot restore source status or counts', async t => { // CHANGE
    const f = fixture(t); await settle(); let finish; const states = []; f.controller.subscribeSourceStatus(state => states.push(state)); // CHANGE
    f.w.trellisMemberHub.refresh = () => new Promise(resolve => { finish = resolve; }); const pending = f.controller.retrySources(); await settle(); // CHANGE
    f.identity(null); f.listeners.lock(); assert.equal(states.at(-1), 'idle'); const before = states.length; finish(); assert.equal(await pending, false); // CHANGE
    assert.equal(states.length, before); assert.equal(f.anchor.querySelector('.trellis-member-badge'), null); // CHANGE
}); // CHANGE

test('a source update during Retry fences the older result and receives a follow-up read', async t => { // CHANGE
    const f = fixture(t); await settle(); let finish, started; const waiting = new Promise(resolve => { started = resolve; }); // CHANGE
    f.w.trellisMemberHub.summary = () => new Promise(resolve => { finish = resolve; started(); }); // CHANGE
    const pending = f.controller.retrySources(); await waiting; f.listeners.status(); // CHANGE
    f.w.trellisMemberHub.summary = async () => ({ identityId: 'alex', count: 0, complete: true }); finish({ identityId: 'alex', count: 9, complete: false }); await pending; // CHANGE
    await new Promise(resolve => setTimeout(resolve, 200)); assert.equal(f.anchor.querySelector('.trellis-member-badge'), null); // CHANGE
    const states = []; f.controller.subscribeSourceStatus(state => states.push(state)); assert.equal(states.at(-1), 'idle'); // CHANGE
}); // CHANGE

test('account action icons preserve labels, semantics, permissions, and accessible names', async t => { // CHANGE
    const f = fixture(t, { profiles: true }); await settle(); await f.controller.open(); // CHANGE
    for (const label of ['Account & devices', 'My profile', 'Messages', 'Sign out']) { // CHANGE
        const control = [...f.w.document.querySelectorAll('.trellis-member-body button')].find(item => item.querySelector('.trellis-member-action-label')?.textContent === label); assert.ok(control, label); // CHANGE
        const icon = control.querySelector('svg'); assert.equal(icon.getAttribute('aria-hidden'), 'true'); assert.equal(icon.getAttribute('focusable'), 'false'); assert.equal(icon.getAttribute('width'), '16'); // CHANGE
        assert.equal(control.textContent.startsWith(label), true); // CHANGE
    } // CHANGE
    assert.equal([...f.w.document.querySelectorAll('button')].some(control => control.textContent === 'Manage access'), false); // CHANGE
    assert.equal(f.w.TrellisMemberHub.createActionIcon('__proto__'), null); assert.equal(f.anchor.querySelectorAll('svg').length, 1); // CHANGE
    await f.controller.refresh(); assert.equal(f.anchor.querySelectorAll('svg').length, 1); // CHANGE
}); // CHANGE

test('an identity read started before locking cannot restore attention after reset', async t => { // CHANGE
    const f = fixture(t); await settle(); const updates = []; f.controller.subscribeSummary(value => updates.push(value)); // CHANGE
    let finish; f.w.trellisIdentity.getSession = () => new Promise(resolve => { finish = resolve; }); const reading = f.listeners.identity({}); // CHANGE: omit the session so the pending lookup races with the lock.
    f.identity(null); f.listeners.lock(); const afterReset = updates.length; finish({ identityId: 'alex', username: 'Alex', generation: 1 }); await reading; // CHANGE
    assert.equal(updates.length, afterReset); assert.equal(updates.at(-1), null); assert.equal(f.anchor.querySelector('.trellis-member-badge'), null); // CHANGE
}); // CHANGE

test('combined menu return callbacks stay out of editor and notification openings and dismissal restores focus', async t => { // CHANGE
    const f = fixture(t); await settle(); let returned = 0; const origin = f.w.document.createElement('button'); f.w.document.body.append(origin); // CHANGE
    await f.controller.open({ view: 'inbox', anchor: origin, onBack: () => { returned++; } }); f.click('← Member hub'); await settle(); assert.equal(returned, 1); assert.equal(f.controller.getState().visible, false); // CHANGE
    await f.controller.open({ view: 'inbox', anchor: origin, onBack: () => { returned++; } }); f.w.document.querySelector('.trellis-member-close').click(); assert.equal(f.w.document.activeElement, origin); // CHANGE
    f.anchor.click(); await settle(); f.click('Messages'); await settle(); f.click('← Member hub'); await settle(); assert.equal(returned, 1); assert.equal(f.controller.getState().view, 'account'); // CHANGE
    await f.controller.open({ view: 'inbox', anchor: origin, onBack: () => { returned++; } }); await f.controller.open({ view: 'inbox' }); f.click('← Member hub'); await settle(); assert.equal(returned, 1); assert.equal(f.controller.getState().view, 'account'); // CHANGE
}); // CHANGE

test('regular members enter grouped Messages, expand and return without losing draft or editor state', async t => { // NEW
    const f = fixture(t); await settle(); f.anchor.click(); await settle();
    assert.ok(f.w.document.body.textContent.includes('Account & devices'));
    assert.ok(![...f.w.document.querySelectorAll('.trellis-member-hub button')].some(button => button.textContent === 'Manage access'));
    f.click('Messages'); await settle(); f.click('Willow Garden'); await settle(); f.click('Maya'); await settle();
    let composer = f.w.document.querySelector('.trellis-member-composer textarea'); composer.value = 'Keep this draft'; composer.dispatchEvent(new f.w.Event('input'));
    assert.equal(f.w.document.querySelector('.trellis-member-message-text script'), null);
    assert.equal(f.w.document.querySelector('.trellis-member-message-text a').href, 'https://example.com/garden');
    f.click('↗ Expand'); await settle(); assert.equal(f.w.document.querySelector('.trellis-member-composer textarea').value, 'Keep this draft');
    assert.ok(f.w.document.querySelector('.trellis-member-expanded'));
    const modal = f.w.document.querySelector('.trellis-member-expanded'); assert.equal(modal.getAttribute('role'), 'dialog'); assert.equal(modal.getAttribute('aria-modal'), 'true'); // NEW
    const send = [...modal.querySelectorAll('button')].find(button => button.textContent === 'Send'); send.focus(); send.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'Tab', bubbles: true })); assert.equal(f.w.document.activeElement, modal.querySelector('button')); // NEW
    f.click('↙ Compact'); await settle(); assert.equal(f.w.document.querySelector('.trellis-member-composer textarea').value, 'Keep this draft');
    assert.equal(f.w.document.getElementById('editor').value, 'Unsaved garden draft');
    assert.ok(f.calls.some(([name, args]) => name === 'read' && args.through === 3));
}); // NEW

/** A complete primary gesture catches click-through after a canceled pointer default. */ // CHANGE
function gesture(f, target) { target.dispatchEvent(new f.w.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 })); target.dispatchEvent(new f.w.MouseEvent('click', { bubbles: true, cancelable: true, button: 0, detail: 1 })); } // CHANGE

test('outside gestures close either mode without swallowing clean actions, owned help or inside drags', async t => { // CHANGE
    const f = fixture(t); await settle(); const outside = f.w.document.createElement('button'); f.w.document.body.append(outside); let actions = 0; outside.addEventListener('click', event => { actions++; outside.focus(); event.stopPropagation(); }); // CHANGE
    for (const expanded of [false, true]) { // CHANGE
        await f.controller.open({ view: 'inbox', anchor: f.anchor }); if (expanded) { f.click('↗ Expand'); await settle(); } // CHANGE
        const panel = f.w.document.querySelector('.trellis-member-hub'), guide = f.w.document.createElement('button'); f.w.document.body.append(guide); f.ui.editor = { graph: { __trellisQuickstart: { getCompanion: owner => owner === panel ? guide : null } } }; // CHANGE
        gesture(f, guide); assert.equal(f.controller.getState().visible, true); // CHANGE
        panel.dispatchEvent(new f.w.MouseEvent('pointerdown', { bubbles: true, button: 0 })); outside.dispatchEvent(new f.w.MouseEvent('click', { bubbles: true, button: 0, detail: 1 })); assert.equal(f.controller.getState().visible, true); // CHANGE
        outside.dispatchEvent(new f.w.MouseEvent('pointerdown', { bubbles: true, button: 2 })); assert.equal(f.controller.getState().visible, true); // CHANGE
        const before = actions; gesture(f, outside); assert.equal(f.controller.getState().visible, false); assert.equal(actions, before + 1); assert.equal(f.w.document.activeElement, outside); guide.remove(); // CHANGE
    } // CHANGE
    f.anchor.click(); await settle(); assert.equal(f.controller.getState().visible, true); gesture(f, f.anchor); await settle(); assert.equal(f.controller.getState().visible, false); f.anchor.click(); await settle(); assert.equal(f.controller.getState().visible, true); // CHANGE
}); // CHANGE

test('desktop photo drafts persist across composer instances, remove and discard, then send the stored revision', async t => {
    let saved = null, revision = 0;
    const photo = { dataUrl: 'data:image/jpeg;base64,AAAA', thumbnail: 'data:image/jpeg;base64,BBBB' };
    async function open() {
        const f = fixture(t);
        f.w.trellisMemberHub.messageDraft = async ({ change, expectedIdentityId }) => {
            assert.equal(expectedIdentityId, 'alex');
            if (!change) return saved;
            assert.equal(change.expected, saved?.revision ?? null);
            const photos = change.photos ?? saved?.photos ?? [];
            saved = change.text || photos.length ? { text: change.text, photos, revision: 'draft-' + ++revision } : null;
            return { revision: saved?.revision ?? null };
        };
        f.w.TrellisObservationPhotos = { normalize: async () => photo };
        await settle(); await ownConversation(f);
        return f;
    }
    async function add(f) {
        const picker = f.w.document.querySelector('.trellis-member-composer input[type=file]');
        Object.defineProperty(picker, 'files', { value: [{}], configurable: true });
        picker.dispatchEvent(new f.w.Event('change')); await settle();
    }
    const first = await open();
    await add(first);
    const kept = first.controller.hide(); decide(first, 'Keep draft'); assert.ok(await kept);
    assert.equal(saved.photos[0].dataUrl, photo.dataUrl);
    const second = await open();
    assert.equal(second.w.document.querySelector('.trellis-member-composer img').src, photo.thumbnail);
    second.click('Remove photo'); await settle(); assert.equal(saved, null);
    await add(second);
    const discard = second.controller.hide(); decide(second, 'Discard'); assert.ok(await discard);
    assert.equal(saved, null);
    const last = await open(); await add(last);
    type(last, composer(last), 'First'); type(last, composer(last), 'Last');
    let sent;
    last.w.trellisMemberHub.send = async args => { sent = args; saved = null; return { state: 'queued' }; };
    last.click('Send'); await settle();
    assert.equal(sent.text, 'Last'); assert.equal(sent.operationId, 'draft-' + revision);
    assert.equal(sent.photos[0].dataUrl, photo.dataUrl);
    assert.equal(composer(last).value, ''); assert.equal(last.w.document.querySelector('.trellis-member-composer img'), null);
});

test('message exit decisions protect both drafts, contain focus, and acknowledge only retained text', async t => { // CHANGE
    const f = fixture(t); await settle(); await ownConversation(f); type(f, composer(f), 'Unsent draft'); editRow(f, 'own-one'); await settle(); type(f, inline(f), 'Unfinished correction'); inline(f).focus(); inline(f).setSelectionRange(2, 6); // CHANGE
    const hiding = f.controller.hide(), prompt = f.w.document.querySelector('.trellis-member-exit-prompt'); assert.ok(prompt); assert.equal(f.w.document.activeElement.textContent, 'Continue editing'); assertButtonContract(prompt); // CHANGE
    assert.equal(await f.controller.open({ view: 'account' }), false); assert.equal(f.w.document.querySelectorAll('.trellis-member-exit-prompt').length, 1); // CHANGE
    const first = prompt.querySelector('button'), last = prompt.querySelector('button:last-child'); last.focus(); last.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })); assert.equal(f.w.document.activeElement, first); // CHANGE
    first.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true })); assert.equal(f.w.document.activeElement, last); // CHANGE
    decide(f, 'Continue editing'); assert.equal(await hiding, false); assert.equal(f.w.document.activeElement, inline(f)); assert.equal(inline(f).selectionStart, 2); assert.equal(inline(f).selectionEnd, 6); // CHANGE
    const kept = f.controller.hide(); decide(f, 'Keep draft'); assert.equal(await kept, true); assert.equal(f.calls.some(([name]) => ['send', 'edit'].includes(name)), false); // CHANGE
    await ownConversation(f); editRow(f, 'own-one'); await settle(); assert.equal(composer(f).value, 'Unsent draft'); assert.equal(inline(f).value, 'Unfinished correction'); assert.equal(await f.controller.hide(), true); assert.equal(f.w.document.querySelector('.trellis-member-exit-prompt'), null); // CHANGE
    await ownConversation(f); editRow(f, 'own-one'); await settle(); type(f, composer(f), 'Changed after retention'); const discarded = f.controller.hide(); decide(f, 'Discard'); assert.equal(await discarded, true); // CHANGE
    await ownConversation(f); editRow(f, 'own-one'); await settle(); assert.equal(composer(f).value, ''); assert.equal(inline(f).value, 'First message'); // CHANGE
}); // CHANGE

test('dirty outside gestures consume background actions and Escape returns to the existing draft', async t => { // CHANGE
    const f = fixture(t); await settle(); await ownConversation(f); type(f, composer(f), 'Stay here'); composer(f).focus(); const outside = f.w.document.createElement('button'); f.w.document.body.append(outside); let actions = 0; outside.addEventListener('click', () => actions++); // CHANGE
    gesture(f, outside); const prompt = f.w.document.querySelector('.trellis-member-exit-prompt'); assert.ok(prompt); assert.equal(actions, 0); gesture(f, outside); assert.equal(actions, 0); assert.equal(f.w.document.querySelectorAll('.trellis-member-exit-prompt').length, 1); // CHANGE
    prompt.querySelector('button').dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); assert.equal(f.w.document.querySelector('.trellis-member-exit-prompt'), null); assert.equal(f.w.document.activeElement, composer(f)); assert.equal(composer(f).value, 'Stay here'); // CHANGE
    gesture(f, outside); decide(f, 'Discard'); await settle(); assert.equal(f.controller.getState().visible, false); assert.equal(actions, 0); gesture(f, outside); assert.equal(actions, 1); // CHANGE
}); // CHANGE

test('programmatic navigation waits for a profile decision and Save exits only after successful persistence', async t => { // CHANGE
    const f = fixture(t, { profiles: true }); await settle(); await f.controller.open({ view: 'profile' }); await settle(); const field = f.w.document.querySelector('[data-profile-field=aboutMe]'); type(f, field, 'Save before navigation'); field.focus(); // CHANGE
    let navigation = f.controller.open({ view: 'inbox', anchor: f.anchor }); decide(f, 'Continue editing'); assert.equal(await navigation, false); assert.equal(f.controller.getState().view, 'profile'); assert.equal(f.w.document.querySelector('[data-profile-field=aboutMe]'), field); // CHANGE
    const save = f.w.trellisIdentity.saveProfile; f.w.trellisIdentity.saveProfile = async () => { throw Error('Profile storage unavailable'); }; navigation = f.controller.open({ view: 'inbox' }); decide(f, 'Save'); assert.equal(await navigation, false); assert.equal(field.value, 'Save before navigation'); assert.match(f.w.document.querySelector('.trellis-member-body').textContent, /Profile storage unavailable/); // CHANGE
    f.w.trellisIdentity.saveProfile = save; navigation = f.controller.open({ view: 'inbox' }); decide(f, 'Save'); assert.equal(await navigation, true); assert.equal(f.controller.getState().view, 'inbox'); assert.equal(f.calls.find(([kind]) => kind === 'profile')[1].profile.aboutMe, 'Save before navigation'); // CHANGE
    await f.controller.open({ view: 'profile' }); await settle(); assert.equal(f.w.document.querySelector('[data-profile-field=aboutMe]').value, 'Save before navigation'); assert.equal(await f.controller.hide(), true); // CHANGE
}); // CHANGE

test('invalid profile text is dirty and lock invalidates a pending save and its navigation', async t => { // CHANGE
    const f = fixture(t, { profiles: true }); await settle(); await f.controller.open({ view: 'profile' }); await settle(); const email = f.w.document.querySelector('[data-profile-field=email]'); type(f, email, 'invalid-email'); let hiding = f.controller.hide(); decide(f, 'Save'); assert.equal(await hiding, false); assert.equal(f.controller.getState().visible, true); assert.match(f.w.document.querySelector('.trellis-member-body').textContent, /valid contact email/); // CHANGE
    type(f, email, 'alex@example.test'); let finish; f.w.trellisIdentity.saveProfile = () => new Promise(resolve => { finish = resolve; }); hiding = f.controller.hide(); decide(f, 'Save'); await settle(); assert.equal([...f.w.document.querySelectorAll('.trellis-member-exit-prompt button')].every(button => button.disabled), true); assert.equal(await f.controller.hide(), false); // CHANGE
    f.identity(null); f.listeners.lock(); assert.equal(await hiding, false); finish({}); await settle(); assert.equal(f.w.document.querySelector('.trellis-member-hub'), null); // CHANGE
}); // CHANGE

test('an uncertain Send can be retained but cannot be discarded or retried with a different operation', async t => { // CHANGE
    const f = fixture(t); await settle(); await ownConversation(f); const attempts = []; f.w.trellisMemberHub.send = async args => { attempts.push(args); if (attempts.length === 1) throw Object.assign(Error('Uncertain outcome'), { code: 'MEMBER_OUTCOME_UNCERTAIN' }); return { state: 'queued' }; }; // CHANGE
    type(f, composer(f), 'Send once'); f.click('Send'); await settle(); const hiding = f.controller.hide(); const discard = [...f.w.document.querySelectorAll('.trellis-member-exit-prompt button')].find(button => button.textContent === 'Discard'); assert.equal(discard.disabled, true); decide(f, 'Keep draft'); assert.equal(await hiding, true); // CHANGE
    await ownConversation(f); assert.equal(composer(f).readOnly, true); f.click('Confirm send'); await settle(); assert.equal(attempts.length, 2); assert.equal(attempts[0].operationId, attempts[1].operationId); assert.equal(composer(f).value, ''); // CHANGE
}); // CHANGE

test('destroying a hub clears its decision and removes document interception', async t => { // CHANGE
    const f = fixture(t); await settle(); await ownConversation(f); type(f, composer(f), 'Private draft'); const hiding = f.controller.hide(); for (const destroy of f.ui.destroyFunctions) destroy(); assert.equal(await hiding, false); assert.equal(f.w.document.querySelector('.trellis-member-hub'), null); // CHANGE
    let actions = 0; const outside = f.w.document.createElement('button'); f.w.document.body.append(outside); outside.addEventListener('click', () => actions++); gesture(f, outside); assert.equal(actions, 1); assert.equal(await f.controller.open(), false); // CHANGE
}); // CHANGE

test('expanded Messages includes its owned guide in keyboard containment without losing the editor draft', async t => { // NEW
    const f = fixture(t); await settle(); await f.controller.open({ view: 'inbox' }); f.click('↗ Expand'); await settle(); // NEW
    const panel = f.w.document.querySelector('.trellis-member-expanded'), guide = f.w.document.createElement('section'); // NEW
    for (const label of ['Back', 'Next']) { const button = f.w.document.createElement('button'); button.textContent = label; guide.append(button); } f.w.document.body.append(guide); // NEW
    f.ui.editor = { graph: { __trellisQuickstart: { getCompanion: owner => owner === panel ? guide : null } } }; // NEW
    const first = panel.querySelector('button'), last = guide.lastElementChild; last.focus(); last.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })); assert.equal(f.w.document.activeElement, first); // NEW
    first.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true })); assert.equal(f.w.document.activeElement, last); // NEW
    assert.equal(f.w.document.getElementById('editor').value, 'Unsaved garden draft'); assert.equal(panel.dataset.quickstartSection, 'messages'); // NEW
}); // NEW

test('Member hub actions and dynamically rebuilt messaging controls follow the semantic contract', async t => { // CHANGE
    const f = fixture(t), variant = label => [...f.w.document.querySelectorAll('.trellis-member-hub button')].find(button => (button.querySelector('.trellis-member-action-label')?.textContent || button.firstChild?.nodeValue)?.trim() === label)?.dataset.trellisButtonVariant; // CHANGE: badges are separate from the action label.
    await settle(); await f.controller.open(); assertButtonContract(f.w.document.querySelector('.trellis-member-hub')); // CHANGE
    assert.equal(variant('Messages'), 'open'); assert.equal(variant('Sign out'), 'close'); assert.equal(variant('×'), 'close'); // CHANGE
    f.click('Messages'); await settle(); f.click('Willow Garden'); await settle(); assertButtonContract(f.w.document.querySelector('.trellis-member-hub')); // CHANGE
    f.click('New private conversation'); await settle(); assert.equal(variant('Open conversation'), 'add'); assert.equal(variant('Cancel'), 'close'); assertButtonContract(f.w.document.querySelector('.trellis-member-hub')); // CHANGE
    f.click('Cancel'); await settle(); // CHANGE
    const conversation = f.w.trellisMemberHub.conversation; f.w.trellisMemberHub.conversation = async input => { const page = await conversation(input); page.messages[0].author = 'alex'; return page; }; // CHANGE
    f.click('Maya'); await settle(); assert.equal(variant('Send'), 'add'); assert.equal(variant('Delete'), 'danger'); assert.equal(variant('Edit'), 'neutral'); assertButtonContract(f.w.document.querySelector('.trellis-member-hub')); // CHANGE
    f.click('Edit'); await settle(); assert.equal(variant('Save edit'), 'add'); assert.equal(variant('Cancel edit'), 'close'); assertButtonContract(f.w.document.querySelector('.trellis-member-hub')); // CHANGE
}); // CHANGE

test('an uncertain Send retries its original operation instead of creating a duplicate', async t => { // NEW
    const f = fixture(t); await settle(); await f.controller.open({ view: 'conversation', groupKey: 'garden-key', conversationId: 'conversation', participants: ['alex', 'maya'] });
    const sent = []; f.w.trellisMemberHub.send = async args => { sent.push(args); if (sent.length === 1) throw Object.assign(Error('Confirmation unavailable'), { code: 'MEMBER_OUTCOME_UNCERTAIN' }); return { state: 'queued' }; };
    const composer = f.w.document.querySelector('.trellis-member-composer textarea'); composer.value = 'Send exactly once'; composer.dispatchEvent(new f.w.Event('input'));
    f.click('Send'); await settle(); assert.equal(composer.readOnly, true);
    f.click('Confirm send'); await settle(); assert.equal(sent.length, 2); assert.equal(sent[0].operationId, sent[1].operationId); assert.equal(f.w.document.querySelector('.trellis-member-composer textarea').value, '');
}); // NEW

test('identity lock clears drafts and detached asynchronous work cannot reopen the old conversation', async t => { // NEW
    const f = fixture(t); await settle(); await f.controller.open({ view: 'conversation', groupKey: 'garden-key', conversationId: 'conversation', participants: ['alex', 'maya'] }); await settle();
    const input = f.w.document.querySelector('.trellis-member-composer textarea'); input.value = 'Private unfinished text'; input.dispatchEvent(new f.w.Event('input'));
    f.identity(null); f.listeners.lock(); assert.equal(f.w.document.querySelector('.trellis-member-hub'), null);
    f.listeners.status(); await new Promise(resolve => setTimeout(resolve, 200)); assert.equal(f.w.document.querySelector('.trellis-member-hub'), null);
    f.identity({ identityId: 'alex', username: 'Alex', generation: 2 }); await f.listeners.identity();
    await f.controller.open({ view: 'conversation', groupKey: 'garden-key', conversationId: 'conversation', participants: ['alex', 'maya'] });
    assert.equal(f.w.document.querySelector('.trellis-member-composer textarea').value, '');
}); // NEW

/** Mutable fixture content exercises confirmed saves and production refresh merging. */ // CHANGE
async function ownConversation(f) {
    const original = f.w.trellisMemberHub.conversation;
    const rows = [
        { id: 'own-one', ordinal: 1, author: 'alex', authorName: 'Alex', text: 'First message', acceptedAt: Date.now() - 10000, editUntil: Date.now() + 240000, version: 1 },
        { id: 'own-two', ordinal: 2, author: 'alex', authorName: 'Alex', text: 'Second message', acceptedAt: Date.now() - 9000, editUntil: Date.now() + 241000, version: 2 }
    ];
    f.w.trellisMemberHub.conversation = async input => ({ ...await original(input), messages: rows.map(row => ({ ...row })) });
    await f.controller.open({ view: 'conversation', groupKey: 'garden-key', conversationId: 'conversation', participants: ['alex', 'maya'] });
    return rows;
} // CHANGE
const inline = f => f.w.document.querySelector('.trellis-member-inline-editor textarea'); // CHANGE
const composer = f => f.w.document.querySelector('.trellis-member-composer textarea'); // CHANGE
function type(f, input, text) { input.value = text; input.dispatchEvent(new f.w.Event('input')); } // CHANGE
function editRow(f, id) { f.w.document.querySelector('[data-message-id="' + id + '"] .trellis-member-edit-button').click(); } // CHANGE
function decide(f, label) { const control = [...f.w.document.querySelectorAll('.trellis-member-exit-prompt button')].find(button => button.textContent === label); assert.ok(control, 'missing exit choice: ' + label); control.click(); } // CHANGE

test('inline controls replace message actions while composer and edit drafts stay independent', async t => {
    const f = fixture(t); await settle(); await ownConversation(f);
    type(f, composer(f), 'New message draft'); editRow(f, 'own-one'); await settle();
    const row = inline(f).closest('article'); assert.equal(row.dataset.messageId, 'own-one');
    assert.deepEqual([...row.querySelectorAll('button')].map(button => button.textContent), ['Save edit', 'Cancel edit']);
    assert.equal(f.w.document.activeElement, inline(f)); assert.equal(composer(f).value, 'New message draft');
    type(f, inline(f), 'First edit draft'); editRow(f, 'own-two'); decide(f, 'Keep draft'); await settle(); // CHANGE
    assert.equal(inline(f).value, 'Second message'); assert.equal(f.calls.filter(([name]) => name === 'end').length, 1);
    editRow(f, 'own-one'); await settle(); assert.equal(inline(f).value, 'First edit draft');
    f.click('Cancel edit'); await settle(); assert.equal(inline(f), null);
    assert.equal(f.w.document.activeElement, f.w.document.querySelector('[data-message-id="own-one"] .trellis-member-edit-button'));
    editRow(f, 'own-one'); await settle(); assert.equal(inline(f).value, 'First edit draft'); // CHANGE: leaving an acknowledged draft does not silently discard its retained copy.
    type(f, inline(f), 'Discard with Escape'); inline(f).dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); decide(f, 'Discard'); await settle(); // CHANGE
    editRow(f, 'own-one'); await settle(); assert.equal(inline(f).value, 'First message'); assert.equal(composer(f).value, 'New message draft');
}); // CHANGE

test('refresh, expansion and sending preserve inline text, selection and the active lease', async t => {
    const f = fixture(t); await settle(); await ownConversation(f); editRow(f, 'own-one'); await settle();
    type(f, inline(f), 'Keep this edit'); inline(f).focus(); inline(f).setSelectionRange(2, 7);
    f.listeners.status(); await new Promise(resolve => setTimeout(resolve, 220));
    assert.equal(inline(f).value, 'Keep this edit'); assert.equal(f.w.document.activeElement, inline(f)); assert.equal(inline(f).selectionStart, 2); assert.equal(inline(f).selectionEnd, 7);
    f.click('\u2197 Expand'); await settle(); assert.equal(inline(f).selectionStart, 2); assert.equal(f.w.document.activeElement, inline(f));
    type(f, composer(f), 'Send independently'); f.click('Send'); await settle();
    assert.equal(inline(f).value, 'Keep this edit'); assert.equal(composer(f).value, ''); assert.equal(f.calls.filter(([name]) => name === 'end').length, 0);
    f.click('\u2199 Compact'); await settle(); assert.equal(inline(f).value, 'Keep this edit');
    const hiding = f.controller.hide(); decide(f, 'Keep draft'); await hiding; assert.equal(f.calls.filter(([name]) => name === 'end').length, 1); // CHANGE
}); // CHANGE

test('save waits for acceptance, prevents duplicates, validates whitespace and supports keyboard submission', async t => {
    const f = fixture(t); await settle(); const rows = await ownConversation(f); editRow(f, 'own-one'); await settle();
    type(f, inline(f), '   '); f.click('Save edit'); await settle(); assert.equal(f.calls.filter(([name]) => name === 'edit').length, 0); assert.ok(inline(f));
    let accept; f.w.trellisMemberHub.edit = args => new Promise(resolve => { f.calls.push(['edit', args]); accept = () => { rows[0].text = args.text; rows[0].version = 4; rows[0].edited = true; resolve({ state: 'accepted' }); }; });
    type(f, inline(f), 'Corrected inline'); inline(f).dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); assert.equal(accept, undefined);
    inline(f).dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true })); await settle();
    assert.ok(inline(f)); assert.equal(inline(f).readOnly, true);
    assert.equal([...inline(f).closest('form').querySelectorAll('button')].every(button => button.disabled), true);
    f.w.document.querySelector('.trellis-member-inline-editor').dispatchEvent(new f.w.Event('submit', { bubbles: true, cancelable: true })); await settle(); assert.equal(f.calls.filter(([name]) => name === 'edit').length, 1);
    accept(); await settle(); assert.equal(inline(f), null); assert.equal(f.w.document.querySelector('[data-message-id="own-one"] .trellis-member-message-text').textContent, 'Corrected inline');
}); // CHANGE

test('uncertain inline saves retry the original operation and explicit rejection preserves editable text', async t => {
    const f = fixture(t); await settle(); await ownConversation(f); editRow(f, 'own-one'); await settle();
    const attempts = []; f.w.trellisMemberHub.edit = async args => { attempts.push(args); if (attempts.length === 1) throw Object.assign(Error('Confirmation unavailable'), { code: 'MEMBER_OUTCOME_UNCERTAIN' }); return { state: 'accepted' }; };
    type(f, inline(f), 'Exactly one edit'); f.click('Save edit'); await settle(); assert.equal(inline(f).readOnly, true); assert.ok(inline(f).closest('form').textContent.includes('Confirm edit'));
    f.click('Confirm edit'); await settle(); assert.equal(attempts[0].operationId, attempts[1].operationId); assert.equal(attempts[0].sessionId, attempts[1].sessionId);
    editRow(f, 'own-one'); await settle(); f.w.trellisMemberHub.edit = async () => { throw Object.assign(Error('Message changed'), { code: 'MEMBER_MESSAGE_REJECTED' }); };
    type(f, inline(f), 'Keep rejected draft'); f.click('Save edit'); await settle(); assert.equal(inline(f).value, 'Keep rejected draft'); assert.equal(inline(f).readOnly, false); f.click('Cancel edit'); decide(f, 'Discard'); await settle(); assert.equal(inline(f), null); // CHANGE
}); // CHANGE

test('delayed acquisition cannot reopen a hidden editor and locks erase inline drafts', async t => {
    const f = fixture(t); await settle(); await ownConversation(f); let grant;
    f.w.trellisMemberHub.beginEdit = () => new Promise(resolve => { grant = resolve; }); editRow(f, 'own-one'); await settle(); assert.equal(inline(f), null);
    f.controller.hide(); grant({ sessionId: 'late-lease', remainingMs: 240000, expiresAt: Date.now() + 30000 }); await settle(); assert.equal(inline(f), null); assert.equal(f.calls.at(-1)[0], 'end');
    f.w.trellisMemberHub.beginEdit = async () => ({ sessionId: 'fresh-lease', remainingMs: 240000, expiresAt: Date.now() + 30000 }); await ownConversation(f); editRow(f, 'own-one'); await settle(); type(f, inline(f), 'Private inline draft');
    f.identity(null); f.listeners.lock(); assert.equal(f.w.document.querySelector('.trellis-member-hub'), null);
    f.identity({ identityId: 'alex', username: 'Alex', generation: 2 }); await f.listeners.identity(); await ownConversation(f); editRow(f, 'own-one'); await settle(); assert.equal(inline(f).value, 'First message');
}); // CHANGE


test('renewal preserves typing and lease loss requires a fresh confirmed pause before saving', async t => {
    const f = fixture(t); await settle(); await ownConversation(f);
    let clock = Date.now(), heartbeat; f.w.Date.now = () => clock;
    const nativeTimeout = f.w.setTimeout.bind(f.w); f.w.setTimeout = (callback, ms) => ms === 5000 ? (heartbeat = callback, 999999) : nativeTimeout(callback, ms);
    f.w.trellisMemberHub.beginEdit = async args => { f.calls.push(['begin', args]); return { state: 'accepted', sessionId: args.operationId, remainingMs: 100000, expiresAt: clock + 30000 }; };
    f.w.trellisMemberHub.renewEdit = async args => { f.calls.push(['renew', args]); return { state: 'accepted', expiresAt: clock + 30000 }; };
    editRow(f, 'own-one'); await settle(); type(f, inline(f), 'Typing during renewal'); inline(f).setSelectionRange(3, 6);
    clock += 5000; await heartbeat(); assert.equal(inline(f).value, 'Typing during renewal'); assert.equal(inline(f).selectionStart, 3); assert.equal(f.calls.filter(([name]) => name === 'renew').length, 1);
    f.w.trellisMemberHub.renewEdit = async () => { throw Object.assign(Error('Disconnected'), { code: 'MEMBER_OFFLINE' }); };
    clock += 30000; await heartbeat(); assert.equal(inline(f).value, 'Typing during renewal');
    f.click('Save edit'); await settle(); assert.equal(f.calls.filter(([name]) => name === 'begin').length, 2); assert.equal(f.calls.filter(([name]) => name === 'edit').length, 1);
}); // CHANGE

test('revisiting an uncertain edit confirms its original version and session without another acquisition', async t => {
    const f = fixture(t); await settle(); const rows = await ownConversation(f); editRow(f, 'own-one'); await settle();
    const attempts = []; f.w.trellisMemberHub.edit = async args => { attempts.push(args); if (attempts.length === 1) throw Object.assign(Error('Uncertain'), { code: 'MEMBER_OUTCOME_UNCERTAIN' }); return { state: 'accepted' }; };
    type(f, inline(f), 'Original immutable correction'); f.click('Save edit'); await settle();
    rows[0].version = 4; rows[0].text = 'Original immutable correction'; const hiding = f.controller.hide(); decide(f, 'Keep draft'); await hiding; await ownConversation(f); // CHANGE
    editRow(f, 'own-one'); await settle(); assert.equal(f.calls.filter(([name]) => name === 'begin').length, 1); f.click('Confirm edit'); await settle();
    assert.equal(attempts[0].operationId, attempts[1].operationId); assert.equal(attempts[0].expectedVersion, attempts[1].expectedVersion); assert.equal(attempts[0].sessionId, attempts[1].sessionId);
}); // CHANGE


test('My profile retains drafts on status updates, retries saves and confirms discard on Back or Close', async t => { // CHANGE
    const f = fixture(t, { profiles: true }); await settle(); await f.controller.open(); f.click('My profile'); await settle(); const field = f.w.document.querySelector('[data-profile-field=aboutMe]'); assert.ok(field); field.value = 'Unsaved introduction'; // NEW
    f.listeners.status(); await f.listeners.identity(); await new Promise(resolve => setTimeout(resolve, 220)); assert.equal(f.w.document.querySelector('[data-profile-field=aboutMe]'), field); assert.equal(field.value, 'Unsaved introduction'); // NEW
    const save = f.w.trellisIdentity.saveProfile; f.w.trellisIdentity.saveProfile = async () => { throw Error('Injected profile failure'); }; f.click('Save profile'); await settle(); assert.match(f.w.document.querySelector('.trellis-member-body').textContent, /Injected profile failure/); assert.equal(field.value, 'Unsaved introduction'); // NEW
    f.w.trellisIdentity.saveProfile = save; f.click('Save profile'); await settle(); assert.equal(f.calls.filter(([kind]) => kind === 'profile').length, 1); assert.equal(f.calls.find(([kind]) => kind === 'profile')[1].profile.aboutMe, 'Unsaved introduction'); // NEW
    field.value = 'Discard on back'; f.click('← Member hub'); assert.equal(field.isConnected, true); decide(f, 'Discard'); await settle(); assert.equal(field.isConnected, false); f.click('My profile'); await settle(); assert.equal(f.w.document.querySelector('[data-profile-field=aboutMe]').value, 'Unsaved introduction'); // CHANGE
    f.w.document.querySelector('[data-profile-field=aboutMe]').value = 'Discard on close'; f.w.document.querySelector('.trellis-member-close').click(); decide(f, 'Discard'); await settle(); await f.controller.open({ view: 'profile' }); await settle(); assert.equal(f.w.document.querySelector('[data-profile-field=aboutMe]').value, 'Unsaved introduction'); assert.equal(f.w.document.getElementById('editor').value, 'Unsaved garden draft'); // CHANGE
}); // NEW
