import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import { JSDOM } from 'jsdom'; // NEW
import exchange from './helpers/exchange-workspace-fixture.cjs'; // NEW
import procurement from './helpers/procurement-fixture.cjs'; // NEW
const plugins = new URL('../drawio/src/main/webapp/plugins/garden_planner_plugins/', import.meta.url); // NEW
import matching from './helpers/csa-matching-fixture.cjs';
async function harness(t, withMatches = false, extraRequirements = [], projectOwned = false) {
    const dom = new JSDOM('<!doctype html><body><button id="entry">Exchange</button><textarea id="underlying">Unsaved plan</textarea>', { runScripts: 'outside-only', url: 'https://trellis.test/' }); t.after(() => dom.window.close()); // NEW
    const { window } = dom; window.structuredClone = structuredClone; // NEW
    exchange.installExchangeWorkspaceFixture(window); // NEW
    window.eval(await fs.readFile(new URL('../../js/trellis-garden-picker.js', plugins), 'utf8'));
    for (const name of ['Trellis_Procurement_Core.js', 'Trellis_Fulfillment_Core.js', 'Trellis_Supplier_Matching_Core.js', 'Trellis_Procurement.js', 'Trellis_Allocation_Core.js', 'Trellis_Seeds_Core.js', 'Trellis_Exchange_Core.js', 'Trellis_Inventories.js']) window.eval(await fs.readFile(new URL(name, plugins), 'utf8'));
    const fixture = procurement.installProcurementFixture(window);
    if (typeof projectOwned === 'function') projectOwned(window);
    else if (projectOwned) {
        const read = window.trellisInventories.procurementRead;
        window.trellisInventories.procurementRead = async input => ({ ...await read(input), projectOwnership: 1 });
    }
    if (extraRequirements.length) fixture.snapshot().requirements.push(...extraRequirements);
    if (withMatches) {
        window.eval(await fs.readFile(new URL('../../js/trellis-spatial.js', plugins), 'utf8'));
        window.eval(await fs.readFile(new URL('../../js/trellis-irrigation-core.js', plugins), 'utf8'));
        for (const file of ['Trellis_Planner_Core.js','Trellis_CSA_Matching_Core.js','Trellis_CSA_Matching.js']) {
            window.eval(await fs.readFile(new URL(file,plugins),'utf8'));
        }
        matching.installCsaMatchingFixture(window);
    }
    const settle = async () => { for (let index = 0; index < 8; index++) await new Promise(resolve => setTimeout(resolve, 0)); }; // NEW
    const button = text => [...window.document.querySelectorAll('button')].find(node => node.textContent === text); // NEW
    const tab = text => [...window.document.querySelectorAll('[role=tab]')].find(node => node.textContent === text); // NEW
    await window.TrellisInventories.openExchange(withMatches ? {matchCsa:true,matchProjectId:'diagram',year:2027} : { purchasing: true, year: 2027 }); await settle();
    return { window, fixture, settle, button, tab, document: window.document }; // NEW
} // NEW
test('project owners select extras in named panels and receive one bill after confirmation', async t => {
    const calls = [];
    const h = await harness(t,false,[],window => {
        window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
        window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new window.Event('close')); };
        const api = window.trellisInventories, list = api.list, read = api.procurementRead;
        api.list = async () => {
            const result = await list();
            Object.assign(result.inventories[0],{unified:true,projectName:'Rivera Garden'});
            result.inventories.push({diagramId:'nursery',unified:true,projectName:'Willow Nursery',name:'Nursery',ownerIdentityId:'alice'});
            return result;
        };
        api.procurementRead = async args => ({...await read(args),projectOwnership:1,landscape:[],transfers:[],materialOrders:[]});
        api.procurementCommand = async input => {
            calls.push(input);
            if (input.action === 'transfer.preview') return {revision:'base',offers:[
                {id:'blue',name:'Blueberries',section:'starters',unit:'plant',available:12},
                {id:'tool',name:'Shears',section:'equipment',unit:'each',available:3}
            ],needs:[{id:'blue',needed:8}]};
            if (input.data.sourceRevision === 'base') return {
                state:'review', revision:'updated', targetRevision:'new-target',
                offers:[{id:'blue',name:'Blueberries',section:'starters',unit:'plant',available:9}], needs:[{id:'blue',needed:8}]
            };
            return {id:'transfer-1',at:1,ticket:{bill:[{name:'Blueberries',unit:'plant',supplied:9,needed:8,outstanding:0,extra:1}]}};
        };
    });
    const open = async () => { h.button('Transfer supplies from another project').click(); await h.settle(); };
    await open();
    const dialog = () => h.document.querySelector('dialog.transfer-dialog');
    assert.match(dialog().textContent,/Available from Willow Nursery/);
    assert.match(dialog().textContent,/Selected for Rivera Garden/);
    h.button('Fill project needs').click();
    const quantity = () => dialog().querySelector('input[type=number]');
    assert.equal(quantity().value,'8');
    assert.equal(dialog().querySelectorAll('input[type=number]').length,1);
    quantity().value = '9';
    quantity().dispatchEvent(new h.window.Event('input'));
    h.button('Fill project needs').click();
    assert.equal(quantity().value,'9');
    assert.match(dialog().textContent,/3 left after transfer/);
    dialog().querySelector('.transfer-row .danger').click();
    assert.equal(quantity(),null);
    [...dialog().querySelectorAll('button')].find(b => b.textContent === 'Cancel').click();
    assert.equal(calls.length,1);
    await open();
    h.button('Fill project needs').click();
    quantity().value = '9';
    quantity().dispatchEvent(new h.window.Event('input'));
    h.button('Transfer').click();
    await h.settle();
    assert.equal(calls.at(-1).action,'transfer.confirm');
    assert.equal(calls.at(-1).data.lines[0].quantity,9);
    assert.match(dialog().textContent,/Nothing moved/);
    assert.equal(quantity().value,'9');
    assert.equal(quantity().disabled,false);
    assert.match(dialog().textContent,/0 left after transfer/);
    h.button('Transfer').click();
    await h.settle();
    assert.equal(calls.at(-1).baseRevision,'new-target');
    assert.equal(calls.at(-1).data.sourceRevision,'updated');
    assert.match(dialog().textContent,/Bill of materials/);
    assert.match(dialog().textContent,/Outstanding/);
});

test('Year Planner opens household recommendations, comparison uses edited quantities, and request carries only the selected farm terms', async t => {
    const h=await harness(t,true), {window,document,button}=h;
    assert.equal(h.tab('Farm shares').getAttribute('aria-selected'),'true');
    assert.equal(h.tab('Find a farm share').getAttribute('aria-selected'),'true');
    const scope=window.matchingFixture.calls[0];
    assert.equal(scope.projectId,'diagram');assert.equal(scope.year,2027);assert.equal(scope.communityId,'');
    assert.match(document.querySelector('.csa-match-summary').textContent,/50%/);
    const count=document.querySelector('.csa-match-controls input');
    const price=()=>document.querySelector('.csa-matching .exchange-detail [aria-live]').textContent;
    assert.match(price(),/80/);
    document.querySelectorAll('[data-compare]').forEach(box=>box.click());
    assert.equal(document.querySelectorAll('[data-compare]:checked').length,4);
    count.value='2';count.dispatchEvent(new window.Event('input'));
    assert.equal(button('Request CSA enrollment').disabled,true);
    count.value='1';count.dispatchEvent(new window.Event('input'));
    button('Season calendar').click();
    assert.match(document.querySelector('.csa-matching .exchange-detail').textContent,/Week of/);
    button('Cost and value').click();assert.match(document.body.textContent,/Estimated savings/);
    document.querySelector('[data-season="farm-1"]').click();
    button('Request CSA enrollment').click(); await h.settle();
    const command=window.exchangeFixture.commands.find(row=>row.kind==='csa.request');
    assert.equal(command.communityId,'community-b');assert.equal(command.target,'farm-1');
    assert.deepEqual(Object.keys(command.data).sort(),['count','id','offerRevision','pickupId','reviewedPickupIds','sizeId']);
});
test('background status preserves comparisons until offer terms change', async t => {
    const h = await harness(t,true);
    const first = h.document.querySelector('[data-compare]');
    first.click();
    const refresh = async () => {
        h.window.exchangeFixture.listeners.forEach(listener => listener());
        await new Promise(resolve => setTimeout(resolve, 900));
        await h.settle();
    };
    await refresh();
    assert.ok(first.isConnected && first.checked);
    // An updated directory with the old basket cannot advertise an outdated recommendation.
    h.window.matchingFixture.offers[0].offerRevision++;
    await refresh();
    assert.equal(first.isConnected, false);
    assert.equal(h.document.querySelector('[data-season]').dataset.season, 'farm-1');
});
test('stale directory and basket responses cannot replace a newly selected planning year', async t => {
    const h = await harness(t, true), service = h.window.trellisExchange;
    const initial = service.csaMatches;
    let late, latePreview;
    service.csaMatches = async (scope, preview) => {
        const result = await initial(scope);
        if (scope.year !== 2027) return result;
        latePreview = () => preview({ ...result, needs: result.base.needs });
        latePreview();
        await new Promise(resolve => { late = resolve; });
        return result;
    };
    h.button('Refresh recommendations').click();
    await h.settle();
    assert.match(h.document.querySelector('.csa-matching').textContent, /Checking expected baskets/);
    const year = h.document.querySelector('.csa-matching input[type=number]');
    year.value = '2028';
    year.dispatchEvent(new h.window.Event('change'));
    await h.settle();
    latePreview(); late(); await h.settle();
    assert.match(h.document.querySelector('.csa-matching').textContent, /No saved plan/);
    assert.equal(h.document.querySelector('.csa-match-summary'), null);
    assert.equal(h.document.querySelectorAll('[data-season]').length, 6);
});
test('Home recommendation link, unavailable summary, owner approval and lock cleanup', async t=>{
    const h=await harness(t,true);
    h.tab('Home').click();h.button('Review farm shares').click();
    h.document.querySelector('[data-season="farm-5"]').click();
    assert.match(h.document.querySelector('.csa-matching .exchange-detail').textContent,/Quantity estimates unavailable/);
    h.tab('Manage farm shares').click();h.button('Review basket contents').click();await h.settle();
    h.button('Share these quantities').click();await h.settle();
    assert.equal(h.window.exchangeFixture.commands.find(row=>row.kind==='csa.basket.share').data.previewDigest,'reviewed');
    h.window.exchangeFixture.lockListeners.forEach(callback=>callback());
    assert.equal(h.document.querySelector('.csa-match-summary'),null);
});
for (const shared of [true, false]) test('Orders identifies who can see drafts and how to contact suppliers, shared=' + shared, async t => {
    const h = await harness(t, false, [], shared);
    h.button('Create supplier order draft').click();
    await h.settle();
    const text = h.document.body.textContent;
    assert.match(text, shared ? /All Project Owners can see drafts and orders/ : /Drafts and orders are private to you/);
    assert.match(text, /Nothing is sent to suppliers automatically/);
    assert.doesNotMatch(text, shared ? /private to you/ : /All Project Owners/);
});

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
test('the irrigation shopping list itemizes elevation and withholds unmeasured quantities', async t => {
    const row = {gardenKey:'north',garden:'North Garden',section:'irrigation',unit:'m',varietyRef:''};
    const h = await harness(t, false, [
        {...row,id:'grade',ref:'mainline',name:'Uphill tubing',quantity:15.24,allowanceM:2.6727},
        {...row,id:'unknown',ref:'secondary',name:'Branch tubing',quantity:0,issue:'Review the pipe route'}
    ]);
    const cells = label => [...h.document.querySelectorAll('.procurement-scroll tbody tr')]
        .find(tr=>tr.textContent.includes(label)).cells;
    assert.match(cells('Uphill tubing')[1].textContent,/15.24 m.*2.673 m elevation allowance/);
    assert.equal(cells('Branch tubing')[1].textContent,'Review route');
    assert.equal(cells('Branch tubing')[4].textContent,'Unknown');
});

test('a project count, two partial deliveries and a correction update stock and shopping together', async t => {
    const h = await harness(t);
    const change = (control, n) => { control.value = String(n); control.dispatchEvent(new h.window.Event('input')); };
    const carrot = () => [...h.document.querySelectorAll('.procurement-scroll tbody tr')].find(tr => tr.textContent.includes('Carrot'));
    const key = JSON.stringify(['seeds','carrot','']);
    const count = carrot().querySelector('input[type=number]');
    change(count, 5);
    [...carrot().querySelectorAll('button')].find(node => node.textContent === 'Save count').click(); await h.settle();
    assert.equal(h.fixture.snapshot().onHand[key], 5);
    assert.equal(h.fixture.snapshot().bom.rows.filter(r=>r.ref==='carrot').reduce((n, r)=>n+r.available,0),5);
    h.button('Create supplier order draft').click(); await h.settle();
    h.button('Mark ordered').click(); await h.settle();
    for (const n of [30,80,60]) {
        change(carrot().querySelector('input[type=number]'), n);
        assert.match(carrot().textContent, new RegExp('→ ' + (5+n) + ' seeds'));
        h.button(n === 60 ? 'Correct receipt' : 'Record receipt').click(); await h.settle();
        assert.equal(h.fixture.snapshot().onHand[key], 5+n);
    }
    assert.doesNotMatch(h.document.body.textContent, /Confirm inventory updated|Manual available/);
    h.button('Stock').click(); await h.settle();
    assert.match(h.document.body.textContent, /Irrigation materials/);
    assert.equal(carrot().querySelector('input').value, '65');
});
test('supplier comparisons toggle saved choices, distinguish coverage, review adoptions and draft a split basket', async t => {
    const h = await harness(t);
    const cards = () => h.document.querySelectorAll('.supplier-match-card');
    const preferences = h.fixture.snapshot().state.mappings;
    h.button('Find supplier matches').click(); await h.settle();
    assert.equal(cards().length, 1);
    assert.match(cards()[0].textContent, /3 of 4 needs covered/);
    assert.match(h.document.querySelector('.supplier-matches').textContent, /1 uncovered requirement/);
    const needs = h.document.querySelector('.supplier-comparison .supplier-needs');
    assert.equal(needs.querySelectorAll('.supplier-needs-list>div').length, 4);
    assert.match(needs.textContent, /Kitchen Garden.*40 seeds/);
    assert.match(needs.textContent, /North Garden.*60 seeds/);
    const toggle = h.document.querySelector('.supplier-needs-toggle');
    toggle.click();
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    h.button('Review stock and products').click();
    assert.ok(h.document.activeElement.classList.contains('procurement-stock-table'));
    h.document.querySelector('.supplier-matches input[type=checkbox]').click(); await h.settle();
    assert.equal(h.fixture.calls.at(-1).input.unlock, true);
    h.button('Search more suppliers').click(); await h.settle();
    assert.equal(cards().length, 2);
    assert.match(cards()[0].textContent, /1 supplier · 4 of 4/);
    assert.match(cards()[1].textContent, /2 suppliers · 4 of 4/);
    assert.match(h.document.querySelector('.supplier-match-savings').textContent, /8.00/);
    const detail = cards()[1].querySelector('details'), submit = detail.querySelector('button');
    detail.querySelector('summary').click();
    assert.match(detail.textContent, /North Garden 60 seeds · Kitchen Garden 40 seeds|Kitchen Garden 40 seeds · North Garden 60 seeds/);
    assert.equal(submit.disabled, true);
    detail.querySelector('input').click();
    assert.equal(submit.disabled, false);
    submit.click(); await h.settle();
    assert.equal(h.tab('Orders').getAttribute('aria-selected'), 'true');
    const state = h.fixture.snapshot().state;
    assert.equal(state.orders.length, 2);
    assert.equal(state.adopted[0].id, 'elm-trays');
    assert.deepEqual(state.mappings, preferences);
    const call = h.fixture.calls.find(c => c.action === 'orders.match');
    assert.deepEqual(Object.keys(call.data).sort(), ['basketId', 'reviewed', 'unlock', 'wider']);
    assert.ok(state.orders.every(o => o.status === 'draft'));
});

test('both procurement toolbars count project defaults and roll back a blocked garden change', async t => {
    const h = await harness(t), api = h.window.trellisInventories, read = api.procurementRead;
    let count = 4;
    api.procurementRead = async input => {
        const data = await read(input);
        data.gardens = ['North', 'West', 'East', 'Acre', 'Herbs'].slice(0,count).map(name => ({key:name, name}));
        return data;
    };
    const triggers = () => [...h.document.querySelectorAll('.procurement-toolbar .trellis-garden-source')];
    const search = () => h.document.querySelector('.trellis-garden-sources input');
    const key = key => h.document.activeElement.dispatchEvent(new h.window.KeyboardEvent('keydown', {key,bubbles:true}));
    const refresh = async () => {
        [...h.document.querySelectorAll('.procurement-toolbar button')].find(node => node.textContent === 'Refresh').click();
        await h.settle();
    };
    h.tab('Catalogues').click();
    await refresh();
    triggers()[0].click();
    assert.equal(search(), null);
    key('Escape');
    count = 5;
    await refresh();
    assert.equal(triggers().length, 2);
    for (const trigger of triggers()) {
        trigger.click();
        assert.equal(search().placeholder, 'Search gardens');
        assert.deepEqual([...h.document.querySelectorAll('.trellis-garden-sources [role=option]')].map(n => n.textContent),
            ['Project defaults / all gardens', 'Acre', 'East', 'Herbs', 'North', 'West']);
        key('Escape');
    }
    h.button('New catalogue').click();
    const name = [...h.document.querySelectorAll('label')].find(node => node.firstChild.textContent === 'Catalogue name').querySelector('input');
    name.value = 'Unsaved supplier';
    name.dispatchEvent(new h.window.Event('input'));
    const trigger = triggers().find(node => node.closest('[role=tabpanel]')?.hidden === false) || triggers()[0];
    trigger.click();
    search().value = 'herb'; search().dispatchEvent(new h.window.Event('input', {bubbles:true}));
    key('Enter');
    assert.match(h.document.body.textContent, /Save or discard catalogue/);
    assert.equal(trigger.textContent, 'Project defaults / all gardens');
    assert.equal(name.value, 'Unsaved supplier');
});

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

