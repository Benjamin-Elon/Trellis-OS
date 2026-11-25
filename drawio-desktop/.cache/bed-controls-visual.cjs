const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');
const { createSchedulerSummaryFixture } = require('../test/helpers/scheduler-summary-fixture.cjs');
const output = path.join(__dirname, 'bed-controls-visual');
fs.mkdirSync(output, { recursive: true });
app.setPath('userData', path.join(output, 'profile-' + process.pid));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('in-process-gpu');
const pluginDir = path.resolve(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins');
const cleanup = fs.readFileSync(path.join(pluginDir, 'Trellis_UI_Cleanup.js'), 'utf8');
const quote = String.fromCharCode(96);
const surfaceCSS = cleanup.slice(cleanup.indexOf('function ensureSurfaceStyles')).split('style.textContent = ' + quote)[1].split(quote + ';')[0];

function snapshot(element) {
    const clone = element.cloneNode(true), fields = element.querySelectorAll('input,select,textarea');
    clone.querySelectorAll('input,select,textarea').forEach((node, index) => {
        if (node.tagName === 'SELECT') [...node.options].forEach(option => option.toggleAttribute('selected', option.value === fields[index].value));
        else if (node.tagName === 'TEXTAREA') node.textContent = fields[index].value;
        else node.setAttribute('value', fields[index].value);
    });
    return clone.outerHTML;
}

app.whenReady().then(async () => {
    const f = createSchedulerSummaryFixture();
    const win = new BrowserWindow({ show: false, width: 1200, height: 900, webPreferences: { sandbox: false, backgroundThrottling: false } });
    const results = [];
    async function render(name) {
        const markup = f.stack.map(entry => '<div class="visual-dialog" style="width:' + entry.width + 'px;height:' + entry.height + 'px">' + snapshot(entry.element) + '</div>').join('');
        const css = 'body{margin:0;font:13px Arial;background:#ddd}.visual-dialog{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);box-sizing:content-box;padding:24px;background:var(--trellis-surface-canvas);border:1px solid var(--trellis-surface-border);border-radius:5px}.visual-dialog:has(.usl-scheduler-dialog){width:1060px!important;height:800px!important}';
        const file = path.join(output, name + '.html');
        fs.writeFileSync(file, '<!doctype html><html data-trellis-dialog-theme="parchment"><head><meta charset="utf-8"><style>' + surfaceCSS + css + '</style></head><body class="trellis-surfaces">' + markup + '</body></html>');
        await win.loadFile(file);
        const result = await win.webContents.executeJavaScript(`(() => {
            const editor = document.querySelector('.trellis-bed-conditions-editor');
            const footer = editor.lastElementChild, row = footer.firstElementChild;
            const buttons = [...row.querySelectorAll('button')];
            const r = editor.getBoundingClientRect();
            return { labels: [...editor.querySelectorAll('button')].map(b => b.textContent), rows: footer.children.length, align: getComputedStyle(row).justifyContent, sameLine: Math.abs(buttons[0].getBoundingClientRect().top - buttons[1].getBoundingClientRect().top) < 1, visible: buttons.every(b => { const x = b.getBoundingClientRect(); return x.top >= r.top && x.bottom <= r.bottom && x.right <= innerWidth && x.bottom <= innerHeight; }), separator: getComputedStyle(row).borderTopWidth };
        })()`);
        assert.deepEqual(result.labels, ['Set as defaults', 'Cancel', 'Save']);
        assert.equal(result.rows, 1);
        assert.equal(result.align, 'flex-end');
        assert.equal(result.sameLine, true);
        assert.equal(result.visible, true);
        assert.ok(parseFloat(result.separator) > 0, 'footer separator remains visible at the current display scale');
        fs.writeFileSync(file.replace('.html', '.png'), (await win.webContents.capturePage()).toPNG());
        results.push({ name, ...result });
    }
    try {
        const beds = f.api.__testWindow.TrellisGardenBeds;
        beds.writeBedConditions(f.bed, { userBedName: 'Bed 1', sunExposure: 'full_sun', drainage: 'normal', soilTexture: 'loamy' });
        beds._test.showConditionEditorDialog(f.bed);
        await render('direct');
        f.ui.hideDialog();
        await f.open();
        await f.editBed();
        await render('scheduler');
        console.log('BED_CONTROLS_VISUAL_OK ' + JSON.stringify(results));
    } catch (error) {
        console.error(error);
        process.exitCode = 1;
    } finally {
        while (f.stack.length) f.ui.hideDialog();
        f.close();
        win.destroy();
        app.exit(process.exitCode || 0);
    }
});
