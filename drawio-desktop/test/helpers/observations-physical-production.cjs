/** Retain an isolated production desktop for real Android observation/acknowledgment testing. */ // NEW
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), crypto = require('node:crypto'); // NEW
const { fullImage } = require('./project-images.cjs'); // NEW
module.exports = async function ({ window, until, profile, app, cleanup, setServer }) { // NEW
    const run = code => window.webContents.executeJavaScript(code), directory = path.resolve(__dirname, '../../.test-artifacts/observations/phone'); // NEW
    await run(`(async()=>{window.smokeGardenReady=false;window.smokeGarden=await trellisGardenLibrary.create({fullImage:${JSON.stringify(fullImage)},name:'Phone observation test'});window.smokeGardenOpening=TrellisGardenHome.openPath(smokeUi,smokeGarden.path,{starterPending:true}).then(result=>{smokeGardenReady=result;return result;});})()`); // NEW
    await until(() => run('!!smokeUi.dialog?.container.querySelector("[data-trellis-quickstart=settings-save]")'), 'phone garden settings'); // NEW
    await run(`(()=>{const panel=smokeUi.dialog.container,search=panel.querySelector('.trellis-city-popup input');if(search){panel.querySelector('.trellis-location-modes button:first-child').click();search.value='Buenos';search.dispatchEvent(new Event('input'));search.closest('.trellis-city-popup').querySelector('.trellis-city-tree button')?.click();}panel.querySelector('[data-setup-next]').click();panel.querySelector('[data-setup-next]').click();panel.querySelector('[data-trellis-quickstart=settings-save]').click();})()`); // NEW
    await until(() => run('smokeGardenReady===true&&!smokeUi.getCurrentFile()?.__trellisStarterSetup'), 'phone garden ready'); // NEW
    await run(`(async()=>{ // NEW
        smokeUi.editor.graph.__trellisQuickstart?.close();const graph=smokeUi.editor.graph,model=graph.model,garden=Object.values(model.cells).find(cell=>cell.getAttribute?.('garden_module')==='1');if(!garden)throw Error('Starter garden missing'); // NEW
        window.phoneTestBed=graph.__trellisEditContext.apply({cells:[garden]},()=>{graph.__trellisModules.clusters.revealCell(garden);graph.foldCells(false,false,[garden]);const value=mxUtils.createXmlDocument().createElement('object');value.setAttribute('garden_bed','1');value.setAttribute('label','B4 · Kale');return graph.insertVertex(garden,'phone-test-bed',value,40,70,180,120,'fillColor=#c5d4a5;strokeColor=#587349;rounded=1;');}); // NEW
        await new Promise((resolve,reject)=>smokeUi.getCurrentFile().save(false,resolve,reject)); // NEW
        const taskModule=model.getCell(garden.getAttribute('trellis_task_module_id'));graph.__trellisTaskManager.ensureMainBoardInTaskModule(taskModule);await new Promise((resolve,reject)=>smokeUi.getCurrentFile().save(false,resolve,reject)); // NEW
        TrellisGardenHome.saveJson=async()=>false;await Trellis.field.exportWork(); // NEW
        await graph.__trellisObservations.apply(phoneTestBed.getAttribute('trellis_field_object_id'),{type:'post',alertId:'physical-seed-alert',text:'Physical phone test: inspect kale',photos:[],observedAt:Date.now()}); // NEW
        await new Promise((resolve,reject)=>smokeUi.getCurrentFile().save(false,resolve,reject));await Trellis.field.exportWork(); // NEW
    })()`); // NEW
    const token = crypto.randomBytes(32).toString('hex'); // NEW
    const server = http.createServer(async (request, response) => { // NEW
        if (request.headers.authorization !== 'Bearer ' + token) { response.writeHead(403).end(); return; } // NEW
        try { // NEW
            let result; // NEW
            if (request.url === '/pair' && request.method === 'POST') { let body = ''; for await (const chunk of request) { body += chunk; if (body.length > 65536) throw Error('Pair request exceeds limit'); } const value = JSON.parse(body); if (value.payload?.device?.kind !== 'android') throw Error('Only Android test pairing is allowed'); result = await run('(async()=>trellisIdentity.approvePairRequest({request:' + JSON.stringify(value) + '}))()'); } // NEW
            else if (request.url === '/state') result = await run(`(async()=>{const work=await Trellis.field.snapshot(false),file=smokeUi.getCurrentFile();return{diagramId:work.diagramId,workerId:work.workerId,tasks:work.tasks,acknowledgments:work.acknowledgments,objects:work.observations.objects.filter(object=>object.discussion).map(object=>({id:object.id,label:object.label,comments:TrellisPermissionCore.parseComments(object.discussion).map(item=>({id:item.id,html:item.html,photos:item.photos?.length||0,resolved:item.resolvedAt!==null,isAlert:item.isAlert}))})),modified:file.isModified(),saving:!!file.savingFile,conflicted:!!file.inConflictState,status:smokeUi.editor.status};})()`); // NEW
            else if (request.url === '/export' && request.method === 'POST') { await run('Trellis.field.exportWork()'); result = { ok: true }; } // NEW
            else if (request.url === '/stop' && request.method === 'POST') { result = { ok: true }; setTimeout(() => cleanup(0), 100); } // NEW
            else throw Error('Unsupported physical observation test action'); // NEW
            response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result)); // NEW
        } catch (error) { response.writeHead(500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: error.message })); } // NEW
    }); // NEW
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); setServer(server); // NEW
    const session = await run('trellisIdentity.getSession()'); fs.mkdirSync(directory, { recursive: true }); // NEW
    fs.writeFileSync(path.join(directory, 'control.json'), JSON.stringify({ url: 'http://127.0.0.1:' + server.address().port, token, identityId: session.identityId, username: session.username, password: 'isolated-quickstart-smoke-password', profile, userData: app.getPath('userData') }), { mode: 0o600 }); // NEW
    console.log('PHYSICAL_OBSERVATIONS_READY'); // NEW
}; // NEW
