import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import { JSDOM } from 'jsdom'; // NEW
import { referenceCore as R } from '../src/main/trellis-reference-database.js'; // NEW
import { assertButtonContract } from './helpers/button-contract.cjs'; // CHANGE
const directory = new URL('../drawio/src/main/webapp/plugins/garden_planner_plugins/', import.meta.url); // NEW
/** Supply layout and identity notifications while executing the actual shared Exchange controller. */ // NEW
async function exchangeHarness(t, options = {}) { // NEW
    const h = await harness(t), anchor = h.document.querySelector('#anchor'), statusListeners = new Set(), lockListeners = new Set(), exchangeListeners = new Set(); // CHANGE
    let session = options.signedOut ? null : { identityId: 'alice', generation: 1 }, status = options.status || { qualified: false, reason: 'The Exchange service is not ready.' }, reads = 0; // NEW
    anchor.textContent = 'The Grand Exchange'; anchor.title = 'Open community seed trading and CSA'; anchor.getClientRects = () => anchor.isConnected && !anchor.hidden ? [{}] : []; // NEW
    h.window.trellisIdentity = { getSession: async () => session, onStatus(fn) { statusListeners.add(fn); return () => statusListeners.delete(fn); }, onLocked(fn) { lockListeners.add(fn); return () => lockListeners.delete(fn); } }; // NEW
    h.window.trellisExchange = { async status() { reads++; if (status instanceof Error) throw status; return typeof status === 'function' ? status() : status; }, inbox: options.inbox || (async () => ({ unread: 0, complete: true })), onStatus(fn) { exchangeListeners.add(fn); return () => exchangeListeners.delete(fn); } }; // CHANGE
    const control = h.window.TrellisInventories.bindExchangeButton(anchor, options.getOptions); h.cleanups.push(() => control.dispose()); // CHANGE: retire pending controller work before JSDOM destroys its document.
    return { ...h, anchor, control, statusListeners, lockListeners, exchangeListeners, get reads() { return reads; }, setStatus(value) { status = value; }, changeIdentity(value, locked = false, withPayload = true) { session = value; for (const fn of locked ? lockListeners : statusListeners) fn(withPayload ? { session } : undefined); }, notifyExchange() { for (const fn of exchangeListeners) fn(); } }; // CHANGE
} // NEW

/** Resolve individual bridge reads explicitly so regressions are observed during, rather than after, refresh. */ // CHANGE
function deferred() { // CHANGE
    let resolve, reject; const promise = new Promise((accept, fail) => { resolve = accept; reject = fail; }); return { promise, resolve, reject }; // CHANGE
} // CHANGE

test('the inventory chooser supports both project and personal inventory names', async t => {
    const h = await harness(t);
    h.window.trellisInventories.list = async () => ({ inventories: [
        { diagramId: 'team', name: 'Farm / Project inventory' }, { diagramId: 'old', name: 'Home / My inventory' }
    ] });
    const opening = h.window.TrellisInventories.openSeeds();
    await h.settle();
    const dialog = h.document.querySelector('[role=dialog]');
    assert.match(dialog.textContent, /Choose an inventory/);
    assert.deepEqual([...dialog.querySelectorAll('option')].map(row => row.textContent), ['Farm / Project inventory', 'Home / My inventory']);
    h.button('Close').click();
    await opening;
});

test('seed actions lock before loading activation and cannot be duplicated or closed mid-activation', async t => { // NEW
    const h = await harness(t); await h.window.TrellisInventories.openSeeds(); const gate = deferred(); // NEW
    h.window.TrellisLoading = { begin: () => ({ ready: gate.promise, finish: async () => {} }), clearInput() {} }; // NEW
    const dialog = h.document.querySelector('[role=dialog]'); h.button('Save').click(); h.button('Save').click(); h.button('Close').click(); // NEW
    assert.equal(dialog.isConnected, true, 'a pending activation owns the action lock'); gate.resolve(); await h.settle(); await h.settle(); // NEW
    assert.equal(h.saves.length, 1); // NEW
}); // NEW

test('graph-backed seed saves refresh the editor snapshot before another save', async t => { // NEW
    const h = await harness(t), snapshot = await h.window.trellisInventories.read(), writes = []; // NEW
    h.window.TrellisOwnerWorkspace = { open: async () => ({ snapshot, gardenRef: snapshot.garden, managed: true, async save(command) { writes.push(structuredClone(command)); snapshot.seeds = h.window.TrellisSeedsCore.normalize({ ...snapshot.seeds, items: command.items }); return snapshot; } }) }; // NEW: match the production workspace's top-level snapshot replacement.
    await h.window.TrellisInventories.openSeeds({ garden: { id: 'garden' }, ui: { editor: { graph: {} } } }); // NEW
    const quantity = () => h.document.querySelectorAll('tbody input')[1]; quantity().value = '50'; quantity().dispatchEvent(new h.window.Event('change')); h.button('Save').click(); await h.settle(); await h.settle(); // NEW
    assert.equal(snapshot.seeds.items[0].seeds, 50); assert.equal(quantity().value, '50'); h.button('Save').click(); await h.settle(); await h.settle(); // NEW
    assert.equal(writes[1].items[0].seeds, 50); // NEW
}); // NEW

test('inventory creation, saving, and dismissal use semantic action variants', async t => { // CHANGE
    const h = await harness(t, { styles: true }); await h.window.TrellisInventories.openSeeds(); await h.settle(); // CHANGE
    const dialog = h.document.querySelector('[role="dialog"]'); assertButtonContract(dialog); // CHANGE
    assert.equal(h.button('Save').dataset.trellisButtonVariant, 'add'); assert.equal(h.button('Add seed definition').dataset.trellisButtonVariant, 'add'); assert.equal(h.button('Close').dataset.trellisButtonVariant, 'close'); // CHANGE
}); // CHANGE

test('technical save failures show a readable message while retaining editable inventory and the original diagnostic', async t => { // CHANGE
    const h = await harness(t), originalSave = h.window.trellisInventories.saveSeeds, error = new TypeError('Cannot read properties of undefined (reading schema)'); // CHANGE
    h.window.trellisInventories.saveSeeds = async () => { throw error; }; await h.window.TrellisInventories.openSeeds(); // CHANGE
    const stock = h.document.querySelectorAll('tbody input')[1]; stock.value = '50'; stock.dispatchEvent(new h.window.Event('change')); h.button('Save').click(); await h.settle(); await h.settle(); // CHANGE
    assert.match(h.document.querySelector('[role=status]').textContent, /Could not complete this inventory or Exchange action/); assert.equal(stock.value, '50'); // CHANGE
    assert.equal(error.message, 'Cannot read properties of undefined (reading schema)'); assert.equal(h.document.querySelector('#underlying').value, 'Unsaved plan draft'); // CHANGE
    h.window.trellisInventories.saveSeeds = originalSave; h.button('Save').click(); await h.settle(); await h.settle(); assert.equal(h.saves.length, 1); // CHANGE
}); // CHANGE
async function harness(t, options = {}) { // NEW
    const dom = new JSDOM('<!doctype html><body><button id="anchor">Inventories ▾</button><input id="underlying" value="Unsaved plan draft"></body>', { runScripts: 'outside-only', url: 'https://trellis.test/' }), cleanups = []; t.after(() => { cleanups.forEach(dispose => dispose()); dom.window.close(); }); // CHANGE
    const window = dom.window, document = window.document, alerts = [], saves = []; // NEW
    let confirmations = 0, fail = options.fail || false; window.alert = message => alerts.push(message); window.confirm = () => { confirmations++; return options.confirm !== false; }; // NEW
    const references = R.capture({ schema: { Plants: { columns: [{ name: 'plant_id', type: 'INTEGER', pk: 1 }, { name: 'plant_name', type: 'TEXT', pk: 0 }], pk: ['plant_id'], foreignKeys: [] } }, tables: { Plants: [{ plant_id: 1, plant_name: 'Tomato' }] } }); // NEW
    const cropRef = Object.keys(references.bindings)[0], garden = { diagramId: 'diagram', pageId: 'page', gardenId: 'garden', name: 'Garden' }; // NEW
    for (const name of ['Trellis_Allocation_Core.js', 'Trellis_Seeds_Core.js', 'Trellis_Exchange_Core.js']) window.eval(await fs.readFile(new URL(name, directory), 'utf8')); // NEW
    window.TrellisReferenceCore = R; // NEW
    window.eval(await fs.readFile(new URL('../../js/trellis-personal-preferences.js', directory), 'utf8')); // NEW
    window.eval(await fs.readFile(new URL('../../js/trellis-ui-messages.js', directory), 'utf8')); // CHANGE: exercise the shipped presentation boundary with real Exchange forms.
    if (options.styles) { window.Draw = { loadPlugin() {} }; window.eval(await fs.readFile(new URL('Trellis_UI_Cleanup.js', directory), 'utf8')); } // NEW
    let seeds = window.TrellisSeedsCore.normalize({ version: 1, initialized: true, items: [{ cropRef, seeds: 100 }] }); // NEW
    window.trellisInventories = { async list() { return { gardens: options.gardens || [garden] }; }, async read() { return { garden, seeds, plans: options.plans || { 2026: { year: 2026, crops: [{ cropRef, seedsReq: 40 }] } }, references, canEdit: options.canEdit !== false, inventoryPending: options.inventoryPending === true }; }, async saveSeeds(input) { saves.push(input); if (fail) throw new Error('The seed inventory changed. Reconcile the latest stock.'); seeds = window.TrellisSeedsCore.normalize({ ...seeds, items: input.items }); } }; // CHANGE
    window.eval(await fs.readFile(new URL('../../js/trellis-garden-picker.js', directory), 'utf8'));
    await window.eval(await fs.readFile(new URL('Trellis_Inventories.js', directory), 'utf8')); // NEW
    const button = text => [...document.querySelectorAll('button')].find(node => node.textContent === text); // NEW
    const settle = () => new Promise(resolve => setTimeout(resolve, 0)); // NEW
    return { window, document, saves, alerts, button, settle, cleanups, get confirmations() { return confirmations; }, setFailure: value => { fail = value; } }; // CHANGE
} // NEW
test('inventory dropdown exposes Equipment and Seeds and Escape returns focus to its anchor', async t => { // NEW
    const h = await harness(t), anchor = h.document.querySelector('#anchor'); // NEW
    h.window.TrellisInventories.showMenu(anchor); assert.deepEqual([...h.document.querySelector('[role="menu"]').children].map(node => node.textContent), ['Equipment', 'Seeds']); // NEW
    h.button('Seeds').dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); assert.equal(h.document.querySelector('[role="menu"]'), null); assert.equal(h.document.activeElement, anchor); // NEW
}); // NEW
test('inventory menus toggle one instance, preserve trigger descendants, and dismiss without stealing outside focus', async t => { // NEW
    const h = await harness(t, { styles: true }), anchor = h.document.querySelector('#anchor'), outside = h.document.querySelector('#underlying'), api = h.window.TrellisInventories; // NEW
    api.closeMenu(undefined); api.closeMenu(anchor); // NEW: toolbar cleanup is safe before any launcher or menu is mounted.
    const child = h.document.createElement('span'); anchor.append(child); anchor.addEventListener('click', () => api.showMenu(anchor)); // NEW
    child.click(); let menu = h.document.querySelector('[role=menu]'); assert.equal(menu.style.borderRadius, '6px'); assert.equal(menu.style.top, '4px'); // NEW
    assert.equal(anchor.getAttribute('aria-expanded'), 'true'); assert.equal(anchor.getAttribute('aria-controls'), menu.id); // NEW
    assert.ok([...menu.children].every(item => item.getAttribute('data-trellis-button-variant') === 'open')); // NEW
    child.dispatchEvent(new h.window.Event('pointerdown', { bubbles: true })); anchor.focus(); assert.ok(menu.isConnected); child.click(); assert.equal(menu.isConnected, false); // NEW
    assert.equal(anchor.getAttribute('aria-expanded'), 'false'); assert.equal(anchor.hasAttribute('aria-controls'), false); // NEW
    const other = h.document.createElement('button'); h.document.body.append(other); api.showMenu(anchor); menu = h.document.querySelector('[role=menu]'); api.showMenu(other); // NEW
    assert.equal(menu.isConnected, false); assert.equal(h.document.querySelectorAll('[role=menu]').length, 1); api.closeMenu(anchor); assert.ok(h.document.querySelector('[role=menu]')); // NEW
    outside.focus(); assert.equal(h.document.querySelector('[role=menu]'), null); assert.equal(h.document.activeElement, outside); // NEW
    api.showMenu(anchor); outside.dispatchEvent(new h.window.Event('pointerdown', { bubbles: true })); assert.equal(h.document.querySelector('[role=menu]'), null); // NEW
    api.showMenu(anchor); let bubbled = false; h.document.addEventListener('keydown', () => { bubbled = true; }); // NEW
    const escape = new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }); h.button('Seeds').dispatchEvent(escape); // NEW
    assert.equal(escape.defaultPrevented, true); assert.equal(bubbled, false); assert.equal(h.document.activeElement, anchor); // NEW
}); // NEW
test('inventory dismissal releases capture listeners and each item opens once after its menu closes', async t => { // NEW
    const h = await harness(t), api = h.window.TrellisInventories, anchor = h.document.querySelector('#anchor'), listeners = new Map(); // NEW
    const add = h.document.addEventListener.bind(h.document), remove = h.document.removeEventListener.bind(h.document); // NEW
    h.document.addEventListener = (type, handler, capture) => { if (capture === true) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(handler); } add(type, handler, capture); }; // NEW
    h.document.removeEventListener = (type, handler, capture) => { if (capture === true) listeners.get(type)?.delete(handler); remove(type, handler, capture); }; // NEW
    for (let count = 0; count < 3; count++) { api.showMenu(anchor); api.closeMenu(anchor); } assert.ok([...listeners.values()].every(set => set.size === 0)); // NEW
    let equipment = 0, reads = 0; const read = h.window.trellisInventories.read, first = { gardenId: 'first' }, current = { gardenId: 'current' }; // NEW
    h.window.trellisInventories.read = async input => { assert.equal(h.document.querySelector('[role=menu]'), null); assert.equal(input.garden, reads === 0 ? first : current); reads++; return read(input); }; // NEW
    h.window.TrellisEquipmentEditor = { open() { equipment++; } }; // NEW
    api.showMenu(anchor, { gardenRef: first }); h.button('Equipment').click(); await h.settle(); assert.equal(equipment, 1); assert.equal(reads, 1); // NEW
    api.showMenu(anchor, { gardenRef: current }); h.button('Seeds').click(); await h.settle(); assert.equal(h.document.querySelectorAll('[role=dialog]').length, 1); assert.equal(reads, 2); // NEW
    assert.ok([...listeners.values()].every(set => set.size === 0)); // NEW
}); // NEW
test('unavailable Exchange remains focusable and explains sign-in on focus, hover, and click without opening', async t => { // NEW
    const h = await exchangeHarness(t, { signedOut: true }); // NEW
    assert.equal(h.anchor.getAttribute('aria-disabled'), 'true'); assert.equal(h.anchor.disabled, false); await h.control.refresh(); assert.equal(h.reads, 0); // NEW
    h.anchor.focus(); let tooltip = h.document.querySelector('[role="tooltip"]'); assert.match(tooltip.textContent, /Log in/); assert.equal(h.anchor.getAttribute('aria-describedby'), tooltip.id); // NEW
    h.anchor.dispatchEvent(new h.window.MouseEvent('mouseleave')); await new Promise(resolve => setTimeout(resolve, 140)); assert.ok(tooltip.isConnected, 'Keyboard focus keeps the explanation visible'); // NEW
    const escape = new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }); h.anchor.dispatchEvent(escape); assert.equal(escape.defaultPrevented, true); assert.equal(tooltip.isConnected, false); assert.equal(h.document.activeElement, h.anchor); // NEW
    h.anchor.blur(); h.anchor.dispatchEvent(new h.window.MouseEvent('mouseenter')); assert.ok(tooltip.isConnected); // NEW
    h.anchor.dispatchEvent(new h.window.MouseEvent('mouseleave')); tooltip.dispatchEvent(new h.window.MouseEvent('mouseenter')); await new Promise(resolve => setTimeout(resolve, 140)); assert.ok(tooltip.isConnected, 'The explanation is hoverable across the gap'); // NEW
    tooltip.dispatchEvent(new h.window.MouseEvent('mouseleave')); await new Promise(resolve => setTimeout(resolve, 140)); assert.equal(tooltip.isConnected, false); // NEW
    h.anchor.click(); await h.settle(); assert.ok(tooltip.isConnected); assert.equal(h.document.querySelector('[role="dialog"]'), null); // NEW
    h.document.querySelector('#underlying').dispatchEvent(new h.window.Event('pointerdown', { bubbles: true })); assert.equal(tooltip.isConnected, false); assert.equal(h.anchor.hasAttribute('aria-describedby'), false); // NEW
}); // NEW
test('ready Exchange opens once with current options without requiring a city or garden setup', async t => { // NEW
    const resolved = []; let garden = { id: 'first' }; // NEW
    const h = await exchangeHarness(t, { status: { qualified: true, currency: '' }, getOptions: () => { resolved.push(garden); return { garden }; } }); await h.control.refresh(); // NEW
    assert.equal(h.anchor.getAttribute('aria-disabled'), 'false'); garden = { id: 'second' }; h.anchor.click(); h.anchor.click(); await h.settle(); // NEW
    assert.deepEqual(resolved, [garden]); assert.equal(h.document.querySelectorAll('[role="dialog"]').length, 1); assert.match(h.document.querySelector('[role="dialog"]').textContent, /Choose a currency in User Preferences/); // NEW
    assert.equal(h.document.querySelector('[role="tooltip"]'), null); assert.equal(h.anchor.title, 'Open community seed trading and CSA'); // NEW
}); // NEW
test('activation rechecks readiness and status failures remain grey and recover on window focus', async t => { // NEW
    const h = await exchangeHarness(t, { status: { qualified: true } }); await h.control.refresh(); // NEW
    h.setStatus({ qualified: false, reason: '<img src=x onerror=alert(1)> Service is unavailable.' }); h.anchor.click(); await h.settle(); // NEW
    assert.equal(h.document.querySelector('[role="dialog"]'), null); assert.match(h.document.querySelector('[role="tooltip"]').textContent, /<img/); assert.equal(h.document.querySelector('img'), null); // NEW
    h.setStatus(new Error('Connection lost. Try again.')); await h.control.refresh(); assert.match(h.document.querySelector('[role="tooltip"]').textContent, /Unable to check.*Connection lost/); // NEW
    h.setStatus({ qualified: true }); h.window.dispatchEvent(new h.window.Event('focus')); await h.settle(); assert.equal(h.anchor.getAttribute('aria-disabled'), 'false'); assert.equal(h.document.querySelector('[role="tooltip"]'), null); // NEW
}); // NEW
test('a newly unavailable focus check explains itself, and dismissal survives its pending result', async t => { // NEW
    const h = await exchangeHarness(t, { status: { qualified: true } }); await h.control.refresh(); h.setStatus({ qualified: false, reason: 'Service is offline.' }); h.anchor.focus(); await h.settle(); // NEW
    assert.match(h.document.querySelector('[role="tooltip"]').textContent, /offline/); // NEW
    let finish; h.setStatus(() => new Promise(resolve => { finish = resolve; })); h.anchor.dispatchEvent(new h.window.MouseEvent('mouseenter')); await h.settle(); // NEW
    h.anchor.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); finish({ qualified: false, reason: 'Still offline.' }); await h.settle(); assert.equal(h.document.querySelector('[role="tooltip"]'), null); // NEW
    h.setStatus({ qualified: false, reason: 'Service is offline.' }); h.anchor.click(); await h.settle(); h.document.querySelector('#underlying').focus(); h.anchor.dispatchEvent(new h.window.MouseEvent('mouseleave')); await new Promise(resolve => setTimeout(resolve, 140)); assert.equal(h.document.querySelector('[role="tooltip"]'), null, 'Tabbing away releases a click-opened explanation'); // NEW
}); // NEW
test('missing bridges and unfinished qualification explain availability without exposing internal prerequisites', async t => { // NEW
    const h = await exchangeHarness(t); delete h.window.trellisExchange; await h.control.refresh(); h.anchor.click(); await h.settle(); assert.match(h.document.querySelector('[role="tooltip"]').textContent, /unavailable in this build/); // NEW
    h.window.trellisExchange = { status: async () => ({ qualified: false, reason: 'The Grand Exchange is awaiting qualified coordinator peer and community synchronization, garden authorization, and durable inventory reservation receipts.' }) }; // NEW
    await h.control.refresh(); assert.match(h.document.querySelector('[role="tooltip"]').textContent, /app update/); assert.doesNotMatch(h.document.querySelector('[role="tooltip"]').textContent, /coordinator|receipts/); // NEW
}); // NEW
test('identity invalidation cancels an in-flight activation and discards late readiness results', async t => { // NEW
    let finish; const h = await exchangeHarness(t, { status: () => new Promise(resolve => { finish = resolve; }) }); await h.settle(); // NEW
    h.anchor.focus(); h.anchor.click(); const reads = h.reads; h.anchor.dispatchEvent(new h.window.MouseEvent('mouseenter')); assert.equal(h.reads, reads, 'Interaction reads are coalesced'); // NEW
    h.changeIdentity(null, true); await h.settle(); finish({ qualified: true }); await h.settle(); // NEW
    assert.equal(h.anchor.getAttribute('aria-disabled'), 'true'); assert.equal(h.document.querySelector('[role="dialog"]'), null); // NEW
    assert.match(h.document.querySelector('[role="tooltip"]').textContent, /Log in/, 'Identity invalidation updates the focused explanation'); // NEW
    h.setStatus({ qualified: true }); h.changeIdentity({ identityId: 'bob', generation: 2 }); await h.settle(); assert.equal(h.anchor.getAttribute('aria-disabled'), 'false'); // NEW
}); // NEW
test('hiding or disposing Exchange removes explanations and prevents detached pending activations', async t => { // NEW
    const h = await exchangeHarness(t); await h.control.refresh(); h.anchor.setAttribute('aria-describedby', 'existing-help'); h.anchor.focus(); assert.match(h.anchor.getAttribute('aria-describedby'), /existing-help trellis-exchange/); // NEW
    h.control.dismiss(); assert.equal(h.anchor.getAttribute('aria-describedby'), 'existing-help'); assert.equal(h.document.querySelector('[role="tooltip"]'), null); // NEW
    let finish; h.setStatus(() => new Promise(resolve => { finish = resolve; })); h.anchor.click(); await h.settle(); h.anchor.hidden = true; h.control.dismiss(); h.anchor.hidden = false; finish({ qualified: true }); await h.settle(); assert.equal(h.document.querySelector('[role="dialog"]'), null, 'An immediate reopen cannot revive a hidden surface activation'); // NEW
    h.anchor.hidden = false; h.control.dispose(); h.control.dispose(); assert.equal(h.statusListeners.size, 0); assert.equal(h.lockListeners.size, 0); h.anchor.click(); h.anchor.focus(); await h.settle(); assert.equal(h.document.querySelector('[role="tooltip"]'), null); // NEW
    const other = await exchangeHarness(t, { status: () => new Promise(resolve => { finish = resolve; }) }); await other.settle(); other.anchor.click(); other.control.dispose(); finish({ qualified: true }); await other.settle(); assert.equal(other.document.querySelector('[role="dialog"]'), null); assert.equal(other.anchor.getAttribute('aria-disabled'), 'true'); // NEW
}); // NEW

test('routine Exchange and same-session hints retain the confirmed badge and coalesce a follow-up without DOM churn', async t => { // CHANGE
    const ready = { qualified: true, identityId: 'alice', workflows: { activity: true } }; // CHANGE
    const h = await exchangeHarness(t, { status: ready, inbox: async () => ({ unread: 4, complete: false }) }); await h.control.refresh(); h.anchor.focus(); await h.control.refresh(); // CHANGE
    const changes = [], observer = new h.window.MutationObserver(records => changes.push(...records)); observer.observe(h.anchor, { attributes: true, childList: true, subtree: true, characterData: true }); t.after(() => observer.disconnect()); // CHANGE
    const checks = []; h.setStatus(() => { const check = deferred(); checks.push(check); return check.promise; }); h.notifyExchange(); await h.settle(); // CHANGE
    for (let count = 0; count < 4; count++) { h.notifyExchange(); h.changeIdentity({ identityId: 'alice', generation: 1 }); } // CHANGE
    const completion = h.control.refresh(); assert.equal(checks.length, 1); assert.equal(h.anchor.getAttribute('aria-disabled'), 'false'); assert.equal(h.anchor.textContent, 'The Grand Exchange (4+)'); // CHANGE
    checks[0].resolve(ready); await h.settle(); assert.equal(checks.length, 2); assert.equal(h.document.activeElement, h.anchor); assert.equal(h.document.querySelector('[role=tooltip]'), null); // CHANGE
    checks[1].resolve(ready); assert.equal(await completion, true); await h.settle(); assert.equal(checks.length, 2); assert.equal(changes.length, 0, 'Unchanged results must leave the button DOM intact'); // CHANGE
    h.control.dispose(); assert.equal(h.exchangeListeners.size, 0); // CHANGE
}); // CHANGE

test('routine refresh preserves the focused unavailable explanation until the completed result changes it', async t => { // CHANGE
    const h = await exchangeHarness(t); await h.control.refresh(); h.anchor.focus(); await h.control.refresh(); // CHANGE
    const tooltip = h.document.querySelector('[role=tooltip]'), previous = tooltip.textContent, check = deferred(); h.setStatus(() => check.promise); h.notifyExchange(); await h.settle(); // CHANGE
    assert.equal(tooltip.textContent, previous); assert.ok(tooltip.isConnected); assert.equal(h.document.activeElement, h.anchor); // CHANGE
    check.resolve({ qualified: false, reason: 'Coordinator disconnected.' }); await h.control.refresh(); assert.equal(tooltip.textContent, 'Coordinator disconnected.'); // CHANGE
    h.setStatus({ qualified: true }); h.notifyExchange(); await h.control.refresh(); assert.equal(h.anchor.getAttribute('aria-disabled'), 'false'); assert.equal(tooltip.isConnected, false); // CHANGE
}); // CHANGE

test('session, status and required inbox failures disable Exchange atomically and clear obsolete badges', async t => { // CHANGE
    const ready = { qualified: true, identityId: 'alice', workflows: { activity: true } }, h = await exchangeHarness(t, { status: ready, inbox: async () => ({ unread: 3 }) }); await h.control.refresh(); // CHANGE
    const getSession = h.window.trellisIdentity.getSession, inbox = h.window.trellisExchange.inbox; // CHANGE
    for (const failure of ['session', 'status', 'inbox']) { // CHANGE
        const check = deferred(); if (failure === 'session') h.window.trellisIdentity.getSession = () => check.promise; else if (failure === 'status') h.setStatus(() => check.promise); else h.window.trellisExchange.inbox = () => check.promise; // CHANGE
        h.notifyExchange(); await h.settle(); assert.equal(h.anchor.getAttribute('aria-disabled'), 'false'); assert.match(h.anchor.textContent, /\(3\)/); // CHANGE
        check.reject(new Error(failure + ' failed')); assert.equal(await h.control.refresh(), false); assert.equal(h.anchor.textContent, 'The Grand Exchange'); assert.equal(h.anchor.getAttribute('aria-disabled'), 'true'); // CHANGE
        h.anchor.click(); await h.settle(); assert.equal(h.document.querySelector('[role=dialog]'), null); assert.match(h.document.querySelector('[role=tooltip]').textContent, /Unable to check/); // CHANGE
        h.window.trellisIdentity.getSession = getSession; h.window.trellisExchange.inbox = inbox; h.setStatus(ready); h.notifyExchange(); await h.control.refresh(); assert.equal(h.anchor.getAttribute('aria-disabled'), 'false'); assert.match(h.anchor.textContent, /\(3\)/); // CHANGE
    } // CHANGE
}); // CHANGE

test('activation waits for a hinted follow-up and opens once only after the final successful check', async t => { // CHANGE
    const h = await exchangeHarness(t, { status: { qualified: true } }); await h.control.refresh(); const checks = []; // CHANGE
    h.setStatus(() => { const check = deferred(); checks.push(check); return check.promise; }); h.notifyExchange(); await h.settle(); h.anchor.click(); h.anchor.click(); h.notifyExchange(); // CHANGE
    checks[0].resolve({ qualified: true }); await h.settle(); assert.equal(checks.length, 2); assert.equal(h.document.querySelector('[role=dialog]'), null); // CHANGE
    checks[1].resolve({ qualified: false, reason: 'Offline now.' }); await h.control.refresh(); await h.settle(); assert.equal(h.document.querySelector('[role=dialog]'), null); assert.match(h.document.querySelector('[role=tooltip]').textContent, /Offline now/); // CHANGE
    h.anchor.click(); await h.settle(); h.anchor.click(); checks[2].resolve({ qualified: true }); await h.control.refresh(); await h.settle(); assert.equal(h.document.querySelectorAll('[role=dialog]').length, 1); // CHANGE
}); // CHANGE

test('a status hint arriving as a result renders is not lost and still gates activation', async t => { // CHANGE
    const h = await exchangeHarness(t); await h.control.refresh(); const checks = []; h.setStatus(() => { const check = deferred(); checks.push(check); return check.promise; }); // CHANGE
    const observer = new h.window.MutationObserver(() => { observer.disconnect(); h.notifyExchange(); }); observer.observe(h.anchor, { attributes: true, attributeFilter: ['aria-disabled'] }); h.cleanups.push(() => observer.disconnect()); // CHANGE
    h.anchor.click(); await h.settle(); checks[0].resolve({ qualified: true }); await h.settle(); assert.equal(checks.length, 2); assert.equal(h.document.querySelector('[role=dialog]'), null); // CHANGE
    checks[1].resolve({ qualified: false, reason: 'Disconnected before opening.' }); await h.control.refresh(); await h.settle(); assert.equal(h.document.querySelector('[role=dialog]'), null); assert.match(h.document.querySelector('[role=tooltip]').textContent, /Disconnected before opening/); // CHANGE
}); // CHANGE

test('session changes cancel old badge reads and activations, including same-identity re-login and payload-free notifications', async t => { // CHANGE
    for (const next of [{ identityId: 'bob', generation: 2 }, { identityId: 'alice', generation: 2 }, null]) { // CHANGE
        const ready = { qualified: true, identityId: 'alice', workflows: { activity: true } }, h = await exchangeHarness(t, { status: ready, inbox: async () => ({ unread: 5 }) }); await h.control.refresh(); // CHANGE
        const old = deferred(); h.window.trellisExchange.inbox = () => old.promise; h.anchor.click(); await h.settle(); // CHANGE
        const current = deferred(); h.setStatus(() => current.promise); h.changeIdentity(next, false, next?.identityId !== 'bob'); await h.settle(); // CHANGE
        assert.equal(h.anchor.getAttribute('aria-disabled'), 'true'); assert.equal(h.anchor.textContent, 'The Grand Exchange'); // CHANGE
        old.resolve({ unread: 99 }); await h.settle(); assert.equal(h.document.querySelector('[role=dialog]'), null); assert.equal(h.anchor.textContent, 'The Grand Exchange'); // CHANGE
        if (next) { current.resolve({ qualified: true, identityId: next.identityId }); await h.control.refresh(); assert.equal(h.anchor.getAttribute('aria-disabled'), 'false'); } // CHANGE
        else { h.anchor.click(); await h.settle(); assert.match(h.document.querySelector('[role=tooltip]').textContent, /Log in/); } // CHANGE
        h.control.dispose(); // CHANGE
    } // CHANGE
}); // CHANGE

test('same-session notifications preserve an interactive signed-out login prompt', async t => { // CHANGE
    const h = await exchangeHarness(t, { signedOut: true, getOptions: () => ({ onLoginRequired: async () => {} }) }); await h.control.refresh(); h.anchor.click(); await h.settle(); // CHANGE
    const popover = h.document.querySelector('[role=dialog]'), login = popover.querySelector('button'); assert.equal(h.document.activeElement, login); // CHANGE
    h.notifyExchange(); h.changeIdentity(null); await h.control.refresh(); assert.ok(popover.isConnected); assert.equal(h.document.activeElement, login); // CHANGE
}); // CHANGE
test('seed edits preserve the underlying plan, save current stock, and update the base for subsequent saves', async t => { // NEW
    const h = await harness(t); h.document.querySelector('#underlying').focus(); // NEW
    await h.window.TrellisInventories.openSeeds(); // NEW
    const dialog = h.document.querySelector('[role="dialog"]'), row = dialog.querySelector('tbody tr'); assert.match(row.textContent, /Tomato/); assert.match(row.textContent, /40/); // NEW
    let quantity = row.querySelectorAll('input')[1]; quantity.value = '70'; quantity.dispatchEvent(new h.window.Event('change')); // NEW
    h.button('Save').click(); await h.settle(); await h.settle(); assert.equal(h.saves[0].items[0].seeds, 70); // NEW
    quantity = dialog.querySelectorAll('tbody tr input')[1]; quantity.value = '60'; quantity.dispatchEvent(new h.window.Event('change')); // NEW
    h.button('Save').click(); await h.settle(); await h.settle(); assert.equal(h.saves[1].base.items[0].seeds, 70); // NEW
    assert.equal(h.document.querySelector('#underlying').value, 'Unsaved plan draft'); // NEW
    h.button('Close').click(); assert.equal(h.document.querySelector('[role="dialog"]'), null); assert.equal(h.document.activeElement.id, 'underlying'); // NEW
}); // NEW
test('inventory opened outside the editor credits explicit workspace selection and accepted saves only', async t => {
    const h = await harness(t, { fail: true }), actions = [];
    h.window.Trellis ||= {};
    h.window.Trellis.quickstart = { captureTask: action => action, completeTask: action => actions.push(action) };
    await h.window.TrellisInventories.openSeeds();
    assert.deepEqual(actions, []);
    const picker = [...h.document.querySelectorAll('select')].find(node => node.options[0]?.textContent === 'Choose a crop / variety');
    picker.selectedIndex = 1; picker.dispatchEvent(new h.window.Event('change'));
    assert.deepEqual(actions, ['inspect:workspace']);
    h.button('Save').click(); await h.settle(); await h.settle();
    assert.deepEqual(actions, ['inspect:workspace']);
    h.setFailure(false); h.button('Save').click(); await h.settle(); await h.settle();
    assert.deepEqual(actions, ['inspect:workspace', 'inventory-saved']);
});

test('stale-save errors retain edits, retry remains possible, and Escape respects the dirty draft', async t => { // NEW
    const h = await harness(t, { fail: true, confirm: false }); await h.window.TrellisInventories.openSeeds(); // NEW
    const dialog = h.document.querySelector('[role="dialog"]'); let quantity = dialog.querySelectorAll('tbody tr input')[1]; quantity.value = '45'; quantity.dispatchEvent(new h.window.Event('change')); // NEW
    h.button('Save').click(); await h.settle(); assert.match(dialog.querySelector('[role="status"]').textContent, /changed/); // NEW
    quantity = dialog.querySelectorAll('tbody tr input')[1]; assert.equal(quantity.value, '45'); // NEW
    dialog.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); assert.equal(h.confirmations, 1); assert.equal(dialog.isConnected, true); // NEW
    h.setFailure(false); h.button('Save').click(); await h.settle(); await h.settle(); assert.match(dialog.querySelector('[role="status"]').textContent, /saved/); // NEW
}); // NEW
test('weight conversion keeps canonical seed stock stable and read-only inventories expose no Save action', async t => { // NEW
    const h = await harness(t); await h.window.TrellisInventories.openSeeds(); // NEW
    let row = h.document.querySelector('tbody tr'), unit = row.querySelector('select'); unit.value = 'g'; unit.dispatchEvent(new h.window.Event('change')); // NEW
    row = h.document.querySelector('tbody tr'); const conversion = row.querySelector('input'); conversion.value = '20'; conversion.dispatchEvent(new h.window.Event('change')); // NEW
    row = h.document.querySelector('tbody tr'); assert.equal(row.querySelectorAll('input')[1].value, '5'); // NEW
    h.button('Save').click(); await h.settle(); await h.settle(); assert.equal(h.saves[0].items[0].seeds, 100); assert.equal(h.saves[0].items[0].seedsPerUnit, 20); // NEW
    const other = await harness(t, { canEdit: false }); await other.window.TrellisInventories.openSeeds(); assert.equal(other.button('Save'), undefined); assert.equal([...other.document.querySelectorAll('tbody input,tbody select')].every(node => node.disabled), true); // NEW
}); // NEW
test('canceling a multiple-garden picker, including Escape, leaves no pending inventory dialog', async t => { // NEW
    const h = await harness(t, { gardens: [{ diagramId: 'a', gardenId: 'a', name: 'A' }, { diagramId: 'b', gardenId: 'b', name: 'B' }] }); // NEW
    const pending = h.window.TrellisInventories.openSeeds(); await h.settle(); const picker = h.document.querySelector('[role="dialog"]'); // NEW
    picker.dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await pending; assert.equal(h.document.querySelector('[role="dialog"]'), null); // NEW
}); // NEW
test('unmapped published crops leave stock editable without manufacturing available surplus', async t => { // NEW
    const h = await harness(t, { plans: { 2026: { year: 2026, crops: [{ plantId: 'unmapped', seedsReq: 40 }] } } }); // NEW
    await h.window.TrellisInventories.openSeeds(); // NEW
    const dialog = h.document.querySelector('[role="dialog"]'); assert.ok(dialog); // NEW
    assert.match(dialog.textContent, /protection.*unavailable/i); assert.match(dialog.querySelector('tbody').textContent, /Unknown/); // NEW
    assert.equal(h.alerts.length, 0); assert.ok(h.button('Save')); // NEW
}); // NEW
test('project inventory binds equipment to the sole or selected owner garden', async t => {
    const h = await harness(t), bridge = h.window.trellisInventories, project = {diagramId:'project',ownerIdentityId:'owner'};
    const destinations = [{diagramId:'project',pageId:'page',gardenId:'one',name:'One'}];
    const opened = [];
    bridge.read = async ({garden}) => ({garden,equipmentGardens:destinations});
    h.window.TrellisEquipmentEditor = {open(snapshot) {opened.push(snapshot.garden.gardenId);}};
    async function open() {
        h.window.TrellisInventories.showMenu(h.document.querySelector('#anchor'), {gardenRef:project});
        h.button('Equipment').click();
        await h.settle();
    }
    await open();
    assert.deepEqual(opened,['one']);
    destinations.push({...destinations[0],gardenId:'two',name:'Two'});
    await open();
    const options = () => [...h.document.querySelectorAll('.trellis-garden-sources [role=option]')];
    h.document.querySelector('.trellis-garden-source').click();
    assert.deepEqual(options().map(row => row.textContent), ['One', 'Two']);
    options()[1].click();
    h.button('Open equipment').click();
    await h.settle();
    assert.deepEqual(opened,['one','two']);
    for (const name of ['Yard', 'East', 'West', 'Acre']) destinations.push({...destinations[0], gardenId:name, name});
    await open();
    h.document.querySelector('.trellis-garden-source').click();
    assert.deepEqual(options().map(row => row.textContent), ['Acre', 'East', 'One', 'Two', 'West', 'Yard']);
    const search = h.document.querySelector('.trellis-garden-sources input');
    search.value = 'acr';
    search.dispatchEvent(new h.window.Event('input', { bubbles:true }));
    search.dispatchEvent(new h.window.KeyboardEvent('keydown', { key:'Enter', bubbles:true }));
    h.button('Open equipment').click();
    await h.settle();
    assert.deepEqual(opened,['one','two','Acre']);
});

test('Home Equipment keeps its comparison base immutable and refreshes it after each save', async t => { // NEW
    const h = await harness(t), readSeeds = h.window.trellisInventories.read, calls = []; // NEW
    let accepted = { equipment: { version: 1, items: [{ id: 'tool', name: 'Tool', quantity: 1 }] }, taskTypes: { version: 1, items: [{ id: 'sow', name: 'Sowing' }] }, capabilities: { version: 1, items: [] } }, save; // NEW
    h.window.trellisInventories.read = async () => ({ ...await readSeeds(), ...JSON.parse(JSON.stringify(accepted)) }); // NEW
    h.window.trellisInventories.saveEquipment = async request => { calls.push(JSON.parse(JSON.stringify(request))); accepted.equipment = JSON.parse(JSON.stringify(request.catalogs.equipment_inventory_json)); }; // NEW
    let equipmentTheme; h.window.TrellisEquipmentEditor = { open(snapshot, callback, options) { snapshot.taskTypes.items[0].name = 'Edited draft'; save = callback; equipmentTheme = options.surfaceTheme; } }; // CHANGE
    h.window.TrellisInventories.showMenu(h.document.querySelector('#anchor'), { surfaceTheme: 'parchment' }); h.button('Equipment').click(); await h.settle(); // CHANGE
    assert.equal(equipmentTheme, 'parchment'); // NEW: the detached editor receives this library opening's theme.
    const catalogs = { equipment_inventory_json: { version: 1, items: [{ id: 'tool', name: 'Tool', quantity: 2 }] } }; // NEW
    await save(catalogs); assert.equal(calls[0].base.taskTypes.items[0].name, 'Sowing'); // NEW
    catalogs.equipment_inventory_json.items[0].quantity = 3; await save(catalogs); // NEW
    assert.equal(calls[1].base.equipment.items[0].quantity, 2); // NEW
}); // NEW

test('fixed library appearance passes through garden selection and does not carry into the next editor opening', async t => { // NEW
    const first = { diagramId: 'one', pageId: 'page', gardenId: 'garden', name: 'First garden' }, second = { ...first, diagramId: 'two', name: 'Second garden' }; // NEW
    const h = await harness(t, { gardens: [first, second] }); // NEW
    const opening = h.window.TrellisInventories.openSeeds({ surfaceTheme: 'parchment' }); await h.settle(); // NEW
    assert.equal(h.document.querySelector('[role=dialog]').dataset.trellisSurfaceTheme, 'parchment'); h.button('Open inventory').click(); await opening; // NEW
    assert.equal(h.document.querySelector('[role=dialog]').getAttribute('aria-label'), 'Seeds inventory'); assert.equal(h.document.querySelector('[role=dialog]').dataset.trellisSurfaceTheme, 'parchment'); // NEW
    h.button('Close').click(); h.window.trellisInventories.list = async () => ({ gardens: [first] }); // NEW
    await h.window.TrellisInventories.openSeeds(); assert.equal(h.document.querySelector('[role=dialog]').hasAttribute('data-trellis-surface-theme'), false); // NEW
}); // NEW

test('a reused detached explanation refreshes its fixed appearance from the current opening options', async t => { // NEW
    let options = { surfaceTheme: 'parchment' }; const h = await exchangeHarness(t, { signedOut: true, getOptions: () => options }); // NEW
    h.anchor.focus(); assert.equal(h.document.querySelector('[role=tooltip]').dataset.trellisSurfaceTheme, 'parchment'); // NEW
    h.control.dismiss(); h.anchor.blur(); options = {}; h.anchor.focus(); // NEW
    assert.equal(h.document.querySelector('[role=tooltip]').hasAttribute('data-trellis-surface-theme'), false); // NEW
}); // NEW
test('a delayed seed save preserves newer quantities and the next save uses the accepted older base', async t => { // CHANGE
    const h = await harness(t), save = h.window.trellisInventories.saveSeeds; let release, started; const ready = new Promise(resolve => { started = resolve; }); // CHANGE
    h.window.trellisInventories.saveSeeds = async input => { started(); await new Promise(resolve => { release = resolve; }); return save(input); }; // CHANGE
    await h.window.TrellisInventories.openSeeds(); const dialog = h.document.querySelector('[role="dialog"]'); // CHANGE
    let quantity = dialog.querySelectorAll('tbody input')[1]; quantity.value = '70'; quantity.dispatchEvent(new h.window.Event('change')); h.button('Save').click(); await ready; // CHANGE
    quantity = dialog.querySelectorAll('tbody input')[1]; quantity.value = '60'; quantity.dispatchEvent(new h.window.Event('change')); release(); await h.settle(); await h.settle(); // CHANGE
    assert.equal(dialog.querySelectorAll('tbody input')[1].value, '60'); assert.match(dialog.querySelector('[role="status"]').textContent, /Newer edits remain/); // CHANGE
    h.window.trellisInventories.saveSeeds = save; h.button('Save').click(); await h.settle(); await h.settle(); assert.equal(h.saves[1].base.items[0].seeds, 70); assert.equal(h.saves[1].items[0].seeds, 60); // CHANGE
}); // CHANGE

/** Exercise public workflows through the actual mounted dialog, including persisted uncertain intent. */ // NEW
async function publicExchangeHarness(t, overrides = {}) { // NEW
    const h = await harness(t), listeners = new Set(), commands = [], lookups = []; let online = true, outcome = 'accepted'; // NEW
    const inventory = h.window.trellisInventories, gardens = await inventory.list(), listGardens = inventory.list, readGarden = inventory.read; // NEW
    inventory.list = async () => ({ gardens: (await listGardens()).gardens.map(garden => ({ ...garden, canTrade: true })) }); // NEW
    inventory.read = async input => ({ ...await readGarden(input), canTrade: true }); // NEW
    h.window.trellisIdentity = { getSession: async () => ({ identityId: 'alice', generation: 1 }) }; // NEW
    h.window.trellisExchange = { // NEW
        status: async () => ({ identityId: 'alice', qualified: true, available: online, online, currency: 'CAD', reason: online ? '' : 'Connection unavailable.' }), // NEW
        async list(input) { return input?.communityId ? { available: online, discovery: { offers: [{ id: 'public-offer', name: '<img src=x>', cropRef: 'basil', seeds: 5, garden: { diagramId: 'other', gardenId: 'private' }, terms: { kind: 'sale', price: { amount: 2, currency: 'USD' } }, area: 'North district' }], wants: [], programs: [] } } : { communities: [{ id: 'community', name: 'Community' }] }; }, // NEW
        async command(input) { commands.push(JSON.parse(JSON.stringify(input))); return overrides.command ? overrides.command(input) : { state: 'accepted', operationId: input.operationId }; }, // NEW
        async operationStatus(input) { lookups.push(input); return { state: outcome, operationId: input.operationId }; }, // NEW
        async estimate() { return { amount: 2.7, quote: 'CAD', date: '2026-11-01', approximate: true }; }, // NEW
        onStatus(listener) { listeners.add(listener); return () => listeners.delete(listener); } // NEW
    }; // NEW
    const field = label => [...h.document.querySelectorAll('label')].find(node => node.querySelector('span')?.textContent === label)?.querySelector('input,select,textarea'); // NEW
    async function change(label, value) { const control = field(label); assert.ok(control, label); control.value = value; control.dispatchEvent(new h.window.Event('change', { bubbles: true })); await h.settle(); await h.settle(); return control; } // NEW
    async function open() { await h.window.TrellisInventories.openExchange(); h.button('Seeds').click(); await change('Community', 'community'); h.button('Offer seeds').click(); await change('Garden', '0'); await change('Number of seeds', '25'); h.button('Continue')?.click(); if (!h.button('Review listing').hidden) h.button('Review listing').click(); } // CHANGE: enter the dedicated publication editor before exercising form focus.
    return { ...h, get confirmations() { return h.confirmations; }, commands, lookups, field, change, open, garden: gardens.gardens[0], listeners, setOutcome: value => { outcome = value; }, async setOnline(value) { online = value; listeners.forEach(listener => listener()); await h.settle(); await h.settle(); } }; // CHANGE
} // NEW

test('the default zero price publishes Free without a currency and swaps stay separate', async t => {
    const h = await publicExchangeHarness(t);
    await h.open();
    const terms = h.field('Advertised terms'), amount = h.field('Advertised price for this listed quantity');
    const controls = h.field('I confirm this advertised currency').parentElement.parentElement;
    const preview = h.document.querySelector('[aria-label="Public publication preview"]');
    assert.deepEqual([...terms.options].map(o=>o.textContent), ['Offer for a price', 'Swap']);
    assert.equal(amount.value, '0');
    assert.equal(controls.hidden,true);
    assert.match(preview.textContent,/Free/);
    await h.change('Advertised price for this listed quantity','4');
    assert.equal(controls.hidden,false);
    await h.change('Advertised terms','barter');
    assert.equal(amount.disabled,true);
    assert.match(preview.textContent,/Swap/);
    await h.change('Advertised terms','sale');
    await h.change('Advertised price for this listed quantity','');
    h.button('Publish listing').click(); await h.settle();
    assert.equal(h.commands.length,0);
    await h.change('Advertised price for this listed quantity','0');
    h.button('Publish listing').click(); await h.settle(); await h.settle();
    assert.deepEqual(h.commands[0].data.terms,{kind:'sale',price:{amount:0}});
    assert.equal('currencyConfirmed' in h.commands[0].data,false);
    assert.equal(amount.value,'0');
});

test('Exchange discovery searches public listings, displays dated estimates, and mounts accessible publication previews', async t => { // NEW
    const h = await publicExchangeHarness(t); await h.open(); const underlying = h.document.querySelector('#underlying'); // NEW
    assert.equal(h.field('Original currency (three-letter code)').value, 'CAD');
    assert.equal(underlying.value, 'Unsaved plan draft'); assert.equal(h.document.querySelector('img:not(.exchange-illustration)'), null); // NEW
    assert.match(h.document.querySelector('[aria-label="Public publication preview"]').textContent, /Tomato\n25 seeds/); // NEW
    h.button('Offer: <img src=x> · 5 seeds · North district').click(); h.button('Show display-currency estimate').click(); await h.settle(); // NEW
    assert.match(h.document.querySelector('[role="dialog"]').textContent, /Estimated 2.70 CAD · rate dated 2026-11-01/); // NEW
    await h.change('Search crops, varieties, or areas', 'south'); assert.match(h.document.querySelector('[role="dialog"]').textContent, /No public seed listings match/); // NEW
    h.button('Farm shares').click(); assert.ok(h.document.querySelector('[role="tabpanel"][aria-label="Seed Library"]').hidden); h.button('Seeds').click(); // NEW
    assert.equal(h.field('Number of seeds').value, '25'); assert.equal(h.field('Garden').value, '0'); // NEW
    await h.change('Advertised terms', 'sale'); await h.change('Advertised price for this listed quantity', '4'); await h.change('Original currency (three-letter code)', 'USD'); // NEW
    h.button('Publish listing').click(); await h.settle(); assert.equal(h.commands.length, 0); assert.match(h.document.querySelector('[role="status"]').textContent, /Confirm/); // NEW
    const confirm = h.field('I confirm this advertised currency'); confirm.checked = true; confirm.dispatchEvent(new h.window.Event('change', { bubbles: true })); h.button('Publish listing').click(); await h.settle(); await h.settle(); // NEW
    assert.equal(h.commands.length, 1); assert.equal(h.commands[0].data.currencyConfirmed, true); assert.equal(h.commands[0].data.terms.price.currency, 'USD'); assert.equal(h.commands[0].data.name, 'Tomato'); assert.deepEqual(h.commands[0].data.garden, { diagramId: 'diagram', pageId: 'page', gardenId: 'garden' }); // NEW
    h.button('Publish listing').click(); await h.settle();
    assert.equal(h.commands.length, 1, 'accepted listings cannot be accidentally posted twice');
    assert.equal(h.field('Number of seeds').value, '');
    assert.equal(underlying.value, 'Unsaved plan draft'); // NEW
}); // NEW

test('lost Exchange replies preserve forms, focus, and operation IDs across reopening and require outcome lookup before retry', async t => { // NEW
    const h = await publicExchangeHarness(t, { command() { throw new Error('Connection lost after submission.'); } }); await h.open(); // NEW
    const quantity = h.field('Number of seeds'); quantity.focus(); h.button('Publish listing').click(); await h.settle(); await h.settle(); // NEW
    assert.equal(h.commands.length, 1); assert.equal(h.document.activeElement, quantity); assert.equal(quantity.value, '25'); assert.match(h.document.querySelector('[role="status"]').textContent, /Connection lost/); // NEW
    assert.equal(h.button('Retry submission').disabled, true); const key = 'trellis-exchange-public-intent-v1:alice', retained = h.window.localStorage.getItem(key); assert.ok(retained); // NEW // CHANGE: plain-language UI.
    h.setOutcome('awaiting-validation'); h.button('Check status').click(); await h.settle(); await h.settle(); assert.equal(h.button('Retry submission').disabled, false); // NEW // CHANGE: plain-language UI.
    h.button('Retry submission').click(); await h.settle(); await h.settle(); assert.equal(h.commands.length, 2); assert.equal(h.commands[1].operationId, h.commands[0].operationId); assert.deepEqual(h.commands[1].data, h.commands[0].data); assert.equal(h.lookups.length, 2); // NEW // CHANGE: plain-language UI.
    h.button('Close').click(); assert.equal(h.listeners.size, 0); // NEW
    const restarted = await publicExchangeHarness(t); restarted.window.localStorage.setItem(key, retained); await restarted.window.TrellisInventories.openExchange(); // NEW
    assert.equal(restarted.commands.length, 0); assert.ok(restarted.button('Check status')); restarted.button('Check status').click(); await restarted.settle(); await restarted.settle(); // NEW // CHANGE: plain-language UI.
    assert.equal(restarted.window.localStorage.getItem(key), null); assert.equal(restarted.button('Retry submission'), undefined); // NEW // CHANGE: plain-language UI.
}); // NEW

test('disconnected Exchange disables publication without creating an offline intent and preserves newer edits after delayed acceptance', async t => { // NEW
    let resolve, enter; const started = new Promise(done => { enter = done; }); // NEW
    const h = await publicExchangeHarness(t, { command(input) { enter(); return new Promise(done => { resolve = () => done({ state: 'accepted', operationId: input.operationId }); }); } }); await h.open(); // NEW
    await h.setOnline(false); assert.equal(h.button('Publish listing').disabled, true); h.button('Publish listing').click(); await h.settle(); assert.equal(h.commands.length, 0); assert.equal(h.window.localStorage.length, 0); assert.equal(h.field('Number of seeds').value, '25'); // NEW
    await h.setOnline(true); h.button('Publish listing').click(); await started; await h.change('Number of seeds', '30'); resolve(); await h.settle(); await h.settle(); // NEW
    assert.equal(h.field('Number of seeds').value, '30'); assert.equal(h.commands[0].data.seeds, 25); h.button('Close').click(); assert.equal(h.confirmations, 0, 'session drafts do not require discarding on navigation'); await h.window.TrellisInventories.openExchange(); assert.equal(h.field('Number of seeds').value, '30', 'newer edits survive reopening'); // CHANGE
}); // NEW

test('a connection lost before authoritative submission leaves the form without an offline publication queue', async t => { // NEW
    const h = await publicExchangeHarness(t, { command() { throw Object.assign(new Error('The source garden is offline.'), { code: 'EXCHANGE_OFFLINE' }); } }); await h.open(); // NEW
    h.button('Publish listing').click(); await h.settle(); await h.settle(); // NEW
    assert.equal(h.commands.length, 1); assert.equal(h.window.localStorage.length, 0); assert.equal(h.button('Check status'), undefined); assert.equal(h.field('Number of seeds').value, '25'); assert.match(h.document.querySelector('[role="status"]').textContent, /source garden is offline/); // NEW // CHANGE: plain-language UI.
    await h.setOnline(true); assert.equal(h.commands.length, 1, 'reconnection cannot resubmit a rejected offline call'); // NEW
}); // NEW

/** Private dialog coverage keeps message contents out of local operation tracking and exercises mounted-form recovery. */ // NEW
async function privateExchangeHarness(t, code = 'EXCHANGE_UNCERTAIN') { // NEW
    const h = await publicExchangeHarness(t, { command() { throw Object.assign(new Error('Private reply unavailable.'), { code }); } }), service = h.window.trellisExchange, status = service.status, list = service.list; // NEW
    service.status = async input => ({ ...await status(input), workflows: { seedDiscovery: true, privateCoordination: true } }); // NEW
    service.list = async input => input?.agreementId ? { trades: [{ id: 'private-trade', status: 'paused', lines: [{ seeds: 20 }], handovers: [], receipts: [], pauseReason: 'Garden work takes priority.' }] } : { ...await list(input), agreements: [{ id: 'private-trade', name: 'My garden', garden: h.garden }] }; // NEW
    service.thread = async () => ({ entries: [{ id: 'received-message', sequence: 1, actor: 'bob', text: 'Private incoming message' }], next: null, through: 'signed-thread-position', unread: 1 }); // NEW
    service.markRead = async () => ({ readThrough: 1, unread: 0 }); // NEW
    async function openPrivate() { await h.open(); h.button('Open seed agreement · My garden').click(); await h.settle(); await h.settle(); return h.field('Private message · My garden'); } // NEW
    return { ...h, openPrivate, key: 'trellis-exchange-private-pending-v1:alice:private-trade' }; // NEW
} // NEW

test('private thread controls preserve mounted drafts and focus through lost replies, and retain only operation IDs across reopening', async t => { // NEW
    const h = await privateExchangeHarness(t), message = await h.openPrivate(); // NEW
    assert.match(h.document.querySelector('[aria-label="Private seed agreements"]').textContent, /Private incoming message/); assert.match(h.document.querySelector('[aria-label="Private seed agreements"]').textContent, /Garden work takes priority/); // NEW
    message.value = 'Private outgoing text'; message.dispatchEvent(new h.window.Event('input')); message.focus(); h.button('Send private message').click(); await h.settle(); await h.settle(); // NEW
    const retained = h.window.localStorage.getItem(h.key); assert.ok(JSON.parse(retained).operationId); assert.equal(retained.includes('Private outgoing text'), false); assert.equal(h.commands[0].target, 'private-trade'); assert.equal(h.commands[0].communityId, undefined); // NEW
    assert.equal(h.button('Retry message').disabled, true); message.value = 'Newer private draft'; message.dispatchEvent(new h.window.Event('input')); message.focus(); // NEW // CHANGE: plain-language UI.
    h.button('Check message status').click(); await h.settle(); await h.settle(); assert.equal(h.window.localStorage.getItem(h.key), null); assert.equal(message.value, 'Newer private draft'); assert.equal(h.document.activeElement, message); assert.equal(h.document.querySelector('#underlying').value, 'Unsaved plan draft'); // NEW // CHANGE: plain-language UI.
    h.button('Send private message').click(); await h.settle(); await h.settle(); const pending = h.window.localStorage.getItem(h.key); h.button('Close').click(); assert.equal(h.document.querySelector('[role="dialog"]'), null); // NEW
    await h.openPrivate(); assert.equal(h.window.localStorage.getItem(h.key), pending); assert.equal(h.field('Private message · My garden').value, 'Newer private draft'); assert.equal(h.button('Retry message').disabled, true); // CHANGE: private drafts survive reopening during the logged-in app session. // CHANGE: plain-language UI.
    h.button('Check message status').click(); await h.settle(); await h.settle(); assert.equal(h.window.localStorage.getItem(h.key), null); assert.equal(h.commands.length, 2, 'reopening and outcome lookup never resend a message'); // NEW // CHANGE: plain-language UI.
}); // NEW

test('private disconnected controls never queue a new message and preserve its form after a known pre-submission failure', async t => { // NEW
    const h = await privateExchangeHarness(t, 'EXCHANGE_OFFLINE'), message = await h.openPrivate(); message.value = 'Keep this private draft'; message.dispatchEvent(new h.window.Event('input')); // NEW
    await h.setOnline(false); assert.equal(h.button('Send private message').disabled, true); assert.equal(h.window.localStorage.getItem(h.key), null); // NEW
    await h.setOnline(true); h.button('Send private message').click(); await h.settle(); await h.settle(); assert.equal(h.window.localStorage.getItem(h.key), null); assert.equal(message.value, 'Keep this private draft'); assert.equal(h.commands.length, 1); // NEW
    await h.setOnline(false); await h.setOnline(true); assert.equal(h.commands.length, 1, 'reconnecting cannot publish a new private message'); assert.equal(message.value, 'Keep this private draft'); // NEW
}); // NEW

/** Provisional balances must be explained at the point where the owner reads stock. */ // CHANGE
test('seed inventory identifies disconnected draft balances as provisional', async t => { // CHANGE
    const h = await harness(t, { inventoryPending: true }); await h.window.TrellisInventories.openSeeds(); // CHANGE
    assert.match(h.document.querySelector('[role="dialog"]').textContent, /Inventory changes are saved here, awaiting confirmation/); // CHANGE
}); // CHANGE


test('delivered private requests cannot be sent twice from the review form', async t => {
    const h = await publicExchangeHarness(t, { command: () => ({state: 'delivered'}) });
    const service = h.window.trellisExchange, status = service.status;
    service.status = async input => ({ ...await status(input), workflows: { seedRequests: true } });
    await h.open(); h.button('Back to browse').click();
    h.button('Offer: <img src=x> · 5 seeds · North district').click();
    h.button('Request seeds').click(); await h.settle(); await h.change('Receiving garden', '0');
    h.button('Send request').click(); await h.settle();
    assert.equal(h.button('Send request').disabled, true);
    assert.match(h.document.body.textContent, /Request delivered/);
    h.button('Send request').click(); await h.settle();
    assert.equal(h.commands.length, 1);
    assert.equal(h.button('Close request form').disabled, false);
});

/** Offline responses may arrive after acceptance; the mounted request retains its exact identity. */ // CHANGE
for (const outcome of ['awaiting-validation', 'unavailable', 'unknown']) test('seed request resolves an offline response before replacing its operation ID: ' + outcome, async t => { // CHANGE
    const h = await publicExchangeHarness(t, { command() { throw Object.assign(new Error('Connection changed after submission.'), { code: 'EXCHANGE_OFFLINE' }); } }); // CHANGE
    const service = h.window.trellisExchange, status = service.status; service.status = async input => ({ ...await status(input), workflows: { seedRequests: true } }); // CHANGE
    const originalLookup = service.operationStatus; service.operationStatus = async input => { if (outcome === 'unavailable') throw Error('Exact evidence unavailable'); return originalLookup(input); }; // CHANGE
    h.setOutcome(outcome); await h.open(); h.button('Offer: <img src=x> · 5 seeds · North district').click(); h.button('Request seeds').click(); await h.settle(); // CHANGE
    const destination = await h.change('Receiving garden', '0'), form = destination.closest('form'), quantity = form.querySelector('input[type="number"]'); quantity.focus(); // CHANGE
    h.button('Send request').click(); await h.settle(); await h.settle(); await h.settle(); // CHANGE // CHANGE: plain-language UI.
    const key = 'trellis-exchange-seed-request-v1:alice'; assert.equal(h.commands.length, 1); assert.equal(h.commands[0].kind, 'trade.propose'); // CHANGE
    assert.equal(form.isConnected, true); assert.equal(h.document.activeElement, quantity); assert.equal(quantity.value, '5'); // CHANGE
    assert.equal(h.window.localStorage.getItem(key) !== null, outcome !== 'unknown'); // CHANGE
    assert.equal(h.button('Send request').disabled, outcome !== 'unknown'); // CHANGE // CHANGE: plain-language UI.
    if (outcome !== 'unknown') { // CHANGE
        h.button('Send request').click(); await h.settle(); assert.equal(h.commands.length, 1); // CHANGE // CHANGE: plain-language UI.
        service.operationStatus = originalLookup; h.setOutcome('unknown'); h.button('Check request status').click(); await h.settle(); await h.settle(); // CHANGE // CHANGE: plain-language UI.
        h.button('Retry request').click(); await h.settle(); await h.settle(); assert.equal(h.commands.length, 2); assert.deepEqual(h.commands[1], h.commands[0]); // CHANGE // CHANGE: plain-language UI.
    } // CHANGE
}); // CHANGE

/** Whole-line actions retain uncertain intent even if a connection failure uses a familiar offline code. */ // CHANGE
test('handover keeps its operation ID until exact lookup resolves an offline response', async t => { // CHANGE
    const h = await privateExchangeHarness(t, 'EXCHANGE_OFFLINE'), service = h.window.trellisExchange, status = service.status, list = service.list; // CHANGE
    service.status = async input => ({ ...await status(input), workflows: { privateCoordination: true, seedRequests: true } }); // CHANGE
    service.list = async input => input?.agreementId ? { trades: [{ id: 'private-trade', status: 'accepted', parties: ['alice', 'bob'], approvals: ['alice', 'bob'], partyGardens: { alice: [h.garden] }, termsDigest: 'a'.repeat(64), lines: [{ from: h.garden, to: { diagramId: 'bob', gardenId: 'garden' }, seeds: 20 }], handovers: [], receipts: [] }] } : list(input); // CHANGE
    h.setOutcome('awaiting-validation'); const message = await h.openPrivate(); message.value = 'Keep this draft'; message.focus(); // CHANGE
    h.button('I handed over 20 seeds').click(); await h.settle(); await h.settle(); await h.settle(); // CHANGE
    const key = h.key + ':trade'; assert.ok(h.window.localStorage.getItem(key)); assert.equal(h.commands.length, 1); assert.equal(h.commands[0].kind, 'trade.handover'); // CHANGE
    assert.equal(h.document.activeElement, message); assert.equal(message.value, 'Keep this draft'); assert.equal(h.button('Retry exact trade action').disabled, true); assert.equal(h.button('I handed over 20 seeds').disabled, true); // CHANGE
    h.setOutcome('unknown'); h.button('Check change status').click(); await h.settle(); await h.settle(); h.setOutcome('awaiting-validation'); h.button('Retry exact trade action').click(); await h.settle(); await h.settle(); // CHANGE // CHANGE: plain-language UI.
    assert.equal(h.commands.length, 2); assert.deepEqual(h.commands[1], h.commands[0]); // CHANGE
    h.button('Close').click(); await h.openPrivate(); h.setOutcome('unknown'); h.button('Check change status').click(); await h.settle(); await h.settle(); // CHANGE // CHANGE: plain-language UI.
    assert.ok(h.window.localStorage.getItem(key)); assert.equal(h.commands.length, 2); assert.equal(h.button('Retry exact trade action').disabled, false); assert.equal(h.button('I handed over 20 seeds').disabled, true); // CHANGE: the session retains the original uncertain action for an exact retry after reopening.
}); // CHANGE

/** A crash before main-process preparation leaves only a local tracking ID and no signed submission. */ // CHANGE
test('reopened seed request tracking clears only after exact lookup confirms no submitted command', async t => { // CHANGE
    const h = await publicExchangeHarness(t), service = h.window.trellisExchange, status = service.status; // CHANGE
    service.status = async input => ({ ...await status(input), workflows: { seedRequests: true } }); // CHANGE
    const key = 'trellis-exchange-seed-request-v1:alice'; h.window.localStorage.setItem(key, JSON.stringify({ garden: h.garden, communityId: 'community', operationId: 'never-submitted' })); // CHANGE
    h.setOutcome('unknown'); await h.open(); h.button('Check previously submitted seed request').click(); await h.settle(); await h.settle(); // CHANGE
    assert.equal(h.window.localStorage.getItem(key), null); assert.equal(h.commands.length, 0); assert.equal(h.lookups[0].operationId, 'never-submitted'); // CHANGE
    h.button('Offer: <img src=x> · 5 seeds · North district').click(); h.button('Request seeds').click(); await h.settle(); await h.change('Receiving garden', '0'); // CHANGE
    assert.equal(h.button('Send request').disabled, false); // CHANGE // CHANGE: plain-language UI.
}); // CHANGE
