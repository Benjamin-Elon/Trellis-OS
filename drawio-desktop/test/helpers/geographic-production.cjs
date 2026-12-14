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
    await run("geoSmoke.pick('Map');void 0"); // CHANGE
    await wait("geoSmoke.controller.editing()===geoSmoke.cell","geographic edit activation");
    await run("smokeUi.actions.get('zoomIn').funct();void 0");
    await wait("geoSmoke.graph.view.scale>1.01","native toolbar zoom");
    const storage=await run("trellisMapStorage.request('list').then(data=>({bytes:data.bytes,enabled:data.prefs.aerial||data.prefs.streets}))");
    assert.deepEqual(storage,{bytes:0,enabled:false});
    await run("geoSmoke.pick('Aerial');void 0");
    await wait("geoSmoke.controller.editing()===geoSmoke.cell","shared geographic selection");
    await run("geoSmoke.pick('Diagram');geoSmoke.dispose();void 0");
    await wait("Math.abs(geoSmoke.graph.view.scale-geoSmoke.scale)<.001","local viewport restoration");
    await run("Trellis.sharing.whenHistoryPublished().then(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))))"); // NEW: complete the restored diagram frame before requesting Quit.
    console.log('PASS production geographic editor, garden export, toolbar, native storage and local viewport');
};
