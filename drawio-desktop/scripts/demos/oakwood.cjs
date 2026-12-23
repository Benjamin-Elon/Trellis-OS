// Isolated directory data for the desktop main process. The regular IPC, preload,
// editors, owner store, procurement, matching and event services run unchanged.
const {registerHooks} = require('node:module');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const community={id:'community',name:'Oakwood Growing Community'};
const garden={diagramId:'brook',gardenId:'nursery',pageId:'orchard'};
const suppliers=new Map([['brook','Oakwood Nursery'],['hill','Hillside Garden'],['grove','Grove Seed Library']]);

function listings(crops,materials) {
  const offers=[['Lettuce',60,'grove'],['Kale',25,'hill'],['Basil',40,'brook'],['Swiss Chard',40,'grove'],['Radish',160,'hill'],['Carrot',200,'grove']];
  const seeds=offers.map(([name,seeds,owner])=>({
    id:'lot-'+crops.get(name),name,owner,communityId:community.id,type:'offer',seeds,cropRef:crops.get(name),
    garden:{...garden,diagramId:owner},area:'Oakwood',terms:{kind:'gift'},description:'Locally saved seeds. Collect at the spring working bee.'
  }));
  const catalogues=['starters','irrigation'].map(section=>{
    const supplier=section==='starters'?'Oakwood Nursery':'Brookside Irrigation';
    const id=section+'-spring';
    const unique=new Map(materials.filter(row=>row.section===section&&row.ref).map(row=>[row.ref,row]));
    const items=Array.from(unique.values(),({name,ref,unit},i)=>({
      id:section+i,ref,sku:(section==='starters'?'TRAY-':'DRIP-')+(101+i),unit,name,
      packQuantity:unit==='m'?15:unit==='plant'?4:1,price:unit==='m'?12:unit==='plant'?6:1.5
    }));
    return {type:'catalogue',id,garden,catalogue:{id,projectId:garden.diagramId,owner:'brook',section,supplier,
      name:supplier+' · Spring 2027',currency:'USD',revision:1,scope:'community',items}};
  });
  return [...seeds,...catalogues];
}

function farmShares(crops) {
  return [
    ['Orchard Lane Farm',16,[['Carrot',1],['Lettuce',.45],['Tomato',.9],['Sweet Pepper',.4],['Kale',.3]]],
    ['Cedar Creek Gardens',12,[['Carrot',.65],['Tomato',.45],['Swiss Chard',.4],['Basil',.1]]]
  ].map(([name,price,recipe],index)=>{
    const id='farm-'+index;
    const pickups=Array.from({length:16},(_,week)=>{
      const date=new Date(Date.UTC(2027,5,8+week*7)).toISOString().slice(0,10);
      return {id:id+'-'+week,date,plannedDate:date,items:recipe.map(([name,qty])=>({name,cropRef:crops.get(name),qty,unit:'kg'}))};
    });
    return {id,name,area:'Oakwood',communityId:community.id,communityName:community.name,operator:id,capacity:12,
      currency:'USD',year:2027,offerRevision:1,sizes:[{id:'small',name:'Small',price,multiplier:1},{id:'family',name:'Family',price:price*1.75,multiplier:2}],
      pickupDates:pickups.map(({items,...p})=>p),basket:{seasonId:id,offerRevision:1,pickups},
      cropAvailability:recipe.map(([name],i)=>({id:'crop-'+i,name,cropRef:crops.get(name),periods:[{from:pickups[0].date,to:pickups.at(-1).date}]}))};
  });
}

async function activities(desktop,cleanup) {
  // Prepare a local, disposable event archive through the real event commands.
  const {eventsFixture,communityEvent}=await import(pathToFileURL(path.join(desktop,'test/helpers/events-fixture.mjs')));
  const archive=await eventsFixture({after:fn=>cleanup.push(fn)});
  for(const [i,title,category,day,description] of [
    [1,'Drip irrigation for raised beds','workshop','2027-04-10','Learn to connect a supply line, space emitters and check each bed for even watering.'],
    [2,'Spring working bee & tool share','working-bee','2027-04-17','Meet the neighbours, prepare the beds and pick up seeds. Rowan can borrow a broadfork from Oakwood Nursery.']
  ]){
    const record={...communityEvent(),id:'spring-'+i,title,category,description,notes:'<p>'+description+'</p>',timeZone:'America/New_York',
      location:{mode:'in-person',city:'Oakwood',venue:'Oakwood Teaching Garden'},recurrence:null,
      occurrences:[{id:'date-'+i,date:day,endDate:day,start:'10:00',end:'12:00',venue:'',cancelled:false}]};
    await archive.cmd('event.save',{record,expectedRevision:0});
    await archive.cmd('publish',{id:record.id,expectedRevision:1});
  }
  return {
    ...archive.serviceOptions.sources,
    async resolve(identityId){
      const ctx=archive.ctx('reader');
      return {...ctx,name:'Oakwood Teaching Garden',members:[...ctx.members,{id:identityId}],publishedOnly:true,communityScope:{id:community.id}};
    },
    async communityContexts(identityId){
      const [ctx]=await archive.serviceOptions.sources.communityContexts();
      return [{...ctx,name:community.name,members:[...ctx.members,{id:identityId}]}];
    }
  };
}

async function prepare(desktop){
  if(!process.env.TRELLIS_PREVIEW_PROFILE)throw Error('Private profile required');
  const cleanup=[],sources=await activities(desktop,cleanup);
  let rows=[],shares=[];
  const producers={
    async list(){return {communities:[community]};},
    async exchangeAvailability(){return {online:true,authorized:true};},
    async exchangeDirectory({listingIds}){
      return {entry:community,sourceNames:suppliers,facts:{metadata:{archived:false},member:()=>true,gardens:[]},
        listings:structuredClone(listingIds?rows.filter(r=>listingIds.includes(r.id)):rows),next:null};
    }
  };
  // Select only main-process data sources for this preview. Never rewrite
  // desktop source, register renderer plugins, or substitute an IPC response.
  function supply(name,create,options){
    if(name==='createEventsService')return create({...options,sources,library:{...options.library,catalog:async()=>[]}});
    const input={...options,communities:{...options.communities,...producers}};
    if(name==='createExchangeService'){
      input.csa={...options.csa,
        list:async()=>({offers:structuredClone(shares),enrollments:[],errors:[]}),
        basket:async offer=>structuredClone(shares.find(s=>s.id===offer.id)?.basket)};
    }
    return create(input);
  }
  const factories=new Map([['inventory-service','createInventoryService'],['exchange-service','createExchangeService'],
    ['events-service','createEventsService'],['exchange-coordinator','createExchangeCoordinator']]);
  const main=pathToFileURL(path.join(desktop,'src/main/electron.js')).href;
  globalThis.willowInputs=supply;
  const hooks=registerHooks({resolve(spec,ctx,next){
    const actual=next(spec,ctx);
    if(ctx.parentURL!==main)return actual;
    const name=factories.get(/^\.\/trellis-(.*)\.js$/.exec(spec)?.[1]);
    if(!name)return actual;
    const source='import {'+name+' as create} from '+JSON.stringify(actual.url)+';export const '+name+'=options=>globalThis.willowInputs('+JSON.stringify(name)+',create,options);';
    return {url:'data:text/javascript,'+encodeURIComponent(source),shortCircuit:true};
  }});
  return {
    ready(){hooks.deregister();},
    populate(values,materials){const refs=new Map(values);rows=listings(refs,materials);shares=farmShares(refs);return rows.filter(r=>r.type==='catalogue').map(r=>r.catalogue);},
    async close(){for(const fn of cleanup)await fn();}
  };
}
module.exports={prepare};
