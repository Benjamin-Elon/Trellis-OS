/** Observe only child handles spawned by this isolated Electron fixture; never stop a process. */ // NEW
const fs=require('node:fs'),path=require('node:path'),childProcess=require('node:child_process'),{syncBuiltinESMExports}=require('node:module'); // NEW
module.exports=function trackOwnedDaemons({app,directory}){ // NEW
 const original=childProcess.spawn,rows=[],startedAt=new Date().toISOString();let finished=false; // NEW
 const persist=(name,value)=>{fs.mkdirSync(directory,{recursive:true});fs.writeFileSync(path.join(directory,name),JSON.stringify(value,null,2),{flag:'wx'});}; // NEW
 persist('daemon-tracker-start.json',{parentPid:process.pid,startedAt,executionContext:process.env.TRELLIS_PHASE5_EXECUTION_CONTEXT||'restricted-tool',noSandboxSwitch:app.commandLine.hasSwitch('no-sandbox'),scope:'Only Syncthing child handles returned by this fixture spawn; credentials and arguments omitted'}); // CHANGE
 childProcess.spawn=function(...args){ // NEW
  const child=original(...args),executable=path.basename(String(args[0])).toLowerCase(); // NEW
  if(!/^syncthing(?:\.exe)?$/.test(executable))return child; // NEW
  const row={ordinal:rows.length+1,pid:child.pid,parentPid:process.pid,executable,kind:Array.isArray(args[1])&&args[1].includes('serve')?'daemon':'owned Syncthing command',startedAt:new Date().toISOString()};rows.push(row);persist(row.ordinal+'-daemon-start.json',row); // NEW
  child.once('exit',(code,signal)=>{Object.assign(row,{code,signal,exitedAt:new Date().toISOString(),normal:code===0&&!signal});persist(row.ordinal+'-daemon-exit.json',row);});return child; // NEW
 };syncBuiltinESMExports(); // NEW: production services importing named spawn retain the same observed native handles.
 const finish=code=>{if(finished)return;finished=true;persist('daemon-tracker-exit.json',{parentPid:process.pid,code,startedAt,completedAt:new Date().toISOString(),rows,allExitedNormally:rows.every(row=>row.normal===true)});}; // NEW
 app.once('quit',(_event,code)=>finish(code));process.once('exit',finish); // NEW
}; // NEW
