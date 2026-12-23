/** Verify optional creation images with production controls and CSS in isolated Chromium. */ // NEW
const { app, BrowserWindow } = require('electron'); // NEW
const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const assert = require('node:assert/strict'); // NEW
const project = path.resolve(__dirname, '../..'), output = path.join(project, '.test-artifacts', 'creation-images', String(process.pid)); // NEW
fs.mkdirSync(output, { recursive: true }); app.setPath('userData', path.join(output, 'profile')); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // CHANGE: isolate captures from the user's running app and match the other restricted-host renderer fixtures.
let stage = 'startup'; // NEW: report the exact wait if the isolated renderer stalls.
const deadline = setTimeout(() => { console.error('Creation image renderer test timed out at ' + stage); app.exit(1); }, 120000); // NEW
app.whenReady().then(async () => { // NEW
    const window = new BrowserWindow({ width: 1100, height: 850, show: false, webPreferences: { sandbox: false, backgroundThrottling: false } }); // CHANGE: use the same isolated renderer setup as the other Chromium fixtures.
    window.webContents.on('console-message', event => { if (event.level === 'error') console.error('Renderer: ' + event.message); }); // NEW: report actionable browser errors from the rendering assertions.
    const page = path.join(output, 'library.html'); fs.writeFileSync(page, '<!doctype html><html><body></body></html>'); await window.loadFile(page); // CHANGE: use an isolated file origin so Chromium exercises real persistent localStorage.
    const run = code => window.webContents.executeJavaScript(code); // NEW
    await run(`document.head.append(Object.assign(document.createElement('style'),{textContent:${JSON.stringify(fs.readFileSync(path.join(project, 'drawio/src/main/webapp/styles/trellis-splash.css'), 'utf8'))}+ 'body{margin:0;background:#edf0e9;font:14px Arial}.geDialog{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);margin:0;width:920px;height:760px;box-sizing:border-box;border:1px solid #b9c2b0}.geBtn{font:14px Arial;padding:7px 12px}'})); // NEW
        window.Draw={loadPlugin(){}};void 0;`); // NEW
    await run((fs.readFileSync(path.join(__dirname, '../../drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8') + '\n' + fs.readFileSync(path.join(project, 'drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8')) + ';void 0;'); // NEW
    await run(` // NEW
        const session={identityId:'alice',username:'Benny'}, city={cityId:'langley',name:'Langley',region:'British Columbia',country:'Canada',latitude:49,longitude:-122}; // NEW
        const people=(keys,online)=>({userCount:keys.length,memberKeys:keys,onlineMemberKeys:online,onlineCount:online.length,membershipComplete:true,presenceComplete:true}); // NEW
        const joined={diagramId:'joined',name:'Community demonstration garden',description:'Growing food together',source:'library',available:true,shared:true,userCount:2,people:people(['a','b'],['a']),distanceKm:0,moduleCities:[city],gardenModuleCount:1}; // NEW
        const shared={diagramId:'shared',name:'Orchard cooperative',source:'library',available:true,shared:true,userCount:3,people:people(['a','b','c'],['a','c']),distanceKm:25,moduleCities:[city],gardenModuleCount:1}; // NEW
        window.trellisIdentity={list:async()=>({session,identities:[]}),getSession:async()=>session,onStatus(){},onLocked(){}}; // NEW
        window.trellisGardenLibrary={list:async()=>({gardens:[joined,shared,...Array.from({length:12},(_,i)=>({diagramId:'private'+i,name:'Private garden '+(i+1),source:'library',available:true,userCount:1,moduleCities:[city]}))]}),listLocal:async()=>({gardens:[],folder:'Documents / Trellis / Local Garden Projects'}),cities:async()=>({cities:[city,{...city,cityId:'seattle',name:'Seattle',region:'Washington',country:'United States'}]}),getReferenceCity:async()=>({city}),setReferenceCity:async()=>({city})}; // NEW
        window.trellisGardenCommunities={onStatus(){},list:async()=>({communities:[{id:'community',name:'Neighborhood gardens',canAdminister:true,homeCity:city,homeLocation:{kind:'city',cityId:city.cityId,name:city.name,region:city.region,country:city.country},description:'Our shared neighborhood growing spaces.',gardens:[{...joined,joined:true},{diagramId:'discovery',name:'Riverside garden',description:'A garden you can request to join.',joined:false,people:people(['b','c'],['c']),distanceKm:12,moduleCities:[city]}],administrators:['alice']}]}),listRequests:async()=>({requests:[]})}; // NEW
        window.mxResources={get:key=>key}; const actions=new Map(); // NEW
        window.testUi={actions:{addAction(id,funct){const action={funct};actions.set(id,action);return action;},get:id=>actions.get(id)},menus:{get:()=>null},getCurrentFile:()=>null,showSplash(){},showDialog(panel){const container=document.createElement('div');container.className='geDialog';container.append(panel);document.body.append(container);this.dialog={container};},hideDialog(){this.dialog?.container.remove();},handleError(error){throw error;}}; // NEW
        void 0; // NEW
    `); // NEW
    await run(fs.readFileSync(path.join(project, 'drawio/src/main/webapp/js/trellis-project-location.js'), 'utf8') + ';void 0;'); // CHANGE
    await run(fs.readFileSync(path.join(project, 'drawio/src/main/webapp/js/trellis-popup.js'), 'utf8') + ';void 0;'); // NEW: standalone library controls use the production popup dependency.
    await run(fs.readFileSync(path.join(project, 'drawio/src/main/webapp/js/trellis-garden-home.js'), 'utf8') + ';void 0;'); // NEW
    const capture = async name => fs.writeFileSync(path.join(output, name), (await window.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
    /** Exercise creation fields against the real CSS cascade, layouts, and crop editor. */ // NEW
    await run(fs.readFileSync(path.join(project, 'drawio/src/main/webapp/js/trellis-content-policy.js'), 'utf8') + ';void 0;');
    await run(fs.readFileSync(path.join(project, 'drawio/src/main/webapp/js/trellis-splash.js'), 'utf8') + ';void 0;'); // NEW
    await run(`window.creationUi={...testUi,__trellisGardenHome:undefined};trellisGardenLibrary.list=async()=>({gardens:[{...shared,canRename:true}]});TrellisGardenHome.showProjects(creationUi);void 0;`); // NEW
    stage = 'library sections'; // NEW
    await run(`new Promise(resolve=>{const ready=()=>Object.values(creationUi.__trellisGardenHome.sectionLoads).every(load=>!load.loading)?resolve():setTimeout(ready,5);ready();})`); // NEW
    for (const width of [1100, 500]) for (const route of ['private', 'shared', 'community-create', 'community-admit']) { // NEW
        stage = route + ' at ' + width; window.setSize(width, 850); // NEW
        await run(`(()=>{ // NEW
            const state=creationUi.__trellisGardenHome,route=${JSON.stringify(route)};state.setProjectView(route.startsWith('community')?'communities':route); // NEW
            if(route==='community-admit')state.communitiesRows.querySelector('[data-quickstart-community-add]').click(); // NEW
            else state.creationButtons.find(button=>button.dataset.quickstartProjectKind===(route==='community-create'?'communities':'project')).click();
            window.imageCreationForm=route.startsWith('community')?state.actionPanel.querySelector('form'):state.creationForm; // NEW
            window.imageCreationField=imageCreationForm.querySelector('.trellis-project-image-field'); // NEW
            const garden=imageCreationForm.querySelector('[aria-label="Garden project"]');if(garden){garden.value='__new';garden.dispatchEvent(new Event('change'));} // NEW
            imageCreationForm.querySelector('input').value='Retained image draft'; // NEW
        })()`); // NEW
        for (const layout of ['cards', 'list']) { // NEW
            await run(`creationUi.__trellisGardenHome.layoutControls[${layout === 'cards' ? 0 : 1}].click();void 0;`); // CHANGE: style/geometry reads synchronously flush layout in a hidden window.
            const field = await run(`(()=>{const control=imageCreationField.querySelector('.trellis-avatar-control'),rect=control.getBoundingClientRect();return {visible:imageCreationField.getClientRects().length>0&&rect.width>0&&rect.height>0,optional:imageCreationField.textContent.includes('Project image (optional)'),retained:imageCreationForm.querySelector('input').value==='Retained image draft',fits:rect.width<=imageCreationForm.getBoundingClientRect().width+1};})()`); // NEW
            assert.deepEqual(field, { visible: true, optional: true, retained: true, fits: true }, route + ' in ' + layout + ' at ' + width); // NEW
        } // NEW
        if (route.startsWith('community')) { // NEW
            const conditional = await run(`(()=>{const garden=imageCreationForm.querySelector('[aria-label="Garden project"]'),existing=[...garden.options].find(option=>option.value&&option.value!=='__new');garden.value=existing.value;garden.dispatchEvent(new Event('change'));const hidden=imageCreationField.getClientRects().length===0;garden.value='__new';garden.dispatchEvent(new Event('change'));return hidden&&imageCreationField.getClientRects().length>0;})()`); // NEW
            assert.equal(conditional, true, 'existing-garden selection hides the creation picker'); // NEW
        } // NEW
        if (width === 1100 && route === 'private') { // NEW
            const jpeg = require('./project-images.cjs').progressive.toString('base64');
            await run(`window.electron={request(input,done){
                if(input.action==='getPicturesFolder')done('Pictures');
                if(input.action==='showOpenDialog')done(['Pictures/garden.JPE']);
                if(input.action==='readPhoto')done('data:image/jpeg;base64,${jpeg}');
            }};
            imageCreationField.querySelector('.trellis-avatar-control').click();`);
            stage = 'optional crop decode'; // NEW
            const waitForCrop = () => run(`new Promise((resolve, reject) => {
                const control = imageCreationField.querySelector('.trellis-avatar-control');
                const check = () => {
                    if (control.trellisAvatarError.textContent) reject(Error(control.trellisAvatarError.textContent));
                    else if (control.trellisAvatarEdit?.image) resolve(control.trellisAvatarEdit.image.naturalWidth);
                    else setTimeout(check, 5);
                };
                check();
            })`);
            assert.equal(await waitForCrop(), 8);
            await run(`imageCreationForm.querySelector('[data-avatar-action=save]').click();creationUi.__trellisGardenHome.layoutControls[0].click();creationUi.__trellisGardenHome.layoutControls[1].click();void 0;`); // CHANGE: finish the crop before a layout transition can hide its owner.
            assert.equal(await run(`!!imageCreationField.querySelector('.trellis-avatar-image')&&!imageCreationForm.querySelector('.trellis-avatar-editor')`), true, 'a crop can be saved after layout changes'); // NEW
            await run("imageCreationField.querySelector('.trellis-avatar-edit').click()");
            assert.equal(await waitForCrop(), 8, 'editing reopens the progressive JPEG source');
            await run("imageCreationForm.querySelector('[data-avatar-action=cancel]').click()");
            await run('delete window.electron;void 0;'); // NEW
        } // NEW
        if (width === 500 && route === 'community-create') { await run(`imageCreationField.scrollIntoView({block:'nearest'});void 0;`); await capture('community-optional-image-list.png'); } // NEW
        await run(`[...imageCreationForm.querySelectorAll('button')].find(button=>button.textContent==='Cancel').click();void 0;`); // NEW
    } // NEW
    await run(`creationUi.hideDialog();TrellisGardenHome.showProjects(creationUi);void 0;`); // NEW
    assert.equal(await run(`creationUi.__trellisGardenHome.projectsRoot.dataset.projectLayout`), 'list'); // NEW
    stage = 'photo frame rendering'; // NEW
    stage = 'in-place project image rendering'; await require('./in-place-images-electron.cjs')(window, output); // CHANGE
    stage = 'photo frame rendering'; // CHANGE
    await require('./photo-frame-assertions.cjs')(window, output); // NEW: exercise the shared frames with production controls, themes and image sources.
    console.log('CREATION_IMAGE_RENDER_OK', output); // NEW
    clearTimeout(deadline); window.destroy(); app.exit(0); // NEW
}).catch(error => { console.error(stage, error); clearTimeout(deadline); app.exit(1); });

// CHANGE: isolated renderers load the production preference dependency before shared surfaces.
