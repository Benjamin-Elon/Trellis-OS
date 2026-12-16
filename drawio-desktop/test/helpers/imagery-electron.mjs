// Dedicated smoke-test entry point for a disposable Electron build. Never loaded by the app.
import {app,BrowserWindow,session} from 'electron';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createMapManager} from '../../src/main/trellis-map-manager.js';
import {mapTransport} from '../../src/main/trellis-map-network.js';
import {decodeTile} from '../../src/main/trellis-imagery.js';

const dir=path.resolve(process.env.TRELLIS_IMAGERY_TEST||'');
assert.equal(path.dirname(dir),path.resolve(os.tmpdir()));
assert.match(path.basename(dir),/^trellis-imagery-/);
app.setPath('userData',dir);
app.disableHardwareAcceleration();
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
    const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true}});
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
verify().then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1);});
