import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {gunzipSync} from 'node:zlib';
import '../drawio/src/main/webapp/js/trellis-spatial.js';
import '../drawio/src/main/webapp/js/trellis-localities.js';
import '../drawio/src/main/webapp/js/trellis-project-access.js';
import '../drawio/src/main/webapp/js/trellis-map-hierarchy.js';

const H=globalThis.TrellisMapHierarchy;
const point=(lng=1,lat=2)=>({lng,lat});
const garden=(lng,name='Garden')=>({a:point(lng),name});
const local=(diagramId,mapGardens)=>({diagramId,name:diagramId,available:true,mapGardens});
const published=(diagramId,...mapPreviews)=>({diagramId,name:diagramId,mapPreviews});
const group=(id,...gardens)=>({id,name:id,gardens});
const locate=lng=>({country:{id:'a',name:'Country'},region:{id:'b',name:'State'},city:{id:lng,name:'City '+lng}});
const hierarchy=(s={})=>H.build({items:[],projects:[],communities:[],locate,...s},'open','My garden');

test('one pin at every tier and no badge for garden leaves',()=>{
    const levels=hierarchy({items:[garden(1)],communities:[group('A',published('open'))]});
    assert.deepEqual(levels.map(nodes=>nodes[0].kind),['country','region','city','community','project','garden']);
    assert.deepEqual(levels.map(nodes=>nodes[0].children.length),[1,1,1,1,1,0]);
    assert.equal(H.details(levels[5][0]).action,'Zoom to garden');
    assert.equal(H.details(levels[0][0]).count,'1 region');
    assert.deepEqual(H.zooms.map(z=>H.level(z)),[0,1,2,3,4,5]);
    assert.equal(H.level(10.1,2),2);
    assert.equal(H.level(9.9,3),3);
    assert.equal(H.level(9.7,3),2);
});

test('mixed city shows two communities plus three projects, without double counting',()=>{
    const levels=hierarchy({items:[garden(1),{name:'Unplaced'}],
        projects:[local('one',[point()]),local('two',[point()]),local('open',[point(2)]),
            local('joined',[point(),point()]),local('departed',[]),{...local('blocked',[point()]),departing:true}],
        communities:[group('A',published('joined',point(2))),group('B',published('remote',point()),published('joined',point(2)))]});
    assert.equal(levels[2].length,1);
    assert.equal(levels[2][0].children.length,5);
    assert.equal(H.details(levels[2][0]).count,'2 communities · 3 independent projects');
    assert.deepEqual(levels[3].map(n=>n.kind),['community','community','project','project','project']);
    assert.equal(levels[4].length,5);
    assert.equal(levels[5].length,6);
    assert.equal(levels[5].filter(n=>n.published).length,1);
    assert.equal(levels[4].find(n=>n.name==='joined').children.length,2);
});

test('a blocked replica never contributes its private coordinates while a community grant remains valid',()=>{
    const state={projects:[local('member',[point(1)])],blocked:new Set(['member']),
        communities:[group('A',published('member',{lng:4,lat:3,visibility:'approximate',corners:[[1,1],[2,2],[3,3],[4,4]]}))]};
    const tree=hierarchy(state);
    assert.equal(tree[5].length,1);
    assert.equal(tree[5][0].approximate,true);
    assert.equal(tree[5][0].corners,undefined);
    assert.deepEqual(tree[5][0].coord,[4,3]);
    state.communities[0].joined=false;
    assert.equal(hierarchy(state)[5].length,0);
});

test('moving or withdrawing gardens changes only the relevant city branches',()=>{
    const s={items:[garden(1),garden(2)],communities:[group('C',published('open',point(3)),published('R',point(1)))]};
    let tree=hierarchy(s);
    assert.deepEqual(tree[3].map(n=>n.children.length).sort(),[1,2]);
    assert.equal(new Set(tree[3].map(n=>n.key)).size,2);
    s.items[0].a=point(2);
    s.communities[0].gardens[1].mapPreviews=[];
    tree=hierarchy(s);
    assert.equal(tree[2].length,1);
    assert.equal(tree[4][0].children.length,2);
    s.items=[];
    assert.equal(hierarchy(s)[0].length,0);
});

test('approximate points stay rounded, date line bounds stay short and missing place names are explicit',()=>{
    const single=hierarchy({communities:[group('A',published('p',{lng:11.9,lat:48.2,visibility:'approximate'}))]});
    assert.deepEqual(single[5][0].coord,[11.9,48.2]);
    const previews=[179.9,-179.9].map(lng=>({...point(lng),visibility:'approximate'}));
    const tree=hierarchy({communities:[group('A',published('p',...previews))],locate:()=>({})});
    assert.equal(tree[2][0].name,'Unassigned city');
    assert.ok(Math.abs(Math.abs(tree[0][0].coord[0])-180)<.001);
    assert.deepEqual(tree[5].map(n=>n.points[0][0]),[179.9,-179.9]);
    assert.ok(tree[5].every(n=>H.details(n).count==='Approximate location'));
});

test('screen grouping never drops a location or changes its hierarchy',()=>{
    for (const n of [2,5,6,100,250]) {
        const nodes=Array.from({length:n},(_,i)=>({key:String(i)}));
        const groups=H.layout(nodes.map(node=>({x:2,y:1,node})),800,600);
        assert.equal(groups.length,1);
        assert.deepEqual(groups[0].nodes,nodes);
        assert.ok(groups[0].x>=20 && groups[0].y>=20);
    }
    const between=H.layout([100,70,40,70].map((x,node)=>({x,y:60,node})),800,600);
    assert.deepEqual(between.map(p=>p.nodes),[[0,1,3],[2]]);
    const layout=distance=>H.layout([{node:'one',x:78,y:50},{node:'two',x:78+distance,y:51}],800,600);
    assert.equal(layout(12).length,1);
    assert.equal(layout(60).length,2);
    assert.equal(layout(60)[0].hideLabel,true);
    assert.equal(layout(180)[0].hideLabel,false);
});

test('local keys survive removal and distinguish identical garden ids across pages',()=>{
    const a={...garden(1),page:{id:'a'},cell:{id:'g'}},b={...a,page:{id:'b'}};
    const both=hierarchy({items:[a,b]})[5];
    assert.notEqual(both[0].key,both[1].key);
    assert.equal(both[1].key,hierarchy({items:[b]})[5][0].key);
});

const data=gunzipSync(fs.readFileSync(new URL('../drawio/src/main/webapp/maps/localities.json.gz',import.meta.url)));
const resolve=globalThis.TrellisLocalities.resolver(JSON.parse(data));

test('shipped offline locality index separates border cities and covers rural and island points',()=>{
    const a=resolve(-79.08,43.09),b=resolve(-79.05,43.09);
    assert.equal(a.country.id,'CAN');assert.equal(b.country.id,'USA');
    assert.equal(a.city.name,b.city.name);assert.notEqual(a.city.id,b.city.id);
    assert.equal(resolve(-107,42).region.name,'Wyoming');
    assert.equal(resolve(179,-16.5).country.id,'FJI');
    const levels=hierarchy({items:[{a:point(-74,41)}],locate:resolve});
    const [country,state]=levels.map(nodes=>nodes[0]);
    const [[west,south],[east,north]]=TrellisSpatial.extent(resolve.boundary(country.kind,country.placeId));
    assert.ok(west>170 && west<180 && east>290 && east<300 && south<19 && north>71);
    const region=resolve.boundary(state.kind,state.placeId);
    assert.ok(region.length>10 && region.every(([lng])=>lng>-81 && lng<-70));
    assert.deepEqual(resolve.boundary('region','unknown'),[]);
    assert.deepEqual(resolve(0,0),{});
});

const montreal=point(-73.59,45.51),sherbrooke=point(-71.9,45.4),toronto=point(-79.38,43.65);
const paris=point(2.35,48.85),lyon=point(4.83,45.76);
const world=s=>hierarchy({locate:resolve,...s});

test('Earth counts a project once per country and narrows only within the winning country',()=>{
    const state={items:[{a:paris},{a:paris}],projects:[
        local('across',[paris,lyon,lyon,montreal]),local('two',[montreal]),local('three',[montreal])],
        communities:[group('C',published('two',lyon),published('public',toronto),published('other',lyon))]};
    const levels=world(state);
    const city=H.earthDestination(levels,paris);
    assert.equal(city.name,'Near Montréal');
    assert.ok(levels[2].includes(city),'the original node can be drilled directly');
    assert.deepEqual(city.children.map(n=>n.kind).sort(),['community','project','project']);
    state.projects[2].mapGardens.push(sherbrooke);
    assert.equal(H.earthDestination(world(state),paris).name,'Quebec');
    state.projects[2].mapGardens.push(toronto);
    assert.equal(H.earthDestination(world(state),paris).name,'Canada');
});

test('Earth breaks country ties by current project, then nearest readable garden across the date line',()=>{
    const state={items:[{a:paris}],projects:[local('local',[montreal])]};
    assert.equal(H.earthDestination(world(state),montreal).name,'Near Paris');
    state.items=[];
    state.projects.push(local('france',[paris,lyon]));
    assert.equal(H.earthDestination(world(state),montreal).name,'Near Montréal');
    assert.equal(H.earthDestination(world(state),lyon).name,'France');
    const islands=world({projects:[local('samoa',[point(-172.4,-13.55)]),local('fiji',[point(179,-16.5)])]});
    assert.equal(H.earthDestination(islands,point(-179,-16)).name,'Near Labasa');
});

test('Earth ignores revoked or public-only projects and never chooses an unassigned place',()=>{
    const state={items:[{a:point(0,0)},{name:'Unplaced'}],projects:[
        local('canada',[montreal]),{...local('leaving',[lyon]),departing:true},{...local('offline',[paris]),available:false}],
        communities:[group('C',published('canada',montreal),published('public',lyon))]};
    assert.equal(H.earthDestination(world(state),paris).name,'Near Montréal');
    state.blocked=new Set(['canada']);
    assert.ok(world(state)[5].some(g=>g.published));
    assert.equal(H.earthDestination(world(state),paris),undefined);
    assert.equal(H.earthDestination(world({items:[{a:montreal}],locate:()=>({})}),paris),undefined);
    const incomplete=world({items:[{a:montreal}],locate:()=>({country:{id:'CAN',name:'Canada'}})});
    assert.equal(H.earthDestination(incomplete,paris).kind,'country');
});

test('one access choice filters Explore, the live project and published points before grouping',()=>{
    const current={...local('open',[]),projectOwnership:1,accessRole:'owner'};
    const saved={...local('saved',[point(1)]),projectOwnership:1,accessRole:'gardener'};
    const preview={...published('other',{...point(1),visibility:'approximate'}),projectOwnership:1,joined:false};
    const community=group('g',preview,{...published('empty'),projectOwnership:1,joined:false});
    const state={items:[garden(1)],projects:[current,saved],communities:[community]};
    assert.equal(hierarchy(state)[4].length,3);
    state.accessFilter='gardener';
    let levels=hierarchy(state);
    assert.deepEqual(levels[4].map(p=>p.accessLabel),['Gardener']);
    assert.equal(levels[0][0].points.length,1);
    state.accessFilter='none';
    levels=hierarchy(state);
    assert.equal(globalThis.TrellisProjectAccess.mapView(state,'open').communities[0].gardens.length,2);
    assert.deepEqual(levels[4].map(p=>p.accessLabel),['No access']);
    assert.equal(levels[5][0].approximate,true);
    assert.equal(levels[5][0].item,undefined);
    state.accessFilter='accessible';
    assert.equal(hierarchy(state)[4].length,2);
    state.blocked=new Set(['saved']);
    assert.deepEqual(hierarchy(state)[4].map(p=>p.accessLabel),['Project Owner']);
    assert.equal(state.items.length,1);
    assert.equal(state.projects.length,2);
});
