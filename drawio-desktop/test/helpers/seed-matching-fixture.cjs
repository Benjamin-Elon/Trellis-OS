/** Synthetic accepted state. Both views exercise the shipped annual and matching calculations. */
function installSeedMatchingFixture(window) {
    const core = window.TrellisSeedMatchingCore, S = window.TrellisSeedsCore;
    const roma={cropRef:'tomato',varietyRef:'roma'}, alt={cropRef:'tomato',varietyRef:'marzano'}, carrot={cropRef:'carrot',varietyRef:'nantes'};
    const garden={diagramId:'diagram',gardenId:'garden',pageId:'north'}, source={diagramId:'other',gardenId:'source',pageId:'other'};
    const workspace = {owner:{ownerIdentityId:'alice'},revision:1,plans:{2027:{year:2027,crops:[{...roma,seedsReq:500}]}},
        seeds:S.normalize({version:S.VERSION,initialized:true,items:[{...roma,seeds:200},{...alt,seeds:100},{...carrot,seeds:340}],
            allocations:[{...roma,year:2027,source:alt,seeds:100}]})};
    const names = {[S.key(roma)]:'Tomato · Roma',[S.key(alt)]:'Tomato · San Marzano',[S.key(carrot)]:'Carrot · Nantes'};
    const listing=(id,name,seeds,ref=roma,terms={kind: 'sale', price: { amount: 0 }})=>({id,name,seeds,...ref,terms,sourceName:'Maple Plot',owner:'bob',communityId:'community-a',communityName:'Oakwood',garden:source});
    const offers=[listing('free','Roma tomato',60),listing('alt','San Marzano tomato',40,alt),listing('basil','Purple basil',25,{cropRef:'basil',varietyRef:'purple'})];
    const wants=[listing('carrots','Nantes carrot',100,carrot),{...listing('mine','Purple basil',25,{cropRef:'basil',varietyRef:'purple'}),owner:'alice',garden}];
    const requirements=Array.from({length:5},(_,i)=>({section:'seeds',id:String(i),garden:'North',quantity:100,ref:'tomato',varietyRef:'roma',needDate:'2027-03-0'+(i+1)}));
    window.trellisExchange.seedMatches=async ({projectId,year})=>{
        const rows=core.annual({workspace,year,requirements,names,deliveries:[{...roma,seeds:100,status:'incoming'}]});
        return {projectId,identityId:'alice',year,rows,revision:1,warnings:[],matches:core.match({rows,offers,wants,identityId:'alice',projectId})};
    };
    window.seedExample={workspace,garden,open:()=>{
        const key='["north","garden"]', plantKey='["north","plant"]';
        const refs={current:'v',manifests:{v:{heads:{tomato:'p',roma:'r'}}},bindings:{tomato:{table:'Plants',key:{plant_id:1}},roma:{table:'PlantVarieties',key:{variety_id:1}}}};
        const cells={
            [key]:{id:'garden',key,attributes:{garden_name:'North Garden',garden_module:'1',trellis_references_json:JSON.stringify(refs)}},
            [plantKey]:{id:'plant',key:plantKey,parent:key,attributes:{plant_id:'1',variety_id:'1',plant_count:'100',sow_date:'2027-03-04'}},
            sow:{id:'sow',pageId:'north',attributes:{linkedTo:'plant',task_type_id:'seedling_starting',start:'2027-03-04'}}
        };
        const adapter={assertCurrent(){},managed:true,snapshot:workspace,gardenRef:garden,gardens:()=>[cells[key]],cellKey:()=>key};
        const graph={__trellisOwnerWorkspace:adapter,getModel:()=>({getCell:()=>({getAttribute:()=>null})}),
            __trellisTaskManager:{recordSowing(_card,total,mix,note,date){ window.seedExample.saved={total,mix,note,date};return true; }}};
        window.TrellisOwnerWorkspace={facts:()=>({cells})};
        return window.TrellisInventories.openSeedSourcing({year:2027,ui:{currentPage:{getId:()=>'north'},editor:{graph}}});
    }};
}
module.exports={installSeedMatchingFixture};
