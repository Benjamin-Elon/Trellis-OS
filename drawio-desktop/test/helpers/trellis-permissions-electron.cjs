/** Native graph guards and signed publication share the same policy; the browser/profile are test-owned. */ // NEW
const { app, BrowserWindow, ipcMain } = require('electron'); // NEW
const fs = require('node:fs/promises'), sync = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto'); // NEW
const { pathToFileURL } = require('node:url'), assert = require('node:assert/strict'); // NEW
const project = path.resolve(__dirname, '../..'), webapp = path.join(project, 'drawio/src/main/webapp'), directory = sync.mkdtempSync(path.join(os.tmpdir(), 'trellis-permissions-native-')); // NEW
app.setPath('userData', path.join(directory, 'browser')); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // NEW
let window; // NEW
const evaluate = async source => { // CHANGE: retain renderer exception details for native fixture failures.
    const result = await window.webContents.executeJavaScript('(async()=>{try{return {value:await (0,eval)(' + JSON.stringify(source) + ')}}catch(error){return {rendererError:error.stack||String(error)}}})()', true); // CHANGE
    if (result?.rendererError) throw new Error(result.rendererError); return result?.value; // CHANGE
}; // CHANGE // NEW
/** Exercise the open panel with native edits and a delayed shared policy snapshot. */ // NEW
async function checkInviteRevocationPanel() { // NEW
    const result = await evaluate(`(async () => {
        const assert = require('node:assert/strict');
        const { ipcRenderer } = require('electron'); // NEW
        const model = graph.getModel(), metadata = graph.getDefaultParent();
        const readDraft = () => JSON.parse(metadata.getAttribute('trellis_users_json'));
        const settle = () => new Promise(resolve => setTimeout(resolve, 0));
        delete graph.__trellisSharedPolicy;
        assert.equal(identityFixture.signIn(users,'Alice').ok, true);
        const addresses = ['one@example.test', 'two@example.test'];
        const invites = addresses.map(email => {
            const result = users.createPendingInvite({ email, scopeCellIds: ['garden'] });
            assert.equal(result.ok, true, result.reason);
            return result.invite;
        });
        const accepted = readDraft();
        const baseXml = xml(); // NEW
        const saves = []; // NEW
        const current = { // NEW
            fileObject: { path: 'C:/gardens/Garden.drawio' }, isEditable: () => true, // NEW
            save(revision, _success, error) { saves.push({ revision, xml: xml(), error }); } // NEW
        }; // NEW
        ui.getCurrentFile = () => current; // NEW
        const otherEdit = own.value.cloneNode(true); // NEW
        otherEdit.setAttribute('label', 'Other unsaved garden change'); // NEW
        model.setValue(own, otherEdit); // NEW
        const draftEdits = new Set();
        let rejectNextEdit = false;
        // Mirror the collaboration journal's active native edit filter.
        graph.__trellisSharing = { permissionChanges: () => [...draftEdits]
            .filter(edit => !edit.undone && !edit.__trellisUsersRejected).flatMap(edit => edit.changes) };
        model.addListener(mxEvent.CHANGE, (_sender, event) => {
            const edit = event.getProperty('edit');
            if (!edit?.changes.length || edit.undone || edit.__trellisUsersRejected) return;
            if (rejectNextEdit) {
                rejectNextEdit = false;
                edit.__trellisUsersRejected = true;
                edit.__trellisUsersRejectedReason = 'The editing hold was lost.';
                edit.undo();
                return;
            }
            draftEdits.add(edit);
        });
        graph.__trellisSharedPolicy = { diagramId: users.getDiagramKey(), store: accepted, cells: new Map() };
        testActions.trellisUsers();
        const panel = document.querySelector('.trellis-surfaces');
        const status = () => panel.children[1].textContent;
        const revokeButton = email => [...panel.querySelectorAll('button')]
            .find(button => button.textContent === 'Revoke' && button.parentElement.textContent.includes(email));
        const clickRevoke = email => {
            const button = revokeButton(email);
            assert.ok(button, 'Expected a pending invite row for ' + email);
            button.click();
        };
        const hasPendingGrant = index => JSON.parse(garden.getAttribute('trellis_access_grants_json') || '[]')
            .some(grant => grant.userId === invites[index].pendingUserId);
        rejectNextEdit = true;
        clickRevoke(addresses[0]);
        assert.equal(status(), 'The editing hold was lost.');
        assert.equal(saves.length, 0); // NEW
        assert.ok(revokeButton(addresses[0]));
        assert.equal(hasPendingGrant(0), true);

        clickRevoke(addresses[0]);
        assert.equal(revokeButton(addresses[0]), undefined);
        assert.equal(status(), 'Invite revoked locally. Awaiting save.');
        assert.equal(saves.length, 1); // NEW
        assert.equal(saves[0].revision, false); // NEW
        assert.match(saves[0].xml, /Other unsaved garden change/); // NEW
        await settle();
        assert.equal(revokeButton(addresses[0]), undefined);
        assert.equal(hasPendingGrant(0), false);
        assert.equal(readDraft().pendingUsers.some(user => user.id === invites[0].pendingUserId), false);
        assert.equal(accepted.invites[0].status, 'pending');

        const failed = await ipcRenderer.invoke('permissions-test-invite-save', { baseXml, xml: saves[0].xml, unauthorized: true }); // CHANGE
        assert.equal(failed.code, 'PERMISSION_DENIED'); // NEW
        saves[0].error({ message: failed.reason }); // NEW
        // A rejected save can retain the native draft for review.
        users.revalidateCurrentSession();
        await settle();
        assert.equal(revokeButton(addresses[0]), undefined);
        assert.equal(status(), 'Invite revoked locally. Awaiting save. Save failed. ' + failed.reason); // CHANGE
        clickRevoke(addresses[1]);
        assert.equal(saves.length, 2); // NEW
        await settle();
        assert.deepEqual(readDraft().invites.map(invite => invite.status), ['revoked', 'revoked']);
        assert.deepEqual(readDraft().pendingUsers, []);
        assert.equal(hasPendingGrant(0) || hasPendingGrant(1), false);
        assert.equal(revokeButton(addresses[0]) || revokeButton(addresses[1]), undefined); // CHANGE

        undo.undo();
        await settle();
        assert.ok(revokeButton(addresses[1]));
        assert.equal(revokeButton(addresses[0]), undefined);
        assert.equal(hasPendingGrant(1), true);
        assert.equal(status(), '');
        undo.redo();
        await settle();
        assert.equal(revokeButton(addresses[1]), undefined);
        assert.equal(hasPendingGrant(1), false);
        assert.equal(status(), 'Invite revoked locally. Awaiting save.');

        const secondEdit = [...draftEdits].at(-1);
        secondEdit.__trellisUsersRejected = true;
        secondEdit.undo();
        await settle();
        assert.ok(revokeButton(addresses[1]));
        assert.equal(revokeButton(addresses[0]), undefined);
        assert.equal(status(), '');
        clickRevoke(addresses[1]);
        assert.equal(saves.length, 3); // NEW
        const saved = await ipcRenderer.invoke('permissions-test-invite-save', { baseXml, xml: saves[2].xml }); // CHANGE
        assert.equal(saved.ok, true, saved.reason); // NEW
        const policy = saved.collaboration.policy; // NEW
        graph.__trellisSharedPolicy = { ...policy, diagramId: users.getDiagramKey(), cells: new Map(policy.cells.map(cell => [cell.key, cell])) }; // CHANGE
        draftEdits.clear();
        users.revalidateCurrentSession();
        await settle();
        assert.equal(status(), 'Invite revoked for ' + addresses[1] + '.');
        assert.equal(revokeButton(addresses[0]) || revokeButton(addresses[1]), undefined);
        assert.equal(panel.style.display, '');

        testEditorListeners.get('fileLoaded')();
        assert.equal(status(), '');
        return true;
    })()`); // NEW
    assert.equal(result, true); // NEW
} // NEW
app.whenReady().then(async () => { // NEW
    try { // NEW
        window = new BrowserWindow({ show: false, width: 1000, height: 750, webPreferences: { nodeIntegration: true, contextIsolation: false, sandbox: false } }); // NEW
        await window.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<!doctype html><body><div id="graph" style="width:950px;height:700px"></div></body>')); // NEW
        await evaluate('window.mxLoadResources=false;window.mxLoadStylesheets=false;window.urlParams={grid:"0"};window.DOM_PURIFY_CONFIG={};window.Editor=function(){};window.EditorUi=function(){};void 0;'); // NEW
        for (const filename of ['mxgraph/mxClient.js', 'js/sanitizer/purify.min.js', 'js/grapheditor/Graph.js', 'js/trellis-permission-core.js']) await evaluate(await fs.readFile(path.join(webapp, filename), 'utf8') + '\n;void 0;'); // NEW
        await evaluate(` // NEW
            window.graph=new Graph(document.getElementById('graph'));graph.isSpecialColor=()=>-1;
            window.undo=new mxUndoManager();graph.model.addListener(mxEvent.UNDO,(_s,e)=>undo.undoableEditHappened(e.getProperty('edit')));
            window.testEditorListeners=new Map();window.testActions={}; // CHANGE
            window.ui={editor:{graph,undoManager:undo,addListener(name,fn){testEditorListeners.set(name,fn);},setStatus(){}},actions:{get:()=>null,addAction(id,fn){testActions[id]=fn;return {};}},hideDialog(){}}; // CHANGE
            window.Draw={loadPlugin:fn=>fn(ui)};
            function make(id,parent,attrs){const value=mxUtils.createXmlDocument().createElement('object');Object.entries(attrs).forEach(([key,val])=>value.setAttribute(key,val));return graph.insertVertex(parent,id,value,10,10,100,80,'');}
            window.make=make; // CHANGE: create owned gardens after enabling Users.
            window.xml=()=>mxUtils.getXml(new mxCodec().encode(graph.model));
            void 0;
        `); // NEW
        await evaluate(await fs.readFile(path.join(webapp, 'js/trellis-reference-core.js'), 'utf8') + '\n;void 0;'); // CHANGE: native permission fixtures carry current garden definitions.
        await evaluate(sync.readFileSync(path.join(__dirname, 'project-identity-fixture.cjs'), 'utf8').replace("if (typeof module === 'object' && module.exports) module.exports = api; else globalThis.identityFixture = api;", 'globalThis.identityFixture = api;')); // CHANGE: native fixtures select authenticated identities.
        await evaluate(await fs.readFile(path.join(webapp, 'plugins/garden_planner_plugins/Trellis_Users.js'), 'utf8') + '\n;void 0;'); // NEW
        const identity = await evaluate(`(()=>{window.users=Trellis.users;const owner=(identityFixture.register(users,window),identityFixture.seedProject(users,'Alice')).user,bob=identityFixture.addMember(users,'Bob',false).user;window.garden=make('garden',graph.getDefaultParent(),{garden_module:'1',trellis_references_json:JSON.stringify(TrellisReferenceCore.newStore({},()=>require('node:crypto').randomUUID())),label:'Garden',trellis_owner_user_id:owner.id});window.own=make('own',garden,{tiler_group:'1',label:'Own'});window.foreign=make('foreign',garden,{tiler_group:'1',label:'Foreign'});if(!users.setOwner(own,bob.id).ok||!users.setOwner(foreign,owner.id).ok)throw new Error('Could not establish the permission fixture');users.setScopeGrant(garden,{userId:bob.id,preset:'gardener'});const diagramId=users.getDiagramKey({create:true});users.clearSession();identityFixture.signIn(users,'Bob');return {owner:owner.id,bob:bob.id,diagramId,xml:xml()};})()`); // NEW
        const { createCollaborationStore } = await import(pathToFileURL(path.join(project, 'src/main/trellis-collaboration-store.js'))); // NEW
        const { inspectDiagram } = await import(pathToFileURL(path.join(project, 'src/main/trellis-share-protocol.js'))); // NEW
        const pair = crypto.generateKeyPairSync('ed25519'), keys = { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) }; // NEW
        const canvas = { shareId: 'permissions', diagramId: identity.diagramId, folderPath: path.join(directory, 'project'), diagramPath: path.join(directory, 'project/Garden.drawio'), coordinatorDeviceId: 'device', coordinatorPublicKey: keys.publicKey, members: [{ deviceId: 'device', userId: identity.owner, publicKey: keys.publicKey }] }; // CHANGE: the test keeps a qualified device while editing as a separate Gardener.
        const writeAtomic = async (filename, text) => { await fs.mkdir(path.dirname(filename), { recursive: true }); await fs.writeFile(filename, text); }; // NEW
        const journal = createCollaborationStore({ canvas, deviceId: 'device', keys, profile: path.join(directory, 'profile'), writeAtomic, writeImmutable: async (filename, value, options) => writeAtomic(filename, options?.canonicalText ? value : JSON.stringify(value)) }); // NEW
        await journal.initialize(identity.xml); // NEW
        identity.xml = (await journal.read()).xml; // CHANGE: edit the compact accepted snapshot.
        const reference = inspectDiagram(identity.xml).cells.find(cell => cell.id === 'garden').node.getAttribute('trellis_references_json'); // CHANGE
        await evaluate('garden.value.setAttribute("trellis_references_json",' + JSON.stringify(reference) + ');void 0;'); // CHANGE: trusted fixture delivery of accepted definitions.
        ipcMain.handle('permissions-test-proposal', (_event, input) => journal.action(1, identity.bob, input)); // NEW
        const guarded = await evaluate(`(()=>{const before=xml(),value=foreign.value.cloneNode(true);value.setAttribute('label','Forbidden native edit');graph.model.setValue(foreign,value);return {same:xml()===before,label:foreign.getAttribute('label')};})()`); // NEW
        assert.deepEqual(guarded, { same: true, label: 'Foreign' }); // NEW
        const internal = await evaluate(`(()=>{const before=xml(),value=foreign.value.cloneNode(true);value.setAttribute('trellis_owner_user_id',users.getCurrentUser().id);value.setAttribute('label','Forged internal edit');graph.__trellisUsersInternalChange=true;try{graph.model.setValue(foreign,value);}finally{graph.__trellisUsersInternalChange=false;}return xml()===before;})()`); // NEW
        assert.equal(internal, true, 'An internal-change flag cannot grant authority.'); // NEW
        const nested = await evaluate(`(()=>{const before=xml(),value=foreign.value.cloneNode(true),note=value.ownerDocument.createElement('note');note.appendChild(value.ownerDocument.createTextNode('Forged nested value'));value.appendChild(note);graph.__trellisUsersInternalChange=true;try{graph.model.setValue(foreign,value);}finally{graph.__trellisUsersInternalChange=false;}return xml()===before;})()`); // NEW
        assert.equal(nested, true, 'XML children cannot bypass authorization with unchanged attributes.'); // NEW
        await evaluate(`const value=own.value.cloneNode(true);value.setAttribute('label','Allowed native edit');graph.model.setValue(own,value);void 0;`); // NEW
        const draft = await evaluate('xml()'), saved = await journal.action(1, identity.bob, { kind: 'save', baseXml: identity.xml, xml: draft }); assert.equal(saved.ok, true, saved.reason); // NEW
        const accepted = (await journal.read()).xml, forged = accepted.replace('label="Foreign"', 'label="Forged publication"'); // NEW
        await evaluate('window.proposal=' + JSON.stringify({ kind: 'save', baseXml: accepted, xml: forged }) + ';void 0;'); // NEW
        const denied = await evaluate('require("electron").ipcRenderer.invoke("permissions-test-proposal",proposal)'); // NEW
        assert.equal(denied.code, 'PERMISSION_DENIED'); assert.equal(denied.recoveryPath, undefined); assert.equal((await journal.read()).xml, accepted); // CHANGE: an unaccepted edit rejected by permission preflight is never staged as recovery.
        const review = await journal.action(1, identity.bob, { kind: 'draft-review', baseXml: accepted, xml: forged }); // NEW
        const resolution = await journal.action(1, identity.bob, { kind: 'draft-resolve', baseXml: accepted, xml: forged, token: review.review.token, mode: 'mine' }); // NEW
        assert.equal(resolution.code, 'PERMISSION_DENIED'); assert.equal((await journal.read()).xml, accepted); // NEW
        const state = inspectDiagram(accepted), garden = state.cells.find(cell => cell.id === 'garden'); garden.node.setAttribute('trellis_access_grants_json', JSON.stringify([{ userId: identity.bob, preset: 'visitor', capabilities: [] }])); // NEW
        const revoked = await journal.action(2, identity.owner, { kind: 'save', baseXml: accepted, xml: state.document.serialize() }); assert.equal(revoked.ok, true, revoked.reason); // NEW
        const policy = revoked.collaboration.policy; // NEW
        await evaluate('graph.__trellisSharedPolicy={...'+JSON.stringify(policy)+',diagramId:'+JSON.stringify(identity.diagramId)+',cells:new Map('+JSON.stringify(policy.cells)+'.map(cell=>[cell.key,cell]))};void 0;'); // NEW
        assert.equal(await evaluate('users.canCreatePlanting(garden)'), false); // NEW
        assert.match(await evaluate('garden.getAttribute("trellis_access_grants_json")'), /gardener/, 'The displayed object remains stale while authority advances.'); // NEW
        const beforeCreation = await evaluate('xml()'); await evaluate("make('revoked-new',garden,{tiler_group:'1',label:'Revoked creation'});void 0;"); assert.equal(await evaluate('xml()'), beforeCreation); // NEW
        const inviteFolder = path.join(directory, 'invites'); // NEW
        await fs.cp(path.join(canvas.folderPath, '.trellis/references'), path.join(inviteFolder, '.trellis/references'), { recursive: true }); // CHANGE: both isolated journals use the verified fixture definitions.
        const inviteCanvas = { ...canvas, shareId: 'invite-revocations', folderPath: inviteFolder, diagramPath: path.join(inviteFolder, 'Garden.drawio') }; // NEW
        const inviteJournal = createCollaborationStore({ canvas: inviteCanvas, deviceId: 'device', keys, profile: path.join(directory, 'invite-profile'), writeAtomic, writeImmutable: async (filename, value, options) => writeAtomic(filename, options?.canonicalText ? value : JSON.stringify(value)) }); // NEW
        ipcMain.handle('permissions-test-invite-save', async (_event, { baseXml, xml, unauthorized }) => { // NEW
            if (unauthorized) await inviteJournal.initialize(baseXml); // NEW
            return inviteJournal.action(unauthorized ? 1 : 2, unauthorized ? identity.bob : identity.owner, { kind: 'save', baseXml, xml }); // NEW
        }); // NEW
        try { await checkInviteRevocationPanel(); } finally { ipcMain.removeHandler('permissions-test-invite-save'); } // CHANGE
        console.log(JSON.stringify({ ok: true, nativeGuards: true, internalFlagRejected: true, signedPublicationRejected: true, resolutionRejected: true, staleViewRevocation: true, inviteRevocationPanel: true })); // CHANGE
        ipcMain.removeHandler('permissions-test-proposal'); window.destroy(); await fs.rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {}); app.exit(0); // NEW
    } catch (error) { console.error(error.stack || error); window?.destroy(); app.exit(1); } // NEW
}); // NEW
