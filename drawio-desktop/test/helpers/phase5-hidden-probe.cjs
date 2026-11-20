/** Verify that a later production show request cannot expose a qualification window. */ // NEW
require('./phase5-hidden-windows.cjs'); // NEW
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'); // CHANGE
const profile=path.resolve(process.env.TRELLIS_PHASE5_PROBE_PROFILE);assert.equal(path.dirname(profile),os.tmpdir());assert.ok(path.basename(profile).startsWith('trellis-phase5-hidden-'));for(const name of ['appData','userData','sessionData']){const directory=path.join(profile,name);fs.mkdirSync(directory,{recursive:true});app.setPath(name,directory);} // NEW
app.disableHardwareAcceleration();app.commandLine.appendSwitch('in-process-gpu');app.commandLine.appendSwitch('no-sandbox');app.on('window-all-closed',()=>{}); // CHANGE: keep the probe alive between independently destroyed windows.
/** Exercise the production ESM constructor shape, including otherwise-visible defaults. */ // NEW
async function run(){ // NEW
 const main=path.join(profile,'main');fs.mkdirSync(main);fs.writeFileSync(path.join(main,'package.json'),JSON.stringify({type:'module'})); // NEW
 const filename=path.join(main,'electron.js');fs.writeFileSync(filename,'import {BrowserWindow} from "electron"; export function createWindow(options={}) { let mainWindow = new BrowserWindow(options); return mainWindow; }'); // NEW
 const {createWindow}=await import(require('node:url').pathToFileURL(filename).href); // NEW
 const commonjs=path.join(main,'electron-dependency.cjs');fs.writeFileSync(commonjs,'module.exports=require("electron").app;');const dependency=await import(require('node:url').pathToFileURL(commonjs).href);assert.equal(dependency.default,app); // NEW: imported CommonJS dependencies retain the real Electron built-in.
 for(const options of [{},{show:true}]){const win=createWindow(options);assert.equal(win.isVisible(),false);win.show();win.showInactive();assert.equal(win.isVisible(),false);assert.equal(win.webContents.isOffscreen(),true);win.webContents.setBackgroundThrottling(false);await win.loadURL('data:text/html,<p>Hidden Phase 5 probe</p>');await require('./phase5-hidden-windows.cjs').focusOffscreen(win);assert.equal(win.isVisible(),false);const state=await win.webContents.executeJavaScript('({visible:document.visibilityState,focused:document.hasFocus()})');assert.equal(state.visible,'visible');assert.equal(state.focused,true);win.destroy();} // CHANGE: require actual offscreen page visibility and renderer focus without exposing a native window.
 const direct=new BrowserWindow({show:false});direct.show();assert.equal(direct.isVisible(),false);direct.destroy();console.log('PHASE5_HIDDEN:passed');app.quit(); // NEW
} // NEW
app.whenReady().then(run).catch(error=>{console.error(error);app.exit(1);}); // CHANGE
