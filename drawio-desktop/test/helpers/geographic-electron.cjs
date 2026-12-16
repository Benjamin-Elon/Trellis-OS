// NEW: Hidden Electron integration using the shipped mxGraph, map worker and local tiles.
const {app,BrowserWindow}=require('electron');
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs');
const web=path.resolve(__dirname,'../../drawio/src/main/webapp');
app.setPath('userData',fs.mkdtempSync(path.join(require('node:os').tmpdir(),'trellis-globe-')));
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
const timeout=setTimeout(()=>app.exit(2),180000);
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
        window.trellisGardenCommunities={list:async()=>({communities:[{id:'local',name:'Local growers',
            gardens:[{diagramId:'demo',joined:true,name:'Demo'}]}]})};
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
    // Use Chromium touch delivery to exercise implicit pointer capture and native TouchEvents.
    const debug=win.webContents.debugger;
    debug.attach('1.3');
    const touch=(type,...pairs)=>debug.sendCommand('Input.dispatchTouchEvent',{
        type,touchPoints:pairs.map(([x,y],id)=>({x,y,id:id+1}))
    });
    const settle=()=>run('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
    await debug.sendCommand('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
    if (process.argv.includes('--garden-navigation')) {
        const selection=()=>run(`(()=>{
            const visible=n=>n.checkVisibility({visibilityProperty:true,opacityProperty:true});
            return {
                cells:g.getSelectionCells().map(c=>c.id),
                borders:[...g.view.getOverlayPane().querySelectorAll('[stroke-dasharray]')].filter(visible).length,
                shapes:[...g.view.getDrawPane().querySelectorAll('rect')].some(visible)
            };
        })()`);
        const selectedFirst={cells:['First'],borders:1,shapes:true};
        async function checkBrowse() {
            await wait("controller.active() && !controller.editing() && g.container.classList.contains('trellis-map-browse') && !!document.querySelector('.trellis-map-pin')");
            await settle();
            assert.deepEqual(await selection(),{cells:[],borders:0,shapes:false});
        }
        for (const renderer of ['MapLibre','software']) {
            await run(`
                pick('Diagram');
                g.setSelectionCell(first);
                g.view.scaleAndTranslate(2,65,-7.5);
                g.container.scrollLeft=g.container.scrollTop=0;
                window.previousMap=map;
                window.firstCoord=JSON.parse(first.getAttribute(TrellisSpatial.key));
                void 0;
            `);
            if (renderer==='software') await run("maplibregl.Map=class{constructor(){throw Error('No WebGL')}};void 0");
            await touch('touchStart',[450,425],[650,425]);
            await touch('touchMove',[475,425],[625,425]);
            await settle();
            assert.equal(await run('controller.active()'),false);
            const beforeZoom=await run('[g.view.getState(first).getCenterX()-g.container.scrollLeft,g.view.getState(first).getCenterY()-g.container.scrollTop,g.container.clientWidth,g.container.clientHeight]');
            await touch('touchEnd');
            await wait('map!==previousMap && controller.active() && controller.editing()===first');
            assert.equal(await run('!!map.panBy'),renderer==='MapLibre');
            assert.ok(await run('Math.abs(TrellisSpatial.scale(48.2,map.getZoom())-1.5)<.01'));
            const afterZoom=await run('(()=>{const p=map.project([firstCoord.lng,firstCoord.lat]);return [p.x,p.y,g.container.clientWidth,g.container.clientHeight]})()');
            assert.ok(Math.hypot(afterZoom[0]-beforeZoom[0],afterZoom[1]-beforeZoom[1])<1,JSON.stringify({beforeZoom,afterZoom}));
            await run("document.querySelector('.trellis-map-tools [aria-label=\"Zoom in\"]').click()");
            await wait('!controller.active() && g.getSelectionCell()===first');
            assert.ok(await run('Math.abs(g.view.scale-3)<.01'));
            assert.ok(Math.abs(await run('g.view.getState(first).getCenterX()-g.container.scrollLeft')-(2*afterZoom[0]-afterZoom[2]/2))<1);
            await run("pick('Aerial')");
            await wait('controller.editing()===first');
            await run(`
                window.trellisCityData={climate:async()=>{throw Error('Offline')}};
                document.querySelector(".trellis-map-explore details .trellis-map-row button:last-child").click();
                window.pin=document.querySelector("button.trellis-location-pin");
                window.cameraBefore=[map.getZoom(),map.getCenter().lng,map.getCenter().lat];
                window.startLng=JSON.parse(first.getAttribute(TrellisSpatial.key)).lng;
            `);
            await settle();
            const xy=await run('(()=>{const r=pin.getBoundingClientRect();return [r.left+15,r.top+12]})()');
            await touch('touchStart',xy);
            await touch('touchMove',[xy[0]+68,xy[1]]);
            await touch('touchEnd');
            await wait('document.querySelector(".trellis-map-explore form").textContent.includes("Not saved")');
            assert.ok(await run('JSON.parse(first.getAttribute(TrellisSpatial.key)).lng===startLng'));
            await run("document.querySelector('.trellis-climate-info + button + button').click()");
            await wait('document.querySelector(".trellis-map-explore form").textContent.includes("Saved")');
            assert.ok(await run('JSON.parse(first.getAttribute(TrellisSpatial.key)).lng!==startLng'));
            assert.ok(await run('JSON.stringify(cameraBefore)===JSON.stringify([map.getZoom(),map.getCenter().lng,map.getCenter().lat])'));
            await run("Array.from(document.querySelectorAll('.trellis-location-actions button')).find(b=>b.textContent==='Done').click()");
            assert.equal(await run("!!document.querySelector('.trellis-map-explore form')"),false);
            console.log('PASS pinch, automatic zoom, pin drag and save with '+renderer);
            // Open a saved overview directly from Diagram, bypassing the editable garden tier.
            await run("map.jumpTo({zoom:11});void 0");
            await checkBrowse();
            await run("pick('Diagram');g.setSelectionCell(first);g.view.scaleAndTranslate(.16,3200,1600);void 0");
            assert.deepEqual(await selection(),selectedFirst);
            for (const mode of ['Map','Aerial']) {
                await run(`pick('${mode}')`);
                await checkBrowse();
                await run("map.jumpTo({center:[2.32,48.21],zoom:12});void 0");
                await checkBrowse();
                await run("pick('Diagram')");
                assert.deepEqual(await selection(),selectedFirst);
                assert.deepEqual(await run('[g.view.scale,g.view.translate.x,g.view.translate.y]'),[.16,3200,1600]);
            }
            await run("pick('Map')");
            await checkBrowse();
            await run("pick('Aerial');map.jumpTo({center:[2.31,48.2],zoom:11});void 0");
            await checkBrowse();
            // Pinch directly into the overview, below the garden editing threshold.
            await run("pick('Diagram');g.view.scaleAndTranslate(.05,10790,6915);void 0");
            await touch('touchStart',[450,425],[650,425]);
            await touch('touchMove',[475,425],[625,425]);
            await settle();
            await touch('touchEnd');
            await checkBrowse();
            await run('controller.focusCell(third)');
            await wait("controller.editing()===third && ui.currentPage===pages[1] && getComputedStyle(g.container).opacity==='1'");
            assert.deepEqual(await selection(),{...selectedFirst,cells:['third']});
            await run('map.jumpTo({zoom:11});void 0');
            await checkBrowse();
            await run('controller.focusCell(first)');
            await wait("controller.editing()===first && ui.currentPage===pages[0] && getComputedStyle(g.container).opacity==='1'");
            assert.deepEqual(await selection(),selectedFirst);
        }
        assert.deepEqual(errors,[]);
        debug.detach();win.destroy();return;
    }
    await run(`
        window.panAnchor=map.unproject([550,355]);
        window.oldZoom=map.getZoom();
        window.beforeDrag=first.geometry.clone();void 0;
    `);
    await touch('touchStart',[500,425],[600,425]);
    await touch('touchMove',[525,445],[625,445]);
    await settle();
    const pan=await run('[map.getZoom()-oldZoom,map.project(panAnchor).x,map.project(panAnchor).y]');
    assert.ok(Math.abs(pan[0])<1e-6 && Math.hypot(pan[1]-575,pan[2]-375)<1,'touch pan '+pan);
    await touch('touchMove',[485,455],[685,455]);
    await settle();
    const pinch=await run('[map.getZoom()-oldZoom,map.project(panAnchor).x,map.project(panAnchor).y]');
    assert.ok(Math.abs(pinch[0]-1)<.001 && Math.hypot(pinch[1]-585,pinch[2]-385)<1,'moving pinch '+pinch);
    await touch('touchEnd');
    assert.ok(await run('!g.isMouseDown && first.geometry.equals(beforeDrag)'));
    await run('controller.focusCell(first)');
    await settle();
    // Keep the same fingers down while the garden moves outside and back inside the editor.
    await touch('touchStart',[300,425],[340,425]);
    await touch('touchMove',[1050,425],[1090,425]);
    await wait('!controller.editing()');
    await touch('touchMove',[300,425],[340,425]);
    await wait('controller.editing()===first');
    await touch('touchEnd');
    assert.ok(await run("Math.abs(map.getZoom()-oldZoom)<.001 && map.project(panAnchor).dist({x:550,y:355})<1"));
    console.log('PASS two-finger pan, moving pinch and continuous browse/edit transitions');
    console.log('Ready, testing zoom');
    await run(`
        window.scrollAt=(target,ctrlKey=false,offset=8,deltaX=0,deltaY=-100)=>{
            const r=target.getBoundingClientRect();
            const event=new WheelEvent('wheel',{bubbles:true,cancelable:true,ctrlKey,
                clientX:r.left+offset,clientY:r.top+r.height/2,deltaX,deltaY});
            target.dispatchEvent(event);
            return event.defaultPrevented;
        };
        void 0;
    `);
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
    // Bring a neighbouring garden into view while the active garden is editable.
    await run("map.jumpTo({center:[2.31003,48.2],zoom:TrellisSpatial.zoom(48.2,.9)});void 0");
    await wait("controller.editing()===second && !!document.querySelector('.trellis-map-pin[data-kind=garden]:not([inert])')");
    assert.ok(await run(`(() => {
        const garden=document.querySelector('.trellis-map-pin[data-kind=garden]:not([inert])');
        const r=garden.getBoundingClientRect(),box=g.container.getBoundingClientRect();
        const x=r.left+8-box.left,y=r.top+r.height/2-box.top;
        window.anchor={x,y,coord:map.unproject([x,y]),zoom:map.getZoom()};
        const panned=scrollAt(garden,false,8,19,-23);
        const p=map.project(anchor.coord);
        if(!panned || map.getZoom()!==anchor.zoom || Math.hypot(p.x-x+19,p.y-y-23)>1) return false;
        anchor.coord=map.unproject([x,y]);
        return scrollAt(garden,true);
    })()`));
    await wait("!map.isMoving() && map.getZoom()>anchor.zoom");
    assert.ok(await run("Math.abs(map.getZoom()-anchor.zoom-.5)<.001 && map.project(anchor.coord).dist(anchor)<1"));
    assert.ok(await run(`(() => {
        const r=g.container.getBoundingClientRect();
        const handled=!g.container.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,
            clientX:r.left+anchor.x,clientY:r.top+anchor.y,ctrlKey:true,deltaY:100}));
        return handled && Math.abs(map.getZoom()-anchor.zoom)<.001 && map.project(anchor.coord).dist(anchor)<1;
    })()`),'reversing Ctrl+scroll restores zoom and pointer anchor');
    console.log('Testing shared view');
    const before=await run('JSON.stringify([map.getCenter(),map.getZoom()])');
    await run("pick('Aerial')");
    assert.equal(await run('JSON.stringify([map.getCenter(),map.getZoom()])'),before);
    await run("map.jumpTo({zoom:1,center:[2,48]});void 0");
    await wait('map.loaded() && !controller.editing() && !!document.querySelector(".trellis-map-pin")');
    await wait('earthTiles>0 && map.isSourceLoaded("earth")');
    console.log('Globe',await run('JSON.stringify(map.getProjection().type)'),await run('earthTiles'));
    await run(`
        window.projectPin=()=>document.querySelector('.trellis-map-pin[data-kind=project]');
        window.details=()=>document.querySelector('.trellis-map-project');
        window.marker=kind=>document.querySelector('.trellis-map-pin[data-kind='+kind+']:not([inert])');
        window.enterPin=b=>{b.click();details().querySelector('.trellis-map-project-zoom').click();};void 0;
    `);
    await wait("marker('country')?.textContent.includes('France')");
    for (const [from,to] of [['country','region'],['region','city'],['city','community'],['community','project']]) {
        assert.equal(await run("marker('"+from+"').querySelector('.trellis-pin-count').textContent"),'1');
        await run("enterPin(marker('"+from+"'))");
        await wait("!!marker('"+to+"') && !map.isMoving()");
        if (to==='city') {
            await run("pick('Map');pick('Aerial')");
            await wait("!!marker('city') && map.loaded()");
        }
    }
    await run(`
        map.jumpTo({center:[2.31006,48.2]});
        window.pin=projectPin();
        pin.dispatchEvent(new PointerEvent('pointerenter',{pointerType:'mouse'}));
    `);
    await wait("pin.getAttribute('aria-expanded')==='true' && getComputedStyle(details()).opacity==='1'");
    assert.equal(await run("details().textContent.includes('3 gardens') && !pin.title"),true);
    assert.deepEqual(await run(`[scrollAt(details()),scrollAt(document.querySelector('.trellis-map-explore'))]`),[false,false]);
    await run(`
        window.startZoom=map.getZoom();
        window.savedCentre=map.getCenter();
    `);
    assert.ok(await run("scrollAt(map.getCanvas(),false,400,18,0) && map.getZoom()===startZoom && map.getCenter().lng!==savedCentre.lng"));
    assert.ok(await run("scrollAt(map.getCanvas(),true,400)"));
    await wait("Math.abs(map.getZoom()-startZoom-.5)<.001 && !map.isMoving()");
    for (const offset of [8,32]) {
        assert.ok(await run(`(() => {
            const zoom=map.getZoom();
            return scrollAt(pin,true,${offset}) && Math.abs(map.getZoom()-zoom-.5)<.001;
        })()`));
    }
    await run(`
        pin.click();
        pin.dispatchEvent(new PointerEvent('pointerleave'));
        map.panBy([20,15],{duration:250});void 0;
    `);
    await wait('!map.isMoving()');
    assert.equal(await run("pin===projectPin() && !details().inert"),true);
    assert.equal(await run(`(()=>{
        const a=pin.getBoundingClientRect(),b=details().getBoundingClientRect();
        const rect=g.container.getBoundingClientRect();
        const left=Math.max(rect.left+8,Math.min(a.left,rect.right-b.width-8));
        const top=a.bottom+b.height+16<=rect.bottom?a.bottom+8:a.top-8-b.height;
        return Math.abs(left-b.left)<2 && Math.abs(top-b.top)<2;
    })()`),true);
    await run("details().querySelector('.trellis-map-project-zoom').click()");
    await wait('!controller.editing() && !projectPin() && !map.isMoving() && document.querySelectorAll(".trellis-map-pin[data-kind=garden]").length===3');
    assert.equal(await run("!!marker('garden').querySelector('.trellis-pin-count')"),false);
    await run("enterPin([...document.querySelectorAll('[data-kind=garden]')].find(b=>b.node?.name==='Second'))");
    await wait('controller.editing()===second && !projectPin() && !map.isMoving()');
    assert.ok(await run('Math.abs(g.view.scale-1)<.001 && Math.abs(map.getBearing()+38)<.001'));
    console.log('PASS country through garden popovers, pan and zoom to selected garden');
    // Two groups and three independent projects share a city and the exact same anchor.
    await run(`
        window.originalDirectory=trellisGardenCommunities;
        window.trellisGardenLibrary={list:async({scope})=>({gardens:scope==='map'?[1,2,3].map(i=>({
            diagramId:'independent-'+i,name:'Farm '+i,available:true,
            mapGardens:[{name:'Bed '+i,lng:2.31,lat:48.2}]
        })):[]})};
        window.trellisGardenCommunities={list:async()=>({communities:[...(await originalDirectory.list()).communities,
            {id:'remote',name:'Neighbors',gardens:[{diagramId:'shared',name:'Shared orchard',
                mapPreviews:[{lng:2.31,lat:48.2,visibility:'exact'}]}]}]})};
        window.dispatchEvent(new Event('online'));
        map.jumpTo({zoom:8,center:[2.31,48.2]});void 0;
    `);
    await wait("marker('city')?.querySelector('.trellis-pin-count').textContent==='5'");
    await run("marker('city').click()");
    assert.ok(await run("details().textContent.includes('2 communities · 3 independent projects')"));
    await run("details().querySelector('.trellis-map-project-zoom').click()");
    await wait("!map.isMoving() && document.querySelectorAll('.trellis-map-pin').length===5 && !!marker('community')");
    assert.ok(await run(`(()=>{
        const pins=[...document.querySelectorAll('.trellis-map-pin')];
        return pins.filter(b=>b.dataset.kind==='project').length===3 &&
            new Set(pins.map(b=>b.querySelector('path').getAttribute('d'))).size===2 &&
            new Set(pins.map(b=>b.style.left+','+b.style.top)).size===5 &&
            document.querySelectorAll('.trellis-pin-line').length===4;
    })()`));
    await run("enterPin(marker('project'))");
    await wait("!map.isMoving() && !!marker('garden') && !projectPin()");
    assert.equal(await run("document.querySelectorAll('.trellis-map-pin').length"),1);
    await run("enterPin(marker('garden'))");
    await wait("!map.isMoving() && !controller.editing() && !!marker('garden')");
    await run("map.jumpTo({zoom:8});void 0");
    await wait("!!marker('city')");
    await run("window.trellisGardenCommunities=originalDirectory;delete window.trellisGardenLibrary;window.dispatchEvent(new Event('online'));void 0");
    await wait("marker('city')?.querySelector('.trellis-pin-count').textContent==='1'");
    console.log('PASS mixed city, coincident markers, read-only focus, manual zoom reversal and recount');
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
    await wait('document.querySelector(".trellis-climate-info").textContent.includes("unavailable")');
    assert.equal(await run('window.climateRequests'),1);
    assert.equal(await run('!!document.querySelector(".trellis-climate-consent")'),false);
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
    await run('map.jumpTo({zoom:15});void 0');
    await wait('projectPin()?.style.opacity==="1"');
    assert.ok(await run("scrollAt(projectPin()) && map.getZoom()===15 && scrollAt(projectPin(),true) && Math.abs(map.getZoom()-15.5)<.001"));
    assert.equal(await run("projectPin().click();details().querySelector('.trellis-map-project-zoom').click();map.isEasing() || matchMedia('(prefers-reduced-motion: reduce)').matches"),true);
    await wait("!!marker('garden') && !map.isEasing() && !projectPin()");
    await run("enterPin([...document.querySelectorAll('[data-kind=garden]')].find(b=>b.node?.name==='First'))");
    await wait('controller.editing()===first && !map.isEasing() && !projectPin()');
    await run('map.jumpTo({zoom:15});void 0');
    await wait('projectPin()?.style.opacity==="1"');
    await run(`
        const bounds=g.container.getBoundingClientRect(),r=projectPin().getBoundingClientRect();
        const centre=map.unproject([r.left-bounds.left+10-bounds.width/2+36,
            r.top-bounds.top+r.height/2-bounds.height/2+36]);
        map.jumpTo({center:centre});
        projectPin().click();
    `);
    await wait(`(()=>{
        const box=g.container.getBoundingClientRect(),pin=projectPin().getBoundingClientRect(),card=details().getBoundingClientRect();
        return pin.left>box.right-60 && pin.top>box.bottom-60 && card.right<=box.right-7 &&
            card.bottom<pin.top && card.top>=box.top && card.left>=box.left && getComputedStyle(details()).opacity==='1';
    })()`);
    await run("g.__trellisUsers.isEnabled=()=>true;g.__trellisUsers.getCurrentUser=()=>null;window.dispatchEvent(new CustomEvent('trellisUsersSessionChanged'));void 0");
    await wait('!controller.editing() && controller.currentGardens().length===0 && !document.querySelector(".trellis-map-pin")');
    assert.equal(await run('!details() || details().inert'),true);
    await run("pick('Diagram')");
    console.log('PASS software fallback and permission revocation');
    await run("window.initialScale=g.view.scale;window.initialX=g.view.translate.x;window.initialY=g.view.translate.y");
    await touch('touchStart',[500,425],[600,425]);
    await touch('touchMove',[512,440],[612,440]);
    await settle();
    assert.ok(await run("g.view.scale===initialScale && Math.abs((g.view.translate.x-initialX)*initialScale-12)<1 && Math.abs((g.view.translate.y-initialY)*initialScale-15)<1"));
    await touch('touchMove',[462,440],[662,440]);
    await settle();
    assert.ok(await run("Math.abs(g.view.scale/initialScale-2)<.001"));
    await touch('touchEnd');
    debug.detach();
    console.log('PASS Diagram touch navigation after repeated mode changes');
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
