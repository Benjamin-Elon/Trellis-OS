/** Exercise editor generation ownership and countdown behavior without real clocks or user profiles. */ // NEW
const test = require('node:test'); // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const vm = require('node:vm'); // NEW
const { JSDOM } = require('jsdom'); // NEW
const source = fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-editing-holds.js'), 'utf8'); // NEW
const key = id => JSON.stringify(['page', id]); // NEW
function fixture(t, overrides = {}) { // NEW
    const dom = new JSDOM('<!doctype html><body><input id="typing"></body>'); t.after(() => dom.window.close()); // NEW
    const { window } = dom, calls = [], timers = []; let now = 1000, onSave = async () => true, onRelease = async () => {}; // NEW
    window.setInterval = callback => { timers.push(callback); return timers.length; }; // NEW
    vm.runInNewContext(source, { window, Date: { now: () => now } }); // NEW
    const instance = window.TrellisEditingHolds.create({}, { // NEW
        isCollaborative: () => true, status: message => calls.push(['status', message]), // NEW
        async claim(targets) { calls.push(['claim', targets]); instance.update(targets.map(target => ({ key: target, sessionId: 'local', claimId: 'claim', expiresAt: null })), 'local'); return { ok: true }; }, // NEW
        async release(targets) { calls.push(['release', targets]); await onRelease(); instance.update([], 'local'); }, // NEW
        ...overrides, // CHANGE: control navigation decisions and asynchronous claims without browser dialogs.
        async lose(targets, reason) { calls.push(['lose', targets]); await instance.discard(targets); // CHANGE
             instance.update([], 'local'); } // CHANGE
    }); // NEW
    const register = (id, kind = 'year-planner') => instance.register({ kind, targets: [key(id)], capture: () => ({ year: 2026, plan: { label: 'unfinished' } }), save: async () => { calls.push(['save', id]); return onSave(); }, discard: () => calls.push(['discard', id]) }); // NEW
    const hold = (id = 'garden', overrides = {}) => ({ key: key(id), claimId: 'claim', sessionId: 'local', requested: true, expiresAt: 301000, objectLabel: 'Garden plan', requesters: [{ name: 'Bob' }], ...overrides }); // NEW
    return { window, calls, instance, register, hold, tick: () => timers[0](), setNow(value) { now = value; }, save(fn) { onSave = fn; }, release(fn) { onRelease = fn; } }; // NEW
} // NEW
test('recovery controls retain focus through updates, coalesce clicks and keep failures beside the action', async t => { // CHANGE
    const f = fixture(t), panel = f.window.document.createElement('section'); panel.innerHTML = '<textarea>draft</textarea>'; f.window.document.body.append(panel); // CHANGE
    const view = f.window.TrellisEditingHolds.freezeElement(panel, 'Hold ended'); let release, calls = 0; // CHANGE
    const action = { id: 'resume', label: 'Resume editing', run: () => { calls++; return new Promise((resolve, reject) => { release = () => reject(new Error('Another editor holds this object')); }); } }; // CHANGE
    view.setActions([action]); const button = panel.querySelector('button'); button.focus(); view.update(true); view.setActions([action]); assert.equal(panel.querySelector('button'), button); assert.equal(f.window.document.activeElement, button); // CHANGE
    button.click(); button.click(); assert.equal(calls, 1); release(); await new Promise(resolve => setImmediate(resolve)); // CHANGE
    assert.match(panel.textContent, /Another editor holds this object/); assert.equal(button.disabled, false); assert.equal(panel.querySelector('textarea').readOnly, true); // CHANGE
}); // CHANGE
test('a quarantined generation blocks handoff, reacquisition and release-on-close', async t => { // CHANGE
    const f = fixture(t), panel = f.window.document.createElement('section'); panel.innerHTML = '<textarea>keep this text</textarea><button>Apply</button><button>Close</button>'; f.window.document.body.append(panel); let freezes = 0, submits = 0, closed = 0; // CHANGE
    panel.querySelectorAll('button')[0].addEventListener('click', () => submits++); panel.querySelectorAll('button')[1].addEventListener('click', () => closed++); // CHANGE
    const editor = f.instance.register({ kind: 'inventory', element: panel, targets: [key('garden')], capture: () => ({ text: panel.querySelector('textarea').value }), freeze: () => freezes++, save: async () => { submits++; return true; }, discard() {} }); // CHANGE
    await editor.acquire(); f.instance.freeze([key('garden')], 'Access changed'); f.instance.freeze([key('garden')], 'duplicate'); // CHANGE
    assert.equal(freezes, 1); assert.equal(editor.active(), false); assert.equal(editor.frozen(), true); assert.equal(panel.querySelector('textarea').readOnly, true); assert.match(panel.textContent, /Editing is blocked/); // CHANGE
    panel.querySelectorAll('button')[0].click(); panel.querySelectorAll('button')[1].click(); assert.equal(submits, 0); assert.equal(closed, 1); // CHANGE
    assert.equal(f.instance.capture, undefined); // CHANGE // CHANGE
    f.instance.update([f.hold()], 'local'); await assert.rejects(editor.acquire(), /blocked|closed/); await assert.rejects(f.instance.handoff([key('garden')]), /blocked|closed/); editor.dispose(true); assert.equal(f.calls.filter(call => call[0] === 'release').length, 0); // CHANGE
}); // CHANGE
test('clean editor registration does not claim; first edit claims once and retains pinned targets', async t => { // NEW
    const f = fixture(t), handle = f.register('garden'); assert.equal(f.calls.length, 0); // NEW
    await handle.acquire(); await handle.acquire(); assert.equal(f.calls.filter(call => call[0] === 'claim').length, 1); // NEW
    assert.deepEqual(Array.from(f.instance.pinnedTargets()), [key('garden')]); handle.dispose(true); await Promise.resolve(); // NEW
    assert.equal(f.calls.filter(call => call[0] === 'release').length, 1); // NEW
}); // NEW
test('popup leaves focus in the editor, uses the actual deadline, and keeps a stable DOM node', t => { // NEW
    const f = fixture(t), field = f.window.document.getElementById('typing'); field.focus(); f.instance.update([f.hold()], 'local'); // NEW
    const popup = f.window.document.querySelector('[data-trellis-hold-countdown]'); assert.ok(popup); assert.equal(f.window.document.activeElement, field); // NEW
    assert.match(popup.textContent, /Bob.*Garden plan/); assert.match(popup.textContent, /5:00/); // NEW
    f.setNow(241000); f.tick(); assert.match(popup.textContent, /1:00/); assert.equal(f.window.document.querySelector('[data-trellis-hold-countdown]'), popup); // NEW
    assert.ok(popup.querySelector('[data-trellis-hold-drag-handle]')); f.instance.update([f.hold('garden', { requested: false })], 'local'); assert.equal(popup.isConnected, false); // NEW
}); // NEW
test('Save & release waits for editor and diagram durability, then closes only the affected editor', async t => { // NEW
    const f = fixture(t); f.register('garden'); f.register('planting', 'planting'); let finish; f.release(() => new Promise(resolve => { finish = resolve; })); // NEW
    const handoff = f.instance.handoff([key('garden')]); await new Promise(resolve => setImmediate(resolve)); // NEW
    assert.deepEqual(f.calls.map(call => call[0]), ['save', 'release']); finish(); await handoff; // NEW
    assert.deepEqual(f.calls.map(call => call[0]), ['save', 'release', 'discard']); assert.deepEqual(Array.from(f.instance.pinnedTargets()), [], 'the unrelated clean panel must not pin a hold'); // CHANGE // NEW
}); // NEW
test('a delayed explicit handoff carries its original claim generation through the editor save', async t => { // CHANGE
    let released, complete; const f = fixture(t, { release: async (targets, options) => { released = { targets: Array.from(targets), claims: options.claims }; } }); // CHANGE
    f.register('garden'); f.instance.update([f.hold('garden', { claimId: 'original' })], 'local'); f.save(() => new Promise(resolve => { complete = resolve; })); // CHANGE
    const handoff = f.instance.handoff([key('garden')]); f.instance.update([f.hold('garden', { claimId: 'replacement' })], 'local'); complete(true); await handoff; // CHANGE
    assert.deepEqual(released.targets, [key('garden')]); assert.equal(released.claims.get(key('garden')), 'original'); // CHANGE
}); // CHANGE
test('failed save leaves the editor and countdown available, while reset cancels a delayed handoff', async t => { // NEW
    const f = fixture(t); f.register('garden'); f.save(async () => false); f.instance.update([f.hold()], 'local'); // NEW
    await assert.rejects(f.instance.handoff([key('garden')]), /Finish or correct/); assert.equal(f.calls.some(call => call[0] === 'release'), false); // NEW
    assert.ok(f.window.document.querySelector('[data-trellis-hold-countdown]')); // NEW
    let finish; f.save(() => new Promise(resolve => { finish = resolve; })); const handoff = f.instance.handoff([key('garden')]); f.instance.reset(); finish(true); await handoff; // NEW
    assert.equal(f.calls.some(call => call[0] === 'release'), false); // NEW
}); // NEW
test('editing another spacing row acquires its hold while retaining ownership of applied rows', async t => { // NEW
    const f = fixture(t); let changed = [key('a')]; // NEW
    const editor = f.instance.register({ kind: 'planting', targets: () => changed, capture: () => ({ rows: [] }), save: async () => true, discard() {} }); // NEW
    await editor.acquire(); changed = []; assert.deepEqual(Array.from(f.instance.pinnedTargets()), [key('a')]); // NEW
    changed = [key('b')]; await editor.acquire(); assert.deepEqual(f.calls.filter(call => call[0] === 'claim').map(call => Array.from(call[1])), [[key('a')], [key('b'), key('a')]]); // NEW
    f.instance.update([f.hold('a', { claimId: 'replacement', requested: false }), f.hold('b', { requested: false })], 'local'); // NEW
    await assert.rejects(editor.acquire(), /ended/); assert.ok(f.calls.some(call => call[0] === 'lose')); // NEW
}); // NEW

/** An editable domain value makes the tests independent of internal registry state. */ // CHANGE
function editable(f, id, initial = 'saved', saveResult = true) { // CHANGE
    let text = initial, saved = initial; // CHANGE
    const handle = f.instance.register({ kind: 'planting', title: id, targets: [key(id)], capture: () => ({ text }), save: async () => { if (!saveResult) return false; saved = text; return true; }, restore: draft => { text = draft.text; }, discard() {} }); // CHANGE
    return { handle, type(value) { text = value; }, text: () => text, saved: () => saved }; // CHANGE
} // CHANGE

test('nested bed forms preserve the dirty parent while unrelated editors still require a decision', async t => { // CHANGE
    let decisions = 0; const f = fixture(t, { isCollaborative: () => false, decide: async () => { decisions++; return 'stay'; } }); // CHANGE
    const parent = editable(f, 'planting'); parent.type('keep my schedule'); // CHANGE
    assert.equal(await f.instance.transition(() => true, { parentEditor: parent.handle }), true); // CHANGE
    const panel = f.window.document.createElement('div'); panel.innerHTML = '<input>'; f.window.document.body.append(panel); // CHANGE
    const child = f.instance.registerForm({ parentEditor: parent.handle, element: panel, targets: [key('bed')], save: () => true, discard() {} }); // CHANGE
    panel.querySelector('input').value = 'full sun'; await child.acquire(); // CHANGE
    assert.equal(decisions, 0); assert.equal(parent.saved(), 'saved'); assert.equal(parent.handle.dirty(), true); // CHANGE
    const unrelated = editable(f, 'another'); await assert.rejects(unrelated.handle.acquire(), /Finish the current edit/); assert.equal(decisions, 1); // CHANGE
    child.dispose(true); assert.equal(parent.handle.active(), true); assert.equal(parent.text(), 'keep my schedule'); // CHANGE
}); // CHANGE

test('global save awaits a child notification before saving its newly dirty parent', async t => { // CHANGE
    const f = fixture(t, { isCollaborative: () => false }), saves = []; let parentValue = 'old', childValue = 'old'; // CHANGE
    const parent = f.instance.register({ kind: 'planting', targets: [key('planting')], capture: () => ({ parentValue }), save: async () => { saves.push('parent:' + parentValue); return true; }, discard() {} }); // CHANGE
    const child = f.instance.register({ kind: 'object-form', parentEditor: parent, targets: [key('bed')], capture: () => ({ childValue }), save: async () => { saves.push('child'); await Promise.resolve(); parentValue = childValue; return true; }, discard() {} }); // CHANGE
    childValue = 'saved bed'; await f.instance.commitOpenEditors(); // CHANGE
    assert.deepEqual(saves, ['child', 'parent:saved bed']); assert.equal(parent.dirty(), false); assert.equal(child.dirty(), false); // CHANGE
}); // CHANGE

test('closing a nested editor releases its bed hold and retains the dirty planting hold', async t => { // CHANGE
    const live = new Map(); let f; f = fixture(t, { // CHANGE
        async claim(targets) { for (const target of targets) live.set(target, { key: target, sessionId: 'local', claimId: 'claim:' + target }); f.instance.update([...live.values()], 'local'); return { ok: true }; }, // CHANGE
        async release(targets, options) { for (const target of targets) if (!options.shouldRelease || options.shouldRelease(target)) live.delete(target); f.instance.update([...live.values()], 'local'); } // CHANGE
    }); // CHANGE
    const parent = editable(f, 'planting'); parent.type('unsaved planting'); await parent.handle.acquire(); // CHANGE
    const child = f.instance.register({ kind: 'object-form', parentEditor: parent.handle, targets: [key('bed')], capture: () => ({}), save: () => true, discard() {} }); // CHANGE
    await child.acquire(); assert.deepEqual([...live.keys()].sort(), [key('bed'), key('planting')].sort()); // CHANGE
    child.dispose(true); await new Promise(resolve => setImmediate(resolve)); // CHANGE
    assert.deepEqual([...live.keys()], [key('planting')]); assert.equal(parent.handle.dirty(), true); assert.equal(parent.saved(), 'saved'); // CHANGE
}); // CHANGE

test('parent disposal and freeze invalidate children without committing either draft', async t => { // CHANGE
    const f = fixture(t, { isCollaborative: () => false }), parent = editable(f, 'planting'); let closed = 0, saves = 0; // CHANGE
    const child = f.instance.register({ kind: 'object-form', parentEditor: parent.handle, targets: [key('bed')], capture: () => ({}), save: () => { saves++; }, discard: () => closed++ }); // CHANGE
    f.instance.freeze([key('planting')], 'Parent access changed'); assert.equal(child.active(), false); assert.equal(child.frozen(), true); // CHANGE
    assert.equal(await child.commit(), false); parent.handle.dispose(true); // CHANGE
    assert.equal(child.active(), false); assert.equal(closed, 1); assert.equal(saves, 0); // CHANGE
    assert.throws(() => f.instance.register({ kind: 'object-form', parentEditor: parent.handle, targets: [key('bed')] }), /parent editor is closed/); // CHANGE
}); // CHANGE

test('clean panels neither pin objects nor prompt when switching', async t => { // CHANGE
    const f = fixture(t, { decide: () => assert.fail('clean navigation must not prompt') }), a = editable(f, 'a'); let moved = false; // CHANGE
    assert.deepEqual(Array.from(f.instance.pinnedTargets()), []); await a.handle.transition(() => { moved = true; }); assert.equal(moved, true); assert.equal(f.calls.length, 0); // CHANGE
}); // CHANGE

test('Commit saves once, ends active editing and keeps an open panel usable', async t => { // CHANGE
    const f = fixture(t, { decide: async () => 'commit' }), a = editable(f, 'a'); a.type('new'); await a.handle.acquire(); let moved = 0; // CHANGE
    await a.handle.transition(() => moved++); assert.equal(a.saved(), 'new'); assert.equal(moved, 1); assert.equal(a.handle.dirty(), false); assert.equal(a.handle.active(), true); assert.deepEqual(Array.from(f.instance.pinnedTargets()), []); // CHANGE
    a.type('newer'); await a.handle.acquire(); assert.deepEqual(Array.from(f.instance.pinnedTargets()), [key('a')]); // CHANGE
}); // CHANGE

test('Discard restores the latest commit rather than the opening value; Stay and failed Commit preserve edits', async t => { // CHANGE
    let choice = 'commit'; const f = fixture(t, { decide: async () => choice }), a = editable(f, 'a'); a.type('committed'); await a.handle.transition(() => {}); // CHANGE
    a.type('discard me'); choice = 'discard'; await a.handle.transition(() => {}); assert.equal(a.text(), 'committed'); assert.equal(a.saved(), 'committed'); // CHANGE
    a.type('keep me'); choice = 'stay'; assert.equal(await a.handle.transition(() => assert.fail('Stay cannot navigate')), false); assert.equal(a.text(), 'keep me'); // CHANGE
    const b = editable(f, 'b', 'original', false); a.type('committed'); choice = 'commit'; b.type('invalid'); assert.equal(await b.handle.transition(() => assert.fail('invalid save cannot navigate')), false); assert.equal(b.text(), 'invalid'); // CHANGE
}); // CHANGE

test('the real transition prompt has Commit, Discard and Stay and coalesces rapid navigation', async t => { // CHANGE
    const f = fixture(t), a = editable(f, 'a'); a.type('draft'); const first = a.handle.transition(() => 1), second = a.handle.transition(() => assert.fail('duplicate navigation')); // CHANGE
    const prompt = f.window.document.querySelector('[data-trellis-edit-decision]'); assert.ok(prompt); assert.deepEqual([...prompt.querySelectorAll('button')].map(button => button.textContent), ['Commit changes', 'Discard changes', 'Stay here']); // CHANGE
    prompt.querySelector('button:last-child').click(); assert.equal(await first, false); assert.equal(await second, false); assert.equal(a.text(), 'draft'); // CHANGE
}); // CHANGE

test('closing during claim acquisition releases the orphan claim without releasing another active owner', async t => { // CHANGE
    let deliver; const f = fixture(t, { claim: targets => new Promise(resolve => { deliver = () => { f.instance.update(targets.map(target => f.hold('a', { key: target, sessionId: 'local', claimId: 'late' })), 'local'); resolve({ ok: true }); }; }) }), a = editable(f, 'a'); // CHANGE
    const pending = a.handle.acquire(); a.handle.dispose(true); deliver(); await assert.rejects(pending, /editor changed/); await new Promise(resolve => setImmediate(resolve)); assert.equal(f.calls.filter(call => call[0] === 'release').length, 1); // CHANGE
}); // CHANGE

test('composition cannot be committed by a tab switch and reset cancels a pending decision', async t => { // CHANGE
    let decide; const f = fixture(t, { decide: () => new Promise(resolve => { decide = resolve; }) }), panel = f.window.document.createElement('section'); panel.innerHTML = '<textarea></textarea>'; f.window.document.body.append(panel); let text = 'saved'; // CHANGE
    const handle = f.instance.register({ kind: 'details', element: panel, targets: [key('a')], capture: () => ({ text }), save: () => assert.fail('composition must not submit'), restore() {} }); text = 'partial'; // CHANGE
    panel.firstChild.dispatchEvent(new f.window.CompositionEvent('compositionstart', { bubbles: true })); assert.equal(await handle.transition(() => assert.fail('composition cannot navigate')), false); // CHANGE
    panel.firstChild.dispatchEvent(new f.window.CompositionEvent('compositionend', { bubbles: true })); const pending = handle.transition(() => assert.fail('reset cannot navigate')); f.instance.reset(); decide('discard'); assert.equal(await pending, false); // CHANGE
}); // CHANGE

test('a clean panel cannot submit stale controls after another operation changes its object', async t => { // CHANGE
    let revision = 'initial'; const f = fixture(t, { targetState: () => revision }), editor = editable(f, 'a'); // CHANGE
    revision = 'changed elsewhere'; editor.type('old controls plus typing'); await assert.rejects(editor.handle.acquire(), /object changed/); assert.equal(editor.text(), 'old controls plus typing'); // CHANGE
    assert.equal(f.calls.some(call => call[0] === 'claim'), false); // CHANGE
}); // CHANGE

test('button and navigation submissions coalesce, and an older save cannot complete newer draft fields', async t => { // CHANGE
    const f = fixture(t); let text = 'draft', release, started, saves = 0; const ready = new Promise(resolve => { started = resolve; }); // CHANGE
    const editor = f.instance.register({ kind: 'inventory', targets: [key('garden')], capture: () => ({ text }), save: async () => { saves++; started(); await new Promise(resolve => { release = resolve; }); return { draftRetained: true }; }, discard() {} }); // CHANGE
    const first = editor.commit(), second = editor.commit(); assert.equal(first, second); await ready; text = 'newer'; release(); assert.equal(await first, false); assert.equal(saves, 1); assert.equal(editor.dirty(), true); assert.deepEqual(Array.from(f.instance.activeTargets()), [key('garden')]); // CHANGE
}); // CHANGE

test('navigation waits for a pending approval without a second decision dialog', async t => {
    const f = fixture(t);
    let release, navigated = false;
    const editor = f.instance.register({kind:'inventory', targets:[key('garden')], isDirty:()=>true, capture:()=>({}),
        save:()=>new Promise(resolve=>{release=resolve;}), discard(){}});
    await editor.acquire();
    editor.touch();
    const saving = editor.commit();
    await new Promise(resolve=>setImmediate(resolve));
    const navigation = editor.transition(()=>{ navigated = true; });
    assert.equal(f.window.document.querySelector('[data-trellis-edit-decision]'), null);
    release(false);
    assert.equal(await saving, false);
    assert.equal(await navigation, false);
    assert.equal(navigated, false);
});

test('loss discards affected editor generations immediately and leaves other editors usable', async t => { // CHANGE
    const f = fixture(t); let release; // CHANGE
    const editor = f.instance.register({ kind: 'planting', targets: [key('garden')], capture: () => ({ value: 'saved' }), restore: () => new Promise(resolve => { release = resolve; }), discard() { f.calls.push(['closed']); } }); // CHANGE
    const other = f.register('other'); const discarded = f.instance.discard([key('garden')]); // CHANGE
    assert.equal(editor.active(), false); await assert.rejects(editor.acquire(), /closed|blocked/); editor.touch(); // CHANGE
    assert.equal(other.active(), true); assert.equal(f.calls.some(call => call[0] === 'claim'), false); release(); await discarded; // CHANGE
    assert.equal(f.calls.filter(call => call[0] === 'closed').length, 1); assert.equal(f.instance.capture, undefined); // CHANGE
}); // CHANGE
test('requested deadline discards without preserving or reacquiring entries', async t => { // CHANGE
    const f = fixture(t), editor = f.register('garden'); await editor.acquire(); f.instance.update([f.hold()], 'local'); f.setNow(301000); f.tick(); await new Promise(resolve => setImmediate(resolve)); // CHANGE
    assert.equal(editor.active(), false); assert.deepEqual(f.calls.filter(call => ['lose', 'discard'].includes(call[0])).map(call => call[0]), ['lose', 'discard']); // CHANGE
    await assert.rejects(editor.acquire(), /closed|blocked/); // CHANGE
}); // CHANGE

/** Drive the actual recovery buttons with detached source images and newly constructed controls. */ // CHANGE
function recoveryFixture(t) { // CHANGE
    let local = 'source', accepted = 'source', blocked = '', allowed = true, exists = true, value = 'saved', editor, opens = 0, restores = 0, restoreGate; // CHANGE
    const f = fixture(t, { recoverySource: verify => ({ localXml: local, acceptedXml: accepted, blocked: verify && blocked, allowed, exists }) }); // CHANGE
    const descriptor = { pageId: 'page', targetId: 'garden', mode: 'existing' }, recoveryKey = JSON.stringify(descriptor); // CHANGE
    function open() { // CHANGE
        opens++; value = 'saved'; const panel = f.window.document.createElement('section'); panel.innerHTML = '<input value="saved">'; f.window.document.body.append(panel); // CHANGE
        editor = f.instance.register({ kind: 'planting', targets: [key('garden')], element: panel, capture: () => ({ value }), restore: () => { value = 'saved'; }, save: async () => true, discard: () => panel.remove(), recovery: { key: recoveryKey, descriptor, capture: () => ({ value }), fingerprint: xml => xml, open, async restore(draft) { restores++; if (restoreGate) await restoreGate; value = draft.value; panel.firstChild.value = value; } } }); return editor; // CHANGE
    } // CHANGE
    open(); // CHANGE
    return { ...f, get editor() { return editor; }, get value() { return value; }, get opens() { return opens; }, get restores() { return restores; }, source(next) { ({ local = local, accepted = accepted, blocked = blocked, allowed = allowed, exists = exists } = next); }, gate(promise) { restoreGate = promise; }, // CHANGE
        async expire(code = 'SESSION_OFFLINE') { value = 'unfinished'; await editor.acquire(); await f.instance.discard([key('garden')], { losses: [{ key: key('garden'), claimId: 'claim', code }] }); f.instance.update([], 'local'); }, // CHANGE
        notice: () => f.window.document.querySelector('[data-trellis-draft-recovery]'), restoreButton: () => f.window.document.querySelector('[data-trellis-draft-recovery] button'), ready: () => f.instance.recoveryReady([key('garden')]) }; // CHANGE
} // CHANGE
async function recoveryUntil(predicate) { for (let i = 0; i < 100 && !predicate(); i++) await new Promise(resolve => setImmediate(resolve)); assert.ok(predicate(), 'recovery operation should finish'); } // CHANGE

test('offline draft recovery waits for cleanup, coalesces clicks and restores dirty fields in a new editor', async t => { // CHANGE
    const f = recoveryFixture(t); await f.expire(); assert.equal(f.editor.active(), false); assert.equal(f.restoreButton().disabled, true); // CHANGE
    f.ready(); await recoveryUntil(() => !f.restoreButton().disabled); f.restoreButton().click(); f.restoreButton().click(); // CHANGE
    await recoveryUntil(() => !f.notice()); assert.equal(f.opens, 2); assert.equal(f.restores, 1); assert.equal(f.value, 'unfinished'); assert.equal(f.editor.active(), true); assert.equal(f.editor.dirty(), true); assert.equal(f.calls.some(call => call[0] === 'save'), false); // CHANGE
}); // CHANGE
for (const change of [{ accepted: 'peer changed' }, { local: 'local dependency changed' }, { allowed: false }]) test('changed recovery sources or access explain and discard the retained draft: ' + JSON.stringify(change), async t => { // CHANGE
    const f = recoveryFixture(t); await f.expire(); f.source(change); f.ready(); await recoveryUntil(() => f.notice()?.textContent.includes('can’t be resumed')); // CHANGE
    assert.equal(f.opens, 1); assert.equal(f.restores, 0); assert.equal(f.notice().querySelector('button').hidden, change.allowed === false); assert.equal(f.notice().querySelector('button').textContent, 'Open current version'); // CHANGE
}); // CHANGE
test('temporary competing ownership retains an unchanged draft for a later retry', async t => { // CHANGE
    const f = recoveryFixture(t); await f.expire(); f.source({ blocked: 'Another editor is busy.' }); f.ready(); await recoveryUntil(() => f.notice()?.textContent.includes('Another editor')); // CHANGE
    f.source({ blocked: '' }); f.restoreButton().click(); await recoveryUntil(() => !f.notice()); assert.equal(f.value, 'unfinished'); // CHANGE
}); // CHANGE
test('a dependency change during restoration discards the candidate and closes its partial editor', async t => { // CHANGE
    const f = recoveryFixture(t); let release; f.gate(new Promise(resolve => { release = resolve; })); await f.expire(); f.ready(); await recoveryUntil(() => !f.restoreButton().disabled); f.restoreButton().click(); // CHANGE
    await recoveryUntil(() => f.restores === 1); f.source({ accepted: 'new dependency' }); release(); await recoveryUntil(() => f.notice()?.textContent.includes('can’t be resumed')); // CHANGE
    assert.equal(f.editor.active(), false); assert.equal(f.notice().querySelector('button').disabled, false); // CHANGE
}); // CHANGE
test('an expired handoff retains unfinished entries without changing explicit save-and-release', async t => { const f = recoveryFixture(t); await f.expire('HANDOFF_EXPIRED'); f.ready(); await recoveryUntil(() => !f.restoreButton().disabled); assert.equal(f.restoreButton().textContent, 'Resume editing'); f.restoreButton().click(); await recoveryUntil(() => !f.notice()); assert.equal(f.value, 'unfinished'); }); // CHANGE
for (const code of ['ACCESS_CHANGED', 'CONCURRENT_EDITOR']) test(code + ' never retains a scheduler recovery draft', async t => { const f = recoveryFixture(t); await f.expire(code); f.ready(); assert.equal(f.notice(), null); }); // CHANGE
test('reset removes private recovery notices and a successful source save remains compatible', async t => { // CHANGE
    const f = recoveryFixture(t); f.source({ accepted: 'older accepted source' }); f.editor.checkpoint(); await f.expire(); f.source({ accepted: 'source' }); f.ready(); await recoveryUntil(() => !f.restoreButton().disabled); // CHANGE
    f.instance.reset(); assert.equal(f.notice(), null); assert.equal(f.restores, 0); // CHANGE
}); // CHANGE

test('completing a clean editor retires its pending automatic touch without reporting a stale edit', async t => { // CHANGE
    let delayed = false, releaseValidation; const f = fixture(t, { validate: () => delayed ? new Promise(resolve => { releaseValidation = resolve; }) : undefined }); // CHANGE
    const editor = f.register('garden'); await editor.acquire(); delayed = true; editor.touch(); // CHANGE
    await editor.complete(); releaseValidation(); await new Promise(setImmediate); // CHANGE
    assert.equal(editor.dirty(), false); assert.deepEqual(f.calls.filter(call => call[0] === 'status'), []); assert.equal(f.calls.filter(call => call[0] === 'release').length, 1); // CHANGE
}); // CHANGE
test('a changed draft opens a fresh current editor without applying retained values', async t => { // CHANGE
    const f = recoveryFixture(t); await f.expire(); f.source({ accepted: 'changed' }); f.ready(); await recoveryUntil(() => f.restoreButton()?.textContent === 'Open current version'); f.restoreButton().click(); // CHANGE
    await recoveryUntil(() => !f.notice()); assert.equal(f.opens, 2); assert.equal(f.restores, 0); assert.equal(f.value, 'saved'); assert.equal(f.editor.dirty(), false); // CHANGE
}); // CHANGE
test('a deleted object explains the loss and exposes only dismissal', async t => { // CHANGE
    const f = recoveryFixture(t); await f.expire(); f.source({ exists: false }); f.ready(); await recoveryUntil(() => f.notice()?.textContent.includes('deleted')); // CHANGE
    assert.equal(f.restoreButton().hidden, true); f.notice().querySelectorAll('button')[1].click(); assert.equal(f.notice(), null); assert.equal(f.opens, 1); // CHANGE
}); // CHANGE
test('the renderer receives only the latest waiting recovery; discard reveals its predecessor', async t => { // CHANGE
    let current; const f = fixture(t, { recoverySource: () => ({ localXml: 'source', acceptedXml: 'source' }), renderRecovery(node) { current = node; } }); // CHANGE
    for (const id of ['scheduler', 'year-plan']) { // CHANGE
        let value = 'saved'; const editor = f.instance.register({ kind: id === 'scheduler' ? 'planting' : 'year-planner', targets: [key(id)], capture: () => ({ value }), discard() {}, recovery: { key: id, descriptor: { pageId: 'page', targetId: id }, capture: () => ({ value }), fingerprint: source => source, open() {} } }); value = 'unfinished'; await editor.acquire(); await f.instance.discard([key(id)], { losses: [{ key: key(id), code: 'SESSION_OFFLINE' }] }); // CHANGE
    } // CHANGE
    assert.equal(current.dataset.trellisDraftRecovery, 'year-plan'); current.querySelectorAll('button')[1].click(); assert.equal(current.dataset.trellisDraftRecovery, 'scheduler'); current.querySelectorAll('button')[1].click(); assert.equal(current, null); // CHANGE
}); // CHANGE
test('reset during restoration cannot revive the draft or close a replacement editor', async t => { // CHANGE
    const f = recoveryFixture(t); let release; f.gate(new Promise(resolve => { release = resolve; })); await f.expire(); f.ready(); await recoveryUntil(() => !f.restoreButton().disabled); f.restoreButton().click(); await recoveryUntil(() => f.restores === 1); f.instance.reset(); const replacement = f.register('replacement'); release(); await new Promise(resolve => setImmediate(resolve)); assert.equal(f.notice(), null); assert.equal(replacement.active(), true); // CHANGE
}); // CHANGE
