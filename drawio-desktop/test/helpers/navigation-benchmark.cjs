// Run via node test/helpers/navigation-benchmark.cjs <label> [--smoke] [--dense-only | --skip-dense | --maps].
const fs = require('node:fs');
const path = require('node:path');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
if (require.main === module) {
    const label = process.argv[2];
    if (!/^[a-z0-9-]+$/i.test(label || '')) throw Error('Provide a run label');
    const { launchElectronFixture } = require('./electron-shutdown.cjs');
    const project = path.resolve(__dirname,'../..');
    const maps=process.argv.includes('--maps');
    const denseOnly = process.argv.includes('--dense-only'), skipDense = process.argv.includes('--skip-dense');
    if (denseOnly && skipDense) throw Error('Choose one scene filter');
    const replay = process.env.NAV_SOURCES && stageSources(project,process.env.NAV_SOURCES);
    async function launch(name,dense) {
        const fixture = launchElectronFixture([path.join(__dirname, 'module-clusters-production-electron.cjs'), '--navigation-benchmark'],
            { timeout: 1210000, env: { ...process.env, NAV_LABEL: name, NAV_MAPS:maps?'1':'0', NAV_SMOKE: process.argv.includes('--smoke') ? '1' : '0',
                NAV_REPLAY:replay || '', NAV_DENSE: dense ? '1' : '0' } });
        fixture.child.stdout.on('data', data => process.stdout.write(data));
        fixture.child.stderr.on('data', data => process.stderr.write(data));
        const result=await fixture.result;
        if (result.error) throw result.error;
        if (result.status!==0) throw Error('Navigation run failed for '+name+' in '+fixture.directory);
    }
    async function main() {
        if (maps) return launch(label,false);
        if (!denseOnly) await launch(label,false);
        if (!skipDense) await launch(denseOnly ? label : label+'-dense',true);
        if (replay && path.dirname(replay)===path.join(project,'.test-artifacts/navigation'))
            fs.rmSync(replay,{recursive:true,maxRetries:3});
    }
    main().catch(error=>{ console.error(error); process.exitCode=1; });
}

// Executed in the renderer of the disposable, authenticated production app.
async function setup(denseOnly,maps) {
    const ui = smokeUi, graph = ui.editor.graph, model = graph.model, box = graph.container;
    const geo = graph.__trellisGeographic, selector = document.createElement('div');
    if (!graph.__trellisOverlayViewport || !graph.__gardenBedsInstalled) throw Error('Missing production plugins');
    geo.mount(selector);
    const pick = name => [...selector.querySelectorAll('button')].find(b => b.textContent === name).click();
    pick('Diagram');
    let software=false,backend;
    if (maps) {
        const create=TrellisMap.create;
        TrellisMap.create=async (host,storage,notice,level)=>{
            const engine=await create(host,storage,notice,software?2:level);
            if(host.closest('.trellis-map-host'))
                backend=engine.map.capabilities?.backend || (engine.map.panBy?'MapLibre':'Software');
            return engine;
        };
    }
    await Trellis.sharing.whenDocumentReady();
    await Trellis.sharing.whenEditingReady();
    graph.__trellisQuickstart?.setPreferences({automatic:false,readAloud:false});
    while (ui.dialog) ui.hideDialog();
    const owner = Trellis.users.getCurrentUser().id;
    const value = attrs => {
        const node = mxUtils.createXmlDocument().createElement('object');
        for (const [key, val] of Object.entries({trellis_owner_user_id:owner, ...attrs})) node.setAttribute(key,String(val));
        return node;
    };
    async function edit(cell, fn) {
        await Trellis.sharing.whenEditingReady();
        graph.__trellisEditContext.apply({cells:[cell],kind:'manual'},fn);
        await Trellis.sharing.settleObjectEdits({release:true});
        if (ui.getCurrentFile().isModified()) await new Promise((resolve,reject)=>ui.getCurrentFile().save(false,resolve,reject));
        await Trellis.sharing.whenHistoryPublished();
    }
    const garden = () => model.getCell('nav-garden');
    async function build(count) {
        graph.clearSelection();
        if (count && !garden()) {
            const layer = graph.getDefaultParent();
            await edit(layer, () => graph.insertVertex(layer,'nav-garden',value({garden_module:1,label:'Navigation',trellis_reference_pending:1,
                // Keep the dedicated dense benchmark in Diagram even if a delayed
                // zoom burst crosses the application's automatic map threshold.
                ...(!denseOnly && {[TrellisSpatial.key]:JSON.stringify({v:1,lat:48.2,lng:2.31,bearing:0})})}),10,10,2020,1450,'swimlane;module=1;module_margin=0;verticalAlign=top;'));
            const definitions = await graph.__trellisReferences.initialize(garden());
            const city = (await trellisGardenLibrary.cities()).cities[0];
            definitions.finalize(city.cityId);
            await edit(garden(), () => {
                definitions.apply();
                TrellisProjectLocation.write(ui,TrellisProjectLocation.capture(city.cityId,definitions.store));
            });
        }
        if (count) {
            const first = model.getCell('nav-bed-0') ? 20 : 0;
            console.log('CLUSTER_STAGE: constructing '+count+' beds');
            await edit(garden(), () => {
                const year = TrellisPreferences.gardenView(ui).getYear(garden());
                const additions=[];
                for (let i=first;i<count;i++) {
                    const x=10+i%10*200, y=42+Math.floor(i/10)*140;
                    if (first) {
                        // Clone the accepted native planting, including its ten real tiles.
                        const [bed,group]=model.cloneCells([model.getCell('nav-bed-0'),model.getCell('nav-plant-0')],true);
                        bed.id='nav-bed-'+i; bed.geometry.x=x; bed.geometry.y=y;
                        bed.setAttribute('label','Bed '+i);
                        bed.setAttribute('user_bed_name','Bed '+i);
                        group.id='nav-plant-'+i; group.geometry.x=x+10; group.geometry.y=y+25;
                        for (const [j,child] of group.children.entries()) child.id=group.id+'-tile-'+j;
                        additions.push(bed,group);
                        continue;
                    }
                    graph.insertVertex(garden(),'nav-bed-'+i,value({garden_bed:1,user_bed_name:'Bed '+i,label:'Bed '+i}),x,y,190,135,'verticalAlign=top;fillColor=#f6f7ef;');
                    const group=graph.insertVertex(garden(),'nav-plant-'+i,value({tiler_group:1,plant_name:'Radish',plant_abbr:'RAD',spacing_cm:30,
                        bed_auto_fit:0,season_start_year:year,plant_circle_detail_mode:'expanded'}),x+10,y+25,170,102,'fillColor=none;verticalAlign=top;');
                    USL.tiler.retileGroup(graph,group);
                }
                if (additions.length) graph.addCells(additions,garden());
                console.log('CLUSTER_STAGE: accepting '+count+' beds');
            });
            graph.__trellisModules.clusters.revealCell(garden());
            graph.foldCells(false,false,[garden()]);
        }
        graph.__trellisQuickstart?.close();
        const states = graph.view.states.getValues();
        return {beds:states.filter(s=>s.cell.getAttribute?.('garden_bed')==='1').length,
            plants:states.filter(s=>s.cell.getAttribute?.('plant_tiler')==='1').length, scrollbars:graph.scrollbars};
    }
    function reset(count,mode) {
        if (mode==='Diagram') {
            graph.view.setScale(count===100 ? .5 : .8);
            if (count) graph.view.getState(model.getCell('nav-bed-'+(count===20?14:54))).shape.node.scrollIntoView({block:'center',inline:'center'});
            else { box.scrollLeft=(box.scrollWidth-box.clientWidth)/2; box.scrollTop=(box.scrollHeight-box.clientHeight)/2; }
            while(ui.dialog) ui.hideDialog();
        } else geo.focusCell(garden());
    }
    let stats, previous, frame, observer, snapshot;
    function editingState() {
        const context=Trellis.sharing.context(), undo=ui.editor.undoManager;
        return {
            root:model.getRoot(), file:ui.getCurrentFile(), modified:ui.getCurrentFile().isModified(),
            actor:context.userId, generation:context.documentGeneration, sharing:graph.__trellisSharing,
            history:undo?.history?.length, cursor:undo?.indexOfNextAdd,
            selection:JSON.stringify(graph.getSelectionCells().map(cell=>cell.id))
        };
    }
    function count(key) { if (stats) stats[key]++; }
    for (const [obj,name,key] of [[graph,'refresh','refresh'],[graph.view,'validate','validate'],[graph.view,'scaleAndTranslate','moves']]) {
        const original=obj[name];
        obj[name]=function (...args) {
            count(key);
            if (name==='refresh' && args[0]?.getAttribute?.('garden_bed')==='1') count('bedRefresh');
            return original.apply(this,args);
        };
    }
    graph.addListener('zoomPreview',()=>count('preview'));
    const scale = (_,event)=>{ if (event.getProperty('previousScale')!==graph.view.scale) count('commit'); };
    graph.view.addListener(mxEvent.SCALE,scale);
    graph.view.addListener(mxEvent.SCALE_AND_TRANSLATE,scale);
    box.addEventListener('scroll',()=>count('scroll'));
    model.addListener(mxEvent.CHANGE,()=>count('changes'));
    function tick(t) {
        if (previous!=null) stats.deltas.push(t-previous);
        previous=t;
        frame=requestAnimationFrame(tick);
    }
    function start() {
        snapshot=editingState();
        stats={backend,geographic:geo.active(),nativeScroll:graph.scrollbars,refresh:0,validate:0,bedRefresh:0,moves:0,preview:0,commit:0,scroll:0,changes:0,overlayWrites:0,deltas:[]};
        observer=new MutationObserver(records=>{
            for (const r of records) if (r.target.closest?.('[data-trellis-overlay-owner],.trellis-diagram-guides,.trellis-map-pin')) stats.overlayWrites++;
        });
        observer.observe(box.parentNode,{subtree:true,attributes:true,attributeFilter:['style','transform']});
        previous=null;
        const r=box.getBoundingClientRect();
        return new Promise(resolve=>requestAnimationFrame(t=>{
            tick(t);
            resolve({x:Math.round(r.left+box.clientWidth*.57),y:Math.round(r.top+box.clientHeight*.52)});
        }));
    }
    async function stop() {
        await new Promise(resolve=>requestAnimationFrame(resolve));
        cancelAnimationFrame(frame);
        observer.disconnect();
        const result=stats;
        result.endedGeographic=geo.active();
        stats=null;
        const after=editingState();
        for (const key of Object.keys(snapshot))
            if (snapshot[key]!==after[key]) throw Error('Navigation changed '+key);
        if (result.changes) throw Error('Navigation edited the model');
        return result;
    }
    // Separate the preview and settled graph work from native wheel delivery.
    // Chromium can merge or delay wheel packets while the renderer is blocked.
    async function zoomSample(inward) {
        const scale=graph.view.scale;
        await start();
        for(let i=0;i<6;i++) {
            graph.lazyZoom(inward,true,-1,1.04);
            await new Promise(resolve=>requestAnimationFrame(resolve));
        }
        const preview=await stop();
        await start();
        const before=performance.now();
        graph.lazyZoom(inward,true,0,1);
        while (graph.view.scale===scale && performance.now()-before<3000) {
            await new Promise(resolve=>requestAnimationFrame(resolve));
        }
        const commit=await stop();
        return {preview,commit,scale,settled:graph.view.scale};
    }
    window.navBench={build,reset,start,stop,pick,zoomSample,fallback:value=>{software=value;},browsing:()=>geo.active() && !geo.editing() && !!document.querySelector(".trellis-map-pin"),diagram:()=>!geo.active()};
    return true;
}

module.exports = async function benchmark({win,run,project,until}) {
    const dir=path.join(project,'.test-artifacts/navigation');
    fs.mkdirSync(dir,{recursive:true});
    const smoke=process.env.NAV_SMOKE==='1', rows=[];
    const debug=win.webContents.debugger;
    if (!debug.isAttached()) debug.attach('1.3');
    const send=(name,params)=>debug.sendCommand(name,params);
    await send('Emulation.setFocusEmulationEnabled',{enabled:true});
    await send('Profiler.enable');
    win.setContentSize(1360,860);
    const invoke=(fn,...args)=>run('navBench.'+fn+'(...'+JSON.stringify(args)+')');
    const maps=process.env.NAV_MAPS==='1';
    await run('('+setup.toString()+')('+(process.env.NAV_DENSE==='1')+','+maps+')');
    await until(()=>invoke('diagram'),'navigation Diagram');
    async function trial(beds,mode,index) {
        if (mode==='Diagram') {
            if (!await invoke('diagram')) {
                await invoke('pick','Diagram');
                await until(()=>invoke('diagram'),'settled Diagram');
            }
            await run('smokeUi.editor.graph.clearSelection();void 0');
        }
        await invoke('reset',beds,mode);
        await wait(800);
        const durations={Layout:0,UpdateLayoutTree:0,Paint:0,FunctionCall:0}, trace={dropped:0};
        const collect=(_event,name,data)=>{
            if (name!=='Tracing.dataCollected') return;
            for (const e of data.value) {
                if (e.name==='DroppedFrame') trace.dropped++;
                if (e.ph==='X' && Object.hasOwn(durations,e.name)) durations[e.name]+=e.dur/1000;
            }
        };
        debug.on('message',collect);
        await send('Profiler.start');
        await send('Tracing.start',{categories:'devtools.timeline,benchmark',transferMode:'ReportEvents'});
        const point=await invoke('start');
        const wheel=(dx,dy,zoom=false)=>win.webContents.sendInputEvent({type:'mouseWheel',...point,deltaX:dx,deltaY:dy,canScroll:true,modifiers:zoom?['control']:[]});
        const start=performance.now(), length=index===0 || smoke ? 2000 : 10000;
        // A fixed sequence of balanced strokes, with deceleration, reversals and two zoom commits.
        for (let i=0;i<1000;i++) {
            const delay=start+i*length/1000-performance.now();
            if (delay>0) await wait(delay);
            if (i<700) {
                if (length<10000 && i%5) continue;
                const sign=i%100<50?1:-1;
                const step=sign*(i<400?3:Math.ceil(6*(1-i%50/50)));
                wheel(i<200 || i>=400?step:0,i>=200?step:0);
            } else if ([710,715,720,850,855,860].includes(i)) wheel(0,mode==='Diagram' && i<800?60:-30,true);
        }
        const row=await invoke('stop');
        if (maps && (!row.geographic || !row.backend || !row.deltas.length))
            throw Error('Missing geographic renderer or timing samples');
        const {profile}=await send('Profiler.stop');
        // Count each sample once, attributing native work to its nearest plugin caller.
        const parents=new Map(), nodes=new Map(profile.nodes.map(n=>[n.id,n]));
        for (const n of profile.nodes) for(const child of n.children||[]) parents.set(child,n.id);
        row.plugins={};
        for (const [i,sample] of profile.samples.entries()) {
            for (let id=sample;id;id=parents.get(id)) {
                const url=nodes.get(id).callFrame.url;
                if (!/garden_planner_plugins\/|\/trellis-[^/]+\.js/.test(url)) continue;
                const key=url.split('/').pop().split('?')[0];
                row.plugins[key]=(row.plugins[key]||0)+profile.timeDeltas[i]/1000;
                break;
            }
        }
        row.pluginMs=Object.values(row.plugins).reduce((a,b)=>a+b,0);
        const complete=new Promise(resolve=>{
            function listener(_event,name) {
                if (name==='Tracing.tracingComplete') { debug.removeListener('message',listener);resolve(); }
            }
            debug.on('message',listener);
        });
        await send('Tracing.end'); await complete; debug.removeListener('message',collect);
        const dt=row.deltas, sorted=[...dt].sort((a,b)=>a-b);
        const metrics={beds,mode,index, ...row,...trace,...durations, fps:1000*dt.length/dt.reduce((a,b)=>a+b,0),
            p95:sorted[Math.ceil(dt.length*.95)-1],stalls:dt.filter(t=>t>50.01).length,missed:dt.reduce((n,t)=>n+Math.max(0,Math.round(t*.06)-1),0)};
        console.log('NAV',JSON.stringify({...metrics,deltas:dt.length,plugins:undefined}));
        if (index && (row.geographic!==(mode!=='Diagram') || row.endedGeographic!==row.geographic || row.changes))
            throw Error('Unexpected view transition or edit during navigation');
        if (index) {
            rows.push(metrics);
            fs.writeFileSync(path.join(dir,process.env.NAV_LABEL+'.json'),JSON.stringify(rows,null,2));
        }
    }
    for (const beds of maps ? [20,100] : process.env.NAV_DENSE==='1' ? [0,20,100] : [0,20]) {
        const scene=await invoke('build',beds);
        console.log('SCENE',JSON.stringify(scene));
        if (scene.beds!==beds || scene.plants!==beds*10) throw Error('Unexpected scene '+JSON.stringify(scene));
        if (process.env.NAV_DENSE==='1' && beds!==100) continue;
        if (maps) {
            for (const fallback of [false,true]) {
                await invoke('fallback',fallback);
                for (const mode of ['Map','Aerial']) {
                    await invoke('pick',mode);
                    await until(()=>invoke('browsing'),'navigation '+mode);
                    for (let index=0;index<=(smoke?1:3);index++) await trial(beds,mode,index);
                }
                await invoke('pick','Diagram');
                await until(()=>invoke('diagram'),'navigation return');
                await wait(500);
            }
            continue;
        }
        for (const mode of beds===20?['Diagram','Map','Aerial']:['Diagram']) {
            if (mode!=='Diagram') {
                await invoke('pick',mode);
                await until(()=>invoke('browsing'),'navigation '+mode);
            }
            for (let index=0;index<=(smoke?1:3);index++) await trial(beds,mode,index);
            if (mode==='Diagram') {
                const zoom=[];
                for (const inward of [true,false]) zoom.push(await invoke('zoomSample',inward));
                fs.writeFileSync(path.join(dir,process.env.NAV_LABEL+'-zoom-'+beds+'.json'),JSON.stringify(zoom,null,2));
            }
        }
        await invoke('pick','Diagram');
        await until(()=>invoke('diagram'),'navigation return');
    }
    debug.detach();
};

// Replay saved scripts in a private app copy so production resource and network
// policies are identical to the live run and the checkout is never modified.
function stageSources(project, label) {
    if (!/^[a-z0-9-]+$/i.test(label)) throw Error('Invalid navigation snapshot');
    const root = path.join(project,'.test-artifacts/navigation',label+'-sources');
    const scripts=fs.readdirSync(root).filter(n=>n.endsWith('.js'));
    if (!scripts.includes('Garden_Beds.js')) throw Error('Missing bed renderer');
    const replay=fs.mkdtempSync(path.join(path.dirname(root),'app-'));
    for (const dir of ['package.json','src','drawio/src/main/webapp','trellis_database','vendor','trellis_seed.config.json'])
        fs.cpSync(path.join(project,dir),path.join(replay,dir),{recursive:true});
    const web = path.join(replay,'drawio/src/main/webapp');
    for (const name of scripts) {
        const file = path.join(web,name.startsWith('trellis-') ? 'js' : 'plugins/garden_planner_plugins',name);
        if (!fs.existsSync(file)) throw Error('Unknown script '+name);
        fs.copyFileSync(path.join(root,name),file);
    }
    return replay;
}
