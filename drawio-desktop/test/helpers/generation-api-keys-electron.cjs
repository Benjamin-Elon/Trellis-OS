/** Check real generation-notice DOM, responsive links and keyboard focus in hidden Chromium. */ // NEW
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'); // NEW
const { app, BrowserWindow } = require('electron'); // NEW
const output = path.resolve(__dirname, '../../.test-artifacts/generation-api-keys'); // NEW
app.setPath('userData', path.join(output, 'profile-' + process.pid)); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // NEW
const deadline = setTimeout(() => { console.error('Generation-key layout check timed out.'); app.exit(1); }, 45000); // NEW
app.whenReady().then(async () => { // NEW
    const window = new BrowserWindow({ show: false, width: 1100, height: 1000, webPreferences: { offscreen: true, backgroundThrottling: false } }), results = []; // NEW
    try { // NEW
        for (const name of ['city-missing', 'crop-missing', 'crop-storage-error', 'crop-batch']) for (const theme of ['parchment', 'midnight']) for (const width of [1100, 480]) { // NEW
            const html = fs.readFileSync(path.join(output, name + '.html'), 'utf8'); window.setContentSize(width, 1000); await window.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)); // NEW
            await window.webContents.executeJavaScript(`document.documentElement.dataset.trellisDialogTheme=${JSON.stringify(theme)};if(${JSON.stringify(theme)}==='midnight')document.documentElement.removeAttribute('data-trellis-surface-theme');new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`); // CHANGE: Midnight is the dialog theme; the optional surface override forces Parchment.
            const result = await window.webContents.executeJavaScript(`(()=>{const notice=document.querySelector('.trellis-api-key-notice'),panel=notice.parentElement,links=[...notice.querySelectorAll('button')],link=links[0];link.focus();return {pageFits:document.body.scrollWidth<=innerWidth+1,panelFits:panel.scrollWidth<=panel.clientWidth+1,noticeFits:notice.scrollWidth<=notice.clientWidth+1,linksWrap:links.every(node=>node.getBoundingClientRect().right<=notice.getBoundingClientRect().right+1),linkStyle:getComputedStyle(link).textDecorationLine.includes('underline'),keyboardFocus:document.activeElement===link,accessibleNames:links.every(node=>!!node.getAttribute('aria-label'))};})()`); // NEW
            for (const [key, value] of Object.entries(result)) assert.equal(value, true, name + ' ' + theme + ' ' + width + ' ' + key); results.push({ name, theme, width, ...result }); // NEW
            assert.equal(await window.webContents.executeJavaScript("getComputedStyle(document.querySelector('.trellis-api-key-notice')).colorScheme"), theme === 'midnight' ? 'dark' : 'light', name + ' theme is applied'); // NEW
            await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); await new Promise(resolve => setTimeout(resolve, 80)); // NEW
            fs.writeFileSync(path.join(output, name + '-' + theme + '-' + width + '.png'), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
        } // NEW
        fs.writeFileSync(path.join(output, 'measurements.json'), JSON.stringify(results, null, 2)); console.log('GENERATION_API_KEYS_VISUAL_OK: ' + results.length + ' layouts'); // NEW
    } catch (error) { console.error(error); process.exitCode = 1; } // NEW
    finally { clearTimeout(deadline); window.destroy(); app.exit(process.exitCode || 0); } // NEW
}).catch(error => { console.error(error); clearTimeout(deadline); app.exit(1); }); // NEW
