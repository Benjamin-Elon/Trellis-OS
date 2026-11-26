/** Exercise shipped profile/photo/card code with real mxGraph, layout and undo in hidden Chromium. */ // NEW
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { app, BrowserWindow } = require('electron'); // NEW
const webapp = path.resolve(__dirname, '../../drawio/src/main/webapp'), output = path.resolve(__dirname, '../../.test-artifacts/personal-profile'); // NEW
fs.mkdirSync(output, { recursive: true }); app.setPath('userData', path.join(output, 'profile-' + process.pid)); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // NEW
const watchdog = setTimeout(() => { console.error('Personal profile renderer timed out'); app.exit(1); }, 70000); // NEW
app.once('will-quit', () => clearTimeout(watchdog)); // NEW
app.whenReady().then(async () => { // NEW
    const win = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { sandbox: false, backgroundThrottling: false } }), run = code => win.webContents.executeJavaScript(code), load = name => run(fs.readFileSync(path.join(webapp, name), 'utf8') + '\n;void 0;'); // NEW
    win.webContents.on('console-message', event => { if (event.level === 'error') console.error('Profile renderer:', event.message); }); // NEW
    try { // NEW
        const host = path.join(output, 'host.html'); fs.writeFileSync(host, '<!doctype html><body style="margin:0;font:14px Arial"><main id="profile" class="trellis-surfaces" style="box-sizing:border-box;padding:20px;width:520px;max-width:100vw;height:100vh;overflow:auto"></main><div id="graph" style="position:absolute;left:540px;top:0;width:700px;height:850px;overflow:auto"></div></body>'); await win.loadFile(host); // NEW
        await run('window.mxLoadResources=false;window.mxLoadStylesheets=false;window.Draw={loadPlugin(){}};window.Editor={moveImage:""};'); await load('mxgraph/mxClient.js'); // NEW
        await run('document.head.append(Object.assign(document.createElement("style"),{textContent:' + JSON.stringify(fs.readFileSync(path.join(webapp, 'styles/trellis-splash.css'), 'utf8')) + '}));'); // NEW
        for (const name of ['trellis-splash.js', 'trellis-personal-profile.js', 'trellis-profile-ui.js']) await load('js/' + name); // NEW
        await run(` // NEW
            window.graph=new mxGraph(document.getElementById('graph'));graph.isSpecialColor=()=>false;graph.setHtmlLabels(true);graph.convertValueToString=cell=>cell.value?.getAttribute?cell.value.getAttribute('label')||'':String(cell.value||''); // CHANGE
            const actions=new Map();window.ui={editor:Object.assign(new mxEventSource(),{graph}),actions:{get:id=>actions.get(id),addAction(id,fn){const action={funct:fn};actions.set(id,action);return action}},menus:{get:()=>null},getCurrentFile:()=>null};window.Draw={loadPlugin:fn=>fn(ui)}; // NEW
            const canvas=document.createElement('canvas');canvas.width=canvas.height=96;const ctx=canvas.getContext('2d');ctx.fillStyle='#387a43';ctx.fillRect(0,0,96,96);ctx.fillStyle='#f2b544';ctx.fillRect(40,0,16,96);window.photo=canvas.toDataURL('image/png'); // NEW
            window.profileFields=TrellisProfileUI.editor(document.getElementById('profile'),{displayName:'Garden Alice',aboutMe:'I grow food and teach.\\nI enjoy working with neighbors.',email:'contact@example.test',phone:'+1 555 0100',website:'https://example.test',avatar:{version:'1',dataUrl:photo,editing:{sourceDataUrl:photo,shape:'hexagon',centerX:.5,centerY:.5,zoom:1}}}); // NEW
            void 0; // NEW: keep renderer-only controllers inside Chromium.
        `); await load('plugins/garden_planner_plugins/Modules_Standalone.js'); // NEW
        await run("document.querySelector('.trellis-avatar-edit').click();new Promise((resolve,reject)=>{let attempts=0;const ready=()=>{if(document.querySelector('.trellis-avatar-control').trellisAvatarEdit?.image)resolve();else if(attempts++>200)reject(Error('Photo did not decode'));else setTimeout(ready,10)};ready()})"); // NEW
        await run("document.querySelector('[data-avatar-shape=circle]').click();document.querySelector('[data-avatar-action=save]').click();void 0"); // NEW
        assert.equal(await run('profileFields.value().avatar.editing.shape'), 'circle'); assert.equal(await run("document.querySelector('.trellis-avatar-control').getBoundingClientRect().width"), 58); // NEW // NEW
        await run(` // NEW
            window.undo=new mxUndoManager();graph.model.addListener(mxEvent.UNDO,(_sender,event)=>undo.undoableEditHappened(event.getProperty('edit'))); // NEW
            const module=graph.insertVertex(null,'team','Team',20,20,600,750,'module=1;team_module=1;');window.role=graph.__trellisModules.createRoleCard(module,40,40);undo.clear(); // NEW
            window.before=mxUtils.getXml(new mxCodec().encode(graph.model));graph.model.beginUpdate();try{graph.__trellisModules.applyRoleProfile(role,TrellisPersonalProfile.snapshot(profileFields.value()));}finally{graph.model.endUpdate()}window.after=mxUtils.getXml(new mxCodec().encode(graph.model)); // NEW
            window.field=flag=>graph.model.getChildren(role).find(cell=>new RegExp('(?:^|;)'+flag+'=1(?:;|$)').test(cell.style)); // NEW
            if(!field('role_email').visible||role.geometry.height<=250||!graph.view.getState(field('role_phone')))throw Error('Profile rows did not render'); // NEW
            undo.undo();if(mxUtils.getXml(new mxCodec().encode(graph.model))!==before)throw Error('Profile undo did not restore the whole transaction');undo.redo();if(mxUtils.getXml(new mxCodec().encode(graph.model))!==after)throw Error('Profile redo changed its saved representation'); // NEW
            window.roundtrip=new mxGraphModel();new mxCodec(mxUtils.parseXml(after)).decode(mxUtils.parseXml(after).documentElement,roundtrip);if(!roundtrip.getCell(role.id))throw Error('Card did not round-trip'); // NEW
            graph.model.beginUpdate();try{graph.__trellisModules.applyRoleProfile(role,{aboutMe:'W'.repeat(1000),website:'https://example.test/'+ 'w'.repeat(600)},false)}finally{graph.model.endUpdate()}if(field('role_about_me').geometry.height<graph.getPreferredSizeForCell(field('role_about_me'),222,false).height)throw Error('Long introduction is clipped');graph.model.beginUpdate();try{graph.__trellisModules.applyRoleProfile(role,TrellisPersonalProfile.snapshot(profileFields.value()),false)}finally{graph.model.endUpdate()} // NEW
        `); // NEW
        await run(` // NEW
            ui.showDialog=(node,_w,_h,_modal,_closable,cleanup)=>{window.roleDialog=node;window.roleDialogCleanup=cleanup;document.body.append(node)};ui.hideDialog=()=>{roleDialog?.remove();window.roleDialog=null;roleDialogCleanup?.()}; // NEW
            const value=mxUtils.createXmlDocument().createElement('object');value.setAttribute('label',graph.convertValueToString(role));value.setAttribute('trellis_role_user_id','member');graph.model.setValue(role,value); // NEW
            window.approved=TrellisPersonalProfile.snapshot({displayName:'Approved name',email:'reviewed@example.test',phone:'Approved number'});window.Trellis={users:{canEditCell:()=>true,getCurrentUser:()=>({id:'member'}),listUsers:()=>[{id:'member',projectProfile:approved}]}}; // NEW
            window.trellisIdentity={getSession:async()=>({identityId:'identity-member',generation:1}),getProfile:async()=>{throw Error('Filling from project defaults must not read the private profile')}}; // NEW
            graph.model.setValue(field('role_name'),'Custom name');graph.model.setValue(field('role_phone'),'Custom number');graph.model.setValue(field('role_email'),'');void graph.__trellisModules.editRoleDetails(role,true); // NEW
        `); // NEW
        await run("new Promise((resolve,reject)=>{let attempts=0;const ready=()=>{if(window.roleDialog?.querySelector('[data-profile-field=email]'))resolve();else if(attempts++>200)reject(Error('Profile review did not open'));else setTimeout(ready,10)};ready()})"); // NEW
        await run("[...roleDialog.querySelectorAll('button')].find(button=>button.textContent==='Use these details').click();new Promise(resolve=>setTimeout(resolve,30))"); // NEW
        assert.deepEqual(await run("({name:field('role_name').value,phone:field('role_phone').value,email:field('role_email').value})"), { name: 'Custom name', phone: 'Custom number', email: 'reviewed@example.test' }); // NEW
        await run("graph.__trellisModules.editRoleDetails(role,false)"); // NEW
        await run("roleDialog.querySelector('[data-profile-field=email]').value='';[...roleDialog.querySelectorAll('button')].find(button=>button.textContent==='Save details').click();void 0"); // NEW
        assert.equal(await run("field('role_email').visible"), false); // NEW
        assert.equal(await run("!!graph.model.getChildren(graph.model.getChildren(role).find(cell=>/(?:^|;)role_imagerow=1/.test(cell.style))).find(cell=>/(?:^|;)role_avatar=1/.test(cell.style))"), true); // NEW
        await run("graph.foldCells(true,false,[role]);graph.model.beginUpdate();try{graph.__trellisModules.applyRoleProfile(role,{aboutMe:'A longer introduction. '.repeat(20)},false)}finally{graph.model.endUpdate()}if(role.geometry.width!==180||role.geometry.height!==64)throw Error('Collapsed dimensions changed');graph.foldCells(false,false,[role]);graph.model.beginUpdate();try{graph.__trellisModules.applyRoleProfile(role,TrellisPersonalProfile.snapshot(profileFields.value()),false)}finally{graph.model.endUpdate()}void 0"); // NEW
        for (const [width, height] of [[1280, 900], [360, 640]]) { // NEW
            win.setContentSize(width, height); await run('document.getElementById("graph").hidden=innerWidth<600;new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // NEW
            const metrics = await run('(()=>{const host=document.getElementById("profile");return{overflow:host.scrollWidth>host.clientWidth+1,fields:[...host.querySelectorAll("[data-profile-field]")].length}})()'); assert.deepEqual(metrics, { overflow: false, fields: 5 }); // NEW
            await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); fs.writeFileSync(path.join(output, 'profile-' + width + '.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
        } // NEW
        console.log('PERSONAL_PROFILE:passed'); win.destroy(); app.exit(0); // NEW
    } catch (error) { console.error(error.stack || error); fs.writeFileSync(path.join(output, 'failure.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); win.destroy(); app.exit(1); } // NEW
}).catch(error => { console.error(error); app.exit(1); }); // NEW
