import test from 'node:test';
import assert from 'node:assert/strict';
import { F, createFulfillmentService, requestQuote } from '../src/main/trellis-fulfillment-service.js';
import { prepareSeedRequest, seedListingDigest } from '../src/main/trellis-seed-request.js';
import { tradeTermsDigest } from '../src/main/trellis-exchange-preparation.js';
import { csaQuote, csaMemberView } from '../src/main/trellis-csa-domain.js';
import '../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Seed_Matching_Core.js';
import '../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_CSA_Matching_Core.js';
import '../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Procurement_Core.js';

const center={name:'Buffalo',country:'US',latitude:42.9,longitude:-78.9};
const prefs={...F.receiving(),location:center};
const farm=F.policy({...F.empty(),revision:1,ship:true,pickup:true,delivery:true,area:'West side',center,fee:5,minimum:5,
    groups:[{codes:['*'],rate:'quote',fee:0,over:null},{codes:['US'],rate:'flat',fee:3.5,over:25},{codes:['CA','MX'],rate:'flat',fee:8,over:50}]});
const garden=diagramId=>({diagramId,gardenId:'plot',pageId:''});
function directoryTest(fulfillment=farm) {
    const gardens=['buyer','seller'].map(diagramId=>({anchor:{shareId:diagramId,diagramId,genesisCoordinatorPublicKey:diagramId}}));
    const evidence=new Map(gardens.map(({anchor})=>[anchor.shareId,{payload:{descriptor:anchor,members:[{identityId:anchor.shareId}],
        exchangeScopes:[{identityId:anchor.shareId,gardenId:'plot',capabilities:['manage_seed_exchange']}],...(anchor.shareId==='seller'?{fulfillment}:{})}}]));
    const exchangeListings=Object.fromEntries(['tomato','pepper'].map(id=>[id,{id,type:'offer',owner:'seller',garden:garden('seller'),cropRef:id,seeds:20,terms:{kind:'sale',price:{amount:12,currency:'USD'}}}]));
    const offers=Object.values(exchangeListings).map(l=>({id:l.id,seeds:l.seeds,listingDigest:seedListingDigest({...l,fulfillment})}));
    const directory={community:{id:'club'},members:new Set(['seller','buyer']),gardens,evidence,exchangeListings};
    return {directory,offers};
}
test('countries, exclusive worldwide fallback, currency precision and minimums',()=>{
    assert.equal(F.countries.length,249);
    assert.equal(F.countryCode('Canada'),'CA');
    assert.equal(F.price(farm,'ship',24.99,'USD','US').total,28.49);
    assert.equal(F.price(farm,'ship',25,'USD','US').fee,0);
    assert.equal(F.price(farm,'ship',49,'USD','MX').fee,8);
    assert.equal(F.price(farm,'ship',0,'USD','FR').total,null);
    assert.throws(()=>F.price(farm,'delivery',4,'USD'),/minimum/);
    assert.throws(()=>F.policy({...farm,groups:farm.groups.concat(farm.groups[1])}),/only one/);
    assert.throws(()=>F.policy({...farm,address:'must not publish'}),/Unsupported/);
    assert.throws(()=>F.policy({...farm,fee:3.035}),/precision/);
    assert.throws(()=>F.preferences({...prefs,deliveryDays:[1,1]}),/weekdays/);
});
test('distance boundary, missing city, dispatch and conflicting days',()=>{
    const single={...farm,ship:false,delivery:false};
    assert.equal(F.options(single,{...prefs,pickupDays:[1]})[0].level,2);
    const extended=F.policy({...single,windows:[{days:[1],start:'15:00',end:'17:00'}]});
    assert.match(F.options(extended,{...prefs,pickupDays:[1]})[0].reason,/Mon.*15:00/);
    assert.equal(F.options(single,{...prefs,location:null})[0].level,1);
    assert.equal(F.options(single,{...prefs,location:{...center,latitude:43.26}})[0].level,1);
    assert.equal(F.options(single,{...prefs,location:{...center,latitude:45}})[0].level,2);
    assert.equal(F.options({...farm,pickup:false,delivery:false},prefs,1,'USD',{needDate:'2027-01-02',now:Date.parse('2027-01-01')})[0].level,1);
});
test('request prices combined lines once and binds the reviewed terms without changing the contribution base',()=>{
    const {directory,offers}=directoryTest(),fulfillment=F.price(farm,'ship',24,'USD','US');
    const operation={kind:'trade.propose',id:'request',data:{garden:garden('buyer'),offers,fulfillment}};
    const request=()=>prepareSeedRequest(directory,'club','buyer',operation,10);
    const trade=Object.values(request().state.trades)[0];
    assert.equal(trade.price.amount,24);assert.equal(trade.fulfillment.total,27.5);
    assert.notEqual(tradeTermsDigest(trade),tradeTermsDigest({...trade,fulfillment:null}));
    fulfillment.fee=0;assert.throws(request,/terms changed/);fulfillment.fee=3.5;
    directory.evidence.get('seller').payload.fulfillment={...farm,revision:2};
    assert.throws(request,/listing changed/);
});
function seedOrder(prices, counts) {
    const {directory} = directoryTest();
    const offers = prices.map((price, i) => {
        const id = ['tomato', 'basil', 'lettuce'][i];
        const listing = { ...directory.exchangeListings.tomato, cropRef: id, id, seeds: [100,50,40][i], terms: {kind:'sale',price} };
        directory.exchangeListings[id] = listing;
        return { id, seeds:counts[i], listingDigest:seedListingDigest({...listing,fulfillment:farm}) };
    });
    function request(lines, fulfillment) {
        const operation={kind:'trade.propose',id:'request',data:{garden:garden('buyer'),offers:lines,fulfillment}};
        return Object.values(prepareSeedRequest(directory,'club','buyer',operation,10).state.trades)[0];
    }
    return { directory, offers, request };
}
test('partial free lines combine with paid lots in either order and incur one fee',()=>{
    const free={amount:0}, paid={amount:4,currency:'USD'};
    const {offers,request}=seedOrder([free,paid,free],[20,50,10]);
    const shipping=F.price(farm,'ship',4,'USD','US');
    for (const lines of [offers, [offers[1],offers[0],offers[2]]]) {
        const trade=request(lines,shipping);
        assert.deepEqual(trade.price,paid);
        assert.equal(trade.fulfillment.total,7.5);
        assert.deepEqual(trade.lines.map(line=>line.seeds),lines.map(line=>line.seeds));
        assert.deepEqual(trade.listingQuotes.map(q=>q.terms.price),lines.map(l=>l.id==='basil'?paid:free));
    }
    const freeTrade=request([offers[0],offers[2]],F.price(farm,'ship',0,'USD','US'));
    assert.deepEqual(freeTrade.price,free);
    assert.equal(freeTrade.fulfillment.total,3.5);
    assert.throws(()=>request(offers,{...shipping,total:11,fee:7}),/terms changed/);
    assert.throws(()=>request([offers[0],{...offers[1],seeds:49}],shipping),/full quoted/);
    assert.throws(()=>request([{...offers[0],seeds:101}],shipping),/availability/);
    assert.throws(()=>request([offers[0]],{method:'delivery'}),/minimum/);
});
test('mixed order subtotals use the currency precision of paid lots',()=>{
    for (const [currency,a,b,total] of [['USD',0.1,0.2,0.3],['KWD',0.012,0.023,0.035],['JPY',23,50,73]]) {
        const {offers,request}=seedOrder([{amount:0},{amount:a,currency},{amount:b,currency}],[10,50,40]);
        const quote=F.price(farm,'pickup',total,currency);
        assert.deepEqual(request(offers,quote).price,{amount:total,currency});
    }
});
test('free seeds impose no currency and paid lines must agree even when a free line is first',async()=>{
    const free={amount:0}, usd={amount:4,currency:'USD'}, cad={amount:5,currency:'CAD'};
    const {offers,request,directory}=seedOrder([free,usd,cad],[1,50,40]);
    const pickup=F.price(farm,'pickup',5,'CAD');
    assert.deepEqual(request([offers[0],offers[2]],pickup).price,cad);
    assert.throws(()=>request(offers,pickup),/one currency/);
    await assert.rejects(requestQuote({}, {current:directory},{identityId:'buyer'},offers,'FR',true),/one currency/);
    const threshold=seedOrder([free,{amount:25,currency:'USD'}],[10,50]);
    assert.equal(threshold.request(threshold.offers,F.price(farm,'ship',25,'USD','US')).fulfillment.fee,0);
});
test('a quote is a private two-person inquiry until the latest supplier reply is reviewed',async()=>{
    const {directory,offers}=seedOrder([{amount:0},{amount:24,currency:'CAD'}],[8,50]);
    const messages=[],source={entry:{id:'club',genesisHash:'anchor'},current:directory};
    const hub={startConversation:async input=>({id:'thread',participants:['buyer',...input.participants]}),
        send:async input=>{assert.deepEqual(input.participants,['buyer','seller']);messages.push({ordinal:1,text:input.text,author:'buyer'});},
        conversation:async()=>({messages})};
    const quote=send=>requestQuote(hub,source,{identityId:'buyer'},offers,'FR',send);
    await quote(true);assert.equal((await quote(false)).pending,true);
    assert.match(messages[0].text,/fee in CAD/);
    const token=messages[0].text.split(' ')[2];
    messages.push({ordinal:2,id:'reply',author:'seller',text:token+' 6.50'});
    assert.equal((await quote(false)).quote.total,30.5);
    messages.push({ordinal:3,id:'reply2',author:'seller',text:token+' 7.00'});
    assert.equal((await quote(false)).quote.total,31);
    offers.pop();assert.equal((await quote(false)).pending,true);
    await quote(true);
    assert.match(messages.at(-1).text,/fee in USD/);
});
test('equally useful seeds compare landed cost before free preference and set aside unknowns',()=>{
    const row={id:'tomato',cropRef:'tomato',shortage:20}, base={seeds:20,cropRef:'tomato',terms:{kind: 'sale', price: { amount: 0 }}};
    const ship={...farm,delivery:false,pickup:false,groups:[{codes:['US'],rate:'flat',fee:8,over:null}]};
    const offers=[{...base,id:'free',fulfillment:ship},{...base,id:'sale',terms:{kind:'sale',price:{amount:2,currency:'USD'}},fulfillment:farm},
        {...base,id:'legacy'},{...base,id:'never',fulfillment:{...farm,ship:false,delivery:false,pickupDays:[1]}}].map(o=>({...o,owner:o.id,garden:garden(o.id)}));
    const result=globalThis.TrellisSeedMatchingCore.match({rows:[row],preferences:{...prefs,pickupDays:[6]},offers,wants:[],currency:'USD'})[0];
    assert.deepEqual(result.options.map(o=>o.offer.id),['sale','free','legacy']);
    assert.equal(result.options[0].suggested,20);
    assert.equal(result.options[2].suggested,0);
});
test('season schedule overrides ordinary weekdays and charges delivery once per remaining distribution',()=>{
    const fulfillment={...farm,ship:false,pickup:false,groups:[],deliveryDays:[2]};
    const pickups=['2027-01-04','2027-01-11'].map(date=>({id:date,date,plannedDate:date,location:'secret',window:{opensAt:1}}));
    const season={activity:{},fulfillment,capacity:10,pickups,pickupDates:pickups,currency:'USD',preferences:{...prefs,deliveryDays:[1]},sizes:[{id:'s',price:6,multiplier:1}]};
    const request={sizeId:'s',method:'delivery',count:2,from:pickups[0].date};
    const quote=csaQuote(season,request);
    assert.equal(quote.perPickup,12);assert.equal(quote.total,34);
    const preview=globalThis.TrellisCsaMatchingCore.quote(season,'s',2,pickups[0].id);
    assert.equal(preview.level,0);assert.deepEqual(preview.fulfillment,quote.fulfillment);
    season.enrollments={a:{...request,status:'accepted',member:'buyer'}};
    assert.equal(csaMemberView(season,'buyer').pickups[0].location,undefined);
});
test('supply packs combine before the fee and threshold',()=>{
    const P=globalThis.TrellisProcurementCore,state=P.empty();
    const requirements=['a','b'].map(id=>({id,gardenKey:id,section:'seeds',ref:id,unit:'seed',quantity:10}));
    state.catalogues=[{id:'c',name:'Seeds',section:'seeds',supplier:'Farm',currency:'USD',owner:'seller',projectId:'p',revision:1,
        items:requirements.map(({id})=>({id,name:id,sku:id,ref:id,unit:'seed',packQuantity:10,price:10}))}];
    state.defaults.seeds=['c'];
    for(const r of requirements) state.mappings[r.id]={catalogueId:'c',productId:r.id,revision:1};
    const build=()=>P.bom(state,requirements,[],{},undefined,{farms:new Map([['c',farm]]),preferences:{...prefs,pickup:false,delivery:false}});
    assert.equal(build().totals.USD,23.5);
    requirements[1].quantity=20; assert.equal(build().totals.USD,30);
});
test('settings require a current identity and membership, and private data is omitted for non-admins',async()=>{
    const session={identityId:'alice',generation:1};
    const svc=createFulfillmentService({own:async()=>session,unchanged:()=>{},inventories:{access:async(ref,operation)=>operation({workspace:{farm,address:'secret'},user:{admin:false}})}});
    await assert.rejects(svc.settings({...session,identityId:'bob'}),/identity/);
    await assert.rejects(svc.settings({...session,farm}),/administrators/);
    assert.deepEqual(await svc.settings(session),{farm,admin:false});
});
