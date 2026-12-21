// NEW: Hidden Electron integration using the shipped mxGraph, map worker and local tiles.
const {app,BrowserWindow}=require('electron');
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs');
const web=path.resolve(__dirname,'../../drawio/src/main/webapp');
app.setPath('userData',fs.mkdtempSync(path.join(require('node:os').tmpdir(),'trellis-globe-')));
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
// Keep the hidden window delivering animation frames during gesture and projection changes.
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-frame-rate-limit');
const gardenNavigation=process.argv.includes('--garden-navigation');
const zoomFraming=process.argv.includes('--zoom-framing');
const globeJourney=process.argv.includes('--globe-journey');
const timeout=setTimeout(()=>app.exit(2),gardenNavigation?300000:180000);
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
        const bedValue=mxUtils.createXmlDocument().createElement('object');
        bedValue.setAttribute('garden_bed','1');
        window.bed=g.insertVertex(first,'bed',bedValue,30,50,65,90);
        if (${gardenNavigation}) g.insertVertex(first,'otherBed',bedValue.cloneNode(true),205,60,48,80,'rotation=25;');
        window.second=addGarden('Second',450,320,-38,2.31006);
        g.setSelectionCell(first);g.view.scaleAndTranslate(.9,12,14);
        const model2=new mxGraphModel(),v2=first.value.cloneNode(true);
        v2.setAttribute(TrellisSpatial.key,JSON.stringify({v:1,lng:2.31012,lat:48.2001,bearing:16}));
        window.third=new mxCell(v2,new mxGeometry(100,130,250,350),'');
        if (${zoomFraming}) {
            [first,second,third].forEach((cell,i)=>{
                cell.value.setAttribute(TrellisSpatial.key,JSON.stringify({v:1,lng:-73.75+i*.00004,lat:42.65+i*.00008,bearing:[27,-38,16][i]}));
            });
            third.collapsed=true;third.geometry.alternateBounds=new mxRectangle(0,0,700,520);
            g.setEnabled(false);
        }
        third.setVertex(true);third.setId('third');
        model2.add(model2.getRoot().children[0],third);
        window.pages=[{id:'a',root:g.model.getRoot()},{id:'b',root:model2.getRoot()}];
        g.__trellisUsers={isEnabled:()=>false,getDiagramKey:()=>'demo'};
        if (${globeJourney}) window.trellisShare={onStatus:fn=>{window.shareStatus=fn;}};
        window.trellisGardenCommunities={list:async()=>({communities:[{id:'local',name:'Local growers',
            gardens:[{diagramId:'demo',joined:true,name:'Demo'}]}]})};
        const state={};window.TrellisPreferences={install:()=>({subscribe:()=>()=>{},bucket:()=>({
            assertOwner(){if(window.staleCamera)throw Error('Document changed');}, // NEW
            read:(k,f)=>state[k]??f,patch:v=>{
                if(v.view) {window.lastCamera=v.view;window.cameraWrites=(window.cameraWrites||0)+1;}
                Object.assign(state,v);
            }})})};
        window.ui={editor:{graph:g},pages,currentPage:pages[0],selectPage(page){ui.currentPage=page;g.model.setRoot(page.root);},handleError:e=>console.error(e.stack)};
        window.earthTiles=0;
        const open=XMLHttpRequest.prototype.open;
        XMLHttpRequest.prototype.open=function(method,url){
            if(String(url).endsWith('.webp'))this.addEventListener('load',()=>{if(this.response?.byteLength)earthTiles++});
            return open.apply(this,arguments);
        };
        window.adapter=TrellisMap.create;TrellisMap.create=async(...args)=>{
            if (${zoomFraming}) args[3]=${process.argv.includes('--software')?2:process.argv.includes('--flat')?1:0};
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
    await wait('window.map && (map.loaded?.() ?? true) && !controller.editing() && !!document.querySelector(".trellis-map-pin[data-kind=garden]:not([inert])")');
    assert.equal(await run('getComputedStyle(g.container).backgroundColor'),'rgba(0, 0, 0, 0)');
    if (zoomFraming) {
        assert.equal(await run('!!document.querySelector(".trellis-star-atlas")'),process.argv.includes('--globe'));
        await run(`
            window.pinFor=kind=>document.querySelector('.trellis-map-pin[data-kind='+kind+']:not([inert])');
            window.drillPin=kind=>{
                const pin=pinFor(kind);
                pin.click();
                document.querySelector('.trellis-map-project-zoom').click();
            };
            window.checkFrame=points=>{
                const box=document.querySelector('.trellis-map-surface canvas').getBoundingClientRect();
                const {lng,lat}=map.getCenter();
                let l=Infinity,t=Infinity,r=-Infinity,b=-Infinity,hidden=0;
                for(const loc of points) {
                    const {x,y}=map.project([lng+TrellisSpatial.wrap(loc[0]-lng),loc[1]]);
                    l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
                    if(map.transform?.isLocationOccluded(maplibregl.LngLat.convert(loc))) hidden++;
                }
                const gaps=[l,t,box.width-r,box.height-b];
                for(const elem of document.querySelectorAll('.trellis-map-tools,.trellis-map-credit,.trellis-map-explore,.trellis-garden-dashboard-toolbar-panel')) {
                    const rect=elem.getBoundingClientRect();
                    if(rect.width && rect.height) gaps.push(Math.max(rect.left-box.left-r,l+box.left-rect.right,rect.top-box.top-b,t+box.top-rect.bottom));
                }
                return {hidden,gap:Math.min(...gaps),gaps,zoom:map.getZoom(),center:[lng,lat]};
            };
            window.outline=async kind=>{
                const locate=await TrellisLocalities.load();
                return locate.boundary(kind,locate(-73.75,42.65)[kind].id);
            };
            window.gardenPoints=()=>TrellisSpatial.entries(ui,()=>true).flatMap(TrellisSpatial.corners);
            const bar=document.createElement('div');bar.className='trellis-garden-dashboard-toolbar-panel';
            bar.style.cssText='position:absolute;left:12px;right:12px;top:80px;height:42px';document.body.append(bar);
            void 0;
        `);
        async function drill(from,to,points) {
            await wait(`!!pinFor('${from}') && !map.isEasing()`);
            await run(`drillPin('${from}')`);
            await wait(`!!pinFor('${to}') && !map.isEasing()`);
            const frame=await run(`(async()=>checkFrame(${points}))()`);
            const info=from+' '+JSON.stringify(frame);
            assert.equal(frame.hidden,0,info);
            assert.ok(frame.gap>=31 && frame.gap<=34,info);
            return frame;
        }
        for (const [mode,width,open] of [['Map',1100,true],['Aerial',1560,false]]) {
            win.setContentSize(width,800);
            await run(`pick('${mode}');document.querySelector('.trellis-map-explore').hidden=${!open};
                map.jumpTo({center:[-125,44],zoom:2});void 0`);
            await wait(`pinFor('country')?.textContent.includes('United States') && document.querySelector('.trellis-map-surface canvas').clientWidth===g.container.clientWidth`);
            const usa=await drill('country','region',"await outline('country')");
            await drill('region','city',"await outline('region')");
            await run("map.jumpTo({zoom:16,center:[-73.75,42.65]});void 0");
            const project=await drill('project','garden','gardenPoints()');
            await run("map.jumpTo({zoom:16,center:[-73.75,42.65]});void 0");
            const repeat=await drill('project','garden','gardenPoints()');
            assert.ok(Math.abs(project.zoom-repeat.zoom)<1e-6 && Math.hypot(...project.center.map((v,i)=>v-repeat.center[i]))<1e-8);
            await run("window.one=TrellisSpatial.corners(pinFor('garden').node.item);void 0");
            await drill('garden','garden','one');
            console.log('PASS zoom framing',mode,usa.gap,project.gap);
        }
        assert.deepEqual(errors,[]);
        win.destroy();return;
    }
    // Use Chromium touch delivery to exercise implicit pointer capture and native TouchEvents.
    const debug=win.webContents.debugger;
    debug.attach('1.3');
    const touch=(type,...pairs)=>debug.sendCommand('Input.dispatchTouchEvent',{
        type,touchPoints:pairs.map(([x,y],id)=>({x,y,id:id+1}))
    });
    const settle=()=>run('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
    await debug.sendCommand('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
    if (globeJourney) {
        await run(`
            window.sky=document.querySelector('.trellis-star-atlas');
            window.home=document.querySelector('.trellis-return-earth');
            window.earthLabel=home.querySelector('.trellis-earth-label');
            window.midpoint=node=>{
                const r=node.getBoundingClientRect();
                return [r.x+r.width/2,r.y+r.height/2];
            };
            window.labelOpacity=()=>Number(getComputedStyle(earthLabel).opacity);
            window.aboveEarth=()=>{
                const [x,y]=midpoint(document.querySelector('.trellis-map-surface'));
                const [hx,hy]=midpoint(home),r=earthLabel.getBoundingClientRect();
                return earthLabel.checkVisibility() && Math.hypot(x-hx,y-hy)<1 && Math.abs(r.left+r.width/2-x)<1 &&
                    r.bottom<y-24 && r.top>0 && document.elementFromPoint(...midpoint(earthLabel))===earthLabel;
            };
            window.panel=document.querySelector('.trellis-map-explore');
            window.message=()=>document.querySelector('.trellis-orbit-status').textContent;
            window.camera=()=>[...map.getCenter().toArray(),map.getZoom(),map.getBearing()];
            window.tool=text=>[...document.querySelectorAll('.trellis-map-tools button')].find(b=>b.textContent===text).click();
            window.key=(key,repeat=false)=>document.dispatchEvent(new KeyboardEvent('keydown',{key,repeat,bubbles:true,cancelable:true}));
            window.wheel=(deltaY,ctrlKey=true)=>document.querySelector('.trellis-map-host').dispatchEvent(
                new WheelEvent('wheel',{bubbles:true,cancelable:true,ctrlKey,deltaY}));
            map.jumpTo({zoom:2,center:[2.31,48.2]});void 0
        `);
        await wait('!sky.hidden && map.transform.isGlobeRendering && map.loaded()');
        await run(`
            map.jumpTo({zoom:map.capabilities.globeMinZoom()+.25});
            wheel(200);wheel(200);wheel(200);key('-',true);void 0
        `);
        await wait('window.lastCamera?.zoom===map.getZoom() && map.getZoom()===map.capabilities.globeMinZoom()');
        await wait('document.querySelector(".trellis-map-pin[data-kind=country]")?.textContent.includes("France")');
        assert.ok(await run('home.hidden && !earthLabel.checkVisibility() && !panel.hidden && document.querySelector(".trellis-map-pin").checkVisibility()'),
            'wheel momentum and held keys stop at the real limit');
        const camera=await run('camera()');
        const writes=await run('cameraWrites');
        await run('tool("−");void 0');
        await wait('aboveEarth() && labelOpacity()===1');
        assert.ok(await run('home.textContent==="Earth" && !home.title && !home.querySelector(".trellis-pin-count")'));
        await run('wheel(70,false);tool("−");key("-");tool("−");tool("−")');
        const inscription='What are you doing out here, Space Cadet? This is Mars, not Earth.';
        await wait('message()==='+JSON.stringify(inscription));
        assert.ok(await run(`!panel.checkVisibility() && !document.querySelector('.trellis-map-pin').checkVisibility()
            && home.checkVisibility() && home.getAttribute('aria-label')==='Return to Earth'
            && !earthLabel.checkVisibility() && labelOpacity()===0
            && getComputedStyle(document.querySelector('.trellis-mars'),'::after').opacity==='1'`));
        assert.deepEqual(await run('camera()'),camera);
        assert.equal(await run('cameraWrites'),writes);
        await run('tool("+");key("Escape")');
        assert.ok(await run('home.hidden && !message() && panel.checkVisibility() && document.querySelector(".trellis-map-pin").checkVisibility()'));
        assert.deepEqual(await run('camera()'),camera);
        await debug.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
        await run('pick("Aerial");panel.hidden=true;void 0');
        await wait('map.loaded()');
        await touch('touchStart',[700,360],[900,360]);
        await touch('touchMove',[750,370],[850,370]);
        await settle();
        await touch('touchEnd');
        assert.ok(await run('!home.hidden'),'fresh pinch past the minimum');
        assert.deepEqual(await run('camera()'),camera);
        await run('key("Escape");for(let i=0;i<8;i++)wheel(100);void 0');
        assert.equal(await run('message()'),inscription,'reduced motion arrives immediately');
        await run('for(let i=0;i<4;i++)wheel(-200);void 0');
        assert.ok(await run('home.hidden && panel.hidden && !message()'));
        assert.deepEqual(await run('camera()'),camera);
        await run('tool("−");for(let i=0;i<4;i++)wheel(-50);void 0');
        assert.ok(await run('home.hidden'),'fractional zoom returns to Earth');
        async function returnToLimit() {
            await run('map.jumpTo({zoom:1,center:[2.31,48.2]});void 0');
            await wait('!sky.hidden && map.transform.isGlobeRendering');
            await run('map.jumpTo({zoom:-12});void 0');
            await wait('map.getZoom()===map.capabilities.globeMinZoom() && document.querySelector(".trellis-map-pin[data-kind=country]")');
        }
        async function checkArrival() {
            await wait(`home.hidden && !document.querySelector(".trellis-map-surface").inert && !map.isEasing()
                && document.querySelector(".trellis-map-pin[data-kind=community]:not([inert])")?.textContent.includes("Local growers")`);
            assert.ok(await run('map.getZoom()>10 && Math.abs(map.getCenter().lng-2.31)<.1 && Math.abs(map.getCenter().lat-48.2)<.1'),
                'the shared city reveals its community');
            await returnToLimit();
        }
        for (const mode of ['Aerial','Map']) {
            await run(`pick("${mode}");tool("−");tool("−");void 0`);
            assert.ok(await run('aboveEarth() && labelOpacity()===1 && home.offsetWidth===48 && home.offsetHeight===48'));
            assert.equal(await run('wheel(100);labelOpacity()'),.5,'halfway from 86% to 79%');
            assert.ok(await run('wheel(100);!earthLabel.checkVisibility() && home.checkVisibility()'));
            assert.equal(await run('wheel(-100);labelOpacity()'),.5,'reverse fade');
            assert.ok(await run('wheel(-100);aboveEarth() && labelOpacity()===1'));
            const [x,y]=await run('midpoint(earthLabel)');
            for (const type of ['mousePressed','mouseReleased'])
                await debug.sendCommand('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});
            await checkArrival();
            const earth=await run('for(let i=0;i<4;i++)tool("−");midpoint(home)');
            assert.ok(await run('!earthLabel.checkVisibility() && home.checkVisibility()'));
            await touch('touchStart',earth);
            await touch('touchEnd');
            await checkArrival();
            assert.ok(await run('map.getCanvas().focus();key("-");document.activeElement===home'));
            for (const type of ['keyDown','keyUp'])
                await debug.sendCommand('Input.dispatchKeyEvent',{type,key:' ',code:'Space',windowsVirtualKeyCode:32});
            await checkArrival();
        }
        await run('pick("Aerial");tool("−");tool("Fit");void 0');
        await wait('home.hidden && map.getZoom()>6 && sky.hidden');
        await run('map.stop();map.jumpTo({zoom:1,center:[179.99,-78]});void 0');
        await wait('!sky.hidden && map.transform.isGlobeRendering');
        await run('map.jumpTo({zoom:-12});g.zoomOut();void 0');
        assert.ok(await run('!home.hidden'));
        const polar=await run('camera()');
        await run('pick("Map");void 0');
        assert.ok(await run('home.hidden && panel.hidden'));
        assert.deepEqual(await run('camera()'),polar);
        await run('tool("−");map.fire("webglcontextlost");void 0');
        assert.ok(await run('home.hidden && sky.hidden'));
        await run('map.fire("webglcontextrestored");tool("−");pick("Diagram");void 0');
        assert.ok(await run('!home.isConnected && !sky.isConnected && key("-")'));
        assert.deepEqual(await run('[...lastCamera.center,lastCamera.zoom,lastCamera.bearing]'),polar);
        await run('pick("Aerial");void 0');
        await wait('document.querySelector(".trellis-return-earth")?.hidden && map.loaded()');
        assert.deepEqual(await run('camera()'),polar);
        // Access can change between departure and activation, before another render.
        await run('sky=document.querySelector(".trellis-star-atlas");home=document.querySelector(".trellis-return-earth");void 0');
        await returnToLimit();
        const beforeRevocation=await run('camera()');
        assert.ok(await run('tool("−");!home.hidden'));
        await run('shareStatus([{diagramId:"demo",revoked:true}]);home.click();void 0');
        assert.ok(await run('home.hidden && !map.isEasing()'));
        assert.deepEqual(await run('camera()'),beforeRevocation,'no eligible country restores the previous globe');
        await run('shareStatus([]);void 0');
        await wait('document.querySelector(".trellis-map-pin[data-kind=country]")');
        await run('document.querySelector(".trellis-map-explore details .trellis-map-row button:last-child").click()');
        await wait('!!document.querySelector(".trellis-placing") && !map.isEasing()');
        await run('map.jumpTo({zoom:1});void 0');
        await wait('map.transform.isGlobeRendering');
        await run('map.jumpTo({zoom:-12});tool("−");void 0');
        await settle();
        assert.ok(await run('document.querySelector(".trellis-star-atlas").hidden && document.querySelector(".trellis-return-earth").hidden'),
            'placement keeps its own controls even at the globe limit');
        assert.deepEqual(errors,[]);
        console.log('PASS globe journey');
        win.destroy();return;
    }
    if (gardenNavigation) {
        const selection=()=>run(`(()=>{
            const visible=n=>n.checkVisibility({visibilityProperty:true,opacityProperty:true});
            return {
                cells:g.getSelectionCells().map(c=>c.id),
                borders:[...g.view.getOverlayPane().querySelectorAll('[stroke-dasharray]')].filter(visible).length,
                shapes:[...g.view.getDrawPane().querySelectorAll('rect')].some(visible)
            };
        })()`);
        const selectedFirst={cells:['First'],borders:1,shapes:true};
        const placement=()=>run(`Array.from(document.querySelectorAll('[data-placement-object]'),node=>{
            const r=node.getBoundingClientRect();
            return [r.x+r.width/2,r.y+r.height/2,r.width,r.height];
        })`);
        function checkMove(before,after,dx,dy,only) {
            assert.equal(before.length,3);
            assert.equal(after.length,before.length);
            before.forEach(([x,y,w,h],i)=>{
                const moved=only==null || i===only;
                const expected=[x+(moved?dx:0),y+(moved?dy:0),w,h];
                assert.ok(expected.every((n,j)=>Math.abs(after[i][j]-n)<2),
                    'placement object '+i+' expected '+expected+' got '+after[i]);
            });
        }
        async function checkBrowse() {
            await wait("controller.active() && !controller.editing() && !map.isEasing() && g.container.classList.contains('trellis-map-browse') && !!document.querySelector('.trellis-map-pin')");
            await settle();
            assert.equal(await run('map.getBearing()'),0);
            assert.deepEqual(await selection(),{cells:[],borders:0,shapes:false});
        }
        async function globeZoom(mode) {
            // Exercise the shipped projection and gesture listeners, including frames between
            // changes in projection and bursts of fractional wheel events within a frame.
            await run(`pick('${mode}');controller.focusCell(first);void 0`);
            await settle();
            await run(`map.getCanvas().dispatchEvent(new KeyboardEvent('keydown',{
                bubbles:true,key:'ArrowRight',keyCode:39,shiftKey:true
            }));void 0`);
            await settle();
            await wait('!map.isMoving()');
            assert.equal(await run('map.getBearing()'),0);
            assert.ok(await run('map.getZoom()>20'));
            await run(`
                window.zoomAt=(x,y,deltaY)=>{
                    const box=g.container,r=box.getBoundingClientRect();
                    const event=new WheelEvent('wheel',{bubbles:true,cancelable:true,ctrlKey:true,
                        clientX:r.left+x*box.clientWidth,clientY:r.top+y*box.clientHeight,deltaY});
                    if (box.dispatchEvent(event)) throw Error('Unclaimed map wheel');
                };
                const steps=Math.ceil(map.getZoom()-6);
                for(let i=0;i<steps;i++) zoomAt(.95,.9,Math.min(200,(map.getZoom()-6)*200));
            `);
            await settle();
            assert.ok(await run('Math.abs(map.getZoom()-6)<1e-7'));
            const start=await run('[map.getCenter().lng,map.getCenter().lat]');
            for (const [x,y] of [[.05,.1],[.95,.1],[.05,.9],[.95,.9]]) {
                await run(`zoomAt(${x},${y},200)`);
                await settle();
                assert.ok(await run('map.capabilities.usesGlobe(5,5) && map.transform.isGlobeRendering'));
                await run(`for(let i=0;i<80;i++) zoomAt(${x},${y},10);`);
                await settle();
                assert.ok(await run('Math.abs(map.getZoom()-1)<1e-6'));
                const center=await run('[map.getCenter().lng,map.getCenter().lat]');
                assert.ok(center.every((v,i)=>Math.abs(v-start[i])<1e-7),'globe center '+center+' expected '+start);
                await run(`for(let i=0;i<5;i++) zoomAt(${x},${y},-200);`);
                await settle();
            }
            // Let the globe replace the bounded flat map before positioning at the date line.
            await run('map.jumpTo({zoom:3});void 0');
            await settle();
            await run('map.jumpTo({center:[179.99,-78],zoom:3});void 0');
            assert.ok(await run('Math.abs(map.getCenter().lng-179.99)<1e-7'));
            await run(`
                const box=g.container;
                box.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaX:25}));
                zoomAt(.95,.9,50);
                zoomAt(.95,.9,-50);
            `);
            await settle();
            const [lng,lat,bearing]=await run('[map.getCenter().lng,map.getCenter().lat,map.getBearing()]');
            assert.ok(lng< -170 && Math.abs(lat+78)<1e-7,'southern date line pan '+[lng,lat]);
            assert.equal(bearing,0);
            await run('controller.focusCell(first);void 0');
            await checkBrowse();
            console.log('PASS north-up globe zoom in '+mode);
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
            await touch('touchEnd');
            await settle();
            assert.ok(await run('!controller.active() && Math.abs(g.view.scale-1.5)<.01'));
            const point=await run(`(()=>{
                const box=g.container,r=box.getBoundingClientRect(),button=document.querySelector('.trellis-view-switch>button');
                const b=button.getBoundingClientRect(),wrap=button.parentNode.getBoundingClientRect();
                return [b.x+b.width/2,b.y+b.height/2,r.left+box.clientWidth-wrap.right,r.top+box.clientHeight-wrap.bottom];
            })()`);
            assert.deepEqual(point.slice(2).map(Math.round),[16,16]);
            await touch('touchStart',point.slice(0,2));await touch('touchEnd');
            await wait('map!==previousMap && controller.active() && controller.focused()===first && !!document.querySelector(".trellis-map-pin[data-kind=garden]:not([inert])")');
            assert.equal(await run('!!map.panBy'),renderer==='MapLibre');
            assert.ok(await run('Math.abs(TrellisSpatial.scale(48.2,map.getZoom())-1)<.01'));
            await run("document.querySelector('.trellis-map-tools [aria-label=\"Zoom in\"]').click()");
            await settle();
            assert.ok(await run('controller.active() && Math.abs(TrellisSpatial.scale(48.2,map.getZoom())-2)<.01'));
            await run("pick('Aerial')");
            await checkBrowse();
            // Exercise native mxVertexHandler hit testing, resize and rotation on the detached graph.
            await run(`
                window.trellisCityData={climate:async()=>{throw Error('Offline')}};
                document.querySelector('.trellis-map-explore details .trellis-map-row button:last-child').click();
            `);
            await wait('!map.isEasing()');
            await settle();
            const handle=async index=>run(`(()=>{
                const node=document.querySelector('[data-placement-handle="${index}"]');
                const r=node.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
                if (!node.contains(document.elementFromPoint(x,y))) throw Error('Covered handle '+node.outerHTML);
                return [x,y];
            })()`);
            const hint=()=>run("document.querySelector('.trellis-placement-hint').textContent");
            const initialHint=await hint();
            assert.equal(await run('map.getBearing()'),0);
            const original=await placement(),bedStart=original[1];
            await touch('touchStart',bedStart);
            await touch('touchMove',[bedStart[0]+30,bedStart[1]]);
            await settle();
            checkMove(original,await placement(),30,0,1);
            await touch('touchEnd');
            await settle();
            checkMove(original,await placement(),30,0,1);
            assert.notEqual(await hint(),initialHint);
            assert.ok(await run('bed.geometry.x===30 && g.getSelectionCount()===0'));
            const gardenCenter=original[0];
            await touch('touchStart',gardenCenter);
            await touch('touchEnd');
            await settle();
            assert.equal(await hint(),initialHint);

            const [rx,ry]=await handle(7);
            await touch('touchStart',[rx,ry]);
            await touch('touchMove',[rx+60,ry+30]);
            await touch('touchEnd');
            await settle();
            assert.notEqual(await hint(),initialHint,'native resize changes the preview');
            const resized=await hint();
            const [ax,ay]=await handle('rotate');
            for (const type of ['mousePressed','mouseReleased'])
                await debug.sendCommand('Input.dispatchMouseEvent',{type,x:ax,y:ay,button:'left',clickCount:1});
            await settle();
            assert.notEqual(await hint(),resized,'native rotation changes the bearing');
            assert.equal(await run('map.getBearing()'),0);
            await run('map.jumpTo({zoom:map.getZoom()-.5});void 0');
            await settle();
            const rotated=await placement(),[cx,cy]=rotated[0];
            const mouse=(type,dx,dy)=>debug.sendCommand('Input.dispatchMouseEvent',{
                type,x:cx+dx,y:cy+dy,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1
            });
            await mouse('mousePressed',0,0);
            for (const [dx,dy] of [[24,12],[-46,28]]) {
                await mouse('mouseMoved',dx,dy);
                await settle();
                checkMove(rotated,await placement(),dx,dy);
            }
            await mouse('mouseReleased',-46,28);
            await settle();
            checkMove(rotated,await placement(),-46,28);
            assert.ok(await run('first.geometry.width===300 && first.geometry.height===200 && JSON.parse(first.getAttribute(TrellisSpatial.key)).bearing===27'));
            await run("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));void 0");
            await checkBrowse();
            await run("pick('Map')");
            await checkBrowse();
            await run(`
                window.trellisCityData={climate:async()=>{throw Error('Offline')}};
                document.querySelector(".trellis-map-explore details .trellis-map-row button:last-child").click();
                window.startLng=JSON.parse(first.getAttribute(TrellisSpatial.key)).lng;
            `);
            await wait('!map.isEasing()');
            await settle();
            const restored=await placement(),xy=restored[0];
            checkMove(original,restored,0,0);
            await touch('touchStart',xy);
            await touch('touchMove',[xy[0]+36,xy[1]-22]);
            await settle();
            checkMove(restored,await placement(),36,-22);
            await touch('touchCancel');
            await settle();
            checkMove(restored,await placement(),0,0);
            await touch('touchStart',xy);
            await touch('touchMove',[xy[0]+68,xy[1]]);
            await settle();
            checkMove(restored,await placement(),68,0);
            await touch('touchEnd');
            await settle();
            checkMove(restored,await placement(),68,0);
            await wait('document.querySelector(".trellis-map-explore form").textContent.includes("unavailable")');
            assert.ok(await run('JSON.parse(first.getAttribute(TrellisSpatial.key)).lng===startLng'));
            await run("document.querySelector('.trellis-climate-info + button + button').click()");
            assert.ok(await run('JSON.parse(first.getAttribute(TrellisSpatial.key)).lng===startLng'));
            await run("document.querySelector('.trellis-map-explore form').requestSubmit()");
            await wait('!document.querySelector(".trellis-map-explore form")');
            assert.ok(await run('JSON.parse(first.getAttribute(TrellisSpatial.key)).lng!==startLng'));
            assert.equal(await run('JSON.parse(first.getAttribute(TrellisSpatial.key)).bearing'),27);
            await wait('controller.focused()===first');
            await wait("!map.isEasing() && !document.querySelector('.trellis-map-project').inert");
            assert.equal(await run('map.getBearing()'),0);
            assert.equal(await run(`(()=>{
                const card=document.querySelector('.trellis-map-project');
                if (document.querySelector('.trellis-focus-bar')) return false;
                const buttons=[...card.querySelectorAll('.trellis-pin-actions button:not([hidden])')];
                if (buttons.map(b=>b.textContent).join('|')!=='Open garden|Adjust location') return false;
                const bounds=buttons.map(b=>b.getBoundingClientRect());
                return bounds.every((r,i)=>r.width>0 && r.left===bounds[0].left &&
                    r.width===bounds[0].width && (!i || r.top>bounds[i-1].bottom));
            })()`),true);
            assert.equal(await run("!!document.querySelector('.trellis-map-explore form')"),false);
            console.log('PASS pinch, explicit switching, pin drag and save with '+renderer);
            await run("pick('Aerial')");
            await checkBrowse();
            await run(`const pin=[...document.querySelectorAll('.trellis-map-pin[data-kind=garden]:not([inert])')]
                .find(b=>b.nodes.some(node=>node.item?.cell===first));
                if(pin.getAttribute('aria-expanded')!=='true') pin.click();`);
            await wait("!!document.querySelector('.trellis-map-project:not([inert]) .trellis-map-open-garden:not([hidden])')");
            const previousCamera=await run('[map.getCenter().lng,map.getCenter().lat,map.getZoom()]');
            await run("document.querySelector('.trellis-map-open-garden').click()");
            await wait("controller.returnView()==='Aerial' && !controller.active()");
            await run("g.view.setScale(.05);void 0");
            await wait("!!document.querySelector('.trellis-view-switch>button')?.offsetWidth");
            assert.equal(await run("document.querySelector('.trellis-view-switch>button').textContent"),'Switch to Aerial');
            await run("document.querySelector('.trellis-view-switch>button').click()");
            await wait("controller.active() && controller.focused()===first && !controller.returnView()");
            await checkBrowse();
            const restoredCamera=await run('[map.getCenter().lng,map.getCenter().lat,map.getZoom()]');
            assert.ok(restoredCamera.every((v,i)=>Math.abs(v-previousCamera[i])<1e-6),'restore camera after opening garden at 5%');
            // Open a saved overview directly from Diagram, without focusing a garden.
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
            for (const mode of ['Map','Aerial']) {
                await run("pick('Diagram');g.setSelectionCell(first);g.view.scaleAndTranslate(.05,10790,6915);void 0");
                await touch('touchStart',[350,425],[750,425]);
                await touch('touchMove',[400,425],[700,425]);
                await settle();
                await touch('touchMove',[450,425],[650,425]);
                await touch('touchEnd');
                await settle();
                assert.ok(await run('!controller.active() && Math.abs(g.view.scale-.025)<.0001'));
                await run(`document.querySelector('.trellis-view-switch [aria-expanded]').click();
                    [...document.querySelectorAll('.trellis-view-options button')].find(b=>b.textContent==='${mode}').click()`);
                await checkBrowse();
                assert.ok(await run(`controller.focused()===first && document.querySelector('#menu [aria-pressed=true]').textContent==='${mode}'`));
                await run("map.jumpTo({zoom:17});void 0");
                await settle();
                await touch('touchStart',[350,425],[750,425]);
                await touch('touchMove',[500,425],[600,425]);
                await touch('touchEnd');
                await wait("document.querySelector('.trellis-map-pin[data-kind=project]:not([inert])')?.style.opacity==='1'");
                console.log('PASS Diagram to Garden to Project in '+mode+' with '+renderer);
            }
            await run('controller.focusCell(third)');
            await wait("controller.focused()===third && ui.currentPage===pages[1] && getComputedStyle(g.container).opacity==='1'");
            await checkBrowse();
            await run('map.jumpTo({zoom:11});void 0');
            await checkBrowse();
            await run('controller.focusCell(first)');
            await wait("controller.focused()===first && ui.currentPage===pages[0] && getComputedStyle(g.container).opacity==='1'");
            await checkBrowse();
            if (renderer==='MapLibre') for (const mode of ['Map','Aerial']) await globeZoom(mode);
        }
        // Reproduce a wide draft over an originally tall, folded garden. Exercise the
        // native handle, the saved map canvas and the unfolded diagram at their own zooms.
        await run(`
            pick('Diagram');
            window.Draw={loadPlugin:install=>install(ui)};
            ui.actions={get:()=>null,addAction:()=>({})};
            g.getCompositeParent=cell=>cell;
            g.convertValueToString=cell=>cell.getAttribute?.('label') || '';
            void 0;
        `);
        await run(fs.readFileSync(path.join(web,'plugins/garden_planner_plugins/Modules_Standalone.js'),'utf8'));
        await run(`
            g.model.setStyle(first,'swimlane;module=1;startSize=23;');
            g.model.setGeometry(first,new mxGeometry(60,85,390,820));
            first.setAttribute(TrellisSpatial.key,JSON.stringify({v:1,lng:2.31,lat:48.2,bearing:0}));
            g.model.remove(g.model.getCell('otherBed'));
            bed.setAttribute('label','Bed 1');
            g.model.setGeometry(bed,new mxGeometry(415,300,100,200));
            g.model.setStyle(bed,'rotation=45;');
            g.foldCells(true,false,[first]);
            pick('Aerial');
            controller.focusCell(first);
            void 0;
        `);
        await checkBrowse();
        await run("document.querySelector('.trellis-map-explore details .trellis-map-row button:last-child').click()");
        await wait('!map.isEasing() && !!document.querySelector("[data-placement-handle=\\\"7\\\"]")');
        await settle();
        const [tall]=await placement();
        const ratio=tall[2]/390;
        assert.ok(Math.abs(tall[3]-820*ratio)<1);
        const corner=await run(`(()=>{
            const r=document.querySelector('[data-placement-handle="7"]').getBoundingClientRect();
            return [r.x+r.width/2,r.y+r.height/2];
        })()`);
        await touch('touchStart',corner);
        await touch('touchMove',[corner[0]+340*ratio,corner[1]-195*ratio]);
        await touch('touchEnd');
        await settle();
        const [draft,rotatedBed]=await placement();
        const relative=([x,y,width,height],[bx,by])=>[width,height,bx-x+width/2,by-y+height/2];
        const expected=relative(draft,rotatedBed);
        const matches=(values,scale)=>values.every((n,i)=>Math.abs(n*scale-expected[i])<=1);
        assert.ok(matches([730,625,465,400],ratio),'wide placement '+expected);
        await wait('document.querySelector(".trellis-map-explore form").textContent.includes("unavailable")');
        await run(`
            window.painted=[];
            const rect=CanvasRenderingContext2D.prototype.rect;
            CanvasRenderingContext2D.prototype.rect=function(x,y,w,h){
                if (w>700 && h>600 || w===100 && h===200) {
                    const m=this.getTransform(), p=m.transformPoint(new DOMPoint(x+w/2,y+h/2));
                    painted.push([p.x,p.y,w,h,Math.hypot(m.a,m.b)]);
                }
                return rect.apply(this,arguments);
            };
            document.querySelector('.trellis-climate-info + button + button').click();
            document.querySelector('.trellis-map-explore form').requestSubmit();
        `);
        await checkBrowse();
        const [outline,inside]=await run('painted.slice(-2)');
        assert.ok(outline && inside,'saved map drew garden and bed');
        const [x,y,width,height,k]=outline;
        assert.ok(matches([width,height,(inside[0]-x)/k+width/2,(inside[1]-y)/k+height/2],ratio),'map '+[outline,inside]);
        const diagram=await run(`
            pick('Diagram');
            g.foldCells(false,false,[first]);
            g.view.scaleAndTranslate(1,0,0);
            g.view.validate();
            [first,bed].map(cell=>{
                const r=g.view.getState(cell);
                return [r.getCenterX(),r.getCenterY(),r.width,r.height];
            })
        `);
        assert.ok(matches(relative(...diagram),ratio),'diagram '+diagram);
        console.log('PASS rotated bed and folded garden match placement, saved map and Diagram');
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
    // Keep the same fingers down while the garden moves outside and back inside the viewport.
    await touch('touchStart',[300,425],[340,425]);
    await touch('touchMove',[1050,425],[1090,425]);
    await settle();
    await touch('touchMove',[300,425],[340,425]);
    await settle();
    await touch('touchEnd');
    assert.ok(await run("Math.abs(map.getZoom()-oldZoom)<.001 && map.project(panAnchor).dist({x:550,y:355})<1"));
    console.log('PASS two-finger pan, moving pinch and continuous map browsing');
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
    await run('window.cameraWrites=0;map.panBy([31,-17],{duration:0});map.zoomTo(map.getZoom()+.35,{duration:0});void 0');
    assert.equal(await run('cameraWrites'),0,'camera writes wait for the wheel burst to settle');
    await wait('Math.abs(TrellisSpatial.scale(48.2,map.getZoom())-Math.pow(2,.35))<.001');
    await run('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
    const delta=await run('(()=>{const p=map.project([2.31,48.2]),pin=[...document.querySelectorAll(".trellis-map-pin")].find(b=>b.node.item?.cell===first);return Math.hypot(p.x-parseFloat(pin.style.left),p.y-parseFloat(pin.style.top))})()');
    assert.ok(delta<1,'pan / zoom alignment '+delta);
    await wait('cameraWrites===1 && Math.abs(lastCamera.zoom-map.getZoom())<.001');
    await run('window.priorCamera=window.lastCamera;window.staleCamera=true;g.zoomTo(1.5);void 0'); // CHANGE: stale personal data must not break native toolbar zoom.
    await wait('g.getSelectionCount()===0 && Math.abs(TrellisSpatial.scale(48.2,map.getZoom())-1.5)<.001');
    await run('new Promise(resolve=>setTimeout(resolve,250))');
    assert.ok(await run('window.staleCamera=false;!!window.priorCamera && window.lastCamera===window.priorCamera')); // NEW
    console.log('Testing bearings');
    for (const [cell,lon] of [['first',2.31],['second',2.31006]]) {
        await run('controller.focusCell('+cell+')');
        await wait('controller.focused()==='+cell);
        await run('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
        const distance=await run(`(()=>{const p=map.project([${lon},48.2]),pin=[...document.querySelectorAll(".trellis-map-pin")].find(b=>b.node.item?.cell===${cell});return Math.hypot(p.x-parseFloat(pin.style.left),p.y-parseFloat(pin.style.top))})()`);
        console.log(cell,distance,await run('[map.getBearing(),map.getZoom(),g.view.scale,g.container.scrollLeft,g.container.scrollTop]'));
        assert.ok(distance<1,'alignment '+distance);
    }
    assert.equal(await run('g.isCellSelectable(first)'),false);
    await run("controller.focusCell(third)");
    await wait('ui.currentPage===pages[1] && controller.focused()===third');
    await run("controller.focusCell(second)");
    await wait('ui.currentPage===pages[0] && controller.focused()===second');
    console.log('PASS cross-page focus');
    // Bring a neighbouring garden into view while the current garden is focused.
    await run("map.jumpTo({center:[2.31003,48.2],zoom:TrellisSpatial.zoom(48.2,.9)});void 0");
    await wait("controller.focused()===second && !!document.querySelector('.trellis-map-pin[data-kind=garden]:not([inert])')");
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
    await run("controller.focusCell(second);void 0");
    await wait('controller.focused()===second && !projectPin() && !map.isMoving()');
    assert.ok(await run('Math.abs(TrellisSpatial.scale(48.2,map.getZoom())-1)<.001 && map.getBearing()===0'));
    console.log('PASS country through garden popovers, pan and zoom to selected garden');
    // Two groups and three independent projects share a city and the exact same anchor.
    await run(`
        window.originalDirectory=trellisGardenCommunities;
        // The local community pin is the midpoint across all pages, not its first garden.
        const [[west,south],[east,north]]=TrellisSpatial.extent(TrellisSpatial.entries(ui,()=>true).map(i=>[i.a.lng,i.a.lat]));
        const shared={lng:(west+east)/2,lat:(south+north)/2};
        window.trellisGardenLibrary={list:async({scope})=>({gardens:scope==='map'?[1,2,3].map(i=>({
            diagramId:'independent-'+i,name:'Farm '+i,available:true,
            mapGardens:[{name:'Bed '+i,...shared}]
        })):[]})};
        window.trellisGardenCommunities={list:async()=>({communities:[...(await originalDirectory.list()).communities,
            {id:'remote',name:'Neighbors',gardens:[{diagramId:'shared',name:'Shared orchard',
                mapPreviews:[{...shared,visibility:'exact'}]}]}]})};
        window.dispatchEvent(new Event('online'));
        map.jumpTo({zoom:8,center:[2.31,48.2]});void 0;
    `);
    await wait("marker('city')?.querySelector('.trellis-pin-count').textContent==='5'");
    await run("marker('city').click()");
    assert.ok(await run("details().textContent.includes('2 communities · 3 independent projects')"));
    await run("details().querySelector('.trellis-map-project-zoom').click()");
    await wait("!map.isMoving() && marker('group')?.nodes.length===5");
    await run("marker('group').click()");
    assert.deepEqual(await run(`[...details().querySelectorAll('.trellis-pin-rows strong')].map(e=>e.textContent)`),['Communities','Projects']);
    assert.ok(await run("details().querySelector('.trellis-pin-list input').hidden"));
    await run(`
        [...details().querySelectorAll('.trellis-pin-rows button')].find(b=>b.textContent.includes('Farm 1')).click();
        details().querySelector('.trellis-map-project-zoom').click();
    `);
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
    await wait('controller.focused()===first');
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
    await wait('controller.active() && !controller.editing() && map.loaded() && !!marker("garden")');
    await run('window.originalMap=map;map.fire("webglcontextlost");void 0');
    await wait('map!==originalMap && map.loaded() && !controller.editing()');
    assert.equal(await run('map.getProjection().type'),'mercator');
    await run("window.cameraWrites=0;map.panBy([5,-3],{duration:0});window.finalZoom=map.getZoom();pick('Diagram');void 0");
    await wait('!controller.active()');
    assert.ok(await run('cameraWrites===1 && Math.abs(lastCamera.zoom-finalZoom)<.001'),'flush when leaving Map');
    await run('new Promise(resolve=>setTimeout(resolve,250))');
    assert.equal(await run('cameraWrites'),1,'no outstanding camera timer after leaving');
    console.log('PASS graphics loss recovery');
    await run("maplibregl.Map=class{constructor(){throw Error('No WebGL')}};pick('Map');void 0");
    await wait('!controller.editing() && document.querySelector(".trellis-map-notice").textContent.includes("Flat map")');
    await run('map.jumpTo({zoom:15});void 0');
    await wait('projectPin()?.style.opacity==="1"');
    assert.ok(await run("scrollAt(projectPin()) && map.getZoom()===15 && scrollAt(projectPin(),true) && Math.abs(map.getZoom()-15.5)<.001"));
    assert.equal(await run("projectPin().click();details().querySelector('.trellis-map-project-zoom').click();map.isEasing() || matchMedia('(prefers-reduced-motion: reduce)').matches"),true);
    await wait("!!marker('garden') && !map.isEasing() && !projectPin()");
    await run("controller.focusCell(first);void 0");
    await wait('controller.focused()===first && !map.isEasing() && !projectPin()');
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
