/** Render production DOM and floating panels in hidden Chromium; screenshots are review artifacts. */ // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const os = require('node:os'); // NEW
const path = require('node:path'); // NEW
const { app, BrowserWindow } = require('electron'); // NEW
const { pathToFileURL } = require('node:url'); // CHANGE: evaluated scripts in a data document need an explicit local asset base.
const project = path.resolve(__dirname, '../..'), webapp = path.join(project, 'drawio/src/main/webapp'); // NEW
const output = path.join(project, '.test-artifacts/layered-surfaces'); // NEW
const plugins = path.join(webapp, 'plugins/garden_planner_plugins'); // NEW
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-surfaces-'))); // NEW
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // NEW

app.whenReady().then(async () => { // NEW
    const win = new BrowserWindow({ show: false, width: 1440, height: 1000, webPreferences: { sandbox: false, backgroundThrottling: false } }); // NEW
    const run = code => win.webContents.executeJavaScript(code).catch(error => { throw new Error(error.message + '\nRenderer script:\n' + code, { cause: error }); }); // CHANGE: identify the production control or palette check that failed.
    async function capture(name) { // NEW
        await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // NEW
        await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); // NEW
        fs.writeFileSync(path.join(output, name + '.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
    } // NEW
    /** Measure real Chromium colors, including semantic actions and untouched host controls. */ // NEW
    async function verifySurfaceRoles(night) { // NEW
        await run(`window.surfaceRoles=document.createElement('div');surfaceRoles.innerHTML='<section data-trellis-surface="group"><h3 data-trellis-surface="header">Group heading</h3></section><section data-trellis-surface="inset"><h4 data-trellis-surface="header">Nested heading</h4></section><div class="trellis-dialog-tabs">Navigation</div><section class="trellis-surfaces" data-trellis-surface-theme="parchment" data-trellis-surface="inset"><h4 data-trellis-surface="header">Fixed Parchment</h4></section>';themeProbe.append(surfaceRoles);void 0;`); // NEW
        const roles = await run(`(()=>{const group=surfaceRoles.querySelector('[data-trellis-surface=group]'),inset=surfaceRoles.querySelector('[data-trellis-surface=inset]'),fixed=surfaceRoles.querySelector('[data-trellis-surface-theme=parchment]'),css=node=>getComputedStyle(node);return {cardShadow:css(themeProbe).boxShadow,cardBorder:css(themeProbe).borderTopWidth,group:css(group).backgroundColor,groupBorder:css(group).borderTopWidth,groupShadow:css(group).boxShadow,header:css(group.firstChild).backgroundColor,inset:css(inset).backgroundColor,insetBorder:css(inset).borderTopWidth,insetRadius:css(inset).borderTopLeftRadius,insetHeader:css(inset.firstChild).backgroundColor,tabs:css(surfaceRoles.querySelector('.trellis-dialog-tabs')).backgroundColor,fixed:css(fixed).backgroundColor,fixedBorder:css(fixed).borderTopWidth,fixedHeader:css(fixed.firstChild).backgroundColor};})()`); // NEW
        assert.ok(parseFloat(roles.cardBorder) >= 0.75 && parseFloat(roles.cardBorder) <= 1.25); assert.equal(roles.cardShadow === 'none', !night); // CHANGE: Windows DPI snapping can report a one-pixel CSS border as 0.8px.
        assert.equal(roles.group, night ? 'rgb(32, 39, 41)' : 'rgb(250, 247, 240)'); assert.equal(roles.groupBorder, '0px'); assert.equal(roles.groupShadow, 'none'); // NEW
        assert.equal(roles.header, night ? 'rgb(53, 66, 68)' : 'rgb(242, 236, 226)'); // NEW
        assert.equal(roles.inset, night ? 'rgb(37, 48, 51)' : 'rgb(250, 247, 240)'); assert.equal(parseFloat(roles.insetBorder) > 0, night); assert.equal(parseFloat(roles.insetRadius), night ? 6 : 0); // CHANGE: compare bordered versus flat geometry independently of device scale.
        assert.equal(roles.insetHeader, night ? 'rgb(37, 48, 51)' : 'rgb(242, 236, 226)'); assert.equal(roles.tabs, night ? 'rgb(42, 51, 53)' : 'rgb(250, 247, 240)'); // NEW
        assert.equal(roles.fixed, 'rgb(250, 247, 240)'); assert.equal(roles.fixedBorder, '0px'); assert.equal(roles.fixedHeader, 'rgb(242, 236, 226)'); // NEW
        await run('surfaceRoles.remove();void 0;'); // NEW
    } // NEW
    async function verifyPalette() { // NEW
        await run(`window.themeProbe=document.createElement('section');themeProbe.className='trellis-surfaces';themeProbe.dataset.trellisSurface='section';document.body.append(themeProbe);window.hostButton=Trellis.ui.button('Host action','open');document.body.append(hostButton);for(const variant of ['open','add','close','danger','neutral','mode'])themeProbe.append(Trellis.ui.button(variant,variant,()=>{}, {active:variant==='mode'}));themeProbe.append(Trellis.ui.button('Filled add','add',()=>{}, {filled:true}));for(const button of themeProbe.querySelectorAll('button'))button.style.transition='none';void 0;`); // CHANGE: isolate palette measurements from animations in a hidden compositor.
        const hostBefore = await run(`({background:getComputedStyle(hostButton).backgroundColor,color:getComputedStyle(hostButton).color})`); // NEW
        for (const night of [false, true]) { // NEW
            await run('Trellis.ui.dialogTheme.setNightMode(' + night + ');void 0;'); // NEW
            await run('new Promise(resolve=>setTimeout(resolve,150))'); // NEW: allow the existing semantic-button transitions to finish.
            const result = await run(`(()=>{const css=getComputedStyle(themeProbe),value=name=>css.getPropertyValue('--trellis-'+name).trim();return {base:css.backgroundColor,ink:css.color,tokens:Object.fromEntries(['surface-base','surface-canvas','surface-header','surface-inset','surface-ink','surface-muted','control-border','focus','blue','blue-soft','green','green-soft','red','red-soft','warning','warning-soft','teal','teal-soft'].map(name=>[name,value(name)])),buttons:[...themeProbe.querySelectorAll('button')].map(button=>{const style=getComputedStyle(button);return {variant:button.textContent,color:style.color,background:style.backgroundColor};}),host:{background:getComputedStyle(hostButton).backgroundColor,color:getComputedStyle(hostButton).color}};})()`); // NEW
            assert.equal(result.base, night ? 'rgb(42, 51, 53)' : 'rgb(255, 253, 250)'); // NEW
            assert.equal(result.ink, night ? 'rgb(237, 243, 241)' : 'rgb(61, 53, 44)'); assert.deepEqual(result.host, hostBefore); // NEW
            for (const role of ['base','canvas','header','inset']) { // NEW
                assert.ok(contrast(result.tokens['surface-ink'], result.tokens['surface-' + role]) >= 4.5, role + ' text contrast'); // NEW
                assert.ok(contrast(result.tokens.focus, result.tokens['surface-' + role]) >= 3, role + ' focus contrast'); // NEW
            } // NEW
            assert.ok(contrast(result.tokens['surface-muted'], result.tokens['surface-base']) >= 4.5, 'muted text contrast'); // NEW
            assert.ok(contrast(result.tokens['control-border'], result.tokens['surface-base']) >= 3, 'control border contrast'); // NEW
            for (const role of ['blue','green','red','warning','teal']) assert.ok(contrast(result.tokens[role], result.tokens[role + '-soft']) >= 4.5, role + ' status contrast'); // NEW
            for (const button of result.buttons) assert.ok(contrast(button.color, button.background) >= 4.5, button.variant + ' button contrast'); // NEW
            assert.equal(result.buttons[0].color, night ? 'rgb(147, 197, 253)' : 'rgb(29, 78, 216)'); // NEW
            assert.equal(result.buttons[1].color, night ? 'rgb(134, 239, 172)' : 'rgb(22, 101, 52)'); // NEW
            assert.equal(result.buttons[2].color, night ? 'rgb(252, 165, 165)' : 'rgb(185, 28, 28)'); // NEW
            await verifySurfaceRoles(night); // NEW: assert flat Parchment groups, retained cards and unchanged Midnight geometry in the real cascade.
        } // NEW
        await run('themeProbe.remove();hostButton.remove();Trellis.ui.dialogTheme.setNightMode(false);void 0;'); // NEW
    } // NEW
    /** Capture both manual themes independently of the surrounding editor's light/dark scheme. */ // NEW
    async function capturePair(name) { // NEW
        await run(`for(const button of document.querySelectorAll('.trellis-surfaces .trellis-button'))button.style.transition='none';void 0;`); // NEW: captures measure the final palette, independently of hidden-window animation scheduling.
        for (const night of [false, true]) { // NEW
            await run('Trellis.ui.dialogTheme.setNightMode(' + night + ');void 0;'); // NEW
            await run('new Promise(resolve=>setTimeout(resolve,150))'); // NEW
            const colors = await run('(' + collectContrastPairs.toString() + ')()'); // CHANGE: inspect rendered text, fields, and essential control boundaries.
            const failures = colors.filter(color => contrast(color.color, color.background) < (color.minimum || 4.5)); // NEW
            fs.writeFileSync(path.join(output, name + (night ? '-midnight' : '-parchment') + '-contrast.json'), JSON.stringify(failures, null, 2)); // NEW
            assert.deepEqual(failures, [], name + ' visible text contrast'); // NEW
            await capture(name + (night ? '-midnight' : '-parchment')); // NEW
        } // NEW
        await run('Trellis.ui.dialogTheme.setNightMode(false);void 0;'); // NEW
    } // NEW
    async function loadYear(name, dark = false) { // CHANGE
        await win.loadFile(path.join(output, name + '.html')); // NEW
        await run('window.Draw={loadPlugin(){}};' + (fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8') + '\n' + fs.readFileSync(path.join(plugins, 'Trellis_UI_Cleanup.js'), 'utf8'))); // NEW
        await run('Trellis.ui.dialogTheme.setNightMode(false);void 0;'); // NEW
        await run(`const nativeStyle=document.createElement('style');nativeStyle.textContent=${JSON.stringify(fs.readFileSync(path.join(webapp, 'styles/grapheditor.css'), 'utf8'))};document.head.prepend(nativeStyle);document.body.className='geEditor${dark ? ' geDarkMode' : ''}';document.documentElement.style.colorScheme=document.body.style.colorScheme='${dark ? 'dark' : 'light'}';const scroll=document.querySelector('.yp-scroll-body'),demand=document.querySelector('[data-year-plan-strip="demand"]');scroll.scrollTop+=demand.getBoundingClientRect().top-scroll.getBoundingClientRect().top-12;`); // NEW
    } // NEW
    try { // NEW
        if (fs.existsSync(path.join(output, 'year-plan-before.html'))) { await loadYear('year-plan-before'); await capture('year-plan-before'); } // NEW
        await loadYear('year-plan-expanded'); // NEW
        const hierarchy = await run(`(()=>{const style=selector=>getComputedStyle(document.querySelector(selector));return {canvas:style('.yp-scroll-body').backgroundColor,section:style('[data-year-plan-strip="demand"]').backgroundColor,header:style('[data-year-plan-strip="demand"] > .yp-strip-header').backgroundColor,inset:style('.yp-demand-channel').backgroundColor,entry:style('.yp-demand-line-shell').backgroundColor,shadow:style('[data-year-plan-strip="demand"]').boxShadow,nestedShadow:style('.yp-demand-channel').boxShadow};})()`); // NEW
        assert.notEqual(hierarchy.canvas, hierarchy.section); assert.notEqual(hierarchy.header, hierarchy.section); // NEW
        assert.notEqual(hierarchy.inset, hierarchy.entry); assert.equal(hierarchy.inset, hierarchy.canvas); assert.equal(hierarchy.shadow, 'none'); assert.equal(hierarchy.nestedShadow, 'none'); // CHANGE: light nested groups share the canvas and no longer introduce section elevation.
        await capture('year-plan-after'); // NEW
        await capturePair('year-plan'); // NEW
        await loadYear('year-plan-picker'); await capture('year-plan-picker'); await loadYear('year-plan-expanded'); // NEW
        await run(`const target=document.querySelector('.yp-demand-line-shell');target.classList.add('yp-target-highlight');if(getComputedStyle(target).outlineStyle!=='solid')throw new Error('Target highlight lost');target.classList.remove('yp-target-highlight');const probe=document.createElement('div');probe.className='geDialog';probe.style.background='rgb(19, 37, 51)';document.body.append(probe);if(getComputedStyle(probe).backgroundColor!=='rgb(19, 37, 51)')throw new Error('Native dialog styling leaked');probe.remove();`); // NEW
        await loadYear('year-plan-collapsed'); await capture('year-plan-collapsed'); // NEW
        await loadYear('year-plan-disabled'); // NEW
        assert.equal(await run(`getComputedStyle(document.querySelector('[data-demand-channel-id="farm_store"]')).opacity`), '0.62'); // NEW
        await capture('year-plan-disabled'); // NEW
        await loadYear('year-plan-expanded', true); // NEW
        assert.equal(await run(`getComputedStyle(document.querySelector('[data-year-plan-strip="demand"]')).backgroundColor`), hierarchy.section); // NEW
        assert.equal(await run(`(()=>{const editor=document.createElement('div');editor.className='trellis-surfaces';editor.dataset.trellisSurfaceTheme='editor';editor.dataset.trellisSurface='section';document.body.append(editor);const color=getComputedStyle(editor).backgroundColor;editor.remove();return color;})()`), hierarchy.section); // CHANGE: all owned surfaces now follow the explicit personal preference.
        await capture('year-plan-dark-editor'); // NEW
        win.setSize(800, 1000); await loadYear('year-plan-expanded'); // NEW
        assert.equal(await run(`(()=>{const channel=document.querySelector('.yp-demand-channel'),box=channel.getBoundingClientRect(),body=document.querySelector('.yp-scroll-body').getBoundingClientRect();return box.left>=body.left&&box.right<=body.right;})()`), true); // NEW
        assert.equal(await run(`(()=>{const channel=document.querySelector('.yp-demand-channel');channel.querySelector('input[type="text"]').value='Restaurant with a very long name serving the entire local community';return channel.scrollWidth<=channel.clientWidth+1;})()`), true); // NEW
        await capture('year-plan-narrow'); win.setSize(1440, 1000); // NEW
        await win.webContents.setZoomFactor(1.25); await loadYear('year-plan-expanded'); await capture('year-plan-zoom'); win.webContents.setZoomFactor(1); // NEW
        await win.loadFile(path.join(output, 'allocate-panel.html')); // NEW
        assert.equal(await run(`document.querySelector('.trellis-allocate-hud').dataset.trellisSurface`), 'canvas'); // NEW
        assert.equal(await run(`getComputedStyle(document.querySelector('.trellis-allocate-hud')).backgroundColor`), await run(`getComputedStyle(document.querySelector('[data-trellis-quickstart="allocation-preview"]')).backgroundColor`)); // CHANGE: the light allocation inset shares its opaque canvas.
        await capture('allocate-after'); // NEW

        // Start a real graph for the production floating-panel builders. // NEW
        await win.loadURL('data:text/html,' + encodeURIComponent('<!doctype html><body style="margin:0;background:#eef0f3"><div id="graph" style="width:100vw;height:100vh"></div></body>')); // NEW
        await run('window.mxLoadResources=false;window.mxLoadStylesheets=false;'); // NEW
        await run(require('./fixture-source.cjs').pluginRuntime());
        await run(fs.readFileSync(path.join(webapp, 'mxgraph/mxClient.js'), 'utf8')); // NEW
        await run('window.Draw={loadPlugin(){}};' + (fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8') + '\n' + fs.readFileSync(path.join(plugins, 'Trellis_UI_Cleanup.js'), 'utf8'))); // NEW
        await run(`window.graph=new mxGraph(document.getElementById('graph'));graph.isSpecialColor=()=>false;const actions=new Map();window.ui=Object.assign(new mxEventSource(),{editor:Object.assign(new mxEventSource(),{graph}),actions:{addAction(id,fn){const action={funct:fn};actions.set(id,action);return action;},get:id=>actions.get(id)},menus:{get(){return null;}},getCurrentFile:()=>({getTitle:()=> 'Layered surfaces'}),handleError(error){throw error;}});window.Draw={loadPlugin:fn=>fn(ui)};window.Editor={moveImage:''};window.TrellisContextMenu={install(){},register(){}};const value=mxUtils.createXmlDocument().createElement('object');for(const [key,val]of Object.entries({garden_module:'1',label:'Market garden',garden_name:'Market garden',city_id:'1',unit_system:'metric',default_bed_width_cm:'80',default_bed_length_cm:'300'}))value.setAttribute(key,val);window.garden=graph.insertVertex(graph.getDefaultParent(),'garden',value,300,100,600,550);graph.setSelectionCell(garden);void 0;`); // NEW
        await run(fs.readFileSync(path.join(webapp, 'js/trellis-reference-core.js'), 'utf8')); // CHANGE: the production catalog builders require native garden definitions.
        await run(`window.referenceId=0;window.referenceStore=TrellisReferenceCore.capture({schema:{},tables:{}},null,{},()=> 'surface-reference-'+ ++referenceId);garden.value.setAttribute(TrellisReferenceCore.ATTR,JSON.stringify(referenceStore));graph.__trellisReferences={isDraftReady:()=>true,read:()=>referenceStore,catalog:(_scope,key)=>TrellisReferenceCore.catalog(referenceStore,key),scopeForConsumer:()=>garden,gardenFor:()=>garden,activeGarden:()=>garden};void 0;`); // CHANGE: isolated read-only catalogs exercise the real UI without a defaults database or secure-context UUID dependency.
        await run('window.TrellisNarrationAssetBase=' + JSON.stringify(pathToFileURL(path.join(webapp, 'audio/narration/')).href) + ';void 0;'); // CHANGE
        for (const name of ['trellis-quickstart-catalog.js', 'trellis-narration-catalog.js', 'trellis-narration.js']) await run(fs.readFileSync(path.join(webapp, 'js', name), 'utf8')); // CHANGE
        await run(fs.readFileSync(path.join(plugins, 'Garden_Quickstart.js'), 'utf8')); // NEW
        await run('graph.__trellisQuickstart.show();void 0;'); // NEW
        await run('new Promise(resolve=>setTimeout(resolve,100))'); // NEW
        const quickstart = await run(`(()=>{const card=document.querySelector('.trellis-quickstart-card');return {body:getComputedStyle(card).backgroundColor,header:getComputedStyle(card.querySelector('header')).backgroundColor};})()`); // NEW
        assert.equal(quickstart.body, 'rgb(255, 253, 250)'); assert.notEqual(quickstart.body, quickstart.header); // CHANGE: Quickstart shares Parchment instead of overriding the base color.
        await run(`document.getElementById('trellis-shared-surface-styles').sheet.disabled=true`); await capture('quickstart-before'); // NEW
        await run(`document.getElementById('trellis-shared-surface-styles').sheet.disabled=false`); await capture('quickstart-after'); // NEW
        await capturePair('quickstart'); // NEW
        await run('graph.__trellisQuickstart.close();void 0;'); // NEW
        await run(fs.readFileSync(path.join(plugins, 'Garden_Irrigation_Planner.js'), 'utf8')); // NEW
        await run('graph.__trellisIrrigationPlanner.openIrrigationMode(garden,{preserveViewport:true});void 0;'); // NEW
        assert.ok(await run(`document.querySelector('.trellis-irrigation-mode-hud [data-trellis-surface="section"]')!==null`)); // NEW
        await run(`document.getElementById('trellis-shared-surface-styles').sheet.disabled=true`); await capture('irrigation-before'); // NEW
        await run(`document.getElementById('trellis-shared-surface-styles').sheet.disabled=false`); // NEW
        await capture('irrigation-after'); // NEW
        await capturePair('irrigation'); // NEW
        await run('graph.__trellisIrrigationPlanner.closeIrrigationMode();void 0;'); // NEW
        await run(fs.readFileSync(path.join(plugins, 'Garden_Equipment.js'), 'utf8')); // NEW
        await run('graph.__trellisEquipment.openDialog(garden);void 0;'); // NEW
        await run(`document.getElementById('trellis-shared-surface-styles').sheet.disabled=true`); await capture('equipment-before'); // NEW
        await run(`document.getElementById('trellis-shared-surface-styles').sheet.disabled=false`); // NEW
        await capture('equipment-after'); // NEW
        await capturePair('equipment'); // NEW
        await verifyPalette(); // NEW
        for (const name of ['scheduler', 'object-details', 'task-manager', 'inventories']) { // NEW
            await win.loadFile(path.join(output, name + '.html')); // NEW
            await run('window.Draw={loadPlugin(){}};' + (fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8') + '\n' + fs.readFileSync(path.join(plugins, 'Trellis_UI_Cleanup.js'), 'utf8'))); // NEW
            await capturePair(name); // NEW
        } // NEW
        console.log('SURFACE_RENDER_OK ' + JSON.stringify({ hierarchy, quickstart, screenshots: output })); // NEW
        win.destroy(); app.exit(0); // NEW
    } catch (error) { console.error(error.stack || error); try { await capture('failure'); } catch (_) {} win.destroy(); app.exit(1); } // NEW
}).catch(error => { console.error(error.stack || error); app.exit(1); }); // NEW

/** WCAG relative luminance for the opaque hex/rgb colors returned by the browser. */ // NEW
function contrast(a, b) { // NEW
    function luminance(color) { // NEW
        const channels = color.startsWith('#') ? color.slice(1).match(/../g).map(value => parseInt(value, 16)) : color.match(/[\d.]+/g).slice(0, 3).map(Number); // NEW
        const linear = channels.map(value => { const s = value / 255; return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4; }); // NEW
        return linear[0] * .2126 + linear[1] * .7152 + linear[2] * .0722; // NEW
    } // NEW
    const x = luminance(a), y = luminance(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); // NEW
} // NEW

/** Run in Chromium; composite translucent surfaces before checking their foreground contrast. */ // NEW
function collectContrastPairs() { // NEW
    const result = []; // NEW
    function rgba(value) { // NEW
        const values = value.match(/[\d.]+/g)?.map(Number); // NEW
        if (!values) return [0, 0, 0, 0]; // NEW
        return value.startsWith('color(srgb') ? [...values.slice(0, 3).map(channel => channel * 255), values[3] ?? 1] : [...values.slice(0, 3), values[3] ?? 1]; // NEW
    } // NEW
    function background(node) { // NEW
        const layers = []; for (let parent = node; parent; parent = parent.parentElement) layers.push(rgba(getComputedStyle(parent).backgroundColor)); // NEW
        let value = [255, 255, 255]; // NEW
        for (const color of layers.reverse()) value = value.map((channel, i) => color[i] * color[3] + channel * (1 - color[3])); // NEW
        return 'rgb(' + value.map(Math.round).join(',') + ')'; // NEW
    } // NEW
    function eligible(node) { // NEW
        if (!node.closest('.trellis-surfaces') || node.closest('svg,canvas,style,script,[contenteditable],[disabled],[aria-disabled="true"]') || !node.getClientRects().length) return false; // NEW
        for (let parent = node; parent; parent = parent.parentElement) if (Number(getComputedStyle(parent).opacity) < 1) return false; // NEW
        return true; // NEW
    } // NEW
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); // NEW
    while (walker.nextNode()) { // NEW
        const text = walker.currentNode, node = text.parentElement, content = text.textContent.trim(); // NEW
        if (!content || !eligible(node)) continue; // NEW
        const color = getComputedStyle(node).color; if (rgba(color)[3] === 0) continue; // NEW
        result.push({ text: content.slice(0, 70), color, background: background(node) }); // NEW
    } // NEW
    for (const node of document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=color]):not([type=range]),select,textarea')) { // NEW
        if (!eligible(node)) continue; const css = getComputedStyle(node), fill = background(node); // NEW
        if (rgba(css.color)[3] !== 0) result.push({ text: 'Field: ' + (node.getAttribute('aria-label') || node.name || node.type), color: css.color, background: fill }); // NEW
        if (css.borderLeftStyle !== 'none' && parseFloat(css.borderLeftWidth)) result.push({ text: 'Control boundary: ' + (node.name || node.type), color: css.borderLeftColor, background: fill, minimum: 3 }); // NEW
    } // NEW
    return result; // NEW
} // NEW

// CHANGE: isolated renderers load the production preference dependency before shared surfaces.
