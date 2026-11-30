const assert = require('node:assert/strict'); // CHANGE
const fs = require('node:fs'); // CHANGE
const path = require('node:path'); // CHANGE
const { app, BrowserWindow } = require('electron'); // CHANGE

// Render production risk fills and joined capsule edges in Chromium in both dialog themes. // CHANGE
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // CHANGE
app.commandLine.appendSwitch('force-device-scale-factor', '1'); // CHANGE: fixed CSS/device pixels make the 1 px stroke measurements reproducible across desktop scaling settings.
const profile = path.join(app.getPath('temp'), 'trellis-sowing-visual-' + process.pid); // CHANGE
fs.mkdirSync(profile, { recursive: true }); app.setPath('userData', profile); // CHANGE
const outputDir = path.resolve(process.argv[2] || path.join(app.getPath('temp'), 'trellis-sowing-visual')); // CHANGE

/** Read actual painted colours and inner geometry, including very narrow windows. */ // CHANGE
function measureTimeline() { // CHANGE
    const bands = Array.from(document.querySelectorAll('[data-usl-sowing-band]')).map(pill => { // CHANGE
        const grey = pill.querySelector('[data-usl-sowing-continuation]'), host = grey ? grey.previousElementSibling : pill; // CHANGE
        const bounds = host.getBoundingClientRect(), outline = getComputedStyle(host); // CHANGE
        const inner = { left: bounds.left + parseFloat(outline.borderLeftWidth), right: bounds.right - parseFloat(outline.borderRightWidth), top: bounds.top + parseFloat(outline.borderTopWidth), bottom: bounds.bottom - parseFloat(outline.borderBottomWidth) }; // CHANGE
        const pieces = Array.from(host.querySelectorAll('[data-scheduler-risk]')).map(piece => { // CHANGE
            const rect = piece.getBoundingClientRect(); // CHANGE
            return { status: piece.dataset.schedulerRisk, fill: getComputedStyle(piece).backgroundColor, inside: rect.left >= inner.left - 0.1 && rect.right <= inner.right + 0.1 && rect.top >= inner.top - 0.1 && rect.bottom <= inner.bottom + 0.1, label: piece.getAttribute('aria-label'), labelled: !!piece.getAttribute('aria-label') && !!piece.title, focusable: piece.tabIndex === 0 }; // CHANGE
        }); // CHANGE
        const continuation = grey && { gap: grey.getBoundingClientRect().left - bounds.right, heightDifference: grey.getBoundingClientRect().height - bounds.height, fill: getComputedStyle(grey).backgroundColor, border: getComputedStyle(grey).borderTopStyle, label: grey.title, riskChildren: grey.querySelectorAll('[data-scheduler-risk]').length }; // CHANGE
        return { width: pill.getBoundingClientRect().width, opacity: getComputedStyle(pill).opacity, radius: getComputedStyle(pill).borderRadius, overflow: outline.overflow, outline: outline.borderTopColor, outlineWidth: outline.borderTopWidth, pieces, continuation }; // CHANGE
    }); // CHANGE
    return { bands, surface: getComputedStyle(document.querySelector('.usl-scheduler-section')).backgroundColor, bodyOverflow: document.body.scrollWidth > innerWidth }; // CHANGE
} // CHANGE

app.whenReady().then(async () => { // CHANGE
    fs.mkdirSync(outputDir, { recursive: true }); // CHANGE
    const win = new BrowserWindow({ show: false, width: 1000, height: 500, webPreferences: { sandbox: false, backgroundThrottling: false } }); // CHANGE
    win.webContents.debugger.attach('1.3'); // CHANGE
    const deadline = setTimeout(() => { console.error('Timeline visual checks exceeded 180 seconds.'); app.exit(1); }, 180000); deadline.unref(); // CHANGE: a renderer or fixture failure must not leave a hidden test application running.
    let fixture; // CHANGE
    try { // CHANGE
        const { createSchedulerOverlapFixture, waitFor } = require('./scheduler-overlap-fixture.cjs'); // CHANGE
        const uiSource = (fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8') + '\n' + fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8')); // CHANGE
        const surfaceCSS = uiSource.slice(uiSource.indexOf('function ensureSurfaceStyles')).match(/style.textContent = `([\s\S]*?)`;/)[1]; // CHANGE
        const results = []; // CHANGE
        for (const scenario of ['green', 'yellow', 'mixed', 'narrow']) { // CHANGE
            fixture = createSchedulerOverlapFixture(null, { cropAttrs: { sow_date: scenario === 'narrow' ? '2026-06-01' : '2026-12-15', harvest_end: '2027-08-19' } }); // CHANGE
            const plant = fixture.plants[0]; plant.gdd_to_maturity = scenario === 'narrow' ? 30 : 3699.35; // CHANGE: explicit synthetic budgets exercise geometry without using reference maturity days.
            if (scenario === 'yellow' || scenario === 'mixed') { plant.quality_temp_max_c = scenario === 'yellow' ? 0 : 25; plant.quality_heat_policy = 'warn'; } // CHANGE
            if (scenario === 'narrow') { plant.days_germ = 0; plant.killtemp_c = 0; plant.harvest_window_days = 1; } // CHANGE
            if (scenario === 'mixed' || scenario === 'narrow') { // CHANGE
                const load = fixture.api.CityClimate.prototype.loadDailyClimateModel; // CHANGE
                fixture.api.CityClimate.prototype.loadDailyClimateModel = async function (options) { // CHANGE
                    const climate = await load.call(this, options), days = {}; // CHANGE
                    for (const iso of Object.keys(climate.days)) { // CHANGE
                        const mean = scenario === 'mixed' ? ([6, 7].includes(Number(iso.slice(5, 7))) ? 30 : 20) : (/^2026-06-0[123]$/.test(iso) ? 20 : -20); // CHANGE
                        days[iso] = Object.freeze({ min: mean - 2, max: mean + 2, mean }); // CHANGE
                    } // CHANGE
                    return { ...climate, days }; // CHANGE
                }; // CHANGE
            } // CHANGE
            const baseline = fixture.snapshot(); // CHANGE
            await fixture.open(); const dialog = fixture.getDialog(); // CHANGE
            if (scenario !== 'narrow') await waitFor(() => dialog.querySelector('[data-usl-sowing-continuation]')); // CHANGE
            const section = dialog.querySelector('[data-usl-sowing-band]').closest('.usl-scheduler-section'); // CHANGE
            const schedulerCSS = dialog.querySelector('style').textContent; // CHANGE
            for (const theme of ['parchment', 'midnight']) { // CHANGE
            const html = `<!doctype html><html data-trellis-dialog-theme="${theme}"><head><meta charset="utf-8"><style>${surfaceCSS}\n${schedulerCSS}\nbody{margin:24px;background:var(--trellis-surface-canvas);font:12px Arial}.usl-scheduler-dialog{width:940px;padding:12px;box-sizing:border-box}</style></head><body class="trellis-surfaces"><div class="usl-scheduler-dialog trellis-surfaces">${section.outerHTML}</div></body></html>`; // CHANGE
            const name = `sowing-${scenario}-${theme}`, htmlPath = path.join(outputDir, name + '.html'); // CHANGE
            fs.writeFileSync(htmlPath, html); await win.loadFile(htmlPath); // CHANGE
            await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }); // CHANGE: a loaded renderer can emulate keyboard focus in the hidden capture window.
            const measurements = await win.webContents.executeJavaScript(`(${measureTimeline.toString()})()`); // CHANGE
            assert.equal(measurements.bodyOverflow, false); assert.equal(measurements.bands.length, 1); // CHANGE
            const band = measurements.bands[0], statuses = [...new Set(band.pieces.map(piece => piece.status))].sort(); // CHANGE
            assert.deepEqual(statuses, scenario === 'mixed' ? ['compatible', 'warning'] : [scenario === 'yellow' ? 'warning' : 'compatible']); // CHANGE
            assert.equal(band.opacity, '0.78'); assert.equal(band.radius, '999px'); assert.equal(band.overflow, 'hidden'); // CHANGE
            assert.equal(band.outline, 'rgb(134, 239, 172)'); assert.equal(band.outlineWidth, '1px'); // CHANGE
            assert.ok(band.pieces.every(piece => piece.inside && piece.labelled && piece.focusable)); // CHANGE
            assert.ok(band.pieces.every(piece => piece.fill === (piece.status === 'warning' ? 'rgb(254, 240, 138)' : 'rgb(187, 247, 208)'))); // CHANGE
            if (scenario === 'narrow') { assert.ok(band.width < 12); assert.match(band.pieces[0].label, /2026-06-01 to 2026-06-02/); assert.equal(band.continuation, null); } // CHANGE: the existing 0.8% minimum plus two border pixels keeps a two-day window visible.
            else { // CHANGE
                assert.ok(Math.abs(band.continuation.gap) < 0.1); assert.ok(Math.abs(band.continuation.heightDifference) < 0.1); // CHANGE
                assert.equal(band.continuation.fill, 'rgb(229, 231, 235)'); assert.equal(band.continuation.border, 'dashed'); // CHANGE
                assert.equal(band.continuation.riskChildren, 0); assert.match(band.continuation.label, /Preview only/); // CHANGE
            } // CHANGE
            assert.equal(measurements.surface, theme === 'midnight' ? 'rgb(42, 51, 53)' : 'rgb(255, 253, 250)'); // CHANGE
            fs.writeFileSync(path.join(outputDir, name + '.png'), (await win.webContents.capturePage()).toPNG()); // CHANGE
            win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' }); // CHANGE
            const focus = await win.webContents.executeJavaScript(`(() => { const piece=document.querySelector('[data-scheduler-risk]'); piece.focus(); const style=getComputedStyle(piece); return {active:document.activeElement===piece,visible:piece.matches(':focus-visible'),width:style.outlineWidth,offset:style.outlineOffset}; })()`); // CHANGE
            assert.equal(focus.active, true); assert.equal(focus.visible, true); assert.equal(focus.width, '2px'); assert.equal(focus.offset, '-2px'); // CHANGE
            results.push({ scenario, theme, ...measurements, focus }); // CHANGE
            console.log('SOWING_VISUAL_CASE:' + name); // CHANGE
            } // CHANGE
            assert.equal(fixture.snapshot(), baseline); fixture.close(); fixture = null; // CHANGE
        } // CHANGE
        fs.writeFileSync(path.join(outputDir, 'measurements.json'), JSON.stringify(results, null, 2)); // CHANGE
        console.log('SOWING_VISUAL_RESULT:' + JSON.stringify({ outputDir, results })); // CHANGE
    } catch (error) { console.error(error); process.exitCode = 1; } // CHANGE
    finally { fixture?.close(); win.destroy(); app.exit(process.exitCode || 0); } // CHANGE
}); // CHANGE

// CHANGE: isolated renderers load the production preference dependency before shared surfaces.
