import test from 'node:test';
import assert from 'node:assert/strict';
import '../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Seeds_Core.js';
import '../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Procurement_Core.js';
import '../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Owner_Workspace_Core.js';
import '../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Seed_Matching_Core.js';
import { createExchangeService } from '../src/main/trellis-exchange-service.js';

const { TrellisSeedsCore:S, TrellisSeedMatchingCore:M, TrellisOwnerWorkspaceCore:W, TrellisProcurementCore:P } = globalThis;
const roma={cropRef:'tomato',varietyRef:'roma'}, alt={cropRef:'tomato',varietyRef:'marzano'}, carrot={cropRef:'carrot',varietyRef:'nantes'};
const refs={current:'v',manifests:{v:{heads:{tomato:'p',roma:'r',marzano:'m'}}},
    bindings:{tomato:{table:'Plants',key:{plant_id:1}},roma:{table:'PlantVarieties',key:{variety_id:2}},marzano:{table:'PlantVarieties',key:{variety_id:3}}},
    revisions:{r:{data:{plant_id:{$ref:'tomato'}}},m:{data:{plant_id:{$ref:'tomato'}}}}};
const plan={year:2027,crops:[{...roma,seedsReq:500,germRate:1,method:'direct_sow.field'}]};
function workspace(){
    const w=W.empty({projectId:'project',ownerIdentityId:'alice'});
    w.plans={'2027':plan};
    w.seeds=S.normalize({...w.seeds,initialized:true,items:[{...roma,seeds:200},{...alt,seeds:100},{...carrot,seeds:620}]});
    return w;
}
test('unified projected purchases include only the unscheduled published balance once',()=>{
    const w=workspace();
    w.plans[2027]={year:2027,crops:[{...roma,seedsReq:100,method:'direct_sow.field'}]};
    w.seeds.items.find(r=>r.varietyRef==='roma').seeds=20;
    const requirements=[{name:'Tomato',id:'scheduled',gardenKey:'bed',section:'seeds',unit:'seed',ref:'tomato',varietyRef:'roma',quantity:60}];
    const rows=M.annual({workspace:w,year:2027,references:refs,requirements});
    M.purchasing(rows,requirements,true);
    M.purchasing(rows,requirements,true);
    assert.deepEqual(requirements.map(r=>r.quantity),[60,40]);
    const bill=P.bom(w.procurement,requirements,[],P.balances(w));
    assert.equal(bill.rows.reduce((n,r)=>n+r.needed,0),80);
    const empty=[];
    M.purchasing(M.annual({workspace:w,year:2027,references:refs,requirements:empty}),empty,true);
    assert.equal(empty[0].quantity,100);
    assert.equal(empty[0].garden,'Published Year Plan');
});

const assigned=w=>W.edit(w,{kind:'seeds.allocate',year:2027,data:{target:roma,source:alt,seeds:100}},refs);
const source={diagramId:'neighbor',gardenId:'g'}, garden={diagramId:'project',gardenId:'home'};
const trade={id:'agreed',partyGardens:{alice:[garden]},status:'accepted',lines:[{...roma,from:source,to:garden,seeds:100}],handovers:[],receipts:[]};
const offer=(id,seeds,kind='sale',extra={})=>({id,...roma,owner:'user-'+id,communityId:'one',garden:source,seeds,terms:kind==='sale'?{kind,price:{amount:0}}:{kind},...extra});
const options={identityId:'alice',projectId:'project',currency:'USD',offers:[],wants:[]};
test('annual allocation, actual split, correction, retry and reopen share one requirement and preserve the plan',()=>{
    const original=workspace(), proposed=assigned(original);
    const w=W.derive(original,proposed,[],refs);
    assert.deepEqual(w.plans,original.plans);
    assert.deepEqual(S.requirements(w.plans,w.seeds,refs),{[S.key(roma)]:400,[S.key(alt)]:100});
    const task={id:'stable',year:2027,...roma,completed:true,plannedSeeds:100,seeds:100,correction:'100',mix:{...alt,seeds:40}};
    const done=W.derive(w,w,[task],refs);
    assert.deepEqual(done.seeds.items.map(r=>r.seeds),[140,60,620]);
    assert.deepEqual(S.requirements(w.plans,done.seeds,refs),{[S.key(roma)]:340,[S.key(alt)]:60});
    assert.deepEqual(W.derive(done,done,[task],refs),done);
    assert.throws(()=>S.allocate(done.seeds,w.plans,refs,2027,{target:roma,source:alt,seeds:39}),/already sown/);
    const fixed=W.derive(done,done,[{...task,mix:{...alt,seeds:55}}],refs);
    assert.deepEqual(fixed.seeds.items.map(r=>r.seeds),[155,45,620]);
    const reopened=W.derive(fixed,fixed,[{...task,completed:false}],refs);
    assert.deepEqual(reopened.seeds.items,w.seeds.items);
    assert.throws(()=>W.derive(original,original,[task],refs),/annual substitution/);
    assert.throws(()=>S.allocate(original.seeds,original.plans,refs,2027,{target:roma,source:alt,seeds:101}),/uncommitted/);
    assert.throws(()=>S.allocate(original.seeds,original.plans,refs,2027,{target:roma,source:carrot,seeds:10}),/same crop/);
});
test('real task XML facts retain portable mix and reject malformed corrections',()=>{
    const g='["p","g"]', cells={
        [g]:{key:g,id:'g',attributes:{garden_module:'1',trellis_references_json:JSON.stringify(refs)}},
        '["p","s"]':{id:'s',parent:g,key:'["p","s"]',attributes:{plant_id:'1',variety_id:'2',plant_count:'100',sow_date:'2027-03-04'}},
        task:{id:'a',pageId:'p',attributes:{linkedTo:'s',task_type_id:'direct_sowing',workflow_state:'DONE',trellis_seed_mix_json:JSON.stringify({...alt,seeds:40})}}
    };
    const w=assigned(workspace()), tasks=W.sowings(cells,[g],w);
    const saved=W.derive(w,w,tasks,refs);
    assert.equal(tasks[0].mix.seeds,40);assert.deepEqual(saved.seeds.items.map(i=>i.seeds),[140,60,620]);
    cells.task.attributes.completed='2027-03-05';
    const corrected=W.derive(saved,saved,W.sowings(cells,[g],saved),refs);
    assert.equal(corrected.seeds.usage[tasks[0].id].sownDate,'2027-03-05');
    assert.deepEqual(corrected.seeds.items.map(i=>i.seeds),[140,60,620]);
    cells.task.attributes.trellis_seed_mix_json=JSON.stringify({...alt,seeds:101});
    assert.throws(()=>W.sowings(cells,[g],w),/mix/);
});
test('agreed incoming is counted once across gardens, pending and received lines are separate, future stock remains protected',()=>{
    const w=assigned(workspace());
    w.plans[2028]={year:2028,crops:[{...carrot,seedsReq:200}]};
    w.seeds.reservations.held={status:'reserved',lines:[{...carrot,seeds:80}]};
    const deliveries=M.commitments([trade,trade,{...trade,id:'pending',status:'delivered'},{...trade,id:'received',handovers:[0],receipts:[0]},
        {...trade,id:'closed',status:'closed-partial',closedLines:[0]},{...trade,id:'other',partyGardens:{alice:[]}}],'project','alice');
    const requirements=Array.from({length:5},(_,i)=>({id:'s'+i,section:'seeds',ref:'tomato',varietyRef:'roma',quantity:100,gardenKey:i%2?'north':'south',needDate:'2027-05-0'+(i+1)}));
    const rows=M.annual({workspace:w,year:2027,references:refs,deliveries,requirements});
    const r=rows.find(r=>r.varietyRef==='roma');
    assert.deepEqual([r.assigned,r.available,r.incoming,r.pending,r.shortage],[100,200,100,100,100]);
    assert.equal(rows.find(r=>r.cropRef==='carrot').spare,340);
    M.purchasing(rows,requirements);
    const bom=P.bom(w.procurement,requirements,[],{[P.resource(requirements[0])]:200});
    assert.equal(bom.rows.reduce((n,row)=>n+row.needed,0),100);
});
test('exact variety first, fallback only for the remainder and no duplicate advertised stock',()=>{
    const rows=[{...roma,id:S.key(roma),shortage:100}];
    const offers=[offer('b',200,'sale',alt),offer('a',60),offer('duplicate',60, 'sale',{owner:'user-a'})];
    const [m]=M.match({...options,rows,offers});
    assert.deepEqual(m.options.filter(o=>o.suggested).map(o=>[o.offer.varietyRef,o.seeds]),[['roma',60],['marzano',40]]);
    assert.equal(M.match({...options,rows,offers:[...offers,offer('full',100)]})[0].options.some(o=>o.alternative),false);
});
test('a free listing can fill a smaller wanted quantity while an oversized paid lot cannot',()=>{
    const want={...offer('mine',20),owner:'alice',garden};
    const free=offer('free',100), paid=offer('paid',50,'sale',{terms:{kind:'sale',price:{amount:1,currency:'USD'}}});
    const [match]=M.match({...options,rows:[],offers:[paid,free],wants:[want]});
    assert.deepEqual(match.options.map(o=>[o.offer.id,o.seeds]),[['free',20]]);
    const suggested=globalThis.TrellisExchangeCore.suggestSuppliers(want,[paid,free]);
    assert.deepEqual(suggested.allocations,[{offer:free,seeds:20}]);
    assert.equal(suggested.remaining,0);
});
test('after a partial exact match the next whole lot is ranked against the outstanding quantity',()=>{
    const rows=[{...roma,id:S.key(roma),shortage:100}];
    const lot=(id,n)=>offer(id,n,'sale',{terms:{kind:'sale',price:{amount:4,currency:'USD'}}});
    const [m]=M.match({...options,rows,offers:[lot('extra',50),lot('fits',40),offer('first',60)]});
    assert.deepEqual(m.options.filter(o=>o.suggested).map(o=>o.offer.id),['first','fits']);
    assert.equal(m.remaining,0);
});
test('free seeds, real reciprocal swap, comparable whole lots and incomparable totals, with personal wants separate',()=>{
    const rows=[{...roma,id:S.key(roma),planned:45,shortage:45},{...carrot,id:S.key(carrot),spare:50}];
    const sale=(id,amount,currency)=>offer(id,45,'sale',{terms:{kind:'sale',price:{amount,currency}}});
    const offers=[sale('usd',5,'USD'),sale('eur',3,'EUR'),sale('unknown',1,'NZD'),offer('swap',45,'barter'),offer('free',45),offer('bad',45,'barter'),offer('big',50,'sale',{terms:{kind:'sale',price:{amount:2,currency:'USD'}}}),offer('basil',25, 'sale',{cropRef:'basil',varietyRef:'purple'})];
    const wants=[offer('their-want',30, 'sale',{owner:'user-swap',...carrot}),offer('personal',25, 'sale',{owner:'alice',garden,cropRef:'basil',varietyRef:'purple'})];
    const matches=M.match({...options,rows,offers,wants,rates:{EUR:{rate:1.2}}});
    assert.deepEqual(matches.map(m=>m.kind),['shortage','personal','surplus']);
    assert.deepEqual(matches[0].options.map(o=>o.offer.id),['free','swap','eur','usd','unknown','big']);
    assert.equal(matches[0].options.at(-1).seeds,50);
    assert.equal(matches[0].options[1].swap.seeds,30);
    assert.equal(M.match({...options,rows,offers:[]}).length,0);
});
test('authenticated directory pagination, partial results, identity change and no household data sent to peers',async()=>{
    let generation=1, change=false;
    const calls=[], session=()=>({identityId:'alice',generation});
    const coordinator={qualified:async()=>true,availability:async()=>({online:true}),readExchange:async arg=>{
        calls.push(arg);
        if (change) generation++;
        if (arg.agreementId) return {trades:[trade]};
        if (!arg.communityId) return {agreements:[{id:'agreed'},{id:'agreed'}]};
        if(arg.communityId==='down') throw new Error('Unavailable');
        return {discovery:{offers:[offer(arg.cursor?'second':'first',60)]},next:arg.cursor?null:'page-2'};
    }};
    for(const k of ['commitExchange','refreshExchange','onExchangeStatus','lookupOperation','readInbox','readThread','markRead','notificationPreferences'])coordinator[k]=()=>{};
    const service=createExchangeService({coordinator,identities:{session,requireSession:async()=>{}},library:{getCurrencyPreference:async()=>({currency:'USD'})},
        communities:{list:async()=>({communities:[{id:'one',name:'Oakwood'},{id:'down',name:'Offline'}]})},
        inventories:{procurementRead:async(input,activity)=>({seedRows:M.annual({workspace:assigned(workspace()),year:input.year,deliveries:activity.deliveries})})}});
    const input={year:2027,projectId:'project',expectedIdentityId:'alice'};
    const data=await service.seedMatches(input);
    // Offers without fulfillment settings stay visible but cannot cover a planned shortage.
    assert.equal(data.matches[0].remaining,100);
    assert.ok(data.matches[0].options.length && data.matches[0].options.every(o=>o.uncertain && !o.suggested));
    assert.equal(data.warnings.length,1);
    assert.equal(calls.filter(c=>c.agreementId).length,1);
    for(const c of calls)assert.ok(Object.keys(c).every(k=>['session','communityId','cursor','directoryOnly','agreementId'].includes(k)));
    change=true;await assert.rejects(service.seedMatches(input),/identity changed/);
});
test('an approved alternative reduces the shortfall only while backed by stock or an agreement',()=>{
    const w=workspace();w.seeds.items[1].seeds=0;
    w.seeds=S.allocate(w.seeds,w.plans,refs,2027,{target:roma,source:alt,seeds:40,includeIncoming:true});
    const deliveries=[{...alt,status:'incoming',seeds:40,id:'accepted'}];
    const project=()=>M.annual({workspace:w,year:2027,deliveries}).find(r=>r.varietyRef==='roma');
    assert.equal(project().assignedIncoming,40);
    assert.equal(project().shortage,260);
    assert.equal(S.requirements(w.plans,w.seeds,refs)[S.key(roma)],500);
    assert.throws(()=>S.usage(w.seeds,{id:'t',...roma,year:2027,revision:1,completed:true,seeds:10,mix:{...alt,seeds:4}}),/Receive/);
    deliveries[0].status='pending';
    assert.equal(project().shortage,300);
    deliveries[0].status='incoming';
    w.seeds=S.receive(w.seeds,'receipt',[{...alt,seeds:40}]);
    w.seeds.receipts.receipt.agreementId='accepted';
    assert.equal(project().assigned,40);assert.equal(project().assignedIncoming,0);
    assert.equal(project().shortage,260);
    assert.equal(S.requirements(w.plans,w.seeds,refs)[S.key(roma)],460);
});
test('a response to my planned want stays with that shortfall, while other households’ targeted offers stay out',()=>{
    const rows=[{...roma,id:S.key(roma),planned:100,shortage:100}];
    const wants=[{...offer('mine',100),owner:'alice',garden}];
    const offers=[offer('yes',60, 'sale',{wantId:'mine'}),offer('no',100, 'sale',{wantId:'someone-else'})];
    const matches=M.match({...options,rows,offers,wants});
    assert.equal(matches.length,1);
    assert.deepEqual(matches[0].options.map(o=>o.offer.id),['yes']);
    assert.equal(matches[0].options[0].want.id,'mine');
});
test('large directories keep unrelated crops separate and supply suggestions deterministic',()=>{
    const rows=Array.from({length:300},(_,i)=>({id:'c'+i,cropRef:'c'+i,shortage:25}));
    const offers=Array.from({length:9000},(_,i)=>offer(String(i),25, 'sale',{cropRef:'c'+(i%300),varietyRef:''}));
    const start=performance.now(), results=M.match({...options,rows,offers});
    assert.equal(results.length,300);assert.equal(results[0].options.length,30);
    assert.ok(results.every(r=>r.remaining===0));
    assert.ok(performance.now()-start<5000);
});
