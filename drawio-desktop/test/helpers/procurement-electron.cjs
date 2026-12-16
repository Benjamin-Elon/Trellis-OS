/** Hidden Chromium checks the shipped UI modules with disclosed native service fixtures. */ // NEW
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'); // NEW
const { app, BrowserWindow } = require('electron'); // NEW
const { installExchangeWorkspaceFixture } = require('./exchange-workspace-fixture.cjs'); // NEW
const { installProcurementFixture } = require('./procurement-fixture.cjs'); // NEW
const project = path.resolve(__dirname, '../..'), plugins = path.join(project, 'drawio/src/main/webapp/plugins/garden_planner_plugins'), output = path.join(project, '.test-artifacts/procurement'); // NEW
const profile = path.join(app.getPath('temp'), 'trellis-procurement-ui-' + process.pid); fs.mkdirSync(profile, { recursive: true }); app.setPath('userData', profile); // NEW
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // NEW
app.whenReady().then(async () => { // NEW
    const win = new BrowserWindow({ show: false, width: 1600, height: 1050, webPreferences: { sandbox: false, backgroundThrottling: false } }); // NEW
    const run = code => win.webContents.executeJavaScript(code); // NEW
    const settle = () => run('new Promise(resolve=>setTimeout(resolve,80))'); // NEW
    async function capture(name) { await settle(); await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); fs.writeFileSync(path.join(output, name + '.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); } // NEW
    try { // NEW
        fs.mkdirSync(output, { recursive: true }); const html = path.join(profile, 'fixture.html'); fs.writeFileSync(html, '<!doctype html><meta charset="utf-8"><body><button id="entry">Exchange</button><textarea id="underlying">Unsaved garden plan</textarea>'); await win.loadFile(html); // NEW
        await run('(' + installExchangeWorkspaceFixture.toString() + ')(window);window.Draw={loadPlugin(){}};window.button=text=>[...document.querySelectorAll("button")].find(node=>node.textContent===text);window.tab=text=>[...document.querySelectorAll("[role=tab]")].find(node=>node.textContent===text);window.field=text=>[...document.querySelectorAll("label")].find(node=>node.querySelector("span")?.textContent===text)?.querySelector("input,select,textarea");void 0;'); // NEW
        await run(fs.readFileSync(path.join(plugins, '../../js/trellis-personal-preferences.js'), 'utf8')); // NEW
        await run("const base = document.createElement('base');base.href=" + JSON.stringify(require('node:url').pathToFileURL(path.join(plugins,'../../index.html')).href) + ";document.head.append(base);void 0;");
        for (const script of ['trellis-crop-catalog.js','trellis-crop-art.js']) await run(fs.readFileSync(path.join(plugins, '../../js', script),'utf8'));
        for (const name of ['Trellis_UI_Cleanup.js', 'Trellis_Procurement_Core.js', 'Trellis_Procurement.js', 'Trellis_Allocation_Core.js', 'Trellis_Events_Core.js', 'Trellis_Events.js', 'Trellis_Seeds_Core.js', 'Trellis_Exchange_Core.js', 'Trellis_Inventories.js']) await run(fs.readFileSync(path.join(plugins, name), 'utf8')); // NEW
        await run('(' + installProcurementFixture.toString() + ')(window);void 0;'); // NEW
        await run("window.trellisEvents={status:async()=>({identityId:'alice',communities:[]})};void 0;");
        await run("TrellisInventories.openExchange({purchasing:true,year:2027})"); await settle(); // NEW
        assert.equal(await run("tab('Supplies').getAttribute('aria-selected')"), 'true'); await capture('purchasing-desktop'); // NEW
        assert.ok(await run("document.querySelector('.trellis-procurement .trellis-crop-thumbnail')?.naturalWidth > 0"));
        await run("tab('Home').click();void 0;"); await capture('exchange-home');
        assert.equal(await run("document.querySelectorAll('.exchange-main-nav [role=tab]').length"), 6);
        assert.equal(await run("[...document.querySelectorAll('.exchange-home img')].every(img=>img.naturalWidth>0)"), true);
        await run("button('Find events').click();void 0;"); await settle();
        assert.equal(await run("tab('Events & courses').getAttribute('aria-selected')"), 'true');
        await run("tab('Home').click();button('Shopping list').click();void 0;");
        assert.equal(await run("tab('Supplies').getAttribute('aria-selected')"), 'true');
        await run("tab('Catalogues').click();void 0;"); await capture('catalogues-desktop'); // NEW
        await run("tab('Shopping list').click();button('Create supplier order draft').click();void 0;"); await settle(); // NEW
        await run("button('Orders').click();void 0;"); assert.equal(await run('procurementFixture.snapshot().state.orders.length'), 1); await capture('orders-desktop'); // NEW
        await run("button('Stock').click();void 0;"); await capture('inventory-desktop'); // NEW
        await run("tab('Farm shares').click();tab('Find a farm share').click();field('CSA community').value='community-a';field('CSA community').dispatchEvent(new Event('change'));void 0;"); await settle(); // NEW
        assert.equal(await run("document.querySelectorAll('.csa-availability-bar').length>0"), true); await capture('csa-availability-desktop'); // NEW
        win.setSize(640, 950); await run("tab('Supplies').click();tab('Shopping list').click();void 0;"); await capture('purchasing-narrow'); // NEW
        assert.equal(await run(`[...document.querySelectorAll('.procurement-scroll tbody tr')].some(tr=>tr.offsetWidth && getComputedStyle(tr).display==='grid' && tr.querySelector('[data-column="Still to buy"]') && tr.scrollWidth<=tr.clientWidth+1)`), true);
        assert.equal(await run("document.querySelector('.exchange-body').scrollWidth<=document.querySelector('.exchange-body').clientWidth+1"), true); // NEW
        await run("Trellis.ui.dialogTheme.setNightMode(true);void 0;"); await capture('purchasing-midnight'); // NEW
        await run("tab('Home').click();void 0;"); await capture('exchange-home-midnight');
        assert.equal(await run("document.querySelector('.exchange-body').scrollWidth<=document.querySelector('.exchange-body').clientWidth+1"), true);
        assert.equal(await run("document.documentElement.dataset.trellisDialogTheme"), 'midnight'); // NEW
        assert.equal(await run("document.getElementById('underlying').value"), 'Unsaved garden plan'); // NEW
        console.log('PROCUREMENT_UI_RESULT:' + JSON.stringify({ output, hidden: true, screenshots: 7, fixtureServices: true })); win.destroy(); app.exit(0); // NEW
    } catch (error) { console.error(error.stack || error); console.error(await run('document.body.innerText').catch(() => '')); win.destroy(); app.exit(1); } // NEW
}); // NEW

