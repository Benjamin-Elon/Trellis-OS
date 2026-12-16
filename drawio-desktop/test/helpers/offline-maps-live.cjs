// Opt-in live integration. Uses only a disposable project using public locations.
const {app,BrowserWindow,net,session}=require('electron');
const assert=require('node:assert/strict');
const path=require('node:path'),os=require('node:os'),fs=require('node:fs');
const base=fs.mkdtempSync(path.join(os.tmpdir(),'trellis-live-maps-'));
app.setPath('userData',base);
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const timeout=setTimeout(()=>app.exit(2),120000);
app.whenReady().then(async()=>{
    const {mapAccess,createMapManager}=await import('../../src/main/trellis-map-manager.js');
    const {mapNetwork}=await import('../../src/main/trellis-map-network.js');
    const {inspectDiagram}=await import('../../src/main/trellis-share-protocol.js');
    const imagery=process.env.TRELLIS_LIVE_AERIAL==='1';
    const point=imagery?{v:1,lat:20.569,lng:-100.365,bearing:0}:{v:1,lat:48.8584,lng:2.2945,bearing:0};
    const file=path.join(base,'demo.drawio');
    fs.writeFileSync(file,`<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_diagram_id="demo"><mxCell parent="0"/></object>
        <object id="garden" garden_module="1" trellis_geographic_anchor='${JSON.stringify(point)}'><mxCell vertex="1" parent="1"><mxGeometry width="300" height="400" as="geometry"/></mxCell></object></root></mxGraphModel>`);
    const access=mapAccess(inspectDiagram(fs.readFileSync(file,'utf8')),'demo');
    let current=true;
    const ctx={base,identity:'demo',access:async()=>access,current:()=>current};
    const online=()=>net.isOnline();
    const manager=createMapManager({online,networkCost:mapNetwork(online),fetchMap:async(url,opts)=>{
        try {
            const response=await net.fetch(url,opts);
            if(response.status>=400) console.log(new URL(url).hostname,response.status);
            return response;
        } catch(e) {console.error(e.message);throw e;}
    }});
    await manager.request(ctx,'resume',{network:'unknown'});
    let state=await manager.request(ctx,'status');
    assert.equal(state.network,'unmetered');
    for(let i=0;state.active && i<300;i++){
        await wait(250);state=await manager.request(ctx,'status');
    }
    console.log('Online result',state.status,state.layers);
    assert.ok(state.layers.streets.complete>0);
    current=false;manager.cancelExpired();
    session.defaultSession.enableNetworkEmulation({offline:true});
    const offline=createMapManager({online:()=>false,fetchMap:()=>assert.fail('Network request offline')});
    const request=(method,input)=>offline.request({...ctx,current:()=>true},method,input);
    const data=await request('list');
    assert.equal(data.network,'offline');
    const tiles={};
    for(const xyz of globalThis.TrellisSpatial.regional(access.gardens[0],data.prefs).streets){
        const bytes=await request('tile',{tile:xyz,vector:true});
        if(bytes) tiles[xyz.join('/')]=bytes.toString('base64');
    }
    const images={};
    if(imagery) {
        for(const xyz of globalThis.TrellisSpatial.regional(access.gardens[0],data.prefs).aerial){
            const bytes=await request('tile',{tile:xyz});
            if(bytes) images[xyz.join('/')]=bytes.toString('base64');
        }
        assert.ok(Object.keys(images).length);
    }
    const win=new BrowserWindow({show:false,width:800,height:640,webPreferences:{backgroundThrottling:false}});
    await win.loadFile(path.join(__dirname,'geographic-host.html'));
    const result=await win.webContents.executeJavaScript(`(async()=>{
        const data=${JSON.stringify(data)}, tiles=${JSON.stringify(tiles)};
        const item=${JSON.stringify(access.gardens[0])},images=${JSON.stringify(images)};
        window.trellisMapStorage={request:async(method,input)=>{
            if(method==='list') return data;
            const base64=(input.vector?tiles:images)[input.tile.join('/')];
            return base64?Uint8Array.from(atob(base64),c=>c.charCodeAt(0)):null;
        }};
        const storage=TrellisMapStorage.create({},document.getElementById('menu'),()=>[item],()=>{},()=>true);
        const engine=await TrellisMap.create(document.getElementById('graph'),storage,()=>{},1);
        const map=engine.map;
        map.jumpTo({center:[item.a.lng,item.a.lat],zoom:15.2});
        engine.setMode('Map');
        await new Promise(resolve=>map.once('idle',resolve));
        const count=map.queryRenderedFeatures({layers:['local-roads','local-transportation']}).length;
        if(Object.keys(images).length) {
            const tile=Object.keys(images).at(-1).split('/').map(Number);
            if(!await storage.read(tile)) throw Error('Offline image missing');
        }
        storage.dispose();engine.dispose();
        return count;
    })()`);
    console.log('Rendered offline street features',result);
    assert.ok(result>0);
    win.destroy();
    clearTimeout(timeout);app.exit(0);
}).catch(error=>{console.error(error);app.exit(1);});
