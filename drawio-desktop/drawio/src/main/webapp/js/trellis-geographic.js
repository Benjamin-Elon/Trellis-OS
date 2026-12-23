// NEW: MapLibre owns the camera in geographic mode. Draw.io remains the only editable surface.
(function (root) {
    'use strict';
    const S = root.TrellisSpatial, H=root.TrellisMapHierarchy, modes = ['Diagram','Map','Aerial'];
    const {el,button,pinPopover}=root.TrellisGeographicRenderer;
    const {pageId,data,commands}=root.TrellisGeographicCore;
    const reducedMotion = () => root.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // Pick an unobstructed rectangle for this subject. A corner control can
    // leave more room beside it for a tall garden, or above it for a wide one.
    function drillViewport(s,width,height,dx,dy) {
        const origin=s.hud.getBoundingClientRect();
        let areas=[[0,0,width,height]];
        const controls=[s.panel,s.credit,s.tools,...document.querySelectorAll(
            '.trellis-garden-dashboard-toolbar-panel,.trellis-quickstart-card')];
        for (const control of controls) {
            if (control.hidden) continue;
            const r=control.getBoundingClientRect();
            if (!r.width || !r.height || root.getComputedStyle(control).visibility==='hidden') continue;
            const l=r.left-origin.left,t=r.top-origin.top,b=r.bottom-origin.top,e=r.right-origin.left;
            const free=[];
            for (const [x,y,right,bottom] of areas) {
                if (x>=e || right<=l || y>=b || bottom<=t) free.push([x,y,right,bottom]);
                else {
                    if (l>x) free.push([x,y,l,bottom]);
                    if (t>y) free.push([x,y,right,t]);
                    if (e<right) free.push([e,y,right,bottom]);
                    if (b<bottom) free.push([x,b,right,bottom]);
                }
            }
            if (free.length) areas=free;
        }
        let best;
        for (const [x,y,right,bottom] of areas) {
            // Opening pins need room for labels and the imagery notice that can
            // appear after the camera has settled. Keep ordinary drill-downs tight.
            const margin=Math.min(s.hold?.projectOnly ? 72 : 32,(right-x)/6,(bottom-y)/6);
            const w=right-x-2*margin,h=bottom-y-2*margin;
            const scale=Math.min(w/dx,h/dy);
            if (!best || scale>best.scale || scale===best.scale && w*h>best.w*best.h)
                best={x:(right+x)/2,y:(bottom+y)/2,w,h,scale};
        }
        return best;
    }
    function drillCamera(s,box,points,maxZoom) {
        const bounds=S.extent(points),[[west,south],[east,north]]=bounds;
        const rad=Math.PI/180;
        const mercator=lat=>Math.asinh(Math.tan(Math.max(-85.051129,Math.min(85.051129,lat))*rad));
        const top=mercator(north),bottom=mercator(south);
        const width=box.clientWidth,height=box.clientHeight;
        const area=drillViewport(s,width,height,(east-west)/360,(top-bottom)/(2*Math.PI));
        const zoom=Math.max(0,Math.min(maxZoom,Math.log2(area.scale/512)));
        const size=512*2**zoom;
        // Apply the offset at the final zoom, including for coincident pins.
        const lng=(west+east)/2+(width/2-area.x)*360/size;
        const lat=Math.atan(Math.sinh((top+bottom)/2+(area.y-height/2)*2*Math.PI/size))/rad;
        const camera={center:[S.wrap(lng),lat],zoom,bearing:0};
        const caps=s.engine.map.capabilities;
        const globe=caps?.fitGlobe?.(points,area,camera,maxZoom,bounds);
        // A flat renderer otherwise stops drawing at ±180°, cutting off
        // the Aleutians. Limit adjacent map copies to this drill-down.
        s.hold.wrap=!globe && east>180;
        caps?.wrapFit?.(s.hold.wrap);
        return globe || camera;
    }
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
        const diagramGestures=root.TrellisGestures?.install({box,graph,enabled:()=>!active()});
        cleanup.push(()=>diagramGestures?.dispose());
        const preferred = () => personal().read('canvasView','Aerial');
        const selectedView = () => ui.getCurrentFile?.()?.__trellisStarterSetup ? preferred() : mode;
        // A map focus is a navigation address. Only Diagram owns a live selection.
        const editing = () => null;
        const focused = () => session?.focused && !session.placement ? session.target?.cell || null : null;
        const users = () => graph.__trellisUsers || root.Trellis?.users;
        const projectId = () => users()?.getDiagramKey?.({create:false}) || '';
        function permitted() {
            const access = users();
            const current = access?.getCurrentUser?.();
            return !!access && (!access.isEnabled() || !!current?.id && !current.pending);
        }
        const dataset=data(ui,{users,permitted,projectId,current:s=>s===session});
        const {readable}=dataset;
        const localAccess=()=>dataset.available(session);
        const command=commands(graph,localAccess);
        const {paintGarden,paintPlacement,render:renderOverlays}=root.TrellisGeographicRenderer.create({graph,readable,getSession:()=>session});
        function canPlace(item) {
            const access = users();
            if (!item || !localAccess() || !graph.isEnabled() || ui.getCurrentFile?.()?.isEditable?.()===false || !readable(item.cell)) return false;
            if (!access.isEnabled()) return true;
            if (item.cell.getAttribute('trellis_geographic_publication') && !access.isProjectOwner?.() && item.cell.getAttribute('trellis_owner_user_id')!==access.getCurrentUser()?.id) return false;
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
                const selected=selectedView();
                buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(selected===modes[i])));
                onChange?.(selected);
            };
            controls.add(update); update();
            return ()=>{controls.delete(update);field.remove();};
        }
        function choose(value) {
            if (session?.placement && value==='Diagram') return;
            if (modes.includes(value)) {
                const select=()=>{
                    excursion=null;
                    if (session) {
                        session.shortcutPreference=null;
                        if (value!==mode) session.opening=null;
                    }
                    const last=value==='Diagram' ? (active()?mode:preferred()) : value;
                    personal().patch({canvasView:value,...(last==='Diagram'?{}:{lastGeographicView:last})});
                    apply(value);
                    api.notify?.();
                };
                if ((value==='Diagram')!==!active()) return navigate(select);
                select();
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
        function inside(cell, parent) {
            if (!parent) return false;
            for (let cur=cell;cur;cur=cur.parent) if (cur===parent) return true;
            return false;
        }
        for (const name of ['isCellVisible','isCellSelectable','isCellMovable','isCellEditable','isCellResizable','isCellDeletable','isCellConnectable']) {
            const base = graph[name];
            if (!base) continue;
            const guard = graph[name] = function(cell) {
                if (active() && !switching && cell && (name!=='isCellVisible' || cell.parent && !command.active())) return false;
                return base.apply(this,arguments);
            };
            cleanup.push(()=>{if(graph[name]===guard) graph[name]=base;});
        }
        // Only the explicit save transaction can update the hidden diagram.
        const originalAdd=graph.addCells, originalMove=graph.moveCells;
        graph.addCells=function(cells,parent) {
            if (active() && !switching && !command.active()) return [];
            return originalAdd.apply(this,arguments);
        };
        graph.moveCells=function(cells,dx,dy,clone,target) {
            if (active() && !switching && !command.active()) return [];
            return originalMove.apply(this,arguments);
        };
        cleanup.push(()=>{graph.addCells=originalAdd;graph.moveCells=originalMove;});
        // NEW: Close guarded tools through their existing save/discard flow before changing gardens.
        let epoch=0, transition=false, excursion=null;
        function owner() {
            return {file:ui.getCurrentFile?.(),page:ui.currentPage,document:model.getRoot(),
                project:projectId(), actor:users()?.getCurrentUser?.()?.id};
        }
        function currentOwner(saved) {
            const now=owner();
            return !disposed && Object.keys(now).every(key=>now[key]===saved[key]);
        }
        function returnView() {
            if (excursion && !currentOwner(excursion)) excursion=null;
            return excursion?.mode || null;
        }
        // Only explicit view choices write appearance preferences. A workspace visit
        // owns a single return address, even when moving between several companions.
        function resume(cell,shortcutLayer) {
            const next=returnView();
            if (!next) return;
            const saved=excursion;
            excursion=null;
            // A layer chosen on the shortcut keeps the return camera even when it differs from the startup view.
            apply(shortcutLayer || next,{camera:saved.camera, shortcutPreference:shortcutLayer ? saved.preference : saved.shortcutPreference,
                garden:cell?.id ?? saved.camera.garden,
                navigation:!cell ? saved.navigation : null});
            if (shortcutLayer && session) personal().patch({lastGeographicView:shortcutLayer});
            api.notify?.();
        }
        function returnToMap(cell) {
            if (returnView()) return navigate(()=>resume(cell));
        }
        function report(error) {
            const message=error?.message || 'Could not open the workspace. Check your access and retry.';
            if (session) session.notice.textContent=message;
            ui.editor.setStatus?.(message);
            if (!session && !ui.editor.setStatus) ui.handleError?.(error);
        }
        function inDiagram(open) {
            return navigate(()=>{
                try {
                    if (active()) {
                        if (!session?.engine || !permitted()) return;
                        excursion={...owner(), mode, preference:preferred(), shortcutPreference:session.shortcutPreference,
                            camera:session.beforePlacement || session.state(),
                            navigation:session.history()};
                        apply('Diagram');
                    }
                    const result=open();
                    if (!result) {
                        resume();
                        report(new Error('Could not open the workspace. Check your access and retry.'));
                    }
                    return result;
                } catch (error) {
                    resume();
                    report(error);
                    return null;
                }
            });
        }
        function openGarden(cell,diagram) {
            if (!model.contains(cell) || !readable(cell) || session && !localAccess()) {
                return report(new Error('Garden unavailable. Wait for synchronization and select it again.'));
            }
            const item=session?.items.find(i=>i.cell===cell);
            if (item?.a || (returnView() && S.anchor(cell.getAttribute(S.key)))) {
                // The dashboard can open a located garden without entering Diagram.
                // Wait for any active tool to close before changing personal folds.
                return navigate(()=>{
                    if (!model.contains(cell) || !localAccess() || !readable(cell) || session?.placement) return;
                    graph.__trellisModules?.clusters?.focusGarden?.(cell);
                    return item ? focus(item,true) : resume(cell);
                });
            }
            return inDiagram(diagram);
        }
        function navigate(action) {
            if (transition) return;
            session?.globe?.reset();
            const current=session, modes=root.Trellis?.interactionModes, irrigation=graph.__trellisIrrigationPlanner;
            if (!modes?.getActive?.() && !irrigation?.isIrrigationModeActive?.()) return action();
            const original=owner();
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
                if (current!==session || !currentOwner(original)) return;
                if (ok) return action();
                if (current?.target) focus(current.target,true,false,{explicit:current.focused});
            }).catch(error=>{transition=false;ui.handleError?.(error);});
        }
        function gardenOf(cell) {
            for(let c=cell;c;c=c.parent) if(S.garden(c)) return c;
            return null;
        }
        // Include the garden's linked workspaces even when the selection is a child.
        function workspaceFit(garden) {
            const group=graph.__trellisModules?.clusters?.getCluster?.(garden);
            const modules=group?.modules || [];
            const ids=new Set(['trellis_team_module_id','trellis_task_module_id','roadmap_module_id','linkedTo']
                .flatMap(key=>(garden.getAttribute(key)||'').split(',').map(id=>id.trim())).filter(Boolean));
            const cells=[], seen=new Set();
            function visit(cell) {
                if (seen.has(cell) || !readable(cell) || cell!==garden && S.garden(cell)) return;
                seen.add(cell);
                cells.push(cell);
                if (!cell.collapsed) for (const child of cell.children||[]) visit(child);
            }
            visit(garden);
            function companion(cell) {
                if (cell===garden || !readable(cell) || S.garden(cell)) return;
                const attr=key=>cell.getAttribute?.(key);
                const ownerId=attr('trellis_garden_module_id') || attr('roadmap_garden_module_id');
                if (ownerId && ownerId!==garden.id) return;
                const companionType=['team_module','task_module','roadmap_module'].some(key=>attr(key)==='1');
                if (ownerId || ids.has(cell.id) || companionType && (group?.gardens?.length===1 ||
                    (attr('linkedTo')||'').split(',').some(id=>id.trim()===garden.id))) visit(cell);
            }
            if (group) modules.forEach(companion);
            else {
                // The cluster index belongs to the open page only.
                const scan=cell=>{
                    if (!cell || S.garden(cell) || cell.vertex && !readable(cell)) return;
                    if (cell.vertex) companion(cell);
                    if (!seen.has(cell)) (cell.children||[]).forEach(scan);
                };
                scan(model.getRoot());
            }
            const layout = graph.__trellisLocalView?.moduleLayout;
            let bounds;
            if (layout?.hasOffsets()) {
                // Keep parent-relative descendants in the same native bounds calculation.
                const groups = new Map();
                for (const cell of cells) {
                    const shift = layout.displacement(cell);
                    if (!groups.has(shift)) groups.set(shift, []);
                    groups.get(shift).push(cell);
                }
                for (const [shift, group] of groups) {
                    const rect = graph.getBoundingBoxFromGeometry(group, true);
                    if (!rect) continue;
                    rect.x += shift.x; rect.y += shift.y;
                    if (bounds) bounds.add(rect);
                    else bounds = rect;
                }
            } else bounds = graph.getBoundingBoxFromGeometry(cells,true);
            return bounds?.width>0 && bounds.height>0 ?
                Math.min(box.clientWidth/bounds.width,box.clientHeight/bounds.height) : 0;
        }
        function diagramGarden() {
            const dashboard=graph.__trellisGardenDashboard;
            if (dashboard?.resolveContext) return dashboard.resolveContext().moduleCell;
            const selected=new Set(graph.getSelectionCells().map(gardenOf));
            return selected.size===1 ? [...selected][0] : null;
        }
        function lastLayer() {
            const fallback=preferred()==='Map'?'Map':'Aerial';
            return personal().read('lastGeographicView',fallback)==='Map'?'Map':'Aerial';
        }
        function switchTarget() {
            if (disposed || active() || root.trellisFieldWorker || ui.openingFile ||
                ui.getCurrentFile?.()?.__trellisStarterSetup || !permitted() || !box.clientWidth || !box.clientHeight ||
                root.TrellisContentPolicy?.isWorkspace?.(ui)===false) return;
            const cell=diagramGarden();
            if (cell) {
                if (!readable(cell) || !model.contains(cell) || view.scale>workspaceFit(cell)) return;
                return {garden:S.anchor(cell.getAttribute(S.key)) ? cell.id : null};
            }
            // Graph bounds already include the view scale. Panning only changes their origin.
            const bounds=graph.getGraphBounds();
            if (bounds && (bounds.width || bounds.height) &&
                bounds.width<=box.clientWidth && bounds.height<=box.clientHeight) return {garden:null};
        }
        const shortcut=root.TrellisGeographicRenderer.viewSwitch(box,value=>{
            if (picker || ui.dialogs?.length) return;
            navigate(()=>{
                const target=switchTarget();
                if (!target || picker || ui.dialogs?.length) return;
                if (returnView()) return resume(null,value);
                // Keep the startup preference intact even when the appearance bucket notifies listeners.
                apply(value,{...target,shortcut:true});
                if (session) personal().patch({lastGeographicView:value});
                api.notify?.();
            });
        });
        let switchFrame=0;
        function refreshSwitch() {
            if (disposed || switchFrame) return;
            switchFrame=requestAnimationFrame(()=>{
                switchFrame=0;
                shortcut.update(switchTarget() && (returnView() || lastLayer()));
            });
        }
        const resizeSwitch=root.ResizeObserver && new ResizeObserver(refreshSwitch);
        resizeSwitch?.observe(box);
        for (const event of ['scale','scaleAndTranslate']) listen(view,event,refreshSwitch);
        listen(graph,'trellisClustersChanged',refreshSwitch);
        listen(graph.getSelectionModel(),'change',refreshSwitch);
        listen(model,'change',refreshSwitch);
        root.addEventListener('resize',refreshSwitch);
        controls.add(refreshSwitch);
        cleanup.push(()=>{
            cancelAnimationFrame(switchFrame);
            resizeSwitch?.disconnect();
            root.removeEventListener('resize',refreshSwitch);
            shortcut.dispose();
        });
        // Inspect the whole native transaction after reparenting, before mxGraph publishes it to undo/autosave.
        function validateGardenEdit(_,event) {
            if (!active() || switching || model.updateLevel || ui.openingFile || ui.__trellisDocumentResetDepth ||
                graph.__trellisSharingApplying || graph.__trellisLocalViewChanging || graph.__ccHistoryRestoring) return;
            const edit=event.getProperty('edit');
            if (!edit?.changes?.length || edit.undone || edit.redone) return;
            const invalid=edit.changes.some(change=>{
                if (command.accepts(edit,change)) return false;
                // Home can accept a signed invitation before the user enters Diagram.
                // Normal team, permission and native save validation still apply.
                if (graph.__trellisUsersInternalChange && graph.__trellisInvitationChanges?.has(change)) return false;
                const cell=change.child||change.cell;
                return !!cell && !!(change.child || cell.vertex || cell.edge || gardenOf(cell));
            });
            if (!invalid) return;
            edit.__trellisUsersRejected=true; edit.ignoreEdit=true;
            edit.__trellisUsersRejectedReason='Open the garden in Diagram to edit it, or choose Adjust location to place it.';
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
            session.globe?.reset();
            if (Number.isFinite(value) && value>0) map.jumpTo({zoom:S.zoom(session.target?.a.lat??map.getCenter().lat,value)});
        }
        function zoomBy(map,delta) {
            if (!session.globe?.move(delta)) map.jumpTo({zoom:map.getZoom()+delta});
        }
        // NEW: fast zoom and Fit Window take separate EditorUi paths.
        cameraCommand('lazyZoom',(map,zoomIn,_ignore,_delay,factor)=>{
            const step=Number(factor)>0 ? Number(factor) : graph.zoomFactor||1.2;
            zoomBy(map,(zoomIn?1:-1)*Math.log2(step));
        });
        cameraCommand('fitDiagramToWindow',()=>fit(session.items.filter(i=>i.a)),ui);
        cameraCommand('resetScrollbars',()=>draw(),ui);
        cameraCommand('zoomTo',cameraScale);
        cameraCommand('zoomActual',map=>cameraScale(map,1));
        cameraCommand('zoom',(map,factor)=>zoomBy(map,Math.log2(factor)));
        for (const [name,sign] of [['zoomIn',1],['zoomOut',-1]]) cameraCommand(name,map=>{
            zoomBy(map,sign*Math.log2(graph.zoomFactor||1.2));
        });
        for(const name of ['fit','fitPages','fitWindow','center']) cameraCommand(name,()=>fit(session.items.filter(i=>i.a)));
        cameraCommand('centerCell',(map,cell)=>{
            const item=session.items.find(i=>i.cell===gardenOf(cell) && i.a);
            if (item) focus(item);
        });
        function cancelCameraSave(s) {
            clearTimeout(s.cameraTimer);
            s.cameraTimer=0;
        }
        function remember(s) {
            cancelCameraSave(s);
            if (s!==session || graph.__trellisSchedulingMode?.isActive() || !permitted() || !s.engine || s.placement || !s.target?.a || !s.camera) return; // CHANGE
            if (s.actor!==users()?.getCurrentUser?.()?.id || s.document!==model.getRoot()) return;
            try { s.camera.assertOwner?.(); } catch { return; } // NEW: late move events must never write a departing user's coordinates or block teardown.
            const view=s.state(), key=JSON.stringify(view);
            if (key!==s.savedCamera && s.camera.patch({view})!==false) s.savedCamera=key;
        }
        function queueCameraSave(s) {
            cancelCameraSave(s);
            if (session!==s || s.placement || graph.__trellisSchedulingMode?.isActive()) return;
            s.cameraTimer=setTimeout(()=>remember(s),200);
        }
        function leave(returnView=true) {
            const s = session;
            if (s) {
                if (returnView || disposed) remember(s);
                else cancelCameraSave(s);
            }
            epoch++; session=null; mode='Diagram';
            if (!s) return;
            graph.__trellisOverlayVisibility?.endGeographic?.();
            s.previews.dispose(); s.popover?.dispose();
            s.placement?.dispose(); // NEW
            if (s.placementKey) root.removeEventListener('keydown',s.placementKey,true);
            s.resize?.disconnect(); cancelAnimationFrame(s.sizeFrame); s.off?.(); s.disconnectDirectory?.(); // CHANGE
            graph.__trellisModules?.hideCreationOverlay?.();
            s.release();
            clearTimeout(s.timer);clearTimeout(s.recovery); cancelAnimationFrame(s.frame);
            box.classList.remove('trellis-map-live','trellis-map-browse');
            s.host.remove(); s.hud.remove();
            if (s.background) s.background.style.display = s.display;
            if (returnView) { graph.refresh(); restore(); }
            snapshots.clear(); api.notify?.();
        }
        function apply(value, destination) {
            if (disposed) return;
            // Starter setup creates several top-level modules before a garden
            // can be selected. Keep its workspace in Diagram through the first
            // save, including identity and preference events during setup.
            // The disposable Field renderer processes authorized work across pages.
            // It has no interactive garden selection or map camera.
            if (root.trellisFieldWorker || ui.getCurrentFile?.()?.__trellisStarterSetup || !modes.includes(value)) value='Diagram';
            if (value!==mode) {
                if (value==='Diagram') leave();
                else {
                    mode=value;
                    if (!session) {
                        const pending=start(0,destination), owner=session;
                        pending.catch(error=>{ if(owner===session && active()) failed(error); });
                    }
                    else {
                        session.globe?.reset();
                        session.gestures?.reset();
                        if (session.cameraTimer) remember(session);
                        session.engine?.setMode(mode);
                    }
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
        async function start(level=0,destination) {
            graph.__trellisModules?.hideCreationOverlay?.();
            graph.stopEditing(false);
            diagramGestures?.reset();
            snapshot();
            graph.clearSelection();
            const host = document.createElement('div'), hud = document.createElement('div');
            host.className='trellis-map-host'; hud.className='trellis-map-hud trellis-surfaces';
            box.before(host); box.after(hud);
            const s = session = root.TrellisGeographicCore.session({...owner(),host,hud,
                projectStart:!!destination?.overview, opening:destination?.overview ? {} : null,
                shortcutPreference:destination?.shortcut ? preferred() : destination?.shortcutPreference,
                background:view.getBackgroundPane?.(),canvas:el(hud,'canvas'),pins:el(hud,'div')},{
                current:s=>session===s,mode:()=>mode,draw,
                notice(text){
                    if (s.notice.textContent===text) return;
                    s.notice.textContent=text;
                    if(mode==='Aerial' && /no local imagery|partial imagery/i.test(text))
                        button(s.notice,'Switch to Map',()=>choose('Map'));
                },
                onMove(s,end){
                    if(end || !s.engine.map.capabilities?.moveEnd) warmVisible(s);
                    // Resize also emits move. Only a real camera change supersedes a pending fit.
                    const initial=s.opening?.camera;
                    if (initial) {
                        const map=s.engine.map, center=map.getCenter();
                        if (initial.zoom!==map.getZoom() || initial.lng!==center.lng || initial.lat!==center.lat)
                            s.opening=null;
                    }
                    graph.__trellisModules?.hideCreationOverlay?.();
                    if (end || !s.engine.map.capabilities?.moveEnd) queueCameraSave(s);
                    else cancelCameraSave(s);
                    draw();
                }
            });
            s.previews=root.TrellisGeographicRenderer.previewCache(draw,cell=>
                session===s && localAccess() && readable(cell) && s.items.some(i=>i.cell===cell));
            const controls=graph.__trellisOverlayVisibility?.beginGeographic?.(()=>session!==s || !!s.placement ||
                transition || !!root.Trellis?.interactionModes?.getActive?.() ||
                graph.__trellisIrrigationPlanner?.isIrrigationModeActive?.() || graph.__trellisSchedulingMode?.isActive());
            s.popover=pinPopover(hud,s.pins,node=>({
                ...(node.current?projectDetails(s):{}),...H.details(node),canOpen:node.item && canOpen(node.item)
            }),node=>navigate(()=>drill(s,node)),controls,node=>openItem(s,node.item),node=>place(node.item));
            root.TrellisLocalities?.load().then(locate=>{
                if(session===s) {s.locate=locate;s.hierarchy=null;draw();}
            }).catch(()=>{if(session===s) s.notice.textContent='Offline place names unavailable';});
            s.display = s.background?.style.display;
            if (s.background) s.background.style.display='none';
            const panel = s.panel = el(hud,'aside','trellis-map-explore');
            panel.setAttribute('aria-label','Explore gardens');
            const head = el(panel,'div','trellis-map-row');
            el(head,'strong','','Explore');
            button(head,'×',()=>{panel.hidden=true;closePlacement(s);}).setAttribute('aria-label','Hide Explore');
            const access=root.TrellisProjectAccess;
            if (access) {
                const prefs=preferences.bucket('map-projects',[],{global:true});
                const saved=prefs.read('accessFilter','all');
                s.accessFilter=typeof saved==='string' && Object.hasOwn(access.filters,saved)?saved:'all';
                const filter=access.select('Filter map by project access',access.filters);
                filter.className='trellis-map-access';
                filter.value=s.accessFilter;
                filter.onchange=()=>{
                    if (s!==session) return;
                    s.accessFilter=filter.value;
                    prefs.patch({accessFilter:s.accessFilter});
                    s.hierarchy=null;s.hold=null;
                    s.popover?.close();
                    tree();draw();
                };
                panel.appendChild(filter);
            }
            s.tree=el(panel,'div'); s.form=el(panel,'div','trellis-placement-form');
            s.locationStatus=el(panel,'small','trellis-location-status'); // NEW
            s.locationStatus.setAttribute('role','status');
            s.notice=el(hud,'div','trellis-map-notice'); s.notice.setAttribute('role','status');
            s.credit=el(hud,'div','trellis-map-credit');
            s.viewport.moveCamera=camera=>moveCamera(s.engine.map,camera);
            s.viewport.isEasing=()=>s.engine.map.isEasing?.();
            const tools = s.tools = el(hud,'div','trellis-map-tools');
            button(tools,'Explore',()=>{
                panel.hidden=!s.globe?.active() && !panel.hidden;
                s.globe?.reset();
                draw();
            });
            function step(inward) {
                const map=s.engine?.map;
                if (!map) return;
                zoomBy(map,inward?1:-1);
            }
            button(tools,'−',()=>step(false)).setAttribute('aria-label','Zoom out');
            button(tools,'+',()=>step(true)).setAttribute('aria-label','Zoom in');
            button(tools,'Fit',()=>s.placement?s.placement.fit?.():fit(s.items.filter(i=>i.a)));
            s.backButton=button(tools,'← Back',()=>restoreOverview(s));
            s.backButton.hidden=true;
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
            collect();
            s.storage = root.TrellisMapStorage.create(ui,panel,()=>s.items,change=>{
                if(session===s) { s.engine?.refresh(change); draw(); }
            },()=>session===s && localAccess());
            measure(s);
            s.gestures=root.TrellisGestures?.install({box,graph,host,overlay:hud,
                onMapMove:(delta,fresh)=>s.globe?.move(delta,fresh),
                onBlankTap:point=>{
                    if (session!==s || s.placement || s.globe?.active() || transition || !localAccess() ||
                        root.TrellisContentPolicy?.isWorkspace?.(ui)===false) return;
                    graph.__trellisModules?.showCreationOverlay?.(hud,point);
                }});
            s.off=root.trellisGardenCommunities?.onStatus?.(()=>{if(session===s) loadDirectory(s);});
            const reconnect=()=>loadDirectory(s); // NEW
            root.addEventListener('online',reconnect);root.addEventListener('offline',reconnect);
            // A library replica can disappear without a community directory event.
            const offShare=root.trellisShare?.onStatus?.(rows=>{
                if (session!==s || !Array.isArray(rows)) return;
                const wasAvailable=localAccess();
                if (dataset.block(s,rows)) {
                    s.storage?.directory?.(s.projects,s.project);
                    if (wasAvailable!==localAccess()) {
                        invalidateAccess(s);
                        if (localAccess()) root.dispatchEvent(new CustomEvent('trellisOfflineMapsChanged'));
                    } else {
                        s.popover.close();
                        tree();
                    }
                    draw();loadDirectory(s);
                }
            });
            const offLock=root.trellisIdentity?.onLocked?.(()=>{if (session===s) leave(false);});
            s.disconnectDirectory=()=>{
                root.removeEventListener('online',reconnect);root.removeEventListener('offline',reconnect);
                offShare?.();offLock?.();
            };
            const map=await s.replace(level);
            if (!map || s!==session) return;
            s.globe=root.TrellisGlobe?.install(s,{
                enabled:()=>!transition && !picker && !ui.dialogs?.length && !graph.__trellisSchedulingMode?.isActive(),
                onEarth:origin=>navigate(()=>{
                    if (s!==session || s.placement || !permitted()) return;
                    const node=H.earthDestination(hierarchy(s),origin);
                    if (node) drill(s,node);
                }),
                hideMenu:()=>graph.__trellisModules?.hideCreationOverlay?.(),reducedMotion
            });
            // Preserve the diagram snapshot while browsing an unselected map.
            graph.refresh(); api.notify?.();
            s.camera=projectId() && preferences.bucket('map-camera',[],{pageId:'project'}); // NEW
            if (s.projectStart) {
                loadDirectory(s);
                draw();
                // Explore is available while the map engine loads. Honor a choice
                // made there before the camera existed.
                if (s.focused && s.target && !s.placement) return focus(s.target,true);
                if (!s.opening || !permitted()) return;
                s.opening.camera=overviewCamera(map);
                // Membership can replace this session. Sharing can also replace the model
                // before its next status notification, so read the accepted gardens again.
                try { await graph.__trellisSharing?.whenOpenReady?.(); }
                catch {
                    // The document opener owns authentication and sharing failures.
                    s.opening=null;
                    return;
                }
                if (s!==session || !s.opening) return;
                s.opening.ready=true;
                if (!localAccess()) return; // A pending replica will collect when access changes.
                collect();
                api.notify?.();
                return;
            }
            const item = s.items.find(i=>i.a && snapshots.get(ui.currentPage)?.selection.some(c=>inside(c,i.cell))) ||
                s.items.find(i=>i.a && i.page===ui.currentPage);
            const camera=destination?.camera || (s.camera && s.camera.read('view',null));
            // Older views copied the garden bearing into the camera. Keep the anchor intact.
            const saved=camera && {...camera,bearing:0};
            const prior=saved && s.items.find(i=>i.a && i.cell.id===saved.garden && pageId(i.page)===saved.page);
            const requested=destination && s.items.find(i=>i.a && i.cell.id===destination.garden && i.page===ui.currentPage);
            if (destination?.shortcut) {
                if (requested) focus(requested);
                else fit(s.located);
            } else if (destination?.navigation) {
                // An explicit return can come from a garden on another diagram page.
                s.select(prior,!!destination.navigation.focused); api.notify?.();
                map.jumpTo(saved);
                tree();
            } else if (destination && !destination.garden) map.jumpTo(saved);
            else if (destination && !requested && s.waitingForView) {
                s.pendingFocus=destination.garden;
                map.jumpTo(saved);
            } else if (requested && requested!==prior) focus(requested);
            else if (prior && prior.page===ui.currentPage && prior.a.lat===saved.anchor?.lat && prior.a.lng===saved.anchor?.lng && prior.a.bearing===saved.anchor?.bearing && Array.isArray(saved.center) && saved.center.every(Number.isFinite) && Number.isFinite(saved.zoom)) {
                s.select(prior,!!requested); map.jumpTo(saved); tree(); api.notify?.();
            } else if (requested || item) focus(requested || item,true,false,{explicit:!!requested}); else fit(s.items.filter(i=>i.a));
            if(destination?.navigation) {
                s.back=destination.navigation.back;
                s.hold=destination.navigation.hold;
                panel.hidden=destination.navigation.panel;
            }
            loadDirectory(s);
            draw();
        }
        function collect({recenter=true}={}) {
            const s=session;
            if (!s) return;
            const access=localAccess(), previous=s.target?.a;
            const waiting=s.waitingForView;
            dataset.collect(s);
            const target=s.target?.key || s.deferredTarget;
            const candidate=s.byKey.get(target);
            s.select(candidate?.a && candidate.page===ui.currentPage ? candidate : null,s.focused);
            s.deferredTarget=s.waitingForView && !s.target ? target : null;
            if (!s.target) s.focused=false;
            if (s.placementCell && !command.active() && (s.placement.stale ||
                [...(s.placement.footprint?.beds?.keys()||[])].some(c=>!readable(c)) ||
                !s.items.some(i=>i.cell===s.placementCell && canPlace(i)))) {
                closePlacement(s);
                s.notice.textContent='Garden or access changed. The location preview was discarded.';
            }
            if (recenter && focused() && s.target && previous && (previous.lng!==s.target.a.lng || previous.lat!==s.target.a.lat || previous.bearing!==s.target.a.bearing)) {
                const a=s.target.a;
                s.engine?.map.jumpTo({center:[a.lng,a.lat],bearing:0});
            }
            if (!permitted()) { s.projects=[]; s.communities=[]; }
            if (!access) {
                s.back=s.hold=s.deferredTarget=s.pendingFocus=null;
                if (s.placement) closePlacement(s);
                s.backButton.hidden=true;
                s.savedPinKey=null;
                s.popover.close();
                graph.__trellisModules?.hideCreationOverlay?.();
            }
            s.storage?.reconcile(); tree(); draw();
            if (s.pendingFocus && s.engine) {
                const pending=s.items.find(i=>i.a && i.cell.id===s.pendingFocus && i.page===ui.currentPage);
                if (pending || !s.waitingForView) s.pendingFocus=null;
                if (pending) return focus(pending);
            }
            if(!s.projectStart && waiting && !s.waitingForView && s.engine && !s.target && !target) {
                const first=s.items.find(i=>i.a && i.page===ui.currentPage);
                if(first) focus(first,true,false,{explicit:false});
            }
        }
        function changePage(item) {
            if (ui.currentPage===item.page) return;
            switching=true;
            try {
                restore();
                ui.selectPage(item.page);
                if (ui.currentPage!==item.page) throw Error('Cannot open that page.');
                if (session.file===ui.getCurrentFile?.()) session.document=model.getRoot();
                snapshot(); graph.clearSelection();
            } finally { switching=false; }
            collect();
        }
        function canOpen(item) {
            return !!item && canPlace(item);
        }
        function openItem(s,item) {
            if (s!==session || s.placement || !s.items.includes(item) || !canOpen(item)) return;
            navigate(()=>{
                if (s!==session || !s.items.includes(item) || !canOpen(item)) return;
                changePage(item);
                if (!model.contains(item.cell)) return;
                inDiagram(()=>{
                    const dashboard=graph.__trellisGardenDashboard;
                    if (dashboard?.selectDiagramGarden) return dashboard.selectDiagramGarden(item.cell);
                    graph.__trellisModules?.clusters?.focusGarden?.(item.cell);
                    graph.setSelectionCell(item.cell);
                    graph.scrollCellToVisible?.(item.cell,true);
                    return item.cell;
                });
            });
        }
        function warmVisible(s) {
            clearTimeout(s.warmTimer);
            if(!s.storage?.warm) return;
            s.warmTimer=setTimeout(()=>{
                if(session!==s || !s.engine || !localAccess()) return;
                const map=s.engine.map, points=[],visible=[];
                function include(a) {
                    const p=map.project([a.lng,a.lat]);
                    if(p.x<0 || p.x>box.clientWidth || p.y<0 || p.y>box.clientHeight) return false;
                    points.push(a);
                    return true;
                }
                for(const item of s.items) if(item.a) include(item.a);
                for(const p of s.projects) if(p.diagramId!==s.project && p.mapGardens?.length) {
                    const indexes=[];
                    p.mapGardens.forEach((a,i)=>{if(include(a)) indexes.push(i);});
                    if(indexes.length) visible.push({id:p.diagramId,indexes});
                }
                root.trellisMapStorage?.request('activity',{visible}).catch(()=>{});
                s.storage.warm(points,mode==='Aerial');
            },100);
        }
        function moveCamera(map,camera) {
            if(Array.isArray(camera.center) && session?.engine?.map===map) {
                const [lng,lat]=camera.center;
                session.storage?.warm?.([{lng,lat}],mode==='Aerial');
            }
            if (!reducedMotion() && map?.easeTo) map.easeTo({...camera,duration:450});
            else map?.jumpTo(camera);
        }
        function restoreOverview(s) {
            if (session!==s || !s.back || s.placement) return;
            navigate(()=>{
                const prior=s.back;
                s.back=null;
                if (!prior) return;
                const page=ui.pages?.find(p=>pageId(p)===prior.page);
                if (page && page!==ui.currentPage) changePage({page});
                s.select(s.located.find(i=>i.key===prior.target && i.page===ui.currentPage),prior.focused);
                api.notify?.();
                s.hold=prior.hold;
                s.panel.hidden=prior.panel;
                s.savedPinKey=null;
                moveCamera(s.engine.map,prior.camera);
                tree();draw();
            });
        }
        function focus(item,approved=false,animate=false,{explicit=true,fitPin=false}={}) {
            if (!approved && focused() && item?.cell!==focused()) return navigate(()=>focus(item,true,animate)); // NEW
            const s=session;
            if (!s || !item?.a || !localAccess() || !readable(item.cell) || !s.byKey.has(item.key)) return;
            if (s.placement) return;
            s.globe?.reset();
            changePage(item);
            const target=s.byKey.get(item.key);
            if (!target?.a) return;
            s.opening=null;
            s.select(target,explicit);
            s.savedPinKey=null;
            s.hold=null;
            s.pendingFocus=null;
            epoch++; api.notify?.();
            const a=target.a,map=s.engine?.map;
            if (fitPin) {
                s.hold={depth:5};
                s.backButton.hidden=!s.back || !canOpen(target);
            }
            const camera=fitPin ? drillCamera(s,box,S.corners(target),25) :
                {center:[a.lng,a.lat],zoom:S.zoom(a.lat,1),bearing:0};
            if (animate) moveCamera(map,camera);
            else map?.jumpTo(camera);
            tree(); draw();
        }
        function fit(items) {
            session.globe?.reset();
            session.opening=null;
            const map = session?.engine?.map, bounds=S.extent(items.flatMap(S.corners));
            if (!map || !bounds) return;
            session.hold=null;
            map.fitBounds(bounds,{padding:Math.min(64,box.clientWidth/5,box.clientHeight/5),maxZoom:23,duration:reducedMotion()?0:450});
        }
        function draw() {
            if (!session?.engine || session.frame) return;
            session.frame=requestAnimationFrame(render);
        }
        function projectName(project) {
            const file=ui.getCurrentFile?.();
            return project?.name || file?.__trellisDisplayName || file?.getTitle?.() || 'Current project';
        }
        function hierarchy(s) {
            return s.hierarchy || dataset.hierarchy(s,projectName(s.projects.find(p=>p.diagramId===s.project && !p.departing)));
        }
        function projectDetails(s) {
            const id=projectId(),project=s.projects.find(p=>p.diagramId===id && !p.departing);
            const joined=s.communities.flatMap(c=>c.gardens).find(p=>p.diagramId===id && p.joined);
            let city;
            try { city=root.TrellisProjectLocation?.read(ui)?.city; }
            catch { /* Older projects can lack a usable climate snapshot. */ }
            city ||= project?.moduleCities?.[0];
            return {
                description:joined?.description || project?.description || '',
                city:[city?.city_name || city?.name,city?.region_name || city?.region,city?.country_name || city?.country].filter(Boolean).join(', ')
            };
        }
        // Keep the linear phase across reversals. Only the visual blend is eased.
        function projectBlend(s,time,enabled) {
            const target=Number(s.collapsed);
            if (!enabled || s.phase==null || reducedMotion()) s.phase=target;
            else if (s.phase!==target) {
                const step=s.lastFrame==null?0:Math.max(0,time-s.lastFrame)/220;
                s.phase=target?Math.min(1,s.phase+step):Math.max(0,s.phase-step);
            }
            s.lastFrame=s.phase===target?null:time;
            if (s.phase!==target) draw();
            return s.phase*s.phase*(3-2*s.phase);
        }
        function drill(s,node) {
            if (s!==session || !permitted() || !s.hierarchy?.[node.depth].includes(node)) return;
            s.opening=null;
            if (node.item) {
                s.rememberOverview(ui.currentPage);
                s.panel.hidden=true;
                return focus(node.item,true,true,{fitPin:true});
            }
            const map=s.engine.map;
            if (s.placement) closePlacement(s);
            const depth=Math.min(5,node.depth+1);
            // Isolate the selected branch so unrelated pins at the same coordinates
            // cannot obscure its children. Panning restores surrounding pins.
            s.focused=false; s.back=null; tree();
            s.backButton.hidden=true;
            s.hold={depth,branch:node.key};
            // Use the selected branch only. Published gardens never contribute
            // geometry, including when their point is an approximate location.
            let points=node.points,maxZoom=H.zooms[depth];
            if (node.depth<2 && node.placeId!=null) {
                const outline=s.locate?.boundary?.(node.kind,node.placeId);
                if (outline?.length) {
                    points=outline.concat(node.children.map(child=>child.coord));
                    maxZoom=25;
                }
            } else if (node.depth===4) {
                points=node.children.flatMap(child=>child.item ? S.corners(child.item) : child.corners || child.points);
                if (node.children.every(child=>child.approximate)) maxZoom=9;
                else if (node.children.some(child=>child.item || child.corners)) maxZoom=25;
            } else if (node.depth===5) {
                points=node.corners || points;
                maxZoom=node.approximate?9:node.corners?25:20;
            } else if (node.depth===2 || node.depth===3) {
                // A single destination has no natural scale. Keep the normal
                // next-level zoom until there are distinct locations to fit.
                const first=node.children[0].coord;
                if (node.children.some(child=>child.coord[0]!==first[0] || child.coord[1]!==first[1])) maxZoom=25;
            }
            moveCamera(map,drillCamera(s,box,points,maxZoom));
            draw();
        }
        function overviewCamera(map) {
            const {lng,lat}=map.getCenter();
            return {lng,lat,zoom:map.getZoom()};
        }
        function fitOpeningOverview(s) {
            const opening=s.opening;
            if (!opening?.ready || !localAccess() || opening.fitted===s.located) return;
            // A pending garden may become visible on the next sharing notification.
            // Keep the default world camera when no authorized garden has a location.
            if (!s.waitingForView) s.opening=null;
            if (!s.located.length) return;
            opening.fitted=s.located;
            opening.camera=null;
            s.hold={depth:5,projectOnly:true};
            const map=s.engine.map;
            map.jumpTo(drillCamera(s,box,s.located.flatMap(S.corners),23));
            opening.camera=overviewCamera(map);
        }
        function render(time) {
            const s=session;
            if (!s?.engine) return;
            s.frame=0;
            if (switching) return;
            const map=s.engine.map,w=box.clientWidth,h=box.clientHeight;
            if (s.actor!==users()?.getCurrentUser?.()?.id || s.project!==projectId() || s.file!==ui.getCurrentFile?.()) {
                reload(true);return;
            }
            if (!permitted() && (s.items.length || s.projects.length || s.communities.length)) {
                invalidateAccess(s);return;
            }
            if (!w || !h) return;
            fitOpeningOverview(s);
            s.globe?.sync();
            const z=map.getZoom();
            // The editor owns a private preview. Storage, camera history and
            // publishing continue to see only the committed entries in s.items.
            hierarchy(s);
            if (s.hold && !map.isEasing?.()) {
                // Fit animations can cross several scale bands. Keep the requested tier until the next zoom.
                const center=map.getCenter();
                if (s.hold.zoom==null) Object.assign(s.hold,{zoom:z,lng:center.lng,lat:center.lat});
                else if (Math.abs(s.hold.zoom-z)>.00001) s.hold=null;
                else if (Math.abs(S.wrap(s.hold.lng-center.lng))>1e-8 || Math.abs(s.hold.lat-center.lat)>1e-8) {
                    s.hold.branch=null;
                    s.hold.projectOnly=false;
                }
            }
            map.capabilities?.wrapFit?.(!!s.hold?.wrap);
            s.depth=s.placement ? 5 : (s.hold?.depth??H.level(z,s.depth));
            s.collapsed=s.depth!==5;
            const blend=projectBlend(s,time,s.depth>=4 && !s.placement);
            const credits=[s.locationStatus.textContent,mode==='Aerial'?'NASA Earth Observatory · Natural Earth':'Natural Earth',
                'GeoNames https://creativecommons.org/licenses/by/4.0/',...(s.storage.credits?.()||[])].filter(Boolean);
            const stamp=credits.join(' · ');
            if(s.creditStamp!==stamp) {
                s.creditStamp=stamp;
                if(root.TrellisMapStorage?.renderCredits) root.TrellisMapStorage.renderCredits(s.credit,credits);
                else s.credit.textContent=stamp;
            }
            s.placement?.render();
            if (s.collapsed && s.focused && !map.isEasing?.()) {
                s.focused=false; s.back=null; tree(); api.notify?.();
            }
            const hideBack=!s.back || !focused() || !canOpen(s.target);
            if (s.backButton.hidden!==hideBack) s.backButton.hidden=hideBack;
            renderOverlays(s,map,w,h,z,blend);
            // The preview replaces the pins. Open the saved garden once its
            // destination marker is ready, without reopening it on later draws.
            if (s.savedPinKey && !map.isEasing?.()) {
                const key=s.savedPinKey;
                s.savedPinKey=null;
                if (focused() && s.target?.key===key && canOpen(s.target))
                    s.popover.showGarden(s.markers,key);
            }
        }
        /** NEW: cancel any pending provider work before restoring diagram tools. */
        function closePlacement(s,restoreCamera=true) {
            s.placement?.dispose();
            s.placement = null;
            s.hud.classList.remove('trellis-placing');
            api.notify?.();
            if (s.placementKey) root.removeEventListener('keydown',s.placementKey,true);
            s.placementKey=null;
            if (s.placementOrigin) {
                s.panel.hidden=s.placementOrigin.panel;
                s.hold=s.placementOrigin.hold;
                s.placementOrigin=null;
            }
            if (s.placementCell) {
                s.placementCell=s.hierarchy=null;
            }
            s.form.replaceChildren();
            if (s.beforePlacement) {
                const camera=s.beforePlacement;
                s.beforePlacement=null;
                if (restoreCamera) moveCamera(s.engine.map,camera);
            }
            draw();
        }
        function startPlacement(s) {
            s.globe?.reset();
            s.opening=null;
            s.savedPinKey=null;
            s.engine.map.stop?.();
            s.popover.close();
            s.beforePlacement=s.state();
            s.placementOrigin={panel:s.panel.hidden,hold:s.hold};

            s.panel.hidden=false;
            s.hud.classList.add('trellis-placing');
            api.notify?.();
            s.hold=null;
            graph.clearSelection(); epoch++;
            s.placementKey=e=>{
                if (e.key==='Escape' && !e.isComposing && session===s) {
                    e.preventDefault();e.stopImmediatePropagation();closePlacement(s);
                }
            };
            root.addEventListener('keydown',s.placementKey,true);
        }
        function placementDetails(form,actions) {
            const details=button(actions,'Location details',()=>expand(details.getAttribute('aria-expanded')!=='true'));
            function expand(value) {
                form.classList.toggle('show-location-details',value);
                details.setAttribute('aria-expanded',String(value));
            }
            expand(false);
            return ()=>expand(true);
        }
        function centerPoint() {
            return graph.getCenterInsertPoint?.({width:160,height:100}) || {
                x:(box.scrollLeft+box.clientWidth/2)/view.scale-view.translate.x-80,
                y:(box.scrollTop+box.clientHeight/2)/view.scale-view.translate.y-50
            };
        }
        function createAtCenter(type) {
            const modules=graph.__trellisModules;
            const cell=modules.createModuleAtPoint(centerPoint(),type);
            if (cell) {
                modules.clusters?.revealCell(cell);
                graph.setSelectionCell(cell);
                graph.scrollCellToVisible?.(cell,true);
            }
            return cell;
        }
        // A form owns this placement. Keep the live workspace (including a return
        // trip from Map to the creation wizard) mounted behind a modal Explore view.
        let picker = null;
        async function pickLocation({name,cell,check,signal,mount}) {
            if (picker || transition || session?.placement || signal.aborted) throw Error('Finish the current placement first.');
            session?.globe?.reset();
            const original = owner();
            function allowed() {
                return currentOwner(original) && permitted() && graph.isEnabled() && original.file?.isEditable?.() !== false &&
                    (!cell || model.contains(cell) && readable(cell) && canPlace({cell}));
            }
            function verify() {
                if (!allowed()) throw Error('Garden access changed. Reopen the form.');
                check();
            }
            verify();
            const dialog = el(document.body,'dialog','trellis-explore-picker trellis-surfaces');
            dialog.classList.add('trellis-native-picker');
            dialog.setAttribute('aria-label','Explore garden location');
            const stage = el(dialog,'div','trellis-picker-stage');
            const host = el(stage,'div','trellis-map-host');
            const hud = el(stage,'div','trellis-map-hud trellis-surfaces');
            const canvas = el(hud,'canvas');
            const tools = el(hud,'div','trellis-map-tools trellis-map-selector');
            const notice = el(hud,'div','trellis-map-notice');
            notice.setAttribute('role','status');
            const credits = el(hud,'div','trellis-map-credit');
            const panel = el(dialog,'aside','trellis-map-explore');
            el(panel,'strong','','Adjusting location · '+name);
            const form = el(panel,'form');
            const message = el(panel,'small');
            message.setAttribute('role','alert');
            const actions = el(panel,'div','trellis-location-actions');
            const showDetails=placementDetails(form,actions);
            const result = Promise.withResolvers();
            let engine, storage, editor, gestures, resize, offLock, frame, entries = [], done = false;
            let layer = returnView() || (active() ? mode : preferred()==='Diagram' ? personal().read('lastGeographicView','Aerial') : preferred());
            if (layer !== 'Map') layer = 'Aerial';
            function close(value,error) {
                if (done) return;
                done = true;
                if (error) result.reject(error);
                else result.resolve(value);
            }
            const cancel = () => close(null);
            picker = cancel;
            const fail = error => close(null,error);
            function refresh() {
                if (done) return;
                try {
                    verify();
                    entries=S.entries(ui,readable).filter(item=>item.a);
                    storage?.reconcile();
                    schedule();
                } catch(error) { fail(error); }
            }
            function schedule() {
                if (!done && engine && !frame) frame=requestAnimationFrame(paint);
            }
            function paint() {
                frame=0;
                if (done || !engine) return;
                const map=engine.map, z=map.getZoom(), center=map.getCenter().lng;
                canvas.width=host.clientWidth; canvas.height=host.clientHeight;
                const ctx=canvas.getContext('2d');
                for (const item of entries) {
                    if (item.cell===cell || z<6 || !readable(item.cell)) continue;
                    const {lat,lng}=item.a, k=S.scale(lat,z);
                    const point=map.project([center+S.wrap(lng-center),lat]);
                    const g=S.gardenBounds(item.cell), r=Math.max(5,Math.hypot(g.width,g.height)*k/2);
                    if (point.x < -r || point.x > canvas.width+r || point.y < -r || point.y > canvas.height+r) continue;
                    if (r>5) paintGarden(ctx,item,point,k,map.getBearing(),true);
                    else {
                        ctx.fillStyle='#21674d'; ctx.beginPath(); ctx.arc(point.x,point.y,4,0,Math.PI*2); ctx.fill();
                    }
                }
                paintPlacement(ctx,editor,cell,map);
                editor?.render();
            }
            function updateLayer() {
                for (const b of layers) b.setAttribute('aria-pressed',String(b.textContent===layer));
                engine?.setMode(layer);
                const sources=[layer==='Aerial'?'NASA Earth Observatory · Natural Earth':'Natural Earth',...(storage?.credits?.() || [])];
                root.TrellisMapStorage.renderCredits(credits,sources);
            }
            // Avoid an empty street-level view when only the bundled overview is available.
            function zoom() {
                // The software renderer has no vector street layer.
                const streets=storage.streetZoom()>0 && !!engine.map.capabilities?.vectorStreets;
                const aerial=layer==='Aerial' && storage.maxZoom()>6;
                return streets || aerial ? 18 : 10;
            }
            const layers=['Map','Aerial'].map(value=>button(tools,value,()=>{
                layer=value; updateLayer();
            }));
            for (const [text,delta] of [['−',-1],['+',1]]) {
                button(tools,text,()=>engine?.map.jumpTo({zoom:engine.map.getZoom()+delta}))
                    .setAttribute('aria-label',delta>0?'Zoom in':'Zoom out');
            }
            button(tools,'Fit garden',()=>editor?.fit?.());
            const confirm=button(actions,'Use this location',()=>{
                try {
                    verify();
                    editor.validate();
                    if (!editor.point) throw Error('Select a garden location.');
                    close(editor.snapshot());
                } catch(error) { showDetails();message.textContent=error.message; }
            });
            confirm.disabled=true;
            form.onsubmit=e=>{e.preventDefault();confirm.click();};
            button(actions,'Cancel',cancel);
            function keydown(event) {
                if (event.key==='Escape' && !event.isComposing) {
                    event.preventDefault(); event.stopImmediatePropagation(); cancel();
                }
            }
            async function load() {
                notice.textContent='Opening map…';
                // Compute tile coverage from committed, accessible gardens only. The
                // temporary point must never enter download or publication workflows.
                entries=S.entries(ui,readable).filter(item=>item.a);
                storage=root.TrellisMapStorage.create(ui,document.createDocumentFragment(),()=>entries,change=>{
                    if (!done && engine) {engine.refresh(change); updateLayer();}
                },()=>!done && allowed());
                const created=await root.TrellisMap.create(host,storage,text=>{
                    if (done) return;
                    notice.textContent=engine && zoom()===10 && (!text || /^Flat map\.?\s*$/.test(text))
                        ? 'Regional overview only. Enter an address or coordinates for precise placement.' : text;
                });
                if (done) {created.dispose(); return;}
                engine=created;
                verify();
                notice.textContent='';
                updateLayer();
                const map=engine.map;
                gestures=root.TrellisGestures.install({box:host,host,overlay:hud,map});
                editor=mount(form,{map,host:hud,zoom,redraw:schedule});
                map.on('move',schedule);
                map.on('webglcontextlost',()=>fail(Error('Map unavailable. Reopen Explore or enter coordinates.')));
                resize=new ResizeObserver(()=>{ if (!done) {map.resize();schedule();} });
                resize.observe(host);
                refresh();
                confirm.disabled=false;
                confirm.focus({preventScroll:true});
            }
            try {
                dialog.oncancel=event=>{event.preventDefault();cancel();};
                dialog.onclose=cancel;
                dialog.showModal();
                root.addEventListener('keydown',keydown,true);
                signal.addEventListener('abort',cancel,{once:true});
                model.addListener('change',refresh);
                root.addEventListener('trellisSharingStatusChanged',refresh);
                root.addEventListener('trellisUsersStoreChanged',refresh);
                offLock=root.trellisIdentity?.onLocked?.(cancel);
                load().catch(error=>fail(Error('Could not open Explore. '+error.message+' You can enter coordinates instead.')));
                return await result.promise;
            } finally {
                done=true;
                picker=null;
                signal.removeEventListener('abort',cancel);
                root.removeEventListener('keydown',keydown,true);
                model.removeListener(refresh);
                root.removeEventListener('trellisSharingStatusChanged',refresh);
                root.removeEventListener('trellisUsersStoreChanged',refresh);
                offLock?.();
                cancelAnimationFrame(frame);
                resize?.disconnect();
                editor?.dispose(); gestures?.dispose(); engine?.dispose(); storage?.dispose();
                if (dialog.open) dialog.close();
                dialog.remove();
            }
        }
        function createModule(type,point) {
            const s=session;
            if (picker || !s?.engine || s.placement || !localAccess() || !graph.isEnabled() || ui.getCurrentFile?.()?.isEditable?.()===false ||
                root.TrellisContentPolicy?.isWorkspace?.(ui)===false) {
                report(new Error('Finish placement or open an editable workspace to add a module.'));
                return;
            }
            if (type!=='garden') return inDiagram(()=>createAtCenter(type));
            const map=s.engine.map, p=point ? map.unproject([point.x,point.y]) : map.getCenter();
            const anchor=S.anchor({v:1,lng:S.wrap(p.lng ?? p[0]),lat:p.lat ?? p[1],bearing:0});
            if (!anchor) return report(new Error('Zoom in and choose a location on the map.'));
            return navigate(()=>newGarden(s,anchor));
        }
        function newGarden(s,initialAnchor) {
            if (session!==s || !localAccess()) return;
            const original=owner();
            startPlacement(s);
            const form=el(s.form,'form');
            el(form,'strong','','New garden location');
            const editor=s.placement=root.TrellisLocationEditor.create(ui,form,{
                initialAnchor, external:{map:s.viewport,host:s.hud,redraw:draw},
                store:()=>root.TrellisProjectLocation.read(ui)?.references || graph.__trellisReferences.read(s.target?.cell)
            });
            const actions=el(form,'div','trellis-location-actions'), message=el(form,'small');
            message.setAttribute('role','alert');
            form.onsubmit=e=>{
                e.preventDefault();
                if (session!==s || s.placement!==editor || transition) return;
                try {
                    if (!currentOwner(original) || !localAccess() || !graph.isEnabled() || original.file?.isEditable?.()===false)
                        throw Error('Workspace changed. Reopen placement.');
                    editor.validate();
                    const location=editor.attributes(),footprint=editor.footprint;
                    inDiagram(()=>graph.__trellisSettings?.createGarden(centerPoint(), {location,footprint,onClose:resume}));
                } catch (error) { showDetails();message.textContent=error.message; }
            };
            const showDetails=placementDetails(form,actions);
            button(actions,'Cancel',()=>closePlacement(s));
            el(actions,'button','','Continue').type='submit';
            form.scrollIntoView?.({block:'nearest'});
            draw();
        }
        function place(item,approved=false) {
            if (!approved) return navigate(()=>place(item,true)); // NEW
            const s=session, L=root.TrellisProjectLocation;
            if (!s?.engine || !canPlace(item) || s.byKey.get(item.key)?.cell!==item.cell) return;
            closePlacement(s);
            changePage(item);
            const target=s.byKey.get(item.key);
            if (!target || !canPlace(target)) return;
            startPlacement(s);
            const original=owner();
            s.placementCell=target.cell;
            const form=el(s.form,'form');
            el(form,'strong','','Adjusting location · '+target.name);
            const editor=s.placement=root.TrellisLocationEditor.create(ui,form,{
                cell:target.cell, external:{map:s.viewport,host:s.hud,redraw:draw},
                onChange:draw,
                store:()=>L.read(ui)?.references || graph.__trellisReferences.read(target.cell)
            });
            const actions=el(form,'div','trellis-location-actions'), message=el(form,'small');
            message.setAttribute('role','status');
            const showDetails=placementDetails(form,actions);
            button(actions,'Cancel',()=>closePlacement(s));
            el(actions,'button','','Save location').type='submit';
            if (target.a) button(editor.wrap,'Remove location',()=>commit(true));
            function commit(remove) {
                if (s!==session || s.placement!==editor) return;
                try {
                    if (!currentOwner(original) || !canPlace(target) || !model.contains(target.cell) ||
                        graph.__trellisSharing?.isPendingCell?.(target.cell) ||
                        !s.items.some(i=>i.cell===target.cell && i.page===ui.currentPage)) throw Error('Garden changed. Reopen Explore.');
                    editor.validate();
                    const beds=remove ? null : root.TrellisGardenPlacement?.prepare(graph,editor.footprint);
                    if (!remove && beds===null) return;
                    const values=editor.attributes(remove);
                    command.place(target.cell,values,{beds,footprint:remove?null:editor.footprint,
                        authorize:()=>session===s && s.placement===editor && currentOwner(original) && canPlace(target)});
                    s.previews.delete(target.cell);
                    // Save moves directly from the preview to the new location.
                    closePlacement(s,remove);
                    collect({recenter:remove});
                    if (!remove) {
                        const saved=s.byKey.get(target.key);
                        focus(saved,true,true);
                        if (saved && saved.cell===focused()) s.savedPinKey=saved.key;
                    }
                } catch (error) {
                    message.textContent='Not saved. '+error.message;
                    showDetails();
                }
            }
            form.onsubmit=e=>{e.preventDefault();commit(false);};
            form.scrollIntoView?.({block:'nearest'});
            draw();
        }
        async function loadDirectory(s) {
            if (s.communities.length) {s.locationStatus.textContent='Updating locations…';draw();}
            const result=await dataset.directory(s);
            if (!result || s!==session) return;
            s.storage?.directory?.(s.projects,s.project);
            warmVisible(s);
            s.locationStatus.textContent=locationLabel(result.status,result.time);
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
            const id=projectId(), listed=new Set(), access=root.TrellisProjectAccess;
            const view=access?.mapView(s,id) || s;
            const caption=(p,title)=>{
                const row=view.entries?.get(p?.diagramId || id) || p;
                const label=access?.label(row);
                return title+(label?' · '+label:'');
            };
            function lastVerified(parent,p) {
                const row=view.entries?.get(p?.diagramId || id) || p;
                const time=access?.verified(row);
                if (time) el(parent,'small','',time);
            }
            function branch(parent,key,title,open,joined) {
                const d=el(parent,'details');d.dataset.key=key;d.open=open||old.has(key);
                el(d,'summary',joined?'joined':'',title);return d;
            }
            function current(parent,p,c) {
                const d=branch(parent,'current',caption(p,p?.name || 'Current project'),true,true);
                lastVerified(d,p);
                if (!s.items.length) el(d,'small','','No accessible gardens');
                const unlocated=s.items.filter(i=>!i.a);
                const located=s.items.filter(i=>i.a);
                for (const item of located.concat(unlocated)) {
                    if (item===unlocated[0]) el(d,'small','','Unlocated · '+unlocated.length);
                    const row=el(d,'div','trellis-map-row');
                    const b=button(row,(item.cell===focused()?'◉ ':item.a?'○ ':'')+item.name,()=>focus(item));
                    b.disabled=!item.a; b.setAttribute('aria-current',String(item.cell===focused()));
                    if (!item.a) b.title='Unlocated garden'; // A garden without an anchor never contributes to bounds.
                    if (canPlace(item)) button(row,item.a?'Edit':'Place',()=>place(item));
                    else if (!item.a) el(row,'small','','Unlocated');
                }
                if (c) publication(d,p,c); // CHANGE
            }
            function project(parent,p,c) {
                listed.add(p.diagramId);
                if (localAccess() && id && p.diagramId===id && (!c||p.joined)) {current(parent,p,c);return;}
                const entry=view.projects.find(v=>v.diagramId===p.diagramId && !v.departing);
                const joined=!!entry && (!c || p.joined);
                const d=branch(parent,p.diagramId,access?caption(p,p.name):p.name+(joined?'':' · No access'),false,joined);
                lastVerified(d,p);
                if (!joined) {
                    el(d,'small','',p.description || 'Membership required');
                    for (const [i,a] of (p.mapPreviews||[]).entries()) button(d,'View published location '+(i+1),()=>{
                        s.hold={depth:5};
                        s.engine?.map.easeTo({center:[a.lng,a.lat],zoom:a.visibility==='approximate'?9:16,duration:reducedMotion()?0:450});
                        draw();
                    });
                    return;
                }
                d.ontoggle=async()=>{
                    if (!d.open || !d.isConnected || old.has(p.diagramId)) {old.delete(p.diagramId);return;}
                    try {
                        await root.TrellisGardenHome.openPath(ui,entry.available?entry.path:null,{
                            diagramId:entry.diagramId,download:entry.available?undefined:entry.diagramId,starterPending:entry.starterPending,
                            isActive:()=>s===session && permitted() && !s.blocked?.has(entry.diagramId) &&
                                s.projects.some(p=>!p.departing && p.diagramId===entry.diagramId)
                        });
                    } catch(e) {ui.handleError(e);} finally {d.open=false;}
                };
            }
            for (const c of view.communities) {
                const joined=c.joined!==false;
                const group=branch(tree,c.id,c.name+(joined?'':' · Not joined'),c.gardens.some(p=>p.diagramId===id),joined);
                const label=locationLabel(root.navigator?.onLine===false?'offline':s.directoryFailed?'failed':c.mapStatus,c.lastSync); // NEW
                if (label) el(group,'small','',label);
                if (!joined) {el(group,'small','','Community membership required'); continue;}
                for (const p of c.gardens) project(group,p,c);
            }
            if (view.includeCurrent!==false && localAccess() && !tree.querySelector('[data-key="current"]')) current(tree,view.projects.find(p=>p.diagramId===id));
            for (const p of view.projects) if (p.diagramId!==id && !listed.has(p.diagramId)) project(tree,p);
            if (!tree.children.length && s.accessFilter && s.accessFilter!=='all') el(tree,'small','','No projects match this filter.');
        }
        // NEW: Consent is an undoable garden attribute. Only accepted project evidence supplies community pins.
        function publication(parent,project,community) {
            const s=session, item=s.target, cell=focused(), actor=users()?.getCurrentUser?.();
            if (!cell || !actor || !item.a || !users().isEnabled()) return;
            const owner=(users().managesGarden?.(cell) ?? cell.getAttribute('trellis_owner_user_id')===actor.id);
            const key='trellis_geographic_publication', raw=cell.getAttribute(key);
            let grant;
            try {grant=JSON.parse(raw||'null');} catch {grant=null;}
            const live=grant && grant.communityId===community.id && grant.generation===project.bindingGeneration &&
                (!users().usesProjectOwnership?.() || users().listUsers().some(user => user.id===grant.owner && user.admin && !user.disabled));
            if (!owner && !(raw && project.canAdminister)) return;
            const d=el(parent,'details');el(d,'summary','','Community location · '+item.name);
            el(d,'small','','Members of '+community.name+' will see the saved location and future moves. Offline devices keep the last verified point until they sync. Prior points may remain in history.');
            const select=el(d,'select');select.setAttribute('aria-label','Location visibility');
            for(const [value,title] of [['private','Private'],['approximate','Approximate (0.1° grid)'],['exact','Exact location']])
                el(select,'option','',title).value=value;
            select.value=owner && live ? grant.visibility : 'private';
            select.disabled=!owner || project.bindingGeneration==null;
            const authorized=()=>s===session && s.target===item && focused()===cell && localAccess() &&
                readable(cell) && graph.isEnabled() && ui.getCurrentFile?.()?.isEditable?.()!==false &&
                users().getCurrentUser()?.id===actor.id && s.communities.includes(community) &&
                community.gardens.includes(project) && project.joined &&
                (owner ? (users().managesGarden?.(cell) ?? cell.getAttribute('trellis_owner_user_id')===actor.id) : project.canAdminister);
            button(d,owner?'Update published pin':'Withdraw pin',()=>{
                if (!authorized() || cell.getAttribute(key)!==raw) {
                    s.notice.textContent='Select the garden again to manage sharing.';return;
                }
                const point=S.preview(S.anchor(cell.getAttribute(S.key)),select.value);
                if (point && (!owner || project.bindingGeneration==null || !root.confirm('Share '+point.lat+', '+point.lng+' and future moves with members of '+community.name+'?'))) return;
                const value=point ? JSON.stringify({v:1,owner:actor.id,communityId:community.id,generation:project.bindingGeneration,visibility:select.value}) : null;
                try {
                    command.publish(cell,value,authorized);
                    if ((cell.getAttribute(key)||null)!==value) throw Error('The location visibility change was rejected.');
                    s.notice.textContent='Community visibility updates after project save and sync.';
                } catch(error){ui.handleError(error);}
            });
        }
        /** Discard stale adapters on every document or actor change, including asynchronous initialisation. */
        function restorePreferredView(overview=false) {
            if (disposed) return;
            if (session?.shortcutPreference && preferred()===session.shortcutPreference) return;
            if (returnView() && preferred()===excursion.preference) return;
            excursion=null;
            // Avoid covering the blank startup workspace before a project opens.
            const file=ui.getCurrentFile?.();
            apply(file?.fileObject?.path || file?.__trellisStarterSetup ? preferred() : personal().read('canvasView','Diagram'),
                overview && file ? {overview:true} : undefined);
        }
        // Applying a map preference calls stopEditing. A live reset or storage
        // notification must leave an unfinished Diagram label with its owner.
        let pendingPreference = false;
        listen(graph, 'editingStopped', () => {
            if (!pendingPreference) return;
            pendingPreference = false;
            restorePreferredView();
        });
        function reload(file=false) {
            pendingPreference = false;
            if (disposed) return;
            picker?.();
            excursion=null;
            if (session) leave(!file);
            restorePreferredView(true);
        }
        function onPage() {
            diagramGestures?.reset();
            if (session) {
                session.globe?.reset();
                session.opening=null;
                session.gestures?.reset();
                cancelCameraSave(session);
                if (session.file===ui.getCurrentFile?.()) session.document=model.getRoot();
            }
            picker?.();
            refreshSwitch();
            if (excursion && !currentOwner(excursion)) return reload(true);
            if (!session || switching) return;
            if (session.placement) closePlacement(session);
            snapshot();collect();
            const next=session.items.find(i=>i.page===ui.currentPage && i.a); // A page change never opens a different project.
            if (next) focus(next,true,false,{explicit:false});
        }
        function changed(_,event) {
            if (!session || switching) return;
            const changes=event?.getProperty('changes')||[];
            const permissions=changes.some(change=>change.attribute==='trellis_owner_user_id' ||
                change.attribute==='trellis_geographic_publication' || 'visible' in change);
            for(const change of changes) {
                for(const cell of [change.cell,change.child,change.previous,change.parent]) {
                    const garden=gardenOf(cell);
                    if(garden) session.previews.delete(garden);
                }
            }
            clearTimeout(session.timer);
            if (permissions && !command.active()) return invalidateAccess(session);
            session.timer=setTimeout(collect,60);
        }
        function invalidateAccess(s) {
            s.previews.recheck();
            s.canvas.getContext('2d')?.clearRect(0,0,s.canvas.width,s.canvas.height);
            s.popover.close();
            for (const marker of s.markers.values()) {
                marker.remove();s.popover.update(marker);
            }
            s.markers.clear();
            collect();
            s.savedPinKey=null;
            if (!s.target || !canPlace(s.target)) s.backButton.hidden=true;
            api.notify?.();
        }
        function sharingReady(event) {
            refreshSwitch();
            const s=session;
            if (!s || event.detail?.file!==ui.getCurrentFile?.()) return;
            if (s.waitingForView || s.items.some(i=>!readable(i.cell)) || s.previews.accessChanged() ||
                s.placement?.footprint?.beds && [...s.placement.footprint.beds.keys()].some(c=>!readable(c)))
                invalidateAccess(s);
        }
        root.addEventListener('trellisSharingStatusChanged',sharingReady);
        cleanup.push(()=>root.removeEventListener('trellisSharingStatusChanged',sharingReady));
        function sessionChanged() { // CHANGE: a roster refresh for this document should preserve the camera and explicit map focus.
            if (returnView() && permitted()) return;
            if (!session || session.project!==projectId() || session.actor!==users()?.getCurrentUser?.()?.id || session.document!==model.getRoot() || !permitted()) return reload();
            invalidateAccess(session);
        }
        const api=graph.__trellisGeographic={
            focused,
            active,editing,mount,notify,restorePreferredView,inDiagram,returnView,returnToMap,openGarden,createModule,pickLocation,
            epoch:()=>epoch,refreshControls(){ for (const fn of controls) fn(); },
            currentGardens:()=>session?.items.filter(i=>i.a && i.page===ui.currentPage).map(i=>i.cell)||[],
            focusCell:cell=>focus(session?.items.find(i=>i.cell===cell)),
            dispose(){disposed=true;picker?.();leave(false);cleanup.forEach(fn=>fn());controls.clear();delete graph.__trellisGeographic;}
        };
        listen(model,'change',changed);
        function monitor() {
            sessionMonitor?.();
            sessionMonitor=root.TrellisMapStorage?.monitor?.(()=>!!ui.getCurrentFile?.()?.fileObject?.path &&
                !ui.openingFile && !ui.__trellisDocumentResetDepth && !ui.getCurrentFile()?.__trellisStarterSetup &&
                permitted() && !!projectId(),ui.getCurrentFile?.()); // CHANGE
        }
        let sessionMonitor;
        monitor(); cleanup.push(()=>sessionMonitor?.());
        listen(ui.editor,'fileLoaded',()=>{monitor();reload(true);}); // CHANGE
        listen(ui.editor,'pageSelected',onPage);
        listen(ui,'pageSelected',onPage);
        listen(graph.getSelectionModel(),'change',()=>{
            if (active() && !switching && graph.getSelectionCount()) graph.clearSelection();
        });
        for (const name of ['trellisUsersSessionChanged','trellisUsersStoreChanged']) {
            root.addEventListener(name,sessionChanged);cleanup.push(()=>root.removeEventListener(name,sessionChanged));
        }
        cleanup.push(preferences.subscribe(reason=>{
            if (reason.identity && reason.profile && !root.trellisIdentity && session) sessionChanged(); // CHANGE
            else if (reason.identity) reload();
            else if (reason.reset || 'storage' in reason || reason.changed?.includes('"appearance"')) {
                pendingPreference = !!graph.isEditing?.();
                if (!pendingPreference) restorePreferredView();
            }
        }));
        queueMicrotask(()=>{if(!disposed && !session && !picker) reload();});
        return api;
    }
    root.TrellisGeographic={install};
})(window);
