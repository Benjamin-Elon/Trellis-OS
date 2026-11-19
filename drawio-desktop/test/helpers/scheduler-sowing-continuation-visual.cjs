const assert = require('node:assert/strict'); // CHANGE
const fs = require('node:fs'); // CHANGE
const path = require('node:path'); // CHANGE
const { app, BrowserWindow } = require('electron'); // CHANGE

// Render the production timeline in Chromium and measure its joined edges in both dialog themes. // CHANGE
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // CHANGE
const profile = path.join(app.getPath('temp'), 'trellis-sowing-visual-' + process.pid); // CHANGE
fs.mkdirSync(profile, { recursive: true }); app.setPath('userData', profile); // CHANGE
const outputDir = path.resolve(process.argv[2] || path.join(app.getPath('temp'), 'trellis-sowing-visual')); // CHANGE

app.whenReady().then(async () => { // CHANGE
    fs.mkdirSync(outputDir, { recursive: true }); // CHANGE
    const win = new BrowserWindow({ show: false, width: 1000, height: 500, webPreferences: { sandbox: false, backgroundThrottling: false } }); // CHANGE
    let fixture; // CHANGE
    try { // CHANGE
        const { createSchedulerOverlapFixture, waitFor } = require('./scheduler-overlap-fixture.cjs'); // CHANGE
        fixture = createSchedulerOverlapFixture(null, { cropAttrs: { sow_date: '2026-12-15', harvest_end: '2027-08-19' } }); // CHANGE
        fixture.plants[0].days_maturity = 240; // CHANGE
        await fixture.open(); const dialog = fixture.getDialog(); // CHANGE
        await waitFor(() => dialog.querySelector('[data-usl-sowing-continuation]')); // CHANGE
        const section = dialog.querySelector('[data-usl-sowing-continuation]').closest('.usl-scheduler-section'); // CHANGE
        const schedulerCSS = dialog.querySelector('style').textContent; // CHANGE
        const uiSource = fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8'); // CHANGE
        const surfaceCSS = uiSource.slice(uiSource.indexOf('function ensureSurfaceStyles')).match(/style.textContent = `([\s\S]*?)`;/)[1]; // CHANGE
        const results = []; // CHANGE
        for (const theme of ['parchment', 'dark']) { // CHANGE
            const html = `<!doctype html><html data-trellis-dialog-theme="${theme === 'dark' ? 'midnight' : 'parchment'}"><head><meta charset="utf-8"><style>${surfaceCSS}\n${schedulerCSS}\nbody{margin:24px;background:var(--trellis-surface-canvas);font:12px Arial}.usl-scheduler-dialog{width:940px;padding:12px;box-sizing:border-box}</style></head><body class="trellis-surfaces"><div class="usl-scheduler-dialog trellis-surfaces">${section.outerHTML}</div></body></html>`; // CHANGE
            const htmlPath = path.join(outputDir, 'sowing-continuation-' + theme + '.html'); // CHANGE
            fs.writeFileSync(htmlPath, html); await win.loadFile(htmlPath); // CHANGE
            const measurements = await win.webContents.executeJavaScript(`(() => { // CHANGE
                const grey=document.querySelector('[data-usl-sowing-continuation]'),green=grey.previousElementSibling,pill=grey.parentElement; // CHANGE
                const g=green.getBoundingClientRect(),p=grey.getBoundingClientRect(),c=pill.getBoundingClientRect(); // CHANGE
                return {gap:p.left-g.right,heightDifference:p.height-g.height,outerWidth:c.width,totalWidth:g.width+p.width,grey:getComputedStyle(grey).backgroundColor,green:getComputedStyle(green).backgroundColor,surface:getComputedStyle(document.querySelector('.usl-scheduler-section')).backgroundColor,radius:getComputedStyle(pill).borderRadius,overflow:getComputedStyle(pill).overflow,tooltip:grey.title,bodyOverflow:document.body.scrollWidth>innerWidth}; // CHANGE
            })()`); // CHANGE
            assert.ok(Math.abs(measurements.gap) < 0.1); assert.ok(Math.abs(measurements.heightDifference) < 0.1); // CHANGE
            assert.ok(Math.abs(measurements.outerWidth - measurements.totalWidth) < 0.1); // CHANGE
            assert.equal(measurements.grey, 'rgb(229, 231, 235)'); assert.equal(measurements.overflow, 'hidden'); // CHANGE
            assert.equal(measurements.bodyOverflow, false); assert.match(measurements.tooltip, /Preview only/); // CHANGE
            assert.equal(measurements.surface, theme === 'dark' ? 'rgb(42, 51, 53)' : 'rgb(255, 253, 250)'); // CHANGE
            fs.writeFileSync(path.join(outputDir, 'sowing-continuation-' + theme + '.png'), (await win.webContents.capturePage()).toPNG()); // CHANGE
            results.push({ theme, ...measurements }); // CHANGE
        } // CHANGE
        console.log('SOWING_VISUAL_RESULT:' + JSON.stringify({ outputDir, results })); // CHANGE
    } catch (error) { console.error(error); process.exitCode = 1; } // CHANGE
    finally { fixture?.close(); win.destroy(); app.exit(process.exitCode || 0); } // CHANGE
}); // CHANGE
