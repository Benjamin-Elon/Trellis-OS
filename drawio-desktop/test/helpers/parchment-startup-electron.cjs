/** Render the real source and bundled splash markup before plugins and under an active Midnight preference. */ // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const { pathToFileURL } = require('node:url'); // NEW
const { app, BrowserWindow } = require('electron'); // NEW
const project = path.resolve(__dirname, '../..'), output = path.join(project, '.test-artifacts/parchment-startup'); // NEW
app.setPath('userData', path.join(output, 'profile-' + process.pid)); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // CHANGE
const watchdog = setTimeout(() => { console.error('Startup renderer timed out'); app.exit(1); }, 60000); app.once('will-quit', () => clearTimeout(watchdog)); // NEW

app.whenReady().then(async () => { // NEW
    const win = new BrowserWindow({ show: false, width: 1100, height: 900, webPreferences: { sandbox: false, backgroundThrottling: false } }), run = code => win.webContents.executeJavaScript(code); // CHANGE
    async function capture(name) { // NEW
        await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // NEW
        await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); // NEW
        fs.writeFileSync(path.join(output, name + '.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
    } // NEW
    try { // NEW
        for (const implementation of ['source', 'bundle', 'source-license', 'bundle-license']) { // CHANGE
            await win.loadURL(pathToFileURL(path.join(output, 'splash-' + implementation + '.html')).href); // CHANGE: use an encoded file URL for workspace paths containing spaces.
            const before = await run('(' + inspectSplash.toString() + ')()'); // NEW
            if (implementation.endsWith('-license')) {
                const options = await run(`[...document.querySelectorAll('.trellis-declaration input[type=radio]')].map(input => input.getBoundingClientRect().width)`);
                assert.equal(options.length, 3);
                assert.ok(options.every(width => width > 0 && width < 48));
            }
            assert.equal(before.background, 'rgb(250, 247, 240)'); assert.equal(before.text, 'rgb(61, 53, 44)'); assert.equal(before.scheme, 'light'); // CHANGE: startup uses the current continuous ivory canvas token.
            assert.equal(before.inlineBase, ''); assert.ok(before.fields.every(field => field.background === 'rgb(255, 253, 250)' && field.text === 'rgb(61, 53, 44)')); // NEW
            assert.ok(contrastRatio(before.text, before.background) >= 4.5, 'startup text contrast'); // NEW
            for (const field of before.fields) { // CHANGE
                assert.equal(field.border, 'rgb(140, 122, 101)', 'startup control boundaries use the Parchment control token'); // NEW
                assert.ok(contrastRatio(field.text, field.background) >= 4.5, 'field text contrast'); assert.ok(contrastRatio(field.placeholder, field.background) >= 4.5, 'placeholder contrast'); // NEW
                assert.ok(contrastRatio(field.border, field.background) >= 3, 'control boundary contrast'); // NEW
            } // NEW
            await capture('splash-' + implementation + '-before-plugins'); // NEW
            await run('document.body.classList.remove("geDarkMode");void 0;'); assert.deepEqual(await run('(' + inspectSplash.toString() + ')()'), before); // NEW
            await capture('splash-' + implementation + '-light-editor'); await run('document.body.classList.add("geDarkMode");void 0;'); // NEW
            await run('window.Draw={loadPlugin(){}};' + (fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8') + '\n' + fs.readFileSync(path.join(project, 'drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8'))); // NEW
            await run('Trellis.ui.dialogTheme.setNightMode(true);void 0;'); // NEW
            const after = await run('(' + inspectSplash.toString() + ')()'); assert.deepEqual(after, before); // NEW
            if (after.fields.length) { // NEW
                win.webContents.debugger.attach('1.3'); await win.webContents.debugger.sendCommand('DOM.enable'); await win.webContents.debugger.sendCommand('CSS.enable'); // CHANGE: hidden windows use Chromium's actual keyboard-focus pseudo-state.
                const document = await win.webContents.debugger.sendCommand('DOM.getDocument'); // NEW
                const field = await win.webContents.debugger.sendCommand('DOM.querySelector', { nodeId: document.root.nodeId, selector: '.trellis-splash-center input[type=text]' }); // NEW
                await win.webContents.debugger.sendCommand('CSS.forcePseudoState', { nodeId: field.nodeId, forcedPseudoClasses: ['focus', 'focus-visible'] }); // NEW
                const focus = await run(`getComputedStyle(document.querySelector('.trellis-splash-center input[type=text]')).outlineColor`); // NEW
                assert.equal(focus, 'rgb(37, 99, 235)'); assert.ok(contrastRatio(focus, after.fields[0].background) >= 3, 'focus indicator contrast'); // NEW
                win.webContents.debugger.detach(); // NEW
            } // NEW
            await run(`const nested=document.createElement('section');nested.className='trellis-surfaces';nested.dataset.trellisSurface='section';document.querySelector('.trellis-splash-center').append(nested);window.scopeProbe=nested;void 0;`); // NEW
            assert.equal(await run('getComputedStyle(scopeProbe).backgroundColor'), 'rgb(255, 253, 250)'); // NEW
            await run(`const editor=document.createElement('section');editor.className='trellis-surfaces';editor.dataset.trellisSurface='section';document.body.append(editor);window.editorProbe=editor;void 0;`); // NEW
            assert.equal(await run('getComputedStyle(editorProbe).backgroundColor'), 'rgb(42, 51, 53)'); // NEW
            await run('editorProbe.remove();scopeProbe.remove();void 0;'); await capture('splash-' + implementation + '-night-editor'); // NEW
            win.setSize(460, 720); await run(`document.querySelector('.trellis-splash-dialog').classList.add('trellis-splash-compact');document.querySelector('.trellis-splash-dialog').style.setProperty('--trellis-splash-dialog-width','410px');document.querySelector('.trellis-splash-dialog').style.setProperty('--trellis-splash-dialog-height','650px');document.querySelector('.trellis-splash-dialog').style.setProperty('--trellis-workspace-center-x','230px');document.querySelector('.trellis-splash-dialog').style.setProperty('--trellis-workspace-center-y','360px');void 0;`); // CHANGE: apply the compact class supplied by the production workspace-layout hook.
            await capture('splash-' + implementation + '-narrow'); // NEW
            assert.equal(await run(`document.querySelector('.trellis-splash-center').scrollWidth<=document.querySelector('.trellis-splash-center').clientWidth+1`), true); // NEW
            win.setSize(1100, 900); // NEW
        } // NEW
        await verifyViewportLayout(win, run, capture); // NEW: exercise live layout independently of serialized fixture dimensions.
        console.log('PARCHMENT_STARTUP_OK ' + output); win.destroy(); app.exit(0); // NEW
    } catch (error) { console.error(error.stack || error); win.destroy(); app.exit(1); } // CHANGE: load failures must terminate without waiting for error-page animation frames.
}).catch(error => { console.error(error); app.exit(1); }); // NEW

/** Render the real splash above a shorter diagram and its populated bottom tab row. */ // NEW
async function verifyViewportLayout(win, run, capture) { // NEW
    const protocol = win.webContents.debugger; // NEW
    protocol.attach('1.3'); // NEW
    for (const implementation of ['source', 'bundle']) { // NEW
        await win.loadURL(pathToFileURL(path.join(output, 'splash-' + implementation + '.html')).href); // NEW
        await run(fs.readFileSync(path.join(project, 'drawio/src/main/webapp/js/trellis-splash.js'), 'utf8')); // NEW
        await run(` // NEW
            const diagram = document.createElement('div'); diagram.className = 'geDiagramContainer'; diagram.style.cssText = 'grid-column:1/-1;margin:0';
            const tabs = document.createElement('div'); tabs.className = 'geTabContainer'; tabs.textContent = 'Page 1'; document.body.prepend(diagram, tabs);
            window.viewportUi = { container:document.body, diagramContainer:diagram };
            window.viewportSplash = { container:document.querySelector('.trellis-splash-root'), isTrellisLicenseWizardComplete:()=>true };
            window.viewportOuter = { container:document.querySelector('.trellis-splash-dialog'), bg:document.querySelector('.trellis-splash-backdrop'), close() { this.container.remove(); this.bg.remove(); } };
            window.electron = { request(_payload, callback) { callback('trellis-garden-sunrise.png'); } };
            TrellisSplashEnhancements.decorateOuterDialog(viewportUi, viewportSplash, viewportOuter);
            void 0;
        `); // NEW
        await run(`new Promise((resolve,reject)=>{let attempts=0;const check=()=>{if(viewportOuter.bg.classList.contains('trellis-splash-has-image'))resolve();else if(attempts++>300)reject(Error('Splash background did not load'));else setTimeout(check,10);};check();})`); // NEW
        for (const scale of [1, 1.25]) { // NEW
            for (const [width, height] of [[1536, 864], [1920, 1080], [900, 700], [820, 700], [460, 580]]) { // NEW
                await protocol.sendCommand('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false }); // NEW
                await run("window.dispatchEvent(new Event('resize'));new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))"); // NEW
                const geometry = await run('(' + inspectViewport.toString() + ')()'); // NEW
                assertViewport(geometry); // NEW
                assert.ok(Math.abs(geometry.diagram.bottom - (geometry.height - 32)) <= 1, 'fixture retains the bottom tab row'); // NEW
                const image = await run("getComputedStyle(viewportOuter.bg.querySelector('img')).objectFit"); // NEW
                assert.equal(image, 'cover'); // NEW
                if (implementation === 'source' && width >= 1536) await capture('splash-viewport-' + width + 'x' + height + '-scale-' + scale); // NEW: retain large-window captures for visual inspection.
            } // NEW
            await capture('splash-' + implementation + '-viewport-scale-' + scale); // NEW
        } // NEW
        await protocol.sendCommand('Emulation.clearDeviceMetricsOverride'); // NEW
        await run(` // NEW
            viewportOuter.close();
            const overlay = document.createElement('div'); overlay.className = 'trellis-identity-gate';
            const bg = document.createElement('div'); bg.className = 'geBackground';
            const panel = document.createElement('section'); panel.className = 'trellis-identity-gate-panel'; panel.textContent = 'Login';
            overlay.append(bg,panel); document.body.append(overlay); window.viewportGate = overlay;
            window.viewportOuter = { container:panel,bg };
            window.electron.request = (_payload, callback)=>callback('missing-viewport-test.png');
            TrellisSplashEnhancements.decorateOuterDialog(viewportUi, viewportSplash, viewportOuter, {waitForVisuals:true});
            panel.classList.remove('trellis-splash-dialog'); viewportOuter.trellisSplashVisualReady;
        `); // NEW
        const failed = await run("({hasImage:viewportOuter.bg.classList.contains('trellis-splash-has-image'),panelWidth:viewportOuter.container.getBoundingClientRect().width,viewportWidth:document.documentElement.clientWidth})"); // NEW
        assert.equal(failed.hasImage, false, 'failed startup image leaves the full-area gradient visible'); // NEW
        assert.ok(Math.abs(failed.panelWidth - Math.min(680, failed.viewportWidth - 48)) <= 1, 'identity gate retains its dedicated panel width'); // NEW
        assertViewport(await run('(' + inspectViewport.toString() + ')()'), false); // NEW
        await capture('splash-' + implementation + '-viewport-fallback-gate'); // NEW
        await run('viewportOuter.trellisSplashCleanup();viewportGate.remove();document.body.classList.remove("trellis-splash-active");void 0;'); // NEW
        assert.equal(await run("document.querySelector('.geTabContainer').getBoundingClientRect().height"), 32, 'editor tabs remain after startup cleanup'); // NEW
    } // NEW
    protocol.detach(); // NEW
} // NEW

/** Inspect painted layers in Chromium; pseudo-element geometry is exposed through computed style. */ // NEW
function inspectViewport() { // NEW
    const rect = element => { const r = element.getBoundingClientRect(); return { left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height }; }; // NEW
    const bg = viewportOuter.bg, fallback = getComputedStyle(bg, '::before'); // NEW
    return { width:document.documentElement.clientWidth,height:document.documentElement.clientHeight,backdrop:rect(bg),image:rect(bg.querySelector('img')),card:rect(viewportOuter.container),diagram:rect(viewportUi.diagramContainer),fallback:{left:parseFloat(fallback.left),top:parseFloat(fallback.top),width:parseFloat(fallback.width),height:parseFloat(fallback.height),background:fallback.backgroundImage},compact:viewportOuter.container.classList.contains('trellis-splash-compact'),scrollOverflow:document.documentElement.scrollWidth>document.documentElement.clientWidth||document.documentElement.scrollHeight>document.documentElement.clientHeight }; // NEW
} // NEW

/** Assert coverage and existing card rules with tolerance for fractional CSS pixels at display scaling. */ // NEW
function assertViewport(geometry, checkCard = true) { // NEW
    const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) <= 1, label + ': ' + actual + ' vs ' + expected); // NEW
    for (const [name, bounds] of [['backdrop',geometry.backdrop],['image',geometry.image],['fallback',geometry.fallback]]) { // NEW
        near(bounds.left, 0, name + ' left'); near(bounds.top, 0, name + ' top'); // NEW
        near(bounds.width, geometry.width, name + ' width'); near(bounds.height, geometry.height, name + ' height'); // NEW
    } // NEW
    assert.notEqual(geometry.fallback.background, 'none'); assert.equal(geometry.scrollOverflow, false, 'no document scrollbar'); // NEW
    if (!checkCard) return; // NEW
    const compact = geometry.width * .92 < 760 || geometry.height * .92 < 600; // NEW
    assert.equal(geometry.compact, compact); // NEW
    near(geometry.card.width, compact ? geometry.width : 760, 'card width'); // NEW
    near(geometry.card.height, compact ? geometry.height : Math.max(600,Math.min(760,geometry.height*.84)), 'card height'); // NEW
    near(geometry.card.left + geometry.card.width / 2, geometry.width / 2, 'card center x'); // NEW
    near(geometry.card.top + geometry.card.height / 2, geometry.height / 2, 'card center y'); // NEW
} // NEW

/** Called inside Chromium to compare the entire visible form before and after shared styles install. */ // NEW
function inspectSplash() { // NEW
    const shell = document.querySelector('.trellis-splash-dialog'), center = shell.querySelector('.trellis-splash-center'), css = getComputedStyle(shell); // NEW
    return { background: css.backgroundColor, text: getComputedStyle(center).color, scheme: getComputedStyle(center).colorScheme, inlineBase: center.style.getPropertyValue('--trellis-surface-base'), fields: [...center.querySelectorAll('input:not([type=file]):not([type=checkbox]):not([type=radio]),select,textarea')].map(field => { const style = getComputedStyle(field); return { background: style.backgroundColor, text: style.color, border: style.borderColor, placeholder: getComputedStyle(field, '::placeholder').color }; }) }; // NEW
} // NEW

/** Relative luminance of the opaque rgb colors measured from real controls. */ // NEW
function contrastRatio(first, second) { // NEW
    function luminance(color) { // NEW
        const linear = color.match(/[\d.]+/g).slice(0, 3).map(value => { const channel = Number(value) / 255; return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4; }); // NEW
        return linear[0] * .2126 + linear[1] * .7152 + linear[2] * .0722; // NEW
    } // NEW
    const a = luminance(first), b = luminance(second); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05); // NEW
} // NEW

// CHANGE: isolated renderers load the production preference dependency before shared surfaces.
