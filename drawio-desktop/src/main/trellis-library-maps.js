import {mapAccess} from './trellis-map-manager.js';

// One queue per signed-in desktop, independent of editor windows. The renderer
// may rank existing candidates, but cannot nominate a file or a geographic point.
export function createLibraryMaps({manager,library,session,base,track,notify,opened,
    idleMs=5000,refreshMs=300000}) {
    let owner, controller, timer, nextScan=0, network='unknown', visible=new Map();
    let candidates=new Map(), active;
    function current() {
        const now=session();
        return !!owner && owner.identityId===now?.identityId && owner.generation===now.generation;
    }
    function observe(rows,expected) {
        if(!current() || expected?.generation!==owner.generation || expected.identityId!==owner.identityId) return;
        const next=new Map();
        for(const row of rows) {
            if(row.source!=='library' || !row.available || row.departing || !row.mapGardens?.length) continue;
            const {shareId,workerId,diagramId,path}=row;
            const key=JSON.stringify([shareId,workerId,path,row.mapGardens]);
            const old=candidates.get(row.diagramId);
            next.set(diagramId,old?.key===key?old:{row:{shareId,workerId,diagramId,path},key,due:0,
                points:row.mapGardens.map(a=>[a.lat,a.lng].join('/'))});
        }
        const prev=candidates;
        candidates=next;
        for(const [id,item] of prev) if(item!==next.get(id)) notify(owner.identityId,id);
        if(!active && [...next.values()].some(item=>!item.due)) schedule(idleMs);
        manager.cancelExpired();
        nextScan=Date.now()+refreshMs;
    }
    function context(item) {
        const expected=owner, {row}=item;
        const valid=()=>current() && owner===expected && candidates.get(row.diagramId)===item;
        return {base:base(),identity:expected.identityId,current:valid,library:true,access:async()=>{
            if(!valid()) throw Error('Library map session expired.');
            // Share concurrent authorizations, never a completed permission decision.
            const read=item.read??=track(async()=>{
                const state=await library().mapState(row,expected);
                const access=mapAccess(state,expected.identityId,true);
                if(access.projectId!==row.diagramId) throw Error('Project changed.');
                return access;
            });
            try {
                const access=await read;
                if(!valid()) throw Error('Library map session expired.');
                return access;
            } finally {if(read===item.read) item.read=null;}
        }};
    }
    async function read(method,input) {
        const item=candidates.get(input?.projectId);
        if(!current() || !item) return null;
        const ctx=context(item);
        const result=await manager.request(ctx,method==='libraryTile'?'tile':'footprint',
            {tile:input.tile,vector:input.vector===true,composite:true,since:input.since,epoch:input.epoch});
        return ctx.current()?result:null;
    }
    function schedule(delay) {
        clearTimeout(timer);
        if(current()) timer=setTimeout(run,delay).unref();
    }
    async function run() {
        if(!current()) return;
        if(active) {schedule(idleMs);return;}
        const expected=owner;
        controller=new AbortController();
        const {signal}=controller;
        active=true;
        try {
            if(nextScan<=Date.now()) {
                const scan=nextScan;
                const listing=await track(()=>library().list({scope:'map'}));
                if(!signal.aborted && scan===nextScan) observe(listing.gardens,expected);
            }
            const todo=[...candidates.values()].filter(item=>item.due<=Date.now());
            todo.sort((a,b)=>Number(visible.has(b.row.diagramId))-Number(visible.has(a.row.diagramId)));
            for(const item of todo) {
                if(signal.aborted || !current() || owner!==expected) return;
                if(opened(item.row.path)) continue;
                const ctx=context(item);
                if(!ctx.current()) continue;
                ctx.priority=new Set(visible.get(item.row.diagramId)?.map(i=>item.points[i]));
                try {await manager.warm(ctx,network,signal);}
                catch { /* A missing or changing replica must not block other projects. */ }
                if(!signal.aborted) item.due=Date.now()+refreshMs;
            }
        } catch { /* Retry discovery after the library settles. */ }
        finally {
            active=false;
            if(!signal.aborted) schedule(refreshMs);
        }
    }
    function activity(input={}) {
        if(!current()) return;
        if(Array.isArray(input.visible)) {
            visible.clear();
            for(const entry of input.visible.slice(0,256)) {
                if(typeof entry?.id==='string' && Array.isArray(entry.indexes))
                    visible.set(entry.id,entry.indexes.slice(0,256).filter(Number.isSafeInteger));
            }
            return;
        }
        if(input.network && (input.network!==network || input.changed)) {
            network=input.network;
            for(const item of candidates.values()) item.due=0;
        }
        controller?.abort();
        schedule(idleMs);
    }
    function reset() {
        if(current()) return;
        controller?.abort();
        clearTimeout(timer);
        owner=session();
        candidates.clear();
        visible.clear();
        network='unknown';
        nextScan=0;
        manager.cancelExpired();
        schedule(idleMs);
    }
    return {reset,observe,activity,read};
}
