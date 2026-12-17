/** NEW: Shipped Exchange UI bridged to the real signed/encrypted Events service. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import exchange from './helpers/exchange-workspace-fixture.cjs';
import { eventsFixture, teachingCourse, teachingOffering } from './helpers/events-fixture.mjs';

async function harness(t, options = {}) { // NEW
    const native = await eventsFixture(t, options), dom = new JSDOM('<!doctype html><body><textarea id="garden">Unsaved garden</textarea>', { runScripts: 'outside-only', url: 'https://trellis.test/' }), w = dom.window;
    t.after(() => w.close()); w.structuredClone = structuredClone; w.confirm = () => true;
    const fixture = exchange.installExchangeWorkspaceFixture(w), calls = [];
    w.trellisEvents = Object.fromEntries(Object.entries(native.service).filter(([, method]) => typeof method === 'function').map(([name, method]) => [name, async input => { calls.push({ name, input: structuredClone(input) }); return method(structuredClone(input)); }]));
    const webapp = new URL('../drawio/src/main/webapp/', import.meta.url);
    for (const file of ['js/sanitizer/purify.min.js', 'js/trellis-content-policy.js', 'js/trellis-journal.js', ...['Trellis_Allocation_Core.js', 'Trellis_Events_Core.js', 'Trellis_Events.js', 'Trellis_Seeds_Core.js', 'Trellis_Exchange_Core.js', 'Trellis_Inventories.js'].map(name => 'plugins/garden_planner_plugins/' + name)]) w.eval(await fs.readFile(new URL(file, webapp), 'utf8'));
    const button = label => [...(w.document.querySelector('.events-dialog') || w.document.querySelector('.trellis-events') || w.document).querySelectorAll('button')].find(node => node.textContent === label); // CHANGE: modal controls take priority over identically labelled editor actions.
    const field = label => [...w.document.querySelectorAll('label')].find(node => node.querySelector('span')?.textContent === label)?.querySelector('input,select,textarea');
    const wait = async predicate => { for (let i = 0; i < 500; i++) { if (await predicate()) return; await new Promise(resolve => setTimeout(resolve, 10)); } throw Error('UI did not settle: ' + w.document.body.textContent); };
    const click = async label => { await wait(() => w.document.querySelector('.trellis-events')?.getAttribute('aria-busy') !== 'true'); assert.ok(button(label), 'Missing button: ' + label); button(label).click(); await new Promise(resolve => setTimeout(resolve, 15)); }; // CHANGE
    const fill = (label, value) => { const node = field(label); assert.ok(node, 'Missing field: ' + label); node.value = value; node.dispatchEvent(new w.Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); };
    await w.TrellisInventories.openExchange({ ui: {}, events: { view: 'manage', projectId: 'project' } }); await wait(() => button('New course'));
    return { w, native, fixture, calls, button, field, wait, click, fill };
}

test('new events require a currency when unresolved and retain a manually entered price currency', async t => {
    const h = await harness(t);
    const change = currency => h.w.dispatchEvent(new h.w.CustomEvent('trellisCurrencyChanged',
        {detail:{identityId:h.fixture.identity, currency}}));
    change(null);
    await h.click('Events'); await h.click('New event'); await h.wait(()=>h.field('Currency'));
    assert.equal(h.field('Currency').value, '');
    h.fill('Currency','KWD');
    assert.equal(h.field('Price per occurrence').step, '0.001');
    change('CAD');
    assert.equal(h.field('Currency').value, 'KWD');
});
test('course editing uses explicit saves, guards unsaved exits, and schedules a dated offering', async t => { // NEW
    const h = await harness(t); await h.click('New course'); await h.wait(() => h.field('Course title'));
    h.fill('Course title', 'Growing together'); h.fill('Session title', 'Design the beds');
    h.w.confirm = () => false; await h.click('Browse'); assert.ok(h.field('Course title')); h.w.confirm = () => true;
    assert.equal(h.calls.some(row => row.name === 'command'), false); await h.click('Save draft');
    await h.wait(() => h.button('Schedule offering') && !h.button('Schedule offering').disabled);
    h.fill('Course title', 'Unsaved title'); assert.equal(h.button('Schedule offering').disabled, true);
    await h.click('Save draft'); await h.wait(() => !h.button('Schedule offering').disabled); await h.click('Schedule offering'); await h.wait(() => h.field('Start date'));
    assert.equal(h.field('Currency').value,'USD');
    h.fill('Start date', '2027-03-06'); assert.equal(h.field('End date').value, '2027-03-06'); h.fill('Public venue / joining information', 'Teaching garden');
    await h.click('Save draft'); await h.wait(() => h.button('Publish offering'));
    const offering = (await h.native.service.list({ scope: 'manage', projectId: 'project' })).rows.find(row => row.kind === 'offering'); assert.equal(offering.courseRevision, 2); assert.equal(offering.occurrences.length, 1);
    assert.equal(h.w.document.getElementById('garden').value, 'Unsaved garden');
});

test('published offerings expose the outline and use one private roster; announcements require Send', async t => { // NEW
    const h = await harness(t); await h.native.cmd('course.save', { record: teachingCourse(), expectedRevision: 0 }); await h.native.cmd('offering.save', { record: teachingOffering(), expectedRevision: 0 });
    await h.w.TrellisInventories.openExchange({ ui: {}, events: { view: 'manage', projectId: 'project', id: 'offering-1' } }); await h.wait(() => h.button('Publish offering')); await h.click('Publish offering');
    await h.wait(() => h.button('Send announcement')); assert.equal(h.native.messages.length, 0); await h.click('Send announcement'); await h.wait(() => h.native.messages.length === 1); await h.click('Cancel');
    await h.click('Participants'); await h.wait(() => h.button('+ Add participant')); await h.click('+ Add participant'); h.fill('Name', 'Private student'); h.fill('Contact (optional)', 'private@example.org'); await h.click('Save participant');
    await h.wait(() => h.w.document.body.textContent.includes('Private student') && !h.button('Save participant'));
    assert.doesNotMatch(h.w.document.querySelector('.trellis-events').textContent, /payment|attended|headcount/i);
    await h.click('Browse'); await h.wait(() => [...h.w.document.querySelectorAll('.events-panel details summary')].some(node => node.textContent.includes('Read your growing space'))); // CHANGE: list publication precedes the asynchronous detail read; await its visible outline.
    assert.match(h.w.document.querySelector('.trellis-events').textContent, /Read your growing space/); assert.doesNotMatch(h.w.document.querySelector('.trellis-events').textContent, /Private student|private@example/);
    for (const listener of h.fixture.lockListeners) listener(); assert.equal(h.w.document.querySelector('[role=dialog]'), null);
});

test('an interrupted course save checks the original operation before allowing further edits', async t => { // NEW
    let offline = true; const h = await harness(t, { commit: (intent, commit) => { if (offline) throw Object.assign(new Error('Offline'), { code: 'EIO' }); return commit(intent); } });
    await h.click('New course'); await h.wait(() => h.field('Course title')); h.fill('Course title', 'Queued course'); h.fill('Session title', 'Queued lesson'); await h.click('Save draft');
    await h.wait(() => h.button('Check outcome')); assert.equal(h.field('Course title').disabled, true); offline = false; await h.click('Check outcome');
    await h.wait(() => h.button('Schedule offering') && !h.button('Schedule offering').disabled);
    assert.equal(h.calls.filter(row => row.name === 'command').length, 1); assert.equal((await h.native.service.list({ scope: 'manage', projectId: 'project' })).rows.length, 1);
});

test('reviewing a later rejected save restores the retained draft controls', async t => { // NEW
    const h = await harness(t); await h.native.cmd('course.save', { record: teachingCourse(), expectedRevision: 0 }); // NEW
    await h.w.TrellisInventories.openExchange({ events: { view: 'manage', projectId: 'project', id: 'course-1' } }); await h.wait(() => h.field('Course title')); // NEW
    h.fill('Course title', 'Retained draft'); const command = h.w.trellisEvents.command; let queued = true; // NEW
    h.w.trellisEvents.command = input => queued ? (queued = false, Promise.resolve({ state: 'pending' })) : command(input); // NEW: valid native transport outcome, with ordering controlled at the bridge.
    h.w.trellisEvents.operationStatus = async () => ({ state: 'rejected', reason: 'The accepted revision changed.' }); // NEW
    await h.click('Save draft'); await h.wait(() => h.button('Check outcome')); assert.equal(h.field('Course title').disabled, true); // NEW
    await h.click('Check outcome'); await h.wait(() => h.button('Review latest version')); await h.click('Review latest version'); await h.click('Keep my draft after review'); // NEW
    assert.equal(h.field('Course title').value, 'Retained draft'); assert.equal(h.field('Course title').disabled, false); assert.equal(h.button('Save draft').disabled, false); // NEW
}); // NEW

test('team conflicts require explicit review and offering revisions stay unpublished until Publish', async t => { // NEW
    const h = await harness(t); await h.native.cmd('course.save', { record: teachingCourse(), expectedRevision: 0 }); await h.native.cmd('offering.save', { record: teachingOffering(), expectedRevision: 0 }); await h.native.cmd('publish', { id: 'offering-1', expectedRevision: 1 });
    await h.w.TrellisInventories.openExchange({ events: { view: 'manage', projectId: 'project', id: 'course-1' } }); await h.wait(() => h.field('Course title')); h.fill('Course title', 'My reviewed title');
    const other = teachingCourse(); other.sessions[0].notes = '<p>New teaching guidance.</p>'; other.sessions[0].links.push({ kind: 'web', label: 'Revised guide', url: 'https://example.org/revised' }); await h.native.cmd('course.save', { record: other, expectedRevision: 1 });
    await h.click('Save draft'); await h.wait(() => h.button('Review latest version')); await h.click('Review latest version'); await h.wait(() => h.button('Keep my draft after review')); assert.match(h.w.document.querySelector('.events-dialog').textContent, /New teaching guidance/); await h.click('Cancel');
    h.w.confirm = () => true; await h.w.TrellisInventories.openExchange({ events: { view: 'manage', projectId: 'project', id: 'offering-1' } }); await h.wait(() => h.button('Review update')); assert.equal((await h.native.service.read({ projectId: 'project', id: 'offering-1', manage: true })).record.courseRevision, 1);
    await h.click('Review update'); await h.wait(() => h.button('Apply revision to draft')); assert.match(h.w.document.querySelector('.events-dialog').textContent, /Revised guide/); await h.click('Apply revision to draft'); await h.wait(() => h.button('Publish changes'));
    const draft = await h.native.service.read({ projectId: 'project', id: 'offering-1', manage: true }), published = await h.native.service.read({ projectId: 'project', id: 'offering-1' }); assert.equal(draft.record.courseRevision, 2); assert.equal(published.record.courseRevision, 1); assert.equal(draft.record.occurrences[0].date, '2027-02-06'); assert.equal(h.native.messages.length, 0);
});
