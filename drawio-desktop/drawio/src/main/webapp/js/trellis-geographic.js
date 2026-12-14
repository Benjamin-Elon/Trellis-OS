// NEW: MapLibre owns the camera in geographic mode. Draw.io remains the only editable surface.
(function (root) {
    'use strict';
    const S = root.TrellisSpatial, modes = ['Diagram','Map','Aerial'];
    function el(parent,tag,cls,text) {
        const child = document.createElement(tag);
        if (cls) child.className = cls;
        if (text) child.textContent = text;
        parent.append(child); return child;
    }
    function button(parent,title,action) {
        const b = el(parent,'button','',title); b.type = 'button'; b.onclick = action; return b;
    }
    const pageId = page => String(page?.getId?.() ?? page?.id ?? '');
    function install(ui,notify) {
        const graph = ui.editor.graph;
        if (graph.__trellisGeographic) {
            if (notify) graph.__trellisGeographic.notify = notify;
            return graph.__trellisGeographic;
        }
        const box = graph.container, view = graph.view, model = graph.getModel();
        if (!box?.parentNode || !view || !root.TrellisPreferences) return;
        const preferences = root.TrellisPreferences.install(ui);
        const personal = () => preferences.bucket('appearance',[],{global:true});
        const controls = new Set(), cleanup = [], snapshots = new Map();
        let mode = 'Diagram', session, disposed = false, switching = false;
        const active = () => mode !== 'Diagram';
        const editing = () => session?.edit || null;
        const users = () => graph.__trellisUsers || root.Trellis?.users;
        const projectId = () => users()?.getDiagramKey?.({create:false}) || '';
        function permitted() {
            const access = users();
            const current = access?.getCurrentUser?.();
            return !!access && (!access.isEnabled() || !!current?.id && !current.pending);
        }
        function canPlace(item) {
            const access = users();
            if (!permitted() || !graph.isEnabled()) return false;
            if (!access.isEnabled()) return true;
            if (item.cell.getAttribute('trellis_geographic_publication') && item.cell.getAttribute('trellis_owner_user_id')!==access.getCurrentUser()?.id) return false;
            return access.canEditCell(item.cell);
        }
        function listen(target,event,fn) {
            target?.addListener?.(event,fn); cleanup.push(()=>target?.removeListener?.(fn));
        }
        function mount(parent,onChange) {
            const field = el(parent,'div','trellis-map-selector');
            el(field,'span','','Canvas view');
            const group = el(field,'div');
            group.setAttribute('role','group'); group.setAttribute('aria-label','Canvas view');
            const buttons = modes.map(value=>button(group,value,()=>choose(value)));
            const update = () => {
                buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(mode===modes[i])));
                onChange?.(mode);
            };
            controls.add(update); update();
            return ()=>{controls.delete(update);field.remove();};
        }
        function choose(value) {
            if (modes.includes(value)) {
                if ((value==='Diagram')!==!active() && root.Trellis?.interactionModes?.getActive?.()) return navigate(()=>choose(value)); // NEW
                personal().patch({canvasView:value});
                apply(value);
            }
        }
        function snapshot() {
            const page = ui.currentPage;
            if (!snapshots.has(page)) snapshots.set(page,{scale:view.scale,x:view.translate.x,y:view.translate.y,
                left:box.scrollLeft,top:box.scrollTop,selection:graph.getSelectionCells()});
        }
        function restore() {
            const state = snapshots.get(ui.currentPage);
            if (!state) return;
            view.scaleAndTranslate(state.scale,state.x,state.y);
            box.scrollLeft=state.left; box.scrollTop=state.top;
            graph.setSelectionCells(state.selection.filter(c=>model.contains(c)));
        }
        /** Only ancestors and descendants of the selected garden can participate in draw.io hit testing. */
        function inside(cell, parent) {
            if (!parent) return false;
            for (let cur=cell;cur;cur=cur.parent) if (cur===parent) return true;
            return false;
        }
        for (const name of ['isCellVisible','isCellSelectable','isCellMovable','isCellEditable','isCellResizable','isCellDeletable','isCellConnectable']) {
            const base = graph[name];
            if (!base) continue;
            const guard = graph[name] = function(cell) {
                if (active() && !switching && cell) {
                    const target = editing();
                    if (name==='isCellVisible') {
                        if (cell.parent && !inside(cell,target) && !inside(target,cell)) return false;
                    } else if (!inside(cell,target) || cell===target && !['isCellSelectable','isCellEditable'].includes(name)) return false;
                }
                return base.apply(this,arguments);
            };
            cleanup.push(()=>{if(graph[name]===guard) graph[name]=base;});
        }
        // Keep ordinary graph creation within the selected garden. Overview navigation has no insertion target.
        const originalAdd=graph.addCells, originalMove=graph.moveCells;
        graph.addCells=function(cells,parent) {
            if (active() && !switching) { // CHANGE: preserve draw.io's metadata layer for login, history and project preferences.
                const garden=editing();
                if (!garden || cells?.some(S.garden)) return [];
                if (!parent || parent===graph.getDefaultParent()) {
                    const args=Array.from(arguments);
                    args[1]=garden;
                    return originalAdd.apply(this,args);
                }
                if (!inside(parent,garden)) return [];
            }
            return originalAdd.apply(this,arguments);
        };
        graph.moveCells=function(cells,dx,dy,clone,target) {
            if (active() && !switching && (!editing() || target && !inside(target,editing()) ||
                (cells||[]).some(cell=>cell===editing() || !inside(cell,editing())))) return [];
            return originalMove.apply(this,arguments);
        };
        cleanup.push(()=>{graph.addCells=originalAdd;graph.moveCells=originalMove;});
        // NEW: Close guarded tools through their existing save/discard flow before changing gardens.
        let epoch=0, transition=false, placing=null;
        function navigate(action) {
            if (transition) return;
            const current=session, modes=root.Trellis?.interactionModes, irrigation=graph.__trellisIrrigationPlanner;
            if (!modes?.getActive?.() && !irrigation?.isIrrigationModeActive?.()) return action();
            transition=true;
            const close=async()=>{
                if (modes?.getActive?.()) {
                    const ok=await (modes.closeActiveAsync?.('garden-change') ?? modes.closeActive('garden-change'));
                    if (!ok) return false;
                }
                if (irrigation?.isIrrigationModeActive?.()) await irrigation.closeIrrigationMode();
                return !irrigation?.isIrrigationModeActive?.();
            };
            return close().then(ok=>{
                transition=false;
                if (current!==session) return;
                if (ok) return action();
                if (current?.target) focus(current.target,true);
            }).catch(error=>{transition=false;ui.handleError?.(error);});
        }
        function gardenOf(cell) {
            for(let c=cell;c;c=c.parent) if(S.garden(c)) return c;
            return null;
        }
        // Inspect the whole native transaction after reparenting, before mxGraph publishes it to undo/autosave.
        function validateGardenEdit(_,event) {
            if (!active() || switching || model.updateLevel || ui.openingFile || ui.__trellisDocumentResetDepth ||
                graph.__trellisSharingApplying || graph.__trellisLocalViewChanging || graph.__ccHistoryRestoring) return;
            const edit=event.getProperty('edit'), target=placing||editing();
            if (!edit?.changes?.length || edit.undone || edit.redone) return;
            const invalid=edit.changes.some(change=>{
                const cell=change.child||change.cell;
                if (!cell) return false;
                const oldParent=change.child && change.previous;
                const garden=gardenOf(cell)||gardenOf(oldParent);
                if (!garden && !change.child && !cell.vertex && !cell.edge) return false;
                if (!permitted() || !target || garden!==target) return true;
                if (change.child && (cell===target || oldParent && !inside(oldParent,target) ||
                    cell.parent && !inside(cell.parent,target))) return true;
                if (cell===target && change.geometry) return true;
                return [cell.source,cell.target].some(end=>end && !inside(end,target));
            });
            if (!invalid) return;
            edit.__trellisUsersRejected=true; edit.ignoreEdit=true;
            edit.__trellisUsersRejectedReason='This tool belongs to another garden. Reopen it in the selected garden.';
            for (let i=edit.changes.length-1;i>=0;i--) edit.changes[i].execute();
            edit.changes.length=0;
            session.notice.textContent=edit.__trellisUsersRejectedReason;
            graph.refresh();
        }
        listen(model,'endUpdate',validateGardenEdit);
        // Route native view commands through the geographic camera and restore the exact original methods on disposal.
        function cameraCommand(name,command,receiver=graph) {
            const original=receiver[name];
            if (typeof original!=='function') return;
            const routed=receiver[name]=function(...args) {
                if (!active() || switching) return original.apply(this,args);
                if (session?.engine) command(session.engine.map,...args);
            };
            cleanup.push(()=>{if(receiver[name]===routed)receiver[name]=original;});
        }
        function cameraScale(map,value) {
            if (Number.isFinite(value) && value>0) map.jumpTo({zoom:S.zoom(session.target?.a.lat??map.getCenter().lat,value)});
        }
        // NEW: fast zoom and Fit Window take separate EditorUi paths.
        cameraCommand('lazyZoom',(map,zoomIn,_ignore,_delay,factor)=>{
            const step=Number(factor)>0 ? Number(factor) : graph.zoomFactor||1.2;
            map.jumpTo({zoom:map.getZoom()+(zoomIn?1:-1)*Math.log2(step)});
        });
        cameraCommand('fitDiagramToWindow',()=>fit(session.items.filter(i=>i.a)),ui);
        cameraCommand('resetScrollbars',()=>draw(),ui);
        box.addEventListener('scroll',draw);
        cleanup.push(()=>box.removeEventListener('scroll',draw));
        cameraCommand('zoomTo',cameraScale);
        cameraCommand('zoomActual',map=>cameraScale(map,1));
        cameraCommand('zoom',(map,factor)=>map.jumpTo({zoom:map.getZoom()+Math.log2(factor)}));
        for (const [name,sign] of [['zoomIn',1],['zoomOut',-1]]) cameraCommand(name,map=>{
            map.jumpTo({zoom:map.getZoom()+sign*Math.log2(graph.zoomFactor||1.2)});
        });
        for(const name of ['fit','fitPages','fitWindow','center']) cameraCommand(name,()=>fit(session.items.filter(i=>i.a)));
        cameraCommand('centerCell',(map,cell)=>{
            const item=session.items.find(i=>i.cell===gardenOf(cell) && i.a);
            if (item) focus(item);
        });
        function cameraState(s) {
            const map=s.engine.map, c=map.getCenter();
            return {center:[S.wrap(c.lng),c.lat],bearing:map.getBearing(),zoom:map.getZoom(),
                page:pageId(s.target?.page),garden:s.target?.cell.id,anchor:s.target?.a};
        }
        function remember(s) {
            if (s!==session || !permitted() || !s.engine || s.placement || !s.target?.a || !s.camera) return; // CHANGE
            try { s.camera.assertOwner?.(); } catch { return; } // NEW: late move events must never write a departing user's coordinates or block teardown.
            s.camera.patch({view:cameraState(s)}); // CHANGE
        }
        function updateEdit(next) {
            const s = session;
            if (!s || s.edit === next) return;
            if (!next) s.drag=null;
            graph.stopEditing(false);
            epoch++; s.edit = next; graph.clearSelection();
            if (next) graph.__trellisModules?.clusters?.revealCell(next);
            box.classList.toggle('trellis-map-browse',!next);
            graph.refresh();
            if (next) graph.setSelectionCell(next);
            api.notify?.();
        }
        function leave(returnView=true) {
            const s = session;
            if(returnView && s) remember(s); // NEW
            epoch++; session=null; mode='Diagram';
            if (!s) return;
            s.placement?.dispose(); // NEW
            s.resize?.disconnect(); cancelAnimationFrame(s.sizeFrame); s.off?.(); s.disconnectDirectory?.(); // CHANGE
            s.storage?.dispose(); s.engine?.dispose();
            clearTimeout(s.timer);clearTimeout(s.recovery); cancelAnimationFrame(s.frame);
            box.removeEventListener('wheel',wheel,true);
            box.classList.remove('trellis-map-live','trellis-map-browse');
            s.host.remove(); s.hud.remove();
            if (s.background) s.background.style.display = s.display;
            if (returnView) { graph.refresh(); restore(); }
            snapshots.clear(); api.notify?.();
        }
        function apply(value) {
            if (disposed) return;
            if (!modes.includes(value)) value='Diagram';
            if (value!==mode) {
                if (value==='Diagram') leave();
                else {
                    mode=value;
                    if (!session) {
                        const pending=start(), owner=session;
                        pending.catch(error=>{ if(owner===session && active()) failed(error); });
                    }
                    else session.engine?.setMode(mode);
                }
            }
            api.refreshControls();
        }
        function failed(e) {
            leave(); api.refreshControls(); // CHANGE: transient graphics failure must not overwrite personal preferences.
            ui.editor.setStatus?.('Map unavailable. '+e.message);
            ui.handleError?.(e);
        }
        function measure(s) {
            const rect = box.getBoundingClientRect(), parent = box.parentNode.getBoundingClientRect();
            for (const node of [s.host,s.hud]) Object.assign(node.style,{
                left:rect.left-parent.left+'px',top:rect.top-parent.top+'px',width:box.clientWidth+'px',height:box.clientHeight+'px'
            });
            s.engine?.map.resize(); draw();
        }
        async function start(level=0) {
            snapshot();
            const host = document.createElement('div'), hud = document.createElement('div');
            host.className='trellis-map-host'; hud.className='trellis-map-hud trellis-surfaces';
            box.before(host); box.after(hud);
            const s = session = {actor:users()?.getCurrentUser?.()?.id,document:model.getRoot(),level,host,hud, // CHANGE
                previews:new WeakMap(),items:[],communities:[],projects:[],background:view.getBackgroundPane?.(),
                canvas:el(hud,'canvas'),pins:el(hud,'div'), collapsed:false,grouped:false,edit:null};
            s.display = s.background?.style.display;
            if (s.background) s.background.style.display='none';
            const panel = s.panel = el(hud,'aside','trellis-map-explore');
            panel.setAttribute('aria-label','Explore gardens');
            const head = el(panel,'div','trellis-map-row');
            el(head,'strong','','Explore');
            button(head,'×',()=>{panel.hidden=true;closePlacement(s);}).setAttribute('aria-label','Hide Explore');
            s.tree=el(panel,'div'); s.form=el(panel,'div');
            s.locationStatus=el(panel,'small','trellis-location-status'); // NEW
            s.locationStatus.setAttribute('role','status');
            s.notice=el(hud,'div','trellis-map-notice'); s.notice.setAttribute('role','status');
            s.credit=el(hud,'div','trellis-map-credit');
            const tools = el(hud,'div','trellis-map-tools');
            button(tools,'Explore',()=>{panel.hidden=!panel.hidden;if(panel.hidden)closePlacement(s);draw();});
            button(tools,'−',()=>s.engine?.map.zoomOut()).setAttribute('aria-label','Zoom out');
            button(tools,'+',()=>s.engine?.map.zoomIn()).setAttribute('aria-label','Zoom in');
            button(tools,'Fit',()=>fit(s.items.filter(i=>i.a)));
            button(tools,'Diagram',()=>choose('Diagram'));
            s.resize=new ResizeObserver(()=>{ // CHANGE: resizing MapLibre inside observer delivery can re-enter draw.io layout.
                if (s!==session || s.sizeFrame) return;
                s.sizeFrame=requestAnimationFrame(()=>{
                    s.sizeFrame=0;
                    if(s===session) measure(s);
                });
            });
            s.resize.observe(box);
            box.classList.add('trellis-map-live','trellis-map-browse');
            box.addEventListener('wheel',wheel,{capture:true,passive:false});
            collect();
            s.storage = root.TrellisMapStorage.create(ui,panel,()=>s.items,()=>s.engine?.refresh(),()=>session===s && permitted());
            measure(s);
            const engine = await root.TrellisMap.create(host,s.storage,text=>{s.notice.textContent=text;},level);
            if (s!==session) {engine.dispose();return;}
            s.engine=engine;
            const map = engine.map;
            map.on('move',draw);
            map.on('moveend',draw);
            // NEW: give MapLibre a chance to restore its context before dropping to flat or software.
            map.on('webglcontextrestored',()=>{clearTimeout(s.recovery);s.recovery=null;if(s===session) draw();});
            map.on('webglcontextlost',()=>{
                if(s!==session || s.recovery) return;
                s.recovery=setTimeout(()=>{
                    if(s!==session) return;
                    const nextMode=mode, level=(s.level||0)+1;
                    leave();
                    if(level>2) {failed(Error('Graphics context lost.'));return;}
                    mode=nextMode; start(level).catch(error=>{if(session?.level===level)failed(error);});
                },2000);
            });
            engine.setMode(mode);
            const item = s.items.find(i=>i.a && graph.getSelectionCells().some(c=>inside(c,i.cell))) ||
                s.items.find(i=>i.a && i.page===ui.currentPage);
            s.camera=projectId() && preferences.bucket('map-camera',[],{pageId:'project'}); // NEW
            const saved=s.camera && s.camera.read('view',null);
            const prior=saved && s.items.find(i=>i.a && i.cell.id===saved.garden && pageId(i.page)===saved.page);
            if (prior && prior.page===ui.currentPage && prior.a.lat===saved.anchor?.lat && prior.a.lng===saved.anchor?.lng && prior.a.bearing===saved.anchor?.bearing && Array.isArray(saved.center) && saved.center.every(Number.isFinite) && Number.isFinite(saved.zoom)) {
                s.target=prior; map.jumpTo(saved); tree();
            } else if (item) focus(item); else fit(s.items.filter(i=>i.a));
            map.on('moveend',()=>remember(s));
            s.off=root.trellisGardenCommunities?.onStatus?.(()=>{if(session===s) loadDirectory(s);});
            const reconnect=()=>loadDirectory(s); // NEW
            root.addEventListener('online',reconnect);root.addEventListener('offline',reconnect);
            s.disconnectDirectory=()=>{root.removeEventListener('online',reconnect);root.removeEventListener('offline',reconnect);};
            loadDirectory(s);
            draw(); // Positions are derived from the currently authorised project only.
        }
        function collect() {
            const s=session;
            if (!s) return;
            const access = permitted(), previous=s.target?.a;
            s.items=S.entries(ui,cell=>access && !graph.__trellisSharing?.isPendingCell?.(cell)); // CHANGE
            s.target=s.items.find(i=>i.cell===s.target?.cell && i.a && i.page===ui.currentPage);
            if (!s.target && s.edit) updateEdit(null);
            if (s.target && previous && (previous.lng!==s.target.a.lng || previous.lat!==s.target.a.lat || previous.bearing!==s.target.a.bearing)) {
                const a=s.target.a;
                s.engine?.map.jumpTo({center:[a.lng,a.lat],bearing:a.bearing});
            }
            if (!access) { s.previews=new WeakMap(); s.projects=[]; s.communities=[]; closePlacement(s); } // CHANGE
            s.storage?.reconcile(); tree(); draw();
        }
        function changePage(item) {
            if (ui.currentPage===item.page) return;
            switching=true;
            try {
                updateEdit(null); restore();
                ui.selectPage(item.page);
                if (ui.currentPage!==item.page) throw Error('Cannot open that page.');
                snapshot();
            } finally { switching=false; }
            collect();
        }
        function focus(item,approved=false) {
            if (!approved && session?.edit && item?.cell!==session.edit) return navigate(()=>focus(item,true)); // NEW
            const s=session;
            if (!s || !item?.a || !permitted()) return;
            if (s.placement) closePlacement(s); // NEW
            changePage(item);
            const target=s.items.find(i=>i.cell===item.cell || i.page===item.page && i.cell.id===item.cell.id);
            if (!target?.a) return;
            s.target=target;
            const a=target.a;
            s.engine?.map.jumpTo({center:[a.lng,a.lat],zoom:S.zoom(a.lat,1),bearing:a.bearing});
            tree(); draw();
        }
        function fit(items) {
            const map = session?.engine?.map, bounds=S.extent(items.flatMap(S.corners));
            if (!map || !bounds) return;
            map.fitBounds(bounds,{padding:Math.min(64,box.clientWidth/5,box.clientHeight/5),maxZoom:23,duration:450});
        }
        /** Correct for any scroll compensation applied by the draw.io page layout. */
        function align(s,point,scale) {
            const cell=s.edit,g=cell.geometry;
            let x=g.x+g.width/2,y=g.y+g.height/2;
            for(let p=cell.parent;p?.geometry;p=p.parent){x+=p.geometry.x;y+=p.geometry.y;}
            const tx=(point.x+box.scrollLeft)/scale-x, ty=(point.y+box.scrollTop)/scale-y;
            if(Math.abs(view.scale-scale)>1e-8 || Math.abs(tx-view.translate.x)*scale>.05 || Math.abs(ty-view.translate.y)*scale>.05){
                view.scaleAndTranslate(scale,tx,ty);
                const state=view.getState(cell);
                if (state) {
                    const dx=point.x+box.scrollLeft-state.getCenterX(),dy=point.y+box.scrollTop-state.getCenterY();
                    if(Math.abs(dx)>.25 || Math.abs(dy)>.25) view.setTranslate(view.translate.x+dx/scale,view.translate.y+dy/scale);
                }
            }
        }
        // The native graph owns object drags. Drag empty space or use the middle button to pan the shared camera.
        function pointerDown(e) {
            if (!editing() || !session?.engine || e.button!==0 && e.button!==1) return;
            const rect=box.getBoundingClientRect();
            const first=session.drag; // NEW: keep two-finger gestures on the shared map camera.
            if (e.pointerType==='touch' && first?.touch && first.id!==e.pointerId) {
                e.preventDefault();e.stopImmediatePropagation();box.setPointerCapture(e.pointerId);
                first.second={id:e.pointerId,x:e.clientX,y:e.clientY};
                return;
            }
            if (e.button===0 && graph.getCellAt(e.clientX-rect.left+box.scrollLeft,e.clientY-rect.top+box.scrollTop)) return;
            e.preventDefault();e.stopImmediatePropagation();
            box.setPointerCapture(e.pointerId);
            session.drag={id:e.pointerId,x:e.clientX,y:e.clientY,touch:e.pointerType==='touch'};
        }
        function pointerMove(e) {
            const drag=session?.drag;
            if (!drag || drag.id!==e.pointerId && drag.second?.id!==e.pointerId) return;
            if (drag.second) {
                e.preventDefault();e.stopImmediatePropagation();
                const other=drag.second,map=session.engine.map,r=box.getBoundingClientRect();
                const distance=()=>Math.max(1,Math.hypot(drag.x-other.x,drag.y-other.y));
                const before=distance(), point=drag.id===e.pointerId?drag:other;
                const around=map.unproject([(drag.x+other.x)/2-r.left,(drag.y+other.y)/2-r.top]);
                point.x=e.clientX;point.y=e.clientY;
                map.zoomTo(map.getZoom()+Math.log2(distance()/before),{around,duration:0});return;
            }
            e.stopImmediatePropagation();
            const map=session.engine.map;
            const p=map.unproject([box.clientWidth/2+drag.x-e.clientX,box.clientHeight/2+drag.y-e.clientY]);
            drag.x=e.clientX;drag.y=e.clientY;
            map.jumpTo({center:p});
        }
        const endDrag=()=>{if(session)session.drag=null;};
        for(const [event,fn] of [['pointerdown',pointerDown],['pointermove',pointerMove],['lostpointercapture',endDrag]]) {
            box.addEventListener(event,fn,true);
            cleanup.push(()=>box.removeEventListener(event,fn,true));
        }
        function wheel(e) {
            const map=session?.engine?.map;
            if (!map || !editing()) return;
            e.preventDefault();e.stopImmediatePropagation();
            const r=box.getBoundingClientRect();
            map.zoomTo(map.getZoom()-Math.sign(e.deltaY)*.25,{around:map.unproject([e.clientX-r.left,e.clientY-r.top]),duration:90});
        }

        /** Render each permitted neighbour once using the same isolated draw.io exporter as field mode. */ // NEW
        function previewGarden(ctx,item,point,scale,bearing) {
            const s=session, exporter=root.TrellisFieldRuntime?.renderGarden;
            if (!exporter || !root.Graph) return false;
            let saved=s.previews.get(item.cell);
            if (!saved) {
                saved={}; s.previews.set(item.cell,saved);
                try {
                    const drawing=[];
                    function visit(cell) {
                        if (cell.visible===false || graph.__trellisSharing?.isPendingCell?.(cell)) return;
                        drawing.push(cell);
                        for(const child of cell.children||[]) visit(child);
                    }
                    visit(item.cell);
                    const {svg,x,y}=exporter(graph,drawing);
                    // An SVG used as an image is passive and must not load external resources.
                    for(const node of svg.querySelectorAll('script,foreignObject')) node.remove();
                    for(const image of svg.querySelectorAll('image')) {
                        const href=image.getAttribute('href')||image.getAttributeNS('http://www.w3.org/1999/xlink','href')||'';
                        if(!href.startsWith('data:image/')) image.remove();
                    }
                    const width=parseFloat(svg.getAttribute('width')),height=parseFloat(svg.getAttribute('height'));
                    if(!(width>0 && height>0)) return false;
                    const image=new Image();
                    image.onload=()=>{if(session===s && s.previews.get(item.cell)===saved) {
                        Object.assign(saved,{image,width,height,x,y});draw();
                    }};
                    image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(svg));
                } catch {return false;}
            }
            if (!saved.image) return false;
            ctx.save();ctx.translate(point.x,point.y);ctx.rotate((item.a.bearing-bearing)*Math.PI/180);
            ctx.scale(scale,scale);ctx.drawImage(saved.image,-saved.x,-saved.y,saved.width,saved.height);ctx.restore();
            return true;
        }
        /** Paint neighbouring diagrams as read-only geometry. Keep their children out of the live graph model. */
        function paintGarden(ctx,item,point,scale,bearing) {
            if (previewGarden(ctx,item,point,scale,bearing)) return; // NEW
            const g=item.cell.geometry;
            ctx.save(); ctx.translate(point.x,point.y); ctx.rotate((item.a.bearing-bearing)*Math.PI/180);
            ctx.scale(scale,scale); ctx.translate(-g.width/2,-g.height/2);
            function paint(cell,depth) {
                const r=cell.geometry;
                if (!r || cell.edge || cell.visible===false) return;
                ctx.save();
                if (depth) ctx.translate(r.x,r.y);
                const style=String(cell.style||'');
                const angle=Number(/(?:^|;)rotation=([-.\d]+)/.exec(style)?.[1]||0);
                if (angle) {
                    ctx.translate(r.width/2,r.height/2);ctx.rotate(angle*Math.PI/180);ctx.translate(-r.width/2,-r.height/2);
                }
                ctx.fillStyle=/(?:^|;)fillColor=(#[a-f\d]{6})/i.exec(style)?.[1] || (depth?'#80b69370':'#d9edcd80');
                ctx.strokeStyle='#286349';ctx.lineWidth=1/scale;
                ctx.beginPath();
                if (/ellipse/.test(style)) ctx.ellipse(r.width/2,r.height/2,r.width/2,r.height/2,0,0,2*Math.PI);
                else ctx.rect(0,0,r.width,r.height);
                ctx.fill();ctx.stroke();
                if (scale*Math.max(r.width,r.height)>4) for (const child of cell.children || []) paint(child,depth+1);
                ctx.restore();
            }
            paint(item.cell,0);ctx.restore();
        }
        function draw() {
            if (!session?.engine || session.frame) return;
            session.frame=requestAnimationFrame(render);
        }
        function render() {
            const s=session;
            if (!s?.engine) return;
            s.frame=0;
            if (switching) return;
            const map=s.engine.map,z=map.getZoom(),w=box.clientWidth,h=box.clientHeight;
            if (!permitted() && s.items.length) {collect();return;}
            if (!w || !h) return;
            const items=s.items.filter(i=>i.a), focusItem=s.target;
            const project=s.projects.find(p=>p.diagramId===projectId());
            const title=project?.name || ui.getCurrentFile?.()?.getTitle?.() || 'Current project';
            const community=s.communities.find(c=>c.gardens.some(p=>p.diagramId===projectId() && p.joined));
            const visible = coord => z>=6 || !map.transform?.isLocationOccluded?.(root.maplibregl.LngLat.convert(coord)); // Suppress far-side pins during the transition.
            const projectPoint = coord => {
                const centre=map.getCenter().lng;
                return map.project([centre+S.wrap(coord[0]-centre),coord[1]]);
            };
            const usableWidth=Math.max(1,w-(s.panel.hidden?0:s.panel.offsetWidth+24)), usableHeight=Math.max(1,h-96);
            function occupancy(points) {
                if (!points.length || points.some(c=>!visible(c))) return Infinity;
                const screen=points.map(projectPoint), xs=screen.map(p=>p.x),ys=screen.map(p=>p.y);
                return Math.max((Math.max(...xs)-Math.min(...xs))/usableWidth,(Math.max(...ys)-Math.min(...ys))/usableHeight);
            }
            const scale=S.scale(focusItem?.a.lat??map.getCenter().lat,z);
            const points=items.flatMap(S.corners),bounds=S.extent(points);
            s.collapsed=S.collapse(s.collapsed,scale,occupancy(points));
            const published=c=>c.gardens.flatMap(p=>p.diagramId===projectId()?[]:
                (p.mapPreviews||[]).map(mapPreview=>({diagramId:p.diagramId,name:p.name,mapPreview})));
            const previews=s.communities.flatMap(published);
            const group=community?published(community):[];
            const groupPoints=group.map(p=>[p.mapPreview.lng,p.mapPreview.lat]).concat(points);
            s.grouped=group.length>0 && s.collapsed && S.collapse(s.grouped,scale,occupancy(groupPoints));
            s.credit.textContent=[s.locationStatus.textContent,mode==='Aerial'?'NASA Earth Observatory · Natural Earth':'Natural Earth',...(s.storage.credits?.()||[])].filter(Boolean).join(' · '); // CHANGE
            const centre=focusItem && projectPoint([focusItem.a.lng,focusItem.a.lat]);
            const radius=focusItem && Math.hypot(focusItem.cell.geometry.width,focusItem.cell.geometry.height)*scale/2;
            s.placement?.render(); // NEW
            if (!s.placement && focusItem && !s.collapsed && scale>=.08 && z>=6 && centre.x>=-radius && centre.x<=w+radius && centre.y>=-radius && centre.y<=h+radius) {
                if (Math.abs(S.wrap(map.getBearing()-focusItem.a.bearing))>.001) map.setBearing(focusItem.a.bearing);
                updateEdit(focusItem.cell);
                align(s,projectPoint([focusItem.a.lng,focusItem.a.lat]),scale);
            } else if (s.edit) navigate(()=>updateEdit(null)); // CHANGE
            s.canvas.width=w; s.canvas.height=h;
            const ctx=s.canvas.getContext('2d'), placed=[];
            s.pins.replaceChildren();
            function pin(coord,label,kind,action) {
                if (!visible(coord)) return;
                const {x,y}=projectPoint(coord);
                if (x<0 || y<0 || x>w || y>h) return;
                const b=button(s.pins,label,action);b.classList.add('trellis-map-pin');b.dataset.kind=kind;b.title=label; // CHANGE: preserve factory classes.
                b.setAttribute('aria-label',label);
                if (placed.some(p=>Math.abs(p.x-x)<115 && Math.abs(p.y-y)<21)) b.textContent='';
                b.style.left=x+'px';b.style.top=y+'px';placed.push({x,y});
            }
            function middle(b) {return [(b[0][0]+b[1][0])/2,(b[0][1]+b[1][1])/2];}
            if (s.grouped) pin(middle(S.extent(groupPoints)),community.name,'community',()=>map.fitBounds(S.extent(groupPoints),{maxZoom:14,padding:45}));
            else if (s.collapsed && bounds) pin(middle(bounds),title,'project',()=>focus(focusItem||items[0]));
            else for (const item of items) {
                if (s.edit===item.cell) continue;
                const coord=[item.a.lng,item.a.lat],point=projectPoint(coord),k=S.scale(item.a.lat,z);
                const g=item.cell.geometry,r=Math.hypot(g.width,g.height)*k/2;
                if (z>6 && r>=14 && point.x>=-r && point.y>=-r && point.x<=w+r && point.y<=h+r)
                    paintGarden(ctx,item,point,k,map.getBearing());
                pin(coord,item.name,'garden',()=>focus(item));
            }
            // Other communities use only published points. A project in several branches contributes one pin.
            const groupedIds=new Set(s.grouped ? group.map(g=>g.diagramId) : []);
            const previousGroups=s.otherGroups || new Set();
            s.otherGroups=new Set();
            for (const c of s.communities) {
                if (c===community) continue;
                const members=published(c).filter(p=>!groupedIds.has(p.diagramId));
                if (!members.length) continue;
                const coords=members.map(p=>[p.mapPreview.lng,p.mapPreview.lat]);
                const previous=previousGroups.has(c.id);
                if (!S.collapse(previous,scale,occupancy(coords))) continue;
                s.otherGroups.add(c.id);
                members.forEach(p=>groupedIds.add(p.diagramId));
                const cluster=S.extent(coords);
                pin(middle(cluster),c.name,'community',()=>map.fitBounds(cluster,{maxZoom:14,padding:45}));
            }
            for (const p of previews.values()) {
                if (groupedIds.has(p.diagramId)) continue;
                const a=p.mapPreview;
                pin([a.lng,a.lat],p.name+(a.visibility==='approximate'?' (approx.)':''),'preview',()=>{s.panel.hidden=false;map.easeTo({center:[a.lng,a.lat],zoom:a.visibility==='exact'?16:9});});
            }
        }
        /** NEW: cancel any pending provider work before restoring diagram tools. */
        function closePlacement(s) {
            s.placement?.dispose();
            s.placement = null;
            s.form.replaceChildren();
            draw();
        }
        function place(item,approved=false) {
            if (!approved) return navigate(()=>place(item,true)); // NEW
            const s=session, L=root.TrellisProjectLocation;
            if (!s?.engine || !canPlace(item)) return;
            closePlacement(s);
            changePage(item);
            const target=s.items.find(i=>i.page===item.page && i.cell.id===item.cell.id);
            if (!target || !canPlace(target)) return;
            updateEdit(null);
            const form=el(s.form,'form');
            el(form,'strong','','Garden location \u00b7 '+target.name);
            const editor=s.placement=root.TrellisLocationEditor.create(ui,form,{
                cell:target.cell, external:{map:s.engine.map,host:s.hud},
                store:()=>L.read(ui)?.references || graph.__trellisReferences.read(target.cell)
            });
            const actions=el(form,'div','trellis-location-actions'), message=el(form,'small');
            message.setAttribute('role','alert');
            function commit(remove) {
                if (s!==session || s.placement!==editor || !canPlace(target)) return;
                try {
                    if (!s.items.some(i=>i.cell===target.cell && i.page===ui.currentPage)) throw Error('Garden changed. Reopen Explore.');
                    editor.validate();
                    const values=editor.attributes(remove);
                    if (remove) values.trellis_geographic_publication=null; // NEW
                    const apply=()=>{
                        model.beginUpdate();
                        try {
                            for (const [name,value] of Object.entries(values)) model.execute(new mxCellAttributeChange(target.cell,name,value));
                        } finally { model.endUpdate(); }
                    };
                    const context=graph.__trellisEditContext;
                    placing=target.cell; // NEW: allow only this explicit placement transaction.
                    try { if (context?.apply) context.apply({cells:[target.cell],manualSources:[target.cell],includeAncestors:false},apply);
                    else apply(); } finally {placing=null;}
                    closePlacement(s); collect();
                    if (!remove) focus(s.items.find(i=>i.cell===target.cell));
                } catch (error) { message.textContent=error.message; }
            }
            form.onsubmit=e=>{e.preventDefault();commit(false);};
            el(actions,'button','','Save location').type='submit';
            button(actions,'Cancel',()=>closePlacement(s));
            if (target.a) button(actions,'Remove location',()=>commit(true));
            form.scrollIntoView({block:'nearest'});
            draw();
        }
        async function loadDirectory(s) {
            const epoch=s.epoch=(s.epoch||0)+1;
            if (!permitted()) {s.communities=[];s.projects=[];tree();draw();return;} // CHANGE
            if(s.communities.length) {s.locationStatus.textContent='Updating locations…';draw();} // CHANGE
            const [c,p]=await Promise.allSettled([root.trellisGardenCommunities?.list({scope:'map'}),root.trellisGardenLibrary?.list()]);
            if (s!==session || s.epoch!==epoch || !permitted()) return;
            const failed=c.status==='rejected'; // CHANGE: swap a verified listing only after the complete read.
            if (!failed) s.communities=c.value?.communities||[];
            else if (/invalid.proof|authentication|identity changed/i.test(c.reason?.message||'')) s.communities=[];
            if(p.status==='fulfilled') s.projects=p.value?.gardens||[];
            const offline=root.navigator?.onLine===false;
            const states=c.value?.states||[];
            const status=offline||states.includes('offline')?'offline':failed||states.includes('failed')?'failed':states.includes('revoked')?'revoked':'current';
            const dates=s.communities.map(row=>row.lastSync).filter(Boolean);
            s.locationStatus.textContent=locationLabel(status,dates.length?Math.min(...dates):null);
            s.directoryFailed=failed;
            tree();draw();
        }
        function locationLabel(status,time) { // NEW
            if (status==='revoked') return 'Access updated';
            if (status!=='offline' && status!=='failed') return '';
            if (!time && status==='offline') return 'Locations unavailable offline';
            return (status==='offline'?'Offline':'Update unavailable')+(time?' · Last synced '+new Date(time).toLocaleString():'');
        }
        function tree() {
            const s=session;
            if (!s) return;
            const tree=s.tree, old=new Set(Array.from(tree.querySelectorAll('details[open]'),d=>d.dataset.key));
            tree.replaceChildren();
            const id=projectId(), listed=new Set();
            function branch(parent,key,title,open,joined) {
                const d=el(parent,'details');d.dataset.key=key;d.open=open||old.has(key);
                el(d,'summary',joined?'joined':'',title);return d;
            }
            function current(parent,p,c) {
                const d=branch(parent,'current',p?.name || 'Current project',true,true);
                if (!s.items.length) el(d,'small','','No accessible gardens');
                const unlocated=s.items.filter(i=>!i.a);
                const located=s.items.filter(i=>i.a);
                for (const item of located.concat(unlocated)) {
                    if (item===unlocated[0]) el(d,'small','','Unlocated · '+unlocated.length);
                    const row=el(d,'div','trellis-map-row');
                    const b=button(row,(item===s.target?'◉ ':item.a?'○ ':'')+item.name,()=>focus(item));
                    b.disabled=!item.a; b.setAttribute('aria-current',String(item===s.target));
                    if (!item.a) b.title='Unlocated garden'; // A garden without an anchor never contributes to bounds.
                    if (canPlace(item)) button(row,item.a?'Edit':'Place',()=>place(item));
                    else if (!item.a) el(row,'small','','Unlocated');
                }
                if (c) publication(d,p,c); // CHANGE
            }
            function project(parent,p,c) {
                listed.add(p.diagramId);
                if (id && p.diagramId===id && (!c||p.joined)) {current(parent,p,c);return;}
                const entry=s.projects.find(v=>v.diagramId===p.diagramId && !v.departing);
                const joined=!!entry && (!c || p.joined);
                const d=branch(parent,p.diagramId,p.name+(joined?'':' · No access'),false,joined);
                if (!joined) {
                    el(d,'small','',p.description || 'Membership required');
                    for (const [i,a] of (p.mapPreviews||[]).entries()) button(d,'View published location '+(i+1),()=>s.engine?.map.easeTo({center:[a.lng,a.lat],zoom:a.visibility==='approximate'?9:16}));
                    return;
                }
                d.ontoggle=async()=>{
                    if (!d.open || !d.isConnected || old.has(p.diagramId)) {old.delete(p.diagramId);return;}
                    try {
                        await root.TrellisGardenHome.openPath(ui,entry.available?entry.path:null,{
                            diagramId:entry.diagramId,download:entry.available?undefined:entry.diagramId,starterPending:entry.starterPending,
                            isActive:()=>s===session && permitted()
                        });
                    } catch(e) {ui.handleError(e);} finally {d.open=false;}
                };
            }
            for (const c of s.communities) {
                const joined=c.joined!==false;
                const group=branch(tree,c.id,c.name+(joined?'':' · Not joined'),c.gardens.some(p=>p.diagramId===id),joined);
                const label=locationLabel(root.navigator?.onLine===false?'offline':s.directoryFailed?'failed':c.mapStatus,c.lastSync); // NEW
                if (label) el(group,'small','',label);
                if (!joined) {el(group,'small','','Community membership required'); continue;}
                for (const p of c.gardens) project(group,p,c);
            }
            if (!tree.querySelector('[data-key="current"]')) current(tree,s.projects.find(p=>p.diagramId===id));
            for (const p of s.projects) if (p.diagramId!==id && !listed.has(p.diagramId)) project(tree,p);
        }
        // NEW: Consent is an undoable garden attribute. Only accepted project evidence supplies community pins.
        function publication(parent,project,community) {
            const s=session, item=s.target, cell=item?.cell, actor=users()?.getCurrentUser?.();
            if (!cell || !actor || !item.a || !users().isEnabled()) return;
            const owner=cell.getAttribute('trellis_owner_user_id')===actor.id;
            const key='trellis_geographic_publication', raw=cell.getAttribute(key);
            let grant;
            try {grant=JSON.parse(raw||'null');} catch {grant=null;}
            const live=grant && grant.communityId===community.id && grant.generation===project.bindingGeneration;
            if (!owner && !(raw && project.canAdminister)) return;
            const d=el(parent,'details');el(d,'summary','','Community location · '+item.name);
            el(d,'small','','Members of '+community.name+' will see the saved location and future moves. Offline devices keep the last verified point until they sync. Prior points may remain in history.');
            const select=el(d,'select');select.setAttribute('aria-label','Location visibility');
            for(const [value,title] of [['private','Private'],['approximate','Approximate (0.1° grid)'],['exact','Exact location']])
                el(select,'option','',title).value=value;
            select.value=owner && live ? grant.visibility : 'private';
            select.disabled=!owner || project.bindingGeneration==null;
            button(d,owner?'Update published pin':'Withdraw pin',()=>{
                if (s!==session || s.target!==item || s.edit!==cell || !permitted() || users().getCurrentUser()?.id!==actor.id ||
                    !s.communities.includes(community) || cell.getAttribute(key)!==raw) {s.notice.textContent='Select the garden again to manage sharing.';return;}
                const point=S.preview(S.anchor(cell.getAttribute(S.key)),select.value);
                if (point && (!owner || project.bindingGeneration==null || !root.confirm('Share '+point.lat+', '+point.lng+' and future moves with members of '+community.name+'?'))) return;
                const value=point ? JSON.stringify({v:1,owner:actor.id,communityId:community.id,generation:project.bindingGeneration,visibility:select.value}) : null;
                const apply=()=>model.execute(new mxCellAttributeChange(cell,key,value));
                try {
                    if (graph.__trellisEditContext) graph.__trellisEditContext.apply({cells:[cell]},apply); else apply();
                    s.notice.textContent='Community visibility updates after project save and sync.';
                } catch(error){ui.handleError(error);}
            });
        }
        /** Discard stale adapters on every document or actor change, including asynchronous initialisation. */
        function reload(file=false) {
            if (disposed) return;
            if (session) leave(!file);
            apply(personal().read('canvasView','Diagram'));
        }
        function onPage() {
            if (!session || switching) return;
            snapshot();collect();
            const next=session.items.find(i=>i.page===ui.currentPage && i.a); // A page change never opens a different project.
            if (next) focus(next);
        }
        function changed(_,event) {
            if (!session || switching) return;
            for(const change of event?.getProperty('changes')||[]) {
                for(const cell of [change.cell,change.child,change.previous,change.parent]) {
                    const garden=gardenOf(cell);
                    if(garden) session.previews.delete(garden);
                }
            }
            clearTimeout(session.timer);
            session.timer=setTimeout(collect,60);
        }
        function sessionChanged() { // CHANGE: a roster refresh for this document should preserve the live camera and edit selection.
            if (!session || session.actor!==users()?.getCurrentUser?.()?.id || session.document!==model.getRoot() || !permitted()) return reload();
            collect();
        }
        const api=graph.__trellisGeographic={
            active,editing,mount,notify,epoch:()=>epoch,refreshControls(){ for (const fn of controls) fn(); },
            currentGardens:()=>session?.items.filter(i=>i.a && i.page===ui.currentPage).map(i=>i.cell)||[],
            focusCell:cell=>focus(session?.items.find(i=>i.cell===cell)),
            dispose(){disposed=true;leave(false);cleanup.forEach(fn=>fn());controls.clear();delete graph.__trellisGeographic;}
        };
        listen(model,'change',changed);
        function monitor() {
            sessionMonitor?.();
            sessionMonitor=root.TrellisMapStorage?.monitor?.(()=>!!ui.getCurrentFile?.()?.fileObject?.path &&
                !ui.openingFile && !ui.__trellisDocumentResetDepth && permitted() && !!projectId()); // CHANGE
        }
        let sessionMonitor;
        monitor(); cleanup.push(()=>sessionMonitor?.());
        listen(ui.editor,'fileLoaded',()=>{monitor();reload(true);}); // CHANGE
        listen(ui.editor,'pageSelected',onPage);
        listen(ui,'pageSelected',onPage);
        listen(graph.getSelectionModel(),'change',()=>{
            if (active() && !switching && graph.getSelectionCells().some(c=>!inside(c,editing())))
                graph.setSelectionCells(graph.getSelectionCells().filter(c=>inside(c,editing())));
        });
        for (const name of ['trellisUsersSessionChanged','trellisUsersStoreChanged']) {
            root.addEventListener(name,sessionChanged);cleanup.push(()=>root.removeEventListener(name,sessionChanged));
        }
        cleanup.push(preferences.subscribe(reason=>{
            if (reason.identity && reason.profile && !root.trellisIdentity && session) sessionChanged(); // CHANGE
            else if (reason.identity) reload();
            else if (reason.reset || 'storage' in reason || reason.changed?.includes('"appearance"')) apply(personal().read('canvasView','Diagram'));
        }));
        queueMicrotask(()=>{if(!disposed && !session) reload();});
        return api;
    }
    root.TrellisGeographic={install};
})(window);
