/** Test-only loader sets initial production visibility; the guard also blocks later show calls. */ // CHANGE
const electron=require('electron'); // NEW
/** Chromium emulates an active offscreen page; native visibility and OS focus remain unchanged. */ // NEW
async function focusOffscreen(window){ // NEW
 if(window.isVisible()||!window.webContents.isOffscreen())throw new Error('Focused Phase 5 frames require a hidden offscreen window'); // NEW
 const protocol=window.webContents.debugger;if(!protocol.isAttached())protocol.attach('1.3');await protocol.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});window.webContents.focus(); // NEW
 if(window.isVisible())throw new Error('Offscreen focus exposed a native window');console.log('PHASE5_OFFSCREEN_FOCUS: Chromium focus/visibility emulation; no OS foreground window'); // NEW
} // NEW
module.exports={focusOffscreen}; // NEW
if(electron.BrowserWindow){ // NEW
 electron.app.disableHardwareAcceleration();electron.app.commandLine.appendSwitch('in-process-gpu'); // NEW: use the established software/offscreen fixture without a visible GPU window or host-driver dependency.
 const {registerHooks}=require('node:module'); // NEW
 if(typeof registerHooks!=='function')throw new Error('Phase 5 hidden startup requires synchronous module hooks'); // NEW
 const fs=require('node:fs'),path=require('node:path'),{fileURLToPath,pathToFileURL}=require('node:url'),crypto=require('node:crypto'),origins=new Map(),entries=new Map(); // NEW
 const runtimeDirectory=path.resolve(__dirname,'../../.test-artifacts/exchange-completion/phase5/hidden-runtime',process.pid+'-'+crypto.randomUUID()); // NEW: PID reuse cannot overwrite earlier failed or superseded evidence.
 require('./phase5-owned-daemons.cjs')({app:electron.app,directory:runtimeDirectory}); // CHANGE
 const digest=source=>crypto.createHash('sha256').update(source).digest('hex'); // NEW
 registerHooks({resolve(specifier,context,nextResolve){ // CHANGE: no load hook; CommonJS retains Electron's native loader.
  const resolved=nextResolve(specifier,origins.has(context.parentURL)?{...context,parentURL:origins.get(context.parentURL)}:context),url=resolved.url; // NEW
  if(!url.startsWith('file:')||!url.endsWith('/main/electron.js'))return resolved;if(entries.has(url))return {...resolved,url:entries.get(url),format:'module',shortCircuit:true}; // NEW
  const filename=fileURLToPath(url),source=fs.readFileSync(filename,'utf8'),needle='let mainWindow = new BrowserWindow(options)'; // CHANGE
  if(source.split(needle).length!==2)throw new Error('Phase 5 production window constructor changed; review hidden setup'); // NEW
  const offscreen=true; // CHANGE: startup and recovery also depend on a live animation-frame clock from initial construction.
  const patched=source.replace(needle,'let mainWindow = new BrowserWindow({...options,show:false,webPreferences:{...options.webPreferences,backgroundThrottling:false,offscreen:'+offscreen+'}})').replace('const __dirname = path.dirname(url.fileURLToPath(import.meta.url));','const __dirname = '+JSON.stringify(path.dirname(filename))+';'); // CHANGE
  const directory=runtimeDirectory;fs.mkdirSync(directory,{recursive:true});const staged=path.join(directory,digest(url)+'.mjs'),stagedUrl=pathToFileURL(staged).href;fs.writeFileSync(staged,patched,{flag:'wx'}); // CHANGE
  const record={url,staged,originalSha256:digest(source),stagedSha256:digest(patched),show:false,offscreen,dependencyResolution:'original parent URL; default Electron CommonJS loader'};fs.writeFileSync(staged+'.json',JSON.stringify(record,null,2));console.log('PHASE5_HIDDEN_CONSTRUCTOR:',JSON.stringify(record)); // NEW
  origins.set(stagedUrl,url);entries.set(url,stagedUrl);return {...resolved,url:stagedUrl,format:'module',shortCircuit:true}; // NEW
 }}); // CHANGE: retain the exact staged entry and transformation hashes; original production files remain untouched.
 const NativeWindow=electron.BrowserWindow; // NEW
 for(const method of ['show','showInactive'])NativeWindow.prototype[method]=function(){this.hide();}; // NEW
 electron.app.on('browser-window-created',(_event,window)=>{if(window.isVisible())throw new Error('Phase 5 test window became visible');window.on('show',()=>{throw new Error('Phase 5 test window became visible');});if(window.webContents.isOffscreen())window.__phase5FocusReady=focusOffscreen(window).catch(error=>{console.error('PHASE5_OFFSCREEN_FOCUS_FAILED:',error.message);throw error;});}); // CHANGE: foreground-gated production editor work uses actual Chromium focus without activating an OS window.
 console.log('PHASE5_HIDDEN_WINDOWS: hidden initial production constructor; suppressed show/showInactive; timing fixtures select offscreen rendering'); // CHANGE
} // NEW
