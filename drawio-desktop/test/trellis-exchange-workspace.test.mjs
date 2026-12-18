import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import { JSDOM } from 'jsdom'; // NEW
import fixtureModule from './helpers/exchange-workspace-fixture.cjs'; // NEW
const plugins = new URL('../drawio/src/main/webapp/plugins/garden_planner_plugins/', import.meta.url); // NEW
/** Execute real renderer navigation with mixed identities, communities and CSA roles. */ // NEW
async function harness(t, setup) { // NEW
    const dom = new JSDOM('<!doctype html><body><button id="entry">Exchange</button><textarea id="editor">Unsaved garden plan</textarea>', { runScripts: 'outside-only', url: 'https://trellis.test/' }); t.after(() => dom.window.close()); // NEW
    const { window } = dom, { document } = window, fixture = fixtureModule.installExchangeWorkspaceFixture(window); // NEW
    for (const name of ['Trellis_Allocation_Core.js', 'Trellis_Seeds_Core.js', 'Trellis_Exchange_Core.js', 'Trellis_Inventories.js']) window.eval(await fs.readFile(new URL(name, plugins), 'utf8')); // NEW
    if (setup) {
        window.structuredClone=structuredClone;
        for(const name of ['Trellis_Fulfillment_Core.js','Trellis_Fulfillment.js'])window.eval(await fs.readFile(new URL(name,plugins),'utf8'));
        setup(window,fixture);
    }
    const settle = async () => { for (let index = 0; index < 5; index++) await new Promise(resolve => setTimeout(resolve, 0)); }; // NEW
    const button = text => [...document.querySelectorAll('button')].find(node => node.textContent === text), field = label => [...document.querySelectorAll('label')].find(node => node.querySelector('span')?.textContent === label)?.querySelector('input,select,textarea'); // NEW
    const change = async (label, value) => { const control = field(label); assert.ok(control, label); control.value = value; control.dispatchEvent(new window.Event('change', { bubbles: true })); await settle(); }; // NEW
    const tab = name => [...document.querySelectorAll('[role=tab]')].find(node => node.textContent === name); // NEW
    document.querySelector('#entry').focus(); await window.TrellisInventories.openExchange(); await settle(); return { window, document, fixture, button, field, change, tab, settle }; // NEW
} // NEW

test('Exchange settings use one project, private preferences and a reviewed order without leaking the address',async t=>{
    const writes=[];
    const h=await harness(t,(window,fixture)=>{
        const F=window.TrellisFulfillmentCore, api=window.trellisExchange, list=api.list;
        const location={country:'US',name:'Buffalo',latitude:42.9,longitude:-78.9};
        const farm={...F.empty(),revision:1,ship:true,pickup:true,delivery:true,area:'North end',center:location,fee:3,
            groups:[{codes:['US'],rate:'flat',fee:3.5,over:25}]};
        api.setup=async()=>({projects:[fixture.garden],cities:[location],currency:'USD',identityId:'alice',generation:1,preferences:{...F.receiving(),location}});
        api.settings=async data=>{ if(data.preferences||data.farm)writes.push(data);return {admin:true,farm:data.farm||farm,address:'Private gate',preferences:data.preferences}; };
        api.list=async input=>{
            const page=await list(input);
            if(page.discovery)page.discovery.offers[0].fulfillment=farm;
            return page;
        };
    });
    h.tab('Settings').click();await h.settle();
    const panel=h.document.querySelector('#exchange-main-Settings-panel');
    assert.equal(panel.querySelectorAll('[aria-label=Project] option').length,1);
    assert.match(panel.querySelector('[aria-label="Ships to"]').textContent,/United States/);
    panel.querySelectorAll('.tf-head')[2].click();
    assert.match(panel.querySelector('[aria-label="Delivery days"]').textContent,/Fri/);
    h.button('Save settings').click();await h.settle();
    assert.equal(writes[0].farm.revision,2);
    h.button('My receiving preferences').click();
    h.button('Save preferences').click();await h.settle();
    assert.equal(writes[1].preferences.location.country,'US');assert.ok(!writes[1].farm&&!writes[1].address);
    h.tab('Seeds').click();await h.change('Community','community-a');
    const listing=[...h.document.querySelectorAll('.exchange-row')].find(n=>n.textContent.includes('Black Krim'));
    assert.ok(listing); listing.click();await h.settle();
    h.button('Request seeds').click();await h.settle();
    const ship=h.document.querySelector('input[name=tf-request][value=ship]');
    assert.ok(ship);ship.click();
    const review=ship.closest('form') || h.document.querySelector('input[name=tf-request]').closest('form');
    assert.match(review.textContent,/Order total.*3.50/);assert.doesNotMatch(review.textContent,/Private gate/);
    assert.equal(h.fixture.commands.length,0);
});

test('seed and farm share forms follow currency changes until a draft is in progress', async t => {
    const h = await harness(t);
    const update = currency => h.window.dispatchEvent(new h.window.CustomEvent('trellisCurrencyChanged',
        {detail:{identityId:h.fixture.identity,currency}}));
    update('JPY');
    assert.equal(h.field('Original currency').value,'JPY');
    assert.equal(h.field('Price per pickup').step,'1');
    assert.equal(h.field('Original currency (three-letter code)').value,'JPY');
    h.button('Offer seeds').click();
    await h.change('Original currency','GBP');
    update('KWD');
    assert.equal(h.field('Original currency').value,'GBP');
    assert.equal(h.field('Original currency (three-letter code)').value,'JPY');
});
test('Home routes to the matching pickup, discovery and seed screens without issuing commands', async t => {
    const h = await harness(t), home = h.document.querySelector('.exchange-home');
    assert.equal(h.tab('Home').getAttribute('aria-selected'), 'true');
    assert.match(home.querySelector('.exchange-pickup-summary').textContent, /Maple Spring CSA.*24 Meadow Lane/);
    h.button('View pickup').click();
    assert.equal(h.document.activeElement.textContent, 'Open pickup · Maple Spring CSA');
    h.button('Upcoming').click();
    const pickups = [...h.document.querySelectorAll('.exchange-home-line button')].filter(b => b.textContent === 'View pickup');
    pickups[1].click();
    assert.equal(h.document.activeElement.textContent, 'Open pickup · Cedar Spring CSA');
    h.tab('Home').click(); h.button('Find a farm share').click();
    assert.equal(h.tab('Find a farm share').getAttribute('aria-selected'), 'true');
    h.tab('Home').click(); h.button('Find seeds').click();
    assert.equal(h.tab('Find seeds').getAttribute('aria-selected'), 'true');
    assert.equal(h.fixture.commands.length, 0);
});

test('workspace navigation preserves drafts, retains a singleton, and clears private forms on identity lock', async t => { // NEW
    const h = await harness(t); assert.ok(h.document.querySelector('.trellis-exchange-workspace')); // NEW
    await h.window.TrellisInventories.openExchange(); assert.equal(h.document.querySelectorAll('[role=dialog]').length, 1); // NEW
    h.button('Offer seeds').click(); const quantity = h.field('Number of seeds'); quantity.value = '37'; quantity.dispatchEvent(new h.window.Event('input', { bubbles: true })); // NEW
    h.tab('My exchanges').click(); h.tab('Find seeds').click(); h.button('Offer seeds').click(); assert.equal(quantity.value, '37'); // NEW
    h.button('Back to garden').click(); assert.equal(h.document.querySelector('[role=dialog]'), null); assert.equal(h.document.activeElement.id, 'entry'); // NEW
    await h.window.TrellisInventories.openExchange(); assert.equal(h.field('Number of seeds').value, '37'); // NEW
    for (const lock of h.fixture.lockListeners) lock(); assert.equal(h.document.querySelector('[role=dialog]'), null); // NEW
    await h.window.TrellisInventories.openExchange(); assert.equal(h.field('Number of seeds').value, ''); assert.equal(h.document.querySelector('#editor').value, 'Unsaved garden plan'); // NEW
}); // NEW
test('seed views separate offers and wants and personal listing actions retain their own community', async t => { // NEW
    const h = await harness(t); await h.change('Community', 'community-a'); // NEW
    const browse = h.document.querySelector('[aria-label="Browse"]'); assert.match(browse.textContent, /Offer: Black Krim/); assert.doesNotMatch(browse.textContent, /Request: Wanted lettuce/); // NEW
    await h.change('Browse listings', 'want'); assert.match(browse.textContent, /Request: Wanted lettuce/); assert.doesNotMatch(browse.textContent, /Offer: Black Krim/); // NEW
    h.tab('My listings').click(); await h.settle(); const open = [...h.document.querySelectorAll('button')].find(node => node.textContent.startsWith('Calendula ·')); assert.ok(open); open.click(); // NEW
    const own = h.document.querySelector('[aria-label="My listings"]'); [...own.querySelectorAll('button')].find(node => node.textContent === 'Withdraw listing').click(); await h.settle(); assert.equal(h.fixture.commands.at(-1).communityId, 'community-b'); // NEW
    h.tab('My exchanges').focus(); h.tab('My exchanges').dispatchEvent(new h.window.KeyboardEvent('keydown', { key: 'Home', bubbles: true })); assert.equal(h.tab('Find seeds').getAttribute('aria-selected'), 'true'); // NEW
}); // NEW
test('CSA calendar keeps multiple subscriptions across discovery filters and handles leap-day cells', async t => { // NEW
    const h = await harness(t); assert.equal(h.tab('My subscriptions').getAttribute('aria-selected'), 'true'); // NEW
    const cell = h.document.querySelector('[data-date="2028-02-29"]'); assert.ok(cell); assert.equal(cell.querySelectorAll('button').length, 3); // NEW
    await h.change('CSA community', 'community-b'); assert.equal(h.document.querySelector('[data-date="2028-02-29"]').querySelectorAll('button').length, 3); // NEW
    const open = [...h.document.querySelectorAll('button')].find(node => node.textContent === 'Open pickup · Maple Spring CSA'); open.click(); await h.settle(); const selected = h.document.querySelector('[data-csa-season="member-season"]'); assert.equal([...selected.querySelectorAll('label')].find(node => node.querySelector('span')?.textContent === 'Pickup').querySelector('select').value, 'pickup-leap'); // CHANGE
    assert.ok(h.fixture.reads.filter(row => row.seasonId).every(row => row.communityId === undefined)); // NEW
    h.button('Next month').click(); assert.ok(h.document.querySelector('[data-date="2028-03-15"]')); assert.equal(h.document.querySelector('[data-date="2028-02-01"]'), null); // CHANGE: calendar dates are independent of the host locale.
    h.tab('Find a farm share').click(); h.button('Request CSA enrollment').click(); await h.settle(); assert.equal(h.fixture.commands.find(row => row.kind === 'csa.request').communityId, 'community-b', 'new enrollments resolve the advertised community before a private contact exists'); // NEW
}); // NEW
test('producer date list confirms one enrolled subscriber and Activity shortcuts reveal the exact action', async t => { // NEW
    const h = await harness(t); h.tab('Farm shares').click(); h.tab('Manage farm shares').click(); // NEW
    const layout = h.document.querySelector('.exchange-pickup-layout'); [...layout.querySelectorAll('.exchange-pickup-list button')].find(node => node.dataset.pickupDate === '2028-02-29').click(); assert.match(layout.textContent, /charlie/); assert.equal(layout.querySelectorAll('table tr').length, 2); // CHANGE
    [...layout.querySelectorAll('button')].find(node => node.textContent === 'Confirm pickup').click(); await h.settle(); const command = h.fixture.commands.find(row => row.kind === 'csa.collect'); assert.equal(command.data.enrollmentId, 'owner-season-enrollment'); assert.equal(command.data.pickupId, 'pickup-leap'); assert.equal(command.data.confirm, true); assert.equal(command.communityId, undefined); // NEW
    const activityTab = [...h.document.querySelectorAll('[role=tab]')].find(node => node.textContent.startsWith('Activity')); activityTab.click(); // NEW
    const groups = [...h.document.querySelectorAll('.exchange-activity-list')]; assert.equal(groups.length, 3); assert.equal(groups.reduce((sum, node) => sum + node.children.length, 0), 3); // NEW
    h.button('Seed agreement · Maple Plot').click(); await h.settle(); assert.equal(h.tab('My exchanges').getAttribute('aria-selected'), 'true'); assert.equal(h.document.activeElement.dataset.exchangeAction, 'trade.receive'); // NEW
    assert.equal(h.document.querySelector('[aria-label="Private seed agreements"] table').rows.length, 3); // NEW
}); // NEW

test('browse changes invalidate seed details and never retarget the open listing draft', async t => {
    const h = await harness(t);
    await h.change('Community', 'community-a');
    h.button('Offer seeds').click();
    await h.change('Public title', 'For my neighbors');
    h.tab('Find seeds').click();
    h.document.querySelector('.exchange-list .exchange-row').click();
    await h.change('Search crops, varieties, or areas', 'missing');
    assert.equal(h.document.querySelector('[aria-label="Browse"] .exchange-detail').textContent, '');
    await h.change('Search crops, varieties, or areas', '');
    h.document.querySelector('.exchange-list .exchange-row').click();
    await h.change('Community', 'community-b');
    assert.doesNotMatch(h.document.querySelector('[aria-label="Browse"]').textContent, /Black Krim/);
    h.button('Offer seeds').click();
    assert.equal(h.field('Publish in community').value, 'community-a');
    assert.equal(h.field('Public title').value, 'For my neighbors');
});


test('a new season keeps its publication community when discovery changes', async t => {
    const h = await harness(t);
    h.tab('Farm shares').click(); h.tab('Manage farm shares').click(); h.button('New season').click();
    await h.change('Publish season in', 'community-a');
    h.tab('Find a farm share').click(); await h.change('CSA community', 'community-b');
    h.tab('Manage farm shares').click();
    assert.equal(h.field('Publish season in').value, 'community-a');
    assert.equal(h.fixture.commands.length, 0);
    h.button('Back to management').click();
    assert.equal(h.field('Publish season in').closest('section').hidden, true);
});

test('CSA drafts and thread pages follow the addressed enrollment only', async t => {
    const h = await harness(t);
    const scope = h.document.querySelector('[data-csa-season="owner-season"]');
    const message = scope.querySelector('textarea'), change = h.field('Enrollment for changes');
    const click = text => [...scope.querySelectorAll('button')].find(node => node.textContent === text).click();
    h.window.trellisExchange.csaRead = async ({ enrollmentId, before }) => ({ page: { entries: [{ actor: 'alice', text: enrollmentId }], next: before ? null : 'older' } });
    message.value = 'Hi Charlie'; message.dispatchEvent(new h.window.Event('input'));
    click('Read private messages'); await h.settle();
    assert.equal([...scope.querySelectorAll('button')].find(b => b.textContent === 'Older CSA messages').hidden, false);
    await h.change('Enrollment for changes', 'pending');
    assert.equal(message.value, ''); assert.equal(scope.closest('article').querySelector('ol').textContent, '');
    message.value = 'Hi Dan'; message.dispatchEvent(new h.window.Event('input'));
    click('Send CSA message'); await h.settle();
    assert.deepEqual(h.fixture.commands.at(-1).data, { enrollmentId: 'pending', text: 'Hi Dan' });
    change.value = 'owner-season-enrollment'; change.dispatchEvent(new h.window.Event('change'));
    assert.equal(message.value, 'Hi Charlie');
});

test('pickup share size and count reflect changes effective at the original pickup date', async t => {
    const h = await harness(t);
    for (const {season} of h.fixture.records) {
        season.revision++;
        season.sizes.push({id:'new', name:'Family'});
        Object.values(season.enrollments)[0].changes = [{from:'2028-02-29', count:2, sizeId:'new', quote:{pickupIds:['pickup-leap']}}];
    }
    h.button('Refresh CSA').click(); await h.settle();
    assert.match(h.document.querySelector('.exchange-calendar-layout .exchange-detail').textContent, /2 × Family/);
    [...h.document.querySelectorAll('.exchange-pickup-list button')].find(b=>b.dataset.pickupDate === '2028-02-29').click();
    assert.match(h.document.querySelector('.exchange-pickup-layout table').textContent, /2 × Family/);
});
