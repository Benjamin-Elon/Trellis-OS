/** Isolated Chromium benchmark. Run baseline before changing production, then compare in the same environment. */ // NEW
const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const { app, BrowserWindow } = require('electron'); // NEW
const assert = require('node:assert/strict'); // NEW
const crypto = require('node:crypto'); // NEW
const os = require('node:os'); // NEW
const { launchElectronFixture } = require('./electron-shutdown.cjs'); // NEW
const project = path.resolve(__dirname, '../..'), webapp = path.join(project, 'drawio/src/main/webapp'); // NEW
const option = name => process.argv.find(value => value.startsWith('--' + name + '='))?.split('=').slice(1).join('='); // NEW
const mode = option('mode') || 'compare', samples = Number(option('samples') || (mode === 'memory' ? 1 : 30)); // NEW
const variant = option('variant') || 'svg', order = mode === 'baseline' ? ['native'] : ['native', 'svg', 'png', 'png', 'svg', 'native']; // NEW
const counts = (option('counts') || '25,100,250').split(',').map(Number), kinds = (option('kinds') || (mode === 'memory' ? 'detail' : 'detail,mixed,summary')).split(','); // CHANGE
assert.ok(Number.isInteger(samples) && samples > 0 && counts.every(count => Number.isInteger(count) && count > 0) && kinds.every(kind => ['detail', 'mixed', 'summary'].includes(kind))); // NEW
const fixtures = counts.flatMap(count => kinds.map(kind => ({ count, kind }))); // NEW
const sampleMetrics = ['selection', 'pan', 'zoom', 'panZoom', 'validation', 'dragging', 'editing']; // NEW
/** Resume only whole fixtures whose actual samples agree with their declared configuration. */ // NEW
function completedRow(row, report) { // NEW
    return fixtures.some(fixture => fixture.count === row.count && fixture.kind === row.kind) && row.runs.length === order.length && row.runs.every((run, index) => run.variant === order[index] && run.devicePixelRatio === report.devicePixelRatio && sampleMetrics.every(metric => run[metric]?.samples?.length === samples && run[metric].samples.every(Number.isFinite))); // NEW
} // NEW
const ownedChildren = new Set(); // NEW
const rendering = { software: true, frameRateLimit: false, backgroundThrottling: false, width: 1280, height: 900, graphWidth: 1260, graphHeight: 880 }; // NEW
const output = option('output'); // NEW
console.log('PLANTING_IMAGE_PROCESS:', process.pid, mode); // NEW: identify this owned Electron process if a renderer fails to finish.
const stopChildren = () => ownedChildren.forEach(fixture => fixture.stop('teardown')); // NEW
const deadline = setTimeout(() => { console.error('Planting image benchmark exceeded its deadline'); stopChildren(); app.exit(1); }, mode === 'verify' ? 170000 : 7200000); deadline.unref(); // CHANGE
app.on('will-quit', stopChildren); // NEW
app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // NEW
app.commandLine.appendSwitch('disable-frame-rate-limit'); app.commandLine.appendSwitch('js-flags', '--expose-gc'); // NEW
if (option('dpr')) app.commandLine.appendSwitch('force-device-scale-factor', option('dpr')); // NEW
app.disableHardwareAcceleration(); // NEW
const profile = fs.mkdtempSync(path.join(app.getPath('temp'), 'trellis-planting-images-')); app.setPath('userData', profile); // NEW
/** A fresh Electron process per memory arm avoids carrying SVG resources into the PNG measurement. */ // NEW
async function memoryMatrix(report, checkpoint) { // NEW
    report.samples = 1; report.runOrder = ['native', 'svg', 'png']; report.freshProcessPerVariantAndFixture = true; // NEW
    for (const count of counts) for (const kind of kinds) { // NEW
        const row = { count, kind, runs: [] }; report.rows.push(row); // NEW
        for (const current of report.runOrder) { // NEW
            console.log('PLANTING_IMAGE_STAGE:', count, kind, current, 'fresh process'); // NEW
            const destination = path.join(profile, count + '-' + kind + '-' + current + '.json'); // NEW
            const args = [__filename, '--mode=memory', '--variant=' + current, '--counts=' + count, '--kinds=' + kind, '--samples=1', '--output=' + destination]; // NEW
            if (option('plugin-source')) args.push('--plugin-source=' + path.resolve(option('plugin-source'))); // NEW
            if (option('dpr')) args.push('--dpr=' + option('dpr')); // NEW
            const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
            const fixture = launchElectronFixture(args, { executable: process.execPath, env, timeout: 7200000 });
            ownedChildren.add(fixture);
            try {
                const { code, stdout, stderr } = await fixture.result;
                if (code !== 0 || !stdout.includes('PLANTING_IMAGE_RESULT:')) throw Error(stderr || stdout);
            } finally { ownedChildren.delete(fixture); } // NEW
            const child = JSON.parse(fs.readFileSync(destination, 'utf8')); assert.equal(child.complete, true); assert.deepEqual(child.sources, report.sources); // NEW
            report.devicePixelRatio ??= child.devicePixelRatio; assert.equal(child.devicePixelRatio, report.devicePixelRatio); // NEW
            row.circles = child.rows[0].circles; row.summaries = child.rows[0].summaries; row.runs.push(child.rows[0].runs[0]); checkpoint(); // NEW
        } // NEW
    } // NEW
} // NEW
app.whenReady().then(async () => { // NEW
    const win = mode === 'memory' && !option('variant') ? null : new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { sandbox: false, backgroundThrottling: false } }); // CHANGE
    const source = option('plugin-source') || path.join(webapp, 'plugins/garden_planner_plugins/Planting_Group.js'); // NEW
    const digest = filename => crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex'); // NEW
    const paths = ['mxgraph/mxClient.js', 'js/trellis-personal-preferences.js', 'js/trellis-local-view.js', 'js/trellis-edit-context.js', 'js/trellis-settings.js', 'js/trellis-content-policy.js', 'plugins/garden_planner_plugins/Garden_Scheduler_Shared_Core.js', 'plugins/garden_planner_plugins/Planting_Group.js', 'plugins/garden_planner_plugins/Deep_Click_Through.js']; // NEW
    const sources = Object.fromEntries([...paths.map(relative => [relative, digest(relative.endsWith('/Planting_Group.js') ? source : path.join(webapp, relative))]), ['test/helpers/planting-image-benchmark.cjs', digest(__filename)], ['test/helpers/planting-image-benchmark-renderer.js', digest(path.join(__dirname, 'planting-image-benchmark-renderer.js'))]]); // NEW
    const report = { schema: 2, mode, samples, fixtures, complete: false, sourceSha256: digest(source), sources, runOrder: mode === 'memory' ? [variant] : order, electron: process.versions.electron, chromium: process.versions.chrome, platform: process.platform, cpu: os.cpus()[0]?.model, rendering, rows: [] }; // CHANGE
    function checkpoint() { if (output) { fs.mkdirSync(path.dirname(path.resolve(output)), { recursive: true }); fs.writeFileSync(output, JSON.stringify(report, null, 2)); } } // NEW: retain completed rows without treating an interrupted run as a finished report.
    const load = relative => win.webContents.executeJavaScript(fs.readFileSync(path.join(webapp, relative), 'utf8')); // NEW
    try { // NEW
        if (mode === 'memory' && !option('variant')) { await memoryMatrix(report, checkpoint); report.complete = true; checkpoint(); console.log('PLANTING_IMAGE_RESULT:', JSON.stringify({ mode, rows: report.rows.length })); app.quit(); return; } // NEW
        const host = path.join(profile, 'host.html'); // NEW
        fs.writeFileSync(host, '<!doctype html><body style="margin:0"><div id="graph" style="position:relative;width:1260px;height:880px;overflow:auto"></div></body>'); // NEW
        await win.loadFile(host); // NEW
        await win.webContents.executeJavaScript('window.mxLoadResources=false;window.mxLoadStylesheets=false;'); // NEW
        await win.webContents.executeJavaScript(require('./fixture-source.cjs').pluginRuntime());
        await load('mxgraph/mxClient.js'); // NEW
        await win.webContents.executeJavaScript([ // NEW
            "window.Graph=mxGraph; window.Editor={}; window.mxUtils.isNode=mxUtils.isNode;", // NEW
            "window.graph=new mxGraph(document.getElementById('graph'));graph.setHtmlLabels(true);graph.isSpecialColor=()=>false;", // NEW
            "graph.convertValueToString=cell=>cell.value?.getAttribute?.('label')||'';", // NEW
            "graph.isHtmlLabel=cell=>String(graph.getCellStyle(cell).html)==='1';", // NEW: production Graph honors each cell's label dialect.
            "window.undoManager=new mxUndoManager();graph.model.addListener(mxEvent.UNDO,(_,evt)=>undoManager.undoableEditHappened(evt.getProperty('edit')));", // NEW
            "window.ui=Object.assign(new mxEventSource(),{editor:Object.assign(new mxEventSource(),{graph,undoManager}),actions:{get:()=>null},hideDialog(){},getXmlFileData:()=>new mxCodec().encode(graph.model),getCurrentFile:()=>({getId:()=>'image-benchmark'}),currentPage:{getId:()=>'page'}});", // NEW
            "window.Draw={loadPlugin:callback=>callback(ui)};void 0;" // NEW
        ].join('\n')); // NEW
        for (const file of ['trellis-personal-preferences.js', 'trellis-local-view.js', 'trellis-edit-context.js', 'trellis-settings.js', 'trellis-content-policy.js']) await load('js/' + file); // NEW
        for (const file of ['Garden_Scheduler_Shared_Core.js', 'Planting_Group.js', 'Deep_Click_Through.js']) { // NEW
            if (file === 'Planting_Group.js' && option('plugin-source')) await win.webContents.executeJavaScript(fs.readFileSync(option('plugin-source'), 'utf8')); // NEW: baseline can use a preserved source snapshot.
            else await load('plugins/garden_planner_plugins/' + file); // NEW
        } // NEW
        await win.webContents.executeJavaScript(fs.readFileSync(path.join(__dirname, 'planting-image-benchmark-renderer.js'), 'utf8')); // NEW
        report.devicePixelRatio = await win.webContents.executeJavaScript('window.devicePixelRatio'); // NEW
        assert.equal(await win.webContents.executeJavaScript('graph.__trellisPlantingGroup.imageCache.snapshot().format'), 'svg', 'Internal default format changed'); // NEW
        if (option('resume') === '1' && output && fs.existsSync(output)) { // NEW
            const previous = JSON.parse(fs.readFileSync(output, 'utf8')); // NEW
            for (const key of ['schema', 'mode', 'samples', 'fixtures', 'sources', 'runOrder', 'electron', 'chromium', 'rendering', 'devicePixelRatio']) assert.deepEqual(previous[key], report[key], 'Resume differs: ' + key); // CHANGE
            report.rows = previous.rows.filter(row => completedRow(row, report)); // CHANGE
            report.resumptions = [...previous.resumptions || [], { at: new Date().toISOString(), retainedFixtures: report.rows.length, freshRendererProfile: true }]; // NEW
        } // NEW
        if (mode === 'verify') { // NEW
            assert.ok(['svg', 'png'].includes(variant)); report.variant = variant; // NEW
            await win.webContents.executeJavaScript('plantingBenchmark.fixture(4,"detail")'); // NEW
            const pictures = path.join(project, 'test-results'); fs.mkdirSync(pictures, { recursive: true }); // NEW
            await win.webContents.executeJavaScript('graph.view.setScale(1);plantingBenchmark.settle()'); // NEW
            const nativePicture = await win.webContents.capturePage(); fs.writeFileSync(path.join(pictures, 'planting-images-native-' + variant + '-dpr' + report.devicePixelRatio + '.png'), nativePicture.toPNG()); // CHANGE
            await win.webContents.executeJavaScript('(async()=>{const cache=graph.__trellisPlantingGroup.imageCache;cache.setFormat(' + JSON.stringify(variant) + ');cache.setEnabled(true);await cache.whenIdle();await plantingBenchmark.settle();})()'); // CHANGE
            const cachedPicture = await win.webContents.capturePage(); fs.writeFileSync(path.join(pictures, 'planting-images-cached-' + variant + '-dpr' + report.devicePixelRatio + '.png'), cachedPicture.toPNG()); // CHANGE
            const nativePixels = nativePicture.toBitmap(), cachedPixels = cachedPicture.toBitmap(); let changed = 0, totalDifference = 0; // NEW
            assert.equal(nativePixels.length, cachedPixels.length); // NEW
            for (let pixel = 0; pixel < nativePixels.length; pixel += 4) { let difference = 0; for (let channel = 0; channel < 3; channel++) difference += Math.abs(nativePixels[pixel + channel] - cachedPixels[pixel + channel]); if (difference > 12) changed++; totalDifference += difference; } // NEW
            report.visual = { changedPixels: changed, fraction: changed / (nativePixels.length / 4), meanChannelDifference: totalDifference / (nativePixels.length / 4 * 3) }; // NEW
            assert.ok(report.visual.fraction < .01, 'SVG cache altered too much of the native screenshot: ' + JSON.stringify(report.visual)); // NEW
            assert.ok(report.visual.meanChannelDifference < .1, 'SVG cache lost or displaced native artwork: ' + JSON.stringify(report.visual)); // NEW: intensity catches missing circles even against the large blank viewport.
            if (variant === 'png') { // NEW: change DPR without changing graph scale, then restore the process's original density.
                const debuggerClient = win.webContents.debugger; debuggerClient.attach('1.3'); // NEW
                try { // NEW
                    const target = report.devicePixelRatio === 1 ? 2 : 1; // NEW
                    await debuggerClient.sendCommand('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: target, mobile: false }); // NEW
                    const changed = await win.webContents.executeJavaScript('(async()=>{await plantingBenchmark.settle();const c=graph.__trellisPlantingGroup.imageCache;await c.whenIdle();await plantingBenchmark.settle();await c.whenIdle();return c.snapshot();})()'); // NEW
                    assert.ok(Math.abs(changed.devicePixelRatio - target) < 1e-6); assert.equal(changed.cached, 4); assert.ok(changed.rasters.every(row => row.requestedDensity === changed.devicePixelRatio)); // CHANGE: CDP reports tiny floating-point DPR differences on fractional-density hosts.
                    await debuggerClient.sendCommand('Emulation.clearDeviceMetricsOverride'); // NEW
                    const restored = await win.webContents.executeJavaScript('(async()=>{await plantingBenchmark.settle();const c=graph.__trellisPlantingGroup.imageCache;await c.whenIdle();await plantingBenchmark.settle();await c.whenIdle();return c.snapshot();})()'); // CHANGE
                    assert.ok(Math.abs(restored.devicePixelRatio - report.devicePixelRatio) < 1e-6); assert.ok(restored.rasters.every(row => row.requestedDensity === restored.devicePixelRatio)); // CHANGE: compare raster requests to the actual restored browser density.
                    report.densityChangeVerified = true; // NEW
                } finally { debuggerClient.detach(); } // NEW
            } // NEW
            await win.webContents.executeJavaScript('graph.__trellisPlantingGroup.imageCache.setEnabled(false)'); // NEW
            await win.webContents.executeJavaScript(fs.readFileSync(path.join(__dirname, 'planting-image-verification-renderer.js'), 'utf8')); // NEW
            report.verification = await win.webContents.executeJavaScript('verifyPlantingImages(' + JSON.stringify(variant) + ')'); // CHANGE
            const exported = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { sandbox: false, backgroundThrottling: false } }); // NEW
            try { // NEW
                await exported.loadFile(path.join(option('export-root') || webapp, 'export3.html')); await exported.webContents.executeJavaScript('Editor.MathJaxRender=null;void 0;'); // CHANGE
                report.exports = []; // NEW
                for (const format of ['png', 'pdf']) { // NEW
                    const options = { xml: '<mxfile><diagram id="page">' + report.verification.canonical + '</diagram></mxfile>', format, scale: 1, border: 0, extras: JSON.stringify({ globalVars: { __trellisPlantingProjection: report.verification.projection } }) }; // NEW
                    if (format === 'pdf') Object.assign(options, { allPages: '1', pageWidth: 827, pageHeight: 1169, pageScale: 1 }); // NEW
                    await exported.webContents.executeJavaScript('window.exportGraph=render(' + JSON.stringify(options) + ');void 0;'); // NEW
                    const cells = await exported.webContents.executeJavaScript('(()=>{const cells=Object.values(exportGraph.model.cells);return{circles:cells.filter(cell=>cell.getAttribute("plant_tiler")==="1").length,summaries:cells.filter(cell=>cell.getAttribute("lod_summary")==="1").length,caches:/data:image\\/(svg\\+xml|png)/.test(mxUtils.getXml(new mxCodec().encode(exportGraph.model)))?1:0};})()'); // CHANGE: neither image format may enter exported model data.
                    const rendered = await exported.webContents.executeJavaScript(`(() => {
                        const ids = key => Object.values(exportGraph.model.cells).filter(cell=>cell.getAttribute(key)==='1').map(cell=>cell.id).sort();
                        return {circles:ids('plant_tiler'),summaries:ids('lod_summary')};
                    })()`);
                    const { live, canonical, projection } = report.verification.inventories;
                    // A 155 × 125 cm bed has a 4 cm inset and 21 cm header. Each plant needs a full 30 cm pitch.
                    const expected = Math.floor((155 - 8) / 30) * Math.floor((125 - 8 - 21) / 30);
                    assert.equal(live.circles.length, expected);
                    assert.deepEqual(canonical, live, 'Canonical XML must preserve planting and summary IDs');
                    assert.deepEqual(projection, live, 'Projection must preserve planting and summary IDs');
                    assert.deepEqual(rendered, live, format + ' must preserve planting and summary IDs');
                    assert.equal(cells.circles, expected); assert.equal(cells.summaries, 1); assert.equal(cells.caches, 0); report.exports.push({ format, ...cells }); // NEW
                    if (format === 'png') fs.writeFileSync(path.join(pictures, 'planting-images-export.png'), (await exported.webContents.capturePage()).toPNG()); // NEW
                } // NEW
            } finally { exported.destroy(); } // NEW
            delete report.verification.canonical; delete report.verification.projection; // NEW
        } else { // NEW
            if (mode === 'memory') win.webContents.debugger.attach('1.3'); // NEW: precise V8 and renderer-process memory are sampled outside navigation timing runs.
            if (mode === 'memory') { assert.equal(counts.length, 1); assert.equal(kinds.length, 1); assert.ok(['native', 'svg', 'png'].includes(variant)); } // NEW
            for (const count of counts) for (const kind of kinds) { // NEW
                if (report.rows.some(row => row.count === count && row.kind === kind && completedRow(row, report))) continue; // CHANGE
                const fixture = await win.webContents.executeJavaScript('plantingBenchmark.fixture(' + count + ',' + JSON.stringify(kind) + ')'); // NEW
                const runs = []; report.rows.push({ ...fixture, runs }); // NEW
                for (const current of mode === 'memory' ? [variant] : order) { // CHANGE
                    console.log('PLANTING_IMAGE_STAGE:', count, kind, current); // CHANGE
                    const run = await win.webContents.executeJavaScript('plantingBenchmark.measure(' + JSON.stringify(current) + ',' + samples + ')'); // CHANGE
                    assert.equal(run.devicePixelRatio, report.devicePixelRatio, 'Display density changed during measurement'); // NEW
                    if (mode === 'memory') { // NEW
                        await win.webContents.debugger.sendCommand('HeapProfiler.collectGarbage'); // NEW
                        run.preciseHeap = await win.webContents.debugger.sendCommand('Runtime.getHeapUsage'); // NEW
                        run.processMemory = app.getAppMetrics().find(metric => metric.pid === win.webContents.getOSProcessId())?.memory || null; // NEW
                        run.freshRendererProcess = true; // NEW
                    } // NEW
                    runs.push(run); // NEW
                    checkpoint(); // NEW: long cold-cache fixtures retain completed run diagnostics if interrupted.
                } // NEW
                checkpoint(); console.log('PLANTING_IMAGE_ROW:', count, kind, 'completed'); // NEW
            } // NEW
        } // NEW
        report.complete = true; checkpoint(); // NEW
        console.log('PLANTING_IMAGE_RESULT:', JSON.stringify({ mode, variant: report.variant, devicePixelRatio: report.devicePixelRatio, rows: report.rows.length, checks: report.verification?.checks.length, visual: report.visual, exports: report.exports })); // CHANGE
        win?.destroy(); app.quit(); // CHANGE
    } catch (error) { console.error(error.stack); win?.destroy(); stopChildren(); app.exit(1); } // CHANGE
}).catch(error => { console.error(error.stack); stopChildren(); app.exit(1); }); // CHANGE

