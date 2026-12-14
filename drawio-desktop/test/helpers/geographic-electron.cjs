// NEW: Hidden Electron integration using the shipped mxGraph, map worker and local tiles.
const {app,BrowserWindow}=require('electron');
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs');
const web=path.resolve(__dirname,'../../drawio/src/main/webapp');
app.setPath('userData',fs.mkdtempSync(path.join(require('node:os').tmpdir(),'trellis-globe-')));
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
const timeout=setTimeout(()=>app.exit(2),90000);
app.whenReady().then(async()=>{
    const win=new BrowserWindow({show:false,width:1100,height:780,webPreferences:{backgroundThrottling:false}});
    const run=code=>win.webContents.executeJavaScript('try {\n'+code+'\n} catch(error){console.error(error.stack);throw error;}');
    const errors=[];
    win.webContents.on('console-message',d=>{
        if(d.level!=='info') console.error(d.level,d.message.slice(0,240));
        if(d.level==='error' && !d.message.includes('favicon')) errors.push(d.message.slice(0,220));
    });
    await win.loadFile(path.resolve(__dirname,'geographic-host.html'));
    await run('window.mxLoadResources=false;window.mxLoadStylesheets=false;');
    await run(fs.readFileSync(path.join(web,'mxgraph/mxClient.js'),'utf8'));
    await run(`
        window.g=new mxGraph(document.getElementById('graph'));
        g.isSpecialColor=()=>-1;
        window.addGarden=(id,x,y,bearing,lon)=>{
            const v=mxUtils.createXmlDocument().createElement('object');
            v.setAttribute('garden_module','1');v.setAttribute('label',id);
            v.setAttribute(TrellisSpatial.key,JSON.stringify({v:1,lng:lon,lat:48.2,bearing}));
            return g.insertVertex(g.getDefaultParent(),id,v,x,y,300,200);
        };
        window.first=addGarden('First',60,85,27,2.31);
        window.second=addGarden('Second',450,320,-38,2.31006);
        g.setSelectionCell(first);g.view.scaleAndTranslate(.9,12,14);
        const model2=new mxGraphModel(),v2=first.value.cloneNode(true);
        v2.setAttribute(TrellisSpatial.key,JSON.stringify({v:1,lng:2.31012,lat:48.2001,bearing:16}));
        window.third=new mxCell(v2,new mxGeometry(100,130,250,350),'');
        third.setVertex(true);third.setId('third');
        model2.add(model2.getRoot().children[0],third);
        window.pages=[{id:'a',root:g.model.getRoot()},{id:'b',root:model2.getRoot()}];
        g.__trellisUsers={isEnabled:()=>false,getDiagramKey:()=>'demo'};
        const state={};window.TrellisPreferences={install:()=>({subscribe:()=>()=>{},bucket:()=>({
            assertOwner(){if(window.staleCamera)throw Error('Document changed');}, // NEW
            read:(k,f)=>state[k]??f,patch:v=>{if(v.view)window.lastCamera=v.view;Object.assign(state,v);}})})}; // CHANGE
        window.ui={editor:{graph:g},pages,currentPage:pages[0],selectPage(page){ui.currentPage=page;g.model.setRoot(page.root);},handleError:e=>console.error(e.stack)};
        window.earthTiles=0;
        const open=XMLHttpRequest.prototype.open;
        XMLHttpRequest.prototype.open=function(method,url){
            if(String(url).endsWith('.webp'))this.addEventListener('load',()=>{if(this.response?.byteLength)earthTiles++});
            return open.apply(this,arguments);
        };
        window.adapter=TrellisMap.create;TrellisMap.create=async(...args)=>{
            const engine=await adapter(...args);window.map=engine.map;map.on('error',e=>console.error(String(e.error)));
            return engine;
        };
        window.controller=TrellisGeographic.install(ui);
        controller.mount(document.getElementById('menu'));
        window.pick=name=>Array.from(document.querySelectorAll('#menu button')).find(b=>b.textContent===name).click();
        void 0;
    `);
    await run("pick('Map')");
    const wait=async expr=>{
        for(let i=0;i<180;i++) { if (await run(expr)) return; if (errors.length) break; await new Promise(resolve=>setTimeout(resolve,130)); }
        throw Error(expr+' '+errors.join(' | ')+' '+await run('JSON.stringify([window.map?.getZoom(),controller?.active(),controller?.editing()?.id])'));
    };
    await wait('window.map && map.loaded() && controller.editing()===first');
    assert.equal(await run('getComputedStyle(g.container).backgroundColor'),'rgba(0, 0, 0, 0)');
    console.log('Ready, testing zoom');
    await run('map.panBy([31,-17],{duration:0});map.zoomTo(map.getZoom()+.35,{duration:0});void 0');
    await wait('Math.abs(g.view.scale-Math.pow(2,.35))<.001');
    await run('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
    const delta=await run('(()=>{const p=map.project([2.31,48.2]),r=g.view.getState(first);return Math.hypot(p.x-r.getCenterX()+g.container.scrollLeft,p.y-r.getCenterY()+g.container.scrollTop)})()');
    assert.ok(delta<1,'pan / zoom alignment '+delta);
    await run('window.priorCamera=window.lastCamera;window.staleCamera=true;g.zoomTo(1.5);void 0'); // CHANGE: stale personal data must not break native toolbar zoom.
    await wait('Math.abs(g.view.scale-1.5)<.001 && Math.abs(TrellisSpatial.scale(48.2,map.getZoom())-1.5)<.001');
    assert.ok(await run('window.staleCamera=false;!!window.priorCamera && window.lastCamera===window.priorCamera')); // NEW
    console.log('Testing bearings');
    for (const [cell,lon] of [['first',2.31],['second',2.31006]]) {
        await run('controller.focusCell('+cell+')');
        await wait('controller.editing()==='+cell);
        await run('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
        const distance=await run(`(()=>{const p=map.project([${lon},48.2]),r=g.view.getState(${cell});return Math.hypot(r.getCenterX()-g.container.scrollLeft-p.x,r.getCenterY()-g.container.scrollTop-p.y)})()`);
        console.log(cell,distance,await run('[map.getBearing(),map.getZoom(),g.view.scale,g.container.scrollLeft,g.container.scrollTop]'));
        assert.ok(distance<1,'alignment '+distance);
    }
    assert.equal(await run('g.isCellSelectable(first)'),false);
    await run("controller.focusCell(third)");
    await wait('ui.currentPage===pages[1] && controller.editing()===third');
    await run("controller.focusCell(second)");
    await wait('ui.currentPage===pages[0] && controller.editing()===second');
    console.log('PASS cross-page focus');
    console.log('Testing shared view');
    const before=await run('JSON.stringify([map.getCenter(),map.getZoom()])');
    await run("pick('Aerial')");
    assert.equal(await run('JSON.stringify([map.getCenter(),map.getZoom()])'),before);
    await run("map.jumpTo({zoom:1,center:[2,48]});void 0");
    await wait('map.loaded() && !controller.editing() && !!document.querySelector(".trellis-map-pin")');
    await wait('earthTiles>0 && map.isSourceLoaded("earth")');
    console.log('Globe',await run('JSON.stringify(map.getProjection().type)'),await run('earthTiles'));
    // NEW: a project on the hidden hemisphere must neither label nor aggregate into a visible pin.
    await run('map.jumpTo({zoom:1,center:[-177.69,-48.2]});void 0');
    await wait('!document.querySelector(".trellis-map-pin")');
    await run('map.jumpTo({zoom:2,center:[179.99,82]});void 0');
    await wait('Number.isFinite(map.getCenter().lat) && map.loaded()');
    await run('controller.focusCell(first)');
    await wait('controller.editing()===first');
    await run(`
        window.undo=new mxUndoManager();
        g.model.addListener(mxEvent.UNDO,(_,evt)=>undo.undoableEditHappened(evt.getProperty("edit")));
        document.querySelector(".trellis-map-explore details .trellis-map-row button:last-child").click();
        window.climateRequests=0;window.trellisCityData={climate:async()=>{window.climateRequests++;throw Error('Offline');}}; // NEW: pin edits and undo remain available offline.
        const input=document.querySelector(".trellis-map-explore form input[type=number]");
        input.value=48.3;
        input.dispatchEvent(new Event('change'));
    `);
    assert.equal(await run('window.climateRequests'),0); // NEW
    await run('document.querySelector(".trellis-climate-consent").click()');
    await wait('document.querySelector(".trellis-climate-info").textContent.includes("unavailable")');
    await run(`
        document.querySelector(".trellis-climate-info + button + button").click();
        document.querySelector(".trellis-map-explore form").requestSubmit();
    `);
    await wait('JSON.parse(first.getAttribute(TrellisSpatial.key)).lat===48.3');
    await run('undo.undo()');await wait('JSON.parse(first.getAttribute(TrellisSpatial.key)).lat===48.2');
    await run("pick('Diagram')");
    assert.deepEqual(await run('[g.view.scale,g.view.translate.x,g.view.translate.y,first.geometry.x,second.geometry.x]'),[.9,12,14,60,450]);
    assert.deepEqual(errors,[]);
    console.log('PASS geographic desktop round trip');
    await run("pick('Map')");
    await wait('controller.editing()===first && map.loaded()');
    await run('window.originalMap=map;map.fire("webglcontextlost");void 0');
    await wait('map!==originalMap && map.loaded() && controller.editing()===first');
    assert.equal(await run('map.getProjection().type'),'mercator');
    await run("pick('Diagram')");
    console.log('PASS graphics loss recovery');
    await run("maplibregl.Map=class{constructor(){throw Error('No WebGL')}};pick('Map');void 0");
    await wait('controller.editing()===first && document.querySelector(".trellis-map-notice").textContent.includes("Flat map")');
    await run("g.__trellisUsers.isEnabled=()=>true;g.__trellisUsers.getCurrentUser=()=>null;window.dispatchEvent(new CustomEvent('trellisUsersSessionChanged'));void 0");
    await wait('!controller.editing() && controller.currentGardens().length===0 && !document.querySelector(".trellis-map-pin")');
    await run("pick('Diagram')");
    console.log('PASS software fallback and permission revocation');
    const {mapStorage}=await import('../../src/main/trellis-map-storage.js');
    const base=app.getPath('userData'), source=path.join(base,'small.mbtiles');
    const Database=require('better-sqlite3'),db=new Database(source);
    db.exec("CREATE TABLE metadata(name TEXT, value TEXT); INSERT INTO metadata VALUES('format','png'),('maxzoom','10'); CREATE TABLE tiles(zoom_level INTEGER,tile_column INTEGER,tile_row INTEGER,tile_data BLOB)");
    const png=fs.readFileSync(path.join(web,'maps/empty.png'));
    db.prepare('INSERT INTO tiles VALUES(10,23,1000,?)').run(png);db.close();
    const ctx={base,scope:'demo',current:()=>true,choose:async()=>({filePaths:[source]})};
    await mapStorage(ctx,'import');
    const {packs}=await mapStorage(ctx,'list');
    assert.equal(packs.length,1);
    const tile=await mapStorage(ctx,'tile',{id:packs[0].id,tile:[10,23,23]});
    assert.deepEqual(tile,png);console.log('PASS raster MBTiles and TMS row order');
    // A real single-tile v3 archive exercises varint directories and short range reads.
    const header=Buffer.alloc(127);
    header.write('PMTiles'); header[7]=3;
    for (const [offset,n] of [[8,127],[16,5],[24,132],[32,2],[40,134],[56,134],[64,png.length],[72,1],[80,1],[88,1]])
        header.writeBigUInt64LE(BigInt(n),offset);
    header.set([1,1,1,2,0,0],96);
    const pm=path.join(base,'sample.pmtiles');
    fs.writeFileSync(pm,Buffer.concat([header,Buffer.from([1,0,1,png.length,1]),Buffer.from('{}'),png]));
    await mapStorage({...ctx,choose:async()=>({filePaths:[pm]})},'import');
    const entry=(await mapStorage(ctx,'list')).packs.find(p=>p.id.endsWith('.pmtiles'));
    const data=await mapStorage(ctx,'range',{id:entry.id,offset:0,length:16384});
    const bytes=await run(`(async()=>{
        const raw=Uint8Array.from(${JSON.stringify(Array.from(data))});
        const store=new pmtiles.PMTiles({getKey:()=>'sample',getBytes:async(offset,length)=>({data:raw.slice(offset,offset+length).buffer})});
        const image=await store.getZxy(0,0,0);return Array.from(new Uint8Array(image.data));
    })()`);
    assert.deepEqual(Buffer.from(bytes),png);
    console.log('PASS raster PMTiles range reader');win.destroy();
}).then(()=>{clearTimeout(timeout);app.exit(0);},e=>{console.error(e);app.exit(1);});
