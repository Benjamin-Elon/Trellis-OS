/** Isolated renderer check. Run using Electron, not an open garden. */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs'), path = require('node:path'), { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '../..'), web = path.join(root, 'drawio/src/main/webapp');
const dir = path.join(root, '.test-artifacts/crop-art');
const log = s => fs.appendFileSync(path.join(dir,'pilot.log'),new Date().toISOString()+' '+s+'\n');
const samples = Number(process.argv[2] || 40);
const full = process.argv.includes('--catalogue');
const selectedSize = Number(process.argv.find(value=>value.startsWith('--size='))?.slice(7));
const sizes = [100,300,1000].filter(n=>!selectedSize || n===selectedSize);
if(!sizes.length) throw Error('Use --size=100, --size=300 or --size=1000');
function pool(first, second) {
    const times = {};
    for (const key of Object.keys(first.times)) {
        const raw = first.times[key].concat(second.times[key]).sort((a,b)=>a-b);
        times[key] = [.5,.95].map(p=>Math.round(raw[Math.ceil(raw.length*p)-1]*10)/10);
    }
    return { cold: [first.cold,second.cold], privateMiB: (first.privateMiB+second.privateMiB)/2, times };
}
const profile = fs.mkdtempSync(path.join(app.getPath('temp'), 'trellis-art-'));
app.setPath('userData', profile);
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.commandLine.appendSwitch('disable-frame-rate-limit');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
const crops = full ? JSON.parse(fs.readFileSync(path.join(web,'js/trellis-crop-catalog.js'),'utf8').split('=')[1].trim().replace(/;$/, ''))
    .map(name=>name.replace(/-/g,' ').replace(/\b[a-z]/g, c=>c.toUpperCase())) : ['Tomato','Lettuce','Carrot','Radish','Basil','Blackberry'];
async function trial(count, art) {
    const win = new BrowserWindow({show:false,width:2840,height:2360,webPreferences:{backgroundThrottling:false, offscreen:true}});
    win.webContents.setFrameRate(60);
    log('begin '+count+' '+art);
    const timeout=setTimeout(()=>{ log('timeout');app.exit(1); },Math.max(300000, samples*6000));
    win.webContents.on('console-message',(event)=>{if(event.level==='error'||String(event.message).startsWith('pilot'))log(event.message)});
    win.webContents.on('render-process-gone',(_e,details)=>{log(JSON.stringify(details));app.exit(1)});
    const run = code => win.webContents.executeJavaScript(code);
    const load = file => run(fs.readFileSync(file,'utf8')+'\n;void 0');
    const host = path.join(profile, 'pilot.html');
    fs.writeFileSync(host, '<!doctype html><base href="'+pathToFileURL(web+'/').href+'"><body style="margin:0"><div id="graph" style="position:relative;width:2800px;height:2300px"></div>');
    await win.loadFile(host);
    await run('window.mxLoadResources=false;window.mxLoadStylesheets=false;');
    await load(path.join(web,'mxgraph/mxClient.js'));
    await run(`
        window.Graph=mxGraph; window.Editor={};
        window.graph=new mxGraph(document.getElementById('graph'));
        graph.setHtmlLabels(true); graph.isSpecialColor=()=>false;
        graph.convertValueToString=cell=>cell.value?.getAttribute?.('label')||'';
        graph.isHtmlLabel=cell=>String(graph.getCellStyle(cell).html)==='1';
        window.undoManager=new mxUndoManager();
        graph.model.addListener(mxEvent.UNDO,(_,evt)=>undoManager.undoableEditHappened(evt.getProperty('edit')));
        window.ui=Object.assign(new mxEventSource(),{editor:Object.assign(new mxEventSource(),{graph,undoManager}),actions:{get:()=>null},hideDialog(){},getXmlFileData:()=>new mxCodec().encode(graph.model),getCurrentFile:()=>({getId:()=>'crop-art'}),currentPage:{getId:()=>'page'}});
        window.Trellis={users:{getDiagramKey:()=> 'pilot',getCurrentUser:()=>({id:'pilot'})}};
        window.Draw={loadPlugin:callback=>callback(ui)};void 0;`);
    for (const name of ['personal-preferences','local-view','edit-context','settings','content-policy','crop-catalog','crop-art']) await load(path.join(web,'js/trellis-'+name+'.js'));
    for (const name of ['Garden_Scheduler_Shared_Core','Planting_Group','Deep_Click_Through']) await load(path.join(web,'plugins/garden_planner_plugins/'+name+'.js'));
    await load(path.join(__dirname,'planting-image-benchmark-renderer.js'));
    log('loaded '+await run('document.visibilityState'));
    await run('window.alert = s=>{throw Error(String(s))};window.confirm = ()=>false;void 0;');
    log('frame '+await run('Promise.race([plantingBenchmark.frame(),new Promise(r=>setTimeout(()=>r("no frame"),1200))])'));
    const result = await run(`(async()=>{
        const {frame,settle,fixture}=plantingBenchmark, start=performance.now(), enabled=${art};
        localStorage.setItem('trellis.illustrated.v1:'+JSON.stringify(['user:pilot','pilot','page','garden']),JSON.stringify(enabled));
        const data=await fixture(${count}/4,"detail",${JSON.stringify(crops)});
        console.log('pilot fixture '+JSON.stringify(data));graph.view.scaleAndTranslate(1,0,0);
        const growth=graph.__trellisPlantingGroup.growth, garden=graph.model.getCell('garden');
        const xml=()=>mxUtils.getXml(ui.getXmlFileData()), before=xml();
        const circles=()=>graph.view.drawPane.querySelectorAll('ellipse').length;
        growth.setIllustrated(garden,enabled);
        await settle();
        for(let i=0;i<100 && circles()!==(enabled?0:${count});i++)await frame();
        const cold=performance.now()-start;
        const images=Array.from(graph.view.drawPane.querySelectorAll('image')).filter(node=>node.href.baseVal.includes('img/crops/'));
        if(data.circles!==${count} || circles()!==(enabled?0:${count}) || images.length!==(enabled?${count}:0) || before!==xml() || undoManager.canUndo())throw Error('Wrong counts or mutated model '+JSON.stringify([data,circles(),images.length,before===xml(),undoManager.canUndo()]));
        console.log('pilot verified '+cold);const times={};
        for(const [key,action] of [
            ['pan',i=>graph.view.setTranslate(i%2*4,i%2*3)],
            ['zoom',i=>graph.view.setScale(1+i%2*.025)],
            ['select',i=>graph.setSelectionCell(benchmarkGroups[i*7%benchmarkGroups.length])],
            ['drag',i=>graph.moveCells([benchmarkGroups[i*7%benchmarkGroups.length]],i%2?1:-1,0)]
        ]){
            const raw=[];
            for(let i=0;i<${samples}+4;i++){
                const t=performance.now();action(i);await frame();
                if(i>=4)raw.push(performance.now()-t);
            }
            times[key]=raw;
        }
        return {cold:Math.round(cold),times};
    })()`);
    const memory = app.getAppMetrics().find(m => m.pid===win.webContents.getOSProcessId()).memory;
    result.privateMiB = Math.round((memory.privateBytes ?? memory.workingSetSize)/1024*10)/10;
    log('measured '+JSON.stringify(result));
    if(count===100 && art){
        await run(`(async()=>{
            const controller=graph.__trellisPlantingGroup.growth, garden=graph.model.getCell('garden');
            const svg=()=>{
                const root=document.createElementNS(mxConstants.NS_SVG,'svg');
                new mxImageExport().drawState(graph.view.getState(graph.model.getRoot()),new mxSvgCanvas2D(root));
                return [root.querySelectorAll('ellipse').length,root.textContent,root.innerHTML.includes('img/crops/')];
            };
            const illustrated=svg();
            controller.setIllustrated(garden,false);await plantingBenchmark.settle();
            const native=svg();
            if(illustrated[0]!==100 || illustrated[2] || !illustrated[1].includes('RAD') || JSON.stringify(native)!==JSON.stringify(illustrated))throw Error('Export mismatch '+JSON.stringify([illustrated,native]));
            controller.setIllustrated(garden,true);await plantingBenchmark.settle();
            graph.view.setScale(.7);await plantingBenchmark.settle();
            if(graph.view.drawPane.querySelectorAll('ellipse').length!==100)throw Error('Small scale fallback failed');
            if (${full}) return; // Full-size contact sheets are decoded by review-crop-art.cjs.
            document.body.innerHTML='';
            for(const bg of ['#edf4e7','#26362c']){
                const grid=document.createElement('div');grid.style.cssText='display:grid;grid-template-columns:repeat(6,110px);width:max-content;background:'+bg;
                document.body.append(grid);
                for(const name of ${JSON.stringify(crops)}){
                    const el=document.createElement('div');el.style.cssText='text-align:center;padding:10px 0;color:'+(bg==='#edf4e7'?'#223':'white');
                    grid.append(el);
                    for(const role of TrellisCropArt.roles.slice(0,3)){
                        const img=new Image(32,32);img.src=TrellisCropArt.source(name,role);el.append(img);await img.decode();
                    }
                    const line=document.createElement('div');line.textContent=name;el.append(line);TrellisCropArt.thumbnail(line,name);await line.firstChild.decode();
                }
            }
            await plantingBenchmark.settle();
        })()`);
        if (!full) fs.writeFileSync(path.join(dir,'preview.png'),(await win.webContents.capturePage({x:0,y:0,width:660,height:166})).toPNG());
    }
    clearTimeout(timeout);win.destroy();
    return result;
}
app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
    fs.mkdirSync(dir,{recursive:true});
    const report=[];
    for(const count of sizes){
        // Reverse the order on the second pass to balance warm-up and machine load.
        const a=await trial(count,false), b=await trial(count,true);
        const images=pool(b, await trial(count,true)), circles=pool(a, await trial(count,false));
        const pass=(count!==1000 || images.privateMiB-circles.privateMiB<=32) && Object.keys(images.times).every(k=>images.times[k].every((v,i)=>v<=circles.times[k][i]*1.1));
        report.push({count,samples:samples*2,circles,images,pass});console.log(JSON.stringify(report.at(-1)));
        fs.writeFileSync(path.join(dir, (full?'catalogue-pilot':'pilot')+(selectedSize?'-'+selectedSize:'')+'.json'),JSON.stringify(report,null,2));
    }
    app.exit(report.every(r=>r.pass)?0:2);
}).catch(e=>{log(e.stack || e);console.error(e);app.exit(1)});
