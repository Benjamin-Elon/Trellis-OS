// Opt-in public-city smoke. Both launches use the real editor, membership and network filters.
const assert=require('node:assert/strict');
const {session}=require('electron');
module.exports=async function maps({window,until,phase,fullImage}) {
    const run=code=>window.webContents.executeJavaScript(code);
    const wait=(code,label)=>until(()=>run(code),label,60000);
    const mapSession=session.fromPartition('trellis-regional-maps',{cache:false});
    const offline=phase==='offline';
    if(offline) mapSession.enableNetworkEmulation({offline:true});
    else {
        await assert.rejects(session.defaultSession.fetch('https://example.invalid/'),/BLOCKED_BY_CLIENT/);
        console.log('PASS unrelated HTTPS blocked in default session');
    }
    await wait("trellisIdentity.getSession().then(s=>!!s?.identityId)",'map fixture login');
    await run(`(()=>{
        const create=TrellisMap.create;
        TrellisMap.create=async function(host,...rest){
            const engine=await create(host,...rest);
            if(host.classList.contains('trellis-map-host')) window.productionMap=engine.map;
            return engine;
        };
    })()`);
    if(!offline) {
        await run(`(async()=>{
            const garden=await trellisGardenLibrary.create({name:'Map test',fullImage:${JSON.stringify(fullImage)}});
            window.openingMap=TrellisGardenHome.openPath(smokeUi,garden.path,{starterPending:true});
        })()`);
        await wait('!!smokeUi.dialog?.container.querySelector("[data-trellis-quickstart=settings-save]")','map starter settings');
        await run(`(()=>{
            const panel=smokeUi.dialog.container;
            const search=panel.querySelector('.trellis-city-popup input');
            panel.querySelector('.trellis-location-modes button:first-child').click();search.value='Buenos';search.dispatchEvent(new Event('input'));
            search.closest('.trellis-city-popup').querySelector('.trellis-city-tree button').click();
            const units=panel.querySelector('[data-trellis-quickstart=settings-units]');
            units.value='metric';units.dispatchEvent(new Event('change',{bubbles:true}));
            if(panel.querySelectorAll('.trellis-location').length!==1 ||
                panel.querySelector('.trellis-location-map,[data-setup-maps],.trellis-offline,[aria-label="Canvas view"]'))
                throw Error('Unexpected setup location or map controls');
        })()`);
        await run("document.querySelector('[data-setup-next]').click();document.querySelector('[data-setup-next]').click();smokeUi.dialog.container.querySelector('[data-trellis-quickstart=settings-save]').click();void 0");
        assert.ok(await run('openingMap'));
    } else {
        await run(`(async()=>{
            const entry=(await trellisGardenLibrary.list()).gardens.find(g=>g.name==='Map test');
            if(!entry) throw Error('Missing saved fixture');
            await TrellisGardenHome.openPath(smokeUi,entry.path);
        })()`);
    }
    await run('smokeUi.editor.graph.__trellisQuickstart?.close();void 0');
    await wait("!!window.productionMap && smokeUi.editor.graph.__trellisGeographic.active()",'automatic geographic view');
    assert.equal(await run("productionMap.getLayoutProperty('overview','visibility')"),'visible');
    assert.ok(await run(`(()=>{
        const g=TrellisSpatial.entries(smokeUi,()=>true)[0],c=productionMap.getCenter();
        const record=TrellisProjectLocation.gardenRecord(g.cell);
        return record.useProject && record.approximate && Math.abs(c.lat-g.a.lat)<.001 && Math.abs(c.lng-g.a.lng)<.001;
    })()`));
    if(!offline) {
        // Observe files first. A list/status IPC can itself start a job.
        const fs=require('node:fs'),path=require('node:path');
        const dir=path.join(require('electron').app.getPath('userData'),'trellis-maps');
        await until(()=>fs.existsSync(dir) && fs.readdirSync(dir,{recursive:true}).some(f=>f.endsWith('.pbf')),'automatic street download',60000);
        await run("TrellisSettings.open(smokeUi,{tab:'device'});void 0");
        const panel="smokeUi.dialog?.container.querySelector('.trellis-offline')";
        await wait(panel+"?.querySelector('[name=retry]').textContent==='Downloading…'",'automatic download in Settings');
        await run(panel+".querySelector('[name=pause]').click()");
        await wait(panel+"?.querySelector('[name=pause]').textContent==='Resume'",'pause through Settings');
        const paused=await run("trellisMapStorage.request('status')");
        assert.ok(paused.prefs.paused && !paused.active && paused.layers.streets.remaining>0);
        await run(panel+".querySelector('[name=retry]').click()");
        await wait(panel+"?.querySelector('[name=retry]').textContent==='Downloading…'",'one manual download');
        const started=await run("trellisMapStorage.request('status')");
        assert.equal(started.mode,'manual');
        assert.ok(started.prefs.paused);
        let previous=0,events=0;
        await until(async()=>{
            const s=await run("trellisMapStorage.request('status')");
            const count=s.layers.streets.complete+s.layers.aerial.complete;
            if(!s.active) {
                console.log('Final layers',s.layers,s.status);
                assert.equal(s.layers.streets.state,'complete');
                assert.equal(s.layers.streets.remaining,0);
                assert.ok(['complete','unavailable'].includes(s.layers.aerial.state));
                assert.ok(s.prefs.paused && events>=3);
                return true;
            }
            assert.equal(s.mode,'manual');
            if(count>=previous+25 || !previous) {
                console.log('Manual download',count,'tiles');
                previous=count;
                await run("navigator.connection.dispatchEvent(new Event('change'))");
                events++;
            }
            await new Promise(resolve=>setTimeout(resolve,800));
        },'complete default coverage with network notifications',1800000);
        await wait(panel+"?.querySelector('[name=pause]').textContent==='Resume'",'automatic pause preserved after completion');
        assert.deepEqual(await run(`(()=>{
            const dialog=smokeUi.dialog.container;
            dialog.querySelector('[role=tab][data-settings-tab=preferences]').click();
            const controls=dialog.querySelector('[aria-label="Canvas view"]');
            const selected=()=>controls.querySelector('[aria-pressed=true]').textContent;
            const views=[selected()];
            for(const name of ['Diagram','Map','Aerial']){
                [...controls.querySelectorAll('button')].find(b=>b.textContent===name).click();
                views.push(selected());
            }
            return views;
        })()`),['Aerial','Diagram','Map','Aerial']);
        await assert.rejects(mapSession.fetch('https://example.invalid/'),/BLOCKED_BY_CLIENT/);
        console.log('PASS unrelated HTTPS blocked in map session');
    }
    const state=await run("trellisMapStorage.request('status')");
    console.log('Cache',phase,state.layers.streets,state.status);
    assert.equal(state.prefs.streetsRadius,10000);
    assert.equal(state.prefs.aerialRadius,500);
    assert.ok(state.layers.streets.complete);
    assert.equal(state.layers.streets.remaining,0);
    assert.ok(state.prefs.paused);
    if(offline) {
        await wait("!!productionMap.getLayer('local-roads')",'cached street layer');
        await run("productionMap.jumpTo({zoom:15.3});void 0");
        const count=await wait("productionMap.queryRenderedFeatures({layers:['local-roads','local-transportation']}).length",'offline roads');
        console.log('PASS offline rendered street features',count);
    }
};
