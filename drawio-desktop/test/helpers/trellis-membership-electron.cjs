/** Native model events, cursor transfers and Undo/Redo must never publish a provisional membership. */ // CHANGE
const { app, BrowserWindow } = require('electron'); // CHANGE
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'); // CHANGE
const webapp = path.resolve(__dirname, '../../drawio/src/main/webapp'), directory = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-membership-')); // CHANGE
app.setPath('userData', directory); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // CHANGE
let win; // CHANGE
app.whenReady().then(async () => { // CHANGE
    try { // CHANGE
        win = new BrowserWindow({ show: false, width: 1100, height: 800, webPreferences: { nodeIntegration: true, contextIsolation: false, sandbox: false } }); // CHANGE
        await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<!doctype html><body><div id="graph" style="width:1050px;height:740px"></div></body>')); // CHANGE
        const run = async (source, scenario = false) => { // CHANGE
            const result = await win.webContents.executeJavaScript('(async()=>{try{return {value:await (0,eval)(' + JSON.stringify(scenario ? '(async()=>{' + source + '\n})()' : source) + ')}}catch(error){return {error:error.stack||String(error)}}})()', true); // CHANGE
            if (result?.error) throw new Error(result.error); return result?.value; // CHANGE
        }; // CHANGE
        await run('window.mxLoadResources=false;window.mxLoadStylesheets=false;window.urlParams={};window.DOM_PURIFY_CONFIG={};window.Editor=function(){};window.EditorUi=function(){};void 0;'); // CHANGE
        for (const file of ['mxgraph/mxClient.js', 'js/sanitizer/purify.min.js', 'js/grapheditor/Graph.js', 'js/trellis-edit-context.js', 'js/trellis-permission-core.js']) await run(fs.readFileSync(path.join(webapp, file), 'utf8') + '\n;void 0;'); // CHANGE
        const uiSource = fs.readFileSync(path.join(webapp, 'js/diagramly/EditorUi.js'), 'utf8'); // CHANGE
        for (const name of ['copyCells', 'copyXml', 'pasteXml', 'installNativeClipboardHandler']) { const start = uiSource.indexOf('EditorUi.prototype.' + name + ' = function'); await run(uiSource.slice(start, uiSource.indexOf('\n\t};', start) + 5) + '\n;void 0;'); } // CHANGE
        await run(` // CHANGE
            window.graph=new Graph(document.getElementById('graph'));graph.isSpecialColor=()=>-1;graph.getCompositeParent=cell=>cell;
            window.editor=new mxEventSource();editor.graph=graph;editor.undoManager=new mxUndoManager();
            graph.model.addListener(mxEvent.UNDO,(_s,event)=>editor.undoManager.undoableEditHappened(event.getProperty('edit')));
            window.actions=new Map();window.file={};
            window.ui={editor,actions:{get:name=>actions.get(name),addAction(name,funct){const action={funct};actions.set(name,action);return action;}},menus:{get:()=>null},getCurrentFile:()=>file,hideDialog(){},alert:message=>{window.lastAlert=message;}};
            for(const name of ['copyCells','copyXml','pasteXml'])ui[name]=EditorUi.prototype[name];
            ui.isCompatibleString=text=>/^\\s*</.test(text);ui.copyWrites=[];Editor.enableNativeClipboard=true;
            Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:text=>{ui.copyWrites.push(text);return Promise.resolve();}}});
            ui.keyHandler={bindControlKey(){}};EditorUi.prototype.installNativeClipboardHandler.call(ui);
            ui.actions.addAction('duplicate',()=>graph.setSelectionCells(graph.duplicateCells()));
            ui.actions.addAction('copy',()=>{ui.copyXml();mxClipboard.copy(graph);});
            ui.actions.addAction('cut',()=>{const cells=ui.copyXml();graph.removeCells(cells);});
            window.Draw={loadPlugin:callback=>callback(ui)};window.TrellisContextMenu={install(){},register(){}};
            window.xml=()=>mxUtils.getXml(new mxCodec().encode(graph.model));
            window.make=(id,parent,attrs,style='')=>{const value=mxUtils.createXmlDocument().createElement('object');Object.entries(attrs).forEach(([key,valueText])=>value.setAttribute(key,String(valueText)));return graph.insertVertex(parent,id,value,30,60,120,80,style);};
            window.write=(cell,attrs)=>{const value=cell.value.cloneNode(true);Object.entries(attrs).forEach(([key,text])=>{if(text===null)value.removeAttribute(key);else value.setAttribute(key,String(text));});graph.model.setValue(cell,value);};
            window.settle=()=>new Promise(resolve=>setTimeout(resolve,0));
            window.preview=()=>document.querySelector('[data-trellis-membership-preview]');
            window.clickReview=text=>{window.lastReview=preview();const button=[...lastReview.querySelectorAll('button')].find(button=>button.textContent===text);if(!button)throw Error('Missing review button '+text);button.click();};
            void 0;
        `, true); // CHANGE
        await run(fs.readFileSync(path.join(__dirname, 'project-identity-fixture.cjs'), 'utf8').replace("if (typeof module === 'object' && module.exports) module.exports = api; else globalThis.identityFixture = api;", 'globalThis.identityFixture = api;')); // CHANGE
        await run(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Trellis_Users.js'), 'utf8') + '\n;void 0;'); // CHANGE
        await run(` // CHANGE
            window.users=Trellis.users;identityFixture.register(users,window,graph);window.alice=identityFixture.seedProject(users,'Alice').user;window.bob=identityFixture.addMember(users,'Bob',false).user;
            window.garden=make('garden',graph.getDefaultParent(),{garden_module:1,module:1,label:'North Garden',trellis_owner_user_id:alice.id});
            window.people=make('people',graph.getDefaultParent(),{team_module:1,module:1,label:'People',trellis_garden_module_id:garden.id,trellis_owner_user_id:alice.id});
            write(garden,{trellis_team_module_id:people.id,trellis_access_grants_json:JSON.stringify([{subjectType:'team',teamId:'a',preset:'visitor'},{subjectType:'team',teamId:'b',preset:'coordinator'}])});
            window.a=make('a',people,{trellis_team_section:1,trellis_team_id:'a',label:'Propagation'});
            window.b=make('b',people,{trellis_team_section:1,trellis_team_id:'b',label:'Harvest'});
            window.role=make('role',a,{trellis_role_user_id:bob.id,trellis_role_garden_module_id:garden.id,trellis_role_team_module_id:people.id},'role_card=1;');
            await settle();if(preview()){clickReview('Apply change');await settle();}if(!graph.model.getCell('role'))throw Error('Initial role creation was not committed.');
            window.undo=editor.undoManager;undo.clear();window.baseline=xml();
            const assert=require('node:assert/strict');
            users.openTeamPermissionMode(people,[a,b]);
            const chooseGrant=()=>document.querySelector('.trellis-team-permission-scope-row[data-scope-id="garden"] input[value="gardener"]').click();
            const grantButton=label=>[...document.querySelectorAll('.trellis-team-grant-review button')].find(button=>button.textContent===label).click();
            chooseGrant();assert.equal(xml(),baseline);grantButton('Cancel');assert.equal(undo.history.length,0);
            chooseGrant();grantButton('Apply changes');await settle();
            assert.equal(undo.history.length,1,'both team grants must commit in one undo step');
            assert.equal(JSON.parse(garden.getAttribute('trellis_access_grants_json')).filter(g=>g.teamId&&g.preset==='gardener').length,2);
            users.closeTeamPermissionMode();undo.undo();await settle();assert.equal(xml(),baseline);
            undo.clear();
            void 0;
        `, true); // CHANGE
        await run(` // CHANGE
            const assert=require('node:assert/strict'),context=graph.__trellisEditContext; // CHANGE
            context.scope('generated-content',()=>graph.moveCells([role],0,0,false,b));await settle(); // CHANGE
            assert.equal(preview(),null,'automatic membership changes must not request manual review');assert.equal(role.parent,b);assert.equal(undo.history.length,1); // CHANGE
            undo.undo();assert.ok(preview(),'Undo is a manual action even when the original edit was generated');clickReview('Apply change');assert.equal(role.parent,a); // CHANGE
            undo.redo();assert.ok(preview());clickReview('Apply change');assert.equal(role.parent,b); // CHANGE
            undo.undo();clickReview('Apply change');undo.clear();assert.equal(xml(),baseline); // CHANGE
            graph.model.beginUpdate();try{write(garden,{label:'Manual garden label'});context.scope('generated-content',()=>graph.moveCells([role],0,0,false,b));}finally{graph.model.endUpdate();}await settle(); // CHANGE
            assert.equal(preview(),null,'unrelated manual text must not trigger review of generated membership');assert.equal(role.parent,b); // CHANGE
            undo.undo();assert.ok(preview());clickReview('Apply change');undo.clear();assert.equal(xml(),baseline); // CHANGE
            graph.model.beginUpdate();try{graph.moveCells([role],0,0,false,b);context.scope('generated-content',()=>write(garden,{label:'Generated garden label'}));}finally{graph.model.endUpdate();}await settle(); // CHANGE
            assert.ok(preview(),'generated cleanup must not hide a manual membership change');assert.equal(xml(),baseline);clickReview('Cancel');assert.equal(undo.history.length,0); // CHANGE
            const untag=(_sender,event)=>event.getProperty('edit').changes.forEach(change=>{delete change.__trellisOperation;});graph.model.addListener(mxEvent.BEFORE_UNDO,untag); // CHANGE
            try{graph.moveCells([role],0,0,false,b);}finally{graph.model.removeListener(untag);}await settle();assert.ok(preview(),'untagged membership changes default to manual');clickReview('Cancel');assert.equal(xml(),baseline); // CHANGE
            graph.model.remove(role);await settle();assert.ok(preview(),'manual removal reviews revoked access');assert.equal(xml(),baseline);clickReview('Apply change');assert.equal(graph.model.getCell(role.id),undefined); // CHANGE
            const removed=xml();graph.model.add(a,role);await settle();assert.ok(preview(),'manual addition reviews granted access');assert.equal(xml(),removed);clickReview('Cancel');assert.equal(xml(),removed); // CHANGE
            graph.model.add(a,role);await settle();clickReview('Apply change');assert.equal(role.parent,a);undo.clear();assert.equal(xml(),baseline); // CHANGE
            assert.equal(users.setScopeGrant(garden,{userId:bob.id,preset:'coordinator'}).ok,true);await settle();assert.equal(preview(),null,'direct grant workflows must not request an additional membership review'); // CHANGE
            assert.equal(users.removeScopeGrant(garden,bob.id).ok,true);await settle();assert.equal(preview(),null,'automatic card archival follows the direct grant removal');assert.equal(role.getAttribute('trellis_role_inactive'),'1'); // CHANGE
            undo.undo();assert.ok(preview(),'Undo of card archival restores team access and needs review');clickReview('Apply change');undo.undo();assert.equal(preview(),null,'Undo of a direct grant alone stays in the grant workflow');undo.clear();assert.equal(xml(),baseline); // CHANGE
            const adminRole=make('admin-role',a,{trellis_role_user_id:alice.id,trellis_role_garden_module_id:garden.id,trellis_role_team_module_id:people.id},'role_card=1;');await settle(); // CHANGE
            assert.equal(preview(),null,'adding the admin to a team does not change effective access');graph.moveCells([adminRole],0,0,false,b);await settle();assert.equal(preview(),null);graph.model.remove(adminRole); // CHANGE
            const emptyRole=make('unlinked-role',a,{},'role_card=1;');graph.moveCells([emptyRole],0,0,false,b);await settle();assert.equal(preview(),null,'unlinked cards have no user access to review');graph.model.remove(emptyRole); // CHANGE
            write(a,{label:'Renamed propagation'});await settle();assert.equal(preview(),null,'renaming a team does not change access');write(a,{label:'Propagation'});undo.clear();window.baseline=xml(); // CHANGE: accepted card moves can resize their sections without affecting access.
            void 0; // CHANGE
        `, true); // CHANGE
        await run(` // CHANGE
            const assert=require('node:assert/strict');
            graph.setSelectionCell(role);graph.moveCells([role],0,0,false,b);await settle();
            assert.ok(preview(),JSON.stringify({parent:role.parent?.id,actor:users.getCurrentUser(),xml:xml(),notice:document.querySelector('.trellis-users-rejected-edit-popover')?.textContent}));assert.match(preview().textContent,/Bob: Visitor → Coordinator/);assert.match(preview().textContent,/Propagation → Harvest/);
            assert.equal(xml(),baseline);assert.equal(undo.history.length,0);
            clickReview('Cancel');assert.equal(xml(),baseline);assert.equal(undo.history.length,0);
            graph.moveCells([role],0,0,false,b);await settle();clickReview('Apply change');
            assert.equal(role.parent?.id,'b',lastReview.textContent);assert.equal(undo.history.length,1);assert.equal(preview(),null);
            const applied=xml();undo.undo();assert.ok(preview());assert.equal(xml(),applied);assert.equal(undo.indexOfNextAdd,1);
            clickReview('Cancel');assert.equal(undo.indexOfNextAdd,1);
            undo.undo();clickReview('Apply change');assert.equal(role.parent,a);assert.equal(undo.indexOfNextAdd,0);
            undo.redo();assert.ok(preview());assert.equal(role.parent,a);clickReview('Apply change');assert.equal(role.parent,b);assert.equal(undo.indexOfNextAdd,1);
            undo.undo();clickReview('Apply change');undo.clear();window.baseline=xml();
            users.openManageAccess();const secondary=[...document.querySelectorAll('label')].find(label=>label.textContent.trim()==='Harvest')?.querySelector('input');assert.ok(secondary);assert.equal(secondary.disabled,false);
            secondary.click();await settle();assert.ok(preview());assert.equal(xml(),baseline);clickReview('Apply change');users.hideManageAccess();
            assert.match(role.getAttribute('linkedTo'),/b/);assert.equal(undo.history.length,1);
            undo.undo();clickReview('Apply change');undo.clear();window.baseline=xml();
            graph.moveCells([role],0,0,false,b);await settle();write(garden,{label:'Renamed while reviewing'});const changed=xml();clickReview('Apply change');
            assert.equal(role.parent,a);assert.equal(xml(),changed);assert.match(preview().textContent,/Cancel and retry/);clickReview('Cancel');
            window.baseline=xml();graph.moveCells([role],0,0,false,b);await settle();users.clearSession();identityFixture.signIn(users,'Bob');clickReview('Apply change');
            assert.equal(xml(),baseline);assert.equal(role.parent,a);clickReview('Cancel');
            graph.moveCells([role],0,0,false,b);await settle();assert.equal(preview(),null);assert.equal(xml(),baseline);
            graph.__trellisEditContext.scope('generated-content',()=>graph.moveCells([role],0,0,false,b));await settle();assert.equal(preview(),null);assert.equal(xml(),baseline,'generated provenance must not bypass authorization'); // CHANGE
            users.clearSession();identityFixture.signIn(users,'Alice');
            graph.moveCells([role],0,0,false,b);await settle();clickReview('Cancel');
            const value=role.value.cloneNode(true);const duplicate=new mxCell(value,new mxGeometry(10,10,120,80),'role_card=1;');duplicate.vertex=true;
            graph.model.add(b,duplicate);await settle();assert.equal(xml(),baseline);assert.equal(preview(),null);
            const historyDocument=mxUtils.parseXml(xml());historyDocument.querySelector('[id="role"] mxCell').setAttribute('parent','b');const historical=mxUtils.getXml(historyDocument);
            const cancelled=users.reviewTeamMembershipRestore(historical);assert.ok(preview());assert.equal(xml(),baseline);clickReview('Cancel');assert.equal((await cancelled).allowed,false);
            const restored=users.reviewTeamMembershipRestore(historical);clickReview('Apply change');const review=await restored;assert.equal(review.allowed,true);assert.equal(review.isCurrent(),true);assert.equal(xml(),baseline);
            write(garden,{label:'Changed after history review'});assert.equal(review.isCurrent(),false);
            const stateBeforeRoot=xml(),decodedRoot=new mxGraphModel();new mxCodec(historyDocument).decode(historyDocument.documentElement,decodedRoot);
            graph.model.setRoot(decodedRoot.getRoot());await settle();assert.ok(preview());assert.equal(xml(),stateBeforeRoot);
            preview().dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));assert.equal(preview(),null);assert.equal(xml(),stateBeforeRoot);
            const badRootDocument=mxUtils.parseXml(stateBeforeRoot),duplicateNode=badRootDocument.querySelector('[id="role"]').cloneNode(true);duplicateNode.setAttribute('id','duplicate-root');badRootDocument.querySelector('root').appendChild(duplicateNode);
            const badRoot=new mxGraphModel();new mxCodec(badRootDocument).decode(badRootDocument.documentElement,badRoot);graph.model.setRoot(badRoot.getRoot());await settle();assert.equal(xml(),stateBeforeRoot);assert.equal(preview(),null);
            graph.moveCells([role],0,0,false,b);await settle();assert.ok(preview());
            const policyStore=JSON.parse(graph.getDefaultParent().getAttribute('trellis_users_json'));policyStore.users.find(user=>user.id===alice.id).admin=false;
            const policyFacts=Object.values(graph.model.cells).map(cell=>({key:JSON.stringify(['',cell.id]),id:cell.id,pageId:'',parent:cell.parent?JSON.stringify(['',cell.parent.id]):null,root:cell===graph.model.getRoot(),layer:cell===graph.getDefaultParent(),style:cell.style||'',attributes:cell.value?.nodeType===1?Object.fromEntries([...cell.value.attributes].map(attr=>[attr.name,attr.value])):{}}));
            policyFacts.find(cell=>cell.id==='garden').attributes.trellis_owner_user_id=bob.id;
            graph.__trellisSharedPolicy={diagramId:users.getDiagramKey(),store:policyStore,cells:new Map(policyFacts.map(cell=>[cell.key,cell]))};
            clickReview('Apply change');assert.equal(role.parent,a);assert.equal(xml(),stateBeforeRoot);assert.match(preview().textContent,/Cancel and retry/);clickReview('Cancel');delete graph.__trellisSharedPolicy;
            const validPolicyXml=xml(),validHistory=undo.history.length;write(garden,{trellis_access_grants_json:'{'});await settle();assert.equal(xml(),validPolicyXml);assert.equal(undo.history.length,validHistory);
            void 0;
        `, true); // CHANGE
        await run(` // CHANGE
            const assert=require('node:assert/strict');
            const sentinel=[new mxCell('Previous clipboard')];mxClipboard.setCells(sentinel);mxClipboard.insertCount=7;
            const state=xml(),history=undo.history.slice(),cursor=undo.indexOfNextAdd;graph.setSelectionCells([garden,people]);
            for(const name of ['copy','cut']){mxClipboard[name](graph);assert.equal(mxClipboard.getCells(),sentinel);assert.equal(mxClipboard.insertCount,7);assert.equal(xml(),state);}
            ui.copyXml();assert.equal(ui.copyWrites.length,0);
            for(const name of ['copy','cut','duplicate']){ui.actions.get(name).funct();assert.deepEqual(graph.getSelectionCells(),[garden,people]);assert.equal(xml(),state);}
            graph.duplicateCells([people]);graph.moveCells([role],100,0,true,b);assert.equal(xml(),state);
            const originalDrag=graph.graphHandler.cells;graph.graphHandler.cells=[garden,people];try{assert.deepEqual(graph.moveCells([garden],100,0,true,b),[garden,people]);assert.equal(xml(),state);}finally{graph.graphHandler.cells=originalDrag;}
            const imported=graph.cloneCells([people]);assert.equal(graph.importCells(imported).length,0);assert.equal(xml(),state);
            mxClipboard.setCells(imported);const count=mxClipboard.insertCount;mxClipboard.paste(graph);assert.equal(mxClipboard.insertCount,count);assert.equal(xml(),state);
            const encoded=mxUtils.getXml(graph.encodeCells([people]));graph.lastPasteXml='old';graph.pasteCounter=11;ui.pasteXml(encoded,true);
            assert.equal(graph.lastPasteXml,'old');assert.equal(graph.pasteCounter,11);assert.equal(xml(),state);
            assert.deepEqual(undo.history,history);assert.equal(undo.indexOfNextAdd,cursor);
            document.dispatchEvent(new KeyboardEvent('keydown',{keyCode:17,bubbles:true}));const proxy=graph.container.querySelector('[contenteditable="true"]');assert.ok(proxy);
            for(const type of ['copy','cut']){const event=new Event(type,{bubbles:true,cancelable:true});proxy.dispatchEvent(event);assert.equal(event.defaultPrevented,true);assert.equal(xml(),state);}
            document.dispatchEvent(new KeyboardEvent('keyup',{keyCode:17,bubbles:true}));await settle();
            const input=document.createElement('textarea');input.value='Role text';document.body.appendChild(input);input.focus();
            const textCopy=new Event('copy',{bubbles:true,cancelable:true});input.dispatchEvent(textCopy);assert.equal(textCopy.defaultPrevented,false);
            input.remove();graph.container.focus();const graphCopy=new Event('copy',{bubbles:true,cancelable:true});graph.container.dispatchEvent(graphCopy);assert.equal(graphCopy.defaultPrevented,true);
            void 0;
        `, true); // CHANGE
        await run(require('./fixture-source.cjs').pluginRuntime());
        await run(fs.readFileSync(path.join(webapp, 'plugins/garden_planner_plugins/Modules_Standalone.js'), 'utf8') + '\n;void 0;');
        await run(`
            const assert = require('node:assert/strict');
            const section = graph.model.getCell('a'), member = graph.model.getCell('role');
            const before = xml();
            graph.setSelectionCell(section);
            const overlay = document.querySelector('.trellis-team-role-overlay');
            assert.ok(overlay.querySelector('[data-team-action=members]'));
            assert.ok(document.querySelector('.trellis-team-summaries'));
            graph.setSelectionCell(member);
            [...overlay.querySelectorAll('button')].find(b => b.textContent === 'Set Permissions').click();
            assert.ok(document.querySelector('.trellis-team-permission-subject-picker input:checked'));
            users.closeTeamPermissionMode();
            graph.setSelectionCell(section);
            overlay.querySelector('[data-team-action=members]').click();
            assert.ok(document.querySelector('.trellis-team-workspace'));
            assert.equal(xml(),before,'opening team controls must preserve every saved field and coordinate');
        `,true);

        console.log('Native membership safeguards passed'); win.destroy(); app.exit(0); // CHANGE
    } catch (error) { console.error(error.stack || error); win?.destroy(); app.exit(1); } // CHANGE
}); // CHANGE
