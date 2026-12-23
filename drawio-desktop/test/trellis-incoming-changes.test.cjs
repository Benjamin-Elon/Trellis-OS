/** Exercise review captions against the shipped graph and inert content policy. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'); // NEW
const { JSDOM, ResourceLoader } = require('jsdom'); // NEW
const webapp = path.join(__dirname, '../drawio/src/main/webapp'); // NEW

function fixture(t, entries, overrides = {}) { // CHANGE
    const requests = []; // NEW
    class Resources extends ResourceLoader { fetch(url) { requests.push(url); return null; } } // NEW
    const dom = new JSDOM('<!doctype html><body><div id="graph" style="position:relative"></div></body>', { url: 'https://fixture.test/', runScripts: 'outside-only', resources: new Resources(), pretendToBeVisual: true }); // NEW
    const w = dom.window; w.mxLoadResources = false; w.mxLoadStylesheets = false; w.HTMLCanvasElement.prototype.getContext = () => null; // NEW
    for (const name of ['mxgraph/mxClient.js', 'js/trellis-content-policy.js', 'js/trellis-incoming-changes.js']) w.eval(fs.readFileSync(path.join(webapp, name), 'utf8')); // NEW
    const graph = new w.mxGraph(w.document.getElementById('graph')), undo = new w.mxUndoManager(); // NEW
    graph.isSpecialColor = () => false; // NEW: the editor's color hook is unnecessary for the fixture's ordinary graph styles.
    graph.model.addListener(w.mxEvent.UNDO, (_sender, event) => undo.undoableEditHappened(event.getProperty('edit'))); // NEW
    for (const entry of entries.filter(entry => entry.operation !== 'added')) graph.insertVertex(null, JSON.parse(entry.key)[1], 'Displayed value', 10, 40, 100, 40); // NEW
    undo.clear(); // NEW
    const ui = { editor: { graph, addListener() {} }, getCurrentFile: () => current }, current = { modified: false, isModified() { return this.modified; } }, statuses = []; // NEW
    const groups = [{ id: 'related', keys: entries.map(entry => entry.key), targets: entries.map(entry => entry.key), authors: ['Barney'], objects: entries }]; // NEW
    const review = { groups, token: 'review', details: entries.map(entry => ({ key: entry.key, fields: [{ name: 'label', before: 'Original', after: entry.presentation.label }] })) }; // NEW
    const incoming = w.TrellisIncomingChanges.create(ui, { coordinate: async () => review, status: message => statuses.push(message), ...overrides }); // CHANGE
    incoming.setGroups(groups); // NEW
    t.after(() => { incoming.reset(); graph.destroy(); w.close(); }); // NEW
    return { w, graph, undo, current, incoming, groups, review, statuses, requests, xml: () => w.mxUtils.getXml(new w.mxCodec().encode(graph.model)) }; // CHANGE
} // NEW

function object(id, label, html = true, operation = 'modified') { // NEW
    return { key: JSON.stringify(['', id]), parent: '1', label: label || id, operation, presentation: { label, html, fallback: 'Unnamed shape (' + id + ')' } }; // NEW
} // NEW

test('switching review groups scopes the comparison and decision without selecting on the canvas', async t => {
    const entries = [object('a', 'Alpha', false), object('b', 'Beta', false)];
    const h = fixture(t, entries), baseline = h.xml(), doc = h.w.document;
    h.review.groups = entries.map((item, i) => ({
        id:'group' + i, keys:[item.key], objects:[item], authors:['Jordan'], reviewIds:['review' + i],
        canKeep:true, canReject:!i, rejectionReason:i ? 'A later edit depends on this.' : ''
    }));
    await h.incoming.reviewAll();
    const fields = () => doc.querySelector('.incoming-group-fields');
    assert.match(fields().textContent, /Alpha/);
    doc.querySelectorAll('.incoming-group-list button')[1].click();
    assert.equal(doc.querySelector('.incoming-group-choice').selectedIndex, 1);
    assert.deepEqual([...fields().querySelectorAll('td')].map(cell => cell.textContent), ['Name', 'Original', 'Beta']);
    assert.doesNotMatch(fields().textContent, /Alpha/);
    assert.match(fields().textContent, /A later edit depends on this/);
    assert.ok([...fields().querySelectorAll('button')].find(b => b.textContent === 'Reject and revert').disabled);
    const choice = doc.querySelector('.incoming-group-choice');
    choice.selectedIndex = 0;
    choice.dispatchEvent(new h.w.Event('change'));
    assert.match(fields().textContent, /Alpha/);
    assert.equal(h.graph.getSelectionCount(), 0);
    assert.equal(h.xml(), baseline);
});

test('review shows readable compact captions, exact details, and accessible badges without diagram edits', async t => { // NEW
    const entries = [object('card', '<div>Barney</div><div>Project Admin</div>'), object('unicode', '<p>Jalapeño 🌱 &amp; soil</p><p>Team<br>North</p>'), object('literal', '  <b>literal</b>  2 < 3  ', false), object('empty', '  '), object('image', '<img src="https://invalid.test/photo.png">'), object('long', 'A very long readable name '.repeat(50))]; // NEW
    const h = fixture(t, entries), baseline = h.xml(); // NEW
    await h.incoming.reviewAll(); // NEW
    const buttons = [...h.w.document.querySelectorAll('[data-incoming-review-object]')]; // NEW
    assert.deepEqual(buttons.map(button => button.firstElementChild.textContent), ['Barney Project Admin', 'Jalapeño 🌱 & soil Team North', '<b>literal</b> 2 < 3', 'Unnamed shape (empty)', 'Unnamed shape (image)', entries[5].presentation.label.trim()]); // NEW
    for (const button of buttons) { // NEW
        assert.equal(button.title, button.getAttribute('aria-label')); assert.equal(button.lastElementChild.textContent, ' · modified'); // NEW
        assert.equal(button.firstElementChild.style.textOverflow, 'ellipsis'); assert.equal(button.lastElementChild.style.flexShrink, '0'); // NEW
        assert.equal(button.style.width, '100%'); assert.equal(button.querySelectorAll('img,div,b,script').length, 0); // NEW
    } // NEW
    assert.match(h.w.document.querySelector('pre').textContent, /After: <div>Barney<\/div><div>Project Admin<\/div>/); // NEW
    assert.equal(h.w.document.querySelector('[data-incoming-object]').getAttribute('aria-label'), 'Barney Project Admin: incoming modified; review related changes'); // NEW
    assert.equal(h.w.document.activeElement, buttons[0]); buttons[0].click(); // NEW
    assert.equal(h.graph.getSelectionCell().id, 'card'); // NEW
    assert.equal(h.xml(), baseline); assert.equal(h.current.isModified(), false); assert.equal(h.undo.canUndo(), false); // NEW
    assert.deepEqual(h.requests, []); // NEW
}); // NEW

test('formatted hostile content stays inert and unavailable added/deleted objects retain their captions', async t => { // NEW
    const hostile = '<div>Safe</div><script>window.captionExecuted=true</script><style>.leak{}</style><img src="https://invalid.test/leak" onerror="window.captionExecuted=true"><iframe src="https://invalid.test/frame"></iframe><b>label</b>'; // NEW
    const h = fixture(t, [object('added', hostile, true, 'added'), object('deleted', '<b>Former name</b>', true, 'deleted')]); // NEW
    await h.incoming.reviewAll(); // NEW
    const buttons = [...h.w.document.querySelectorAll('[data-incoming-review-object]')]; // NEW
    assert.equal(buttons[0].textContent, 'Safe label · added'); assert.equal(buttons[1].textContent, 'Former name · deleted'); // NEW
    assert.equal(h.w.document.querySelectorAll('.trellis-incoming-review script,.trellis-incoming-review img,.trellis-incoming-review iframe').length, 0); // NEW
    assert.equal(h.w.captionExecuted, undefined); assert.deepEqual(h.requests, []); // NEW
    buttons[0].click(); assert.match(h.statuses[0], /not in the displayed view/); // NEW
    h.w.TrellisContentPolicy = null; h.incoming.reset(); // NEW
    await h.incoming.reviewAll(); // NEW
    assert.equal(h.w.document.querySelector('[data-incoming-review-object]').firstElementChild.textContent, 'Unnamed shape (added)'); // NEW
}); // NEW

test('rejection preview retains optional reasons and retries the exact original operation after a lost reply', async t => { // NEW
    let h, attempts = 0; const commits = [], settle = () => new Promise(resolve => setTimeout(resolve, 10)); // NEW
    const entry = object('card', 'Barney', false), preview = { token: 'exact-preview', groups: [{ reviewIds: ['original-edit'], eligible: true, canKeep: true, items: [entry], reason: '' }] }; // NEW
    h = fixture(t, [entry], { coordinate: async input => { if (input.kind === 'review') return h.review; if (input.kind === 'review-preview') return { ok: true, preview }; if (input.kind === 'review-commit') { commits.push(input); if (!attempts++) throw Error('Reply lost'); return { ok: true, committed: [{ id: 'decision' }], skipped: [], groups: [] }; } throw Error(input.kind); } }); // NEW
    Object.assign(h.groups[0], { canKeep: true, canReject: true, reviewIds: ['original-edit'], authorUserIds: ['editor'] }); // NEW
    await h.incoming.reviewAll(); [...h.w.document.querySelectorAll('button')].find(button => button.textContent === 'Reject and revert').click(); await settle(); // NEW
    const input = h.w.document.querySelector('textarea'); input.value = 'Preserve the original <b>name</b>.'; input.dispatchEvent(new h.w.Event('input', { bubbles: true })); // NEW
    const reject = [...h.w.document.querySelectorAll('button')].find(button => button.textContent === 'Reject and revert eligible changes'); assert.match(reject.title, /Reject and revert only the eligible/); reject.click(); await settle(); // CHANGE: P2 tooltip describes the reviewed commit before it is submitted.
    const retry = [...h.w.document.querySelectorAll('button')].find(button => button.textContent === 'Check original decision'); assert.ok(retry); assert.match(retry.title, /outcome of the original decision/); assert.doesNotMatch(retry.title, /Reject and revert/); retry.click(); await settle(); // CHANGE: P2 tooltip changes to outcome checking after a lost reply.
    assert.equal(commits.length, 2); assert.equal(commits[0].operationId, commits[1].operationId); assert.equal(commits[0].reason, input.value); assert.equal(commits[0].token, commits[1].token); // NEW
    assert.equal(h.w.document.querySelector('.trellis-incoming-review'), null); // NEW
}); // NEW

test('rejection notification renders the supplied reason as text and acknowledges only the displayed notice', async t => { // NEW
    let h; const calls = [], entry = object('card', 'Barney', false), notice = { id: 'notice', reviewerName: 'Owner', at: 1000, reason: '<img src="https://invalid.test/leak"> Please keep the original name.', items: [entry] }; // NEW
    h = fixture(t, [entry], { coordinate: async input => { calls.push(input); if (input.kind === 'review') return h.review; if (input.kind === 'review-notifications') return { notifications: [notice] }; if (input.kind === 'review-notification-read') return { ok: true }; throw Error(input.kind); } }); // NEW
    await h.incoming.showNotification('notice'); const panel = h.w.document.querySelector('.trellis-incoming-review'); // NEW
    assert.match(panel.textContent, /Changes rejected/); assert.ok(panel.textContent.includes(notice.reason)); assert.equal(panel.querySelector('img'), null); assert.equal(calls.at(-1).notificationId, 'notice'); // NEW
    await h.incoming.showNotification('notice'); assert.equal(h.w.document.querySelectorAll('.trellis-incoming-review').length, 1); assert.ok(h.w.document.querySelector('.trellis-incoming-review').textContent.includes(notice.reason)); // NEW: reopening the same notice never toggles its details closed.
}); // NEW
