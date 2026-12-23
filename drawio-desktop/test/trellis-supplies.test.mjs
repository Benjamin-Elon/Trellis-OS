import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/main/trellis-owner-workspace.js';
import { supplyBook, estimate, convert, editSupplies, reconcileMaterials, orderSuggestion, materialNeeds, materialKey } from '../src/main/trellis-supplies.js';
import { transferBill, selectSupplies, settleTransfer, applyTransfer, transferHash } from '../src/main/trellis-supply-transfers.js';

const W = globalThis.TrellisOwnerWorkspaceCore;
const features = [{ key:'bed', area:20, length:5, perimeter:18, count:10 }];
const ref = materialKey('Wood chip mulch','L');
const project = projectId => W.empty({ projectId, projectOwnership:1 });
const edit = (w,action,data) => editSupplies(w,{ action:'material.'+action, data:{year:2027,ref,...data} },'alice',100,features);
const plan = { id:'mulch', method:'depth', feature:'bed', rate:5 };
const packaged = { mode:'packaged', size:40, unit:'L', increment:1, minimum:0 };
const bulk = { mode:'bulk', size:1, unit:'m³', increment:0.25, minimum:0 };
const bookWithPlan = (n = 350) => edit(edit(project('garden'),'add',{ name:'Wood chip mulch',unit:'L',quantity:n }),'requirement',plan);
const needs = w => materialNeeds(w.supplies,features,2027)[0];
const complete = (w,amount,done=true) => reconcileMaterials(w, { task:{ key:'page/task',attributes:{
    kanban_card:'1', workflow_state:done ? 'DONE':'TODO',
    trellis_material_plan_json:JSON.stringify([{id:'mulch',name:'Mulch',unit:'L',amount:1000}]),
    trellis_material_usage_json:JSON.stringify([{id:'mulch',unit:'L',amount}])
} } }, 'gardener', 200);

test('manual and linked requirements replace each other, preserve counts and recalculate on design changes', () => {
    const initial = bookWithPlan(200);
    assert.equal(needs(initial).needed,800);
    assert.equal(materialNeeds(initial.supplies,[{key:'bed',area:30}],2027)[0].required,1500);
    assert.match(materialNeeds(initial.supplies,[],2027)[0].issue,/feature/);
    const counted = edit(initial,'count',{quantity:250});
    assert.equal(needs(counted).needed,750);
    const manual = edit(counted,'requirement',{...plan,method:'manual',rate:750});
    assert.equal(needs(manual).needed,500);
    assert.equal(manual.supplies.requirements.length,1);
    assert.equal(needs(initial).quantity,200);
    assert.equal(estimate({...plan,method:'posts',rate:2},'each',features),4);
    assert.equal(estimate({...plan,method:'perimeter',rate:1},'m',features),18);
    assert.equal(estimate({...plan,method:'count',rate:2},'each',features),20);
    assert.throws(() => edit(W.empty({projectId:'old', ownerIdentityId:'alice'}),'add',{name:'x',unit:'L',quantity:0}),/unified/);
    assert.throws(() => W.normalize({...initial,supplies:{version:2}}),/Unsupported/);
    assert.deepEqual(W.normalize(initial),initial);
});

test('supplier minimums and increments affect suggested orders only', () => {
    assert.deepEqual(orderSuggestion(650,'L',packaged),{count:17,total:680,surplus:30});
    assert.deepEqual(orderSuggestion(650,'L',bulk),{count:0.75,total:750,surplus:100});
    assert.equal(orderSuggestion(650,'L',{...bulk,minimum:1}).total,1000);
    assert.equal(orderSuggestion(0,'L',{...bulk,minimum:1}).total,0);
    assert.equal(orderSuggestion(500,'L',bulk).total,500);
    assert.throws(()=>convert(20,'kg','L'),/weight per litre/);
    assert.equal(convert(500,'kg','m³',0.5),1);
    assert.throws(()=>convert(40,'m','kg',2),/weight/);
    assert.throws(()=>orderSuggestion(125,'L',{...packaged,increment:0.5}),/quantity/);
});

test('partial receipts, discrepancy and reopening preserve actual use and later deliveries', () => {
    const order = {id:'order',supplier:'Oakwood',product:packaged,total:680};
    let w = edit(bookWithPlan(),'order',order);
    w = edit(w,'receipt',{id:'order',received:320});
    assert.equal(needs(w).quantity,670);
    assert.equal(needs(w).onOrder,360);
    assert.equal(needs(w).needed,0);
    assert.throws(()=>edit(w,'receipt',{id:'order',received:320}),/cumulative/);
    complete(w,900);
    const original = w.supplies.usage['page/task'].lines[0];
    w.supplies.usage['page/task'].lines[0] = Object.fromEntries(Object.entries(original).reverse());
    complete(w,900);
    assert.equal(w.supplies.history.filter(row => row.action === 'usage').length,1);
    assert.equal(needs(w).quantity,-230);
    const missed = edit(w,'delivery',{quantity:360,reason:'Extra mulch from the yard'});
    assert.equal(needs(missed).quantity,130);
    assert.equal(missed.supplies.history.at(-1).before,-230);
    assert.equal(missed.supplies.history.at(-1).actor,'alice');
    assert.equal(needs(w).available,0);
    assert.equal(needs(w).required,0);
    const changed = structuredClone(w);
    complete(changed,600);
    assert.equal(needs(changed).quantity,70);
    const count = edit(w,'count',{quantity:180});
    assert.equal(needs(edit(count,'receipt',{id:'order',received:680,counted:true})).quantity,180);
    w = edit(w,'receipt',{id:'order',received:680});
    assert.equal(needs(w).quantity,130);
    complete(w,900,false);
    complete(w,900,false);
    assert.equal(needs(w).quantity,1030);
    assert.equal(needs(w).required,1000);
    complete(w,850);
    assert.equal(needs(w).quantity,180);
    assert.equal(w.supplies.orders[0].state,'received');
});

test('bulk short and excess deliveries require a decision, and cumulative corrections change only the delta', () => {
    const value = edit(bookWithPlan(),'order',{id:'bulk', supplier:'Oakwood',product:bulk,total:750});
    const short = edit(value,'receipt',{id:'bulk',received:500});
    assert.equal(needs(edit(short,'close',{id:'bulk'})).needed,150);
    assert.throws(()=>edit(value,'receipt',{id:'bulk',received:780}),/Confirm/);
    const extra = edit(value,'receipt',{id:'bulk',received:780,overdelivery:true});
    assert.equal(needs(extra).quantity,1130);
    const corrected = edit(extra,'correct',{id:'bulk',received:735});
    assert.equal(needs(corrected).quantity,1085);
    assert.equal(needs(corrected).onOrder,15);
});

test('transfer preview rejects a stale or duplicate line and separates extras from shortages', () => {
    const a = {section:'equipment',name:'Shears',ref:'shears',unit:'each',available:3,id:'tool'};
    const b = {section:'materials',name:'Mulch',ref,unit:'L',available:150,id:'mulch'};
    assert.throws(()=>selectSupplies([a],[{id:'tool',quantity:0.5}]),/quantity/);
    assert.throws(()=>selectSupplies([a,b],[{id:'tool',quantity:1},{id:'mulch',quantity:151}]),/changed/);
    assert.throws(()=>selectSupplies([a],[{id:'tool',quantity:1},{id:'tool',quantity:1}]),/changed/);
    const lines = selectSupplies([a,b],[{id:'tool',quantity:1},{id:'mulch',quantity:150}]);
    const bill = transferBill([{...b,needed:800}],lines);
    assert.equal(bill[0].outstanding,650);
    assert.equal(bill[1].extra,1);
    assert.equal(a.available,3);
});

test('a competing edit after receiver approval declines the whole transfer without a deduction', async () => {
    const ticket = {id:'transfer-'+'b'.repeat(64),from:'A',to:'B',sourceRevision:1,targetRevision:1,actor:'alice',lines:[]};
    const hash = transferHash(ticket), decisions = [];
    const state = { A:{revision:1,transfers:[]}, B:{revision:1,transfers:[]} };
    const io = {
        read:async id => structuredClone(state[id]),
        write:async (id,action) => {
            decisions.push(action);
            if (action === 'prepare') state.A.revision++;
            state[id].revision++;
            state[id].transfers=[{id:ticket.id,hash,state:({prepare:'pending',decline:'declined',cancel:'cancelled'})[action]}];
        }
    };
    await assert.rejects(settleTransfer(ticket,io),/changed/);
    await assert.rejects(settleTransfer(ticket,io,true),/changed/);
    assert.deepEqual(decisions,['prepare','decline','cancel']);
});

test('lost acknowledgements at every transfer boundary reuse one decision', async () => {
    for (const boundary of ['prepare','send','receive']) {
        const ticket = {id:'transfer-'+'a'.repeat(64),from:'nursery',to:'garden',sourceRevision:1,targetRevision:1,actor:'alice',lines:[]};
        const hash = transferHash(ticket), states = { nursery:{revision:1,transfers:[]}, garden:{revision:1,transfers:[]} };
        const calls = [];
        let lose = true;
        const io = {read:async id=>structuredClone(states[id]), write:async (id,action,value,revision)=>{
            const state = states[id];
            assert.equal(state.revision,revision);
            calls.push(action);
            state.revision++;
            state.transfers = [{id:value.id, hash,state:({prepare:'pending',send:'sent',receive:'received'})[action]}];
            if (lose && action === boundary) { lose = false; throw Error('reply lost'); }
        }};
        await assert.rejects(settleTransfer(ticket,io),/reply lost/);
        await settleTransfer(ticket,io,true);
        await settleTransfer(ticket,io,true);
        assert.deepEqual(calls,['prepare','send','receive']);
        assert.throws(()=>applyTransfer(project('garden'),{action:'prepare',ticket},'bob','',[],1),/author/);
        assert.throws(()=>applyTransfer(project('garden'),{action:'receive',ticket},'alice','',[],2),/matching/);
        assert.equal(supplyBook(project('garden')).transfers.length,0);
    }
});
