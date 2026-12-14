/** Renderer behavior uses the shipped journal script, sanitizer, and real DOM events. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { JSDOM } = require('jsdom'); // NEW
const { png } = require('./helpers/project-images.cjs'); // NEW
const webapp = path.join(__dirname, '../drawio/src/main/webapp'); // NEW
const tick = () => new Promise(resolve => setTimeout(resolve, 25)); // NEW
function fixture(t, { manager = true, pending = false, uncertain = false, unread = false, readFailure = false } = {}) { // CHANGE
    const dom = new JSDOM('<!doctype html><body><button id="origin">View journal</button></body>', { url: 'https://trellis.invalid', runScripts: 'outside-only', pretendToBeVisual: true }), w = dom.window; // NEW
    t.after(() => w.close()); // NEW
    w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); }; // NEW
    w.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new w.Event('close')); }; // NEW
    for (const file of ['js/sanitizer/purify.min.js', 'js/trellis-content-policy.js', 'js/trellis-ui-messages.js', 'js/trellis-journal.js']) w.eval(fs.readFileSync(path.join(webapp, file), 'utf8')); // CHANGE
    let canManage = manager, active = true, reject = false, revision = 1, accepted = false, recovery = null; // NEW
    const original = { title: 'Winter in the garden', body: '<p>Mulching our beds.</p>', photos: [{ asset: 'asset-one', thumbnail: 'thumb-one', caption: 'Winter beds', alt: 'Mulched raised beds' }] }; // NEW
    let published = structuredClone(original), draft = null; const calls = []; // NEW
    const result = () => ({ ok: !reject, state: reject ? 'rejected' : pending && !accepted ? 'pending' : 'accepted', revision, operationId: 'operation-one', reason: reject ? 'This entry changed.' : uncertain ? 'Could not confirm this change yet. Trellis will retry the original change in the background.' : '', code: reject ? 'JOURNAL_CONFLICT' : '' }); // NEW
    w.trellisJournal = { // NEW
        read: async input => { calls.push(['read', input]); return { name: 'Cedar Grove Garden', canManage, introduction: null, cover: null, tracking: true, unread }; }, // CHANGE
        list: async input => { calls.push(['list', input]); return { entries: input.drafts ? draft ? [{ id: 'post', revision, content: draft, updatedAt: 2000, hasDraft: true }] : [] : published ? [{ id: 'post', revision, content: published, publishedAt: 1000, updatedAt: 1000, hasDraft: !!draft, unread }] : [], before: null }; }, // CHANGE
        markRead: async input => { calls.push(['markRead', input]); if (readFailure) throw Error('Read progress could not be saved.'); unread = false; return { tracking: true, unread }; }, // NEW
        markAllRead: async input => { calls.push(['markAllRead', input]); if (readFailure) throw Error('Read progress could not be saved.'); unread = false; return { tracking: true, unread }; }, // NEW
        entry: async input => ({ entry: input.entryId === 'post' ? { id: 'post', revision, content: input.draft ? draft || original : published, hasDraft: !!draft } : null }), // NEW
        media: async () => ({ dataUrl: png(20, 10) }), // NEW
        recovery: async input => { if (input.clear) recovery = null; else if (input.content) recovery = { content: input.content, expectedRevision: input.expectedRevision }; return { recovery }; }, // NEW
        saveDraft: async input => { calls.push(['saveDraft', input]); if (!reject) { draft = structuredClone(input.content); revision++; } return result(); }, // NEW
        publish: async input => { calls.push(['publish', input]); if (!reject) { published = draft; draft = null; revision++; } return result(); }, // NEW
        operationStatus: async () => result(), // NEW
        unpublish: async () => { draft = published; published = null; revision++; return result(); }, // NEW
        remove: async () => { draft = published = null; revision++; return result(); } // NEW
    }; // NEW
    const origin = w.document.getElementById('origin'); origin.focus(); // NEW
    const controller = w.TrellisJournal.show({ owner: { kind: 'project', id: 'garden' }, name: 'Cedar Grove Garden', identityId: 'alice', isActive: () => active }); // NEW
    const click = label => { const control = [...w.document.querySelectorAll('button')].find(button => button.textContent === label); assert.ok(control, 'Missing control: ' + label); control.click(); }; // NEW
    return { w, controller, calls, click, origin, setActive: value => { active = value; }, reject: value => { reject = value; }, accept: () => { accepted = true; }, recovery: () => recovery }; // NEW
} // NEW

test('unread previews remain unread; rendered posts acknowledge and mark all clears feed dots', async t => { // NEW
    const f = fixture(t, { manager: false, unread: true }); await tick(); // NEW
    assert.equal(f.w.document.querySelectorAll('.trellis-journal-unread-dot').length, 1); assert.equal(f.calls.some(([method]) => method === 'markRead'), false); // NEW
    f.click('Read post →'); await tick(); assert.equal(f.calls.filter(([method]) => method === 'markRead').length, 1); // NEW
    f.click('← Back to journal'); await tick(); assert.equal(f.w.document.querySelectorAll('.trellis-journal-unread-dot').length, 0); // NEW
    f.controller.destroy(); const all = fixture(t, { manager: false, unread: true }); await tick(); all.click('Mark all as read'); await tick(); // NEW
    assert.equal(all.w.document.querySelectorAll('.trellis-journal-unread-dot').length, 0); assert.equal(all.calls.filter(([method]) => method === 'markAllRead').length, 1); // NEW
}); // NEW

test('failed acknowledgements preserve readable content and offer retry without acknowledging failed loads', async t => { // NEW
    const f = fixture(t, { manager: false, unread: true, readFailure: true }); await tick(); f.click('Read post →'); await tick(); // NEW
    assert.match(f.w.document.body.textContent, /Mulching our beds/); assert.match(f.w.document.body.textContent, /Retry saving read progress/); // NEW
    f.click('← Back to journal'); await tick(); assert.equal(f.w.document.querySelectorAll('.trellis-journal-unread-dot').length, 1); // NEW
    f.w.trellisJournal.entry = async () => { throw Error('Post is still synchronizing.'); }; const previous = f.calls.filter(([method]) => method === 'markRead').length; // NEW
    f.click('Read post →'); await tick(); assert.equal(f.calls.filter(([method]) => method === 'markRead').length, previous); // NEW
}); // NEW

test('reader opens posts and photos with no manager controls and restores focus on close', async t => { // NEW
    const f = fixture(t, { manager: false }); await tick(); // NEW
    assert.match(f.w.document.querySelector('dialog').textContent, /Latest updates/); // NEW
    assert.equal([...f.w.document.querySelectorAll('button')].some(button => button.textContent === 'New post'), false); // NEW
    f.click('Read post →'); await tick(); assert.match(f.w.document.querySelector('.trellis-journal-rich').textContent, /Mulching/); // NEW
    f.w.document.querySelector('.trellis-journal-photo button').click(); await tick(); // NEW
    assert.ok(f.w.document.querySelector('.trellis-journal-lightbox img').src.startsWith('data:image')); // NEW
    f.click('Close photo'); f.click('Close'); assert.equal(f.w.document.querySelector('dialog'), null); assert.equal(f.w.document.activeElement, f.origin); // NEW
}); // NEW

test('guided composer saves shared drafts and explicitly publishes without replacing public content early', async t => { // NEW
    const f = fixture(t); await tick(); f.click('Edit'); await tick(); // NEW
    const title = f.w.document.querySelector('[aria-label="Post title"]'); title.value = 'Our winter update'; title.dispatchEvent(new f.w.Event('input')); // NEW
    f.click('Save draft'); await tick(); assert.equal(f.calls.filter(([name]) => name === 'saveDraft').length, 1); assert.equal(f.calls.some(([name]) => name === 'publish'), false); // NEW
    assert.match(f.w.document.querySelector('.trellis-journal-status').textContent, /Draft saved/); // NEW
    f.click('Publish'); await tick(); await tick(); assert.equal(f.calls.filter(([name]) => name === 'publish').length, 1); // NEW
    assert.match(f.w.document.querySelector('.trellis-journal-feed').textContent, /Our winter update/); // NEW
}); // NEW

test('dirty navigation offers an explicit decision; stale saves preserve editable content', async t => { // NEW
    const f = fixture(t); await tick(); f.click('New post'); await tick(); // NEW
    const title = f.w.document.querySelector('[aria-label="Post title"]'); title.value = 'Unsaved work'; title.dispatchEvent(new f.w.Event('input')); // NEW
    f.w.document.querySelector('[aria-label="Close journal"]').click(); assert.match(f.w.document.querySelector('footer').textContent, /unsaved changes/); // NEW
    f.click('Keep editing'); assert.equal(f.w.document.querySelector('[aria-label="Post title"]').value, 'Unsaved work'); // NEW
    f.reject(true); f.click('Save draft'); await tick(); // NEW
    assert.equal(f.w.document.querySelector('[aria-label="Post title"]').value, 'Unsaved work'); assert.match(f.w.document.querySelector('.trellis-journal-status').textContent, /changed/); // NEW
    assert.ok(f.recovery()); f.w.document.querySelector('[aria-label="Close journal"]').click(); f.click('Discard changes'); assert.equal(f.w.document.querySelector('dialog'), null); // NEW
}); // NEW

test('pending delivery can close safely while the submitted draft remains in recovery', async t => { // NEW
    const f = fixture(t, { pending: true }); await tick(); f.click('New post'); await tick(); // NEW
    const title = f.w.document.querySelector('[aria-label="Post title"]'); title.value = 'Queued post'; title.dispatchEvent(new f.w.Event('input')); f.click('Save draft'); await tick(); // NEW
    assert.match(f.w.document.querySelector('.trellis-journal-status').textContent, /Saved on this device · confirmation pending/); assert.ok(f.recovery()); // CHANGE: pending remains distinct from a completed save.
    f.click('Close · Keep trying'); assert.equal(f.w.document.querySelector('dialog'), null); // NEW // CHANGE: plain-language UI. // CHANGE: plain-language UI.
}); // NEW

test('uncertain storage outcomes explain background retry and retain the pending close action', async t => { // CHANGE
    const f = fixture(t, { pending: true, uncertain: true }); await tick(); f.click('New post'); await tick(); // CHANGE
    const title = f.w.document.querySelector('[aria-label="Post title"]'); title.value = 'Uncertain save'; title.dispatchEvent(new f.w.Event('input')); f.click('Save draft'); await tick(); // CHANGE
    assert.match(f.w.document.querySelector('.trellis-journal-status').textContent, /Confirmation pending\. Trellis will keep trying/); assert.ok(f.recovery()); // CHANGE
    f.click('Close · Keep trying'); assert.equal(f.w.document.querySelector('dialog'), null); // CHANGE // CHANGE: plain-language UI. // CHANGE: plain-language UI.
}); // CHANGE

test('identity changes close journal and nested photos without leaving private content behind', async t => { // NEW
    const f = fixture(t); await tick(); f.click('Read post →'); await tick(); f.w.document.querySelector('.trellis-journal-photo button').click(); await tick(); // NEW
    f.setActive(false); await new Promise(resolve => setTimeout(resolve, 1100)); assert.equal(f.w.document.querySelector('dialog'), null); // NEW
}); // NEW

test('rich text removes scripts, embedded images, handlers, and unsafe links', async t => { // NEW
    const f = fixture(t); await tick(); f.click('New post'); await tick(); // NEW
    const editor = f.w.document.querySelector('[contenteditable=true]'); editor.innerHTML = '<p>Hello</p><script>window.hacked=true</script><img src="https://evil.test/x" onerror="window.hacked=true"><a href="javascript:alert(1)">bad</a>'; // NEW
    f.w.document.querySelector('[aria-label="Post title"]').value = 'Safe text'; f.click('Save draft'); await tick(); // NEW
    const content = f.calls.find(([name]) => name === 'saveDraft')[1].content; // NEW
    assert.doesNotMatch(content.body, /script|img|javascript|onerror/); assert.equal(f.w.hacked, undefined); // NEW
}); // NEW

test('journal link input infers web and email protocols while retaining explicit links', async t => { // NEW
    const f = fixture(t); await tick(); f.click('Edit'); await tick(); // NEW
    const commands = []; f.w.document.execCommand = (...args) => { commands.push(args); return true; }; // NEW: JSDOM verifies the command boundary; Chromium verifies actual insertion.
    const examples = [ // NEW
        ['example.com/page', 'https://example.com/page'], ['www.example.com', 'https://www.example.com'], // NEW
        [' example.com:8443/path?q=garden#beds ', 'https://example.com:8443/path?q=garden#beds'], // NEW
        ['127.0.0.1:8080/path', 'https://127.0.0.1:8080/path'], ['[::1]:8080/path', 'https://[::1]:8080/path'], // NEW
        ['name+garden@example.com', 'mailto:name+garden@example.com'], [' name@example.com ', 'mailto:name@example.com'], // NEW
        ['http://example.com/page', 'http://example.com/page'], ['https://example.com', 'https://example.com'], // NEW
        ['HTTPS://EXAMPLE.COM/path', 'HTTPS://EXAMPLE.COM/path'], ['http://localhost:3000', 'http://localhost:3000'], // NEW
        ['mailto:name@example.com?subject=Garden', 'mailto:name@example.com?subject=Garden'] // NEW
    ]; // NEW
    for (const [input, expected] of examples) { // NEW
        f.click('Link'); const field = f.w.document.querySelector('[aria-label="Link address"]'); // NEW
        assert.equal(field.type, 'text'); assert.match(field.placeholder, /example.com/); field.value = input; // NEW
        [...f.w.document.querySelectorAll('button')].filter(value => value.textContent === 'Insert link').at(-1).click(); // NEW
        assert.deepEqual(commands.at(-1), ['createLink', false, expected], input); // NEW
        assert.equal(f.w.document.querySelector('[aria-label="Link address"]'), null, input); // NEW
    } // NEW
    assert.equal(commands.length, examples.length); // NEW
}); // NEW

test('invalid journal addresses leave text unchanged and a corrected address clears the error', async t => { // NEW
    const f = fixture(t); await tick(); f.click('Edit'); await tick(); f.click('Link'); // NEW
    const field = f.w.document.querySelector('[aria-label="Link address"]'), editor = f.w.document.querySelector('[contenteditable=true]'), original = editor.innerHTML; // NEW
    let commands = 0; f.w.document.execCommand = () => { commands++; return true; }; // NEW
    for (const input of ['', '   ', 'garden', 'two words', 'name@localhost', '@example.com', '/page', './example.com', '../example.com', '//example.com', '#beds', '?q=garden', 'localhost:3000', 'example.com:99999', 'example.com:bad', '999.999.999.999', 'example..com', 'javascript:alert(1)', 'data:text/html,test', 'file:///tmp/garden', 'ftp://example.com', 'tel:1234', 'https://user:password@example.com', 'user:password@example.com', 'example.com\\page', 'example.com/\u0001', 'example.com/\u007f']) { // NEW
        field.value = input; f.click('Insert link'); // NEW
        assert.equal(f.w.document.querySelector('.trellis-journal-status').textContent, 'Enter a website address or email address.', input); // NEW
        assert.equal(editor.innerHTML, original, input); assert.equal(commands, 0, input); // NEW
    } // NEW
    for (const input of ['http//example.com', 'https//example.com', 'http:/example.com', 'https:example.com', 'http:///example.com']) { // NEW
        field.value = input; f.click('Insert link'); assert.match(f.w.document.querySelector('.trellis-journal-status').textContent, /Correct the prefix/); // NEW
        assert.equal(editor.innerHTML, original); assert.equal(commands, 0); // NEW
    } // NEW
    field.value = 'example.com'; f.click('Insert link'); // NEW
    assert.equal(commands, 1); assert.equal(f.w.document.querySelector('.trellis-journal-status').textContent, ''); // NEW
    assert.equal(f.w.document.querySelector('.trellis-journal-status').classList.contains('is-error'), false); // NEW
}); // NEW

test('normalized journal links still require shared content-policy approval', async t => { // NEW
    const f = fixture(t); await tick(); f.click('Edit'); await tick(); f.click('Link'); // NEW
    const received = []; f.w.TrellisContentPolicy = { ...f.w.TrellisContentPolicy, link: value => { received.push(value); return null; } }; // NEW
    let inserted = false; f.w.document.execCommand = () => { inserted = true; }; // NEW
    f.w.document.querySelector('[aria-label="Link address"]').value = 'example.com'; f.click('Insert link'); // NEW
    assert.deepEqual(received, ['https://example.com']); assert.equal(inserted, false); // NEW
    assert.equal(f.w.document.querySelector('.trellis-journal-status').classList.contains('is-error'), true); // NEW
}); // NEW

test('normalized links survive sanitizing, draft reopening, and publication', async t => { // NEW
    const f = fixture(t); await tick(); f.click('Edit'); await tick(); // NEW
    f.w.document.execCommand = (command, _unused, href) => { // NEW: emulate only the unavailable editing command; all save/render paths are shipped code.
        assert.equal(command, 'createLink'); const anchor = f.w.document.createElement('a'); anchor.setAttribute('href', href); anchor.textContent = 'Garden link'; // NEW
        f.w.document.querySelector('[contenteditable=true]').append(anchor); return true; // NEW
    }; // NEW
    const expected = ['https://example.com/page', 'mailto:name@example.com']; // NEW
    for (const input of ['example.com/page', 'name@example.com']) { // NEW
        f.click('Link'); f.w.document.querySelector('[aria-label="Link address"]').value = input; // NEW
        [...f.w.document.querySelectorAll('button')].filter(value => value.textContent === 'Insert link').at(-1).click(); // NEW
    } // NEW
    const hrefs = selector => [...f.w.document.querySelectorAll(selector + ' a')].map(anchor => anchor.getAttribute('href')); // NEW
    f.click('Save draft'); await tick(); assert.match(f.calls.find(([method]) => method === 'saveDraft')[1].content.body, /https:\/\/example.com\/page/); // NEW
    f.click('← Back to journal'); await tick(); f.click('Edit draft'); await tick(); // NEW
    assert.deepEqual(hrefs('[contenteditable=true]'), expected); // NEW
    f.click('Publish'); await tick(); await tick(); f.click('Read post →'); await tick(); // NEW
    assert.deepEqual(hrefs('.trellis-journal-rich'), expected); // NEW
    for (const anchor of f.w.document.querySelectorAll('.trellis-journal-rich a')) assert.equal(anchor.getAttribute('rel'), 'noopener noreferrer'); // NEW
}); // NEW

