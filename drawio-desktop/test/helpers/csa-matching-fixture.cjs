/** Real ranking math with isolated renderer data. No live growers or transactions. */
function installCsaMatchingFixture(window) {
    const core = window.TrellisCsaMatchingCore;
    const weeks = ['01','08','15','22'].map((day, i) => ({ from:'2027-06-'+day, to:'2027-06-'+['07','14','21','28'][i] }));
    const crops = ['Carrots','Tomatoes','Potatoes'].map((name,i) => ({
        name, cropRef:name.toLowerCase(), target:[6,6,6,6], harvest:[3,3,3,3], short:[3,3,3,3],
        prices:[4,4,4,4], shelfLifeDays:i===0?14:7, kgPerPlant:0.2
    }));
    const base = core.baseline({ year:2027,weeks,crops });
    const offers = ['Willow Creek Farm','Green Valley','Oakwood Market Garden','Maple Plot','Cedar Farm','North Farm'].map((name,i) => {
        const pickups = weeks.map(({from}) => ({ id:'pickup-'+from,plannedDate:from,date:from,
            items:crops.map(c => ({cropRef:c.cropRef,name:c.name,qty:1.5-i*0.1,unit:'kg'})) }));
        const id = 'farm-'+i;
        return { id, name, area:'Northside', year:2027, communityId:i%2?'community-b':'community-a', communityName:i%2?'Cedar':'Oakwood',
            offerRevision:1, capacity:3, currency:'USD', rate:{quote:'USD',amount:1},
            sizes:[{id:'small',multiplier:1,name:'Small',price:12+i},{id:'large',multiplier:2,name:'Large',price:20+i}],
            pickupDates:pickups.map(({items,...p})=>p), basket:i===5?null:{seasonId:id,offerRevision:1,pickups},
            cropAvailability:[{id:'carrot',cropRef:'carrots',name:'Carrots',periods:[{from:weeks[0].from,to:weeks[3].to}]}] };
    });
    const calls=[];
    window.trellisExchange.csaMatches=async input=>{
        calls.push(input);
        const data=await window.trellisExchange.csaList();
        for (const record of data.enrollments) if (record.owner) record.season.offerRevision = 1;
        const filtered=structuredClone(offers.filter(row=>!input.communityId||input.communityId===row.communityId));
        const active=input.match&&input.year===2027?base:null;
        return {...data,offers:filtered,base:active,reason:active?'':'No saved plan',ranking:core.rank(active,filtered,input.mode,input.budget),identityId:'alice',currency:'USD'};
    };
    const read=window.trellisExchange.csaRead;
    window.trellisExchange.csaRead=async input=>input.method==='basketPreview'?{basket:offers[0].basket,previewDigest:'reviewed'}:read(input);
    return window.matchingFixture={ calls, offers, base };
}
module.exports={installCsaMatchingFixture};

