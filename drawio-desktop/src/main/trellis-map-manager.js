/** Native regional maps. Renderer requests never supply an identity, file, remote URL or download extent. */ // NEW
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {hasCanvasAccess} from './trellis-share-protocol.js';
import {mapStorage,tileKey} from './trellis-map-storage.js';
import {aerialSource,vectorSource} from './trellis-map-providers.js';
import '../../drawio/src/main/webapp/js/trellis-spatial.js';

const hash=s=>createHash('sha256').update(s).digest('hex');
const WEEK=7*86400000, S=globalThis.TrellisSpatial;
const cached=/^[a-f0-9]{64}\.(png|pbf)$/;
const defaults={aerial:false,streets:false,paused:false,override:false};
const cacheName=(xyz,vector)=>tileKey(xyz).replace(/\.png$/,vector?'.pbf':'.png');

/** Shared projects use the accepted collaboration XML. Personal files use their saved XML. */
export function mapAccess(state,identity,managed=false) {
    const {cells,store}=state;
    const members=store.users.filter(u=>u.portableIdentityId===identity && !u.disabled);
    const projectId=cells.find(c=>c.node.hasAttribute('trellis_users_diagram_id'))?.node.getAttribute('trellis_users_diagram_id') ||
        cells.find(c=>c.parentId==='0' && c.node.hasAttribute('trellis_history_id'))?.node.getAttribute('trellis_history_id');
    if(!projectId) throw Error('Save this project with its Trellis identity first.');
    if((managed || store.usersEnabled) && (members.length!==1 || !hasCanvasAccess(state,members[0].id)))
        throw Object.assign(Error('Active project membership required.'),{revoked:true,projectId});
    const gardens=[], allowed=new Set();
    let skipped=0;
    for(const {node} of cells) {
        if(!S.garden(node)) continue;
        const a=S.anchor(node.getAttribute(S.key)), geometry=node.getElementsByTagName('mxGeometry')[0];
        if(!a || !geometry) continue;
        const width=Number(geometry.getAttribute('width')), height=Number(geometry.getAttribute('height'));
        if(!Number.isFinite(width+height) || Math.min(width,height)<=0) continue;
        try {
            const tiles=S.tiles({a,cell:{geometry:{width,height}}});
            for(const xyz of tiles) allowed.add(xyz.join('/'));
            gardens.push({a,tiles});
        } catch {skipped++;}
    }
    return {projectId,gardens,allowed,skipped,revision:hash(JSON.stringify(gardens))};
}
async function atomic(file,data,valid) {
    const tmp=file+'.'+randomUUID()+'.part';
    try {await fs.writeFile(tmp,data);if(valid()) await fs.rename(tmp,file);}
    finally {await fs.rm(tmp,{force:true});}
}
async function prune(dir,allowed) {
    const keep=new Set();
    for(const key of allowed) for(const vector of [true,false]) keep.add(cacheName(key.split('/').map(Number),vector));
    for(const file of await fs.readdir(dir).catch(()=>[])) if(cached.test(file)&&!keep.has(file)) await fs.unlink(path.join(dir,file)).catch(()=>{});
}

/** A queue is shared across windows of the same identity and project. Partial downloads never count as complete. */
export function createMapManager({aerial=aerialSource,streets=vectorSource,online=()=>true}={}) {
    const jobs=new Map();
    function stop(job) {
        job.abort?.abort(); job.abort=null; clearTimeout(job.timer); job.timer=null;
    }
    async function refresh(job,ctx,access) {
        const {dir,prefs}=job, token=job.abort=new AbortController();
        const active=()=>!token.signal.aborted && ctx.current() && jobs.get(dir)===job;
        const verify=async()=>{
            if(!active()) throw Error('Map session changed.');
            const current=await ctx.access();
            if(!active() || access.projectId!==current.projectId || access.revision!==current.revision) throw Error('Garden coverage changed.');
        };
        let errors=0, missing=0, completed=0;
        const seen=new Set(), credits=new Set(job.credits);
        let delay=86400000;
        try {
            if(!online() || job.network==='metered' || job.network!=='unmetered' && !prefs.override) {
                job.status='Paused · offline, metered or unknown connection cost.';delay=60000;return;
            }
            job.status='Checking regional maps…';
            let vector;
            for(const garden of access.gardens) for(const kind of ['streets','aerial']) {
                if(!prefs[kind]) continue;
                const isVector=kind==='streets';
                let source;
                for(const xyz of garden.tiles) {
                    if(!active()) return;
                    if(isVector && xyz[0]>15 || !isVector && xyz[0]<8) continue;
                    const name=cacheName(xyz,isVector), file=path.join(dir,name);
                    if(seen.has(name)) continue;
                    const saved=await fs.stat(file).catch(()=>null);
                    if(saved && Date.now()-saved.mtimeMs<WEEK) continue;
                    await verify();
                    if(!online()) throw Error('Offline. Downloads paused.');
                    const disk=await fs.statfs(dir);
                    if(disk.bavail*disk.bsize<260*1024*1024) throw Error('Low disk space. Downloads paused.');
                    try {
                        if(!source) {
                            source=isVector ? (vector??=await streets(token.signal)) : await aerial(garden.a,token.signal,garden.tiles.at(-1)[0]);
                            if(!source) {missing++;break;}
                            credits.add(source.credit);
                            job.credits=[...credits];
                            await atomic(path.join(dir,'credits.json'),JSON.stringify(job.credits),active);
                        }
                        if(xyz[0]>source.max) continue;
                        await verify();
                        const bytes=await source.tile(xyz);
                        await verify();
                        if(!bytes.length && saved?.size) continue;
                        await atomic(file,bytes,active);
                        if(bytes.length) seen.add(name);
                        job.version++;
                        job.status='Updated '+(++completed)+' regional tiles.';
                    } catch(error) {
                        if(!active()) return;
                        if(error.revoked || error.code==='ENOSPC') throw error;
                        errors++;
                        if(!source || errors>=5) break;
                    }
                }
            }
            job.status=errors?'Some tiles failed. Retrying automatically.':missing?'No licensed aerial coverage for some gardens.':'Regional maps checked.';
            if(errors) delay=300000;
        } catch(error) {
            if(error.revoked) {
                stop(job); jobs.delete(dir); await prune(dir,[]);
                for(const name of ['credits.json','preferences.json']) await fs.rm(path.join(dir,name),{force:true});
            }
            job.status=error.message;delay=60000;
        } finally {
            if(job.abort===token) {
                job.abort=null;
                if(active()) job.timer=setTimeout(()=>request(ctx,'resume').catch(()=>{}),delay).unref();
            }
        }
    }
    async function request(ctx,method,input={}) {
        const base=path.join(ctx.base,hash(ctx.identity));
        // NEW: opening ordinary projects should not start the sharing service or parse a diagram.
        if(method==='resume' && !await fs.stat(base).catch(()=>null)) return false;
        let access;
        try {access=await ctx.access();}
        catch(error) {
            if(error.revoked && error.projectId) {
                const dir=path.join(base,hash(error.projectId));
                if(jobs.has(dir)) stop(jobs.get(dir));
                jobs.delete(dir);await prune(dir,[]);
                await fs.rm(path.join(dir,'credits.json'),{force:true});
                await fs.rm(path.join(dir,'preferences.json'),{force:true});
            }
            throw error;
        }
        if(!ctx.current()) throw Error('Map session expired.');
        const scope=access.projectId,dir=path.join(base,hash(scope));
        const config=path.join(dir,'preferences.json');
        let job=jobs.get(dir);
        if(!job || job.revision!==access.revision || !job.current()) {
            const network=job?.network||'unknown';
            if(job) stop(job);
            await fs.mkdir(dir,{recursive:true});
            const read=async(file,fallback)=>JSON.parse(await fs.readFile(file,'utf8').catch(()=>JSON.stringify(fallback)));
            const prefs={...defaults,...await read(config,{})};
            if(!ctx.current()) throw Error('Map session expired.');
            job={dir,revision:access.revision,prefs,current:ctx.current,network,status:'',version:0,
                credits:await read(path.join(dir,'credits.json'),[])};
            jobs.set(dir,job);
            await prune(dir,access.allowed);
            if(method==='list' && !job.prefs.paused && (prefs.streets||prefs.aerial) && jobs.get(dir)===job) void refresh(job,ctx,access);
        }
        const current=()=>ctx.current() && jobs.get(dir)===job;
        if(method==='tile' && !input.id) {
            const name=cacheName(input.tile,input.vector===true);
            if(!access.allowed.has(input.tile.join('/'))) return null;
            const data=await fs.readFile(path.join(dir,name)).catch(()=>null);
            return current() && data?.length ? data : null;
        }
        if(method==='configure' || method==='clear') {
            stop(job);
            if(method==='clear') {
                job.prefs={...defaults};job.credits=[];
                await fs.rm(path.join(dir,'credits.json'),{force:true});
            } else for(const key of Object.keys(defaults)) if(typeof input[key]==='boolean') job.prefs[key]=input[key];
            await atomic(config,JSON.stringify(job.prefs),current);
            job.status=job.prefs.paused?'Paused.':'';
        }
        if(['resume','configure','retry'].includes(method)) {
            if(['unmetered','metered','unknown'].includes(input.network)) {
                if(input.network!==job.network) stop(job);
                job.network=input.network;
            }
            if(!job.abort && !job.prefs.paused && (job.prefs.aerial || job.prefs.streets)) {
                clearTimeout(job.timer);
                void refresh(job,ctx,access);
            }
            return true;
        }
        if(!['list','range','tile','import','clear','remove'].includes(method)) throw Error('Unknown offline map action.');
        const result=await mapStorage({...ctx,scope,base,current},method,input);
        if(!current()) throw Error('Expired map request.');
        if(method!=='list') return result;
        let total=0;
        for(const folder of await fs.readdir(base,{withFileTypes:true})) {
            if(!folder.isDirectory() || !/^[a-f0-9]{64}$/.test(folder.name)) continue;
            for(const file of await fs.readdir(path.join(base,folder.name))) if(/\.(png|pbf|mbtiles|pmtiles)$/.test(file))
                total+=(await fs.stat(path.join(base,folder.name,file)).catch(()=>null))?.size||0;
        }
        return {...result,total,prefs:job.prefs,status:job.status,version:job.version,credits:job.credits,skipped:access.skipped};
    }
    return {request,cancelExpired(){for(const [dir,job] of jobs) if(!job.current()){stop(job);jobs.delete(dir);}}};
}
