const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'); // NEW
const { JSDOM } = require('jsdom'); // NEW
const source = name => fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js', name + '.js'), 'utf8'); // NEW
function fixture(t) { // NEW
    const dom = new JSDOM('<!doctype html><main><button>Open</button><section><input value="original"><button>Apply</button></section></main>', { runScripts: 'outside-only', pretendToBeVisual: true }); // NEW
    t.after(() => dom.window.close()); const w = dom.window, doc = w.document; w.eval(source('trellis-popup')); // NEW
    const owner = doc.querySelector('main'), anchor = owner.querySelector('button'), element = doc.querySelector('section'); // NEW
    const rect = { left: 20, top: 20, right: 500, bottom: 400, width: 480, height: 380 }; // NEW
    owner.getBoundingClientRect = () => rect; anchor.getBoundingClientRect = () => ({ left: 40, top: 40, right: 120, bottom: 70, width: 80, height: 30 }); // NEW
    element.getBoundingClientRect = () => ({ left: 0, top: 0, right: 240, bottom: 180, width: 240, height: 180 }); // NEW
    let promotions = 0; element.showPopover = () => { promotions++; }; element.hidePopover = () => {}; // NEW
    return { w, doc, owner, anchor, element, rect, promotions: () => promotions }; // NEW
} // NEW
test('placement flips at the bottom and clamps the last timeline column horizontally', t => { // NEW
    const f = fixture(t), place = f.w.TrellisPopup.place, bounds = { left: 8, top: 8, right: 792, bottom: 592 }; // NEW
    const p = place({ left: 760, right: 780, top: 550, bottom: 570 }, bounds, { width: 320, height: 240 }); // NEW
    assert.equal(p.maxHeight, 240); assert.equal(p.upward, true); assert.equal(p.left, 472); assert.equal(p.top, 304); // NEW
    const timeline = place({ left: 780, right: 790, top: 300, bottom: 320 }, bounds, { width: 320, height: 180 }, 'top-center'); // NEW
    assert.equal(timeline.left, 472); assert.equal(timeline.top, 114); // NEW
}); // NEW
test('tight areas expand inside the owner rather than forcing an unusable sliver', t => { // NEW
    const f = fixture(t), p = f.w.TrellisPopup.place({ left: 100, right: 140, top: 150, bottom: 180 }, { left: 8, top: 80, right: 292, bottom: 280 }, { width: 440, height: 360 }); // NEW
    assert.equal(p.expanded, true); assert.equal(p.width, 284); assert.equal(p.maxHeight, 200); assert.equal(p.top, 80); // NEW
}); // NEW
test('end alignment preserves the trigger edge while flipping and clamping independently', t => { // NEW
    const f = fixture(t), bounds = { left: 8, top: 8, right: 792, bottom: 592 }, anchor = { left: 400, right: 480, top: 500, bottom: 530 }; // NEW
    const bottom = f.w.TrellisPopup.place(anchor, bounds, { width: 240, height: 180 }, 'bottom-end'); assert.equal(bottom.left, 240); assert.equal(bottom.upward, true); // NEW
    const top = f.w.TrellisPopup.place({ ...anchor, left: 40, right: 120, top: 20, bottom: 50 }, bounds, { width: 240, height: 180 }, 'top-end'); assert.equal(top.left, 8); assert.equal(top.upward, false); // NEW
}); // NEW
test('only the innermost popup consumes Escape and repeated openings retain DOM ownership', t => { // NEW
    const f = fixture(t), closed = [], child = f.doc.createElement('aside'); f.element.append(child); // NEW
    const a = f.w.TrellisPopup.create({ element: f.element, owner: f.owner, anchor: f.anchor, boundary: f.owner, requestClose() { closed.push('parent'); a.hide(); } }); // NEW
    const b = f.w.TrellisPopup.create({ element: child, owner: f.element, anchor: f.anchor, boundary: f.owner, requestClose() { closed.push('child'); b.hide(); } }); // NEW
    a.open(); b.open(); f.doc.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); // NEW
    assert.deepEqual(closed, ['child']); assert.equal(f.element.parentElement, f.owner); a.hide(); a.open(); assert.equal(f.promotions(), 2); // NEW
    a.dispose(); b.dispose(); f.doc.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'Escape' })); assert.deepEqual(closed, ['child']); // NEW
}); // NEW
test('scrolling follows a visible anchor, ignores internal scrolling and hides an offscreen anchor', async t => { // NEW
    const f = fixture(t); let left = 40, reason; f.anchor.getBoundingClientRect = () => ({ left, right: left + 80, top: 40, bottom: 70, width: 80, height: 30 }); // NEW
    const popup = f.w.TrellisPopup.create({ element: f.element, owner: f.owner, anchor: f.anchor, boundary: f.owner, requestClose(value) { reason = value; popup.hide(); } }); // NEW
    popup.open(); const initial = f.element.style.left; left = 180; f.owner.dispatchEvent(new f.w.Event('scroll')); await new Promise(r => f.w.setTimeout(r, 30)); // NEW
    assert.notEqual(f.element.style.left, initial); f.element.dispatchEvent(new f.w.Event('scroll')); assert.equal(reason, undefined); // NEW
    left = 900; f.owner.dispatchEvent(new f.w.Event('scroll')); await new Promise(r => f.w.setTimeout(r, 30)); assert.equal(reason, 'anchor-hidden'); assert.equal(f.element.hidden, true); // NEW
}); // NEW
test('owner removal releases presentation listeners', async t => { // NEW
    const f = fixture(t), popup = f.w.TrellisPopup.create({ element: f.element, owner: f.owner, anchor: f.anchor, boundary: f.owner }); // NEW
    popup.open(); f.owner.remove(); await Promise.resolve(); assert.equal(f.element.hidden, true); assert.equal(popup.open(), false); // NEW
}); // NEW
test('the enclosing workflow companion remains interactive without dismissing a field popup', t => { // NEW
    const f = fixture(t), workflow = f.doc.createElement('div'), companion = f.doc.createElement('button'); workflow.setAttribute('role', 'dialog'); f.owner.before(workflow); workflow.append(f.owner); f.doc.body.append(companion); // NEW
    f.w.Trellis = { quickstart: { getCompanion: owner => owner === workflow ? companion : null } }; let closed = false; // NEW
    const popup = f.w.TrellisPopup.create({ element: f.element, owner: f.owner, anchor: f.anchor, boundary: f.owner, requestClose() { closed = true; popup.hide(); } }); popup.open(); // NEW
    companion.dispatchEvent(new f.w.MouseEvent('pointerdown', { bubbles: true })); assert.equal(closed, false); companion.focus(); assert.equal(closed, false); popup.dispose(); // NEW
}); // NEW
test('expanding cached disclosures restores natural height without a measurement loop', async t => { // NEW
    const f = fixture(t), details = f.doc.createElement('details'); details.open = true; f.element.append(details); let height = 180, measurements = 0; f.element.getBoundingClientRect = () => { measurements++; return { left: 0, top: 0, right: 240, bottom: height, width: 240, height }; }; // NEW
    const popup = f.w.TrellisPopup.create({ element: f.element, owner: f.owner, anchor: f.anchor, boundary: f.owner }); popup.open(); // NEW
    height = 60; details.open = false; await new Promise(resolve => f.w.setTimeout(resolve, 40)); assert.equal(f.element.style.maxHeight, '60px'); // NEW
    height = 260; details.open = true; await new Promise(resolve => f.w.setTimeout(resolve, 40)); assert.equal(f.element.style.maxHeight, '260px'); assert.ok(measurements <= 4, 'placement writes do not create a mutation loop'); popup.dispose(); // NEW
}); // NEW
test('a modal inserted inside a wrapper suspends the popup until a deliberate reopening', async t => { // NEW
    const f = fixture(t), reasons = [], popup = f.w.TrellisPopup.create({ element: f.element, owner: f.owner, anchor: f.anchor, boundary: f.owner, requestClose(reason) { reasons.push(reason); popup.hide(); } }); // NEW
    popup.open(); const wrapper = f.doc.createElement('div'); wrapper.innerHTML = '<section class="geTransDialog" aria-modal="true">Nested dialog</section>'; f.doc.body.append(wrapper); await Promise.resolve(); // NEW
    assert.deepEqual(reasons, ['modal']); assert.equal(f.element.hidden, true); wrapper.remove(); await Promise.resolve(); assert.equal(f.element.hidden, true); popup.open(); assert.equal(f.element.hidden, false); popup.dispose(); // NEW
}); // NEW
function editable(t, decide, saveResult = true, panningHandler) { // NEW
    const f = fixture(t); f.w.eval(source('trellis-editing-holds')); const cell = { id: 'task' }, other = { id: 'other' }, root = {}, selected = [cell], saves = []; // NEW
    let current = selected; const selection = { setCells(next) { current = next; } }, graph = { container: f.owner, panningHandler, getSelectionModel: () => selection, getSelectionCells: () => current, getModel: () => ({ getRoot: () => root }) }; // NEW
    const ui = { editor: { graph } }, holds = f.w.TrellisEditingHolds.create(ui, { isCollaborative: () => false, status() {}, decide }); // NEW
    graph.__trellisSharing = { registerObjectForm: holds.registerForm }; let guard, valid = true; // NEW
    const input = f.element.querySelector('input'), popup = f.w.TrellisPopup.create({ element: f.element, owner: f.owner, anchor: f.anchor, boundary: f.owner, requestClose: (...args) => guard.requestClose(...args) }); // NEW
    guard = f.w.TrellisPopup.editor({ ui, element: f.element, popup, cells: [cell], title: 'assignments', capture: () => ({ value: input.value }), restore: value => { input.value = value.value; }, save: () => { saves.push(input.value); return saveResult; }, valid: () => valid, returnFocus: () => f.anchor.focus(), discard() { guard.dispose(); popup.hide(); } }); // NEW
    popup.open(); input.value = 'draft'; input.dispatchEvent(new f.w.Event('input', { bubbles: true })); // NEW
    return { ...f, input, popup, guard, saves, graph, selection, cell, other, invalidate() { valid = false; } }; // NEW
} // NEW
test('automatic hiding retains the draft and Apply commits through the existing editor guard', async t => { // NEW
    const f = editable(t, () => { throw Error('Scrolling must not prompt'); }); await f.guard.requestClose('anchor-hidden'); // NEW
    assert.equal(f.element.hidden, true); assert.equal(f.guard.dirty(), true); f.popup.open(); assert.equal(f.input.value, 'draft'); // NEW
    assert.equal(await f.guard.commit(), true); assert.deepEqual(f.saves, ['draft']); assert.equal(f.guard.dirty(), false); // NEW
}); // NEW
test('Stay blocks selection changes and Discard resolves them through the existing prompt', async t => { // NEW
    let decision = 'stay'; const f = editable(t, async () => decision); // NEW
    assert.equal(await f.selection.setCells([f.other]), false); assert.equal(f.graph.getSelectionCells()[0], f.cell); assert.equal(f.element.hidden, false); assert.equal(f.input.value, 'draft'); // NEW
    decision = 'discard'; await f.selection.setCells([f.other]); assert.equal(f.graph.getSelectionCells()[0], f.other); assert.equal(f.input.value, 'original'); assert.deepEqual(f.saves, []); // NEW
}); // NEW
test('failed Commit retains the draft and invalid contexts cannot commit', async t => { // NEW
    const f = editable(t, async () => 'commit', false); assert.equal(await f.guard.requestClose('escape'), false); // NEW
    assert.equal(f.element.hidden, false); assert.equal(f.input.value, 'draft'); assert.equal(f.guard.dirty(), true); // NEW
    f.invalidate(); assert.equal(await f.guard.commit(), false); assert.deepEqual(f.saves, ['draft']); // NEW
}); // NEW

test('outside actions wait for the existing decision and replay once after Commit', async t => { // NEW
    const f = editable(t, async () => 'commit'), button = f.doc.createElement('button'); f.doc.body.append(button); let clicks = 0; button.onclick = () => clicks++; // NEW
    f.input.focus(); button.dispatchEvent(new f.w.MouseEvent('pointerdown', { bubbles: true, cancelable: true })); button.click(); // NEW
    assert.equal(clicks, 0); await new Promise(resolve => f.w.setTimeout(resolve, 25)); assert.equal(clicks, 1); assert.deepEqual(f.saves, ['draft']); // NEW
}); // NEW
test('outside focus followed by Stay returns to the popup field without another prompt', async t => { // NEW
    let decisions = 0; const f = editable(t, async () => { decisions++; return 'stay'; }), other = f.doc.createElement('input'); f.doc.body.append(other); // NEW
    f.input.focus(); other.focus(); await new Promise(resolve => f.w.setTimeout(resolve, 25)); assert.equal(f.doc.activeElement, f.input); assert.equal(decisions, 1); // NEW
}); // NEW

test('removing an owner retires a dirty draft without prompting during teardown', async t => { // NEW
    const f = editable(t, () => { throw Error('Teardown must not prompt'); }); f.owner.remove(); await Promise.resolve(); // NEW
    assert.equal(f.element.hidden, true); assert.equal(f.guard.active(), false); assert.deepEqual(f.saves, []); // NEW
}); // NEW
test('an author change invalidates a retained draft and prevents stale restoration', async t => { // NEW
    const f = editable(t, () => { throw Error('An obsolete author cannot choose Commit'); }); await f.guard.requestClose('anchor-hidden'); // NEW
    f.graph.__trellisUsers = { getCurrentUser: () => ({ id: 'new-author' }) }; assert.equal(f.guard.active(), false); assert.equal(await f.guard.commit(), false); // NEW
    await f.guard.requestClose('outside'); assert.equal(f.element.hidden, true); assert.deepEqual(f.saves, []); // NEW
}); // NEW

test('Escape from a clean editor returns keyboard focus to its launcher', async t => { // NEW
    const f = editable(t, async () => 'stay'); await f.guard.commit(); f.input.focus(); await f.guard.requestClose('escape'); // NEW
    await new Promise(resolve => f.w.setTimeout(resolve, 30)); assert.equal(f.doc.activeElement, f.anchor); // NEW
}); // NEW

test('canvas pan gestures do not prompt and pan events follow the anchor until disposal', async t => { // NEW
    const listeners = new Map(), panning = { addListener: (name, fn) => listeners.set(name, fn), removeListener(fn) { for (const [name, handler] of listeners) if (handler === fn) listeners.delete(name); }, isForcePanningEvent: me => me.getEvent().button === 1 }; // NEW
    const f = editable(t, () => { throw Error('Panning must not prompt'); }, true, panning), initial = f.element.style.left; // NEW
    f.owner.dispatchEvent(new f.w.MouseEvent('pointerdown', { button: 1, bubbles: true, cancelable: true })); assert.equal(f.element.hidden, false); assert.equal(f.guard.dirty(), true); // NEW
    f.anchor.getBoundingClientRect = () => ({ left: 180, right: 260, top: 60, bottom: 90, width: 80, height: 30 }); listeners.get('pan')(); await new Promise(resolve => f.w.setTimeout(resolve, 30)); // NEW
    assert.notEqual(f.element.style.left, initial); await f.guard.requestClose('anchor-hidden'); assert.equal(listeners.size, 0); f.popup.open(); assert.equal(listeners.size, 2); f.guard.dispose(); assert.equal(listeners.size, 0); // NEW
}); // NEW

test('a deferred outside action cannot activate a control disabled during the decision', async t => { // NEW
    let decide; const f = editable(t, () => new Promise(resolve => { decide = resolve; })), button = f.doc.createElement('button'); f.doc.body.append(button); let clicks = 0; button.onclick = () => clicks++; // NEW
    button.dispatchEvent(new f.w.MouseEvent('pointerdown', { bubbles: true, cancelable: true })); button.disabled = true; decide('commit'); // NEW
    await new Promise(resolve => f.w.setTimeout(resolve, 25)); assert.equal(clicks, 0); assert.deepEqual(f.saves, ['draft']); // NEW
}); // NEW
