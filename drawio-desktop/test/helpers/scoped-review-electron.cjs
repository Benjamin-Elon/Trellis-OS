/** Real coordinator + Chromium review actions, safe adoption, and the original editor's reason notice. */ // NEW
const { ipcMain } = require('electron'); // NEW
const assert = require('node:assert/strict'), fs = require('node:fs/promises'), path = require('node:path'), crypto = require('node:crypto'), { pathToFileURL } = require('node:url'); // NEW

module.exports = async function verifyScopedReview(window, { directory, project, output }) { // NEW
    const { createCollaborationStore } = await import(pathToFileURL(path.join(project, 'src/main/trellis-collaboration-store.js'))); // NEW
    const pair = crypto.generateKeyPairSync('ed25519'), publicKey = pair.publicKey.export({ type: 'spki', format: 'pem' }); // NEW
    const folder = path.join(directory, 'scoped-review'), canvas = { protocolVersion: 5, shareId: 'review-ui', diagramId: 'review-ui', filename: 'Review.drawio', folderPath: folder, diagramPath: path.join(folder, 'Review.drawio'), coordinatorDeviceId: 'review-device', coordinatorPublicKey: publicKey, members: [{ deviceId: 'review-device', userId: 'owner', publicKey }] }; // NEW
    const writeAtomic = async (filename, text) => { await fs.mkdir(path.dirname(filename), { recursive: true }); await fs.writeFile(filename, text); }; // NEW
    const writeImmutable = async (filename, value, options) => { await fs.mkdir(path.dirname(filename), { recursive: true }); await fs.writeFile(filename, options?.canonicalText ? value : JSON.stringify(value), { flag: 'wx' }); }; // NEW
    const store = createCollaborationStore({ canvas, deviceId: 'review-device', keys: { publicKey, privateKey: pair.privateKey }, profile: path.join(directory, 'scoped-review-profile'), writeAtomic, writeImmutable }); // NEW
    const users = JSON.stringify({ usersEnabled: true, users: [{ id: 'owner', name: 'Garden owner', admin: true }, { id: 'editor', name: 'Alice', admin: true }] }).replaceAll('"', '&quot;'); // NEW
    const initial = '<mxfile><diagram id="review-page"><mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + users + '"><mxCell parent="0"/></object><object id="planting" label="Original planting" trellis_owner_user_id="owner"><mxCell parent="1" vertex="1"><mxGeometry x="40" y="80" width="240" height="100" as="geometry"/></mxCell></object></root></mxGraphModel></diagram></mxfile>'; // NEW
    await store.initialize(initial); await store.action(100, 'owner', { kind: 'open-view' }); // NEW
    let actor = 'owner'; ipcMain.handle('scoped-review-action', (_event, input) => store.action(actor === 'owner' ? 100 : 101, actor, input)); // NEW
    const evaluate = code => window.webContents.executeJavaScript(code, true), frames = () => evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // NEW
    async function until(expression) { const deadline = Date.now() + 15000; while (Date.now() < deadline) { if (await evaluate(expression)) return; await new Promise(resolve => setTimeout(resolve, 30)); } throw Error('Scoped review timed out: ' + expression + '\n' + await evaluate('JSON.stringify(window.scopedStatuses)')); } // NEW
    async function click(text) { await evaluate('[...document.querySelectorAll(".trellis-incoming-review button")].find(button=>button.textContent===' + JSON.stringify(text) + ').click();void 0;'); } // NEW
    try { // NEW
        window.setSize(1100, 780); // NEW
        await evaluate(` // NEW
            window.scopedContainer=document.createElement('div');scopedContainer.style.cssText='position:fixed;inset:0;background:#fff;z-index:40;';document.body.append(scopedContainer);
            window.scopedGraph=new Graph(scopedContainer);
            const documentXml=mxUtils.parseXml(${JSON.stringify(initial)});new mxCodec(documentXml).decode(documentXml.getElementsByTagName('mxGraphModel')[0],scopedGraph.model);
            window.scopedUndo=new mxUndoManager();scopedGraph.model.addListener(mxEvent.UNDO,(_sender,event)=>scopedUndo.undoableEditHappened(event.getProperty('edit')));
            window.scopedPage=new DiagramPage(mxUtils.parseXml('<diagram id="review-page"/>').documentElement);scopedPage.root=scopedGraph.model.root;scopedPage.viewState={};
            window.scopedCurrent={data:${JSON.stringify(initial)},modified:false,isModified(){return this.modified;},setModified(value){this.modified=value;},patch:DrawioFile.prototype.patch};
            window.scopedUi=Object.create(EditorUi.prototype);scopedUi.editor=new mxEventSource();scopedUi.editor.graph=scopedGraph;scopedUi.editor.undoManager=scopedUndo;scopedUi.pages=[scopedPage];scopedUi.currentPage=scopedPage;scopedUi.getCurrentFile=()=>scopedCurrent;scopedCurrent.ui=scopedUi;
            scopedUi.getFileData=()=>{const doc=mxUtils.createXmlDocument(),file=doc.createElement('mxfile'),page=doc.createElement('diagram');page.setAttribute('id','review-page');page.appendChild(new mxCodec(doc).encode(scopedGraph.model));file.append(page);return mxUtils.getXml(file);};
            window.scopedStatuses=[];window.scopedIncoming=TrellisIncomingChanges.create(scopedUi,{projectTitle:()=> 'Review Garden',coordinate:input=>require('electron').ipcRenderer.invoke('scoped-review-action',input),status:message=>scopedStatuses.push(message),settle:async()=>{},blockedTargets:()=>[],freeze:()=>()=>{},applying:operation=>operation(),observe(){},adopt:xml=>scopedCurrent.data=xml});void 0;
        `); // NEW
        let before = (await store.read()).xml; assert.equal((await store.action(999, 'editor', { kind: 'save', baseXml: before, xml: before.replace('Original planting', 'Alice planting') })).ok, true); // NEW
        await evaluate("require('electron').ipcRenderer.invoke('scoped-review-action',{kind:'changes'}).then(result=>{scopedIncoming.setGroups(result.groups);return scopedIncoming.reviewAll();});"); // NEW
        await click('Reject and revert'); await until("document.querySelector('.trellis-incoming-review textarea')"); // NEW
        await evaluate("const reason=document.querySelector('.trellis-incoming-review textarea');reason.value='Please retain the original planting name.';reason.dispatchEvent(new Event('input',{bubbles:true}));"); await frames(); // NEW
        await fs.writeFile(path.join(output, 'rejection-preview.png'), (await window.webContents.capturePage()).toPNG()); // NEW
        window.setSize(380, 780); await frames(); // NEW
        assert.equal(await evaluate("(()=>{const panel=document.querySelector('.trellis-incoming-review'),box=panel.getBoundingClientRect();return box.left>=0&&box.right<=document.documentElement.clientWidth&&panel.scrollWidth<=panel.clientWidth;})()"), true); // NEW
        await fs.writeFile(path.join(output, 'rejection-preview-narrow.png'), (await window.webContents.capturePage()).toPNG()); // NEW
        await click('Reject and revert eligible changes'); await until("!document.querySelector('.trellis-incoming-review')"); // NEW
        assert.match((await store.read()).xml, /Original planting/); const notice = (await store.action(101, 'editor', { kind: 'review-notifications' })).notifications[0]; assert.equal(notice.reason, 'Please retain the original planting name.'); // NEW
        actor = 'editor'; await evaluate('scopedIncoming.showNotification(' + JSON.stringify(notice.id) + ');'); await until("document.querySelector('.trellis-incoming-review')?.textContent.includes('Changes rejected')"); // NEW
        await frames(); await fs.writeFile(path.join(output, 'rejection-notification.png'), (await window.webContents.capturePage()).toPNG()); // NEW
        assert.ok((await store.action(101, 'editor', { kind: 'review-notifications' })).notifications[0].readAt); // NEW
        await click('Close'); actor = 'owner'; before = (await store.read()).xml; assert.equal((await store.action(999, 'editor', { kind: 'save', baseXml: before, xml: before.replace('Original planting', 'Kept planting') })).ok, true); // NEW
        await evaluate("require('electron').ipcRenderer.invoke('scoped-review-action',{kind:'changes'}).then(result=>{scopedIncoming.setGroups(result.groups);return scopedIncoming.reviewAll();});"); await click('Keep changes'); await until("document.querySelector('.trellis-incoming-review')?.textContent.includes('Keep shared changes')"); await click('Keep changes'); // NEW
        await until("scopedGraph.model.getCell('planting').getAttribute('label')==='Kept planting'"); // NEW
        assert.equal(await evaluate('scopedCurrent.isModified()||scopedUndo.canUndo()'), false); // NEW
    } finally { ipcMain.removeHandler('scoped-review-action'); await evaluate('window.scopedIncoming?.reset();window.scopedGraph?.destroy();window.scopedContainer?.remove();void 0;').catch(() => {}); } // CHANGE
}; // NEW
