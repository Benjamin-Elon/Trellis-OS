/** Render production crop-editor DOM in Chromium and verify responsive containment. */ // NEW
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow } = require('electron');
const output = path.resolve(__dirname, '../../.test-artifacts/crop-generation');
app.setPath('userData', path.join(output, 'profile-' + process.pid));
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // CHANGE: match the repository's Windows Chromium harness.
app.whenReady().then(async () => {
    const win = new BrowserWindow({ show: false, width: 1200, height: 1000, webPreferences: { sandbox: false, backgroundThrottling: false } }); // CHANGE: match existing isolated rendering fixtures.
    const results = [];
    try {
        for (const state of ['single', 'batch']) for (const theme of ['parchment', 'midnight']) for (const width of [1200, 480]) {
            const html = fs.readFileSync(path.join(output, `${state}-${theme}.html`), 'utf8'); // NEW
            win.setContentSize(width, 1000); await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)); // CHANGE: inline fixtures need no renderer filesystem access.
            await win.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
            const result = await win.webContents.executeJavaScript(`(() => { const dialog = document.querySelector('.usl-plant-editor'), review = document.querySelector('.trellis-crop-review'), panel = document.querySelector('[data-crop-generation]'); return { pageOverflow: document.body.scrollWidth > innerWidth + 1, dialogOverflow: dialog.scrollWidth > dialog.clientWidth + 1, reviewOverflow: review.scrollWidth > review.clientWidth + 1, panelOverflow: panel.scrollWidth > panel.clientWidth + 1, background: getComputedStyle(panel).backgroundColor, inputs: panel.querySelectorAll('input,textarea').length }; })()`);
            results.push({ state, theme, width, ...result }); assert.equal(result.pageOverflow || result.dialogOverflow || result.reviewOverflow || result.panelOverflow, false, JSON.stringify(results.at(-1)));
            win.webContents.invalidate(); await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true });
            await new Promise(resolve => setTimeout(resolve, 80));
            fs.writeFileSync(path.join(output, `${state}-${theme}-${width}.png`), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG());
        }
        fs.writeFileSync(path.join(output, 'measurements.json'), JSON.stringify(results, null, 2)); console.log('CROP_GENERATION_VISUAL_OK:' + JSON.stringify(results));
    } catch (error) { console.error(error); process.exitCode = 1; }
    finally { win.destroy(); app.exit(process.exitCode || 0); }
});
