/** Background setup status cannot replace focused controls or display another identity's approvals. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { JSDOM } = require('jsdom'); // NEW
const tick = () => new Promise(resolve => setImmediate(resolve)); // NEW
function fixture(t) { // NEW
    const dom = new JSDOM('<body><section id="host"></section></body>', { runScripts: 'outside-only', url: 'https://local.example' }), w = dom.window; t.after(() => dom.window.close()); // NEW
    let session = { identityId: 'alice', generation: 1 }; const status = new Set(), locked = new Set(), timers = new Map(); let nextTimer = 0; // NEW
    w.trellisIdentity = { getSession: async () => session, onStatus: fn => { status.add(fn); return () => status.delete(fn); }, onLocked: fn => { locked.add(fn); return () => locked.delete(fn); } }; // NEW
    w.setTimeout = fn => { const id = ++nextTimer; timers.set(id, fn); return id; }; w.clearTimeout = id => timers.delete(id); // NEW
    w.HTMLDialogElement.prototype.showModal = function() { this.open = true; }; w.HTMLDialogElement.prototype.close = function() { this.open = false; this.dispatchEvent(new w.Event('close')); }; // NEW
    w.Trellis = { ui: { applyButtonStyle(control, variant) { control.dataset.variant = variant; } } }; // NEW
    for (const name of ['trellis-connections.js', 'trellis-invitations.js']) w.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js', name), 'utf8')); // NEW
    return { w, host: w.document.getElementById('host'), timers, async change(value) { session = value; for (const fn of value ? status : locked) fn(); await tick(); await tick(); }, listenerCount: () => status.size + locked.size }; // NEW
} // NEW
test('unchanged connection polls retain focus and link selection; identity changes erase the old request', async t => { // NEW
    const f = fixture(t), progress = { id: 'pair', role: 'author', phase: 'waiting', link: 'https://connections.example/connect#secret' }; // NEW
    f.w.trellisConnections = { resume: async () => progress, poll: async () => structuredClone(progress) }; const dispose = f.w.TrellisConnections.mount(f.host); await tick(); await tick(); // NEW
    const input = f.host.querySelector('input'); input.focus(); input.setSelectionRange(5, 12); const poll = [...f.timers.values()][0]; await poll(); // NEW
    assert.equal(f.host.querySelector('input'), input); assert.equal(f.w.document.activeElement, input); assert.equal(input.selectionStart, 5); // NEW
    await f.change({ identityId: 'bob', generation: 2 }); assert.equal(f.host.querySelector('input'), null); assert.doesNotMatch(f.host.textContent, /secret/); assert.match(f.host.textContent, /identity changed/); assert.equal(f.listenerCount(), 0); dispose(); // NEW
}); // NEW
test('an invitation inbox response arriving after logout cannot resurrect identity-owned approvals', async t => { // NEW
    const f = fixture(t); let resolve; f.w.trellisInvitations = { list: () => new Promise(done => { resolve = done; }) }; // NEW
    const loading = f.w.TrellisInvitations.inbox({}); await tick(); await f.change(null); resolve({ exchanges: [{ id: 'private', role: 'owner', label: 'Alice private project', requests: [] }] }); await loading; // NEW
    assert.equal(f.w.document.querySelector('dialog'), null); assert.doesNotMatch(f.w.document.body.textContent, /Alice private project/); assert.equal(f.listenerCount(), 0); // NEW
}); // NEW
test('native links stay queued while an existing confirmation owns the editor', async t => { // NEW
    const f = fixture(t), opened = []; let reads = 0; const ui = { dialog: {}, handleError(error) { throw error; } }; // NEW
    f.w.trellisConnections = { onLink() {}, takeLink: async () => { reads++; return reads === 1 ? 'https://connections.example/connect#pending' : null; } }; f.w.trellisInvitations = { classify: async () => ({ kind: 'community-invitation' }) }; f.w.TrellisInvitations = { ...f.w.TrellisInvitations, open: async (_ui, link) => opened.push(link) }; // CHANGE
    f.w.TrellisConnections.install(ui); await tick(); assert.equal(reads, 0); assert.equal(opened.length, 0); ui.dialog = null; await [...f.timers.values()][0](); await tick(); await tick(); assert.equal(reads, 1); assert.deepEqual(opened, ['https://connections.example/connect#pending']); // NEW
}); // NEW

test('author connection setup needs no roster email and cancellation stops its polling and identity listeners', async t => { // NEW
    const f = fixture(t), calls = [], link = 'https://connections.example/connect#author'; // NEW
    f.w.trellisConnections = { resume: async input => { calls.push(['resume', input.role]); return null; }, begin: async input => { calls.push(['begin', input.role]); return { id: 'pair', role: 'author', phase: 'waiting', link }; }, cancel: async input => calls.push(['cancel', input.id]) }; // NEW
    f.w.TrellisConnections.mount(f.host, { role: 'author' }); await tick(); await tick(); // NEW
    assert.deepEqual(calls, [['resume', 'author'], ['begin', 'author']]); assert.equal(f.host.querySelector('input').value, link); // NEW
    [...f.host.querySelectorAll('button')].find(button => button.textContent === 'Cancel connection').click(); await tick(); await tick(); // NEW
    assert.deepEqual(calls.at(-1), ['cancel', 'pair']); assert.equal(f.timers.size, 0); assert.equal(f.listenerCount(), 0); assert.equal(f.host.querySelector('input'), null); // NEW
}); // NEW

test('real invitation approval controls retain focus and scroll across unchanged and changed inbox polls', async t => { // NEW
    const f = fixture(t), approved = [], request = id => ({ id, name: id, identityId: 'recipient', genesisHash: 'root', device: 'computer', state: 'waiting' }); // NEW
    let exchange = { id: 'exchange', kind: 'project-invitation', role: 'owner', label: 'Project', requests: [request('one')] }; // NEW
    f.w.trellisInvitations = { list: async () => ({ exchanges: [exchange] }), approve: async input => { approved.push({ ...input }); exchange = { ...exchange, requests: [] }; } }; // NEW
    await f.w.TrellisInvitations.inbox({}); await tick(); const panel = f.w.document.querySelector('dialog'), first = panel.querySelector('[data-invitation-request="one"] button'); // NEW
    first.focus(); panel.scrollTop = 41; let [id, poll] = [...f.timers].at(-1); f.timers.delete(id); await poll(); // NEW
    assert.equal(panel.querySelector('[data-invitation-request="one"] button'), first); assert.equal(f.w.document.activeElement, first); assert.equal(panel.scrollTop, 41); // NEW
    exchange = { ...exchange, requests: [request('one'), request('two')] }; [id, poll] = [...f.timers].at(-1); f.timers.delete(id); await poll(); // NEW
    const replacement = panel.querySelector('[data-invitation-request="one"] button'); assert.notEqual(replacement, first); assert.equal(f.w.document.activeElement, replacement); assert.equal(panel.scrollTop, 41); // NEW
    replacement.click(); assert.equal(replacement.disabled, true); await tick(); await tick(); assert.deepEqual(approved, [{ id: 'exchange', requestId: 'one' }]); // NEW
    panel.close(); assert.equal(f.timers.size, 0); assert.equal(f.listenerCount(), 0); // NEW
}); // NEW

test('real invitation progress cannot open a pending project and delegates only after a ready join exists', async t => { // NEW
    const f = fixture(t), opened = [], ui = { currentFile: { title: 'Keep current project' } }, original = ui.currentFile; // NEW
    let progress = { id: 'exchange', label: 'Project', phase: 'approved', joinId: 'join' }; // NEW
    f.w.trellisInvitations = { poll: async () => progress }; f.w.TrellisGardenHome = { finishInvitation: async (editor, id) => opened.push([editor, id]) }; // NEW
    f.w.TrellisInvitations.progress(ui, progress); await tick(); await tick(); // NEW
    const openButton = () => [...f.w.document.querySelectorAll('button')].find(button => button.textContent === 'Open project'); // NEW
    assert.equal(openButton(), undefined); assert.deepEqual(opened, []); assert.equal(ui.currentFile, original); // NEW
    progress = { ...progress, phase: 'ready', joinId: '' }; let [id, poll] = [...f.timers].at(-1); f.timers.delete(id); await poll(); assert.equal(openButton(), undefined); // NEW
    progress = { ...progress, joinId: 'join' }; [id, poll] = [...f.timers].at(-1); f.timers.delete(id); await poll(); // NEW
    openButton().click(); await tick(); assert.deepEqual(opened, [[ui, 'join']]); assert.equal(ui.currentFile, original); assert.equal(f.w.document.querySelector('dialog'), null); // NEW
    assert.equal(f.timers.size, 0); assert.equal(f.listenerCount(), 0); // NEW
}); // NEW

for (const kind of ['invitation', 'connection']) { // NEW
    for (const clipboard of ['absent', 'rejected', 'available']) test(kind + ' link copy handles ' + clipboard + ' clipboard access without losing the complete link', async t => { // NEW
        const f = fixture(t), copied = [], link = 'https://connections.example/connect#complete-link'; // NEW
        f.w.document.execCommand = () => false; // NEW
        if (clipboard !== 'absent') Object.defineProperty(f.w.navigator, 'clipboard', { value: { async writeText(value) { if (clipboard === 'rejected') throw new Error('Permission denied'); copied.push(value); } } }); // NEW
        if (kind === 'invitation') f.w.TrellisInvitations.showLink({ link }, f.host); // NEW
        else { f.w.trellisConnections = { resume: async () => ({ id: 'pair', role: 'author', phase: 'waiting', link }) }; f.w.TrellisConnections.mount(f.host); await tick(); await tick(); } // NEW
        [...f.host.querySelectorAll('button')].find(button => button.textContent.startsWith('Copy ')).click(); await tick(); await tick(); // NEW
        const input = f.host.querySelector('input'); assert.equal(input.readOnly, true); assert.equal(input.value, link); // NEW
        if (clipboard === 'available') { assert.deepEqual(copied, [link]); assert.match(f.host.textContent, /link copied/); } // NEW
        else { // NEW
            assert.equal(f.w.document.activeElement, input); assert.equal(input.selectionStart, 0); assert.equal(input.selectionEnd, link.length); assert.match(f.host.textContent, /complete link is selected/); // NEW
            const copy = new f.w.KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true }); input.dispatchEvent(copy); assert.equal(copy.defaultPrevented, false, 'manual copy must retain the browser shortcut'); // NEW
        } // NEW
    }); // NEW

    test(kind + ' clipboard failure after identity changes cannot restore an obsolete private link', async t => { // NEW
        const f = fixture(t), link = 'https://connections.example/connect#private'; let reject; // NEW
        Object.defineProperty(f.w.navigator, 'clipboard', { value: { writeText: () => new Promise((_resolve, fail) => { reject = fail; }) } }); // NEW
        if (kind === 'invitation') { // NEW: mount the actual identity-owned share-link dialog through its inbox action.
            f.w.trellisInvitations = { list: async () => ({ exchanges: [{ id: 'exchange', role: 'owner', label: 'Project', requests: [], link }] }), describe: async () => ({ link }) }; // NEW
            await f.w.TrellisInvitations.inbox({}); [...f.w.document.querySelectorAll('button')].find(button => button.textContent === 'Show invitation link').click(); await tick(); await tick(); // NEW
        } else { f.w.trellisConnections = { resume: async () => ({ id: 'pair', role: 'author', phase: 'waiting', link }) }; f.w.TrellisConnections.mount(f.host); await tick(); await tick(); } // NEW
        [...f.w.document.querySelectorAll('button')].find(button => button.textContent.startsWith('Copy ')).click(); await tick(); // NEW
        await f.change(null); reject(new Error('Permission denied')); await tick(); await tick(); // NEW
        assert.equal(f.w.document.querySelector('input'), null); assert.doesNotMatch(f.w.document.body.textContent, /#private|complete link is selected/); // NEW
    }); // NEW
} // NEW
test('community profiles require review, honour private admission, and close on an identity change', async t => {
    const { w, change, timers } = fixture(t);
    const link = 'https://mysterylawns.org/communities/orchard';
    const button = label => [...w.document.querySelectorAll('button')].find(node => node.textContent === label);
    const profile = { id: 'directory-test', kind: 'community-directory', label: 'Orchard', username: 'Alice', admission: 'request', city: 'Victoria', description: '<img src=x>' };
    let sent = 0;
    w.TrellisIdentityGate = { ensure: async () => {} };
    w.trellisInvitations = {
        reviewCommunity: async () => ({ ...profile }),
        joinCommunity: async input => {
            assert.equal(input.link, link);
            sent++;
            return { ...profile, phase: 'pending' };
        }
    };
    w.TrellisInvitations.pasteCommunity({});
    w.document.querySelector('input').value = link;
    button('Review community').click();
    await tick();
    assert.equal(sent, 0);
    assert.match(w.document.querySelector('dialog').textContent, /Alice/);
    assert.equal(w.document.querySelector('img'), null);
    button('Send request').click();
    await tick();
    assert.equal(sent, 1);
    assert.match(w.document.querySelector('dialog').textContent, /Waiting for community approval/);
    button('Close').click();
    for (const admission of ['invitation', 'approval']) {
        profile.admission = admission;
        await w.TrellisInvitations.open({}, link);
        assert.match(w.document.querySelector('dialog').textContent, /private invitation/);
        assert.equal(button('Send request') || button('Join community'), undefined);
        button('Close').click();
    }
    profile.admission = 'open';
    profile.phase = 'joined';
    await w.TrellisInvitations.open({}, link);
    assert.match(w.document.querySelector('dialog').textContent, /Community joined/);
    assert.equal(timers.size, 0);
    let viewed = false;
    w.TrellisGardenHome = { showCommunities() { viewed = true; } };
    button('View my communities').click();
    assert.ok(viewed);
    delete profile.phase;
    await w.TrellisInvitations.open({}, 'trellis://community/orchard');
    assert.ok(button('Join community'));
    await change({ identityId: 'bob', generation: 2 });
    assert.equal(w.document.querySelector('dialog'), null);
    assert.equal(sent, 1);
});
