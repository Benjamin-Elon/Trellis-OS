const assert = require('node:assert/strict');
module.exports = async ({ window, until }) => {
    const run = code => window.webContents.executeJavaScript(code);
    const wait = async (code, label) => {
        try { await until(() => run(code), label, 8000); }
        catch (error) { throw Error(error.message + ' · ' + await run('document.body.innerText.slice(-800)')); }
    };
    const started = Date.now();
    const page = await run("trellisGardenCommunities.browse({ view:'all', search:'Willow Cottage' })");
    assert.equal(page.total, 1, JSON.stringify(page).slice(0, 500));
    const [row] = page.gardens;
    assert.ok(row.available && row.joined);
    assert.equal(page.counts.all, 99);
    assert.equal(page.counts.communities, 199);
    const publicPage = await run("trellisGardenCommunities.browse({ view:'community:dev-community-0', search:'Sycamore Hill Garden' })");
    assert.equal(publicPage.total, 1);
    const [other] = publicPage.gardens;
    assert.ok(other.catalogOnly && !other.joined && !other.available && !other.path);
    assert.equal(await run("trellisGardenCommunities.browse({ view:'all', search:'Sycamore Hill Garden' }).then(p => p.total)"), 0);
    await run('smokeUi.hideDialog(); window.gardenStarted = performance.now(); smokeUi.pickFile();void 0');
    await wait("!!smokeUi.__trellisGardenHome.projectsRoot?.__focused", 'Project library');
    await wait("!!smokeUi.__trellisGardenHome.allRows.querySelector('[data-direction=next]:enabled')", 'First garden page');
    const initial = await run('performance.now() - gardenStarted');
    await wait("!!smokeUi.__trellisGardenHome.directoryPaging?.next", 'Quietly prepared second page');
    const turns = await run(`(() => {
        const state = smokeUi.__trellisGardenHome, rows = state.allRows;
        function turn(direction) {
            const started = performance.now();
            rows.querySelector('[data-direction=' + direction + ']').click();
            return {
                milliseconds: performance.now() - started,
                first: rows.querySelector('[data-project-refresh]')?.dataset.projectRefresh,
                ready: !!rows.querySelector('[data-project-refresh-state=updated]') &&
                    !rows.querySelector('[data-project-refresh-state=last-known]') &&
                    !state.projectLoadHeaders.all.status.textContent
            };
        }
        const first = rows.querySelector('[data-project-refresh]').dataset.projectRefresh;
        return { first, next: turn('next'), previous: turn('previous') };
    })()`);
    assert.ok(turns.next.ready && turns.previous.ready, JSON.stringify(turns));
    assert.notEqual(turns.next.first, turns.first);
    assert.equal(turns.previous.first, turns.first);
    console.log('MARKET_TIMING', JSON.stringify({ firstPage: initial, next: turns.next.milliseconds, previous: turns.previous.milliseconds }));
    await run(`const libraryHome = smokeUi.__trellisGardenHome;
        const searchProjects = libraryHome.projectsRoot.querySelector('[aria-label="Search garden projects"]');
        libraryHome.setProjectView('community:dev-community-0');
        searchProjects.value = 'Sycamore Hill Garden';
        searchProjects.dispatchEvent(new Event('input'));void 0`);
    await wait(`libraryHome.communitiesRows.innerText.includes('Sycamore Hill Garden') &&
        libraryHome.communitiesRows.innerText.includes('Request access')`, 'Unjoined garden in community search');
    await run(`[...libraryHome.communitiesRows.querySelectorAll('button')].find(b => b.textContent === 'Request access').click()`);
    await wait(`!!libraryHome.projectsRoot.querySelector('[aria-label="Access role"]')`, 'Project access form');
    await run(`libraryHome.projectsRoot.querySelector('[aria-label="Access role"]').form.requestSubmit()`);
    await wait(`libraryHome.communitiesRows.innerText.includes('Access request pending') &&
        searchProjects.value === 'Sycamore Hill Garden'`, 'Pending access without losing the search');
    await run(`libraryHome.setProjectView('requests');void 0`);
    await wait(`libraryHome.requestsRows.innerText.includes('Sycamore Hill Garden') &&
        libraryHome.requestsRows.innerText.includes('pending')`, 'Access request in Requests');
    await run(`libraryHome.setProjectView('all');
        searchProjects.value = 'Willow Cottage';
        searchProjects.dispatchEvent(new Event('input'));void 0`);
    await wait(`!!document.querySelector('[data-project-focus="dev-plot-0-0:open"]:enabled')`, 'Project in the normal library');
    await run(`document.querySelector('[data-project-focus="dev-plot-0-0:open"]').click()`);
    await wait("!!smokeUi.getCurrentFile()?.__trellisLocalGarden && !!smokeUi.editor.graph.getModel().getCell('garden-0') && !smokeUi.openingFile", 'Open project');
    await run('Trellis.sharing.whenOpenReady()');
    const opened = Date.now();
    const result = await run(`(async () => {
        const graph = smokeUi.editor.graph, model = graph.getModel(), garden = model.getCell('garden-0');
        if (!garden) throw Error('Missing editable garden module');
        const adapter = await TrellisOwnerWorkspace.open(smokeUi, garden);
        const items = structuredClone(adapter.snapshot.seeds.items);
        items[0].seeds += 7;
        await adapter.save({ kind: 'seeds.save', items });
        const updated = garden.value.cloneNode(true);
        updated.setAttribute('garden_name','South kitchen garden');
        model.setValue(garden, updated);
        const file = smokeUi.getCurrentFile();
        smokeUi.actions.get('save').funct();
        const deadline = Date.now() + 5000;
        while (file.isModified() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 30));
        const snapshot = await trellisGardenLibrary.prepareOpen({ diagramId: 'dev-plot-0-0' });
        const gardens = (await trellisInventories.list()).gardens;
        const stock = await trellisInventories.read({garden: gardens.find(g => g.diagramId === 'dev-plot-0-0')});
        if (stock.seeds.items[0].seeds !== items[0].seeds) throw Error('Stock was not persisted');
        return { balance: stock.seeds.items[0].seeds, edited: snapshot.localProject.data.includes('South kitchen garden'), count: gardens.length, modified: file.isModified() };
    })()`);
    assert.equal(result.edited, true);
    assert.equal(result.count, 198);
    assert.equal(result.modified, false);
    const exchange = Date.now();
    await run(`window.marketTab = title => [...document.querySelectorAll('[role=tab]')].find(n => n.querySelector('[data-exchange-label]')?.dataset.exchangeLabel === title || n.textContent === title);
        window.marketField = label => [...document.querySelectorAll('label')].find(node => node.querySelector('span')?.textContent === label)?.querySelector('input,select');
        TrellisInventories.openExchange({ ui: smokeUi }).then(() => true)`);
    await wait("!!marketTab('Seeds')", 'Exchange workspace');
    await run("marketTab('Seeds').click()");
    await wait("!!marketField('Community')", 'Exchange communities');
    await run(`marketTab('Find seeds')?.click(); const community = marketField('Community'); community.value = 'dev-community-0'; community.dispatchEvent(new Event('change'));void 0`);
    await wait("document.querySelectorAll('.exchange-offer').length === 60", 'First batch of listings');
    const browse = Date.now();
    const found = await run(`(() => {
        const search = document.querySelector('[aria-label="Search public listings"]');
        search.value = 'Sycamore Hill Garden';
        search.dispatchEvent(new Event('input'));
        return document.querySelectorAll('.exchange-offer').length;
    })()`);
    assert.ok(found > 0 && found < 15, String(found));
    console.log('MARKET_TIMING', JSON.stringify({ project: opened - started, exchangeAndListings: browse - exchange, filter: Date.now() - browse }));
    await run(`window.byText = text => [...document.querySelectorAll('button')].find(b => b.textContent === text && !b.closest('[hidden]'));
        [...document.querySelectorAll('.exchange-offer')].find(n => n.querySelector('.exchange-tag').textContent === 'Free').querySelector('button').click();
        byText('Request seeds').click()`);
    await wait("!!byText('Send request')", 'Review seed request');
    await run(`const receiving = marketField('Receiving garden');
        receiving.value = '0';
        receiving.dispatchEvent(new Event('change'));
        document.querySelector('input[name=tf-request][value=pickup]').click();
        byText('Send request').click()`);
    await wait("document.body.innerText.includes('Request delivered')", 'Seed request delivered for review');
    await run("byText('Close request form').click()");
    await run("marketTab('Farm shares').click()");
    await wait("document.getElementById('exchange-main-CSA-panel').textContent.includes('Weekly harvest')", 'Farm shares');
    await run("marketTab('Activity').click()");
    await wait("!!document.querySelector('.exchange-activity-list button')", 'Activity');
    await run(`[...document.querySelectorAll('.exchange-activity-list li')].find(n => n.textContent.includes('Confirm receipt of seeds')).querySelector('button').click()`);
    await wait(`!!document.querySelector('[data-exchange-action="trade.receive"]')`, 'Receipt');
    await run(`document.querySelector('[data-exchange-action="trade.receive"]').click()`);
    await wait(`[...document.querySelectorAll('button')].some(n => n.textContent === 'Confirm receipt')`, 'Choose variety');
    await run(`[...document.querySelectorAll('button')].find(n => n.textContent === 'Confirm receipt').click()`);
    await wait(`document.body.textContent.includes('Seed agreement · completed')`, 'Completed seed transfer');
    const balance = await run(`(async () => {
        const garden = smokeUi.editor.graph.getModel().getCell('garden-0');
        const refreshed = await TrellisOwnerWorkspace.open(smokeUi, garden);
        return refreshed.snapshot.seeds.items[0].seeds;
    })()`);
    assert.equal(balance, result.balance + 20);
    await run("marketTab('Supplies').click()");
    await wait("!!document.querySelector('.procurement-toolbar')", 'Purchasing');
    await run(`marketTab('Catalogues').click();
        const picker = [...document.querySelectorAll('.procurement-toolbar select')].find(s => s.querySelector('option[value="dev-community-0"]'));
        picker.value = 'dev-community-0';
        picker.dispatchEvent(new Event('change'));void 0`);
    await wait("document.querySelectorAll('.procurement-notice[data-search]').length === 4", 'All supplier catalogue pages');
    await run("marketTab('Settings').click()");
    await wait("document.getElementById('exchange-main-Settings-panel').textContent.includes('Listing preview')", 'Settings');
    await run("marketTab('Contributions').click()");
    await wait("document.getElementById('exchange-main-Contributions-panel').textContent.includes('statement')", 'Contributions');
    await run("marketTab('Events & courses').click()");
    await wait("document.body.textContent.includes('Saving seed at home')", 'Events');
};
