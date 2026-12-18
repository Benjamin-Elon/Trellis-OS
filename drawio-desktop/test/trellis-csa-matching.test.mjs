import test from 'node:test';
import assert from 'node:assert/strict';
import { createExchangeService } from '../src/main/trellis-exchange-service.js';
import { createCsaService } from '../src/main/trellis-csa-service.js';
const core = globalThis.TrellisCsaMatchingCore;
const weeks = ['01','08','15','22'].map((day,i) => ({ from: '2026-06-' + day, to: '2026-06-' + ['07','14','21','28'][i] }));
function profile(short = [2,2,2,2], shelfLifeDays = 7) {
    return { weeks, year: 2026, crops: [{ name: 'Carrot', cropRef: 'carrot', kgPerPlant: 0.25, shelfLifeDays, prices: [4,4,4,4],
        target: short.map(q => q+1), harvest: [1,1,1,1], short }] };
}
const center={name:'Buffalo',country:'US',latitude:42.9,longitude:-78.9};
const pickupFarm={...globalThis.TrellisFulfillmentCore.empty(),revision:1,pickup:true,area:'Buffalo',center};
const getReferenceCity=async()=>({city:center});
function offer(id = 'a', qty = 1, price = 3) {
    const pickups = weeks.map(({from}) => ({ id: 'pickup-'+from, plannedDate: from, date: from, opensAt: Date.parse(from),
        items: [{ name: 'Carrot', cropRef: 'carrot', unit: 'kg', qty }] }));
    return { id, name: id, year: 2026, communityId:'one', offerRevision:2, capacity:4, currency:'USD', rate:{amount:1,quote:'USD'},
        sizes:[{id:'s',name:'Small',multiplier:1,price},{id:'l',name:'Large',multiplier:2,price:price*1.5}],
        pickupDates:pickups.map(({items,...rest})=>rest), basket:{seasonId:id,offerRevision:2,pickups} };
}
function evaluate(base, farm, start=0, count=1) {
    return core.evaluate(base, farm, 's', count, farm.pickupDates[start].id);
}
test('delivery minimum, scheduled weekdays, inclusive per-date budget and unknown farms',()=>{
    const base=core.baseline(profile());
    const F=globalThis.TrellisFulfillmentCore;
    const season={...offer(),fulfillment:{...pickupFarm,pickup:false,delivery:true,minimum:6,fee:2,deliveryDays:[3]},
        preferences:{...F.receiving(),location:center,deliveryDays:[1]}};
    assert.equal(core.recommend(base,season,'coverage',7.99),null);
    const choice=core.recommend(base,season,'coverage',8);
    assert.equal(choice.count,2);
    assert.equal(choice.total,8);
    assert.equal(choice.fulfillment.fee,2);
    assert.equal(choice.pickupIds.length,1);
    assert.equal(core.recommend(base,{...season,preferences:{...season.preferences,deliveryDays:[2]}}),null);
    assert.equal(core.rank(base,[{...season,fulfillment:undefined}]).ordered.length,0);
});
test('annual household coverage, start date, whole subscription cost, savings and no double credit', () => {
    const base=core.baseline(profile()), farm=offer(), row=evaluate(base,farm,1);
    assert.equal(base.coverage,4/12); assert.equal(row.filled,3/8);
    assert.equal(row.coverage,7/12); assert.equal(row.useful,3); assert.equal(row.grocery,12); assert.equal(row.savings,3);
    assert.equal(row.total,9); assert.equal(row.effective,3);
    assert.deepEqual(row.breakdown[0].weekly,[2,1,1,1]);
    assert.equal(core.recommend(base,farm).sizeId,'l');
    assert.equal(core.recommend(core.baseline(profile([0,0,0,0])),farm),null);
    assert.equal(evaluate(base,farm,0,5),null);
    assert.equal(core.recommend(base,{...farm,basket:null}),null);
    assert.equal(core.recommend(base,{...farm,offerRevision:3}),null);
});
test('expired, rescheduled, cancelled and late deliveries use the actual pickup week and remaining term', () => {
    const farm=offer('stored',2);
    farm.pickupDates.splice(1);
    assert.equal(evaluate(core.baseline(profile([0,2,0,0])),farm).excess,2);
    assert.equal(evaluate(core.baseline(profile([0,2,0,0],14)),farm).useful,2);
    farm.basket.pickups[0].date=farm.pickupDates[0].date=weeks[2].from;
    assert.equal(evaluate(core.baseline(profile([2,0,0,0])),farm).useful,0);
    assert.equal(evaluate(core.baseline(profile([0,0,2,0])),farm).useful,2);
    const past=core.baseline(profile(),[],weeks[2].from);
    assert.equal(past.elapsed,4); assert.equal(past.shortage,4);
});
test('accepted pickups and increases use original IDs once, excluding pending, missed and cancelled', () => {
    const farm=offer(), ids=farm.pickupDates.map(row=>row.id);
    const member={status:'accepted',sizeId:'s',count:1,quote:{pickupIds:ids},changes:[{from:weeks[1].from,quote:{pickupIds:ids.slice(1)},sizeId:'l',count:1}],collections:{}};
    const sub={season:{...farm, pickups:farm.pickupDates, enrollments:[member]},basket:farm.basket};
    let base=core.baseline(profile(),[sub,sub]);
    assert.equal(base.existing,7); assert.equal(base.shortage,1);
    member.collections[ids[1]]={status:'missed'}; farm.pickupDates[2].cancelled=true;
    assert.equal(core.baseline(profile(),[sub]).existing,3);
    assert.equal(core.baseline(profile(),[{...sub,basket:null}]).incomplete,true);
    member.status='requested'; assert.equal(core.baseline(profile(),[sub]).existing,0);
    member.status='accepted';member.sizeId='l';member.collections={};farm.pickupDates[2].cancelled=false;
    assert.equal(core.recommend(core.baseline(profile(),[sub]),offer('extra')),null);
});
test('plant rounding after multiplication, incomplete conversions, missing prices and distinct currencies', () => {
    const farm=offer('plants',0.75);
    for(const row of farm.basket.pickups) row.items[0].unit='plant';
    const p=profile();p.crops[0].prices[2]=null;
    const row=evaluate(core.baseline(p),farm,0,3);
    assert.equal(row.delivered,3); assert.equal(row.grocery,null);assert.equal(row.savings,null);
    p.crops[0].kgPerPlant=null; assert.equal(evaluate(core.baseline(p),farm).incomplete,true);
    assert.equal(core.recommend(core.baseline(p),farm),null);
    const other={...offer('other'),currency:'CAD',rate:null};
    assert.equal(core.recommend(core.baseline(p),other,'cost',25),null);
    assert.equal(core.recommend(core.baseline(p),other).priceCurrency,'CAD');
    other.rate={quote:'USD',amount:0.7};assert.equal(core.recommend(core.baseline(p),other,'cost').cost,3*0.7);
});
test('unplanned produce remains visible as excess and unknown basket weights are never priced as zero', () => {
    const base = core.baseline(profile()), farm = offer();
    farm.basket.pickups[1].items.push({name:'Beets', cropRef:'beet', unit:'kg', qty:5});
    const value = evaluate(base,farm);
    assert.equal(value.excess,5);
    assert.equal(value.breakdown.find(c => c.name === 'Beets').delivered,5);
    farm.basket.pickups[1].items[1].unit = 'plant';
    const partial = evaluate(base,farm);
    assert.equal(partial.breakdown.find(c => c.name === 'Beets').delivered,null);
    assert.equal(partial.savings,null);
    assert.equal(partial.effective,null);
});
test('balanced ranking uses a five-point band, separate price groups and an inclusive budget', () => {
    const base=core.baseline(profile());
    const farms=[offer('full',2,8),offer('close',1.94,6),offer('low',1,2),offer('excess',3,8)];
    for(const farm of farms)farm.capacity=1;
    assert.equal(core.rank(base,farms).ordered[0].id,'close');
    assert.equal(core.rank(base,farms,'coverage').ordered[0].id,'full');
    assert.equal(core.rank(base,farms,'value').ordered[0].id,'low');
    assert.equal(core.rank(base,farms,'cost').ordered[0].id,'low');
    assert.equal(core.rank(base,farms,'coverage',2).ordered[0].total,2);
    assert.equal(core.rank(base,farms,'balanced',1).ordered.length,0);
});
test('all directory pages, duplicate and unavailable communities, one subscription scan and no household in producer reads', async t => {
    const session={identityId:'subscriber',generation:1}, seen=[], calls=[];
    const identities={session:()=>session,requireSession:async()=>session,metadataRoot:()=>'.test-artifacts/unused-matching-profile'};
    const communities={list:async()=>({communities:[{id:'one'},{id:'two'},{id:'down'}]}),
        exchangeDirectory:async({communityId,cursor})=>{
            if(communityId==='down') throw Error('Offline');
            seen.push([communityId,cursor]);
            const {basket,rate,...listing}=offer(cursor?'second':'first');
            return {listings:[{...listing,fulfillment:pickupFarm,visible:true,type:'program',csaRoute:{}}],next:communityId==='one'&&!cursor?'more':null};
        }};
    const csa=createCsaService({identities,communities,now:()=>0});
    let scans=0;
    const service=createExchangeService({now:()=>Date.parse('2026-05-01'),identities,communities,library:{getReferenceCity,getCurrencyPreference:async()=>({currency:'USD'})},
        inventories:{matchingProfile:async()=>profile()},rates:{estimate:async()=>({amount:1,quote:'USD'})},
        csa:{list:async data=>{scans++;return csa.list(data);},basket:async listing=>{calls.push(listing);return offer(listing.id).basket;}}});
    const result=await service.csaMatches({projectId:'private-project',year:2026,budget:50});
    assert.equal(scans,1);assert.equal(result.discoveryErrors.length,1);assert.equal(result.offers.length,2);
    assert.equal(seen.length,3);assert.equal(result.ranking.ordered.length,2);
    assert.doesNotMatch(JSON.stringify(calls),/private-project|shortage|harvest|budget|prices|preferences|pickupDays.*location/);
});
test('accepted commitments refresh once, pending requests stay separate, and identity changes invalidate results', async () => {
    let session = { identityId: 'buyer', generation: 1 }, reads = 0, scans = 0;
    const membership = offer('subscription', 2);
    const member = { status: 'requested', sizeId: 's', count: 1,
        quote: { pickupIds: membership.pickupDates.map(p => p.id) } };
    const service = createExchangeService({
        now: () => Date.parse('2026-05-01'),
        identities: { session: () => session, requireSession: async () => session },
        library: { getReferenceCity, getCurrencyPreference: async () => ({ currency: 'USD' }) },
        inventories: { matchingProfile: async () => profile() },
        csa: {
            async list() {
                scans++;
                const season = { ...membership, pickups: membership.pickupDates, enrollments: [member] };
                return { offers: [offer('subscription'), {...offer('second'),fulfillment:pickupFarm}], errors: [],
                    enrollments: [{ seasonId: membership.id, season, basket: membership.basket }] };
            },
            async basket(farm) { reads++; return farm.basket; }
        }
    });
    const query = { projectId: 'private', year: 2026 };
    const pending = await service.csaMatches(query, directory => {
        assert.equal(reads, 0);
        assert.equal(directory.enrollments.length, 1);
    });
    assert.equal(pending.base.existing, 0);
    assert.equal(pending.ranking.ordered[0].id, 'second');
    assert.equal(reads, 1);
    member.status = 'accepted';
    const covered = await service.csaMatches(query);
    assert.equal(scans, 2);
    assert.equal(covered.base.existing, 8);
    assert.equal(covered.ranking.ordered.length, 0);
    assert.equal(reads, 1);
    member.status = 'withdrawn';
    await assert.rejects(service.csaMatches(query, () => { session = { identityId: 'other', generation: 2 }; }), /identity changed/i);
    assert.equal(reads, 1);
});
test('search results agree with exhaustive whole-share choices for uneven kg and whole-plant baskets', () => {
    const base = core.baseline(profile([6, 9, 1, 3], 14));
    for (const unit of ['kg', 'plant']) {
        const farm = offer('large', 0.25);
        farm.capacity = 96;
        farm.basket.pickups.forEach((p, i) => {
            p.items[0].unit = unit;
            p.items[0].qty *= [1, 2, 0.5, 3][i];
        });
        const rows = [];
        for (const size of farm.sizes) for (const pickup of farm.pickupDates) {
            for (let n = 1; n * size.multiplier <= farm.capacity; n++) {
                const row = core.evaluate(base, farm, size.id, n, pickup.id);
                if (row.useful) rows.push(row);
            }
        }
        const peak = Math.max(...rows.map(row => row.score));
        for (const mode of core.modes) {
            const key = row => mode === 'coverage' ? -row.useful : mode === 'value' ? row.effective : row.cost;
            const expected = rows.filter(row => mode !== 'balanced' || row.score + 0.05 + 1e-8 >= peak)
                .sort((a,b) => key(a)-key(b) || a.cost-b.cost || a.excess-b.excess || b.useful-a.useful)[0];
            const actual = core.recommend(base, farm, mode);
            assert.deepEqual([actual.cost,actual.useful,actual.excess],[expected.cost,expected.useful,expected.excess], unit+' '+mode);
        }
    }
    const tiny = offer('bulk', 0.00001);
    tiny.capacity = 1000000;
    assert.equal(core.recommend(core.baseline(profile()), tiny).count, 95000);
    tiny.sizes.forEach(size => size.price = 0);
    assert.equal(core.recommend(core.baseline(profile()), tiny, 'cost').useful, 8);
    tiny.sizes.forEach(size => size.price = null);
    assert.equal(core.recommend(base, tiny), null);
});
test('multi-season simulation stays bounded when capacity far exceeds demand', t => {
    const base=core.baseline(profile()), farms=Array.from({length:100},(_,i)=>({...offer(String(i)),capacity:100000}));
    const started=performance.now();
    assert.equal(core.rank(base,farms).ordered.length,100);
    const duration=performance.now()-started;t.diagnostic('100 farm comparisons: '+Math.round(duration)+' ms');
    assert.ok(duration<3000);
});

