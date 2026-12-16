/** Hidden Chromium verifies real workspace layout and saves reviewable screenshots using service fixtures. */ // NEW
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'); // NEW
const { app, BrowserWindow } = require('electron'); // NEW
const { installExchangeWorkspaceFixture } = require('./exchange-workspace-fixture.cjs'); // NEW
const project = path.resolve(__dirname, '../..'), plugins = path.join(project, 'drawio/src/main/webapp/plugins/garden_planner_plugins'), output = path.join(project, '.test-artifacts/exchange-workspace'); // NEW
const profile = path.join(app.getPath('temp'), 'trellis-exchange-workspace-' + process.pid); fs.mkdirSync(profile, { recursive: true }); app.setPath('userData', profile); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('disable-gpu'); app.commandLine.appendSwitch('in-process-gpu'); // CHANGE: match the established hidden Chromium fixture configuration.
app.whenReady().then(async () => { // NEW
    const win = new BrowserWindow({ show: false, width: 1440, height: 1000, webPreferences: { sandbox: false, backgroundThrottling: false } }), run = code => win.webContents.executeJavaScript(code); // NEW
    async function settle() { await run('new Promise(resolve=>setTimeout(resolve,40))'); } // CHANGE: hidden windows need not receive compositor animation frames.
    async function capture(name) { await settle(); await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); fs.writeFileSync(path.join(output, name + '.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); } // CHANGE: force and await a fresh compositor frame rather than saving the previous tab's pixels.
    try { // NEW
        fs.mkdirSync(output, { recursive: true }); const html = path.join(profile, 'fixture.html'); fs.writeFileSync(html, '<!doctype html><meta charset="utf-8"><body><button id="entry">Exchange</button><textarea id="underlying">Unsaved plan draft</textarea>'); await win.loadFile(html); // NEW
        await run('(' + installExchangeWorkspaceFixture.toString() + ')(window);window.Draw={loadPlugin(){}};window.button=text=>[...document.querySelectorAll("button")].find(node=>node.textContent===text);window.tab=text=>[...document.querySelectorAll("[role=tab]")].find(node=>node.textContent===text);window.field=text=>[...document.querySelectorAll("label")].find(node=>node.querySelector("span")?.textContent===text)?.querySelector("input,select,textarea");void 0;'); // NEW
        await run(fs.readFileSync(path.join(plugins,'../../js/trellis-personal-preferences.js'),'utf8')); // NEW
        await run("const base = document.createElement('base');base.href=" + JSON.stringify(require('node:url').pathToFileURL(path.join(plugins,'../../index.html')).href) + ";document.head.append(base);void 0;");
        for (const script of ['trellis-crop-catalog.js','trellis-crop-art.js']) await run(fs.readFileSync(path.join(plugins, '../../js', script),'utf8'));
        for (const name of ['Trellis_UI_Cleanup.js', 'Trellis_Allocation_Core.js', 'Trellis_Seeds_Core.js', 'Trellis_Exchange_Core.js', 'Trellis_Inventories.js']) await run(fs.readFileSync(path.join(plugins, name), 'utf8')); // NEW
        await run("TrellisInventories.openExchange();"); await settle(); // NEW
        assert.equal(await run("Math.round(document.querySelector('[role=dialog]').getBoundingClientRect().width)===innerWidth"), true); // NEW
        await capture('home');
        await run("tab('Seeds').click();void 0;");
        await run("field('Community').value='community-a';field('Community').dispatchEvent(new Event('change'));void 0;"); await settle(); // NEW
        await run("button('Offer: Black Krim tomato · 40 seeds · Northside').click();void 0;"); await capture('seed-library'); // NEW
        assert.ok(await run("document.querySelector('.exchange-row .trellis-crop-thumbnail')?.naturalWidth > 0"));
        await run("tab('My exchanges').click();button('Open seed agreement · Maple Plot').click();void 0;"); await settle(); // NEW
        assert.equal(await run("document.activeElement.closest('[hidden]')===null"), true); await capture('seed-agreement'); // NEW
        await run("tab('Farm shares').click();tab('My subscriptions').click();button('Calendar').click();void 0;"); await capture('csa-subscriber'); // NEW
        assert.equal(await run("document.querySelector('[data-date=\"2028-02-29\"]').querySelectorAll('button').length"), 3); // NEW
        await run("tab('Manage farm shares').click();[...document.querySelectorAll('.exchange-pickup-list button')].find(node=>node.dataset.pickupDate==='2028-02-29').click();void 0;"); await capture('csa-producer'); // NEW
        await run("[...document.querySelectorAll('[role=tab]')].find(node=>node.textContent.startsWith('Activity')).click();void 0;"); await capture('activity'); // NEW
        assert.equal(await run("document.querySelectorAll('.exchange-activity-list>li').length"), 3); // NEW
        win.setSize(640, 900); await run("tab('Farm shares').click();tab('My subscriptions').click();void 0;"); await settle(); // NEW
        assert.equal(await run("getComputedStyle(document.querySelector('.exchange-calendar-layout')).gridTemplateColumns.split(' ').length"), 1); // NEW
        assert.equal(await run("document.querySelector('.exchange-body').scrollWidth<=document.querySelector('.exchange-body').clientWidth+1"), true); await capture('csa-narrow'); // NEW
        await run("Trellis.ui.dialogTheme.setNightMode(true);void 0;"); await capture('csa-midnight'); // NEW
        assert.equal(await run("document.documentElement.dataset.trellisDialogTheme"), 'midnight'); // NEW
        assert.equal(await run("document.getElementById('underlying').value"), 'Unsaved plan draft'); // NEW
        console.log('EXCHANGE_WORKSPACE_RESULT:' + JSON.stringify({ output, hidden: true, screenshots: 8, fixtureServices: true })); win.destroy(); app.exit(0); // NEW
    } catch (error) { console.error(error.stack || error); console.error(await run('document.body.innerText').catch(() => '')); win.destroy(); app.exit(1); } // NEW
}); // NEW
