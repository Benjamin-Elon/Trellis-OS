import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import { JSDOM } from 'jsdom'; // NEW
import exchange from './helpers/exchange-workspace-fixture.cjs'; // NEW
import procurement from './helpers/procurement-fixture.cjs'; // NEW
const plugins = new URL('../drawio/src/main/webapp/plugins/garden_planner_plugins/', import.meta.url); // NEW
async function harness(t) { // NEW
    const dom = new JSDOM('<!doctype html><body><button id="entry">Exchange</button><textarea id="underlying">Unsaved plan</textarea>', { runScripts: 'outside-only', url: 'https://trellis.test/' }); t.after(() => dom.window.close()); // NEW
    const { window } = dom; window.structuredClone = structuredClone; // NEW
    exchange.installExchangeWorkspaceFixture(window); // NEW
    for (const name of ['Trellis_Procurement_Core.js', 'Trellis_Procurement.js', 'Trellis_Allocation_Core.js', 'Trellis_Seeds_Core.js', 'Trellis_Exchange_Core.js', 'Trellis_Inventories.js']) window.eval(await fs.readFile(new URL(name, plugins), 'utf8')); // NEW
    const fixture = procurement.installProcurementFixture(window); // NEW
    const settle = async () => { for (let index = 0; index < 8; index++) await new Promise(resolve => setTimeout(resolve, 0)); }; // NEW
    const button = text => [...window.document.querySelectorAll('button')].find(node => node.textContent === text); // NEW
    const tab = text => [...window.document.querySelectorAll('[role=tab]')].find(node => node.textContent === text); // NEW
    await window.TrellisInventories.openExchange({ purchasing: true, year: 2027 }); await settle(); // NEW
    return { window, fixture, settle, button, tab, document: window.document }; // NEW
} // NEW
test('purchasing integrates with Exchange and consolidates garden purchases into a reviewable order draft', async t => { // NEW
    const h = await harness(t); // NEW
    assert.ok(h.tab('Catalogues')); assert.ok(h.tab('Supplies')); // NEW
    assert.match(h.document.body.textContent, /North Garden/); assert.match(h.document.body.textContent, /Kitchen Garden/); // NEW
    h.button('Create supplier order draft').click(); await h.settle(); // NEW
    assert.equal(h.fixture.snapshot().state.orders.length, 1); // NEW
    assert.equal(h.tab('Orders').getAttribute('aria-selected'), 'true');
    assert.match(h.document.body.textContent, /Order total/);
    const order = h.fixture.snapshot().state.orders[0]; assert.equal(order.lines[0].quantity, 1); assert.equal(order.lines[0].allocations.length, 2); // NEW
    h.button('Orders').click(); h.button('Mark ordered').click(); await h.settle(); // NEW
    assert.equal(h.fixture.snapshot().state.orders[0].status, 'ordered'); // NEW
    assert.equal(h.fixture.snapshot().bom.rows.find(row => row.id === 'north-carrot').needed, 0); // NEW
    assert.equal(h.document.getElementById('underlying').value, 'Unsaved plan'); // NEW
}); // NEW
test('catalogue editor stages product changes until explicit save and guards project switching', async t => { // NEW
    const h = await harness(t); h.tab('Catalogues').click(); h.button('New catalogue').click(); // NEW
    const label = name => [...h.document.querySelectorAll('label')].find(node => node.firstChild.textContent === name)?.querySelector('input,select'); // NEW
    const name = label('Catalogue name'); name.value = 'New irrigation supplier'; name.dispatchEvent(new h.window.Event('input')); // NEW
    const supplier = label('Supplier'); supplier.value = 'Supplier'; supplier.dispatchEvent(new h.window.Event('input')); // NEW
    assert.equal(h.fixture.snapshot().state.catalogues.length, 1); // NEW
    h.button('Save catalogue').click(); await h.settle(); // NEW
    assert.equal(h.fixture.snapshot().state.catalogues.length, 2); assert.equal(h.fixture.snapshot().state.catalogues[1].name, 'New irrigation supplier'); // NEW
}); // NEW

/** Capture IPC arguments synchronously, then hold acceptance while the real editor remains editable. */ // NEW
function delayPurchaseCommand(h) { // NEW
    const original = h.window.trellisInventories.procurementCommand; let accept; // NEW
    h.window.trellisInventories.procurementCommand = input => { const submitted = structuredClone(input); return new Promise(resolve => { accept = async () => resolve(await original(submitted)); }); }; // NEW
    return () => accept(); // NEW
} // NEW

test('catalogue save retains edits typed after the submitted snapshot', async t => { // NEW
    const h = await harness(t); h.tab('Catalogues').click(); const accept = delayPurchaseCommand(h); // NEW
    const name = () => [...h.document.querySelectorAll('label')].find(node => node.firstChild.textContent === 'Catalogue name').querySelector('input'); // NEW
    name().value = 'Submitted catalogue'; name().dispatchEvent(new h.window.Event('input')); h.button('Save catalogue').click(); await h.settle(); // NEW
    name().value = 'Newer catalogue'; name().dispatchEvent(new h.window.Event('input')); await accept(); await h.settle(); // NEW
    assert.equal(h.fixture.snapshot().state.catalogues[0].name, 'Submitted catalogue'); assert.equal(name().value, 'Newer catalogue'); // NEW
    let asked = false; h.window.confirm = () => { asked = true; return false; }; h.button('Back to garden').click(); assert.equal(asked, true); // NEW
}); // NEW

test('withdrawing a catalogue retains edits typed while acceptance is pending', async t => { // NEW
    const h = await harness(t); h.tab('Catalogues').click(); const accept = delayPurchaseCommand(h); // NEW
    const name = () => [...h.document.querySelectorAll('label')].find(node => node.firstChild.textContent === 'Catalogue name').querySelector('input'); // NEW
    const submitted = name().value; h.button('Withdraw catalogue').click(); await h.settle(); // NEW
    name().value = 'Newer while withdrawing'; name().dispatchEvent(new h.window.Event('input')); await accept(); await h.settle(); // NEW
    assert.equal(h.fixture.snapshot().state.catalogues[0].withdrawn, true); assert.equal(h.fixture.snapshot().state.catalogues[0].name, submitted); // NEW
    assert.equal(name().value, 'Newer while withdrawing'); // NEW
}); // NEW

test('starter save retains quantities typed after the submitted snapshot', async t => { // NEW
    const h = await harness(t); h.button('Stock').click(); h.button('Add starter stock').click(); const accept = delayPurchaseCommand(h); // NEW
    const panel = h.document.getElementById(h.tab('Supplies').getAttribute('aria-controls')), quantity = () => panel.querySelector('tbody input[type=number]'); // NEW: ignore the mounted but hidden catalogue's pack inputs.
    quantity().value = '10'; quantity().dispatchEvent(new h.window.Event('input')); h.button('Save starter stock').click(); await h.settle(); // NEW
    quantity().value = '20'; quantity().dispatchEvent(new h.window.Event('input')); await accept(); await h.settle(); // NEW
    assert.equal(h.fixture.snapshot().state.starters.items[0].plants, 10); assert.equal(quantity().value, '20'); // NEW
}); // NEW
test('CSA chart preserves gaps, shows pickup markers and keeps household matching local', async t => { // NEW
    const h = await harness(t); h.tab('Farm shares').click(); h.tab('Find a farm share').click(); await h.settle(); // NEW
    const community = [...h.document.querySelectorAll('label')].find(label => label.firstChild.textContent === 'CSA community').querySelector('select'); community.value = 'community-a'; community.dispatchEvent(new h.window.Event('change')); await h.settle(); // NEW
    const charts = h.document.querySelectorAll('.csa-availability'); // NEW
    assert.ok(charts.length > 0); // NEW
    const carrots = [...charts[0].querySelectorAll('tr')].find(row => row.querySelector('th')?.textContent === 'Carrots'); // NEW
    assert.equal(carrots.querySelectorAll('.csa-availability-bar').length, 2); // NEW
    assert.ok(charts[0].querySelector('.csa-availability-pickup')); // NEW
    assert.match(h.document.body.textContent, /quantities are not specified/); // NEW
    assert.ok(h.fixture.calls.some(row => row.method === 'read')); // NEW
    assert.equal(h.window.exchangeFixture.commands.some(row => JSON.stringify(row).includes('household')), false); // NEW
}); // NEW
test('identity lock clears the purchasing workspace during private operations', async t => { // NEW
    const h = await harness(t); for (const lock of h.window.exchangeFixture.lockListeners) lock(); // NEW
    assert.equal(h.document.querySelector('[role=dialog]'), null); // NEW
}); // NEW

test('closing Exchange guards an unsaved catalogue after the other workflows mount', async t => { // NEW
    const h = await harness(t); let confirmations = 0; h.window.confirm = () => { confirmations++; return false; }; // NEW
    h.tab('Catalogues').click(); h.button('New catalogue').click(); // NEW
    h.button('Back to garden').click(); assert.equal(confirmations, 1); assert.ok(h.document.querySelector('[role=dialog]')); // NEW
    h.button('Discard changes').click(); h.button('Back to garden').click(); assert.equal(h.document.querySelector('[role=dialog]'), null); // NEW
}); // NEW

