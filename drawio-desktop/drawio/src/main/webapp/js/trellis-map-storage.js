// NEW: Raster archives are read by range. Only completed tiles are reused across interrupted downloads.
(function (root) {
    'use strict';
    const S = root.TrellisSpatial;
    function create(ui, container, entries, refresh, authorised, preview = false) { // CHANGE: Settings previews only read existing imports.
        const bridge = root.trellisMapStorage;
        const invoke = async (method, payload) => {
            if (!authorised()) throw Error('Project access required.');
            if (await root.Trellis?.sharing?.whenMapReady?.()===false || !authorised()) throw Error('Map session changed.'); // NEW
            const data=await bridge.request(method,payload);
            if (!authorised()) throw Error('Map session changed.');
            return data;
        };
        // NEW: all download consent lives in the authenticated native project scope.
        const details = document.createElement('details');
        details.innerHTML = '<summary>Offline maps</summary><small></small>'+
            '<label><input type="checkbox" name="streets">Automatic regional streets</label>'+
            '<label><input type="checkbox" name="aerial">Automatic aerial imagery</label>'+
            '<label><input type="checkbox" name="override">Allow unknown connection cost</label>'+
            '<small>For this project on this device. Downloads share map areas with Protomaps or OpenAerialMap. Metered connections pause automatically.</small>'+
            '<button type="button">Import PMTiles or MBTiles</button><button type="button">Clear maps</button>'+
            '<button type="button">Pause</button><button type="button">Download now</button>'+
            '<div></div><small role="status"></small><small class="credits"></small>';
        container.append(details);
        const [add,clear,pause,retry] = details.querySelectorAll('button'), checks=details.querySelectorAll('input');
        const info = details.querySelector('small'), status = details.querySelector('[role=status]');
        let enabled = true, revision = 0, packs = [], allowed = new Set(), timer, highest=6, paused=false, vector=false, stamp='',credits=[];
        function error(e) { if (enabled) status.textContent = e.message; }
        async function list() {
            const ticket = revision, data = await invoke('list');
            if (data.packs.some(p=>p.id.endsWith('.pmtiles'))) await root.TrellisMap?.load?.();
            if (!enabled || ticket !== revision) return;
            const prefs=data.prefs||{};
            for(const check of checks) check.checked=!!prefs[check.name];
            paused=!!prefs.paused;
            pause.textContent=paused?'Resume':'Pause';
            status.textContent=(data.status||'')+(data.skipped?' Large garden skipped. Import a regional archive.':'');
            info.textContent=(data.bytes/1e6).toFixed(1)+' MB in this project · '+((data.total??data.bytes)/1e6).toFixed(1)+' MB on device';
            const next=JSON.stringify([data.packs,data.version,data.bytes,data.credits]);
            if(stamp===next) return;
            stamp=next;
            credits=data.credits||[];
            vector=credits.some(c=>c.startsWith('Protomaps'));
            details.querySelector('.credits').textContent=credits.join(' · ');
            const files=details.querySelector('div');
            files.replaceChildren();
            if (!preview) for(const p of data.packs) {
                const remove=document.createElement('button');
                root.Trellis?.ui?.applyButtonStyle?.(remove,'remove'); // NEW
                remove.type='button'; remove.textContent='Remove '+(p.vector?'street':'aerial')+' archive · '+(p.size/1e6).toFixed(1)+' MB';
                remove.onclick=()=>{if(root.confirm('Remove this project copy?')) run('remove',{id:p.id});};
                files.append(remove);
            }
            packs = data.packs.map(p => {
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
            refresh();
        }
        function maxZoom() { return Math.min(24,Math.max(highest,...packs.filter(p=>!p.vector).map(p=>p.maxZoom))); }
        async function streets(tile) {
            const ticket=revision;
            for(const p of packs) {
                if (!enabled || ticket!==revision) return null;
                if (!p.vector || tile[0]>p.maxZoom) continue;
                const raw=p.archive ? (await p.archive.getZxy(...tile))?.data : await invoke('tile',{id:p.id,tile});
                if (!raw || !enabled || ticket!==revision) continue;
                const bytes=new Uint8Array(raw);
                if (bytes[0]===31 && bytes[1]===139)
                    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
                return bytes.buffer;
            }
            if (!vector || !allowed.has(tile.join('/'))) return null;
            const data=await invoke('tile',{tile,vector:true});
            return data && ticket===revision && enabled ? new Uint8Array(data).buffer : null;
        }
        async function read(tile) {
            if (!enabled || !bridge || !authorised()) return null;
            const ticket = revision;
            for (const p of packs) {
                if(p.vector) continue;
                if (tile[0] > p.maxZoom) {
                    const diff=tile[0]-p.maxZoom;
                    const parent=[p.maxZoom,tile[1]>>diff,tile[2]>>diff];
                    const bytes=p.archive ? (await p.archive.getZxy(...parent))?.data : await invoke('tile',{id:p.id,tile:parent});
                    if (!enabled || ticket!==revision) return null;
                    if (!bytes) continue;
                    const image=await createImageBitmap(new Blob([bytes]));
                    const part=document.createElement('canvas'), factor=2**diff;
                    part.width=part.height=256;
                    const w=image.width/factor,h=image.height/factor;
                    part.getContext('2d').drawImage(image,tile[1]%factor*w,tile[2]%factor*h,w,h,0,0,256,256);
                    image.close();
                    const blob=await new Promise(done=>part.toBlob(done));
                    return blob.arrayBuffer();
                }
                const data = p.archive ? (await p.archive.getZxy(...tile))?.data : await invoke('tile',{id:p.id,tile});
                if (!enabled || ticket !== revision) return null;
                if (data) return new Uint8Array(data).buffer;
            }
            // NEW: Mixed latitudes have different native resolutions. Only overzoom an authorised ancestor.
            const requested=tile;
            while (tile[0]>6 && !allowed.has(tile.join('/'))) tile=[tile[0]-1,tile[1]>>1,tile[2]>>1];
            if (!allowed.has(tile.join('/'))) return null;
            const bytes = await invoke('tile',{tile});
            if (!enabled || ticket !== revision || !bytes) return null;
            const bitmap = await createImageBitmap(new Blob([bytes]));
            const canvas = document.createElement('canvas');
            canvas.width=bitmap.width; canvas.height=bitmap.height;
            const factor=2**(requested[0]-tile[0]), w=bitmap.width/factor, h=bitmap.height/factor;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(bitmap,requested[1]%factor*w,requested[2]%factor*h,w,h,0,0,canvas.width,canvas.height); bitmap.close();
            const pixels = new Uint32Array(ctx.getImageData(0,0,canvas.width,canvas.height).data.buffer);
            return pixels.some(value=>value>>>24) ? new Uint8Array(bytes).buffer : null;
        }
        async function run(method,input={}) {
            try {
                await invoke(method,{...input,network:connectionCost()});
                revision++;stamp='';await list();
                root.dispatchEvent(new CustomEvent('trellisOfflineMapsChanged'));
            } catch(e) { error(e); }
        }
        function reconcile() {
            const next=S.coverage(entries(),error);
            if (next.size === allowed.size && [...next].every(k=>allowed.has(k))) return;
            revision++; allowed=next; highest=6;
            for(const key of allowed) highest=Math.max(highest,Number(key.split('/')[0]));
            refresh();
        }
        for(const check of checks) check.onchange=()=>run('configure',{[check.name]:check.checked});
        pause.onclick=()=>run('configure',{paused:!paused});
        retry.onclick=()=>run('configure',{paused:false});
        add.onclick=()=>run('import');
        clear.onclick=()=>{
            if (root.confirm('Clear imported and downloaded maps for this project on this device?')) run('clear');
        };
        const reload=()=>list().catch(error);
        if(bridge && authorised()) {
            if(!preview) {
                reconcile();
                timer=setInterval(reload,15000);
                root.addEventListener('trellisOfflineMapsChanged',reload);
            }
            reload();
        } else details.hidden=true;
        return {read,maxZoom,streets,credits:()=>credits,streetZoom:()=>Math.max(vector?15:0,...packs.filter(p=>p.vector).map(p=>p.maxZoom)),reconcile,dispose(){
            enabled=false;revision++;packs=[];allowed.clear();
            clearInterval(timer);root.removeEventListener('trellisOfflineMapsChanged',reload);
        }};
    }
    function connectionCost() {
        const c=navigator.connection;
        if (!navigator.onLine || c?.saveData || c?.metered || ['cellular','none'].includes(c?.type)) return 'metered';
        return c?.metered===false?'unmetered':'unknown';
    }
    /** Resume persisted jobs independently of whether a map panel is open. */
    function monitor(ready) { // CHANGE: defer resume until a signed-in, saved project has settled.
        if (!root.trellisMapStorage) return;
        let timer;
        const sync=()=>{
            clearTimeout(timer);
            timer=setTimeout(async()=>{ // CHANGE
                if (ready() && await root.Trellis?.sharing?.whenMapReady?.().catch(()=>false)!==false && ready()) root.trellisMapStorage.request('resume',{network:connectionCost()}).catch(()=>{});
            },connectionCost()==='metered'?0:1800);
        };
        const events=['online','offline','trellisUsersSessionChanged','trellisUsersStoreChanged'];
        for(const name of events) root.addEventListener(name,sync);
        navigator.connection?.addEventListener('change',sync);
        sync();
        return ()=>{clearTimeout(timer);for(const name of events) root.removeEventListener(name,sync);
            navigator.connection?.removeEventListener('change',sync);};
    }
    root.TrellisMapStorage = {create,monitor};
})(window);
