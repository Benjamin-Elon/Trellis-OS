/** Only gardens in the authenticated saved document can authorize regional downloads. */
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {hasCanvasAccess} from './trellis-share-protocol.js';
import {mapStorage,tileKey} from './trellis-map-storage.js';
import {vectorSource} from './trellis-map-providers.js';
import {imagerySession} from './trellis-imagery.js';
import {mapNetwork} from './trellis-map-network.js';
import '../../drawio/src/main/webapp/js/trellis-spatial.js';

const hash=s=>createHash('sha256').update(s).digest('hex');
const WEEK=7*86400000, S=globalThis.TrellisSpatial;
const cached=/^[a-f0-9]{64}\.(png|pbf)$/;
const kinds=['streets','aerial'];
const costs=['offline','metered','unmetered','unknown'];
const defaults={aerial:true,streets:true,paused:false,override:false,streetsRadius:0,aerialRadius:0};
const cacheName=(xyz,kind)=>tileKey(xyz).replace(/\.png$/,kind==='streets'?'.pbf':'.png');

export function mapAccess(state,identity,managed=false) {
    const {cells,store}=state;
    const members=store.users.filter(u=>u.portableIdentityId===identity && !u.disabled && !u.pending);
    const projectId=cells.find(c=>c.node.hasAttribute('trellis_users_diagram_id'))?.node.getAttribute('trellis_users_diagram_id') ||
        cells.find(c=>c.parentId==='0' && c.node.hasAttribute('trellis_history_id'))?.node.getAttribute('trellis_history_id');
    if(!projectId) throw Error('Save this project with its Trellis identity first.');
    if((managed || store.usersEnabled) && (members.length!==1 || !hasCanvasAccess(state,members[0].id)))
        throw Object.assign(Error('Active project membership required.'),{revoked:true,projectId});
    const gardens=[];
    let unlocated=0;
    for(const cell of cells) {
        const {node}=cell;
        if(!S.garden(node) || ((managed || store.usersEnabled) &&
            !hasCanvasAccess(state,members[0].id,Date.now(),[cell]))) continue;
        const a=S.anchor(node.getAttribute(S.key)), geometry=node.getElementsByTagName('mxGeometry')[0];
        const collapsed=geometry?.parentNode?.getAttribute('collapsed')==='1';
        const alternateBounds=collapsed && Array.from(geometry.getElementsByTagName('mxRectangle'))
            .find(rect=>rect.getAttribute('as')==='alternateBounds');
        const dimensions=rect=>({width:Number(rect?.getAttribute('width')),height:Number(rect?.getAttribute('height'))});
        const {width,height}=S.gardenBounds({collapsed,geometry:{...dimensions(geometry),
            alternateBounds:alternateBounds && dimensions(alternateBounds)}});
        if(!a || !Number.isFinite(width+height) || Math.min(width,height)<=0) {unlocated++;continue;}
        gardens.push({a,cell:{geometry:{width,height}}});
    }
    return {projectId,gardens,unlocated,revision:hash(JSON.stringify([gardens,unlocated]))};
}

function preferences(previous,input) {
    const prefs={...previous};
    for(const key of ['streets','aerial','override','paused'])
        if(typeof input[key]==='boolean') prefs[key]=input[key];
    for(const kind of kinds) {
        const key=kind+'Radius';
        if(input[key]===undefined) continue;
        if(!S.radii[kind].includes(input[key])) throw Error('Unsupported map radius.');
        prefs[key]=input[key];
    }
    return prefs;
}

// Distance from the garden to the nearest tile edge, in local Mercator metres.
function distance(a,[z,i,j]) {
    const n=2**z, lat=a.lat*Math.PI/180, dx=Math.abs((a.lng+180)/360*n-i-.5);
    const dy=Math.abs((1-Math.asinh(Math.tan(lat))/Math.PI)/2*n-j-.5);
    return Math.hypot(Math.max(0,Math.min(dx,n-dx)-.5),Math.max(0,dy-.5))*40075016.686*Math.cos(lat)/n;
}
function plan(access,prefs) {
    const layers={streets:new Map(),aerial:new Map(),satellite:new Map()};
    let skipped=0;
    for(const garden of access.gardens) {
        let cover;
        try {cover=S.regional(garden,prefs);} catch {skipped++;continue;}
        const zoom=cover.aerial.at(-1)?.[0];
        const native=Math.max(11,Math.ceil(Math.log2(40075016.686*Math.cos(garden.a.lat*Math.PI/180)/2560)));
        for(const kind of kinds) for(const xyz of cover[kind]) {
            if(kind==='aerial' && xyz[0]===native) {
                const name=hash('sentinel/'+xyz.join('/'))+'.png';
                layers.satellite.set(name,{xyz,name,garden,zoom});
            }
            const name=cacheName(xyz,kind), d=distance(garden.a,xyz);
            const prior=layers[kind].get(name);
            if(!prior || d<prior.distance) layers[kind].set(name,{xyz,name,distance:d,garden,zoom});
        }
    }
    return {layers,skipped};
}
const overlaps=S.overlaps;
function prioritized(layer,priority) {
    const rank=({garden:{a}})=>priority?.size && priority.has([a.lat,a.lng].join('/'))?1:0;
    return [...layer.values()].sort((a,b)=>rank(b)-rank(a) || a.distance-b.distance || b.xyz[0]-a.xyz[0]);
}
function summary(coverage,prefs,files,progress={},index={}) {
    const layers={};
    for(const kind of kinds) {
        let bytes=0,complete=0,empty=0,total=0;
        for(const name of coverage.layers[kind].keys()) {
            const saved=files.get(name);
            if(kind==='aerial' && !saved?.size && index[name]?.missing && Date.now()-index[name].checked<WEEK) continue;
            total++;
            if(!saved) continue;
            if(saved.size) {complete++;bytes+=saved.size;}
            else if(kind==='streets' && Date.now()-saved.mtimeMs<WEEK) empty++;
        }
        if(kind==='aerial') for(const name of coverage.layers.satellite.keys()) {
            const saved=files.get(name);
            if(saved?.size) {total++;complete++;bytes+=saved.size;}
            else if(index[name]?.missing) {total++;empty++;}
        }
        const remaining=total-complete-empty;
        const sample=progress[kind];
        const mean=complete ? bytes/complete : sample?.complete ? sample.bytes/sample.complete : null;
        layers[kind]={total,complete,empty,remaining,bytes,
            estimate:!prefs[kind] || !remaining ? 0 : mean===null ? null : Math.round(mean*remaining),
            state:!prefs[kind]?'disabled':total && !remaining?(complete?'complete':'unavailable'):'waiting'};
    }
    return {layers,skipped:coverage.skipped};
}
async function atomic(file,data,valid) {
    const tmp=file+'.'+randomUUID()+'.part';
    try {await fs.writeFile(tmp,data);if(valid()) await fs.rename(tmp,file);}
    finally {await fs.rm(tmp,{force:true});}
}
async function inventory(dir,layers,prune=true) {
    const files=new Map();
    const names=(await fs.readdir(dir).catch(()=>[])).filter(name=>cached.test(name));
    for(let i=0;i<names.length;i+=16) {
        await Promise.all(names.slice(i,i+16).map(async name=>{
            const file=path.join(dir,name);
            if(!layers?.streets.has(name) && !layers?.aerial.has(name) && !layers?.satellite.has(name)) {
                if(prune) await fs.rm(file,{force:true});
            } else {
                const info=await fs.stat(file).catch(()=>null);
                if(info) files.set(name,info);
            }
        }));
    }
    return files;
}

export function createMapManager({online=()=>true,networkCost=mapNetwork(online,null),fetchMap=fetch,
    diagnostic=()=>{},notify=()=>{},statfs=fs.statfs,
    aerial,imagery=imagerySession,streets=signal=>vectorSource(signal,Date.now(),fetchMap)}={}) {
    const jobs=new Map(), locks=new Map();
    // An explicitly supplied single source must never contact a public fallback.
    function singleSource(signal) {
        const sources=new Map();
        return {close(){},async resolve({garden,xyz,zoom},base) {
            if(base) return {providers:[],errors:[]};
            if(!sources.has(garden)) sources.set(garden,await aerial(garden.a,signal,zoom));
            const source=sources.get(garden);
            if(!source || xyz[0]>source.max) return {providers:[],errors:[]};
            return {bytes:await source.tile(xyz),providers:[{id:source.id,credit:source.credit}],errors:[]};
        }};
    }
    // Only the new-project path seeds expanded coverage. No preferences means legacy garden coverage.
    async function initialize(base,identity,projectId) {
        const dir=path.join(base,hash(identity),hash(projectId));
        await fs.mkdir(dir,{recursive:true});
        await fs.writeFile(path.join(dir,'preferences.json'),JSON.stringify({...defaults,streetsRadius:10000,aerialRadius:500}),{flag:'wx'});
    }
    function stop(job,reason='project closed') {
        if(job.run) {
            diagnostic('interrupted',reason);
            job.run.controller.abort();
            job.run=null;
        }
        clearTimeout(job.timer);clearInterval(job.check);
    }
    async function revoke(base,identity,projectId) {
        const dir=path.join(base,hash(identity),hash(projectId));
        const job=jobs.get(dir);
        if(job) stop(job,'access revoked');
        jobs.delete(dir);
        notify(identity,projectId);
        await inventory(dir);
        for(const file of ['credits.json','preferences.json','imagery.json']) await fs.rm(path.join(dir,file),{force:true});
    }
    // A bounded journal lets each window advance independently, including after a missed poll.
    function changed(job,kind,xyz) {
        job.changes.push({version:++job.version,kind,xyz});
        if(job.changes.length>512) job.changes.shift();
        notify(job.identity,job.access.projectId);
    }
    function snapshot(job,{since,epoch}) {
        const incremental=epoch===job.epoch && Number.isSafeInteger(since) &&
            since>=job.version-job.changes.length && since<=job.version;
        const sources=new Map();
        for(const [name,entry] of Object.entries(job.index)) if(job.files.get(name)?.size)
            for(const provider of entry.providers||[]) sources.set(provider.credit,provider);
        const credits=[...new Set([...job.credits,...sources.keys()])];
        return {prefs:job.prefs,network:job.network,status:job.status,active:!!job.run,mode:job.run?.mode??null,
            epoch:job.epoch,version:job.version,checking:!!job.probe,
            changes:incremental?job.changes.slice(job.changes.length-(job.version-since)):null,
            credits,imagery:[...sources.values()],unlocated:job.access.unlocated,
            ...job.progress};
    }
    function failure(kind,error) {
        const provider=kind==='streets'?'Protomaps':'Imagery provider';
        const cause=String(error?.message);
        if(/BLOCKED|blocked|ERR_ACCESS_DENIED/i.test(cause))
            return provider+' requests were blocked. Check network restrictions.';
        if(/CERT_|certificate/i.test(cause)) return provider+' certificate verification failed. Check the system clock and network.';
        if(/timeout|TIMED_OUT|NAME_NOT_RESOLVED|ERR_CONNECTION/i.test(cause))
            return 'Could not reach '+provider+'. Check the connection.';
        return provider+' could not supply map data. Try again later.';
    }
    function pause(job,message,networkBlocked=false) {
        job.networkBlocked=networkBlocked;
        job.status=message;
        for(const layer of Object.values(job.progress.layers))
            if(['waiting','downloading'].includes(layer.state)) layer.state='paused';
    }
    function restriction(network,prefs,once) {
        if(network==='offline') return 'Paused · You’re offline.';
        if(network==='metered') return 'Paused · Trellis treats this connection as metered.';
        if(network==='unknown' && !prefs.override && !once) return 'Paused · Trellis can’t tell if this connection is metered.';
    }
    function retryNetwork(job,ctx) {
        if(!job.library && !job.prefs.paused && (job.prefs.streets || job.prefs.aerial) && job.access.gardens.length)
            job.timer=setTimeout(()=>request(ctx,'resume').catch(()=>{}),60000).unref();
    }
    function classify(job,network) {
        if(!job.started || job.network!==network) diagnostic('network',network);
        job.network=network;
        job.started=true;
    }
    // Recheck outside the configuration lock so a slow Windows probe cannot block Pause.
    // A connection notification can be just a bandwidth estimate. Only a restriction
    // ends the run. A one-time grant cannot be carried onto an unidentified network.
    function recheck(job,ctx,input) {
        const run=job.run;
        const changed=input.networkChanged===true;
        if(changed) run.once=false;
        if(costs.includes(input.network)) job.hint=input.network;
        const accept=network=>{
            if(job.run!==run || !job.current()) return false;
            classify(job,network);
            const reason=restriction(network,job.prefs,run.once);
            if(reason) {
                stop(job,network);
                pause(job,reason,true);
                retryNetwork(job,ctx);
            } else if(network==='unmetered') run.once=false;
            return true;
        };
        if(!online() || job.hint==='offline') return accept('offline');
        if(job.hint==='metered') return accept('metered');
        if(run.checking) {
            if(changed) run.checkAgain=true;
            return run.checking;
        }
        const check=async()=>{
            // One trailing check covers a burst without starving the tile queue.
            for(let attempt=0;attempt<2;attempt++) {
                run.checkAgain=false;
                let network=await networkCost(job.hint,changed || attempt>0);
                if(job.run!==run || !job.current()) return false;
                // A Windows lookup may time out under load. Hold new provider requests
                // until one independent probe confirms the loss of unmetered status.
                if(network==='unknown' && job.network==='unmetered' && !job.prefs.override) {
                    diagnostic('network','verifying unknown');
                    network=await networkCost(job.hint,true);
                }
                if(!accept(network)) return false;
                if(!run.checkAgain || job.run!==run) break;
            }
            return true;
        };
        run.checking=check().finally(()=>{run.checking=null;});
        return run.checking;
    }
    async function downloadImagery(job,signal,active,verify,run) {
        const {dir,index,files,coverage,prefs}=job;
        const {aerial:detail,satellite}=coverage.layers;
        const layer=job.progress.layers.aerial;
        const needed=new Set(), failed=new Set();
        const saveIndex=()=>atomic(path.join(dir,'imagery.json'),JSON.stringify(index),active);
        const check=async()=>{
            if(run.checking) await run.checking;
            await verify();
            const disk=await statfs(dir);
            if(disk.bavail*disk.bsize<260*1024*1024) throw Error('Paused · Low disk space.');
            if(run.checking) await run.checking;
            if(!active()) throw Error('Map session changed.');
        };
        let interrupted;
        const session=aerial?singleSource(signal):imagery(async(url,opts)=>{
            // Access and storage failures must stop the entire job, even when they
            // originate in a range request proxied through the satellite worker.
            if(interrupted) throw interrupted;
            try {await check();} catch(error) {interrupted=error;throw error;}
            return fetchMap(url,opts);
        },signal);
        layer.state='downloading';
        let dirty=0;
        async function resolve(item,base) {
            const {name}=item, old=index[name], saved=files.get(name)?.size;
            if(old && !old.retry && (old.missing || saved) && Date.now()-old.checked<WEEK) return old;
            const {bytes,providers,partial,errors}=await session.resolve(item,base);
            if(interrupted) throw interrupted;
            if(!active()) throw Error('Map session changed.');
            for(const id of errors) failed.add(id);
            const checked=Date.now(), retry=errors.length>0;
            const previous=old?.providers?.[0]?.id;
            // Keep a working image during outages, and never demote a cached NAIP tile.
            const oldDetail=old?.providers?.[0]?.resolution;
            const softer=previous==='oam' && providers[0]?.id==='oam' && Number(oldDetail)<Number(providers[0].resolution);
            if(saved && (!bytes?.length || softer || (previous==='naip' && providers[0]?.id!=='naip') ||
                (partial && !old?.partial && previous===providers[0]?.id))) {
                index[name]={...old,checked,retry};
            } else if(bytes?.length) {
                await check();
                await atomic(path.join(dir,name),bytes,active);
                if(!active()) throw Error('Map session changed.');
                files.set(name,{size:bytes.length,mtimeMs:checked});
                index[name]={providers,partial,checked,retry};
                changed(job,'aerial',item.xyz);
                if(!saved) layer.complete++;
                layer.bytes+=bytes.length-(saved||0);
            } else {
                index[name]={missing:true,checked,retry};
                if(base && !old?.missing) layer.empty++;
            }
            if(++dirty>=32 || bytes) {await saveIndex();dirty=0;}
            return index[name];
        }
        try {
            await check();
            const ordered=prioritized(detail,run.priority);
            for(const item of ordered) {
                if(!active()) return;
                const prior=index[item.name], pending=!files.get(item.name)?.size &&
                    !(prior?.missing && Date.now()-prior.checked<WEEK);
                const record=await resolve(item,false);
                if(pending) layer.remaining--;
                if(record.missing && pending) layer.total--;
                if(!record.missing && !pending && prior?.missing) layer.total++;
                // Resolve the native parent before moving away from this garden.
                if(record.missing || record.partial) {
                    for(const [key,entry] of satellite) {
                        if(needed.has(key) || !overlaps(item.xyz,entry.xyz)) continue;
                        needed.add(key);
                        const empty=index[key]?.missing, add=!files.get(key)?.size && !empty;
                        if(add) { layer.total++;layer.remaining++; }
                        if(!active()) return;
                        await resolve(entry,true);
                        if(add) layer.remaining--;
                        if(empty && !index[key].missing) layer.empty--;
                    }
                }
                layer.estimate=layer.complete?Math.round(layer.bytes*layer.remaining/layer.complete):null;
            }
            if(!active()) return;
            if(dirty) await saveIndex();
            Object.assign(layer,summary(coverage,prefs,files,{},index).layers.aerial);
            layer.state=layer.complete?'complete':failed.size?'failed':'unavailable';
            if(failed.size) layer.error='Imagery provider unavailable ('+
                [...failed].map(id=>({naip:'USDA NAIP',oam:'OpenAerialMap',sentinel:'Sentinel-2'})[id]).join(', ')+').';
            if(!layer.complete) layer.estimate=null;
        } finally {
            session.close();
        }
    }
    async function refresh(job,ctx,mode,once) {
        const {dir,prefs,access}=job, token=new AbortController();
        const run=job.run={controller:token,mode,once,priority:ctx.priority};
        diagnostic('started',mode);
        const active=()=>!token.signal.aborted && ctx.current() && jobs.get(dir)===job;
        const verify=async()=>{
            if(!active()) throw Error('Map session changed.');
            const current=await ctx.access();
            if(!active() || access.projectId!==current.projectId || access.revision!==current.revision)
                throw Object.assign(Error('Garden coverage changed.'),{changed:true});
            if(!online()) throw Error('Paused · You’re offline.');
        };
        let delay=86400000;
        const credits=new Set(job.credits);
        job.status='Checking regional maps…';
        async function downloadStreets() {
            const kind='streets';
            const layer=job.progress.layers[kind];
            const ordered=prioritized(job.coverage.layers[kind],run.priority);
            layer.state='downloading';
            let failures=0, missing=false, source;
            for(const {name,xyz} of ordered) {
                if(!active()) return;
                const saved=job.files.get(name);
                if(saved && Date.now()-saved.mtimeMs<WEEK) continue;
                await verify();
                const disk=await statfs(dir);
                if(disk.bavail*disk.bsize<260*1024*1024) throw Error('Paused · Low disk space.');
                if(run.checking) await run.checking;
                if(!active()) return;
                let bytes;
                try {
                    if(!source) {
                        source=await streets(token.signal);
                        if(!active()) return;
                        if(!source) {missing=true;break;}
                        credits.add(source.credit);
                        job.credits=[...credits];
                        await atomic(path.join(dir,'credits.json'),JSON.stringify(job.credits),active);
                        await verify();
                        if(run.checking) await run.checking;
                        if(!active()) return;
                    }
                    bytes=xyz[0]>source.max ? Buffer.alloc(0) : await source.tile(xyz);
                } catch(error) {
                    if(!active()) return;
                    if(error.revoked || error.changed || error.syscall==='write' || error.code==='ENOSPC' || !online()) throw error;
                    layer.error=failure(kind,error);
                    if(++failures>=5 || !source) break;
                    continue;
                }
                await verify();
                if(!bytes.length && saved?.size) continue;
                await atomic(path.join(dir,name),bytes,active);
                if(!active()) return;
                job.files.set(name,{size:bytes.length,mtimeMs:Date.now()});
                layer.bytes+=bytes.length-(saved?.size||0);
                if(!saved?.size) {
                    layer.remaining--;
                    if(bytes.length) layer.complete++; else layer.empty++;
                }
                layer.estimate=!layer.remaining ? 0 : layer.complete ? Math.round(layer.bytes/layer.complete*layer.remaining) : null;
                changed(job,kind,xyz);
            }
            layer.state=failures?'failed':missing || (!layer.complete && layer.empty)?'unavailable':'complete';
            if(layer.state==='unavailable') layer.estimate=null;
        }
        try {
            await Promise.all([
                prefs.streets && downloadStreets(),
                prefs.aerial && downloadImagery(job,token.signal,active,verify,run)
            ]);
            if(!active()) return;
            const states=kinds.map(k=>job.progress.layers[k].state);
            if(states.includes('failed') || job.progress.layers.aerial.error) {
                const problems=kinds.map(k=>job.progress.layers[k].error).filter(Boolean);
                job.status=problems.join(' ')+(prefs.paused || (job.network==='unknown' && !prefs.override)
                    ? ' Select Download now to retry.' : ' Retrying automatically.');
                delay=300000;
            }
            else if(states[1]==='unavailable') job.status='No downloadable imagery here. Bundled overview available.';
            else job.status='Regional maps checked. Download complete.';
            if(!states.includes('failed') && prefs.paused) job.status+=' Automatic downloads are paused.';
            diagnostic(states.includes('failed')?'failed':'completed',states.join('/'));
        } catch(error) {
            if(!active()) return;
            if(error.revoked) {await revoke(ctx.base,ctx.identity,access.projectId);return;}
            token.abort(); // Interrupt the sibling layer on a job-wide failure.
            const lowDisk=error.code==='ENOSPC' || error.message==='Paused · Low disk space.';
            diagnostic('interrupted',lowDisk?'low storage':!online()?'offline':error.changed?'coverage changed':'map update');
            pause(job,lowDisk?'Paused · Low disk space.':!online()?'Paused · You’re offline.':error.message,!lowDisk && !online());
            delay=60000;
        } finally {
            if(job.run===run) {
                clearInterval(job.check);
                job.run=null;
                if(!job.library && ctx.current() && jobs.get(dir)===job && !prefs.paused)
                    job.timer=setTimeout(()=>request(ctx,'resume').catch(()=>{}),delay).unref();
            }
        }
    }
    const initialProbe=Symbol('initial map connection check'), prefetch=Symbol('idle garden download');
    // Keep idle work outside the per-project lock. Opening the project takes
    // ownership immediately, including during a connection check or transfer.
    async function warm(ctx,network,signal) {
        const job=await request(ctx,prefetch);
        if(!job || job.run || signal.aborted || !ctx.current()) return;
        const {prefs,dir,coverage}=job;
        const valid=()=>!signal.aborted && ctx.current() && jobs.get(dir)===job;
        const due=kind=>{
            if(!prefs[kind]) return false;
            for(const {name} of coverage.layers[kind].values()) {
                const file=job.files.get(name),record=job.index[name];
                if(kind==='streets') {
                    if(!file || Date.now()-file.mtimeMs>=WEEK) return true;
                } else if(!record || record.retry || (!file?.size && !record.missing) ||
                    Date.now()-record.checked>=WEEK) return true;
            }
            return false;
        };
        if(prefs.paused || (!kinds.some(due) && !(prefs.aerial &&
            [...coverage.layers.satellite.keys()].some(name=>job.index[name]?.retry)))) return;
        job.progress=summary(coverage,prefs,job.files,{},job.index);
        job.hint=costs.includes(network)?network:'unknown';
        const cost=await networkCost(job.hint,false);
        if(!valid() || job.run || restriction(cost,prefs,false)) return;
        classify(job,cost);
        const cancel=()=>stop(job,'idle ended');
        signal.addEventListener('abort',cancel,{once:true});
        job.check=setInterval(()=>recheck(job,ctx,{}).catch(cancel),30000).unref();
        try {
            await refresh(job,ctx,'background',false);
        } finally {
            signal.removeEventListener('abort',cancel);
        }
    }
    async function request(ctx,method,input={}) {
        const base=path.join(ctx.base,hash(ctx.identity));
        let access;
        try {access=await ctx.access();}
        catch(error) {
            if(error.revoked && error.projectId) await revoke(ctx.base,ctx.identity,error.projectId);
            throw error;
        }
        const scope=access.projectId,dir=path.join(base,hash(scope));
        const job=jobs.get(dir);
        if(method==='resume' && !job?.library && job?.run && job.revision===access.revision && ctx.current() && job.current())
            return recheck(job,ctx,input);
        // Serialize configuration and initial scans across windows, never the background transfer.
        const previous=locks.get(dir);
        const task=Promise.resolve(previous).catch(()=>{}).then(()=>handle(ctx,method,input,base,dir,access));
        locks.set(dir,task);
        try {
            const result=await task;
            // A startup resume still waits for classification, outside the tile lock.
            return result?.[initialProbe]??result;
        }
        finally {if(locks.get(dir)===task) locks.delete(dir);}
    }
    async function handle(ctx,method,input,base,dir,access) {
        if(!ctx.current()) throw Error('Map session expired.');
        const scope=access.projectId,config=path.join(dir,'preferences.json');
        let job=jobs.get(dir);
        const library=ctx.library===true;
        if(library && ![prefetch,'footprint','tile'].includes(method)) throw Error('Unsupported library operation.');
        if(library && job && !job.library && job.current() && (method===prefetch || job.revision!==access.revision)) return null;
        const fresh=!job || job.revision!==access.revision || !job.current() || (!library && job.library);
        const current=()=>ctx.current() && jobs.get(dir)===job;
        if(fresh) {
            if(job) stop(job,'project changed');
            await fs.mkdir(dir,{recursive:true});
            const read=async(file,fallback)=>JSON.parse(await fs.readFile(file,'utf8').catch(error=>{
                if(error.code!=='ENOENT') throw error;
                return JSON.stringify(fallback);
            }));
            const prefs=preferences(defaults,await read(config,{}));
            // A background pass is a subset of the saved coverage, never a change of settings.
            const footprint=plan(access,{...prefs,streetsRadius:0,aerialRadius:0});
            const coverage=library?footprint:plan(access,prefs);
            const credits=await read(path.join(dir,'credits.json'),[]);
            const index=await read(path.join(dir,'imagery.json'),{});
            if(!library) for(const name of Object.keys(index)) if(!coverage.layers.aerial.has(name) && !coverage.layers.satellite.has(name)) delete index[name];
            const files=await inventory(dir,coverage.layers,!library);
            if(!ctx.current()) throw Error('Map session expired.');
            job={dir,library,footprint,identity:ctx.identity,revision:access.revision,prefs,access,current:ctx.current,network:'unknown',hint:'unknown',
                coverage,files,index,status:'',epoch:randomUUID(),changes:[],version:(job?.version||0)+1,
                credits,progress:summary(coverage,prefs,files,{},index),started:false};
            jobs.set(dir,job);
        }
        if(method===prefetch) return job;
        if(method==='footprint') {
            const layers={};
            for(const kind of kinds) {
                const tiles=[...job.footprint.layers[kind].values()];
                const saved=item=>job.files.get(item.name)?.size;
                const available=tiles.some(saved) || kind==='aerial' && [...job.footprint.layers.satellite.values()].some(saved);
                layers[kind]=available?tiles.map(item=>item.xyz):[];
            }
            const {credits,changes,epoch,version}=snapshot(job,input);
            return {...layers,credits,changes,epoch,version};
        }
        if(library && input.id) throw Error('Archives are project specific.');
        if(method==='tile' && !input.id) {
            const kind=input.vector===true?'streets':'aerial', name=cacheName(input.tile,kind);
            const layers=(library?job.footprint:job.coverage).layers;
            if(!layers[kind].has(name)) return null;
            const data=job.files.get(name)?.size ? await fs.readFile(path.join(dir,name)).catch(()=>null) : null;
            if(kind==='aerial' && input.composite && current()) {
                const background=[];
                if(!data?.length || job.index[name]?.partial || !job.index[name]) {
                    // A checked or pending child can still use a saved, authorised parent.
                    let [z,x,y]=input.tile;
                    while(z>8) {
                        z--;x>>=1;y>>=1;
                        const xyz=[z,x,y],key=cacheName(xyz,'aerial');
                        if(!layers.aerial.has(key) || !job.files.get(key)?.size) continue;
                        const bytes=await fs.readFile(path.join(dir,key)).catch(()=>null);
                        if(!current()) return null;
                        if(bytes?.length) {background.push({xyz,bytes});break;}
                    }
                    for(const [key,{xyz}] of layers.satellite) {
                        if(!job.files.get(key)?.size || !overlaps(input.tile,xyz)) continue;
                        const bytes=await fs.readFile(path.join(dir,key)).catch(()=>null);
                        if(!current()) return null;
                        if(bytes?.length) background.push({xyz,bytes});
                    }
                }
                return {image:data?.length?data:null,background,opaque:!!data?.length && job.index[name]?.partial===false};
            }
            return current() && data?.length ? data : null;
        }
        if(method==='tile' && !/^[a-f0-9]{64}\.mbtiles$/.test(input.id)) throw Error('Invalid map archive.');
        if(method==='preview') {
            const prefs=preferences(job.prefs,input);
            return summary(plan(access,prefs),prefs,job.files,job.progress.layers,job.index);
        }
        if(method==='configure' || method==='clear') {
            const prefs=method==='clear'?{...job.prefs,streets:false,aerial:false,paused:false,override:false}:preferences(job.prefs,input);
            const coverage=plan(access,prefs);
            const expands=kinds.some(k=>prefs[k] && (!job.prefs[k] || prefs[k+'Radius']!==job.prefs[k+'Radius']));
            if(expands && coverage.skipped) throw Error('More than 4,096 tiles per garden. Choose a smaller radius or import an archive.');
            stop(job,input.paused===true?'user pause':'settings changed');
            await atomic(config,JSON.stringify(prefs),current);
            if(!current()) throw Error('Expired map request.');
            job.prefs=prefs;
            job.coverage=coverage;
            job.footprint=plan(access,{...prefs,streetsRadius:0,aerialRadius:0});
            if(method==='clear') {
                job.credits=[];job.files.clear();job.index={};
                await fs.rm(path.join(dir,'imagery.json'),{force:true});
                await fs.rm(path.join(dir,'credits.json'),{force:true});
            } else {
                job.files=await inventory(dir,coverage.layers);
                for(const name of Object.keys(job.index)) if(!coverage.layers.aerial.has(name) && !coverage.layers.satellite.has(name)) delete job.index[name];
                await atomic(path.join(dir,'imagery.json'),JSON.stringify(job.index),current);
            }
            job.version++;
            job.changes=[];
            job.progress=summary(coverage,prefs,job.files,{},job.index);
            job.status='Automatic downloads off.';
            notify(ctx.identity,scope);
        }
        const manual=method==='retry';
        // Let saved tiles pass through the project lock while Windows checks connection cost.
        const initialResume=method==='resume' && !input[initialProbe] && !job.started;
        if(initialResume || (!job.started && input.cacheFirst && ['list','status'].includes(method))) {
            const hint=costs.includes(input.network)?input.network:job.hint;
            if(!job.probe || input.networkChanged===true || job.probe.hint!==hint) {
                const probe=job.probe={hint};
                probe.done=Promise.resolve().then(()=>networkCost(hint,input.networkChanged===true)).then(network=>{
                    if(current() && !job.started && job.probe===probe)
                        return request(ctx,'resume',{network:hint,[initialProbe]:{probe,network}});
                    return false;
                }).finally(()=>{if(job.probe===probe) job.probe=null;});
                probe.done.catch(()=>{}); // Background list calls have no awaiting resume.
            }
            if(initialResume) return {[initialProbe]:job.probe.done};
        }
        if(input[initialProbe] && (job.started || job.probe!==input[initialProbe].probe)) return false;
        if(['resume','configure','retry'].includes(method) || (!job.started && !input.cacheFirst && ['list','status'].includes(method))) {
            const changed=input.networkChanged===true && method==='resume';
            if(job.run) return method==='resume'?recheck(job,ctx,input):true;
            if(costs.includes(input.network)) job.hint=input.network;
            const network=input[initialProbe]?.network??await networkCost(job.hint,changed);
            if(!current()) throw Error('Expired map request.');
            classify(job,network);
            // A background notification must not overwrite a finished manual run.
            if(method==='resume' && job.prefs.paused && job.status && !job.networkBlocked) return true;
            job.networkBlocked=false;
            clearTimeout(job.timer);
            const {prefs,coverage,files}=job;
            const once=manual && input.once===true && network==='unknown' && !prefs.override;
            const reason=restriction(network,prefs,once);
            job.progress=summary(coverage,prefs,files,{},job.index);
            if(!prefs.streets && !prefs.aerial) job.status='Automatic downloads off.';
            else if(!access.gardens.length) job.status='Set a garden location and save the project to download maps.';
            else if(coverage.skipped===access.gardens.length) pause(job,'Coverage too large.');
            else if(reason && (manual || !prefs.paused || method==='resume')) {
                pause(job,reason,true);
                retryNetwork(job,ctx);
                if(manual && network==='unknown') return {confirm:true};
            } else if(prefs.paused && !manual) {
                pause(job,'Automatic downloads are paused. Select Resume or Download now.');
            } else {
                job.current=ctx.current;
                void refresh(job,ctx,manual?'manual':'automatic',once).catch(()=>pause(job,'Could not update regional maps.'));
                if(job.run) job.check=setInterval(()=>request(ctx,'resume').catch(()=>{}),30000).unref();
            }
            if(!['list','status'].includes(method)) return true;
        }
        if(method==='status') return snapshot(job,input);
        if(!['list','range','tile','import','clear','remove'].includes(method)) throw Error('Unknown offline map action.');
        const result=await mapStorage({...ctx,scope,base,current,inventory:job.files},method,input);
        if(!current()) throw Error('Expired map request.');
        if(method!=='list') {
            if(method==='import' || method==='remove') { job.version++; job.changes=[]; }
            return result;
        }
        let total=result.bytes;
        for(const folder of await fs.readdir(base,{withFileTypes:true})) {
            if(!folder.isDirectory() || folder.name===path.basename(dir) || !/^[a-f0-9]{64}$/.test(folder.name)) continue;
            for(const file of await fs.readdir(path.join(base,folder.name))) if(/\.(png|pbf|mbtiles|pmtiles)$/.test(file))
                total+=(await fs.stat(path.join(base,folder.name,file)).catch(()=>null))?.size||0;
        }
        return {...result,total,...snapshot(job,input)};
    }
    return {request,warm,initialize,revoke,cancelExpired(){for(const [dir,job] of jobs) if(!job.current()){stop(job);jobs.delete(dir);}}};
}
