// Run with the same App and isolated profile as task-overlay-zoom-electron.cjs.
// Compare identical graph content with the additional diagram overlays stationary
// (pre-migration behavior) or registered. Both arms keep the task overlay runtime.
const fs = require('node:fs');
const path = require('node:path');

if (require.main === module) {
    const { runElectronFixture } = require('./electron-shutdown.cjs');
    const args = [path.join(__dirname, 'task-overlay-zoom-electron.cjs'), '--benchmark'];
    if (process.argv.includes('--uncapped')) args.push('--uncapped');
    runElectronFixture(args, { timeout: 120000 }).then(result => {
        process.stdout.write(result.stdout);
        if (result.stderr) process.stderr.write(result.stderr);
        if (result.error) throw result.error;
        process.exitCode = result.status ?? 1;
    });
}

module.exports = async function benchmark(win, run) {
    const debug = win.webContents.debugger;
    debug.attach('1.3');
    const send = (method, params) => debug.sendCommand(method, params);
    const out = path.resolve(__dirname, '../../.test-artifacts/diagram-overlay-zoom');
    fs.mkdirSync(out, {recursive:true});
    const events = [], rows = [];
    debug.on('message', (_event, name, params) => {
        if (name === 'Tracing.dataCollected') events.push(...params.value);
    });
    await run(`
        window.buildGarden=async count=>{
            for(const {node} of window.guides||[])node.remove();
            graph.clearSelection();
            graph.model.beginUpdate();
            try {
                graph.removeCells(graph.getChildVertices(graph.getDefaultParent()));
                document.querySelector('.bench-layer')?.remove();
                const layer=document.createElement('div');
                layer.className='bench-layer';
                layer.style.cssText='position:absolute;left:0;top:0;pointer-events:none';
                graph.container.appendChild(layer);
                const garden=graph.insertVertex(null,null,'Garden',0,0,1050,700,'fillColor=#e2f3db;');
                window.items=[];
                const cols=Math.ceil(Math.sqrt(count*1.5)),w=1000/cols,h=640/Math.ceil(count/cols);
                for(let i=0;i<count;i++){
                    const cell=graph.insertVertex(garden,null,'',20+i%cols*w,36+Math.floor(i/cols)*h,w*.9,h*.88,'fillColor=#7dbe80;strokeColor=#487447;');
                    const node=document.createElement('span');
                    node.style.cssText='position:absolute;font:11px Arial;white-space:nowrap;border-radius:4px;border:1px solid #777;background:white;padding:1px 3px;transform:translateX(-100%)';
                    node.textContent=i%7===0?'Ready':(i%100)+'%';
                    layer.appendChild(node);
                    items.push({node,cell});
                }
            } finally {graph.model.endUpdate();}
            graph.view.scaleAndTranslate(1,0,0);
            const state=graph.view.getState(items[0].cell.parent);
            graph.container.scrollLeft=state.x;graph.container.scrollTop=state.y;
            window.guides=[];
            for(const [i,item] of items.entries()){
                const r=graph.view.getState(item.cell);
                item.x=r.x+r.width;item.y=r.y;
                item.node.style.left=item.x+'px';item.node.style.top=item.y+'px';
                if(i%5===0){
                    const outline=document.createElement('div');
                    outline.style.cssText='position:absolute;box-sizing:border-box;border:2px dashed #2563eb;pointer-events:none';
                    item.node.parentNode.appendChild(outline);
                    guides.push({node:outline,place:v=>v.box(outline,r.x,r.y,r.width,r.height)});
                }
                if(i%10===1){
                    const line=document.createElementNS('http://www.w3.org/2000/svg','path');
                    line.setAttribute('stroke','#2563eb');
                    line.setAttribute('stroke-width','1.5');
                    line.setAttribute('pointer-events','none');
                    graph.__trellisOverlayViewport.guidePane().appendChild(line);
                    const a=items[i-1],b=item;
                    guides.push({node:line,place:v=>v.track(line,project=>{
                        const p=project(a.x,a.y),q=project(b.x,b.y);
                        line.setAttribute('d','M '+p.x+' '+p.y+' L '+q.x+' '+q.y);
                    })});
                }
            }
            await frames();
        };
        window.runArm=async(active,n)=>{
            const viewport=graph.__trellisOverlayViewport,raf=window.requestAnimationFrame;
            graph.cumulativeZoomFactor=1;
            graph.lazyZoom(true,true,-1,1);
            for(const {node,place} of guides){
                place(viewport);
                if(!active)viewport.forget(node);
            }
            for(const {node,x,y} of items){
                if(active)viewport.pin(node,x,y);
                else{viewport.forget(node);node.style.translate='';}
            }
            await frames();
            const tick=()=>new Promise(r=>raf.call(window,r));
            let js=0,previous=await tick();
            const deltas=[];
            for(let i=0;i<n;i++){
                window.requestAnimationFrame=fn=>raf.call(window,time=>{
                    const start=performance.now();fn(time);js+=performance.now()-start;
                });
                graph.cumulativeZoomFactor=1;
                try{graph.lazyZoom(true,true,-1,1-Math.min(i%8,8-i%8)*.05);}finally{window.requestAnimationFrame=raf;}
                const t=await tick();
                deltas.push(t-previous);
                previous=t;
            }
            return {js:js/n,deltas};
        };
        void 0;
    `);
    const n=48;
    for(const count of [12,80,300]){
        await run('buildGarden('+count+')');
        await run('runArm(true,8)');
        for(const active of [false,true,true,false]){
            events.length=0;
            await send('Tracing.start',{categories:'devtools.timeline,blink.user_timing,benchmark',transferMode:'ReportEvents'});
            const {js,deltas}=await run('runArm('+active+','+n+')');
            const complete = new Promise(resolve=>{
                const listener=(_event,name)=>{if(name==='Tracing.tracingComplete'){debug.removeListener('message', listener);resolve();}};
                debug.on('message',listener);
            });
            await send('Tracing.end');await complete;
            const duration=name=>events.filter(e=>e.name===name&&e.ph==='X').reduce((t,e)=>t+e.dur,0)/1000/n;
            const row={count,guides:await run('guides.length'),active,js,layout:duration('Layout'),style:duration('UpdateLayoutTree'),paint:duration('Paint'),
                fps:1000*n/deltas.reduce((a,b)=>a+b,0),missed60Hz:deltas.reduce((a,d)=>a+Math.max(0,Math.round(d*60/1000)-1),0),
                dropped:events.filter(e=>e.name==='DroppedFrame').length};
            rows.push(row);
            console.log(JSON.stringify(row));
            const filename = process.argv.includes('--uncapped') ? 'uncapped.json' : 'benchmark.json';
            fs.writeFileSync(path.join(out,filename),JSON.stringify(rows,null,2));
        }
    }
    debug.detach();
};
