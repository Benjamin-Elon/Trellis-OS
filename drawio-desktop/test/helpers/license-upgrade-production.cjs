/** Three separate Electron processes share only a disposable, OS-protected test profile. */
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const phase = process.env.TRELLIS_UPGRADE_PHASE;
const profile = path.resolve(process.env.TRELLIS_UPGRADE_PROFILE);
assert.equal(path.dirname(profile), path.resolve(require('node:os').tmpdir()));
assert.match(path.basename(profile), /^trellis-upgrade-[a-zA-Z0-9]{6}$/);
assert.equal(fs.realpathSync(profile), profile);
const previous = phase === 'previous';
if (previous) {
    // Simulate the old acceptance format only in the seeding process. The service
    // still signs the actual v2 terms record and persists it through normal IPC.
    const target = pathToFileURL(path.resolve(__dirname, '../../src/main/trellis-license.js')).href;
    require('node:module').registerHooks({ resolve(specifier, context, next) {
        const result = next(specifier, context);
        if (result.url !== target) return result;
        const source = `
            export const superseded = () => false;
            export function licenseRecord(value) {
                if (value?.version !== '3' || value.termsVersion !== '2' || value.declaration ||
                    !value.name || !value.email || !value.signature || !value.oathCompletedAt) throw Error('Invalid old fixture');
                return value;
            }`;
        return { shortCircuit: true, format: 'module', url:'data:text/javascript,'+encodeURIComponent(source) };
    } });
}
async function run(window, until) {
    const evaluate = script => window.webContents.executeJavaScript(script, true);
    const wait = (script, label) => until(() => evaluate(script), phase + ' ' + label, 75000);
    const bootstrap = previous || ['fresh', 'map', 'aerial', 'pending'].includes(phase);
    const preferredView = phase === 'aerial' ? 'Aerial' : 'Map';
    if (bootstrap) {
        await wait("!!document.querySelector('.trellis-identity-gate-actions button:not(:disabled)')", 'new account');
        await wait(`(()=>{
            const button = text=>Array.from(document.querySelectorAll('.trellis-identity-gate button')).find(b=>!b.disabled&&b.textContent===text);
            if (!button('Back to log in')) button('Create identity')?.click();
            return !!button('Back to log in');
        })()`, 'new user introduction');
        await evaluate(`(async()=>{
            const catalog = await trellisGardenLibrary.cities(), username='Grower';
            const license={version:'3', ${previous ? "termsVersion:'2'" : "termsVersion:'3',declaration:'ordinary'"},
                name:username,signature:username,email:'grower@example.test',oathCompletedAt:new Date().toISOString()};
            const created=await trellisIdentity.create({username,password:'isolated-upgrade-fixture',keepLoggedIn:true,homeCityId:catalog.cities[0].cityId,license});
            await trellisIdentity.saveProfile({...created.session,profile:{displayName:username,aboutMe:'Gardener',email:license.email,phone:'555-0100',website:'https://example.test'}});
            Array.from(document.querySelectorAll('.trellis-identity-gate button')).find(b=>b.textContent==='Back to log in').click();
        })()`);
    } else if (phase === 'renew') {
        await wait("Array.from(document.querySelectorAll('.trellis-identity-gate button')).some(b=>b.textContent==='Continue to terms')", 'existing identity terms update');
        assert.equal(await evaluate("trellisIdentity.getStartupState().then(s=>s.licenseStatus)"), 'required');
        const intro = await evaluate("document.querySelector('.trellis-identity-gate').innerText");
        assert.match(intro, /Updated License & Terms/);
        assert.doesNotMatch(intro, /choose your username/i);
        await wait(`(()=>{
            const root=document.querySelector('.trellis-identity-gate');
            if(!root || root.inert) return false;
            const button = text => Array.from(root.querySelectorAll('button')).find(b=>b.textContent===text&&!b.disabled);
            if (!button('I have read the oath')) button('Continue to terms')?.click();
            return !!button('I have read the oath');
        })()`, 'renewal oath');
        await evaluate(`(()=>{
            const root=document.querySelector('.trellis-identity-gate');
            const click = text => Array.from(root.querySelectorAll('button')).find(b=>b.textContent===text).click();
            click('I have read the oath');
            root.querySelector('[value=ordinary]').click();
            for(const [key,value] of Object.entries({name:'Grower',email:'grower@example.test',signature:'Grower'})) {
                const input=root.querySelector('.trellis-onboarding-'+key+' input');
                input.value=value; input.dispatchEvent(new Event('input',{bubbles:true}));
            }
            root.querySelector('.trellis-license-affirmation input').click();
            click('Accept and continue');
        })()`);
    }
    await wait("!!window.smokeUi && !!window.smokeInitialFileLoaded && !smokeUi.openingFile && TrellisIdentityGate.isReady(smokeUi)", 'authenticated home');
    const state = await evaluate('trellisIdentity.getStartupState()');
    assert.equal(state.licenseStatus, 'accepted');
    assert.equal(state.license.termsVersion, previous ? '2' : '3');
    const list = () => evaluate("trellisGardenLibrary.list().then(r=>r.gardens.map(g=>({name:g.projectName||g.name,id:g.diagramId,pending:g.starterPending,path:g.path})))");
    const marker = path.join(profile, 'original.json');
    const preference = "TrellisPreferences.install(smokeUi).bucket('appearance',[],{global:true})";
    if (bootstrap && !previous && phase !== 'fresh') await evaluate(preference + ".patch({canvasView:" + JSON.stringify(preferredView) + "});void 0");
    const before = await list();
    if (!bootstrap) {
        const original = JSON.parse(fs.readFileSync(marker, 'utf8'));
        assert.equal(state.session.identityId, original.identityId);
        assert.ok(before.some(g => g.id === original.diagramId && !g.pending));
    }
    if (!previous && phase !== 'fresh') assert.equal(await evaluate(preference+".read('canvasView','Diagram')"), preferredView);
    const name = 'Garden ' + phase;
    let pending;
    if (phase === 'pending') {
        // Reproduce a project that was registered but never received its first garden.
        await evaluate(`trellisGardenLibrary.create({name:${JSON.stringify(name)}}).then(()=>true)`);
        pending = (await list()).find(g => g.name === name);
        assert.equal(pending.pending, true);
        await evaluate(`void TrellisGardenHome.openPath(smokeUi,${JSON.stringify(pending.path)},{
            diagramId:${JSON.stringify(pending.id)},starterPending:true
        })`);
    } else {
        await evaluate("TrellisGardenHome.showProjects(smokeUi,{focus:'create'});void 0");
        await wait(`(()=>{
            const home = smokeUi.__trellisGardenHome;
            if (!home.creationForm?.isConnected) home.projectsRoot?.querySelector('[data-quickstart-project-kind=private]:not(:disabled)')?.click();
            return !!home.creationForm?.isConnected;
        })()`, 'create garden');
        await evaluate(`(()=>{
            const form=smokeUi.__trellisGardenHome.creationForm;
            form.querySelector('input[aria-label="Project name"]').value=${JSON.stringify(name)};
            ${previous ? "form.querySelector('.trellis-avatar-control').trellisAvatarStorageKey.write("+JSON.stringify(require('./project-images.cjs').fullImage)+");" : ""}
            form.requestSubmit();
        })()`);
    }
    await wait(`(()=>{
        const graph=smokeUi.editor.graph, error=document.querySelector('.trellis-garden-loading button');
        if (Array.from(document.querySelectorAll('.trellis-garden-loading button')).some(b=>b.textContent==='Retry')) {
            throw Error(JSON.stringify({message:error.closest('.trellis-garden-loading').innerText,
                reason:window.__trellisRejectedEdits?.at(-1)?.reason,children:graph.model.getChildCount(graph.getDefaultParent()),
                admin:Trellis.users.isAdmin(),policyMatches:graph.__trellisSharedPolicy?.diagramId===Trellis.users.getDiagramKey()}));
        }
        return !!smokeUi.dialog?.container.querySelector('[data-trellis-quickstart=settings-city]');
    })()`, 'starter settings');
    assert.equal(await evaluate('smokeUi.editor.graph.__trellisGeographic.active()'), false);
    await evaluate(`(()=>{
        const dialog=smokeUi.dialog.container,search=dialog.querySelector('.trellis-city-popup input'),units=dialog.querySelector('[data-trellis-quickstart=settings-units]');
        dialog.querySelector('.trellis-location-modes button:first-child').click();search.value='Buenos';search.dispatchEvent(new Event('input'));
        search.closest('.trellis-city-popup').querySelector('.trellis-city-tree button').click();
        units.value='metric';units.dispatchEvent(new Event('change',{bubbles:true}));
        dialog.querySelector('[data-setup-next]').click();dialog.querySelector('[data-setup-next]').click();dialog.querySelector('[data-trellis-quickstart=settings-save]').click();
    })()`);
    await wait("!!smokeUi.getCurrentFile() && !smokeUi.getCurrentFile().__trellisStarterSetup && !smokeUi.__trellisGardenHome.creating", 'starter saved');
    const after = await list();
    assert.equal(after.length, before.length + 1);
    const created = after.find(g => g.name === name);
    assert.equal(created.pending, false);
    if (pending) assert.equal(created.id, pending.id);
    const check = async expected => {
        const summary = await evaluate(`(()=>{
            const graph=smokeUi.editor.graph, cells=Object.values(graph.model.cells), actor=Trellis.users.getCurrentUser();
            const roles=cells.filter(c=>/(?:^|;)role_card=1(?:;|$)/.test(c.style||''));
            return {counts:['garden_module','team_module','task_module','roadmap_module'].map(flag=>cells.filter(c=>c.getAttribute?.(flag)==='1').length),
                roles:roles.length, linked:roles[0]?.getAttribute('trellis_role_user_id')===actor.id, admin:Trellis.users.isAdmin(),
                owner:actor.portableIdentityId,diagramId:graph.__trellisSharedPolicy?.diagramId};
        })()`);
        assert.deepEqual(summary,{counts:[1,1,1,1],roles:1,linked:true,admin:true,owner:state.session.identityId,diagramId:expected.id});
    };
    await check(created);
    if (phase === 'restart') {
        const first = after.find(g => g.name === 'Garden previous');
        await evaluate(`(async()=>{
            while(smokeUi.dialogs?.length)smokeUi.hideDialog();
            await smokeUi.fileLoaded(null,true);
            await TrellisGardenHome.openPath(smokeUi,${JSON.stringify(first.path)});
            await Trellis.sharing.whenDocumentReady();
        })()`);
        await check(first);
    }
    if (previous) {
        fs.writeFileSync(marker, JSON.stringify({identityId:state.session.identityId,diagramId:created.id}));
        await evaluate(preference + ".patch({canvasView:'Map'});void 0");
    }
    if (phase !== 'fresh') {
        assert.equal(await evaluate(preference+".read('canvasView','Diagram')"), preferredView);
        await wait("smokeUi.editor.graph.__trellisGeographic?.active()", 'remembered geographic view restored');
    }
}
module.exports = { profile, run };
