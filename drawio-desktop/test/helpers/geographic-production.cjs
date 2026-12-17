// NEW: production editor with a disposable saved project, actual toolbar commands and native map IPC.
const assert=require('node:assert/strict');
module.exports=async function geographicProduction(window,until){
    const run=code=>window.webContents.executeJavaScript(code);
    const wait=(code,label)=>until(()=>run(code),label,30000);
    await wait("!!smokeUi.editor.graph.__trellisGeographic","geographic controller");
    await run("Trellis.sharing.refresh()"); // NEW: open the accepted base before acquiring the edit.
    const state=await run(`(async()=>{

        window.addEventListener('error',event=>console.error('Map error',String(event.error?.stack || event.message))); // NEW: surface renderer stacks across Electron's serialization boundary.
        trellisIdentity.onStatus(status=>{if(status.session?.generation!==smokeIdentity.session.generation) console.error('Identity generation changed',status.reason || 'unknown',smokeIdentity.session.generation,status.session?.generation);}); // NEW
        window.addEventListener('trellisUsersSessionChanged',()=>{if(!Trellis.users.getCurrentUser()) console.error('Map membership changed',new Error().stack);}); // NEW
        const graph=smokeUi.editor.graph;
        const controller=graph.__trellisGeographic, selector=document.createElement('div');
        const dispose=controller.mount(selector);
        const pick=name=>Array.from(selector.querySelectorAll('button')).find(b=>b.textContent===name).click();
        // New projects start in Aerial. Capture a real diagram viewport for the round trip.
        pick('Diagram');
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        if(controller.active()) throw Error('Expected Diagram before measuring local viewport');
        const cell=TrellisSpatial.entries(smokeUi,()=>true)[0].cell;
        const drawing=graph.model.getDescendants(cell);
        const preview=TrellisFieldRuntime.renderGarden(graph,drawing);
        graph.setSelectionCell(cell);
        const anchor={v:1,lat:48.2,lng:2.31,bearing:27};
        const context=graph.__trellisEditContext; // CHANGE: use the same claim and transaction as placement.
        context.apply({cells:[cell],manualSources:[cell],includeAncestors:false},()=>graph.model.execute(new mxCellAttributeChange(cell,TrellisSpatial.key,JSON.stringify(anchor))));
        await context.whenSettled();
        window.geoSmoke={graph,cell,pick,controller,dispose,scale:graph.view.scale};
        return [preview.svg.nodeName,Number.isFinite(preview.x),cell.getAttribute(TrellisSpatial.key)];
    })()`);
    assert.equal(state[0].toLowerCase(),'svg');
    assert.ok(state[1] && state[2]);
    await run("new Promise((resolve,reject)=>smokeUi.getCurrentFile().save(false,()=>resolve(true),reject))"); // NEW: require a durable, authorised anchor before opening the map.
    await run("Trellis.sharing.refresh()"); // NEW: wait for the post-save accepted document before using native maps.
    await wait("!!Trellis.users.getCurrentUser()?.portableIdentityId && !smokeUi.getCurrentFile().isModified()","saved geographic membership"); // NEW
    assert.equal(await run("geoSmoke.cell=geoSmoke.graph.model.getCell(geoSmoke.cell.id);geoSmoke.scale=geoSmoke.graph.view.scale;geoSmoke.cell.getAttribute(TrellisSpatial.key)"),state[2]); // NEW
    const assertCleanPreview=async()=> {
        assert.deepEqual(await run('TrellisContentPolicy.diagnostics()'),[]);
        assert.equal(await run("!!document.querySelector('[data-trellis-content-notice]')"),false);
    };
    await assertCleanPreview();
    if (process.env.TRELLIS_GARDEN_WIZARD_TEST === '1') {
        try { await verifyWorkspaceNavigation(window,run,wait,true); }
        finally {
            await run("geoSmoke.dispose();void 0");
            await run("Trellis.sharing.whenHistoryPublished().then(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))))");
        }
        return;
    }
    await run("geoSmoke.pick('Map');void 0"); // CHANGE
    const browsing="geoSmoke.controller.active() && !geoSmoke.controller.editing() && !!document.querySelector('.trellis-map-pin[data-kind=garden]:not([inert])')";
    await wait(browsing,"garden preview");
    assert.ok(await run(`(async()=>{
        const {graph,cell}=geoSmoke, box=graph.container;
        const position=()=>{const pin=[...document.querySelectorAll('.trellis-map-pin')].find(n=>n.node.item?.cell===cell);return [parseFloat(pin.style.left),parseFloat(pin.style.top)]};
        const [x,y]=position(),zoom=graph.view.scale,r=box.getBoundingClientRect();
        const handled=!box.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,
            clientX:r.left+x,clientY:r.top+y,deltaX:16,deltaY:-24}));
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        const [u,v]=position();
        return handled && Math.abs(zoom-graph.view.scale)<.001 && Math.hypot(u-x+16,v-y-24)<1;
    })()`),'unmodified wheel pans the garden preview without zooming');
    await run("smokeUi.actions.get('zoomIn').funct();void 0");
    await wait("geoSmoke.controller.active() && !geoSmoke.graph.getSelectionCount()","native toolbar zoom");
    const prefs=await run("trellisMapStorage.request('list').then(data=>data.prefs)");
    assert.deepEqual(prefs,{streets:true,aerial:true,paused:false,override:false,streetsRadius:10000,aerialRadius:500});
    await run("geoSmoke.pick('Aerial');void 0");
    await wait(browsing,"shared geographic camera");
    // Target the project tier independently of bed dimensions.
    await run(`(() => {
        geoSmoke.pick('Map');
        geoSmoke.graph.zoomTo(TrellisSpatial.scale(48.2,TrellisMapHierarchy.zooms[4]));
    })()`);
    await wait("!geoSmoke.controller.editing() && document.querySelector('.trellis-map-pin[data-kind=project]:not([inert])')?.style.opacity==='1'","browse project pin");
    await assertCleanPreview();
    await run("geoSmoke.graph.zoomTo(.001);void 0");
    // Exercise the packaged clipboard handler while Ctrl is still down. Keyup clears the evidence.
    assert.deepEqual(await run(`(() => {
        const key=mxClient.IS_MAC?91:17;
        geoSmoke.control=type=>document.body.dispatchEvent(new KeyboardEvent(type,{keyCode:key,bubbles:true}));
        getSelection().removeAllRanges();
        geoSmoke.control('keydown');
        const pin=document.querySelector('.trellis-map-pin[data-kind=project]');
        const r=pin.getBoundingClientRect();
        const handled=!pin.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,
            clientX:r.left+8,clientY:r.top+r.height/2,ctrlKey:true,deltaY:-100}));
        const selected=getSelection().toString();
        const box=geoSmoke.graph.container;
        return [selected,!!box.querySelector(':scope > [contenteditable=true]'),handled];
    })()`),['',false,true]);
    const screenshot=await window.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true});
    const output=require('node:path').resolve(__dirname,'../../.test-artifacts/garden-home-production',String(process.pid),'map-ctrl-wheel.png');
    require('node:fs').writeFileSync(output,screenshot.toPNG());
    assert.equal(await run("getSelection().toString()"),'');
    await run("geoSmoke.control('keyup');void 0");
    await run("geoSmoke.controller.focusCell(geoSmoke.cell);void 0");
    await wait("geoSmoke.controller.focused()===geoSmoke.cell","return from map browsing");
    await run("geoSmoke.pick('Diagram');void 0");
    await wait("Math.abs(geoSmoke.graph.view.scale-geoSmoke.scale)<.001","local viewport restoration");
    await assertCleanPreview();
    // Exercise the native edit target without changing the OS clipboard or inserting a duplicate garden.
    assert.deepEqual(await run(`(() => {
        const {graph,cell,control}=geoSmoke;
        graph.setSelectionCell(cell);
        control('keydown');
        const input=document.activeElement;
        if (!input.isContentEditable || input.parentNode!==graph.container) return [false,false];
        const paste=smokeUi.pasteCells;
        let pasted=false;
        try {
            input.dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true}));
            const copied=getSelection().toString();
            const data=new DataTransfer();
            data.setData('text/plain',copied);
            smokeUi.pasteCells=(event,target)=>{
                pasted=target===input && event.clipboardData.getData('text/plain')===copied;
                mxEvent.consume(event);
            };
            input.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
            return [decodeURIComponent(copied).includes('mxGraphModel'),pasted];
        } finally {
            smokeUi.pasteCells=paste;
            control('keyup');
        }
    })()`),[true,true]);
    await verifyWorkspaceNavigation(window,run,wait);
    await run('geoSmoke.dispose();void 0');
    await run("Trellis.sharing.whenHistoryPublished().then(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))))"); // NEW: complete the restored diagram frame before requesting Quit.
    console.log('PASS production geographic editor, garden export, toolbar, native storage and local viewport');
};

async function verifyWorkspaceNavigation(window,run,wait,creationOnly=false) {
    const click=async expression=>{
        const point=await run(`(()=>{const node=${expression}; if(!node) return null;
            node.scrollIntoView({block:'nearest',inline:'nearest'});
            const r=node.getBoundingClientRect();
            return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};
        })()`);
        assert.ok(point,expression);
        await press(point);
    };
    const press=async point=>{
        for(const type of ['mouseMove','mouseDown','mouseUp'])
            window.webContents.sendInputEvent({...point,type,button:'left',clickCount:1});
        await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
    };
    const overlay=".trellis-map-hud .trellis-root-module-overlay";
    const menu=async()=>{
        const point=await run(`(()=>{
            const g=geoSmoke.graph, box=g.container, r=box.getBoundingClientRect();
            for(let x=r.width-55;x>0;x-=40) for(let y=155;y<r.height-60;y+=40) {
                const p={x:Math.round(r.left+x),y:Math.round(r.top+y)};
                const node=document.elementFromPoint(p.x,p.y);
                if(node?.closest('.trellis-map-host') || box.contains(node) && !g.getCellAt(x+box.scrollLeft,y+box.scrollTop)) return p;
            }
        })()`);
        assert.ok(point,'empty canvas available');
        await press(point);
        await wait(`!!document.querySelector('${overlay}')?.offsetWidth`,'empty canvas creation menu');
        assert.equal(await run(`Array.from(document.querySelectorAll('[data-trellis-selection-control]'))
            .some(node=>node.checkVisibility({visibilityProperty:true}))`),false,'creation displaces garden controls');
    };
    const button=(selector,label)=>`Array.from(document.querySelectorAll('${selector} button')).find(b=>b.textContent.trim()==='${label}')`;
    const segment=name=>`document.querySelector('.trellis-garden-workspace-${name}')`;
    await run(`geoSmoke.errors=[]; window.addEventListener('error',e=>geoSmoke.errors.push(e.message));
        // Camera movement dismisses the creation menu. Observe the real camera before clicking again.
        const createMap=TrellisMap.create;
        TrellisMap.create=async(...args)=>{
            const engine=await createMap(...args);
            geoSmoke.map=engine.map;
            return engine;
        };
        geoSmoke.camera=()=>[geoSmoke.map.getCenter().lng,geoSmoke.map.getCenter().lat,geoSmoke.map.getZoom()];
        geoSmoke.count=()=>TrellisSpatial.entries(smokeUi,()=>true).length;
        geoSmoke.initial=geoSmoke.count();geoSmoke.pick('Map');void 0`);
    const browsing="geoSmoke.controller.active() && !geoSmoke.graph.getSelectionCount() && !!document.querySelector('.trellis-map-pin') && geoSmoke.map && !geoSmoke.map.isEasing()";
    await wait(browsing,'ready to create a second garden');
    await menu();
    await click(button(overlay,'Create a new garden'));
    await click(button('.trellis-map-explore form','Cancel'));
    assert.ok(await run('geoSmoke.count()===geoSmoke.initial'));
    await wait(browsing+" && !document.querySelector('.trellis-map-explore form')",'restored after cancel');
    await menu();
    await click(button(overlay,'Create a new garden'));
    const draft=await run(`['Latitude','Longitude'].map(name=>document.querySelector('.trellis-map-explore form input[aria-label="'+name+'"]').valueAsNumber)`);
    await run(`Array.from(document.querySelectorAll('.trellis-map-explore form button')).find(b=>!b.hidden && /Use project climate|Save pin only/.test(b.textContent))?.click();void 0`);
    await click(button('.trellis-map-explore form','Continue'));
    await wait("!!document.querySelector('.trellis-setup [data-setup-next]')?.offsetWidth",'garden setup from placement');
    assert.ok(await run('geoSmoke.count()===geoSmoke.initial'));
    await click("document.querySelector('.trellis-setup [data-setup-next]')");
    await click(button('.trellis-setup','Create Garden'));
    await wait('geoSmoke.count()===geoSmoke.initial+1 && geoSmoke.controller.focused() && geoSmoke.controller.focused().id!==geoSmoke.cell.id','new garden on map');
    console.log('PASS geographic creation and cancellation');
    await run('geoSmoke.newId=geoSmoke.controller.focused().id;void 0');
    const anchor=await run("JSON.parse(geoSmoke.controller.focused().getAttribute(TrellisSpatial.key))");
    assert.ok(Math.abs(anchor.lat-draft[0])<1e-9 && Math.abs(anchor.lng-draft[1])<1e-9);
    for(const name of ['Map','Aerial']) {
        await run(`geoSmoke.pick('${name}');void 0`);
        for(const workspace of ['tasks','team','roadmap']){
            await wait(`!!${segment(workspace)}?.offsetWidth`,'workspace switcher');
            await wait("!geoSmoke.map.isEasing()",'settled garden camera');
            const camera=await run('geoSmoke.camera()');
            await click(segment(workspace));
            await wait(`geoSmoke.controller.returnView()==='${name}' && ${segment(workspace)}.getAttribute('aria-pressed')==='true'
                && !!geoSmoke.graph.view.getState(geoSmoke.graph.getSelectionCell())`,name+' '+workspace);
            assert.ok(await run("geoSmoke.graph.__trellisGardenDashboard.resolveContext().moduleCell?.id===geoSmoke.newId"));
            assert.equal(await run("!!document.querySelector('.trellis-dashboard-map-return')"),false);
            if (workspace==='tasks') {
                await run("geoSmoke.graph.view.setScale(.05);void 0");
                await wait(`document.querySelector('.trellis-view-switch>button')?.offsetWidth && document.querySelector('.trellis-view-switch>button').textContent==='Switch to ${name}'`,'workspace map shortcut');
                await click("document.querySelector('.trellis-view-switch>button')");
                await wait("geoSmoke.controller.active() && !geoSmoke.controller.returnView()",'workspace map restored');
            } else {
                await click(segment('garden'));
            }
            await wait('geoSmoke.controller.focused()?.id===geoSmoke.newId','back to new garden');
            if (workspace==='tasks') {
                const restored=await run('geoSmoke.camera()');
                assert.ok(restored.every((v,i)=>Math.abs(v-camera[i])<1e-6),'workspace shortcut restores the camera');
            }
        }
        console.log('PASS '+name+' companion navigation');
    }
    if (creationOnly) {
        await run("geoSmoke.pick('Diagram');void 0");
        await wait("!geoSmoke.controller.active() && !smokeUi.getCurrentFile().isModified()", "new garden saved");
        await run("Trellis.sharing.refresh()");
        assert.deepEqual(await run("JSON.parse(geoSmoke.graph.model.getCell(geoSmoke.newId)?.getAttribute(TrellisSpatial.key))"),anchor);
        assert.deepEqual(await run('geoSmoke.errors'),[]);
        return;
    }
    await run("geoSmoke.graph.zoomTo(.001);void 0");
    await wait("!geoSmoke.controller.editing() && document.querySelector('.trellis-map-pin[data-kind=project]:not([inert])')?.style.opacity==='1'","zoomed-out workspace menu");
    await menu();
    await click(button(overlay,'Add Module'));
    await wait("!!geoSmoke.controller.returnView()",'standalone diagram');
    await run("geoSmoke.graph.view.setScale(.05);void 0");
    await wait("!!document.querySelector('.trellis-view-switch>button')?.offsetWidth",'standalone return at page fit');
    assert.equal(await run("!!document.querySelector('.trellis-dashboard-map-return')"),false);
    await click("document.querySelector('.trellis-view-switch>button')");
    await wait("geoSmoke.controller.active() && !geoSmoke.controller.editing() && document.querySelector('.trellis-map-pin[data-kind=project]:not([inert])')?.style.opacity==='1'","return from standalone module");
    await run("geoSmoke.controller.focusCell(geoSmoke.graph.model.getCell(geoSmoke.newId));void 0");
    await wait('geoSmoke.controller.focused()?.id===geoSmoke.newId','focus placed garden');
    assert.deepEqual(await run('geoSmoke.errors'),[]);
    await run("new Promise((resolve,reject)=>smokeUi.getCurrentFile().save(false,()=>resolve(true),reject))");
    await run('Trellis.sharing.refresh()');
    assert.deepEqual(await run("JSON.parse(geoSmoke.graph.model.getCell(geoSmoke.newId)?.getAttribute(TrellisSpatial.key))"),anchor);
}
