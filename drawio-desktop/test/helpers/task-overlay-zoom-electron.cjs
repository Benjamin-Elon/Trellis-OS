const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');
const webapp = path.resolve(__dirname, '../../drawio/src/main/webapp');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-task-zoom-')));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('in-process-gpu');
// Hidden windows can be throttled to one animation frame per second.
const benchmark = process.argv.includes('--benchmark');
const paced = benchmark && !process.argv.includes('--uncapped');
if (!paced) app.commandLine.appendSwitch('disable-frame-rate-limit');

async function initialize(win) {
    const run = script => win.webContents.executeJavaScript(script, true);
    const read = name => fs.readFileSync(path.join(webapp, name), 'utf8');
    const load = name => run(read(name) + '\n;void 0');
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<!doctype html><body class="geEditor" style="margin:0"></body>'));
    await run('window.mxLoadResources=false;window.mxLoadStylesheets=false;window.urlParams={embed:"1",offline:"1"};void 0');
    for (const name of ['js/trellis-personal-preferences.js', 'js/app.min.js', 'js/trellis-local-view.js', 'js/trellis-settings.js']) await load(name);
    await run('mxResources.parse(' + JSON.stringify(read('resources/dia.txt')) + ');void 0');
    const css = read('mxgraph/css/common.css') + '\n' + read('styles/grapheditor.css');
    await run('const style=document.createElement("style");style.textContent=' + JSON.stringify(css) + ';document.head.appendChild(style);window.ui=new App();window.graph=ui.editor.graph;window.Draw={loadPlugin:callback=>callback(ui)};void 0');
    const xml = '<mxfile><diagram id="tasks" name="Tasks"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>';
    await run('Promise.resolve(ui.fileLoaded(new LocalFile(ui,' + JSON.stringify(xml) + ',"Tasks.drawio")))');
    await load('js/trellis-overlay-viewport.js');
    await run(require('./fixture-source.cjs').pluginRuntime());
    await load('plugins/garden_planner_plugins/Garden_Task_Manager.js');
    await run(`
        window.errors=[];
        window.addEventListener('error',event=>errors.push(event.message));
        window.frames=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        window.tasks=graph.__trellisTaskManager;
        window.board=tasks.ensureMainBoardInTaskModule(graph.getDefaultParent()).board;
        graph.setSelectionCell(board);
        window.rect=node=>node.getBoundingClientRect();
        window.cellRect=cell=>rect(graph.view.getState(cell).shape.node);
        window.get=selector=>document.querySelector('.trellis-task-'+selector);
        window.header=get('board-header-controls');
        window.headerDelta=()=>[rect(header).left-cellRect(board).left,rect(header).bottom-cellRect(board).top,rect(header).width];
        window.pane=graph.view.getDrawPane();
        window.waitForCommit=()=>new Promise((resolve,reject)=>{
            function done() {
                clearTimeout(timer);
                graph.view.removeListener(done);
                resolve(true);
            }
            const timer=setTimeout(()=>reject(Error('Timed out waiting for native zoom')),5000);
            graph.view.addListener(mxEvent.SCALE,done);
        });
        window.wheel=(delta)=> {
            const r=rect(graph.container);
            graph.container.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,ctrlKey:true,
                clientX:r.left+510,clientY:r.top+360,deltaY:delta}));
        };
        graph.view.scaleAndTranslate(1,200,250);
        graph.container.scrollTop=graph.container.scrollLeft=0;
        frames();
    `);
    return run;
}

function near(actual, expected, message) {
    assert.ok(Math.abs(actual - expected) < 2, message + ' expected ' + expected + ', got ' + actual);
}

app.whenReady().then(async () => {
    const win = new BrowserWindow({ show: false, width: 1400, height: 960, webPreferences: { sandbox: false, backgroundThrottling: false, offscreen: paced } });
    if (paced) {
        win.webContents.setFrameRate(60);
        win.webContents.on('paint', () => {});
    }
    try {
        const run = await initialize(win);
        if (benchmark) {
            await require('./diagram-overlay-benchmark.cjs')(win, run);
            return;
        }
        assert.equal(await run('graph.isFastZoomEnabled()'), true);
        const checkHeader = async width => {
            const [left, bottom, actual] = await run('headerDelta()');
            near(left, 20, 'header x'); near(bottom, -6, 'header y'); near(actual, width, 'header width');
        };
        const fullWidth = await run('rect(header).width');
        assert.ok(fullWidth > 0);
        await run('window.committed=waitForCommit();graph.lazyZoom(false,true,1000,1.4);frames()');
        assert.match(await run('pane.style.transform'), /scale/);
        await checkHeader(fullWidth);
        await run('committed');
        await checkHeader(fullWidth);
        await run(`
            tasks.views.patch(board,{task_view_mode:'WEEK',task_selected_week_start:'2026-11-22'});
            graph.setSelectionCell(board);
            graph.view.scaleAndTranslate(1,240,280);
            graph.container.scrollLeft=65;graph.container.scrollTop=30;
            frames();
        `);
        const width = await run('rect(header).width');
        await checkHeader(width);
        await run(`
            window.lane=key=>board.children.find(c=>c.getAttribute('lane_key')===key);
            window.first=lane('WEEK_SUN');window.last=lane('WEEK_SAT');
            window.search=get('staged-search__input');
            window.ruler=get('week-time-scale');
            window.label=get('week-time-label');
            window.line=get('week-time-grid-line');
            window.nextLine=ruler.querySelectorAll('.trellis-task-week-time-grid-line')[1];
            window.metrics=()=>({
                left:rect(line).left-cellRect(first).left,right:rect(line).right-cellRect(last).right,
                top:rect(line).top-cellRect(first).top,
                spacing:(rect(nextLine).top-rect(line).top)*board.geometry.width/cellRect(board).width,
                height:rect(label).height, textWidth:rect(label).width,
                search:rect(search).left+rect(search).width/2-cellRect(lane('TODO_STAGED')).left-cellRect(lane('TODO_STAGED')).width/2,
                retained:label===get('week-time-label') && search===document.activeElement
            });
            search.focus({preventScroll:true});
            ui.wheelZoomDelay=1500;
            window.committed=waitForCommit();
            frames();
        `);
        const base = await run('metrics()');
        assert.ok(base.height > 0 && base.spacing > 0, JSON.stringify(base));
        const checkWeek = async () => {
            const m = await run('metrics()');
            for (const key of ['left','right','top','search']) near(m[key],0,key);
            for (const key of ['height','textWidth']) near(m[key],base[key],key);
            near(m.spacing,base.spacing,'hour spacing in board units');
            assert.equal(m.retained,true,'zoom replaced the ruler or lost focus');
            await checkHeader(width);
        };
        await checkWeek();
        for (const delta of [120,120,-120]) {
            await run('wheel('+delta+');frames()');
            assert.match(await run('pane.style.transform'), /scale/);
            await checkWeek();
        }
        await run('committed');
        await checkWeek();
        await run('graph.view.scaleAndTranslate(.45,460,480);frames()');
        await checkWeek();
        await run(`
            tasks.layout.setLaneVisible(board,'WEEK_SUN',false);
            tasks.layout.setLaneVisible(board,'WEEK_SAT',false);
            window.first=lane('WEEK_MON');window.last=lane('WEEK_FRI');
            frames();
        `);
        await run(`
            window.label=get('week-time-label');window.line=get('week-time-grid-line');
            window.nextLine=ruler.querySelectorAll('.trellis-task-week-time-grid-line')[1];
            search.focus({preventScroll:true});
            frames();
        `);
        await checkWeek();
        // Time only JS callbacks queued by native preview bursts. Layout and paint are
        // outside this measurement. Assert batching, never a machine-specific threshold.
        const samples = await run(`(async()=>{
            const times=[], raf=window.requestAnimationFrame;
            for(let i=0;i<24;i++){
                window.requestAnimationFrame=callback=>raf.call(window,time=>{
                    const start=performance.now();
                    callback(time);
                    times.push(performance.now()-start);
                });
                try {
                    for(let j=0;j<3;j++) graph.lazyZoom(i%2===0,true,-1,1.1);
                } finally {window.requestAnimationFrame=raf;}
                await frames();
            }
            return times;
        })()`);
        assert.equal(samples.length,24,'expected one positioning frame per three zoom events');
        console.log('Preview JS mean (ms)',samples.reduce((a,b)=>a+b,0)/samples.length);
        await checkWeek();
        await run('window.committed=waitForCommit();graph.lazyZoom(true,true,0,1.25);committed');
        await checkWeek();
        const positions = await run(`(async () => {
            const card = tasks.createRoadmapTaskInBoard(board, {
                title:'Anchor check', startISO:'2026-11-23', endISO:'2026-11-23', workflowState:'TODO'
            });
            tasks.openTaskCard(card);
            await frames();
            const actions = get('selected-card-actions'), container = graph.container;
            const original = graph.view.translate.x, samples = [];
            for (const offset of [2, -2, 0]) {
                graph.view.setTranslate(original + offset * container.clientWidth / graph.view.scale, graph.view.translate.y);
                await frames();
                const panel = rect(actions), shape = cellRect(card);
                samples.push({offset, delta:panel.left-shape.left, width:panel.width, overflow:document.body.scrollWidth>innerWidth+1});
            }
            return samples;
        })()`);
        for (const sample of positions) {
            assert.ok(sample.width > 0 && !sample.overflow, JSON.stringify(sample));
            near(sample.delta, 20, 'card action x at offset ' + sample.offset);
        }
        assert.deepEqual(await run('errors'), []);
        console.log('Task overlay zoom passed');
        await require('./diagram-overlay-zoom.cjs')(win, run, webapp);
        console.log('Diagram overlay zoom passed');
    } finally {
        win.destroy();
        if (benchmark) app.quit();
    }
    app.quit();
}).catch(error => { console.error(error.stack || error); app.exit(1); });
