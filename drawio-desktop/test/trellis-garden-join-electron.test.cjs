const { fullImage } = require('./helpers/project-images.cjs'); // NEW: supply a required cover in the isolated creation fixture.
/** Two production apps exercise native approval, download, guided acceptance, and process restart. */ // NEW
const test = require('node:test'); // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs/promises'); // NEW
const path = require('node:path'); // NEW
const os = require('node:os'); // NEW
const { spawn } = require('node:child_process'); // NEW
const { monitorOwnedShutdown, PARENT_SHUTDOWN_MS, OUTER_MARGIN_MS } = require('./helpers/electron-shutdown.cjs'); // NEW
const project = path.resolve(__dirname, '..'); // NEW
test('two desktops join from Home, resume approval across restart, and reopen through portable identity', { skip: process.env.TRELLIS_GARDEN_JOIN_ELECTRON_TEST !== '1', timeout: 360000 + PARENT_SHUTDOWN_MS + 2 * OUTER_MARGIN_MS }, async t => { // NEW
    const profiles = [], clients = []; let disposing = false; // CHANGE
    const { writeAtomic } = await import('../src/main/trellis-syncthing-service.js'); // CHANGE: reuse durable Windows replacement retries for the fixture command channel.
    t.after(async () => { // NEW
        disposing = true; // NEW: a timed-out command cannot launch another fixture after cleanup begins.
        const stopped = await Promise.allSettled(clients.map(client => client.stop())); // CHANGE: attempt every isolated app's shutdown.
        const failures = stopped.filter(result => result.status === 'rejected').map(result => result.reason); // CHANGE: application exit alone cannot prove that its owned daemon exited.
        for (const profile of profiles) { // CHANGE
            assert.equal(path.dirname(profile), os.tmpdir()); assert.ok(path.basename(profile).startsWith('trellis-garden-join-electron-')); // CHANGE
            const artifacts = path.join(project, '.test-artifacts/garden-join', path.basename(profile)); await fs.mkdir(artifacts, { recursive: true }); // CHANGE
            for (const file of ['driver-stage.log', 'driver-stderr.log']) await fs.copyFile(path.join(profile, file), path.join(artifacts, file)).catch(() => {}); // CHANGE
            if (stopped.some(result => result.status === 'rejected')) { t.diagnostic('Preserved join profile after unconfirmed shutdown: ' + profile); continue; } // CHANGE
            const diagnostics = await fs.readFile(path.join(profile, 'driver-stderr.log'), 'utf8').catch(() => ''); // CHANGE
            if (/did not exit after forced termination/.test(diagnostics)) { failures.push(new Error('Join daemon shutdown was unconfirmed: ' + profile)); t.diagnostic('Preserved join profile after daemon exit failure: ' + profile); continue; } // CHANGE: preserve evidence and fail cleanup instead of accepting an unconfirmed daemon exit.
            if (process.env.TRELLIS_JOIN_RETAIN_PROFILE === '1') { t.diagnostic('Retained diagnostic join profile: ' + profile); continue; } // CHANGE: opt-in diagnostics retain only test-owned profiles after shutdown.
            await fs.rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); // CHANGE
        } // CHANGE
        if (failures.length) throw new AggregateError(failures, 'Join app or daemon cleanup failed'); // CHANGE
    }); // NEW
    async function start(profile) { // NEW
        if (disposing || t.signal.aborted) throw new Error('Join test has ended.'); // NEW
        if (!profile) { profile = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-garden-join-electron-')); profiles.push(profile); } // NEW
        const env = { ...process.env, TRELLIS_JOIN_TEST_PROFILE: profile }; delete env.ELECTRON_RUN_AS_NODE; // NEW
        const child = spawn(require('electron'), [path.join(__dirname, 'helpers/garden-join-production-electron.cjs')], { cwd: project, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); // NEW
        let counter = 0, buffer = '', output = ''; // CHANGE: the shared shutdown monitor owns exit state.
        const waiting = new Map(); // CHANGE: retain RPC ownership independently of shutdown state.
        function wait(id, timeout = 100000) { return new Promise((resolve, reject) => { const timer = setTimeout(() => { waiting.delete(id); reject(new Error('Electron command timed out: ' + id + '\n' + output.slice(-5000))); }, timeout); waiting.set(id, { resolve, reject, timer }); }); } // NEW
        const loaded = wait('ready'); child.stdout.on('data', chunk => { buffer += chunk; let end; while ((end = buffer.indexOf('\n')) >= 0) { const line = buffer.slice(0, end); buffer = buffer.slice(end + 1); if (!line.startsWith('JOIN_RPC:')) { output += line + '\n'; continue; } const message = JSON.parse(line.slice(9)), pending = waiting.get(message.id); if (pending) { waiting.delete(message.id); clearTimeout(pending.timer); message.error ? pending.reject(new Error(message.error + '\n' + output.slice(-3000))) : pending.resolve(message.result); } } }); // NEW
        child.stderr.on('data', chunk => { output += chunk; require('node:fs').appendFileSync(path.join(profile, 'driver-stderr.log'), chunk); }); child.once('exit', (code, signal) => { for (const pending of waiting.values()) { clearTimeout(pending.timer); pending.reject(new Error('Electron exited ' + code + '\n' + output.slice(-5000))); } waiting.clear(); }); // CHANGE
        const send = command => { const id = ++counter, result = wait(id, 60000), filename = path.join(profile, 'driver-command.json'); writeAtomic(filename, JSON.stringify({ id, ...command })).catch(error => { const pending = waiting.get(id); if (pending) { clearTimeout(pending.timer); waiting.delete(id); pending.reject(error); } }); return result; }; // CHANGE
        const shutdown = monitorOwnedShutdown(child, { requestStop: () => send({ kind: 'quit' }), diagnostic: message => t.diagnostic(message) }); // NEW
        shutdown.result.catch(() => {}); // NEW: stop() reports asynchronous launch/termination failures during teardown.
        const client = { profile, eval: code => send({ code }), native: peer => send({ kind: 'native', peer }), capture: () => send({ kind: 'capture' }), async stop() { // CHANGE
            const result = await shutdown.stop(); // NEW: await stdio closure as well as the native process exit.
            if (result.forced || result.timedOut || result.code !== 0 || result.signal) throw new Error('Join app shutdown failed: ' + JSON.stringify(result) + '\n' + output.slice(-5000)); // NEW
        } }; clients.push(client); await loaded; return client; // CHANGE
    } // NEW
    async function until(client, expression, label, peers) { // NEW
        const deadline = Date.now() + 70000; let retriedPendingJoin = false; // CHANGE: one explicit recovery action shares the original convergence deadline.
        while (Date.now() < deadline) { // CHANGE
            if (await client.eval(expression)) return; // CHANGE
            if (label === 'linked library completion' && await client.eval("!![...joinTestUi.__trellisGardenHome.projectsRoot.querySelectorAll('button')].find(b=>b.textContent==='Retry finishing join')")) { // CHANGE
                if (retriedPendingJoin || !await client.eval("joinTestUi.__trellisGardenHome.projectsRoot.textContent.includes('Awaiting coordinator acceptance.')")) break; // CHANGE: permission errors and repeated pending outcomes remain failures.
                retriedPendingJoin = true; await client.eval("[...joinTestUi.__trellisGardenHome.projectsRoot.querySelectorAll('button')].find(b=>b.textContent==='Retry finishing join').click()"); // CHANGE: exercise the shipped exact-intent recovery control.
            } // CHANGE
            if (label === 'ready Open project' && await client.eval("!joinTestUi.__trellisGardenHome.projectsRoot.isConnected")) break; // CHANGE
            if (peers) { const [left, right] = peers; try { const a = await left.native(), b = await right.native(); await left.native(b); await right.native(a); } catch (_) {} } // CHANGE
            await new Promise(resolve => setTimeout(resolve, 400)); // CHANGE
        } // CHANGE
        throw new Error(label + ' timed out: ' + await client.eval("JSON.stringify({connected:joinTestUi.__trellisGardenHome?.projectsRoot?.isConnected,session:joinTestUi.__trellisGardenHome?.session,guide:joinTestUi.__trellisGardenHome?.projectsRoot?.textContent || document.body.textContent.slice(-3000),messages:window.joinMessages,context:Trellis.sharing?.context(),userId:Trellis.users?.getCurrentUser()?.id})")); // CHANGE
    } // NEW
    const owner = await start(); let member = await start(); // NEW
    /** Create fixture identities through the mandatory gate and its normal success callback. */ // CHANGE
    async function onboard(client, username, email) { // CHANGE
        await client.eval("[...document.querySelectorAll('.trellis-identity-gate button')].find(button=>button.textContent==='Create identity').click()"); // CHANGE
        await until(client, "!![...document.querySelectorAll('.trellis-identity-gate button')].find(button=>button.textContent==='Continue to terms')", 'identity introduction'); // CHANGE
        await client.eval("(()=>{const root=document.querySelector('.trellis-identity-gate');[...root.querySelectorAll('button')].find(button=>button.textContent==='Continue to terms').click();window.joinNarration=TrellisNarration;window.TrellisNarration={stop:joinNarration.stop,play:options=>options.onError()};for(let count=0;count<3;count++)[...root.querySelectorAll('button')].find(button=>button.textContent==='Play Oath Aloud').click();[...root.querySelectorAll('button')].find(button=>button.textContent==='Manual audio override').click();window.TrellisNarration=window.joinNarration;})()"); // CHANGE: use the existing tested manual audio-failure path.
        await client.eval(`(()=>{const root=document.querySelector('.trellis-identity-gate'),fields=root.querySelectorAll('input');for(const [index,value] of [[0,${JSON.stringify(username)}],[1,${JSON.stringify(email)}],[2,${JSON.stringify(username)}]]){fields[index].value=value;fields[index].dispatchEvent(new Event('input',{bubbles:true}));}fields[3].checked=true;fields[3].dispatchEvent(new Event('change',{bubbles:true}));[...root.querySelectorAll('button')].find(button=>button.textContent==='I Affirm the Oath').click()})()`); // CHANGE
        await until(client, "!!document.querySelector('.trellis-identity-gate input[aria-label=Username]')", 'identity creation form'); // CHANGE
        await client.eval(`(async()=>{const root=document.querySelector('.trellis-identity-gate');root.querySelector('[aria-label=Username]').value=${JSON.stringify(username)};root.querySelector('[aria-label=Password]').value='join-test-password';root.querySelectorAll('input[type=password]')[1].value='join-test-password';const picker=root.querySelector('.trellis-city-picker');picker.open=true;const city=(await trellisGardenLibrary.cities()).cities[0],search=picker.querySelector('input');search.value=city.name;search.dispatchEvent(new Event('input'));})()`); // CHANGE
        await until(client, "!!document.querySelector('.trellis-identity-gate .trellis-city-tree button')", 'identity home city'); // CHANGE
        await client.eval("(()=>{document.querySelector('.trellis-identity-gate .trellis-city-tree button').click();document.querySelector('.trellis-identity-gate form').requestSubmit()})()"); // CHANGE
        await until(client, "TrellisIdentityGate.isReady(joinTestUi) || !![...document.querySelectorAll('.trellis-identity-gate button')].find(button=>button.textContent==='Skip')", 'optional personal profile'); // CHANGE: identity onboarding now includes a distinct optional profile screen.
        await client.eval("[...document.querySelectorAll('.trellis-identity-gate button')].find(button=>button.textContent==='Skip')?.click();void 0;"); // CHANGE: use the real Skip action without publishing a profile.
        await until(client, 'TrellisIdentityGate.isReady(joinTestUi) && !!window.joinInitialFileLoaded && !joinTestUi.openingFile', 'authenticated startup'); // CHANGE
    } // CHANGE
    await onboard(owner, 'Join Owner', 'owner@example.test'); await onboard(member, 'Join Member', 'member@example.test'); // CHANGE
    await owner.eval("(async()=>{ window.testGarden = await trellisGardenLibrary.create({fullImage:" + JSON.stringify(fullImage) + ",name:'Join integration garden'}); window.joinOwnerOpening=TrellisGardenHome.openPath(joinTestUi,testGarden.path,{starterPending:true});void 0; })()"); // NEW
    await until(owner, "!!joinTestUi.dialog?.container.querySelector('[data-trellis-quickstart=settings-save]')", 'owner starter settings'); // CHANGE: first opening must finish the production native-reference setup.
    await owner.eval(`(()=>{const panel=joinTestUi.dialog.container,search=panel.querySelector('.trellis-city-popup input'),units=panel.querySelector('[data-trellis-quickstart=settings-units]');search.value='Buenos';search.dispatchEvent(new Event('input'));search.closest('.trellis-city-popup').querySelector('.trellis-city-tree button').click();units.value='metric';units.dispatchEvent(new Event('change',{bubbles:true}));panel.querySelector('[data-trellis-quickstart=settings-save]').click();})()`); // CHANGE
    await until(owner, "!joinTestUi.getCurrentFile()?.__trellisStarterSetup && !joinTestUi.__trellisGardenOpening", 'owner starter ready'); // CHANGE
    await until(owner, "!!joinTestUi.editor.graph.__trellisModules && !!Trellis.users?.isLoggedIn() && !!Trellis.sharing", 'owner project tools'); // NEW
    await until(owner, "(async()=>{await Trellis.sharing.refresh();return Trellis.sharing.getInfo()?.editingAvailability?.available !== false && Trellis.sharing.getStatus()?.editingAvailability?.available !== false})()", 'owner verified coordinator'); // CHANGE: setup authoring uses the same public read-only boundary as native user commands.
    await owner.eval("(async()=>{ await Trellis.sharing.refresh(); const garden=Object.values(joinTestUi.editor.graph.model.cells).find(cell=>cell.getAttribute?.('garden_module')==='1'); window.testScope=garden.id; await new Promise((resolve,reject)=>joinTestUi.getCurrentFile().save(false,resolve,reject)); })()"); // NEW
    const invitation = await owner.eval("(async()=>{ window.testInvite=Trellis.users.createPendingInvite({email:'member@example.org',scopeCellIds:[testScope],preset:'gardener',coordinateCollaboration:true}); if(!testInvite.ok)throw Error(testInvite.reason); await new Promise((resolve,reject)=>joinTestUi.getCurrentFile().save(false,resolve,reject)); return (await Trellis.sharing.prepareInvite(testInvite)).body; })()"); // CHANGE
    assert.match(invitation, /BEGIN TRELLIS INVITE/); // NEW
    await member.eval("(async()=>{await joinTestUi.showSplash(true); joinTestUi.dialog.container.querySelector('[data-join-project]').click()})()"); // CHANGE
    await member.eval(`(()=>{const root=joinTestUi.__trellisGardenHome.projectsRoot,text=root.querySelector('.trellis-join-guide textarea');text.value=${JSON.stringify(invitation)};text.dispatchEvent(new Event('input'));[...root.querySelectorAll('button')].find(b=>b.textContent==='Continue').click();})()`); // NEW
    await until(member, "!![...joinTestUi.__trellisGardenHome.projectsRoot.querySelectorAll('button')].find(b=>b.textContent==='Request to join'&&!b.disabled)", 'invitation preview'); // CHANGE
    await member.eval("[...joinTestUi.__trellisGardenHome.projectsRoot.querySelectorAll('button')].find(b=>b.textContent==='Request to join').click()"); // CHANGE
    await until(member, "joinTestUi.__trellisGardenHome.projectsRoot.textContent.includes('Waiting for approval')", 'pending join'); // NEW
    const request = await member.eval('trellisGardenJoin.list().then(result=>result.requests[0])'); const profile = member.profile; await member.stop(); member = await start(profile); // NEW
    await member.eval("joinTestUi.dialog.container.querySelector('[data-join-project]').click()"); await until(member, "joinTestUi.__trellisGardenHome.projectsRoot.isConnected && joinTestUi.__trellisGardenHome.accountHost.textContent.includes('Join Member') && joinTestUi.__trellisGardenHome.projectsRoot.textContent.includes('Pending invitations')", 'resumed pending invitation'); // CHANGE
    const resumed = await member.eval(`trellisGardenJoin.resume({id:${JSON.stringify(request.id)}})`); assert.equal(resumed.state, 'waiting'); // NEW
    const shareId = await owner.eval('testGarden.entry.shareId'); await owner.eval(`trellisShare.requestMembership({shareId:${JSON.stringify(shareId)},operation:'approve',reply:${JSON.stringify(resumed.reply)}})`); // NEW
    await until(member, "trellisGardenJoin.list().then(result=>result.requests[0]?.state==='ready')", 'approved download', [owner, member]); // NEW
    await until(member, "!![...joinTestUi.__trellisGardenHome.projectsRoot.querySelectorAll('button')].find(b=>b.textContent==='Resume invitation')", 'pending invitation controls'); // NEW
    await member.eval("[...joinTestUi.__trellisGardenHome.projectsRoot.querySelectorAll('button')].find(b=>b.textContent==='Resume invitation').click()"); // NEW
    await until(member, "!![...joinTestUi.__trellisGardenHome.projectsRoot.querySelectorAll('button')].find(b=>b.textContent==='Open project')", 'ready Open project'); // NEW
    await member.eval("[...joinTestUi.__trellisGardenHome.projectsRoot.querySelectorAll('button')].find(b=>b.textContent==='Open project').scrollIntoView({block:'center'})"); // NEW
    const screenshot = await member.capture(), artifacts = path.join(project, '.test-artifacts'); await fs.mkdir(artifacts, { recursive: true }); await fs.copyFile(screenshot, path.join(artifacts, 'garden-join-ready.png')); // NEW
    await member.eval("(()=>{window.joinMessages=[]; const report=joinTestUi.editor.setStatus.bind(joinTestUi.editor); joinTestUi.editor.setStatus=function(message){joinMessages.push(String(message));return report.apply(this,arguments)}; [...joinTestUi.__trellisGardenHome.projectsRoot.querySelectorAll('button')].find(b=>b.textContent==='Open project').click()})()"); // CHANGE
    await until(member, `Trellis.sharing?.context?.()?.diagramId===${JSON.stringify(request.diagramId)} && Trellis.users?.getCurrentUser?.()?.portableIdentityId===joinTestUi.__trellisGardenHome?.session?.identityId`, 'guided account prepared', [owner, member]); // CHANGE: native opening and account preparation precede saved linkage; each observable stage keeps the existing convergence bound.
    await until(member, "trellisGardenJoin.list().then(result=>result.requests.length===0)", 'linked library completion', [owner, member]); // NEW
    assert.equal(await member.eval('Trellis.users.getCurrentUser().portableIdentityId===joinTestUi.__trellisGardenHome.session.identityId'), true); // NEW
    assert.equal(await member.eval("JSON.parse(joinTestUi.editor.graph.getDefaultParent().getAttribute('trellis_users_json')).users.some(user=>Object.hasOwn(user,'pinHash')||Object.hasOwn(user,'pinSalt'))"), false); // CHANGE: inspect the actual persisted roster for project credentials.
    const gardenId = await owner.eval('testScope'); // CHANGE
    const access = await member.eval(`Trellis.users.getScopeGrants(joinTestUi.editor.graph.model.getCell(${JSON.stringify(gardenId)})).find(grant=>grant.userId===Trellis.users.getCurrentUser().id)`); // CHANGE
    assert.equal(access.preset, 'gardener'); assert.ok(access.capabilities.includes('coordinate_collaboration')); // CHANGE
    assert.equal((await member.eval('trellisGardenLibrary.list().then(result=>result.gardens)')).length, 1); // NEW
    assert.equal(await member.eval("!!document.querySelector('.trellis-users-access-unavailable')"), false); // NEW
    await member.stop(); member = await start(profile); const reopened = await member.eval('trellisGardenLibrary.list().then(result=>result.gardens[0])'); // NEW
    await member.eval(`TrellisGardenHome.openPath(joinTestUi,${JSON.stringify(reopened.path)})`); await until(member, '!!Trellis.users?.isLoggedIn()', 'identity-based reopen'); // NEW
    assert.equal(await member.eval('Trellis.users.listUsers().filter(user=>user.email===\'member@example.org\').length'), 1); // NEW
    t.diagnostic('Production main/preload/Home/Users, real two-peer approval/download, interrupted join restart, one collaborator, library entry, and identity-based reopen passed.'); // NEW
}); // NEW
