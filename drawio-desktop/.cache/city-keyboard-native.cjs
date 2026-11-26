const {app,BrowserWindow}=require('electron'); // CHANGE
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'); // CHANGE
const root=path.resolve(__dirname,'../drawio/src/main/webapp'); // CHANGE
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'trellis-city-key-'))); app.disableHardwareAcceleration(); app.commandLine.appendSwitch('in-process-gpu'); // CHANGE
app.whenReady().then(async()=>{ // CHANGE
 const win=new BrowserWindow({show:false,webPreferences:{sandbox:false,backgroundThrottling:false}}); // CHANGE
 const run=code=>win.webContents.executeJavaScript(code); // CHANGE
 try { // CHANGE
  await win.loadURL('data:text/html,<html><body></body></html>'); // CHANGE
  await run(fs.readFileSync(path.join(root,'js/trellis-garden-home.js'),'utf8')+'\n;void 0;'); // CHANGE
  await run(`window.events=[];for(const type of ['keydown','keypress','keyup','click'])document.addEventListener(type,e=>events.push({type,key:e.key,tag:e.target.tagName,text:e.target.textContent?.slice(0,30)}),true);window.field=TrellisGardenHome.homeCityField({},null,{loadCities:async()=>({cities:[{cityId:'1',name:'Buenos Aires',country:'Argentina',region:'Buenos Aires'}]})});document.body.append(field.wrap);void 0;`); // CHANGE
  win.webContents.focus(); // CHANGE
  await run('new Promise(r=>setTimeout(r,50))'); // CHANGE
  for(const char of [false,true]) { // CHANGE
   await run(`field.wrap.querySelector('details').open=true;var search=field.wrap.querySelector('input');search.value='Buenos';search.dispatchEvent(new Event('input'));search.focus();events=[];void 0;`); // CHANGE
   for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode:'Down'}); // CHANGE
   await run('new Promise(r=>setTimeout(r,50))'); // CHANGE
   win.webContents.sendInputEvent({type:'keyDown',keyCode:'Enter'}); // CHANGE
   if(char)win.webContents.sendInputEvent({type:'char',keyCode:'\r'}); // CHANGE
   win.webContents.sendInputEvent({type:'keyUp',keyCode:'Enter'}); // CHANGE
   await run('new Promise(r=>setTimeout(r,50))'); // CHANGE
   console.log(JSON.stringify({char,...await run(`({open:field.wrap.querySelector('details').open,active:document.activeElement.tagName,events})`)})); // CHANGE
  } // CHANGE
 } catch(e){console.error(e);process.exitCode=1;}finally{win.destroy();app.exit(process.exitCode||0);} // CHANGE
}); // CHANGE
