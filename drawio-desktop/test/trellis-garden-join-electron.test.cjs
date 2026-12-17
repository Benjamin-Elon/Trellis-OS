const { fullImage } = require('./helpers/project-images.cjs'); // NEW: supply a required cover in the isolated creation fixture.
/** Two production apps exercise native approval, download, guided acceptance, and process restart. */ // NEW
const test = require('node:test'); // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs/promises'); // NEW
const path = require('node:path'); // NEW
const os = require('node:os'); // NEW
const { launchElectronFixture, PARENT_SHUTDOWN_MS, OUTER_MARGIN_MS } = require('./helpers/electron-shutdown.cjs'); // NEW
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
        const reopening = !!profile;
        if (!profile) { profile = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-garden-join-electron-')); profiles.push(profile); } // NEW
        const env = { ...process.env, TRELLIS_JOIN_TEST_PROFILE: profile, TRELLIS_JOIN_REOPEN: reopening ? '1' : '0' }; delete env.ELECTRON_RUN_AS_NODE; // NEW
        const shutdown = launchElectronFixture([path.join(__dirname, 'helpers/garden-join-production-electron.cjs')], { cwd: project, env, stdio: ['pipe', 'pipe', 'pipe'], requestStop: () => send({ kind: 'quit' }), diagnostic: message => t.diagnostic(message) }), { child } = shutdown; // NEW
        let counter = 0, buffer = '', output = ''; // CHANGE: the shared shutdown monitor owns exit state.
        const waiting = new Map(); // CHANGE: retain RPC ownership independently of shutdown state.
        function wait(id, timeout = 100000) { return new Promise((resolve, reject) => { const timer = setTimeout(() => { waiting.delete(id); reject(new Error('Electron command timed out: ' + id + '\n' + output.slice(-5000))); }, timeout); waiting.set(id, { resolve, reject, timer }); }); } // NEW
        const loaded = wait('ready'); child.stdout.on('data', chunk => { buffer += chunk; let end; while ((end = buffer.indexOf('\n')) >= 0) { const line = buffer.slice(0, end); buffer = buffer.slice(end + 1); if (!line.startsWith('JOIN_RPC:')) { output += line + '\n'; continue; } const message = JSON.parse(line.slice(9)), pending = waiting.get(message.id); if (pending) { waiting.delete(message.id); clearTimeout(pending.timer); message.error ? pending.reject(new Error(message.error + '\n' + output.slice(-3000))) : pending.resolve(message.result); } } }); // NEW
        child.stderr.on('data', chunk => { output += chunk; require('node:fs').appendFileSync(path.join(profile, 'driver-stderr.log'), chunk); }); child.once('close', (code, signal) => { for (const pending of waiting.values()) { clearTimeout(pending.timer); pending.reject(new Error('Electron exited ' + code + '\n' + output.slice(-5000))); } waiting.clear(); }); // CHANGE
        const send = command => { const id = ++counter, result = wait(id, 60000), filename = path.join(profile, 'driver-command.json'); writeAtomic(filename, JSON.stringify({ id, ...command })).catch(error => { const pending = waiting.get(id); if (pending) { clearTimeout(pending.timer); waiting.delete(id); pending.reject(error); } }); return result; }; // CHANGE
        shutdown.result.catch(() => {}); // NEW: stop() reports asynchronous launch/termination failures during teardown.
        const client = { profile, async eval(code) {
            // Preserve the test call site without logging the expression, invitation or credentials.
            const origin = new Error().stack.split('\n')[2];
            try { return await send({ code }); }
            catch (error) { error.stack += '\n' + origin; throw error; }
        }, policy: () => send({ kind: 'join-policy' }), native: peer => send({ kind: 'native', peer }), capture: () => send({ kind: 'capture' }), async stop() { // CHANGE
            const result = await shutdown.stop(); // NEW: await stdio closure as well as the native process exit.
            if (result.forced || result.timedOut || result.code !== 0 || result.signal) throw new Error('Join app shutdown failed: ' + JSON.stringify(result) + '\n' + output.slice(-5000)); // NEW
        } }; clients.push(client); await loaded; return client; // CHANGE
    } // NEW
    async function until(client, expression, label, peers) { // NEW
        const deadline = Date.now() + 70000; let retriedPendingJoin = false; // CHANGE: one explicit recovery action shares the original convergence deadline.
        while (Date.now() < deadline) { // CHANGE
            try { if (await client.eval(expression)) return; }
            catch (error) { error.message = label + ': ' + error.message; error.stack += '\nJoin stage: ' + label; throw error; } // CHANGE
            if (label === 'linked library completion' && await client.eval("!!joinTestUi.__trellisGardenHome.projectsRoot?.isConnected && !![...joinTestUi.__trellisGardenHome.projectsRoot.querySelectorAll('button')].find(b=>b.textContent==='Retry finishing join')")) { // CHANGE
                const feedback = await client.eval("joinTestUi.__trellisGardenHome.projectsRoot.querySelector('.trellis-join-guide [role=alert]')?.textContent || ''");
                if (retriedPendingJoin || !feedback.includes('Awaiting coordinator acceptance.')) {
                    if (process.env.TRELLIS_JOIN_DIAGNOSTICS === '1') t.diagnostic('JOIN_POLICY: ' + JSON.stringify(await client.policy()));
                    throw new Error('Finishing invitation failed' + (retriedPendingJoin ? ' after recovery' : '') + ': ' + feedback.slice(0, 180));
                } // CHANGE: permission errors and repeated pending outcomes remain failures.
                retriedPendingJoin = true; await client.eval("[...joinTestUi.__trellisGardenHome.projectsRoot.querySelectorAll('button')].find(b=>b.textContent==='Retry finishing join').click()"); // CHANGE: exercise the shipped exact-intent recovery control.
            } // CHANGE
            if (label === 'ready Open project' && await client.eval("!joinTestUi.__trellisGardenHome.projectsRoot.isConnected")) break; // CHANGE
            if (peers) { const [left, right] = peers; try { const a = await left.native(), b = await right.native(); await left.native(b); await right.native(a); } catch (_) {} } // CHANGE
            await new Promise(resolve => setTimeout(resolve, 400)); // CHANGE
        } // CHANGE
        const state = await client.eval("({connected:!!joinTestUi.__trellisGardenHome?.projectsRoot?.isConnected,login:!!joinTestUi.__trellisGardenHome?.session,gate:!!document.querySelector('.trellis-identity-gate:not([inert])'),home:!!document.querySelector('[data-join-project]'),dialogs:joinTestUi.dialogs?.length,loaded:!!window.joinInitialFileLoaded,hasUser:!!Trellis.users?.getCurrentUser(),stage:joinTestUi.__trellisGardenHome?.projectsRoot?.querySelector('.trellis-join-guide')?.dataset.quickstartJoin})");
        if (peers) state.request = await client.eval("trellisGardenJoin.list().then(({requests})=>requests.map(({state,connection})=>({state,connection})))");
        throw new Error(label + ' timed out: ' + JSON.stringify(state));
    } // NEW
    const owner = await start(); let member = await start(); // NEW
    /** Create fixture identities through the mandatory gate and its normal success callback. */ // CHANGE
    async function onboard(client, username, email) { // CHANGE
        const { gateButton } = require('./helpers/identity-onboarding.cjs');
        const create = gateButton('login', 'Create identity');
        await until(client, '!!' + create, 'login screen');
        await client.eval(create + '.click()');
        await until(client, '!!' + gateButton('introduction', 'Continue to terms'), 'identity introduction');
        await client.eval("(()=>{const root=document.querySelector('.trellis-identity-gate:not([inert])');[...root.querySelectorAll('button')].find(button=>button.textContent==='Continue to terms').click();[...root.querySelectorAll('button')].find(button=>button.textContent==='I have read the oath').click();root.querySelector('[value=ordinary]').click();})()");
        await client.eval(`(()=>{const root=document.querySelector('.trellis-identity-gate:not([inert])'),fields=root.querySelectorAll('input:not([type=radio])');for(const [index,value] of [[0,${JSON.stringify(username)}],[1,${JSON.stringify(email)}],[2,${JSON.stringify(username)}]]){fields[index].value=value;fields[index].dispatchEvent(new Event('input',{bubbles:true}));}fields[3].checked=true;fields[3].dispatchEvent(new Event('change',{bubbles:true}));[...root.querySelectorAll('button')].find(button=>button.textContent==='Accept and continue').click()})()`); // CHANGE
        await until(client, "!!document.querySelector('.trellis-identity-gate input[aria-label=Username]')", 'identity creation form'); // CHANGE
        await client.eval(`(async()=>{const root=document.querySelector('.trellis-identity-gate:not([inert])');root.querySelector('[aria-label=Username]').value=${JSON.stringify(username)};root.querySelector('[aria-label=Password]').value='join-test-password';root.querySelectorAll('input[type=password]')[1].value='join-test-password';const picker=root.querySelector('.trellis-city-picker');picker.open=true;const city=(await trellisGardenLibrary.cities()).cities[0],search=picker.querySelector('input');search.value=city.name;search.dispatchEvent(new Event('input'));})()`); // CHANGE
        await until(client, "!!document.querySelector('.trellis-identity-gate .trellis-city-tree button')", 'identity home city'); // CHANGE
        await client.eval("(()=>{document.querySelector('.trellis-identity-gate .trellis-city-tree button').click();document.querySelector('.trellis-identity-gate form').requestSubmit()})()"); // CHANGE
        const save = gateButton('profile', 'Save profile');
        await until(client, '!!' + save, 'required personal profile');
        await client.eval(`(()=>{
            const root=document.querySelector('.trellis-identity-gate:not([inert]) [data-onboarding-screen=profile]');
            root.querySelector('[data-profile-name=nickname]').click();
            const name=root.querySelector('[data-profile-field=displayName]');
            name.value=${JSON.stringify(username)};
            name.dispatchEvent(new Event('input',{bubbles:true}));
            ${save}.click();
        })()`);
        await until(client, 'TrellisIdentityGate.isReady(joinTestUi) && !!window.joinInitialFileLoaded && !joinTestUi.openingFile', 'authenticated startup'); // CHANGE
    } // CHANGE
    await onboard(owner, 'Join Owner', 'owner@example.test'); await onboard(member, 'Join Member', 'member@example.org'); // CHANGE
    await owner.eval("(async()=>{ window.testGarden = await trellisGardenLibrary.create({fullImage:" + JSON.stringify(fullImage) + ",name:'Join integration garden'}); window.joinOwnerOpening=TrellisGardenHome.openPath(joinTestUi,testGarden.path,{starterPending:true});void 0; })()"); // NEW
    await until(owner, "!!joinTestUi.dialog?.container.querySelector('[data-trellis-quickstart=settings-save]')", 'owner starter settings'); // CHANGE: first opening must finish the production native-reference setup.
    await owner.eval(`(()=>{const panel=joinTestUi.dialog.container,search=panel.querySelector('.trellis-city-popup input'),units=panel.querySelector('[data-trellis-quickstart=settings-units]');panel.querySelector('.trellis-location-modes button:first-child').click();search.value='Buenos';search.dispatchEvent(new Event('input'));search.closest('.trellis-city-popup').querySelector('.trellis-city-tree button').click();units.value='metric';units.dispatchEvent(new Event('change',{bubbles:true}));panel.querySelector('[data-setup-next]').click();panel.querySelector('[data-setup-next]').click();panel.querySelector('[data-trellis-quickstart=settings-save]').click();})()`); // CHANGE
    await until(owner, "!joinTestUi.getCurrentFile()?.__trellisStarterSetup && !joinTestUi.__trellisGardenOpening", 'owner starter ready'); // CHANGE
    await until(owner, "!!joinTestUi.editor.graph.__trellisModules && !!Trellis.users?.isLoggedIn() && !!Trellis.sharing", 'owner project tools'); // NEW
    await until(owner, "(async()=>{await Trellis.sharing.refresh();return Trellis.sharing.getInfo()?.editingAvailability?.available === true && Trellis.sharing.getStatus()?.editingAvailability?.available === true})()", 'owner verified coordinator'); // CHANGE: setup authoring uses the same public read-only boundary as native user commands.
    await owner.eval(`(async()=>{
        await (${require('./helpers/diagram-view.cjs')})(joinTestUi.editor.graph);
        await Trellis.sharing.settleObjectEdits();
    })()`);
    await owner.eval("(async()=>{ await Trellis.sharing.refresh(); const garden=Object.values(joinTestUi.editor.graph.model.cells).find(cell=>cell.getAttribute?.('garden_module')==='1'); window.testScope=garden.id; await new Promise((resolve,reject)=>joinTestUi.getCurrentFile().save(false,resolve,reject)); })()"); // NEW
    const invitation = await owner.eval("(async()=>{ window.testInvite=Trellis.users.createPendingInvite({email:'member@example.org',scopeCellIds:[testScope],preset:'gardener',coordinateCollaboration:true}); if(!testInvite.ok)throw Error(testInvite.reason); await new Promise((resolve,reject)=>joinTestUi.getCurrentFile().save(false,resolve,reject)); return (await trellisShare.createInviteBlock({shareId:Trellis.sharing.getInfo().shareId,inviteId:testInvite.invite.id,code:testInvite.code})).block; })()"); // CHANGE
    assert.match(invitation, /BEGIN TRELLIS INVITE/); // NEW
    await until(member, "!!joinTestUi.dialog?.container.querySelector('[data-join-project]:enabled')", 'member Home');
    await member.eval("joinTestUi.dialog.container.querySelector('[data-join-project]').click()");
    await until(member, "!!joinTestUi.__trellisGardenHome.projectsRoot?.querySelector('.trellis-join-guide textarea')", 'join form'); // CHANGE
    await member.eval(`(()=>{const root=joinTestUi.__trellisGardenHome.projectsRoot,text=root.querySelector('.trellis-join-guide textarea');text.value=${JSON.stringify(invitation)};text.dispatchEvent(new Event('input'));[...root.querySelectorAll('button')].find(b=>b.textContent==='Continue').click();})()`); // NEW
    await until(member, "!![...joinTestUi.__trellisGardenHome.projectsRoot.querySelectorAll('button')].find(b=>b.textContent==='Request to join'&&!b.disabled)", 'invitation preview'); // CHANGE
    await member.eval("[...joinTestUi.__trellisGardenHome.projectsRoot.querySelectorAll('button')].find(b=>b.textContent==='Request to join').click()"); // CHANGE
    await until(member, "joinTestUi.__trellisGardenHome.projectsRoot.textContent.includes('Waiting for approval')", 'pending join'); // NEW
    const request = await member.eval('trellisGardenJoin.list().then(result=>result.requests[0])'); const profile = member.profile; await member.stop(); member = await start(profile); // NEW
    const opened = await member.eval(`(() => {
        const button = joinTestUi.dialog.container.querySelector('[data-join-project]');
        button.click();
        return { disabled: button.disabled, projects: !!joinTestUi.__trellisGardenHome.projectsRoot?.isConnected };
    })()`);
    assert.deepEqual(opened, { disabled: false, projects: true });
    await until(member, "joinTestUi.__trellisGardenHome.projectsRoot?.isConnected && joinTestUi.__trellisGardenHome.accountHost?.textContent.includes('Join Member') && joinTestUi.__trellisGardenHome.projectsRoot.textContent.includes('Pending invitations')", 'resumed pending invitation'); // CHANGE
    const resumed = await member.eval(`trellisGardenJoin.resume({id:${JSON.stringify(request.id)}})`); assert.equal(resumed.state, 'waiting'); // NEW
    const shareId = await owner.eval('testGarden.entry.shareId');
    const approval = await owner.eval(`trellisShare.requestMembership({shareId:${JSON.stringify(shareId)},operation:'approve',reply:${JSON.stringify(resumed.reply)}})`);
    assert.equal(approval.status, 'applied', approval.code || approval.status);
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
