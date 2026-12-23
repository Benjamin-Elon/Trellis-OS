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
        await run(fs.readFileSync(path.join(project, 'drawio/src/main/webapp/js/trellis-garden-picker.js'), 'utf8'));
        for (const name of ['Trellis_UI_Cleanup.js', 'Trellis_Procurement_Core.js', 'Trellis_Fulfillment_Core.js', 'Trellis_Supplier_Matching_Core.js', 'Trellis_Procurement.js', 'Trellis_Allocation_Core.js', 'Trellis_Events_Core.js', 'Trellis_Events.js', 'Trellis_Seeds_Core.js', 'Trellis_Exchange_Core.js', 'Trellis_Inventories.js']) await run(fs.readFileSync(path.join(plugins, name), 'utf8'));
        await run('(' + installProcurementFixture.toString() + ')(window);void 0;'); // NEW
        await run("window.trellisEvents={status:async()=>({identityId:'alice',communities:[]})};void 0;");
        await run("TrellisInventories.openExchange({purchasing:true,year:2027})"); await settle(); // NEW
        assert.equal(await run("tab('Supplies').getAttribute('aria-selected')"), 'true'); await capture('purchasing-desktop'); // NEW
        assert.ok(await run("document.querySelector('.trellis-procurement .trellis-crop-thumbnail')?.naturalWidth > 0"));
        await run("button('Find supplier matches').click();void 0"); await settle();
        await run("button('Search more suppliers').click();void 0"); await settle();
        assert.equal(await run("document.querySelectorAll('.supplier-match-card').length"), 2);
        const frameMatches = async name => {
            await settle();
            await run("document.querySelector('.supplier-matches').scrollIntoView({block:'start',behavior:'instant'});void 0");
            await capture(name);
            assert.equal(await run("[...document.querySelectorAll('.exchange-body,.supplier-matches,.supplier-match-card')].every(el=>el.scrollWidth<=el.clientWidth+1)"), true);
        };
        await frameMatches('suppliers-desktop');
        await run("document.querySelectorAll('.supplier-match-card summary')[1].click();void 0");
        assert.equal(await run("document.querySelectorAll('.supplier-match-card details[open] section').length"), 2);
        await run("document.querySelectorAll('.supplier-match-card summary')[1].click();void 0");
        win.setSize(570,950);
        await frameMatches('suppliers-narrow');
        await run("Trellis.ui.dialogTheme.setNightMode(true);void 0;");
        await frameMatches('suppliers-midnight');
        await run("Trellis.ui.dialogTheme.setNightMode(false);button('Close comparison').click();void 0");
        win.setSize(1600,1050);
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
        await run("button('Mark ordered').click();void 0;"); await settle();
        await run("field('Total received to date').value=30;field('Total received to date').dispatchEvent(new Event('input'));void 0;");
        assert.match(await run("button('Record receipt').parentNode.textContent"), /\+30 seeds.*70 seeds still on order/);
        await run("button('Record receipt').click();void 0;"); await settle();
        assert.equal(await run('procurementFixture.snapshot().state.orders[0].lines[0].received'), 30);
        await run("field('Total received to date').value=20;field('Total received to date').dispatchEvent(new Event('input'));button('Correct receipt').click();void 0;"); await settle();
        assert.equal(await run('procurementFixture.snapshot().state.orders[0].lines[0].received'), 20);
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
        await run('exchangeFixture.lockListeners.forEach(callback=>callback());Trellis.ui.dialogTheme.setNightMode(false);void 0');
        win.setSize(1440,1000);
        await run(require('./fixture-source.cjs').pluginRuntime());
        for (const script of ['Trellis_Planner_Core.js','Trellis_CSA_Matching_Core.js','Trellis_CSA_Matching.js']) await run(fs.readFileSync(path.join(plugins,script),'utf8'));
        await run('(' + require('./csa-matching-fixture.cjs').installCsaMatchingFixture.toString() + ')(window);void 0;');
        await run("TrellisInventories.openExchange({year:2027})"); await settle();
        const frame = async selector => {
            await run(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:"center",behavior:"instant"});void 0;`);
            await settle();
            await settle();
        };
        assert.equal(await run("button('Review farm shares').getBoundingClientRect().width>0"), true);
        await frame('.csa-home-matches');
        await capture('matching-home');
        await run("button('Review farm shares').click();void 0;"); await settle();
        assert.match(await run("document.querySelector('.csa-match-summary').innerText"), /Annual coverage/);
        await frame('.csa-matching .exchange-detail');
        await capture('matching-desktop');
        await run("document.querySelectorAll('[data-compare]').forEach((box,i)=>{if(i<3)box.click()});void 0;");
        assert.equal(await run("document.querySelectorAll('.csa-best').length>0"),true);
        await frame('.csa-match-scroll');
        await capture('matching-comparison');
        await run("button('Clear comparison').click();button('Season calendar').click();void 0;");
        await frame('.csa-matching .exchange-detail table');
        await capture('matching-calendar');
        win.setSize(640,950);
        await run("Trellis.ui.dialogTheme.setNightMode(true);button('Crop breakdown').click();void 0;");
        await frame('.csa-matching .exchange-detail table');
        await capture('matching-narrow-midnight');
        assert.equal(await run("document.querySelector('.exchange-body').scrollWidth<=document.querySelector('.exchange-body').clientWidth+1"),true);
        await run('exchangeFixture.lockListeners.forEach(callback=>callback());Trellis.ui.dialogTheme.setNightMode(false);void 0');
        win.setSize(1250,930);
        for (const script of ['Trellis_Owner_Workspace_Core.js','Trellis_Seed_Matching_Core.js','Trellis_Seed_Matching.js']) await run(fs.readFileSync(path.join(plugins,script),'utf8'));
        await run('(' + require('./seed-matching-fixture.cjs').installSeedMatchingFixture.toString() + ')(window);void 0;');
        await run('TrellisInventories.openExchange({year:2027})'); await settle();
        assert.match(await run("document.querySelector('.exchange-home .seed-scope')?.innerText || document.querySelector('.seed-scope').innerText"),/Roma/);
        await run("[...document.querySelectorAll('.seed-scope button')].find(b=>b.offsetWidth && b.textContent==='Review').click();void 0"); await settle();
        await capture('seed-matches');
        assert.match(await run("document.querySelector('.seed-detail').innerText"),/San Marzano/);
        await run("button('Review alternative').click();void 0"); await settle();
        assert.equal(await run("!!document.querySelector('form input[type=checkbox][required]:not(:checked)')"),true);
        await run("button('Close request form').click();void 0"); await settle();
        win.setSize(500,900);
        await run("Trellis.ui.dialogTheme.setNightMode(true);[...document.querySelectorAll('.seed-choices button')].find(b=>b.textContent.includes('Purple basil')).click();void 0");await settle();
        assert.match(await run("document.querySelector('.seed-detail').innerText"),/Personal request/);
        assert.equal(await run("document.querySelector('.exchange-body').scrollWidth<=document.querySelector('.exchange-body').clientWidth+1"),true);
        await capture('personal-request-narrow');
        await run('exchangeFixture.lockListeners.forEach(callback=>callback());Trellis.ui.dialogTheme.setNightMode(false);void 0');
        win.setSize(1200,940);
        await run('seedExample.open()'); await settle();
        assert.match(await run("document.querySelector('.seed-detail').innerText"),/20% of 500/);
        await capture('annual-sourcing');
        await run("button('Adjust allocation').click();void 0"); await settle();
        assert.match(await run("document.querySelector('.seed-detail').innerText"),/100 still needed/);
        await run("button('Cancel').click();button('Record sowing').click();void 0");
        await run("const mixInputs=document.querySelectorAll('.seed-detail input[type=number]');mixInputs[0].value=60;mixInputs[1].value=40;mixInputs[1].dispatchEvent(new Event('input'));void 0");
        assert.match(await run("document.querySelector('.seed-detail').innerText"),/100 seeds used.*40% substituted/);
        await capture('mixed-sowing');
        await run("document.querySelector('.seed-detail input[type=date]').value='2025-03-04';void 0");
        await run("button('Save sowing').click();void 0");await settle();
        assert.equal(await run("seedExample.saved.date"),'2025-03-04');
        assert.equal(await run("seedExample.saved.total===100 && seedExample.saved.mix.seeds===40 && seedExample.saved.mix.varietyRef==='marzano'"),true);
        await run('exchangeFixture.lockListeners.forEach(callback=>callback());void 0');
        assert.equal(await run("document.querySelectorAll('.seed-scope').length"),0);
        // Use the production controls with isolated project data for the two-panel transfer.
        await run(`(() => {
            const api = trellisInventories, oldList = api.list, oldRead = api.procurementRead;
            api.list = async () => {
                const listed = await oldList();
                return { ...listed, inventories:[
                    {...listed.inventories[0],unified:true,name:'Rivera Garden / Project inventory',projectName:'Rivera Garden'},
                    {diagramId:'nursery',unified:true,name:'Willow Nursery',projectName:'Willow Nursery',ownerIdentityId:'alice'}
                ]};
            };
            api.procurementRead = async input => ({...await oldRead(input),projectOwnership:1,landscape:[],materialOrders:[],transfers:[]});
            api.procurementCommand = async () => ({revision:'test',offers:[
                {id:'blue',name:'Blueberry bushes',section:'starters',variant:'3 L pot',unit:'plant',available:12},
                {id:'mulch',name:'Wood chip mulch',section:'materials',unit:'L',available:150},
                {id:'tools',name:'Pruning shears',section:'equipment',unit:'each',available:3}
            ],needs:[{id:'blue',needed:8},{id:'mulch',needed:800}]});
        })()`);
        win.setSize(1200,900);
        await run("TrellisInventories.openExchange({purchasing:true,year:2027})"); await settle();
        await run("button('Transfer supplies from another project').click();void 0"); await settle();
        await run("button('Fill project needs').click();void 0"); await settle();
        assert.equal(await run("document.querySelectorAll('.transfer-dialog input[type=number]').length"),2);
        assert.equal(await run("document.querySelector('.transfer-dialog').textContent.includes('Available from Willow Nursery')"),true);
        await capture('transfer-supplies');
        win.setSize(480,900); await settle();
        assert.ok(await run("(()=>{const d=document.querySelector('.transfer-dialog');return d.scrollWidth<=d.clientWidth+1})()"));
        await capture('transfer-narrow');
        await run("document.querySelector('.transfer-dialog').close();void 0");
        console.log('PROCUREMENT_UI_RESULT:' + JSON.stringify({ output, hidden: true, screenshots: 21, fixtureServices: true })); win.destroy(); app.exit(0);
    } catch (error) { console.error(error.stack || error); console.error(await run('document.body.innerText').catch(() => '')); win.destroy(); app.exit(1); } // NEW
}); // NEW

