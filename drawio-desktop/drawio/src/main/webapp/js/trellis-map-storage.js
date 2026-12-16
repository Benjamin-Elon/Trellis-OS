// NEW: Raster archives are read by range. Only completed tiles are reused across interrupted downloads.
(function (root) {
    'use strict';
    const S = root.TrellisSpatial;
    function renderCredits(notice,credits) {
        const license='https://creativecommons.org/licenses/by/4.0/';
        notice.textContent=credits.join(' · ').replaceAll(license,'');
        if(credits.some(c=>c.includes(license))) {
            const link=document.createElement('a');
            link.href=license;link.target='_blank';link.rel='noopener noreferrer';
            link.textContent='View CC BY 4.0 license';
            notice.append(' ',link);
        }
    }
    let nextHelpId = 0;
    function create(ui, container, entries, refresh, authorised, preview = false) { // CHANGE: Settings previews only read existing imports.
        const bridge = root.trellisMapStorage;
        const invoke = async (method, payload) => {
            if (!authorised()) throw Error('Project access required.');
            if (await root.Trellis?.sharing?.whenMapReady?.()===false || !authorised()) throw Error('Map session changed.'); // NEW
            const data=await bridge.request(method,payload);
            if (!authorised()) throw Error('Map session changed.');
            return data;
        };
        const details=document.createElement('details'), help='trellis-map-metering-'+(++nextHelpId);
        const kinds=['streets','aerial'], names={streets:'Regional streets',aerial:'Aerial & satellite imagery'};
        const size=value=>value==null?'Unavailable':!value?'0 KB':value<1e6?Math.max(.1,value/1000).toFixed(1)+' KB':(value/1e6).toFixed(1)+' MB';
        const radius=m=>m>=1000?(m/1000)+' km':m?m+' m':'Garden only';
        const estimate=layers=>kinds.some(k=>layers[k].estimate==null)?'Unavailable':'≈ '+size(layers.streets.estimate+layers.aerial.estimate);
        details.className='trellis-offline';
        details.innerHTML=`<summary>Offline maps</summary>
            <div class="map-connection"></div><div role="status"></div><small class="map-warning"></small>
            ${kinds.map(k=>`<div class="map-layer" data-layer="${k}">
                <div class="map-choice"><label><input type="checkbox" name="${k}">${names[k]}</label>
                <select name="${k}Radius" aria-label="${names[k]} radius">${S.radii[k].map(m=>`<option value="${m}">${radius(m)}</option>`).join('')}</select></div>
                <small></small><progress aria-label="${names[k]} download" value="0" max="1"></progress></div>`).join('')}
            <div class="map-preview" hidden><small aria-live="polite"></small>
                <button type="button" name="apply">Apply coverage</button>
                <button type="button" name="reset">Cancel changes</button></div>
            <dl><dt>This project</dt><dd></dd><dt>All projects</dt><dd></dd><dt>Estimated remaining</dt><dd></dd></dl>
            <div class="map-actions"><button type="button" name="pause">Pause</button><button type="button" name="retry">Download now</button></div>
            <label><input type="checkbox" name="override" aria-describedby="${help}">Allow automatic downloads when Trellis can’t tell if the connection is metered</label>
            <small id="${help}">Leave this off if you have a data cap or pay for data. Downloads still pause on metered connections.</small>
            <small>Automatic layers and radii apply to this project on this device. Tile requests may reveal approximate garden locations to Protomaps, USDA NAIP, OpenAerialMap and ESA WorldCover’s public AWS storage.</small>
            <div class="map-actions"><button type="button" name="add">Import PMTiles or MBTiles</button><button type="button" name="clear">Clear maps</button></div>
            <div class="map-files"></div><small class="credits"></small>`;
        container.append(details);
        const find=selector=>details.querySelector(selector), control=name=>find('[name="'+name+'"]');
        const pause=control('pause'), retry=control('retry'), add=control('add'), clear=control('clear');
        const status=find('[role=status]'), draft=find('.map-preview'), apply=control('apply');
        const storage=details.querySelectorAll('dd'), checks=details.querySelectorAll('input');
        let enabled=true, revision=0, packs=[], allowed=new Set(), roads=new Set(), timer, highest=6, paused=false, vector=false, credits=[];
        let prefs={}, dirty=false, previewId=0, active=false, baseBytes=0, otherBytes=0, busy=false;
        let poll=0, epoch, version, packStamp, loading=!!bridge && authorised(), checking=false;
        const cache=new Map(), pending=new Map(), queue=[];
        let used=0, running=0;
        function invalidate(changes) {
            const affected=tile=>!changes || changes.some(c=>c.kind==='aerial' && S.overlaps(c.xyz,tile));
            for(const [key,entry] of cache) if(affected(entry.tile)) {
                cache.delete(key);used-=entry.data?.byteLength||0;
            }
            for(const [key,work] of pending) if(affected(work.tile)) {
                pending.delete(key);
                work.resolve(null);
            }
        }
        function remember(key,tile,data) {
            cache.set(key,{tile,data});
            used+=data?.byteLength||0;
            while(cache.size>256 || used>24*1024*1024) {
                const oldest=cache.keys().next().value;
                used-=cache.get(oldest).data?.byteLength||0;
                cache.delete(oldest);
            }
        }
        function error(e) { if (enabled) status.textContent=e.message; }
        let downloadable=false;
        retry.disabled=true;
        function paint(data) {
            prefs=data.prefs||{};
            for(const check of checks) check.checked=!!prefs[check.name];
            if(!dirty) for(const k of kinds) control(k+'Radius').value=String(prefs[k+'Radius']||0);
            paused=!!prefs.paused;
            active=!!data.active;
            pause.textContent=paused && !active?'Resume':'Pause';
            retry.textContent=active?'Downloading…':'Download now';
            const disabled=!prefs.streets && !prefs.aerial;
            downloadable=kinds.some(k=>prefs[k] && data.layers?.[k]?.total>0);
            pause.disabled=disabled;
            retry.disabled=!downloadable || active || dirty;
            find('.map-connection').textContent=({unmetered:'Connected · Unmetered',metered:'Connected · Metered',
                unknown:'Connected · Metering unknown',offline:'Offline'})[data.network]||'';
            status.textContent=active && data.mode==='manual'?'Downloading maps now…':data.status||'';
            find('.map-warning').textContent=[
                data.skipped?'Garden skipped · More than 4,096 tiles. Choose a smaller radius or import an archive.':'',
                data.unlocated && !data.status?.startsWith('Set a garden')?'Set a location for '+data.unlocated+' unlocated garden(s) and save the project.':''
            ].filter(Boolean).join(' ');
            if(!data.layers) return;
            let bytes=0;
            for(const k of kinds) {
                const layer=data.layers[k], row=find('[data-layer="'+k+'"]');
                const progress=row.querySelector('progress');
                progress.max=layer.total||1;
                progress.value=layer.complete+layer.empty;
                const state=({disabled:'Automatic downloads off',waiting:'Waiting',
                    downloading:'Downloading',paused:'Paused',complete:'Complete',failed:'Download failed',unavailable:'Coverage unavailable'})[layer.state];
                const percent=layer.total?Math.floor(100*progress.value/layer.total)+'% · ':'';
                const sources=new Set((data.imagery||[]).map(p=>p.id));
                const provider=k!=='aerial'||!sources.size?'':sources.size>1?
                    (sources.has('sentinel')?'Mixed aerial and satellite coverage':'Multiple aerial sources'):
                    sources.has('sentinel')?'Sentinel-2 · Satellite imagery · 10 m · 2021':
                    sources.has('naip')?'USDA NAIP · Aerial imagery':'OpenAerialMap · Aerial imagery';
                row.querySelector('small').textContent=(provider?provider+' · ':'')+state+' · '+percent+layer.complete+' / '+layer.total+' tiles saved · '+layer.remaining+
                    ' remaining'+(layer.empty?' · '+layer.empty+' empty':'')+' · '+size(layer.bytes);
                bytes+=layer.bytes;
            }
            storage[0].textContent=size(baseBytes+bytes);
            storage[1].textContent=size(otherBytes+baseBytes+bytes);
            storage[2].textContent=estimate(data.layers);
        }
        async function list(light=false) {
            const ticket=++poll, data=await invoke(light?'status':'list',{network:connectionCost(),cacheFirst:true,since:version,epoch});
            if(!data || !enabled || ticket!==poll) return;
            if(light && (!data.active && !data.checking || data.changes===null)) return list();
            if(!light) {
                if(data.packs.some(p=>p.id.endsWith('.pmtiles')))
                    await (root.TrellisMap?.loadArchives??root.TrellisMap?.load)?.();
                if(!enabled || ticket!==poll) return;
                baseBytes=data.packs.reduce((sum,p)=>sum+p.size,0);
                otherBytes=Math.max(0,(data.total??data.bytes)-data.bytes);
            }
            const prior=prefs,wasLoading=loading,wasVector=vector;
            paint(data);
            checking=!!data.checking;
            loading=checking || active && ['downloading','waiting'].includes(data.layers?.aerial.state);
            const next=light?packStamp:JSON.stringify(data.packs);
            const scopeChanged=epoch!==data.epoch, archives=scopeChanged || packStamp!==next;
            const coverage=!preview && kinds.some(k=>prior[k+'Radius']!==prefs[k+'Radius'] || prior[k]!==prefs[k]) && reconcile(false);
            const reset=archives || coverage || (version!==data.version && !Array.isArray(data.changes));
            const changes=reset?null:data.changes||[];
            const changed=reset || changes.length || wasLoading!==loading || JSON.stringify(credits)!==JSON.stringify(data.credits||[]);
            if(reset) revision++;
            if(reset || changes.length) invalidate(changes);
            version=data.version;epoch=data.epoch;packStamp=next;
            credits=data.credits||[];
            vector=credits.some(c=>c.startsWith('Protomaps'));
            renderCredits(find('.credits'),credits);
            const update=()=>{if(changed || wasVector!==vector) refresh({reset,changes});};
            if(!archives) { update();return; }
            const files=find('.map-files');
            files.replaceChildren();
            if (!preview) for(const p of data.packs) {
                const remove=document.createElement('button');
                root.Trellis?.ui?.applyButtonStyle?.(remove,'remove'); // NEW
                remove.type='button'; remove.textContent='Remove '+(p.vector?'street':'aerial')+' archive · '+size(p.size);
                remove.onclick=()=>{if(root.confirm('Remove this project copy?')) run('remove',{id:p.id});};
                files.append(remove);
            }
            packs = data.packs.map(p => {
                const existing=packs.find(old=>old.id===p.id && old.mtime===p.mtime && old.size===p.size);
                if(existing && !scopeChanged) return existing;
                if (p.id.endsWith('.pmtiles')) {
                    p.archive = new root.pmtiles.PMTiles({
                        getKey:()=>p.id,
                        async getBytes(offset,length) {
                            const bytes = await invoke('range',{id:p.id,offset,length});
                            return {data:new Uint8Array(bytes).buffer};
                        }
                    });
                }
                return p;
            });
            update();
        }
        function maxZoom() { return Math.min(24,Math.max(highest,...packs.filter(p=>!p.vector).map(p=>p.maxZoom))); }
        async function streets(tile,signal) {
            const ticket=revision, current=()=>enabled && ticket===revision && !signal?.aborted && authorised();
            for(const p of packs) {
                if (!current()) return null;
                if (!p.vector || tile[0]>p.maxZoom) continue;
                const raw=p.archive ? (await p.archive.getZxy(...tile))?.data : await invoke('tile',{id:p.id,tile});
                if (!raw || !current()) continue;
                const bytes=new Uint8Array(raw);
                if (bytes[0]===31 && bytes[1]===139)
                    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
                return bytes.buffer;
            }
            if (!current() || !vector || !roads.has(tile.join('/'))) return null;
            const data=await invoke('tile',{tile,vector:true});
            return data && current() ? new Uint8Array(data).buffer : null;
        }
        // Limit concurrent canvas decodes. Abandoned viewport requests leave the queue
        // without cancelling work still needed by a second consumer.
        function pump() {
            while(running<6 && queue.length) {
                const work=queue.shift(), {key,tile}=work;
                const current=()=>enabled && authorised() && pending.get(key)===work;
                if(!current()) {
                    if(pending.get(key)===work) pending.delete(key);
                    work.resolve(null);continue;
                }
                running++;
                compose(tile,current).then(data=>{
                    if(current()) remember(key,tile,data);
                    work.resolve(current()?data:null);
                },work.reject).finally(()=>{
                    if(pending.get(key)===work) pending.delete(key);
                    running--;pump();
                });
            }
        }
        async function read(tile,signal) {
            if(!enabled || !bridge || !authorised() || signal?.aborted) return null;
            const key=tile.join('/'), hit=cache.get(key), ticket=revision;
            // MapLibre transfers ownership of the ArrayBuffer to its worker.
            if(hit) { cache.delete(key);cache.set(key,hit);return hit.data?.slice(0)??null; }
            let work=pending.get(key);
            if(!work) {
                work={key,tile,users:0,...Promise.withResolvers()};
                pending.set(key,work);queue.push(work);
            }
            work.users++;
            const abort=()=>{
                if(!--work.users && pending.get(key)===work) {
                    pending.delete(key);work.resolve(null);
                }
            };
            signal?.addEventListener('abort',abort,{once:true});
            pump();
            try {
                const data=await work.promise;
                return !signal?.aborted && enabled && ticket===revision && authorised()?data?.slice(0)??null:null;
            } finally {signal?.removeEventListener('abort',abort);}
        }
        // Both the flat renderer and MapLibre consume this exact 256 px composite.
        async function compose(requested,current) {
            const canvas=document.createElement('canvas');
            canvas.width=canvas.height=256;
            let visible=false,ctx;
            async function draw(bytes,xyz) {
                if(!bytes?.byteLength || !current()) return false;
                ctx??=canvas.getContext('2d',{willReadFrequently:true});
                ctx.globalCompositeOperation='destination-over';
                const bitmap=await createImageBitmap(new Blob([bytes]));
                if(!current()) {bitmap.close();return false;}
                const scale=2**(requested[0]-xyz[0]);
                // Cropping a parent and placing child tiles use the same XYZ transform.
                try {
                    ctx.drawImage(bitmap,(xyz[1]*scale-requested[1])*256,(xyz[2]*scale-requested[2])*256,
                        256*scale,256*scale);
                } finally {bitmap.close();}
                const pixels=ctx.getImageData(0,0,256,256).data;
                let opaque=true;
                for(let i=3;i<pixels.length;i+=4) {
                    if(pixels[i]) visible=true;
                    if(pixels[i]!==255) opaque=false;
                }
                return opaque;
            }
            const output=async()=>{
                if(!visible || !current()) return null;
                const blob=await new Promise(done=>canvas.toBlob(done));
                const data=await blob?.arrayBuffer();
                return current()?data:null;
            };
            const parent=([z,x,y])=>[z-1,x>>1,y>>1];
            for(const p of packs) {
                if(!current()) return null;
                if(p.vector) continue;
                let tile=requested;
                while(tile[0]>p.maxZoom) tile=parent(tile);
                try {
                    const bytes=p.archive?(await p.archive.getZxy(...tile))?.data:await invoke('tile',{id:p.id,tile});
                    if(await draw(bytes,tile)) return output();
                } catch { if(!current()) return null; }
            }
            let tile=requested;
            while(tile[0]>6 && !allowed.has(tile.join('/'))) tile=parent(tile);
            if(!allowed.has(tile.join('/')) || !current()) return output();
            const local=await invoke('tile',{tile,composite:true});
            if(!current()) return null;
            if(!await draw(local?.image??local,tile)) {
                for(const part of local?.background||[]) if(await draw(part.bytes,part.xyz)) break;
            }
            return output();
        }
        function schedule() {
            clearTimeout(timer);
            if(enabled && !preview) timer=setTimeout(()=>reload(active || checking),active || checking?500:15000);
        }
        async function reload(light=false) {
            try { await list(light===true); } catch(e) {error(e);}
            finally {schedule();}
        }
        async function run(method,input={}) {
            if(busy) return;
            busy=true;
            clearTimeout(timer);
            poll++;
            try {
                const result=await invoke(method,{...input,network:connectionCost()});
                if(result?.confirm && enabled && root.confirm('Trellis can’t tell whether this connection is metered. Download maps once? Data charges may apply.'))
                    await invoke('retry',{network:connectionCost(),once:true});
                if(method==='clear' || input.streetsRadius!==undefined) resetDraft();
                await list();
                root.dispatchEvent(new CustomEvent('trellisOfflineMapsChanged',{detail:help}));
            } catch(e) {
                await list().catch(()=>{});
                error(e);
            } finally {busy=false;schedule();}
        }
        function reconcile(notify=true) {
            const next=new Set(), streetKeys=new Set();
            const access=authorised();
            if(!access) { poll++;packs=[];packStamp=undefined;credits=[];vector=false;loading=false; }
            for(const item of access?entries():[]) {
                if(!item.a) continue;
                try {
                    const cover=S.regional(item,prefs);
                    for(const xyz of cover.aerial) next.add(xyz.join('/'));
                    for(const xyz of cover.streets) streetKeys.add(xyz.join('/'));
                } catch(e) {error(e);}
            }
            const same=(a,b)=>a.size===b.size && [...a].every(k=>b.has(k));
            if(access && same(next,allowed) && same(streetKeys,roads)) return false;
            revision++;allowed=next;roads=streetKeys;highest=6;
            for(const key of allowed) highest=Math.max(highest,Number(key.split('/')[0]));
            if(notify) {invalidate();refresh({reset:true});}
            return true;
        }
        function selection() {
            return {streetsRadius:Number(control('streetsRadius').value),aerialRadius:Number(control('aerialRadius').value)};
        }
        function resetDraft() {
            previewId++;dirty=false;draft.hidden=true;
            for(const k of kinds) control(k+'Radius').value=String(prefs[k+'Radius']||0);
            retry.disabled=active || !downloadable;
        }
        async function showPreview() {
            const id=++previewId, values=selection(), message=draft.querySelector('small');
            if(kinds.every(k=>values[k+'Radius']===(prefs[k+'Radius']||0))) return resetDraft();
            dirty=true;draft.hidden=false;apply.disabled=true;retry.disabled=true;
            message.textContent='Calculating coverage…';
            try {
                const data=await invoke('preview',values);
                if(!enabled || id!==previewId) return;
                message.textContent=data.skipped?'More than 4,096 tiles per garden. Choose a smaller radius or import an archive.':
                    kinds.map(k=>names[k]+': '+data.layers[k].total+' tiles'+(prefs[k]?'':' (off)')).join(' · ')+
                    ' · Estimated additional storage: '+estimate(data.layers)+'. Applying removes tiles outside the new area.';
                apply.disabled=!!data.skipped;
            } catch(e) {if(id===previewId) message.textContent=e.message;}
        }
        for(const k of kinds) control(k+'Radius').onchange=showPreview;
        apply.onclick=()=>run('configure',selection());
        control('reset').onclick=resetDraft;
        for(const check of checks) check.onchange=async()=>{
            await run('configure',{[check.name]:check.checked});
            if(dirty) await showPreview();
        };
        pause.onclick=()=>run('configure',{paused:active || !paused});
        retry.onclick=()=>run('retry');
        add.onclick=()=>run('import');
        clear.onclick=()=>{
            if(root.confirm('Clear imported and downloaded maps and turn off automatic map downloads for this project on this device?')) run('clear');
        };
        const sync=e=>{if(e.detail!==help) reload(active && e.detail==='network');};
        if(bridge && authorised()) {
            if(!preview) {
                reconcile();
                root.addEventListener('trellisOfflineMapsChanged',sync);
            }
            reload();
        } else details.hidden=true;
        return {read,maxZoom,streets,loading:()=>loading,credits:()=>credits,streetZoom:()=>Math.max(vector?15:0,...packs.filter(p=>p.vector).map(p=>p.maxZoom)),reconcile,dispose(){
            invalidate();queue.length=0;
            enabled=false;revision++;packs=[];allowed.clear();
            clearTimeout(timer);roads.clear();root.removeEventListener('trellisOfflineMapsChanged',sync);
        }};
    }
    function connectionCost() {
        const c=navigator.connection;
        if (!navigator.onLine) return 'offline';
        if (c?.saveData || c?.metered || ['cellular','none'].includes(c?.type)) return 'metered';
        return c?.metered===false?'unmetered':'unknown';
    }
    async function resumeSaved(ready,networkChanged=false) {
        if (!root.trellisMapStorage || !ready()) return;
        try {
            if(await root.Trellis?.sharing?.whenMapReady?.()===false || !ready()) return;
            const started=await root.trellisMapStorage.request('resume',{network:connectionCost(),networkChanged});
            if(started && ready()) root.dispatchEvent(new CustomEvent('trellisOfflineMapsChanged',{detail:networkChanged?'network':null}));
        } catch { /* A closed or superseded file cannot start a queue. */ }
    }
    /** Resume persisted jobs independently of whether a map panel is open. */
    function monitor(ready,file) { // CHANGE: defer resume until a signed-in, saved project has settled.
        if (!root.trellisMapStorage) return;
        let timer,changed=false,disposed=false;
        const sync=event=>{
            if(['online','offline','change'].includes(event?.type)) changed=true;
            clearTimeout(timer);
            timer=setTimeout(async()=>{ // CHANGE
                const networkChanged=changed; changed=false;
                await resumeSaved(()=>!disposed && ready(),networkChanged);
            },changed?0:1800);
        };
        const events=['online','offline','trellisUsersSessionChanged','trellisUsersStoreChanged'];
        for(const name of events) root.addEventListener(name,sync);
        navigator.connection?.addEventListener('change',sync);
        file?.addListener?.('contentChanged',sync);
        sync();
        return ()=>{disposed=true;file?.removeListener?.(sync);clearTimeout(timer);for(const name of events) root.removeEventListener(name,sync);
            navigator.connection?.removeEventListener('change',sync);};
    }
    root.TrellisMapStorage = {create,monitor,resumeSaved,renderCredits};
})(window);
