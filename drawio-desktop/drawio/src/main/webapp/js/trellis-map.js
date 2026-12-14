// NEW: desktop-only MapLibre adapter. No remote URLs are passed to the renderer.
(function (root) {
    'use strict';
    const asset = path => new URL('maps/' + path, document.baseURI).href;
    let pending;
    function script(name) {
        return new Promise((resolve,reject) => {
            const tag = document.createElement('script');
            tag.onload = resolve;
            tag.onerror = () => reject(Error('Cannot load the offline map engine.'));
            tag.src = asset(name);
            document.head.append(tag);
        });
    }
    /** XMLHttpRequest works for packaged file: assets and keeps the application's network policy intact. */
    function local(path, type, signal) {
        return new Promise((resolve,reject) => {
            const request = new XMLHttpRequest();
            request.open('GET',asset(path));
            request.responseType = type;
            request.onload = () => request.response ? resolve(request.response) : reject(Error('Missing map data'));
            request.onabort = request.onerror = () => reject(Error('Map read interrupted'));
            signal?.addEventListener('abort', () => request.abort(), {once:true});
            request.send();
        });
    }
    function load() {
        if (!pending) pending = Promise.all([script('maplibre-gl-csp.js'),script('pmtiles.js'),local('world.json','json')])
            .then(([, ,world]) => {
                const gl = root.maplibregl;
                gl.setWorkerUrl(asset('maplibre-gl-csp-worker.js'));
                gl.addProtocol('earth', async ({url}, controller) => {
                    const match = /^earth:\/\/(\d+)\/(\d+)\/(\d+)$/.exec(url);
                    if (!match) throw Error('Invalid overview tile');
                    const [,z,x,y] = match.map(Number);
                    return {data:await local('earth/'+z+'/'+(y*2**z+x)+'.webp','arraybuffer',controller.signal)};
                });
                return {gl,world};
            }).catch(error => { pending = null; throw error; });
        return pending;
    }
    const projection = { type:['interpolate',['linear'],['zoom'],4,'vertical-perspective',6,'mercator'] };
    function style(world, globe) {
        return {version:8, projection:globe ? projection : {type:'mercator'}, sources:{
            world:{type:'geojson',data:world,maxzoom:8,tolerance:0.6},
            earth:{type:'raster',tiles:['earth://{z}/{x}/{y}'],tileSize:512,maxzoom:5}
        },layers:[
            {id:'sea',type:'background',paint:{'background-color':'#b7d5e1'}},
            {id:'land',type:'fill',source:'world',filter:['==','$type','Polygon'],paint:{'fill-color':'#edf0dd'}},
            {id:'overview',type:'raster',source:'earth',maxzoom:8,layout:{visibility:'none'},paint:{'raster-fade-duration':180}},
            {id:'border',type:'line',source:'world',filter:['==','$type','Polygon'],paint:{'line-color':'#768581','line-width':1}},
            {id:'roads',type:'line',source:'world',minzoom:5,maxzoom:15,filter:['==','$type','LineString'],
                paint:{'line-color':'#d79c55','line-opacity':.78,'line-width':['interpolate',['linear'],['zoom'],5,.4,11,2]}}
        ]};
    }
    /** Software fallback for graphics-disabled desktops. Reuse the same world data and draw.io camera contract. */
    function software(host,world,storage,notice) {
        const canvas = document.createElement('canvas');
        host.replaceChildren(canvas);
        const ctx = canvas.getContext('2d'), listeners = new Map(), S=root.TrellisSpatial;
        let z=1,b=0,c=[0,15],aerial=false,frame=0,drag,version=0;
        const rad=Math.PI/180, north=lat=>Math.asinh(Math.tan(Math.max(-85.05112878,Math.min(85.05112878,lat))*rad));
        const size=()=>512*2**z;
        function project(p) {
            const x=(p[0]-c[0])*size()/360,y=(north(c[1])-north(p[1]))*size()/(2*Math.PI);
            return {x:canvas.width/2+x*Math.cos(b*rad)+y*Math.sin(b*rad),
                y:canvas.height/2+y*Math.cos(b*rad)-x*Math.sin(b*rad)};
        }
        function unproject(p) {
            const x=p[0]-canvas.width/2,y=p[1]-canvas.height/2;
            return [S.wrap(c[0]+(x*Math.cos(b*rad)-y*Math.sin(b*rad))*360/size()),
                Math.atan(Math.sinh(north(c[1])-(y*Math.cos(b*rad)+x*Math.sin(b*rad))*2*Math.PI/size()))/rad];
        }
        function path(points,fill) {
            ctx.beginPath();
            for (const point of points) { const p=project(point);ctx.lineTo(p.x,p.y); }
            if(fill) ctx.fill();
            ctx.stroke();
        }
        async function raster(ticket) {
            const worldView=z<8, level=worldView?Math.min(5,Math.floor(z)):Math.min(storage.maxZoom(),Math.floor(z+1));
            const n=2**level, width=size()/n, cx=(c[0]+180)/360*n, cy=(1-north(c[1])/Math.PI)/2*n;
            const radius=Math.ceil(Math.hypot(canvas.width,canvas.height)/width/2);
            let painted=false;
            const pending=[];
            for(let y=Math.max(0,Math.floor(cy)-radius);y<=Math.min(n-1,Math.floor(cy)+radius);y++)
                for(let x=Math.max(0,Math.floor(cx)-radius);x<=Math.min(n-1,Math.floor(cx)+radius);x++) pending.push((async()=>{
                    const bytes=worldView?await local('earth/'+level+'/'+(y*n+x)+'.webp','arraybuffer'):await storage.read([level,x,y]);
                    if(!bytes || ticket!==version)return;
                    const bitmap=await createImageBitmap(new Blob([bytes]));
                    if(ticket===version){
                        ctx.save();ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(-b*rad);
                        ctx.drawImage(bitmap,(x-cx)*width,(y-cy)*width,width+.5,width+.5);ctx.restore();painted=true;
                    }
                    bitmap.close();
                })());
            await Promise.allSettled(pending);
            if(ticket===version) { notice(painted?'Flat map':'Flat map · No local imagery here');vectors(false); }
        }
        function vectors(fill) {
            ctx.fillStyle='#edf0dd';ctx.strokeStyle='#768581';
            for(const f of world.features) {
                const g=f.geometry;
                if(g.type==='MultiLineString'){
                    if(z>=5 && z<15){ctx.strokeStyle='#ca984a';for(const line of g.coordinates) path(line,false);}
                } else for(const rings of g.type==='Polygon'?[g.coordinates]:g.coordinates) path(rings[0],fill);
            }
        }
        function paint() {
            frame=0; version++;
            canvas.width=host.clientWidth;canvas.height=host.clientHeight;
            ctx.fillStyle='#b7d5e1';ctx.fillRect(0,0,canvas.width,canvas.height);vectors(true);
            notice('Flat map');
            if(aerial) void raster(version);
            listeners.get('move')?.();
        }
        function refresh(){if(!frame) frame=requestAnimationFrame(paint);}
        function jumpTo(opts) {
            if(opts.center)c=[S.wrap(opts.center[0]),Math.max(-85,Math.min(85,opts.center[1]))];
            if(opts.zoom!=null)z=Math.min(25,Math.max(0,opts.zoom));
            if(opts.bearing!=null)b=opts.bearing;
            refresh();
        }
        canvas.onwheel=e=>{e.preventDefault();jumpTo({zoom:z-Math.sign(e.deltaY)*.3});};
        canvas.onpointerdown=e=>{drag=e.pointerId;canvas.setPointerCapture(drag);};
        canvas.onpointermove=e=>{if(drag===e.pointerId)jumpTo({center:unproject([canvas.width/2-e.movementX,canvas.height/2-e.movementY])});};
        canvas.onlostpointercapture=()=>{drag=null;};
        const map={project,unproject,jumpTo,easeTo:jumpTo,getZoom:()=>z,getBearing:()=>b,getCenter:()=>({lng:c[0],lat:c[1]}),
            setBearing:bearing=>jumpTo({bearing}),on:(name,fn)=>listeners.set(name,fn),resize:refresh,
            zoomTo:zoom=>jumpTo({zoom}),zoomIn:()=>jumpTo({zoom:z+1}),zoomOut:()=>jumpTo({zoom:z-1}),
            fitBounds:([[w,s],[e,n]],options)=>jumpTo({center:[(w+e)/2,(s+n)/2],bearing:0,
                zoom:Math.min(options.maxZoom,Math.log2(Math.min(canvas.width,canvas.height)*.7/512/Math.max((e-w)/360,(north(n)-north(s))/(2*Math.PI))))})};
        refresh();
        return {map,refresh,setMode(mode){aerial=mode==='Aerial';refresh();},dispose(){version++;cancelAnimationFrame(frame);canvas.remove();}};
    }
    /** One camera is retained when the basemap changes. Never issue archive or network reads for hidden layers. */
    async function create(host, storage, notice,level=0) {
        const {gl,world} = await load();
        if (level>=2) return software(host,world,storage,notice); // NEW
        const protocol = 'region' + Math.random().toString(36).slice(2);
        let map, aerial = false, flat = level===1, generation = 0, missing = false;
        const sync = () => notice((flat ? 'Flat map. ' : '') +
            (aerial && map.getZoom() >= 8 && missing ? missing : ''));
        gl.addProtocol(protocol, async ({url}, abort) => {
            const coords=url.split('://')[1];
            if (coords.startsWith('streets/')) {
                const result=await storage.streets(coords.split('/').slice(1).map(Number));
                return {data:result||new ArrayBuffer(0)};
            }
            const [z,x,y] = coords.split('/').map(Number);
            const data = await storage.read([z,x,y]);
            if (abort.signal.aborted) throw new DOMException('Cancelled','AbortError');
            if (data) return {data};
            return {data:await local('empty.png','arraybuffer',abort.signal)};
        });
        function start(globe) {
            return new gl.Map({container:host,style:style(world,globe),zoom:1,center:[0,15],maxZoom:25,
                maxPitch:0,dragRotate:false,attributionControl:false,renderWorldCopies:false,fadeDuration:0});
        }
        try { map = start(!flat); }
        catch {
            host.replaceChildren(); flat = true;
            try { map = start(false); } catch(error) { gl.removeProtocol(protocol); return software(host,world,storage,notice); }
        }
        map.touchZoomRotate.disableRotation();
        map.on('error', event => {
            if (!flat && /projection|globe|shader/i.test(event.error?.message)) {
                flat = true; map.setProjection({type:'mercator'}); sync();
            }
        });
        async function coverage() {
            const ticket = ++generation;
            if (!aerial || map.getZoom() < 8) { missing = false; sync(); return; }
            // NEW: inspect the actual visible tile set, including rotated and wrapped viewports.
            // Sample every half tile and the viewport edges with public MapLibre APIs.
            const z=Math.min(storage.maxZoom(),Math.floor(map.getZoom()+1)),n=2**z;
            const width=host.clientWidth,height=host.clientHeight,keys=new Map();
            const nx=Math.max(1,Math.ceil(width/128)),ny=Math.max(1,Math.ceil(height/128));
            for(let i=0;i<=nx;i++) for(let k=0;k<=ny;k++) {
                const {lng,lat}=map.unproject([width*i/nx,height*k/ny]);
                const x=((Math.floor((lng+180)/360*n)%n)+n)%n;
                const y=Math.floor((1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2*n);
                if(y>=0 && y<n) keys.set(x+'/'+y,[z,x,y]);
            }
            let count=0;
            const tiles=[...keys.values()];
            // Bound simultaneous decodes even on large high-DPI displays.
            for(let start=0;start<tiles.length;start+=4) {
                if(ticket!==generation) return;
                const data=await Promise.all(tiles.slice(start,start+4).map(tile=>storage.read(tile).catch(()=>null)));
                count+=data.filter(Boolean).length;
            }
            if(ticket===generation) {
                missing=!count?'No local imagery here. Showing map.':count<tiles.length?'Partial aerial coverage. Showing map in gaps.':'';
                sync();
            }
        }
        function refresh() {
            if (map.getLayer('local')) map.removeLayer('local');
            if (map.getSource('regional')) map.removeSource('regional');
            if (aerial) {
                map.addSource('regional',{type:'raster',tiles:[protocol+'://{z}/{x}/{y}'],tileSize:256,minzoom:6,maxzoom:storage.maxZoom()});
                map.addLayer({id:'local',type:'raster',source:'regional',minzoom:6},'border');
            }
            // Local Protomaps and OpenMapTiles archives can supply detailed street and boundary linework.
            const layers=['roads','transportation','boundaries','boundary'];
            for (const name of layers) if(map.getLayer('local-'+name)) map.removeLayer('local-'+name);
            if (map.getSource('streets')) map.removeSource('streets');
            if (storage.streetZoom()>0) {
                map.addSource('streets',{type:'vector',tiles:[protocol+'://streets/{z}/{x}/{y}'],maxzoom:storage.streetZoom()});
                for(const name of layers) {
                    const boundary=name.startsWith('bound');
                    map.addLayer({id:'local-'+name,type:'line',source:'streets','source-layer':name,minzoom:7,
                        paint:{'line-color':boundary?'#806ea5':aerial?'#fff6ce':'#c38c45','line-opacity':.78,
                            'line-width':boundary?1:['interpolate',['linear'],['zoom'],7,.6,15,2,21,4]}});
                }
            }
            void coverage();
        }
        function setMode(mode) {
            aerial = mode === 'Aerial';
            map.setLayoutProperty('overview','visibility',aerial ? 'visible' : 'none');
            map.setPaintProperty('border','line-color',aerial ? '#8b9397' : '#768581');
            refresh();
        }
        if (!map.isStyleLoaded()) await new Promise((resolve,reject)=>{
            const timeout=setTimeout(()=>{map.remove();gl.removeProtocol(protocol);reject(Error('Offline map style timed out.'));},30000);
            map.once('style.load',()=>{clearTimeout(timeout);resolve();});
        });
        map.on('moveend',coverage);
        return {map,setMode,refresh,dispose() { generation++; map.remove(); gl.removeProtocol(protocol); }};
    }
    root.TrellisMap = {create,load}; // CHANGE
})(window);
