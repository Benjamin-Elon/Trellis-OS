// Offline navigation benchmark using the same host and compositor as the geographic fixtures.
const {app,BrowserWindow}=require('electron');
const path=require('node:path');
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.setPath('userData',process.env.TRELLIS_NAV_PROFILE);

async function navigate(level) {
    const host=document.getElementById('graph');
    host.style.cssText='width:800px;height:520px';
    const image=document.createElement('canvas');
    image.width=image.height=256;
    const ctx=image.getContext('2d');
    ctx.fillStyle='#ff00ff';ctx.fillRect(0,0,256,256);
    let bytes=await (await new Promise(done=>image.toBlob(done))).arrayBuffer();
    const item={a:{lat:38.89,lng:-77.035,bearing:0},cell:{geometry:{width:300,height:300}}};
    const frames=[],keys=new Set();
    let reads=0,first=0,previous=0,stop=false,removed=0,version=1,changes=[],updated=false;
    window.trellisMapStorage={request:async(method,p)=>{
        if(method==='tile'){
            if(p.vector)return null;
            reads++;keys.add(p.tile.join('/'));
            return bytes.slice(0);
        }
        return {packs:[{id:'fixture.mbtiles',size:8192,maxZoom:18}],bytes:8192,
            prefs:{aerialRadius:500},credits:version>1?['Protomaps']:[],version,changes};
    }};
    const start=performance.now();
    let engine;
    const store=TrellisMapStorage.create({},document.createDocumentFragment(),()=>[item],change=>engine?.refresh(change),()=>true);
    engine=await TrellisMap.create(host,store,()=>{},level);
    const map=engine.map;
    if(!level && !map.getCanvas) throw Error('MapLibre unavailable');
    if(!level) {
        const remove=map.removeSource.bind(map);
        map.removeSource=id=>{removed++;return remove(id);};
        map.on('render',()=>{
            if(first && version===1)return;
            const gl=map.getCanvas().getContext('webgl2'),pixel=new Uint8Array(4);
            gl.readPixels(gl.drawingBufferWidth>>1,gl.drawingBufferHeight>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
            if(!first && pixel[0]>230 && pixel[1]<25 && pixel[2]>230) first=performance.now()-start;
            if(pixel[0]<25 && pixel[1]>230 && pixel[2]<25) updated=true;
        });
    }
    const sample=t=>{
        if(stop)return;
        if(level && !first){
            const canvas=host.querySelector('canvas');
            const pixel=canvas.getContext('2d').getImageData(400,260,1,1).data;
            if(pixel[0]>230 && pixel[1]<25 && pixel[2]>230) first=performance.now()-start;
        }
        if(previous && first)frames.push(t-previous);
        previous=t;requestAnimationFrame(sample);
    };
    const sleep=ms=>new Promise(done=>setTimeout(done,ms));
    const move=(dx,zoom)=>map.jumpTo({center:[item.a.lng+dx,item.a.lat],zoom,bearing:17});
    engine.setMode('Aerial');move(0,17);requestAnimationFrame(sample);
    while(!first && performance.now()-start<15000)await sleep(50);
    if(!first)throw Error('No detail rendered, reads='+reads);
    for(let cycle=0;cycle<2;cycle++){
        for(const [dx,z] of [[.001,17],[.002,17],[.001,16],[0,17]]){
            move(dx,z);await sleep(260);
        }
        engine.setMode('Map');await sleep(100);engine.setMode('Aerial');await sleep(350);
    }
    stop=true;
    frames.sort((a,b)=>a-b);
    const result={renderer:level?'software':'MapLibre',firstMs:Math.round(first),reads,repeated:reads-keys.size,
        p95Ms:Math.round(frames[Math.floor(frames.length*.95)]),removed};
    // A real status delta should repaint one existing raster tile and preserve both sources.
    ctx.fillStyle='#00ff00';ctx.fillRect(0,0,256,256);
    bytes=await (await new Promise(done=>image.toBlob(done))).arrayBuffer();
    const n=2**18,xyz=[18,Math.floor((item.a.lng+180)/360*n),
        Math.floor((1-Math.asinh(Math.tan(item.a.lat*Math.PI/180))/Math.PI)/2*n)];
    changes=[{kind:'aerial',xyz}];version++;
    window.dispatchEvent(new CustomEvent('trellisOfflineMapsChanged'));
    for(let i=0;i<100 && !updated;i++) {
        await sleep(40);
        if(level){
            const pixel=host.querySelector('canvas').getContext('2d').getImageData(400,260,1,1).data;
            updated=pixel[0]<25 && pixel[1]>230 && pixel[2]<25;
        }
    }
    if(!updated || removed || reads-result.reads!==1)
        throw Error(JSON.stringify({level,updated,removed,extraReads:reads-result.reads}));
    if(!level) {
        const streets=map.getSource('streets');
        engine.setMode('Map');engine.setMode('Aerial');
        if(!streets || streets!==map.getSource('streets')) throw Error('Street source changed on mode switch');
    }
    store.dispose();engine.dispose();
    return result;
}
app.whenReady().then(async()=>{
    const w=new BrowserWindow({show:false,webPreferences:{offscreen:true,backgroundThrottling:false}});
    w.webContents.on('paint',()=>{});
    w.webContents.setFrameRate(60);
    for(const level of [0,2]){
        await w.loadFile(path.join(__dirname,'geographic-host.html'));
        const stats=await w.webContents.executeJavaScript('('+navigate.toString()+')('+level+')');
        const proc=app.getAppMetrics().find(p=>p.pid===w.webContents.getOSProcessId());
        console.log('NAV',JSON.stringify({...stats,peakMiB:Math.round(proc.memory.peakWorkingSetSize/1024)}));
    }
    w.destroy();app.quit();
}).catch(e=>{console.error(e);app.exit(1);});
