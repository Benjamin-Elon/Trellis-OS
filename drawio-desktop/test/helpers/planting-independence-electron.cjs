const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const output = path.resolve(__dirname, '../../.test-artifacts/planting-independence', String(process.pid));
fs.mkdirSync(output, { recursive: true });
app.setPath('userData', output);
app.disableHardwareAcceleration();
// Keep Electron running between the two independent project windows.
app.on('window-all-closed', () => {});
const html = path.join(output, 'scheduler.html');
const project = path.join(output, 'Brussels sprouts.drawio');
fs.writeFileSync(html, '<!doctype html><body style="margin:0"><div id="graph" style="position:absolute;inset:0;overflow:auto"></div></body>');

async function open() {
    const win = new BrowserWindow({ show: false, width: 1280, height: 940, webPreferences: {
        nodeIntegration: true, contextIsolation: false, sandbox: false, offscreen: true, backgroundThrottling: false
    } });
    await win.loadFile(html);
    const run = code => win.webContents.executeJavaScript(code);
    await run(`window.check=require(${JSON.stringify(require.resolve('./planting-independence.cjs'))});window.f=check.fixture(null,window);void 0`);
    return { run, win };
}

app.whenReady().then(async () => {
    const { prepareSeedTransaction, validateSeedTransaction } = await import('../../src/main/trellis-seed-effects.js');
    const first = await open();
    const initial = await first.run('f.snapshot()');
    const id = await first.run('check.before(f).then(target=>target.id)');
    const saved = prepareSeedTransaction(initial, await first.run('f.snapshot()'));
    validateSeedTransaction(initial, saved);
    fs.writeFileSync(project, saved);
    first.win.destroy();
    const second = await open();
    const xml = fs.readFileSync(project, 'utf8');
    await second.run(`const doc=mxUtils.parseXml(${JSON.stringify(xml)});
        f.graph.model.setRoot(new mxCodec(doc).decode(doc.documentElement).getRoot());
        check.verify(f,${JSON.stringify(id)});void 0`);
    validateSeedTransaction(saved, await second.run('f.snapshot()'));
    second.win.destroy();
    console.log('TURNOVER_REOPEN_OK', project);
    app.exit(0);
}).catch(error => { console.error(error.stack); app.exit(1); });
