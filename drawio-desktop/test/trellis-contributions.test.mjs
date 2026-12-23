import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { JSDOM } from 'jsdom';
import fixture from './helpers/exchange-workspace-fixture.cjs';
import { testHomeCity, testLicense } from './helpers/home-city.mjs';
import { createIdentityService } from '../src/main/trellis-identity-service.js';
import { createContributions } from '../src/main/trellis-contributions.js';
import { contribution, minor, period } from '../src/main/trellis-contribution-ledger.js';
import { contributionSources } from '../src/main/trellis-contribution-sources.js';

function exchange(owner) {
    const from = { diagramId:'a', gardenId:'g' };
    const trade = {id:'seed',status:'completed',price:{amount:103,currency:'USD'},listingQuotes:[{name:'Private tomato packet',terms:{kind:'sale'}}],
        lines:[{from}],partyGardens:{[owner]:[from]}};
    const enrollment = {id:'e',status:'accepted',member:'Customer',quote:{currency:'USD',pickupIds:['a','b'],perPickup:250},changes:[]};
    const record = {owner:true,seasonId:'farm',season:{name:'Sunny farm',pickups:[{id:'a'},{id:'b'}],enrollments:{e:enrollment}}};
    return {trade,record,enrollment,list:async () => ({agreements:[{id:'seed'}],trades:[trade]}),
        csaRead:async () => record,csaList:async () => ({enrollments:[record]})};
}
async function desktop(t, name='primary') {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(),'trellis-contribution-'));
    t.after(() => fs.rm(dir,{recursive:true,force:true}));
    const identities = createIdentityService({root:dir,listCities:async()=>[testHomeCity],
        transportFactory:async()=>({getTransportIdentity:async()=>({deviceId:name,publicKey:'test-public'}),
            configureIdentityMetadata:async()=>{},stop:async()=>{},memberConnections:()=>({available:true,connections:{primary:{connected:true},secondary:{connected:true}}})}),
        adoptTransport:async()=>{},protectPending:x=>x,unprotectPending:x=>x,protectSession:x=>x,unprotectSession:x=>x});
    if (name === 'primary') {
        await identities.create({username:'Test',password:'test-password',homeCityId:testHomeCity.cityId,license:testLicense});
        await identities.saveProfile({...identities.session(),profile:{displayName:'Test'}});
    }
    return identities;
}
async function seller(t,checkout) {
    const identities = await desktop(t);
    const session = identities.session(), api = exchange(session.identityId);
    const options = {identities,exchange:api,checkout,zone:()=> 'America/New_York',now:()=>clock};
    let clock=Date.parse('2026-03-01T17:00Z');
    const service = createContributions(options);
    const view = () => service.overview({...session,sales:true});
    const send = async cmd => service.command({...session,command:{head:(await view()).head,id:randomUUID(),...cmd}});
    return {api,options,session,service,send,view,advance:date=>{clock=Date.parse(date)}};
}
const sale = (row,gross,fees=0) => ({kind:'sale',source:row.key,target:row.target,expectedTotal:row.total,gross,fees});

test('tenths of a percentage point, minor units, half-up rounding and local month boundary',()=>{
    assert.equal(contribution(500,10),1);
    assert.equal(contribution(24500,150),368);
    assert.equal(contribution(10000,0),0);
    assert.equal(contribution(25,1000),3);
    for (const bad of [25,-10,1010,NaN,1.2]) assert.throws(()=>contribution(100,bad));
    assert.equal(minor(12,'JPY'),12);
    assert.equal(minor(1.125,'KWD'),1125);
    assert.equal(minor(1.005,'CAD'),101);
    assert.equal(minor(12.5,'JPY'),13);
    assert.equal(minor(1.0005,'KWD'),1001);
    assert.equal(minor(175.25,'HUF'),17525);
    assert.equal(period(Date.parse('2026-04-01T00:00Z'),'America/New_York'),'2026-03');
});

test('republishing a farm share does not transfer the original seller’s personal revenue', async () => {
    const api = exchange('alice'), sources = contributionSources(api);
    api.record.season.owner = 'alice';
    api.record.season.operator = 'bob';
    const target = { type: 'csa', seasonId: 'farm', enrollmentId: 'e' };
    await assert.rejects(sources.current(target, 'bob'));
    assert.deepEqual((await sources.list('bob')).items, []);
    assert.equal((await sources.current(target, 'alice')).total, 50000);
});

test('the seller alone can record completed sales, CSA increases only affect future quoted pickups',async()=>{
    const api=exchange('alice'),sources=contributionSources(api);
    const target={type:'seeds',agreementId:'seed'};
    await assert.rejects(sources.current(target,'bob'));
    api.trade.status='accepted';
    await assert.rejects(sources.current(target,'alice'));
    api.trade.status='completed';
    api.trade.price = { amount: 0 };
    api.trade.fulfillment = { subtotal: 0, fee: 3.50, total: 3.50, currency: 'USD' };
    api.trade.listingQuotes[0].terms = { kind: 'sale', price: { amount: 0 } };
    await assert.rejects(sources.current(target,'alice'));
    api.trade.price = { amount: 4, currency: 'USD' };
    api.trade.listingQuotes.push({ name: 'Basil', terms: { kind: 'sale', price: api.trade.price } });
    assert.equal((await sources.current(target,'alice')).total,400);
    api.trade.listingQuotes[0].terms = { kind: 'barter' };
    await assert.rejects(sources.current(target,'alice'));
    api.enrollment.changes.push({quote:{pickupIds:['b'],perPickup:350}});
    assert.equal((await sources.list('alice')).items[0].total,60000);
    api.record.owner=false;
    assert.equal((await sources.list('alice')).items.length,0);
});

test('encrypted history survives restart, rejects duplicates and stale forms, later refunds use the original rate',async t=>{
    const f=await seller(t);
    await f.send({kind:'rate',rate:100});
    const original=await f.view(), [seed,csa]=original.sales;
    const command={...sale(seed,10300,300),id:randomUUID(),head:original.head};
    await f.send(command); await f.send(command);
    await assert.rejects(f.send({...command,fees:0}),/different operation/);
    await assert.rejects(f.send(sale(seed,10300,300)),/remaining/);
    await f.send({kind:'rate',rate:200});
    await assert.rejects(f.send({...sale(csa,100),head:original.head}),/changed/);
    await assert.rejects(f.send(sale(csa,100,101)),/Fees/);
    await f.send(sale(csa,25000));
    f.advance('2026-05-01T18:00Z');
    const [march]=(await f.view()).statements;
    assert.equal(march.amount,600);assert.equal(march.status,'unpaid');
    await f.send({kind:'defer',statement:march.id});
    for(const [gross,fees] of [[300,0],[10000,300]]) await f.send({kind:'adjust',sale:command.id,gross,fees});
    await f.send(sale(csa,25000));
    const result=await createContributions(f.options).overview(f.session);
    assert.equal(result.statements[1].amount,600);
    assert.equal(result.statements[1].deferred,true);
    assert.equal(result.statements[0].amount,400);
    assert.equal(result.statements[0].rows[0].rate,100);
    const dir=path.join(f.options.identities.metadataRoot(f.session.identityId),'contributions-v1');
    const file=path.join(dir,(await fs.readdir(dir)).sort()[1]);
    const raw=await fs.readFile(file,'utf8');
    assert.doesNotMatch(raw,/Private tomato|Customer|10300|amount|gross/);
    const record=JSON.parse(raw);record.payload.time++;
    await fs.writeFile(file,JSON.stringify(record));
    await assert.rejects(f.view(),/signature/);
});
test('a linked desktop submits to the writer, hands over explicitly and cannot issue a stale second change',async t=>{
    const first=await desktop(t),second=await desktop(t,'secondary');
    const { request }=await second.createPairRequest({deviceName:'Laptop'});
    const { setup }=await first.approvePairRequest({request});
    const {identityId}=await second.importSetup({setup,password:'test-password'});
    await second.unlock({identityId,password:'test-password'});
    const a=first.session(),b=second.session();
    const sync=async(from,to)=>fs.cp(path.join(from.metadataRoot(identityId),'contributions-v1'),path.join(to.metadataRoot(identityId),'contributions-v1'),{recursive:true});
    const writer=createContributions({identities:first,exchange:exchange(identityId)});
    const peer=createContributions({identities:second,exchange:exchange(identityId),wait:async()=>{
        await sync(second,first);await writer.poll();await sync(first,second);
    }});
    await writer.command({...a,command:{kind:'rate',head:'',id:randomUUID(),rate:100}});
    await sync(first,second);
    const snapshot=await peer.overview(b);
    assert.equal(snapshot.local,false);assert.equal(snapshot.online,true);
    await peer.command({...b,command:{kind:'rate',head:snapshot.head,id:randomUUID(),rate:120}});
    assert.equal((await writer.overview(a)).rates[1].rate,120);
    await assert.rejects(writer.command({...a,command:{kind:'rate',head:snapshot.head,id:randomUUID(),rate:220}}),/changed/);
    await writer.command({...a,command:{kind:'transfer',head:(await writer.overview(a)).head,id:randomUUID(),target:b.deviceId}});
    await sync(first,second);
    assert.equal((await writer.overview(a)).local,false);
    assert.equal((await peer.overview(b)).local,true);
    await peer.command({...b,command:{kind:'rate',id:randomUUID(),head:(await peer.overview(b)).head,rate:0}});
    await sync(second,first);
    assert.equal((await writer.overview(a)).rates.at(-1).rate,0);
});
test('sales keep their own units and refund credits stay in the original currency after a change',async t=>{
    let currency='CAD';
    const f=await seller(t,{
        currencies:async()=>({JPY:{minimum:null,increment:1,maximum:99999999}}),
        request:async p=>({reference:p.id,status:'expired',reason:'minimum',amount:p.amount,currency:p.currency})
    });
    const view=()=>createContributions({...f.options,library:{getCurrencyPreference:async()=>({currency})}}).overview(f.session);
    f.api.trade.price={currency:'JPY',amount:205};
    Object.assign(f.api.enrollment.quote,{currency:'KWD',perPickup:1.125});
    await f.send({kind:'rate',rate:1000});
    const [seed,csa]=(await f.view()).sales;
    assert.equal(seed.total,205);assert.equal(csa.total,2250);
    const id=randomUUID();
    await f.send({...sale(seed,205,10),id});
    await f.send(sale(csa,1125));
    assert.equal((await view()).currency,'CAD');
    currency='EUR';
    f.advance('2026-04-08T12:00Z');
    await f.send({kind:'rate',rate:100});
    await f.send({kind:'adjust',sale:id,gross:105,fees:5});
    await f.send(sale(csa,1125));
    const data=await view(), rows=Object.fromEntries(data.statements.map(s=>[s.id,s]));
    assert.equal(data.currency,'EUR');
    assert.equal(rows['2026-03-JPY'].amount,20);
    assert.equal(rows['2026-03-KWD'].amount,113);
    assert.equal(rows['2026-04-JPY'].share,-10);
    assert.equal(rows['2026-04-KWD'].amount,11);
    await assert.rejects(f.send({kind:'checkout',statement:'2026-03-KWD',amount:113}),/unavailable/);
    const result=await f.send({kind:'checkout',statement:'2026-03-JPY',combine:true,amount:20});
    assert.match(result.message,/minimum/);
    assert.equal((await view()).statements.find(s=>s.id==='2026-03-JPY').status,'unpaid');
});
test('checkout groups small statements, resumes one attempt after an uncertain request, and requires a verified result',async t=>{
    const opened=[],ids=[];
    let paid=false;
    const f=await seller(t,{currencies:async()=>({USD:{minimum:50,increment:1,maximum:99999999}}),open:url=>opened.push(url),request:async p=>{
        ids.push(p.id);
        if(ids.length===1)throw Error('Network timeout');
        return {reference:p.id,currency:p.currency,amount:p.amount,status:paid?'paid':'pending',url:'https://checkout.stripe.com/c/pay/cs_test_example'};
    }});
    await f.send({kind:'rate',rate:100});
    const csa=(await f.view()).sales[1];
    await f.send(sale(csa,2500));
    f.advance('2026-04-09T12:30Z');await f.send(sale(csa,3000));f.advance('2026-05-09T12:30Z');
    const cmd={kind:'checkout',statement:'2026-03-USD',combine:true,amount:55};
    await assert.rejects(f.send(cmd),/timeout/);
    await assert.rejects(f.send(cmd),/unpaid/);
    await f.send({kind:'resume',attempt:ids[0]});
    assert.equal(opened.length,1);
    paid=true;
    await f.send({kind:'check',attempt:ids[0]});
    assert.ok((await f.view()).statements.every(s=>s.status==='paid'));
    assert.equal(new Set(ids).size,1);
});

async function contributionScreen(t, data = {}) {
    const dom=new JSDOM('<body></body>',{runScripts:'outside-only',url:'https://trellis.test/'});
    const {window:w}=dom;t.after(()=>w.close());fixture.installExchangeWorkspaceFixture(w);
    const commands=[];
    w.trellisContributions={overview:async()=>({currency:'CAD',head:'',online:true,local:true,devices:[],rates:commands,statements:[],sales:[],payments:[],...data}),
        command:async({command})=>{commands.push(command);return {}}};
    const base=new URL('../drawio/src/main/webapp/',import.meta.url);
    for(const file of ['js/trellis-contributions.js',...['Trellis_Allocation_Core','Trellis_Seeds_Core','Trellis_Exchange_Core','Trellis_Inventories'].map(s=>'plugins/garden_planner_plugins/'+s+'.js')])
        w.eval(await fs.readFile(new URL(file,base),'utf8'));
    const settle=()=>new Promise(r=>setTimeout(r,20));
    await w.TrellisInventories.openExchange({contributions:true});await settle();
    const find=text=>[...w.document.querySelectorAll('.tc-contributions button')].find(b=>b.textContent===text);
    return {w,commands,settle,find};
}
test('payment review combines only unpaid statements of the selected currency and keeps unsupported history available', async t=>{
    const statement=(month,currency,amount)=>({id:month+'-'+currency,month,currency,amount,status:'unpaid',
        rows:[],gross:amount*100,fees:0,net:amount*100,share:amount});
    const {w,commands,settle,find}=await contributionScreen(t,{
        rates:[{rate:100}],currencies:{JPY:{minimum:50,increment:1,maximum:99999999}},
        statements:[statement('2026-04','JPY',20),statement('2026-04','KWD',1001),statement('2026-03','JPY',32)]
    });
    const buttons=()=>[...w.document.querySelectorAll('.tc-months button')];
    assert.ok(find('Pay contribution').disabled);
    const combine=[...w.document.querySelectorAll('button')].find(b=>b.textContent.startsWith('Pay combined'));
    assert.match(combine.textContent,/52 JPY/);
    combine.click();
    assert.doesNotMatch(find('Open Stripe test checkout').closest('.exchange-section').textContent,/KWD/);
    find('Open Stripe test checkout').click();await settle();
    assert.equal(commands[0].amount,52);
    assert.equal(commands[0].combine,true);
    buttons().find(b=>b.textContent.includes('KWD')).click();await settle();
    assert.match(w.document.querySelector('.tc-contributions').textContent,/does not support KWD/);
    assert.ok(find('Pay contribution').disabled);
    assert.ok(!find('Download statement').disabled);
});
test('unresolved example currency does not silently select dollars or block the voluntary rate',async t=>{
    const {w,find}=await contributionScreen(t,{currency:null});
    assert.match(w.document.querySelector('.tc-contributions').textContent,/Choose a currency in User Preferences/);
    assert.equal(w.document.querySelector('.tc-example'),null);
    find('Choose 0%').click();
    assert.equal(find('Set my rate').disabled,false);
});
test('real Exchange navigation, unselected range, zero, calculator and forward-only rate changes',async t=>{
    const {w,commands,settle,find}=await contributionScreen(t);
    const slider=()=>w.document.querySelector('.tc-contributions input[type=range]');
    assert.equal(slider().step,'0.1');assert.equal(slider().max,'10');
    assert.match(w.document.querySelector('.tc-example').textContent,/CAD/);
    assert.ok(find('Set my rate').disabled);
    find('Choose 0%').click();find('Set my rate').click();await settle();
    assert.equal(commands[0].rate,0);
    find('Contribution rate').click();await settle();
    slider().value='1.5';slider().dispatchEvent(new w.Event('input'));
    assert.match(w.document.querySelector('.tc-example').textContent,/15\.00/);
    find('Save rate').click();await settle();
    assert.equal(commands[1].rate,150);
    assert.equal(find('History').disabled,false);
});
