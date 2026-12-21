// NEW: desktop-only MapLibre adapter. No remote URLs are passed to the renderer.
(function (root) {
    'use strict';
    const asset = path => new URL('maps/' + path, document.baseURI).href;
    let pending,geography;
    // The 8 MB vector overview is independent of the raster imagery and street archives.
    function loadWorld() {
        geography??=local('world.json','json').catch(error=>{geography=null;throw error;});
        return geography;
    }
    const blank={type:'FeatureCollection',features:[]};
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
        if (!pending) pending = Promise.all([script('maplibre-gl-csp.js'),script('pmtiles.js')])
            .then(() => {
                const gl = root.maplibregl;
                gl.setWorkerUrl(asset('maplibre-gl-csp-worker.js'));
                gl.addProtocol('earth', async ({url}, controller) => {
                    const match = /^earth:\/\/(\d+)\/(\d+)\/(\d+)$/.exec(url);
                    if (!match) throw Error('Invalid overview tile');
                    const [,z,x,y] = match.map(Number);
                    return {data:await local('earth/'+z+'/'+(y*2**z+x)+'.webp','arraybuffer',controller.signal)};
                });
                return {gl};
            }).catch(error => { pending = null; throw error; });
        return pending;
    }
    const mercatorZoom=6;
    // A globe fit must satisfy the four screen edges and the horizon at
    // the same zoom. MapLibre's fitBounds offsets before its globe rescale.
    function fitGlobe(map,points,area,camera,maxZoom,bounds) {
        if (camera.zoom>=mercatorZoom || !map.transform?.setTransitionState) return;
        const tr=map.transform,rad=Math.PI/180,D=tr.cameraToCenterDistance;
        const x=area.x-tr.width/2,y=area.y-tr.height/2;
        const left=area.w/2-x,right=area.w/2+x,top=area.h/2-y,bottom=area.h/2+y;
        const limit=Math.min(maxZoom,mercatorZoom-.001);
        const vertices=points.map(([lng,lat])=>{
            const r=Math.cos(lat*rad);
            return [r*Math.sin(lng*rad),Math.sin(lat*rad),r*Math.cos(lng*rad)];
        });
        // For a north-up perspective globe, screen offset = tangent coordinate
        // / (1/radius + depth/D). Each edge gives a bound on 1/radius.
        function evaluate(lng,lat,outline) {
            const sin=Math.sin(lng*rad),cos=Math.cos(lng*rad),s=Math.sin(lat*rad),c=Math.cos(lat*rad);
            const unit=2*Math.PI*c/512;
            let lo=unit/2**limit,hi=Infinity;
            function edge(a,b) {
                if (b>0) lo=Math.max(lo,a/b);
                else if (b<0) hi=Math.min(hi,a/b);
                else if (a>0) hi=-a;
            }
            for (const [u,v,w] of outline) {
                const east=u*cos-w*sin,forward=u*sin+w*cos;
                const north=v*c-forward*s,dot=forward*c+v*s,depth=(1-dot)/D;
                lo=Math.max(lo,depth/Math.max(.001,dot-.00001));
                edge(-east-left*depth,left);edge(east-right*depth,right);
                edge(north-top*depth,top);edge(-north-bottom*depth,bottom);
            }
            const zoom=Math.max(Math.log2(c),Math.log2(unit/lo));
            if (outline===vertices) return {center:[lng,lat],zoom,bearing:0};
            let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
            for (const [u,v,w] of outline) {
                const east=u*cos-w*sin,forward=u*sin+w*cos;
                const north=v*c-forward*s,dot=forward*c+v*s;
                const k=1/(lo+(1-dot)/D);
                minX=Math.min(minX,east*k);maxX=Math.max(maxX,east*k);
                minY=Math.min(minY,-north*k);maxY=Math.max(maxY,-north*k);
            }
            const error=Math.hypot((minX+maxX-2*x)/area.w,(minY+maxY-2*y)/area.h);

            return {center:[lng,lat],zoom,bearing:0,score:lo*(1+error*2)+4*Math.max(0,lo-hi,lo-2*Math.PI/512)};
        }
        // Search on a bounded sample, then enforce the exact scale limits
        // on the full perimeter so small islands cannot be missed.
        const stride=Math.ceil(vertices.length/512);
        const sample=vertices.filter((_,i)=>i%stride===0);
        let best=evaluate(...camera.center,sample);
        const [[west,south],[east,north]]=bounds;
        const raw=evaluate(root.TrellisSpatial.wrap((west+east)/2),(south+north)/2,sample);
        if (raw.score<best.score) best=raw;
        for (let step=16;step>.0005;step/=2) {
            for (let pass=0;pass<4;pass++) {
                const [lng,lat]=best.center;
                for (const i of [-step,0,step]) for (const j of [-step,0,step]) {
                    if ((!i && !j) || Math.abs(lat+j)>85) continue;
                    const next=evaluate(root.TrellisSpatial.wrap(lng+i),lat+j,sample);
                    if (next.score<best.score) best=next;
                }
                if (best.center[0]===lng && best.center[1]===lat) break;
            }
        }
        return evaluate(...best.center,vertices);
    }
    const projection = { type:['interpolate',['linear'],['zoom'],4,'vertical-perspective',mercatorZoom,'mercator'] };
    function style(world, globe) {
        return {version:8, projection:globe ? projection : {type:'mercator'}, sources:{
            world:{type:'geojson',data:world,maxzoom:8,tolerance:0.6},
            earth:{type:'raster',tiles:['earth://{z}/{x}/{y}'],tileSize:512,maxzoom:5}
        },layers:[
            {id:'sea',type:'background',paint:{'background-color':'#b7d5e1'}},
            {id:'land',type:'fill',source:'world',filter:['==','$type','Polygon'],paint:{'fill-color':'#edf0dd'}},
            {id:'overview',type:'raster',source:'earth',layout:{visibility:'none'},paint:{'raster-fade-duration':180}},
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
        let z=1,b=0,c=[0,15],aerial=false,frame=0,drag,wrapFit=false;
        const rad=Math.PI/180, north=lat=>Math.asinh(Math.tan(Math.max(-85.05112878,Math.min(85.05112878,lat))*rad));
        const size=()=>512*2**z;
        function project(p,offset=0) {
            const x=(p[0]+offset-c[0])*size()/360,y=(north(c[1])-north(p[1]))*size()/(2*Math.PI);
            return {x:canvas.width/2+x*Math.cos(b*rad)+y*Math.sin(b*rad),
                y:canvas.height/2+y*Math.cos(b*rad)-x*Math.sin(b*rad)};
        }
        function unproject(p) {
            const x=p[0]-canvas.width/2,y=p[1]-canvas.height/2;
            return [S.wrap(c[0]+(x*Math.cos(b*rad)-y*Math.sin(b*rad))*360/size()),
                Math.atan(Math.sinh(north(c[1])-(y*Math.cos(b*rad)+x*Math.sin(b*rad))*2*Math.PI/size()))/rad];
        }
        const bounds=new WeakMap();
        function path(ctx,points,fill,extent) {
            let box=bounds.get(points);
            if(!box) {
                let west=180,east=-180,south=90,north=-90;
                for(const [lng,lat] of points) {
                    west=Math.min(west,lng);east=Math.max(east,lng);
                    south=Math.min(south,lat);north=Math.max(north,lat);
                }
                box={west,east,south,north};bounds.set(points,box);
            }
            if(box.east<extent.west || box.west>extent.east || box.north<extent.south || box.south>extent.north) return;
            ctx.beginPath();
            for (const point of points) { const p=project(point,extent.offset);ctx.lineTo(p.x,p.y); }
            if(fill) ctx.fill();
            ctx.stroke();
        }
        // Keep decoded tiles in geographic coordinates, never as a stretched screen snapshot.
        const bitmaps=new Map(), requests=new Map();
        storage.decodeAhead?.(true);
        const fade=root.matchMedia?.('(prefers-reduced-motion: reduce)').matches?0:160;
        let rasterFrame=0,view=[],closed=false,requestedWorld=false;
        function background() {
            if(closed || requestedWorld) return;
            requestedWorld=true;
            loadWorld().then(data=>{
                if(!closed) {world=data;refresh();}
            },()=>{if(!closed) notice('Map overview unavailable.');});
        }
        const base=document.createElement('canvas');
        const overlay=document.createElement('canvas');
        function release(entry) {
            entry?.bitmap?.close();entry?.previous?.close();
        }
        function tiles(worldView) {
            const level=worldView?Math.min(5,Math.floor(z)):Math.min(storage.maxZoom(),Math.floor(z+1));
            const n=2**level, width=size()/n, cx=(c[0]+180)/360*n, cy=(1-north(c[1])/Math.PI)/2*n;
            const radius=Math.hypot(canvas.width,canvas.height)/width/2, result=[];
            for(let y=Math.max(0,Math.floor(cy-radius));y<=Math.min(n-1,Math.floor(cy+radius));y++)
                for(let x=Math.max(wrapFit?-n:0,Math.floor(cx-radius));x<=Math.min(wrapFit?2*n-1:n-1,Math.floor(cx+radius));x++){
                    const tile=[level,(x+n)%n,y],key=(worldView?'earth/':'local/')+[level,x,y].join('/');
                    result.push({tile,x,key,worldView,distance:Math.hypot(cx-x-.5,cy-y-.5)});
                }
            return result.sort((a,b)=>a.distance-b.distance);
        }
        function scheduleRaster() {
            if(!closed && aerial && !rasterFrame) rasterFrame=requestAnimationFrame(paintRaster);
        }
        function paintRaster(now) {
            rasterFrame=0;
            if(!aerial || closed || frame) return;
            ctx.drawImage(base,0,0);
            ctx.save();ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(-b*rad);
            const visible=new Set(view.map(t=>t.key));
            const detail=view.filter(t=>!t.worldView);
            const pending=detail.some(t=>requests.has(t.key));
            const fading=detail.some(t=>now-bitmaps.get(t.key)?.at<fade);
            for(const entry of [...bitmaps.values()].sort((a,b)=>a.tile[0]-b.tile[0])) {
                if(!entry.bitmap || (!visible.has(entry.key) && (entry.worldView || !pending && !fading))) continue;
                const [level,,y]=entry.tile,x=entry.x,n=2**level,w=size()/n;
                const left=(x-(c[0]+180)/360*n)*w,top=(y-(1-north(c[1])/Math.PI)/2*n)*w;
                const edge=Math.hypot(canvas.width,canvas.height)/2;
                if(left>edge || top>edge || left+w< -edge || top+w< -edge) continue;
                ctx.globalAlpha=1;
                if(entry.previous) {
                    if(now-entry.at<fade) ctx.drawImage(entry.previous,left,top,w+.5,w+.5);
                    else { entry.previous.close();entry.previous=null; }
                }
                if(fade && entry.at) ctx.globalAlpha=Math.max(0,Math.min(1,(now-entry.at)/fade));
                ctx.drawImage(entry.bitmap,left,top,w+.5,w+.5);
            }
            ctx.restore();
            ctx.drawImage(overlay,0,0);
            if(fading) scheduleRaster();
            const count=detail.filter(t=>bitmaps.get(t.key)?.bitmap).length;
            if(count || !pending) background();
            notice(!detail.length || count===detail.length?'Flat map':pending || storage.loading?.()?
                'Flat map · Loading imagery…':count?'Flat map · Partial imagery coverage':'Flat map · No local imagery here');
        }
        async function fetchTile(entry,controller) {
            const {tile,key,worldView}=entry, [level,x,y]=tile, {signal}=controller;
            try {
                let bitmap=worldView?null:storage.takeBitmap?.(tile);
                if(!bitmap) {
                    const bytes=worldView?await local('earth/'+level+'/'+(y*2**level+x)+'.webp','arraybuffer',signal):
                        await storage.read(tile,signal);
                    if(signal.aborted) return;
                    bitmap=bytes?await createImageBitmap(new Blob([bytes])):null;
                }
                if(signal.aborted) {bitmap?.close();return;}
                const old=bitmaps.get(key);
                const blend=fade && bitmap && !worldView && [...bitmaps.values()].some(e=>
                    e.bitmap && !e.worldView && e.tile[0]<=level && S.overlaps(tile,e.tile));
                if(blend) old?.previous?.close();else release(old);
                bitmaps.delete(key);
                bitmaps.set(key,{...entry,bitmap,previous:blend?old?.bitmap:null,at:blend?performance.now():0});
                while(bitmaps.size>Math.max(128,view.length)) {
                    const oldest=bitmaps.keys().next().value;
                    release(bitmaps.get(oldest));bitmaps.delete(oldest);
                }
            } catch { /* Keep a prior tile on transient read failure. */ }
            finally {
                if(requests.get(key)===controller) {requests.delete(key);scheduleRaster();}
            }
        }
        function raster() {
            view=aerial?[...tiles(true),...(z>=8?tiles(false):[])]:[];
            const visible=new Set(view.map(t=>t.key));
            for(const [key,controller] of requests) if(!visible.has(key)) {
                controller.abort();requests.delete(key);
            }
            for(const entry of view) {
                const cached=bitmaps.get(entry.key);
                if(cached) { bitmaps.delete(entry.key);bitmaps.set(entry.key,cached); }
                if(cached && !cached.stale || requests.has(entry.key)) continue;
                const controller=new AbortController();
                requests.set(entry.key,controller);void fetchTile(entry,controller);
            }
            if(aerial) paintRaster(performance.now());
        }
        function changed({reset=false,changes=[]}={}) {
            const affected=tile=>reset || changes?.some(c=>c.kind==='aerial' && S.overlaps(c.xyz,tile));
            for(const entry of view) if(!entry.worldView && affected(entry.tile)) {
                requests.get(entry.key)?.abort();requests.delete(entry.key);
            }
            for(const [key,entry] of bitmaps) if(!entry.worldView && affected(entry.tile)) {
                if(reset) {release(entry);bitmaps.delete(key);}
                else entry.stale=true;
            }
            if(!frame) raster();
        }
        function vectors(ctx,fill,offset=0) {
            const radius=Math.hypot(canvas.width,canvas.height)/2+2;
            const extent={offset,west:c[0]-offset-radius*360/size(),east:c[0]-offset+radius*360/size(),
                south:Math.atan(Math.sinh(north(c[1])-radius*2*Math.PI/size()))/rad,
                north:Math.atan(Math.sinh(north(c[1])+radius*2*Math.PI/size()))/rad};
            if (wrapFit && !offset) {
                if (extent.west< -180) vectors(ctx,fill,-360);
                if (extent.east>180) vectors(ctx,fill,360);
            }
            ctx.fillStyle='#edf0dd';ctx.strokeStyle='#768581';
            for(const f of world.features) {
                const g=f.geometry;
                if(g.type==='MultiLineString'){
                    if(z>=5 && z<15){ctx.strokeStyle='#ca984a';for(const line of g.coordinates) path(ctx,line,false,extent);}
                } else for(const rings of g.type==='Polygon'?[g.coordinates]:g.coordinates) path(ctx,rings[0],fill,extent);
            }
        }
        function paint() {
            frame=0;
            if(canvas.width!==host.clientWidth) canvas.width=host.clientWidth;
            if(canvas.height!==host.clientHeight) canvas.height=host.clientHeight;
            if(!canvas.width || !canvas.height) return;
            if(!aerial || z<15) background();
            // Draw directly into the two reusable layers. Copying the display
            // canvas into each layer can force a readback on every camera move.
            if (aerial) for (const layer of [base,overlay]) {
                if (layer.width!==canvas.width) layer.width=canvas.width;
                if (layer.height!==canvas.height) layer.height=canvas.height;
            }
            const land=aerial?base.getContext('2d'):ctx;
            land.fillStyle='#b7d5e1';land.fillRect(0,0,canvas.width,canvas.height);
            vectors(land,true);
            if (aerial) {
                const lines=overlay.getContext('2d');
                lines.clearRect(0,0,overlay.width,overlay.height);
                vectors(lines,false);
            } else notice('Flat map');
            raster();
            listeners.get('move')?.();
        }
        function refresh(){if(!frame) frame=requestAnimationFrame(paint);}
        let animation=0;
        function stop() {cancelAnimationFrame(animation);animation=0;}
        function jumpTo(opts) {
            stop();
            if(opts.center)c=[S.wrap(opts.center[0]),Math.max(-85,Math.min(85,opts.center[1]))];
            if(opts.zoom!=null)z=Math.min(25,Math.max(0,opts.zoom));
            if(opts.bearing!=null)b=opts.bearing;
            refresh();
        }
        function easeTo(opts) {
            if (!(opts.duration>0) || root.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return jumpTo(opts);
            stop();
            const start=performance.now(),origin=c,zoom=z,bearing=b;
            const target=opts.center||c,dx=S.wrap(target[0]-c[0]),dy=north(target[1])-north(c[1]);
            const dz=(opts.zoom??z)-z,db=S.wrap((opts.bearing??b)-b);
            function step(now) {
                const t=Math.max(0,Math.min(1,(now-start)/opts.duration));
                const k=t*t*(3-2*t);
                // Resolve most of a wide pan before the destination fills the screen.
                const pan=dz>0?(1-2**(-dz*k))/(1-2**(-dz)):k;
                c=[S.wrap(origin[0]+dx*pan),Math.atan(Math.sinh(north(origin[1])+dy*pan))/rad];
                z=Math.max(0,Math.min(25,zoom+dz*k));b=bearing+db*k;
                animation=t<1?requestAnimationFrame(step):0;
                refresh();
                if (!animation) listeners.get('moveend')?.();
            }
            animation=requestAnimationFrame(step);
        }
        canvas.onpointerdown=e=>{stop();drag=e.pointerId;canvas.setPointerCapture(drag);};
        canvas.onpointermove=e=>{if(drag===e.pointerId)jumpTo({center:unproject([canvas.width/2-e.movementX,canvas.height/2-e.movementY])});};
        canvas.onlostpointercapture=()=>{drag=null;};
        const map={capabilities:{backend:'Software',vectorStreets:false,moveEnd:false,offsetZoom:false,
            wrapFit(value){if (wrapFit!==value) {wrapFit=value;refresh();}}},
            project:p=>project(p),unproject,jumpTo,easeTo,stop,isEasing:()=>!!animation,getZoom:()=>z,getBearing:()=>b,getCenter:()=>({lng:c[0],lat:c[1]}),
            setBearing:bearing=>jumpTo({bearing}),on:(name,fn)=>listeners.set(name,fn),resize:refresh,
            zoomTo:zoom=>jumpTo({zoom}),zoomIn:()=>jumpTo({zoom:z+1}),zoomOut:()=>jumpTo({zoom:z-1}),
            fitBounds:([[w,s],[e,n]],options)=>easeTo({center:[(w+e)/2,Math.atan(Math.sinh((north(n)+north(s))/2))/rad],bearing:0,duration:options.duration,
                zoom:Math.min(options.maxZoom,Math.log2(Math.min(canvas.width,canvas.height)*.7/512/Math.max((e-w)/360,(north(n)-north(s))/(2*Math.PI))))})};
        refresh();
        return {map,refresh:changed,setMode(mode){aerial=mode==='Aerial';refresh();},dispose(){
            storage.decodeAhead?.(false);
            closed=true;stop();cancelAnimationFrame(frame);cancelAnimationFrame(rasterFrame);
            for(const controller of requests.values()) controller.abort();
            for(const entry of bitmaps.values()) release(entry);
            requests.clear();bitmaps.clear();canvas.remove();
        }};
    }
    /** One camera is retained when the basemap changes. Never issue archive or network reads for hidden layers. */
    async function create(host, storage, notice,level=0) {
        const world=blank;
        if (level>=2) return software(host,world,storage,notice);
        const {gl}=await load();
        const protocol = 'region' + Math.random().toString(36).slice(2);
        let map, aerial=false, flat=level===1, missing='', disposed=false;
        let regionalZoom,streetZoom,empty,requestedWorld=false;
        function background() {
            if(disposed || requestedWorld) return;
            requestedWorld=true;
            loadWorld().then(data=>{
                if(!disposed) map.getSource('world')?.setData(data);
            },()=>{if(!disposed) notice('Map overview unavailable.');});
        }
        const records={regional:new Map(),streets:new Map()};
        const sync=()=>notice((flat?'Flat map. ':'')+(aerial && map.getZoom()>=8 ? missing : ''));
        gl.addProtocol(protocol, async ({url}, {signal}) => {
            const coords=url.split('://')[1], street=coords.startsWith('streets/');
            const key=street?coords.slice(8):coords, tile=key.split('/').map(Number);
            const seen=street?records.streets:records.regional;
            const entry={tile};
            seen.delete(key);seen.set(key,entry);
            if(seen.size>2048) seen.delete(seen.keys().next().value);
            const data=street?await storage.streets(tile,signal):await storage.read(tile,signal);
            if(disposed || signal.aborted || seen.get(key)!==entry) throw new DOMException('Cancelled','AbortError');
            entry.present=!!data;
            if(street) return {data:data||new ArrayBuffer(0)};
            if(data) return {data};
            empty??=local('empty.png','arraybuffer');
            return {data:(await empty).slice(0)};
        });
        function start(globe) {
            return new gl.Map({container:host,style:style(world,globe),zoom:1,center:[0,15],maxZoom:25,
                scrollZoom:false,touchZoomRotate:false,touchPitch:false,
                maxPitch:0,dragRotate:false,attributionControl:false,renderWorldCopies:false,fadeDuration:0});
        }
        try { map = start(!flat); }
        catch {
            host.replaceChildren(); flat = true;
            try { map = start(false); } catch(error) { gl.removeProtocol(protocol); return software(host,world,storage,notice); }
        }
        map.keyboard.disableRotation();
        map.capabilities={backend:'MapLibre',vectorStreets:true,moveEnd:true,offsetZoom:true,
            wrapFit(value){if (map.getRenderWorldCopies()!==value) map.setRenderWorldCopies(value);},
            fitGlobe:(...args)=>flat?undefined:fitGlobe(map,...args),
            // The globe's lower zoom bound varies with latitude, even below getMinZoom().
            globeMinZoom:()=>flat ? null : map.transform.applyConstrain(map.getCenter(),-Infinity).zoom,
            // A burst can cross the boundary before MapLibre renders the next projection.
            usesGlobe:(from,to)=>!flat && (Math.min(from,to)<mercatorZoom || !!map.transform?.isGlobeRendering)};
        map.on('error', event => {
            if (!flat && /projection|globe|shader/i.test(event.error?.message)) {
                flat = true; map.setProjection({type:'mercator'}); sync();
            }
        });
        // Use the same canonical XYZs as the renderer, including rotation and overzoom.
        function visible(id) {
            const raster=id==='regional';
            if(!map.getSource(id) || (raster && !aerial)) return [];
            return map.coveringTiles({tileSize:raster?256:512,roundZoom:raster,
                minzoom:raster?6:0,maxzoom:raster?regionalZoom:streetZoom})
                .map(({canonical:{z,x,y}})=>({z,x,y,key:[z,x,y].join('/')}));
        }
        function updateVisible() {
            if(disposed) return;
            if(!aerial) background();
            missing='';
            for(const id of ['regional','streets']) {
                const tiles=visible(id), reload=[];
                let count=0,waiting=false;
                for(const tile of tiles) {
                    const entry=records[id].get(tile.key);
                    if(entry?.dirty && entry.present!==undefined) {
                        reload.push(tile);
                    }
                    if(entry?.dirty || entry?.present===undefined) waiting=true;
                    else if(entry.present) count++;
                }
                // refreshTiles only acts on renderable tiles. Keep offscreen or
                // still-loading entries dirty until their protocol request starts.
                if(reload.length) map.refreshTiles(id,reload);
                if(id==='regional' && tiles.length && count<tiles.length) {
                    if(waiting || storage.loading?.()) missing='Loading imagery…';
                    else missing=count?'Partial imagery coverage. Showing the overview in gaps.':
                        'No local imagery here. Showing the bundled overview.';
                }
            }
            sync();
        }
        const layers=['roads','transportation','boundaries','boundary'];
        function refresh({reset=false,changes=[]}={}) {
            if(disposed) return;
            if(reset || regionalZoom!==storage.maxZoom()) {
                records.regional.clear();
                if(map.getLayer('local')) map.removeLayer('local');
                if(map.getSource('regional')) map.removeSource('regional');
                regionalZoom=storage.maxZoom();
            }
            if(aerial && !map.getSource('regional')) {
                map.addSource('regional',{type:'raster',tiles:[protocol+'://{z}/{x}/{y}'],tileSize:256,minzoom:6,maxzoom:regionalZoom});
                map.addLayer({id:'local',type:'raster',source:'regional',minzoom:6,
                    paint:{'raster-fade-duration':root.matchMedia?.('(prefers-reduced-motion: reduce)').matches?0:160}},'border');
            }
            if(reset || streetZoom!==storage.streetZoom()) {
                records.streets.clear();
                for(const name of layers) if(map.getLayer('local-'+name)) map.removeLayer('local-'+name);
                if(map.getSource('streets')) map.removeSource('streets');
                streetZoom=storage.streetZoom();
            }
            if(streetZoom>0 && !map.getSource('streets')) {
                map.addSource('streets',{type:'vector',tiles:[protocol+'://streets/{z}/{x}/{y}'],maxzoom:streetZoom});
                for(const name of layers) {
                    const boundary=name.startsWith('bound');
                    map.addLayer({id:'local-'+name,type:'line',source:'streets','source-layer':name,minzoom:7,
                        paint:{'line-color':boundary?'#806ea5':aerial?'#fff6ce':'#c38c45','line-opacity':.78,
                            'line-width':boundary?1:['interpolate',['linear'],['zoom'],7,.6,15,2,21,4]}});
                }
            }
            for(const {kind,xyz} of changes||[]) {
                if(kind==='streets') {
                    const entry=records.streets.get(xyz.join('/'));
                    if(entry) entry.dirty=true;
                } else {
                    for(const entry of records.regional.values())
                        if(root.TrellisSpatial.overlaps(xyz,entry.tile)) entry.dirty=true;
                }
            }
            updateVisible();
        }
        function setMode(mode) {
            aerial=mode==='Aerial';
            for(const name of ['overview','local']) if(map.getLayer(name))
                map.setLayoutProperty(name,'visibility',aerial?'visible':'none');
            map.setPaintProperty('border','line-color',aerial?'#8b9397':'#768581');
            for(const name of ['local-roads','local-transportation']) if(map.getLayer(name))
                map.setPaintProperty(name,'line-color',aerial?'#fff6ce':'#c38c45');
            refresh();
        }
        if (!map.isStyleLoaded()) await new Promise((resolve,reject)=>{
            const timeout=setTimeout(()=>{map.remove();gl.removeProtocol(protocol);reject(Error('Offline map style timed out.'));},30000);
            map.once('style.load',()=>{clearTimeout(timeout);resolve();});
        });
        map.on('movestart',()=>{missing='';sync();});
        map.on('moveend',()=>{
            if(map.getZoom()<15) background();
            updateVisible();
        });
        map.on('idle',()=>{background();updateVisible();});
        return {map,setMode,refresh,dispose() { disposed=true;map.remove();gl.removeProtocol(protocol); }};
    }
    root.TrellisMap = {create,load:async()=>({...await load(),world:await loadWorld()}),loadArchives:load};
})(window);
