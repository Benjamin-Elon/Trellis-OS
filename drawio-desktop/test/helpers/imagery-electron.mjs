// Dedicated smoke-test entry point for a disposable Electron build. Never loaded by the app.
import {app,BrowserWindow,session} from 'electron';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {createMapManager} from '../../src/main/trellis-map-manager.js';
import {mapTransport} from '../../src/main/trellis-map-network.js';
import {decodeTile} from '../../src/main/trellis-imagery.js';

const dir=path.resolve(process.env.TRELLIS_IMAGERY_TEST||'');
assert.equal(path.dirname(dir),path.resolve(os.tmpdir()));
assert.match(path.basename(dir),/^trellis-imagery-/);
app.setPath('userData',dir);
const benchmark=process.argv.includes('--zoom-cache');
if(benchmark) {
    // Match the geographic fixture. Hidden windows otherwise get one frame
    // per second on Windows, including the frame that asks for a tile.
    for(const flag of ['enable-unsafe-swiftshader','disable-background-timer-throttling',
        'disable-backgrounding-occluded-windows','disable-renderer-backgrounding','disable-frame-rate-limit'])
        app.commandLine.appendSwitch(flag);
}
else app.disableHardwareAcceleration();
const offline=process.argv.includes('--offline');
async function verify() {
    await app.whenReady();
    const transport=mapTransport(session);
    const manager=createMapManager({online:()=>!offline,networkCost:async()=>offline?'offline':'unmetered',
        fetchMap:(url,options)=>{
            assert.equal(offline,false);
            // Exercise the fallback regardless of changing catalog contents.
            if(url.startsWith('https://api.imagery.hotosm.org/')) return Response.json({features:[]});
            return transport(url,options);
        }});
    const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false}});
    if(benchmark) {
        await win.loadFile(fileURLToPath(new URL('geographic-host.html',import.meta.url)));
        const runs=process.env.TRELLIS_ZOOM_BENCHMARK==='1'?3:1;
        for(let i=0;i<runs;i++) {
            const samples=await win.webContents.executeJavaScript('('+benchmarkZoom.toString()+')()');
            console.log('Library zoom timing',JSON.stringify(samples));
            assert.deepEqual(samples.map(s=>s.driver),['MapLibre','MapLibre','software','software']);
            assert.deepEqual(samples.map(s=>s.reads),[1,0,1,0]);
        }
        win.destroy();
        return;
    }
    await win.loadURL('data:text/html,<body></body>');
    for(const name of ['trellis-spatial','trellis-map-storage']) {
        const script=await fs.readFile(new URL('../../drawio/src/main/webapp/js/'+name+'.js',import.meta.url),'utf8');
        await win.webContents.executeJavaScript(script);
    }
    // The lower-right quadrant of an imported parent must line up with the same
    // quadrant of the satellite parent. The middle stripe comes from aerial data.
    const pixels=await win.webContents.executeJavaScript(`(async()=>{
        const item={a:{lat:51.508,lng:-.123,bearing:37},cell:{geometry:{width:300,height:300}}};
        const child=TrellisSpatial.tiles(item,'aerial').at(-1);
        const parent=[child[0]-1,child[1]>>1,child[2]>>1];
        const x=128*(child[1]%2),y=128*(child[2]%2);
        async function stripe(color,start,top,width,height) {
            const c=document.createElement('canvas');c.width=c.height=256;
            const ctx=c.getContext('2d');ctx.fillStyle=color;ctx.fillRect(start,top,width,height);
            return (await new Promise(resolve=>c.toBlob(resolve))).arrayBuffer();
        }
        const imported=await stripe('red',x,y,40,128), image=await stripe('lime',0,0,160,256);
        const satellite=await stripe('blue',x,y,128,128);
        window.trellisMapStorage={request:async(method,p)=>method==='list'?
            {packs:[{id:'example.mbtiles',maxZoom:parent[0],size:1}],bytes:1,prefs:{}}:
            p.id?imported:{image,background:[{xyz:parent,bytes:satellite}]}};
        const store=TrellisMapStorage.create({},document.body,()=>[item],()=>{},()=>true);
        await new Promise(done=>setTimeout(done,0));
        const data=await store.read(child);
        const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
        const ctx=canvas.getContext('2d');
        ctx.drawImage(await createImageBitmap(new Blob([data])),0,0);
        store.dispose();
        return [20,125,224].map(i=>Array.from(ctx.getImageData(i,128,1,1).data));
    })()`);
    assert.deepEqual(pixels,[[255,0,0,255],[0,255,0,255],[0,0,255,255]]);
    console.log('Verified parent cropping, imported imagery priority and transparent gaps.');
    if(process.argv.includes('--render-only')) {win.destroy();return;}
    for(const [projectId,lat,lng,expected] of [['Washington',38.89,-77.035,'naip'],['London',51.508,-.123,'sentinel']]) {
        const item={a:{lat,lng},cell:{geometry:{width:300,height:300}}};
        const access={projectId,revision:projectId,gardens:[item],unlocated:0};
        const ctx={identity:'fixture',base:path.join(dir,'maps'),access:async()=>access,current:()=>true};
        const request=(method,payload)=>manager.request(ctx,method,payload);
        if(!offline) await request('configure',{streets:false,aerial:true});
        let state=await request('list');
        while(state.active) {
            await new Promise(done=>setTimeout(done,100));
            state=await request('status');
        }
        console.log(projectId,state.status,state.layers.aerial.complete,state.imagery.map(p=>p.id));
        assert.ok(state.imagery.some(p=>p.id===expected));
        const tile=globalThis.TrellisSpatial.tiles(item,'aerial').at(-1);
        const local=await request('tile',{tile,composite:true});
        const bytes=local.image||local.background[0].bytes;
        assert.ok(decodeTile(bytes));
        const payload={image:local.image?.toString('base64'),background:local.background.map(p=>({...p,bytes:p.bytes.toString('base64')}))};
        const output=await win.webContents.executeJavaScript(`(async()=>{
            const local=${JSON.stringify(payload)}, decode=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
            if(local.image) local.image=decode(local.image);
            for(const part of local.background) part.bytes=decode(part.bytes);
            window.trellisMapStorage={request:async method=>method==='tile'?local:{packs:[],bytes:0,prefs:{}}};
            const store=TrellisMapStorage.create({},document.body,()=>[${JSON.stringify(item)}],()=>{},()=>true);
            const data=await store.read(${JSON.stringify(tile)});
            store.dispose();
            return data?.byteLength;
        })()`);
        assert.ok(output>0);
    }
    win.destroy();
}
// Run inside the shipped map host. Measure the first frame whose centre
// contains the fixture tile, including GPU upload and the configured fade.
async function benchmarkZoom() {
    const item={a:{lat:42.3,lng:12.345},cell:{geometry:{width:100,height:100}}};
    const tiles=TrellisSpatial.tiles(item,'aerial');
    const z=tiles.at(-1)[0],n=2**z;
    const tile=[z,Math.floor((item.a.lng+180)/360*n),Math.floor((1-Math.asinh(Math.tan(item.a.lat*Math.PI/180))/Math.PI)/2*n)];
    const image=document.createElement('canvas');
    image.width=image.height=256;
    const ctx=image.getContext('2d');
    ctx.fillStyle='#ff00ff';ctx.fillRect(0,0,256,256);
    const png=await (await new Promise(done=>image.toBlob(done))).arrayBuffer();
    const host=document.getElementById('graph'), samples=[];
    const frame=()=>new Promise(done=>requestAnimationFrame(done));
    await TrellisMap.load();
    for(const level of [1,2]) for(const warm of [false,true]) {
        let reads=0,engine;
        const ready=Promise.withResolvers();
        window.trellisMapStorage={onLibraryChange:()=>()=>{},request:async(method,input)=>{
            if(method==='list') return {packs:[],prefs:{},credits:[],version:1,epoch:'one',bytes:0};
            if(method==='footprint') return {aerial:[tile],streets:[],epoch:'two',version:1,credits:['fixture']};
            if(method==='libraryTile' && String(input.tile)===String(tile)) {
                reads++;
                await new Promise(done=>setTimeout(done,40));
                return {image:png,opaque:true};
            }
            return null;
        }};
        const store=TrellisMapStorage.create({},document.createDocumentFragment(),()=>[],change=>{
            engine?.refresh(change);
            if(store.credits().includes('fixture')) ready.resolve();
        },()=>true);
        store.directory([{diagramId:'two',available:true,mapGardens:[item.a]}],'one');
        await ready.promise;
        let start,delivery,readMs;
        const source={...store,takeBitmap(xyz) {
            const bitmap=store.takeBitmap(xyz);
            if(bitmap && start) {delivery=performance.now()-start;readMs=0;}
            return bitmap;
        },async read(xyz,signal) {
            const before=performance.now();
            const result=await store.read(xyz,signal);
            if(start && result && String(xyz)===String(tile)) {
                delivery??=performance.now()-start;
                readMs??=performance.now()-before;
            }
            return result;
        }};
        engine=await TrellisMap.create(host,source,()=>{},level);
        engine.setMode('Aerial');
        const map=engine.map;
        // Start on an already rendered map, with the local raster shader
        // ready. The destination's garden tiles have never been on screen.
        map.jumpTo({center:[11,42],zoom:16});
        if(map.once) await new Promise(done=>map.once('idle',done));
        else for(let i=0;i<5;i++) await frame();
        if(warm) {
            await store.warm([item.a],true);
            if(!reads) throw Error('No speculative read');
        }
        reads=0;
        const canvas=map.getCanvas?.()||host.querySelector('canvas');
        const gl=map.getCanvas && canvas.getContext('webgl2'), pixel=new Uint8Array(4);
        start=performance.now();
        let elapsed;
        function check(){
            const x=canvas.width>>1,y=canvas.height>>1;
            if(gl) gl.readPixels(x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
            else pixel.set(canvas.getContext('2d').getImageData(x,y,1,1).data);
            if(pixel[0]>200 && pixel[1]<60 && pixel[2]>200) elapsed??=performance.now()-start;
        }
        if(gl) map.on('render',check);
        map.jumpTo({center:[item.a.lng,item.a.lat],zoom:21});
        while(elapsed===undefined && performance.now()-start<10000) {
            await frame();
            if(!gl) check();
        }
        if(elapsed===undefined) throw Error('Missing garden pixel '+level+' '+pixel+' reads '+reads);
        samples.push({driver:gl?'MapLibre':'software',warm,reads,readMs:Math.round(readMs),delivery:Math.round(delivery),ms:Math.round(elapsed)});
        store.directory([],'one');
        if(await store.read(tile)) throw Error('Stale library tile after removal');
        engine.dispose();store.dispose();
    }
    return samples;
}
verify().then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1);});
