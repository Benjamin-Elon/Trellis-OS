/** Exercise the shipped renderer, preload IPC, native journal service, and crop controls in Chromium. */ // NEW
const { app, BrowserWindow, ipcMain } = require('electron'); // NEW
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto'), assert = require('node:assert/strict'), { pathToFileURL } = require('node:url'); // NEW
const { png } = require('./project-images.cjs'); // NEW
let root, window, service, failure; // NEW
const output = path.resolve(__dirname, '../../../output/journal-implementation'); // NEW
root = require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'trellis-journal-electron-')); console.log('JOURNAL_PROFILE', JSON.stringify(root)); // NEW
for (const name of ['userData', 'appData', 'sessionData']) { const folder = path.join(root, name); require('node:fs').mkdirSync(folder); app.setPath(name, folder); } // NEW
app.on('window-all-closed', () => {}); // NEW
app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // NEW // NEW
async function main() { // NEW
    // Profile and graphics settings are installed synchronously before Electron becomes ready. // NEW
    await app.whenReady(); await fs.mkdir(output, { recursive: true }); // NEW
    const native = path.resolve(__dirname, '../../src/main'), web = path.resolve(__dirname, '../../drawio/src/main/webapp'); // NEW
    const { createCommunityTransport } = await import(pathToFileURL(path.join(native, 'trellis-community-transport.js'))), { createJournalArchive, applyJournalRecord } = await import(pathToFileURL(path.join(native, 'trellis-journal.js'))), { createJournalService } = await import(pathToFileURL(path.join(native, 'trellis-journal-service.js'))), { writeAtomic, writeImmutable } = await import(pathToFileURL(path.join(native, 'trellis-syncthing-service.js'))); // NEW
    const pair = crypto.generateKeyPairSync('ed25519'), keys = { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }, member = { id: 'alice', devices: [{ deviceId: 'device', publicKey: keys.publicKey }] }; // NEW
    const transport = createCommunityTransport({ profile: path.join(root, 'crypto'), userDataPath: root, deviceId: () => 'device', keys: () => keys, initialize: async () => {}, writeAtomic, writeImmutable }); // NEW
    const contexts = new Map(); let identityId = 'alice'; // NEW
    const { journalReadMemory } = await import('./journal-read-memory.mjs'); // NEW
    function context(owner) { // NEW
        const id = owner.kind + owner.id; // NEW
        if (!contexts.has(id)) { // NEW
            const scope = { kind: owner.kind, id: owner.id, anchor: 'fixture-' + id }, directory = path.join(root, id), archive = createJournalArchive({ directory, writeImmutable }), ctx = { scope, directory, endpointDirectory: path.join(directory, 'endpoints'), state: {}, name: owner.kind === 'project' ? 'Cedar Grove Garden' : 'Neighborhood gardens', members: [member, { id: 'reader', devices: [] }], managers: [member], owner: true, available: true, coordinator: { deviceId: 'device', publicKey: keys.publicKey }, daemon: { communities: transport } }; // NEW
            ctx.commit = async intent => { const prepared = await archive.prepare(ctx.state, intent, scope, [member]); if (!prepared.duplicate) ctx.state = applyJournalRecord(ctx.state, prepared, scope, [member]); return { state: ctx.state }; }; contexts.set(id, ctx); // NEW
        } // NEW
        return contexts.get(id); // NEW
    } // NEW
    service = createJournalService({ readStore: journalReadMemory(), identities: { requireSession: async () => {}, session: () => ({ identityId, generation: 1 }) }, sources: { resolve: async (_identity, owner) => context(owner), all: async () => [...contexts.values()], mirror: async () => {} }, directory: path.join(root, 'local'), protect: async value => Buffer.from(value).toString('base64'), unprotect: async value => Buffer.from(value, 'base64').toString() }); // CHANGE
    const project = { kind: 'project', id: 'garden' }, community = { kind: 'community', id: 'neighborhood' }; // NEW
    for (const owner of [project, community]) { // NEW
        await service.read({ owner }); // NEW
        const uploaded = await service.upload({ owner, asset: png(640, 360, [105, 139, 70]), thumbnail: png(320, 180, [105, 139, 70]) }); // NEW
        const content = { title: owner.kind === 'project' ? 'A little garden, a growing story' : 'Good things grow together', body: '<p>We grow seasonal vegetables, herbs, and flowers in Langley. Follow the work, experiments, and harvests along the way.</p>', photos: [] }; // NEW
        await service.saveDraft({ owner, entryId: 'introduction', expectedRevision: 0, content }); await service.publish({ owner, entryId: 'introduction', expectedRevision: 1 }); // NEW
        await service.saveDraft({ owner, entryId: 'post', expectedRevision: 0, content: { title: 'Putting the beds to rest', body: '<p>The last harvest is in. This week we tucked the beds under a blanket of leaves and compost.</p>', photos: [{ asset: uploaded.asset, thumbnail: uploaded.thumbnail, caption: 'Ready for winter', alt: 'Garden beds in autumn' }] } }); await service.publish({ owner, entryId: 'post', expectedRevision: 1 }); // NEW
    } // NEW
    const coverMedia = await service.upload({ owner: community, asset: png(640,360,[99,132,70]), thumbnail: png(320,180,[99,132,70]), source: png(800,600,[99,132,70]) }); // NEW
    await service.saveDraft({ owner: community, entryId: 'cover', expectedRevision: 0, publishCover: true, content: { title: 'Community images', body: '', photos: [{ asset: coverMedia.asset, thumbnail: coverMedia.thumbnail, caption: '', alt: 'Community cover', shape: 'square', editing: { source: coverMedia.source, centerX:.5, centerY:.5, zoom:1 } }] } }); // NEW
    ipcMain.on('trellisPreferenceSession', event => { event.returnValue = null; }); // NEW
    identityId = 'reader'; await service.read({ owner: project }); identityId = 'alice'; // NEW: establish history before subsequent new posts.
    const { readPhoto } = await import('../../src/main/trellis-input-policy.js');
    const picked = path.join(root, 'Community.JPG');
    await fs.writeFile(picked, require('./project-images.cjs').noMetadata);
    ipcMain.on('rendererReq', async (event, args) => { // NEW
        try {
            const reply = data => event.reply('mainResp', { reqId: args.reqId, data });
            if (args.action === 'getPicturesFolder') return reply(root);
            if (args.action === 'showOpenDialog') return reply([picked]);
            if (args.action === 'readPhoto' && args.filename === picked) return reply(await readPhoto(picked, native));
            if (args.action !== 'trellisJournal' || !['summary','markRead','markAllRead','read','list','entry','upload','media','saveDraft','publish','unpublish','remove','operationStatus','recovery'].includes(args.method)) throw Error('Unexpected test IPC');
            reply(await service[args.method](args.payload));
        }
        catch (error) { event.reply('mainResp', { reqId: args.reqId, error: true, msg: error.message, e: { code: error.code } }); } // NEW
    }); // NEW
    const url = relative => pathToFileURL(path.join(web, relative)).href; // NEW
    const html = '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="' + url('styles/trellis-splash.css') + '"><link rel="stylesheet" href="' + url('styles/trellis-journal.css') + '"><style>body{margin:0;background:#f0eade;font:16px Arial;color:#342f2a}aside.library{position:fixed;inset:0 auto 0 0;width:210px;padding:28px;background:#e7dfd0}main.library{margin-left:250px;padding:25px}button.launch{padding:10px;border:1px solid #a3917c;background:#fffdf9;border-radius:6px}.fixture-card{background:#fffdfa;border:1px solid #d8cdbc;border-radius:8px;padding:20px;margin:20px 0}.fixture-photo{height:160px;background:#d3debb;border-radius:6px}</style></head><body><aside class="library"><h2>TrellisOS</h2><p>All gardens</p><p>Private</p><p>Shared</p><br><small>YOUR COMMUNITIES</small><p>Neighborhood gardens</p><br><p>Requests</p><p>Trash</p></aside><main class="library"><h1>Garden Projects</h1><div class="fixture-card"><h2>Neighborhood gardens</h2><p>Langley, British Columbia, Canada</p><button class="launch" id="launch">View journal</button></div><div class="fixture-card"><div class="fixture-photo"></div><h2>Cedar Grove Garden</h2><p>Growing food and sharing knowledge, together.</p></div></main><script src="' + url('js/sanitizer/purify.min.js') + '"></script><script src="' + url('js/trellis-content-policy.js') + '"></script><script src="' + url('js/trellis-splash.js') + '"></script><script src="' + url('js/trellis-journal.js') + '"></script></body></html>'; // NEW
    const fixture = path.join(root, 'viewer.html'); await fs.writeFile(fixture, html); // NEW
    const preload = path.join(root, 'electron-preload.cjs'); await fs.copyFile(path.join(native, 'electron-preload.js'), preload); // NEW: preserve shipped preload bytes when the isolated fixture disables Chromium process sandboxing.
    window = new BrowserWindow({ show: false, width: 1440, height: 1000, webPreferences: { preload, contextIsolation: true, sandbox: false, backgroundThrottling: false } }); // NEW
    const errors = []; window.webContents.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message); }); // NEW
    window.webContents.on('render-process-gone', (_event, details) => console.error('Journal renderer exited:', details.reason)); // NEW
    await window.loadURL(pathToFileURL(fixture).href); await window.webContents.executeJavaScript('window.mxLanguage="en";void 0'); // CHANGE // NEW
    const run = async code => { try { return await window.webContents.executeJavaScript(code, true); } catch (error) { console.error('JOURNAL_SCRIPT_FAILED', code, errors); throw error; } }; // NEW
    const wait = async (code, label) => { const deadline = Date.now() + 30000; while (Date.now() < deadline) { if (await run(code)) return; await new Promise(resolve => setTimeout(resolve, 50)); } throw Error('Timed out: ' + label + '; ' + await run('JSON.stringify({status:document.querySelector(".trellis-journal-status")?.textContent,photoErrors:[...document.querySelectorAll(".trellis-avatar-error")].map(e=>e.textContent),footer:document.querySelector(".trellis-journal-footer")?.textContent,bridge:typeof trellisJournal})') + '; ' + errors.join('; ')); }; // NEW
    const click = async label => { await run('[...document.querySelectorAll("button")].find(button=>button.textContent===' + JSON.stringify(label) + ').click()'); }; // NEW
    const capture = async name => { await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); await new Promise(resolve => setTimeout(resolve, 150)); await fs.writeFile(path.join(output, name), (await window.webContents.capturePage()).toPNG()); }; // NEW
    await run('document.getElementById("launch").focus();TrellisJournal.show({owner:{kind:"project",id:"garden"},name:"Cedar Grove Garden",identityId:"alice"});void 0'); // NEW
    await wait('document.querySelector(".trellis-journal-feed")?.textContent.includes("Putting the beds")', 'project journal'); // NEW
    assert.equal(await run('document.querySelector(".trellis-journal").scrollWidth<=document.querySelector(".trellis-journal").clientWidth+1'), true); await wait('document.querySelector(".trellis-journal-post img")?.naturalWidth>0', 'post thumbnail decoded'); await capture('project-journal.png'); // NEW
    await click('Edit'); await wait('!!document.querySelector(".trellis-journal-composer input")', 'post composer'); await capture('shared-draft-composer.png'); // NEW
    await run('document.querySelector(".trellis-journal-composer input").value="Our winter update";document.querySelector(".trellis-journal-composer input").dispatchEvent(new Event("input"))'); // NEW
    const journalLinks = ['https://example.com/page?q=garden#beds', 'mailto:name@example.com']; // NEW
    for (const [index, input] of ['example.com/page?q=garden#beds', 'name@example.com'].entries()) { // NEW
        await run('{const editor=document.querySelector("[contenteditable=true]"),label=document.createTextNode(' + JSON.stringify(' Garden link ' + index) + ');editor.append(label);editor.focus();const range=document.createRange();range.selectNodeContents(label);const selection=getSelection();selection.removeAllRanges();selection.addRange(range);}void 0'); // NEW
        await click('Link'); // NEW
        if (index === 0) { // NEW
            const before = await run('document.querySelector("[contenteditable=true]").innerHTML'); // NEW
            await run(`{const field=document.querySelector('[aria-label="Link address"]');field.value="http//example.com";field.parentElement.nextElementSibling.click();}void 0`); // NEW
            assert.match(await run('document.querySelector(".trellis-journal-status").textContent'), /Correct the prefix/); // NEW
            assert.equal(await run('document.querySelector("[contenteditable=true]").innerHTML'), before); // NEW
        } // NEW
        await run(`{const field=document.querySelector('[aria-label="Link address"]');field.value=${JSON.stringify(input)};field.parentElement.nextElementSibling.click();}void 0`); // NEW
        assert.equal(await run('document.querySelector(".trellis-journal-status").textContent'), ''); // NEW
        assert.equal(await run('[...document.querySelectorAll("[contenteditable=true] a")].at(-1)?.getAttribute("href")'), journalLinks[index]); // NEW
    } // NEW
    await click('Save draft'); await wait('document.querySelector(".trellis-journal-status")?.textContent.includes("Draft saved")', 'native draft accepted'); // NEW
    const savedLinks = (await service.entry({ owner: project, entryId: 'post', draft: true })).entry.content.body; // NEW
    for (const href of journalLinks) assert.ok(savedLinks.includes(href), 'Native draft retains ' + href); // NEW
    await click('← Back to journal'); await wait('document.querySelector(".trellis-journal-feed")?.textContent.includes("Putting the beds")', 'journal after draft save'); // NEW
    await click('Drafts'); await wait('document.querySelector(".trellis-journal-feed")?.textContent.includes("Our winter update")', 'saved draft listing'); // NEW
    await click('Edit draft'); await wait('!!document.querySelector("[contenteditable=true]")', 'reopened linked draft'); // NEW
    assert.deepEqual(await run('[...document.querySelectorAll("[contenteditable=true] a")].map(anchor=>anchor.getAttribute("href"))'), journalLinks); // NEW
    await click('Publish'); await wait('document.querySelector(".trellis-journal-feed")?.textContent.includes("Our winter update")', 'native post published'); // NEW
    for (const href of journalLinks) assert.ok((await service.entry({ owner: project, entryId: 'post' })).entry.content.body.includes(href), 'Native publication retains ' + href); // NEW
    await window.setSize(620, 860); await capture('journal-narrow.png'); // NEW
    assert.equal(await run('document.querySelector(".trellis-journal-body").scrollWidth<=document.querySelector(".trellis-journal-body").clientWidth+1'), true); // NEW
    await run('TrellisJournal.close()'); await window.setSize(1440, 1000); // NEW
    await run('TrellisJournal.show({owner:{kind:"community",id:"neighborhood"},name:"Neighborhood gardens",identityId:"alice"});void 0'); // NEW
    await wait('document.querySelector(".trellis-journal-feed")?.textContent.includes("Putting the beds")', 'community journal'); await capture('community-journal.png'); // NEW
    await click('Manage images'); await wait('document.querySelectorAll(".trellis-journal-image-manager .trellis-avatar-control").length===2', 'community image controls'); await capture('community-image-manager.png'); // NEW
    for (const target of ['full', 'thumbnail']) {
        const selector = '.trellis-project-image-' + target + ' .trellis-avatar-control';
        await run(`document.querySelector('${selector}').click()`);
        await wait(`document.querySelector('${selector}').trellisAvatarEdit?.image?.naturalWidth === 1`, target + ' JPEG import');
        await run('document.querySelector("[data-avatar-action=save]").click()');
        await wait('!document.querySelector(".trellis-avatar-editor")', target + ' JPEG saved');
        await run(`document.querySelector('.trellis-project-image-${target} .trellis-avatar-edit').click()`);
        await wait(`document.querySelector('${selector}').trellisAvatarEdit?.image?.naturalWidth === 1`, target + ' JPEG reopened');
        if (target === 'full') await run('document.querySelector("[data-avatar-action=cancel]").click()');
    }
    await wait('!!document.querySelector(".trellis-project-image-thumbnail .trellis-avatar-control").trellisAvatarEdit?.image', 'community thumbnail source'); // NEW
    await run('document.querySelector("[data-avatar-shape=hexagon]").click();document.querySelector("[data-avatar-action=save]").click();void 0'); // NEW
    await wait('!document.querySelector(".trellis-avatar-editor")', 'community thumbnail accepted'); // NEW
    assert.equal((await service.read({ owner: community })).cover.content.photos[1].shape, 'hexagon'); // NEW
    await run('document.querySelector(".trellis-project-image-thumbnail .trellis-avatar-remove").click();void 0'); // NEW
    await wait('(async()=>{const value=await trellisJournal.read({owner:{kind:"community",id:"neighborhood"},expectedIdentityId:"alice"});return value.cover.content.photos.length===1})()', 'community thumbnail reset'); // NEW
    await run('TrellisJournal.close()'); // CHANGE
    const newContent = (await service.entry({ owner: project, entryId: 'post', draft: true })).entry.content; // CHANGE: reuse encrypted editing assets when composing another fixture post.
    await service.saveDraft({ owner: project, entryId: 'unread-one', expectedRevision: 0, content: newContent }); await service.publish({ owner: project, entryId: 'unread-one', expectedRevision: 1 }); identityId = 'reader'; // NEW
    await run('TrellisJournal.show({owner:{kind:"project",id:"garden"},name:"Cedar Grove Garden",identityId:"reader"});void 0'); // NEW
    await wait('document.querySelector(".trellis-journal-feed")?.textContent.includes("Our winter update")', 'reader journal'); // NEW
    await wait('document.querySelectorAll(".trellis-journal-unread-dot").length===1', 'native unread dot'); await wait('[...document.querySelectorAll(".trellis-journal-post img")].every(image=>image.complete&&image.naturalWidth>0)', 'native journal thumbnails'); await capture('journal-unread.png'); // CHANGE
    await click('Mark all as read'); await wait('document.querySelectorAll(".trellis-journal-unread-dot").length===0', 'native mark all read'); // NEW
    assert.equal((await service.read({ owner: project })).unread, false); await run('TrellisJournal.close()'); identityId = 'alice'; // NEW
    await service.saveDraft({ owner: project, entryId: 'unread-two', expectedRevision: 0, content: newContent }); await service.publish({ owner: project, entryId: 'unread-two', expectedRevision: 1 }); identityId = 'reader'; // NEW
    await run('TrellisJournal.show({owner:{kind:"project",id:"garden"},name:"Cedar Grove Garden",identityId:"reader"});void 0'); await wait('document.querySelectorAll(".trellis-journal-unread-dot").length===1', 'new post after mark all'); // NEW
    assert.equal(await run('[...document.querySelectorAll(".trellis-journal button")].some(button=>button.textContent==="New post")'), false); // NEW
    await click('Read post →'); await wait('!!document.querySelector(".trellis-journal-gallery img")', 'post gallery'); // NEW
    await wait('(async()=>!(await trellisJournal.read({owner:{kind:"project",id:"garden"},expectedIdentityId:"reader"})).unread)()', 'native individual acknowledgement'); // NEW
    assert.deepEqual(await run('[...document.querySelectorAll(".trellis-journal-rich a")].map(anchor=>anchor.getAttribute("href"))'), journalLinks); // NEW
    await run('document.querySelector(".trellis-journal-photo button").click()'); await wait('document.querySelector(".trellis-journal-lightbox img")?.src.startsWith("data:image")', 'full photo'); // NEW
    await click('Close photo'); await click('Close'); // NEW
    assert.equal(await run('document.querySelectorAll("dialog").length'), 0); // NEW
    assert.equal(await run('document.activeElement.id'), 'launch'); // NEW
    assert.deepEqual(errors, []); console.log('JOURNAL_ELECTRON_OK', output); // NEW
} // NEW
main().catch(error => { failure = error; console.error(error); }).finally(async () => { // NEW
    await service?.stop(); if (window && !window.isDestroyed()) window.destroy(); // NEW
    // The parent removes the validated disposable profile after Chromium releases its database handles. // CHANGE // NEW
    app.exit(failure ? 1 : 0); // NEW
}); // NEW

