// NEW: Geometry, privacy and offline assets, independent of WebGL availability.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {communityMapPreview} from '../src/main/trellis-community-protocol.js';
import {tileKey} from '../src/main/trellis-map-storage.js';
const web = new URL('../drawio/src/main/webapp/',import.meta.url);
const window = {};
vm.runInNewContext(fs.readFileSync(new URL('js/trellis-spatial.js',web),'utf8'),{window});
const S = window.TrellisSpatial;
const a={v:1,lng:179.999995,lat:51.5,bearing:60};
test('one centimetre units and round trips stay within a CSS pixel across date line, bearings and zoom',()=>{
    assert.equal(S.metresPerUnit,0.01);
    for (const lat of [0,51.5,-70,85]) for(const bearing of [0,90,-120,23.42]) for(const scale of [.1,.8,1,4]) {
        const anchor={...a,lat,bearing};
        const [x,y]=S.inverse(anchor,...S.forward(anchor,1520,-890));
        assert.ok(Math.hypot(x-1520,y+890)*scale < .01);
        assert.ok(Math.abs(S.scale(lat,S.zoom(lat,scale))-scale)<1e-9);
    }
    const [[west],[east]]=S.extent([[179.98,12],[-179.92,11]]);
    assert.ok(Math.abs(east-west-.10)<1e-8);
    assert.equal(S.anchor({...a,lat:90}),null);
    assert.equal(S.anchor({...a,lat:null}),null);
    assert.equal(S.anchor('{'),null);
});
test('all pages, no duplicates, inaccessible and unlocated gardens excluded from bounds',()=>{
    const cell = (id,point)=>({id,geometry:{width:300,height:100},getAttribute:name=>({garden_module:'1',[S.key]:point})[name]});
    const here={},there={root:{children:[cell(2,a),cell(3,null),cell(4,a)]}};
    const model={getRoot:()=>({children:[cell(1,a)]})};
    const list=S.entries({editor:{graph:{getModel:()=>model}},pages:[here,there],currentPage:here},c=>c.id!==4);
    assert.equal(list.length,3);
    assert.equal(list.filter(i=>i.a).length,2);
    assert.equal(list[1].page,there);
    assert.equal(S.corners(list[0]).length,4);
    assert.equal(S.extent([]),null);
});
test('folding preserves geographic corners and both layers of offline coverage',()=>{
    const expanded={width:73000,height:62500};
    const folded={cell:{collapsed:true,geometry:{width:120,height:35,alternateBounds:expanded}},a};
    const open={cell:{geometry:expanded},a};
    assert.deepEqual(S.corners(folded),S.corners(open));
    assert.deepEqual(S.regional(folded,{}),S.regional(open,{}));
    assert.equal(S.gardenBounds({collapsed:true,geometry:expanded}),expanded);
});

test('hysteresis uses both independent thresholds',()=>{
    assert.equal(S.collapse(false,.7,.75),true);
    assert.equal(S.collapse(false,.7,.751),false);
    assert.equal(S.collapse(false,.71,.2),false);
    assert.equal(S.collapse(true,.79,.849),true);
    assert.equal(S.collapse(true,.8,.3),false);
    assert.equal(S.collapse(true,.6,.85),false);
});
test('public points require an explicit choice and remove rotation, precision and identifiers',()=>{
    const value={...a,lat:37.123456};
    assert.equal(S.preview(value),null);
    assert.equal(S.preview(value,'private'),null);
    const point=S.preview(value,'approximate');
    assert.deepEqual(communityMapPreview(point),{lat:37.1,lng:180,visibility:'approximate'});
    assert.throws(()=>communityMapPreview({...point,lat:37.123456}));
    assert.throws(()=>communityMapPreview({...point,cell:'secret'}));
    assert.equal(communityMapPreview(S.preview(value,'exact')).lat,value.lat);
    assert.equal(communityMapPreview(null),null);
});
test('tile coverage wraps at the date line and accounts for a 25 metre margin',()=>{
    const tiles=S.tiles({a,cell:{geometry:{width:100,height:100}}});
    const z=tiles.at(-1)[0], last=tiles.filter(t=>t[0]===z);
    assert.ok(last.some(t=>t[1]===0) && last.some(t=>t[1]===2**z-1));
    assert.equal(new Set(tiles.map(tileKey)).size,tiles.length);
    assert.throws(()=>tileKey([5,32,0]));
    assert.throws(()=>tileKey(['../',1,0]));
    assert.ok(40075017*Math.cos(a.lat*Math.PI/180)/2**z/256<=.5);
});
test('packaged worldwide overview is complete and within the storage budget',()=>{
    let bytes=0;
    for(let z=0;z<=5;z++) for(let i=0;i<4**z;i++) {
        const file=new URL('maps/earth/'+z+'/'+i+'.webp',web);
        bytes+=fs.statSync(file).size;
    }
    assert.ok(bytes>1e7 && bytes<3e7);
    for(const name of ['world.json','pmtiles.js','maplibre-gl-csp.js','maplibre-gl-csp-worker.js','empty.png'])
        assert.ok(fs.statSync(new URL('maps/'+name,web)).size>0);
});

test('archive imports deduplicate, enforce ownership, and clear only this scope',async t=>{
    const os = await import('node:os'), path = await import('node:path');
    const {mapStorage}=await import('../src/main/trellis-map-storage.js');
    const base=fs.mkdtempSync(path.join(os.tmpdir(),'trellis-map-test-'));
    t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
    const source=path.join(base,'example.pmtiles');
    const header=Buffer.alloc(127);
    header.write('PMTiles'); header[7]=3; header[99]=2; header[101]=16;
    fs.writeFileSync(source,header);
    const ctx={base,scope:'owner:project',current:()=>true,choose:async()=>({filePaths:[source]})};
    await mapStorage(ctx,'import');
    await mapStorage(ctx,'import');
    const {packs,bytes}=await mapStorage(ctx,'list');
    assert.equal(bytes,127);
    assert.equal(packs.length,1);
    assert.equal(packs[0].maxZoom,16);
    assert.equal((await mapStorage(ctx,'range',{id:packs[0].id,offset:0,length:7})).toString(),'PMTiles');
    assert.equal((await mapStorage({...ctx,scope:'other:project'},'list')).bytes,0);
    await assert.rejects(mapStorage({...ctx,current:()=>false},'list'));
    await assert.rejects(mapStorage(ctx,'range',{id:'../outside.pmtiles',offset:0,length:7}));
    await mapStorage(ctx,'clear');
    assert.equal((await mapStorage(ctx,'list')).bytes,0);
    assert.ok(fs.existsSync(source));
});
test('refresh uses completed tiles, retries interrupted requests and rejects foreign coordinates',async t=>{
    const os = await import('node:os'), path = await import('node:path');
    const {mapStorage}=await import('../src/main/trellis-map-storage.js');
    const base=fs.mkdtempSync(path.join(os.tmpdir(),'trellis-map-test-'));
    t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
    const ctx={base,scope:'test',current:()=>true};
    let count=0;
    const png=fs.readFileSync(new URL('maps/empty.png',web));
    t.mock.method(globalThis,'fetch', async url=>{
        assert.equal(url,'https://global.imagery.hotosm.org/8/45/23.png');
        if(!count++) throw Error('interrupted');
        return new Response(png,{headers:{'Content-Type':'image/png'}});
    });
    const input={tile:[8,45,23]};
    await assert.rejects(mapStorage(ctx,'download',input),/interrupted/);
    assert.equal(await mapStorage(ctx,'download',input),true);
    assert.equal(await mapStorage(ctx,'download',input),false);
    assert.equal(count,2);
    assert.deepEqual(await mapStorage(ctx,'tile',input),png);
    await assert.rejects(mapStorage(ctx,'download',{tile:[-1,0,0]}));
    await mapStorage(ctx,'clear');
});
