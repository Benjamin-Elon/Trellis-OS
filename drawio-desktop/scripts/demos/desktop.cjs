// All visible UI belongs to the desktop application's own BrowserWindow.
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL, fileURLToPath} = require('node:url');
const assert = require('node:assert/strict');
const {app, dialog} = require('electron');
const desktop = path.resolve(__dirname, '../..');
const web = path.join(desktop,'drawio/src/main/webapp');
const {createFixtureQuit} = require('../../test/helpers/electron-shutdown.cjs');
const {captureHiddenFrame} = require('../../test/helpers/renderer-observation.cjs');
const {fullImage} = require('../../test/helpers/project-images.cjs');
const quit = createFixtureQuit(app,dialog);
const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));
const entry = path.join(desktop,'src/main/trellis-main.js');
const root = path.resolve(desktop, '../mystery-lawns-website/work/demos');

async function open() {
  const profile = process.env.TRELLIS_PREVIEW_PROFILE;
  assert(profile && app.getPath('userData')===profile && app.getPath('sessionData')===profile,'Use run-electron-preview.cjs');
  fs.mkdirSync(root, {recursive:true});
  // electron.js pins the legacy user folder relative to appData.
  for (const key of ['appData']) {
    const folder=path.join(profile,key);
    fs.mkdirSync(folder,{recursive:true});
    app.setPath(key,folder);
  }
  // Trellis cannot open documents beneath its application directory.
  const documents=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'willow-docs-'));
  app.setPath('documents',documents);
  app.once('quit',()=>{if(path.dirname(documents)===require('node:os').tmpdir() && path.basename(documents).startsWith('willow-docs-'))fs.rmSync(documents,{recursive:true,force:true});});
  require('../../src/main/trellis-asset-scheme.cjs');
  app.setAppPath(desktop);
  // A temporary identity must never change the machine's login items.
  let startup = {openAtLogin:false};
  app.setLoginItemSettings = s=>{startup=s;};
  app.getLoginItemSettings = ()=>({...startup});
  process.argv.splice(2);
  delete process.env.DRAWIO_ENV;
  let win, wc;
  app.on('browser-window-created',(_,created)=>{
    created.hide();
    if(win) return;
    win=created;
    wc=win.webContents;
    wc.setBackgroundThrottling(false);
    wc.on('console-message',(_e,d,m)=>{if((d.level||d)==='error'||d===3) console.warn('Renderer:',(d.message||m||'').slice(0,340));});
  });
  await app.whenReady();
  const community=await require('./oakwood.cjs').prepare(desktop);
  await import(pathToFileURL(entry));
  community.ready();
  for(const key of ['userData','sessionData','appData']) {
    const rel=path.relative(profile,app.getPath(key));
    assert(!rel.startsWith('..')&&!path.isAbsolute(rel),'Unisolated '+key);
  }
  const run = async source => wc.executeJavaScript(source);
  const wait = async (expression,label,limit=60000)=>{
    const start=Date.now();
    while(Date.now()-start<limit){
      if(wc&&!wc.isLoadingMainFrame()&&await run(expression))return;
      await delay(120);
    }
    throw Error('Timeout waiting for '+(label||expression)+' '+await run('document.body.innerText.slice(-450)'));
  };
  await wait('!!window.Draw?.loadPlugin && !!window.TrellisIdentityGate && !!window.trellisIdentity','desktop entry');
  const url = new URL(wc.getURL()), prefs=wc.getLastWebPreferences();
  assert.equal(path.resolve(fileURLToPath(url)),path.join(web,'index.html'));
  assert.equal(url.searchParams.get('dev'),'0');
  assert.equal(url.searchParams.get('test'),'0');
  assert.equal(prefs.contextIsolation,true);
  assert(!prefs.nodeIntegration && prefs.webSecurity!==false);
  assert(await run("!!window.trellisIdentity && !!window.trellisGardenLibrary && !!window.trellisExchange && !window.require"));
  win.setContentSize(1920,1080);
  const frame=()=>captureHiddenFrame(wc);
  const shot=async(name)=>{
    await delay(450);
    const image=await frame();
    fs.writeFileSync(path.join(root,name+'.png'),image.toPNG());
    return image.getSize();
  };
  const ctx={app,win,wc,frame,shot,run,wait,delay,root,desktop,web,entry,community,quit,profile};
  await run('Draw.loadPlugin(ui=>{window.willowUI=ui;});void 0');
  await wait("!![...document.querySelectorAll('.trellis-identity-gate-actions button')].find(b=>b.textContent==='Create identity'&&!b.disabled)",'identity gate');
  await wait(`(()=>{const button=name=>[...document.querySelectorAll('.trellis-identity-gate button')].find(b=>b.textContent===name&&!b.disabled);
    if(!button('Back to log in')) button('Create identity')?.click();
    return !!button('Back to log in');
  })()`,'onboarding');
  await run('('+onboard+')()');
  console.log('Profile created');
  await wait('!!window.willowUI','editor instance');
  await run('TrellisIdentityGate.ensure(willowUI)');
  await wait('!!window.willowUI && TrellisIdentityGate.isReady(willowUI) && !willowUI.openingFile','editor ready');
  await run('willowUI.hideDialog();void 0');
  console.log('Authenticated desktop');
  await run('('+project+')('+JSON.stringify(fullImage)+')');
  await wait("!!willowUI.dialog?.container.querySelector('[data-trellis-quickstart=settings-save]')",'garden setup');
  await wait('!!Trellis.users.getCurrentUser()?.portableIdentityId && Trellis.sharing.getStatus()?.editingAvailability?.available !== false','editor access');
  console.log('Garden setup');
  await run('('+setup+')()');
  await run('willowOpened');
  await wait("!willowUI.getCurrentFile()?.__trellisStarterSetup && !!willowUI.editor.graph.__trellisGeographic.active()",'saved garden');
  await run("willowUI.editor.graph.__trellisQuickstart.close(); if(willowUI.isFormatPanelVisible())willowUI.toggleFormatPanel();void 0");
  wc.setZoomFactor(1.35);
  return ctx;
}
async function onboard(){
  const {cities}=await trellisGardenLibrary.cities();
  const home=cities.find(c=>/Albany/.test(c.name))||cities[0];
  const username='Rowan Ellis';
  const created=await trellisIdentity.create({username,password:crypto.randomUUID(),keepLoggedIn:true,homeCityId:home.cityId,
    license:{version:'3',termsVersion:'3',declaration:'ordinary',name:username,signature:username,email:'rowan@example.test',oathCompletedAt:new Date().toISOString()}});
  await trellisIdentity.saveProfile({...created.session,profile:{displayName:username}});
  [...document.querySelectorAll('.trellis-identity-gate button')].find(b=>b.textContent==='Back to log in').click();
}
async function project(cover) {
  const project=await trellisGardenLibrary.create({fullImage:cover,name:'Willow Bend Garden'});
  window.willowOpened=TrellisGardenHome.openPath(willowUI,project.path,{starterPending:true});
}
function setup() {
 const panel=willowUI.dialog.container;
 panel.querySelector('.trellis-location-modes button:first-child').click();
 const s=panel.querySelector('.trellis-city-popup input');
 s.value='Albany';s.dispatchEvent(new Event('input'));
 panel.querySelector('.trellis-city-tree button').click();
 panel.querySelector('[data-setup-next]').click();
 for (const [key,value] of Object.entries({name:'Willow Bend Garden',units:'metric','bed-width':'1.2','bed-length':'2.4'})){
   const field=panel.querySelector('[data-trellis-quickstart=settings-'+key+']');
   field.value=value;for(const ev of ['input','change'])field.dispatchEvent(new Event(ev,{bubbles:true}));
 }
 panel.querySelector('[data-setup-next]').click();
 panel.querySelector('[data-trellis-quickstart=settings-save]').click();
}
module.exports={open,quit};
