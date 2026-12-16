import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PNG} from 'pngjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {tileKey} from '../src/main/trellis-map-storage.js';
import {createMapManager} from '../src/main/trellis-map-manager.js';
import {allowedMapRequest,naipEndpoint,worldCoverRoot,mapTransport} from '../src/main/trellis-map-network.js';
import {decodeTile,imagerySession,satelliteCells,satelliteSource,naipEligible} from '../src/main/trellis-imagery.js';

function png(r,g,b,columns=256) {
    const image=new PNG({width:256,height:256,fill:true});
    for(let y=0;y<256;y++) for(let x=0;x<columns;x++) image.data.set([r,g,b,255],(y*256+x)*4);
    return PNG.sync.write(image);
}
const red=png(255,0,0), green=png(0,255,0), clear=png(0,0,0,0);
const tileResponse=data=>new Response(data,{headers:{'Content-Type':'image/png'}});
const garden={a:{lat:38.89,lng:-77.035},cell:{geometry:{width:300,height:400}}};
const xyz=globalThis.TrellisSpatial.tiles(garden,'aerial').at(-1);
const input={xyz,garden,zoom:xyz[0]};
const catalog=license=>Response.json({features:[{id:'a',properties:{license,attribution:'Contributor',datetime:'2024-01-01',gsd:0.3}}]});

test('legacy empty tiles are rechecked and refresh failures preserve cached US imagery',async t=>{
    const base=await fs.mkdtemp(path.join(os.tmpdir(),'trellis-legacy-'));
    const hash=id=>createHash('sha256').update(id).digest('hex');
    const dir=path.join(base,hash('user'),hash('legacy'));
    await fs.mkdir(dir,{recursive:true});
    await fs.writeFile(path.join(dir,tileKey(xyz)),Buffer.alloc(0));
    const ctx={identity:'user',base,current:()=>true,access:async()=>({projectId:'legacy',revision:'a',gardens:[garden],unlocated:0})};
    let mode='success',calls=0;
    const manager=createMapManager({networkCost:async()=>'unmetered',imagery:()=>({close(){},async resolve({xyz}) {
        calls++;
        if(mode==='failure') return {errors:['naip'],providers:[],partial:false};
        if(mode==='backup') return {errors:['naip'],providers:[{id:'oam',credit:'Backup'}],bytes:green};
        return {errors:[],providers:[{id:'naip',credit:'USDA'}],bytes:red};
    }})});
    t.after(async()=>{await manager.revoke(base,ctx.identity,'legacy');await fs.rm(base,{recursive:true,force:true});});
    const request=(method,data)=>manager.request(ctx,method,data);
    async function settle() {
        for(let i=0;i<300;i++) {
            const status=await request('status');
            if(!status.active) return status;
            await new Promise(done=>setTimeout(done,10));
        }
        assert.fail('Refresh timed out');
    }
    await request('configure',{streets:false});
    const first=await settle();
    assert.equal(first.layers.aerial.complete,calls);
    assert.deepEqual(await request('tile',{tile:xyz}),red);
    t.mock.timers.enable({apis:['Date'],now:Date.now()+8*86400000});
    for(mode of ['backup','failure']) {
        await request('retry');
        const state=await settle();
        assert.match(state.status,/Retrying/);
        assert.equal(state.layers.aerial.state,'complete');
        assert.deepEqual(await request('tile',{tile:xyz}),red);
        assert.ok(state.credits.includes('USDA'));
    }
    await manager.revoke(base,ctx.identity,'legacy');
    assert.deepEqual(await fs.readdir(dir),[]);
});

test('USDA is first and transparent pixels fall through to licensed OAM only',async()=>{
    for(const [bytes,license,expected] of [[red,'CC-BY-4.0',['naip']],[clear,'CC-BY-4.0',['oam']],
        [png(255,0,0,128),'CC-BY-4.0',['naip','oam']],[clear,'CC-BY-NC-4.0',[]]]) {
        const calls=[];
        const session=imagerySession(async(url,opts)=>{
            assert.ok(allowedMapRequest(opts.method||'GET',url));
            calls.push(url);
            if(url.startsWith(naipEndpoint)) return tileResponse(bytes);
            if(opts.method==='POST') return catalog(license);
            return tileResponse(green);
        },new AbortController().signal);
        const result=await session.resolve(input);
        session.close();
        assert.deepEqual(result.errors,[]);
        assert.deepEqual(result.providers.map(p=>p.id),expected);
        assert.equal(calls[0].startsWith(naipEndpoint),true);
        assert.equal(calls.length,bytes===red?1:expected.includes('oam')?3:2);
        if(expected.length===2) {
            const rgba=decodeTile(result.bytes).image.data;
            assert.deepEqual([...rgba.subarray(0,4)],[255,0,0,255]);
            assert.deepEqual([...rgba.subarray(800,804)],[0,255,0,255]);
        }
        assert.equal(allowedMapRequest('GET',calls[0]+'&f=json'),false);
        assert.equal(allowedMapRequest('GET',calls[0].replace('256,256','4096,4096')),false);
    }
});

test('invalid aerial data is retryable and does not suppress working imagery',async()=>{
    const session=imagerySession(async(url,opts)=>url.startsWith(naipEndpoint)?tileResponse(Buffer.from('bad')):
        opts.method==='POST'?catalog('CC0-1.0'):tileResponse(green),new AbortController().signal);
    const result=await session.resolve(input);
    assert.deepEqual(result.errors,['naip']);
    assert.deepEqual(result.providers.map(p=>p.id),['oam']);
    session.close();
});

test('WorldCover cells wrap correctly and only fixed assets and bounded byte ranges are allowed',async()=>{
    const [cell]=satelliteCells([14,8192,8192]);
    assert.equal(cell.key,'S01/ESA_WorldCover_10m_2021_v200_S01E000_S2RGBNIR.tif');
    assert.ok(satelliteCells([14,0,8191])[0].key.includes('W180'));
    const url=worldCoverRoot+cell.key;
    assert.ok(allowedMapRequest('GET',url));
    for(const other of [url+'?raw',url.replace('S01/','S03/'),url.replace('amazonaws.com','amazonaws.com.example.org'),
        url.replace('rgbnir','ndvi'),url.replace('E000','E400')]) assert.equal(allowedMapRequest('GET',other),false);
    const request=mapTransport({fromPartition:()=>assert.fail('unexpected network')});
    for(const Range of [undefined,'bytes=-1','bytes=1-0','bytes=0-4194304'])
        await assert.rejects(request(url,{headers:{Range}}),/range/);
    for(const [lat,lng] of [[51.51,-.12],[35.67,139.75],[-1.28,36.82],[-33.86,151.2],[-23.55,-46.63]]) {
        const tile=globalThis.TrellisSpatial.tiles({...garden,a:{lat,lng}},'aerial').at(-1);
        assert.equal(naipEligible(tile),false);
    }
});

test('worker rejects full files and mismatched ranges, accepts missing land and cancels',async()=>{
    for(const status of [200,206,404]) {
        const sat=satelliteSource(async(url,opts)=>{
            assert.ok(allowedMapRequest('GET',url));
            assert.equal(opts.headers.Range,'bytes=0-16383');
            return new Response(null,{status,headers:{'Content-Range':'bytes 1-16384/40000'}});
        },new AbortController().signal);
        try {
            const result=sat.tile([14,8192,8192]);
            if(status===404) assert.equal((await result).length,0);
            else await assert.rejects(result,/range response/);
        } finally {sat.close();}
    }
    const controller=new AbortController();
    const sat=satelliteSource(async()=>new Response(null,{status:404}),controller.signal);
    const pending=sat.tile([14,8192,8192]);
    controller.abort();
    await assert.rejects(pending,/stopped/);
});

test('satellite fallback is shared at native zoom and survives offline restart, retry, clear and revoke',async t=>{
    const base=await fs.mkdtemp(path.join(os.tmpdir(),'trellis-sat-'));
    const item={...garden,a:{lat:51.508,lng:-.123}};
    const access={projectId:'project',revision:'1',gardens:[item,item],unlocated:0};
    const ctx={identity:'fixture',base,access:async()=>access,current:()=>true};
    let calls=0,offline=false,unavailable=true;
    const options={networkCost:async()=>offline?'offline':'unmetered',imagery:()=>({
        close(){},async resolve(entry,baseTile) {
            assert.equal(offline,false);
            if(baseTile) {
                calls++;
                assert.equal(entry.xyz[0],14);
                return {providers:[{id:'sentinel',credit:'ESA',resolution:10,year:2021}],bytes:green,errors:[]};
            }
            return {providers:[],errors:unavailable?['oam']:[]};
        }
    })};
    let manager=createMapManager(options);
    const run=async()=>{
        await manager.request(ctx,'resume');
        for(let i=0;i<300;i++) {
            const state=await manager.request(ctx,'status');
            if(!state.active) return state;
            await new Promise(done=>setTimeout(done,10));
        }
        assert.fail('Imagery job did not finish');
    };
    t.after(async()=>{await manager.revoke(base,ctx.identity,access.projectId);await fs.rm(base,{recursive:true,force:true});});
    await manager.request(ctx,'configure',{streets:false,aerialRadius:500});
    const state=await run();
    assert.equal(state.layers.aerial.state,'complete');
    assert.match(state.status,/Retrying/);
    assert.equal(state.layers.aerial.total,calls);
    assert.equal(state.layers.aerial.remaining,0);
    assert.equal(calls,globalThis.TrellisSpatial.tiles(item,'aerial',500).filter(t=>t[0]===14).length);
    const tile=globalThis.TrellisSpatial.tiles(item,'aerial',500).at(-1);
    const read=()=>manager.request(ctx,'tile',{tile,composite:true});
    assert.deepEqual((await read()).background[0].bytes,green);
    offline=true;
    await manager.request(ctx,'configure',{paused:true});
    manager=createMapManager(options);
    const saved=await run();
    assert.deepEqual(saved.credits,['ESA']);
    assert.deepEqual((await read()).background[0].bytes,green);
    assert.equal(await manager.request(ctx,'tile',{tile:[18,0,0],composite:true}),null);
    offline=false;unavailable=false;
    await manager.request(ctx,'configure',{paused:false});
    assert.match((await run()).status,/complete/i);
    assert.equal(calls,state.layers.aerial.total);
    await manager.request(ctx,'clear');
    assert.equal((await read()).background.length,0);
    assert.deepEqual((await manager.request(ctx,'list')).imagery,[]);
    await manager.revoke(base,ctx.identity,access.projectId);
    assert.ok(!(await fs.readdir(base,{recursive:true})).some(f=>/\.(png|json)$/.test(f)));
});
