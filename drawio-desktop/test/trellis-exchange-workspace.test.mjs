import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import { JSDOM } from 'jsdom'; // NEW
import fixtureModule from './helpers/exchange-workspace-fixture.cjs'; // NEW
const plugins = new URL('../drawio/src/main/webapp/plugins/garden_planner_plugins/', import.meta.url); // NEW
/** Execute real renderer navigation with mixed identities, communities and CSA roles. */ // NEW
async function harness(t) { // NEW
    const dom = new JSDOM('<!doctype html><body><button id="entry">Exchange</button><textarea id="editor">Unsaved garden plan</textarea>', { runScripts: 'outside-only', url: 'https://trellis.test/' }); t.after(() => dom.window.close()); // NEW
    const { window } = dom, { document } = window, fixture = fixtureModule.installExchangeWorkspaceFixture(window); // NEW
    for (const name of ['Trellis_Allocation_Core.js', 'Trellis_Seeds_Core.js', 'Trellis_Exchange_Core.js', 'Trellis_Inventories.js']) window.eval(await fs.readFile(new URL(name, plugins), 'utf8')); // NEW
    const settle = async () => { for (let index = 0; index < 5; index++) await new Promise(resolve => setTimeout(resolve, 0)); }; // NEW
    const button = text => [...document.querySelectorAll('button')].find(node => node.textContent === text), field = label => [...document.querySelectorAll('label')].find(node => node.querySelector('span')?.textContent === label)?.querySelector('input,select,textarea'); // NEW
    const change = async (label, value) => { const control = field(label); assert.ok(control, label); control.value = value; control.dispatchEvent(new window.Event('change', { bubbles: true })); await settle(); }; // NEW
    const tab = name => [...document.querySelectorAll('[role=tab]')].find(node => node.textContent === name); // NEW
    document.querySelector('#entry').focus(); await window.TrellisInventories.openExchange(); await settle(); return { window, document, fixture, button, field, change, tab, settle }; // NEW
} // NEW
test('workspace navigation preserves drafts, retains a singleton, and clears private forms on identity lock', async t => { // NEW
    const h = await harness(t); assert.ok(h.document.querySelector('.trellis-exchange-workspace')); // NEW
    await h.window.TrellisInventories.openExchange(); assert.equal(h.document.querySelectorAll('[role=dialog]').length, 1); // NEW
    h.button('Create listing').click(); const quantity = h.field('Whole seed count'); quantity.value = '37'; quantity.dispatchEvent(new h.window.Event('input', { bubbles: true })); // NEW
    h.tab('My agreements').click(); h.tab('Browse').click(); h.button('Create listing').click(); assert.equal(quantity.value, '37'); // NEW
    h.button('Back to garden').click(); assert.equal(h.document.querySelector('[role=dialog]'), null); assert.equal(h.document.activeElement.id, 'entry'); // NEW
    await h.window.TrellisInventories.openExchange(); assert.equal(h.field('Whole seed count').value, '37'); // NEW
    for (const lock of h.fixture.lockListeners) lock(); assert.equal(h.document.querySelector('[role=dialog]'), null); // NEW
    await h.window.TrellisInventories.openExchange(); assert.equal(h.field('Whole seed count').value, ''); assert.equal(h.document.querySelector('#editor').value, 'Unsaved garden plan'); // NEW
}); // NEW
test('seed views separate offers and wants and personal listing actions retain their own community', async t => { // NEW
    const h = await harness(t); await h.change('Community', 'community-a'); // NEW
    const browse = h.document.querySelector('[aria-label="Browse"]'); assert.match(browse.textContent, /Offer: Black Krim/); assert.doesNotMatch(browse.textContent, /Request: Wanted lettuce/); // NEW
    await h.change('Browse listings', 'want'); assert.match(browse.textContent, /Request: Wanted lettuce/); assert.doesNotMatch(browse.textContent, /Offer: Black Krim/); // NEW
    h.tab('My listings').click(); await h.settle(); const open = [...h.document.querySelectorAll('button')].find(node => node.textContent.startsWith('Calendula ·')); assert.ok(open); open.click(); // NEW
    const own = h.document.querySelector('[aria-label="My listings"]'); [...own.querySelectorAll('button')].find(node => node.textContent === 'Withdraw listing').click(); await h.settle(); assert.equal(h.fixture.commands.at(-1).communityId, 'community-b'); // NEW
    h.tab('My agreements').focus(); h.tab('My agreements').dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Home', bubbles: true })); assert.equal(h.tab('Browse').getAttribute('aria-selected'), 'true'); // NEW
}); // NEW
test('CSA calendar keeps multiple subscriptions across discovery filters and handles leap-day cells', async t => { // NEW
    const h = await harness(t); assert.equal(h.tab('My subscriptions').getAttribute('aria-selected'), 'true'); // NEW
    const cell = h.document.querySelector('[data-date="2028-02-29"]'); assert.ok(cell); assert.equal(cell.querySelectorAll('button').length, 3); // NEW
    await h.change('CSA community', 'community-b'); assert.equal(h.document.querySelector('[data-date="2028-02-29"]').querySelectorAll('button').length, 3); // NEW
    const open = [...h.document.querySelectorAll('button')].find(node => node.textContent === 'Open pickup · Maple Spring CSA'); open.click(); await h.settle(); const selected = h.document.querySelector('[data-csa-season="member-season"]'); assert.equal([...selected.querySelectorAll('label')].find(node => node.querySelector('span')?.textContent === 'Pickup').querySelector('select').value, 'pickup-leap'); // CHANGE
    assert.ok(h.fixture.reads.filter(row => row.seasonId).every(row => row.communityId === undefined)); // NEW
    h.button('Next month').click(); assert.ok(h.document.querySelector('[data-date="2028-03-15"]')); assert.equal(h.document.querySelector('[data-date="2028-02-01"]'), null); // CHANGE: calendar dates are independent of the host locale.
    h.tab('Discover seasons').click(); h.button('Request CSA enrollment').click(); await h.settle(); assert.equal(h.fixture.commands.find(row => row.kind === 'csa.request').communityId, 'community-b', 'new enrollments resolve the advertised community before a private contact exists'); // NEW
}); // NEW
test('producer date list confirms one enrolled subscriber and Activity shortcuts reveal the exact action', async t => { // NEW
    const h = await harness(t); h.tab('CSA').click(); h.tab('Manage seasons').click(); // NEW
    const layout = h.document.querySelector('.exchange-pickup-layout'); [...layout.querySelectorAll('.exchange-pickup-list button')].find(node => node.textContent === '2028-02-29').click(); assert.match(layout.textContent, /charlie/); assert.equal(layout.querySelectorAll('table tr').length, 2); // CHANGE
    [...layout.querySelectorAll('button')].find(node => node.textContent === 'Confirm').click(); await h.settle(); const command = h.fixture.commands.find(row => row.kind === 'csa.collect'); assert.equal(command.data.enrollmentId, 'owner-season-enrollment'); assert.equal(command.data.pickupId, 'pickup-leap'); assert.equal(command.data.confirm, true); assert.equal(command.communityId, undefined); // NEW
    const activityTab = [...h.document.querySelectorAll('[role=tab]')].find(node => node.textContent.startsWith('Activity')); activityTab.click(); // NEW
    const groups = [...h.document.querySelectorAll('.exchange-activity-list')]; assert.equal(groups.length, 3); assert.equal(groups.reduce((sum, node) => sum + node.children.length, 0), 3); // NEW
    h.button('Seed agreement · Maple Plot').click(); await h.settle(); assert.equal(h.tab('My agreements').getAttribute('aria-selected'), 'true'); assert.equal(h.document.activeElement.dataset.exchangeAction, 'trade.receive'); // NEW
    assert.equal(h.document.querySelector('[aria-label="Private seed agreements"] table').rows.length, 3); // NEW
}); // NEW
