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
            await run('window.Draw={loadPlugin(){}};' + fs.readFileSync(path.join(project, 'drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8')); // NEW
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
        console.log('PARCHMENT_STARTUP_OK ' + output); win.destroy(); app.exit(0); // NEW
    } catch (error) { console.error(error.stack || error); win.destroy(); app.exit(1); } // CHANGE: load failures must terminate without waiting for error-page animation frames.
}).catch(error => { console.error(error); app.exit(1); }); // NEW

/** Called inside Chromium to compare the entire visible form before and after shared styles install. */ // NEW
function inspectSplash() { // NEW
    const shell = document.querySelector('.trellis-splash-dialog'), center = shell.querySelector('.trellis-splash-center'), css = getComputedStyle(shell); // NEW
    return { background: css.backgroundColor, text: getComputedStyle(center).color, scheme: getComputedStyle(center).colorScheme, inlineBase: center.style.getPropertyValue('--trellis-surface-base'), fields: [...center.querySelectorAll('input:not([type=file]):not([type=checkbox]),select,textarea')].map(field => { const style = getComputedStyle(field); return { background: style.backgroundColor, text: style.color, border: style.borderColor, placeholder: getComputedStyle(field, '::placeholder').color }; }) }; // NEW
} // NEW

/** Relative luminance of the opaque rgb colors measured from real controls. */ // NEW
function contrastRatio(first, second) { // NEW
    function luminance(color) { // NEW
        const linear = color.match(/[\d.]+/g).slice(0, 3).map(value => { const channel = Number(value) / 255; return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4; }); // NEW
        return linear[0] * .2126 + linear[1] * .7152 + linear[2] * .0722; // NEW
    } // NEW
    const a = luminance(first), b = luminance(second); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05); // NEW
} // NEW
