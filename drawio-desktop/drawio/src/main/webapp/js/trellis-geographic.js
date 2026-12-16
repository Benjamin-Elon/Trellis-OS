// NEW: MapLibre owns the camera in geographic mode. Draw.io remains the only editable surface.
(function (root) {
    'use strict';
    const S = root.TrellisSpatial, H=root.TrellisMapHierarchy, modes = ['Diagram','Map','Aerial'];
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
    const reducedMotion = () => root.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let popoverId=0;
    const icons={
        country:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18M12 3q-8 9 0 18 8-9 0-18',
        region:'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15',
        city:'M2 21h20M4 21V9h6m0 12V3h9v18M13 7h2m-2 4h2m-2 4h2M7 13v1m0 3v1',
        community:'M15 8a3 3 0 1 1-6 0 3 3 0 1 1 6 0M6 20v-2a6 5 0 0 1 12 0v2M5 6a3 3 0 0 0 0 6M2 19v-2q0-3 3-3M19 6a3 3 0 0 1 0 6M22 19v-2q0-3-3-3',
        project:'M3 10l9-7 9 7v10H3zM10 20v-6h4v6',
        garden:'M12 21v-7C12 8 16 5 22 5q-1 10-10 9C12 8 9 6 2 6q1 9 10 8M7 21h10'
    };
    function pinIcon(b,kind) {
        const icon=el(b,'span','trellis-pin-icon');
        icon.setAttribute('aria-hidden','true');
        const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
        const path=document.createElementNS(svg.namespaceURI,'path');
        svg.setAttribute('viewBox','0 0 24 24');path.setAttribute('d',icons[kind]);
        svg.append(path);icon.append(svg);
    }

    // A click promotes the hover preview to a persistent, non-modal dialog.
    function pinPopover(hud,container,details,zoom) {
        let trigger;
        const card=el(container,'div','trellis-map-project');
        card.id='trellis-map-project-'+(++popoverId);
        card.setAttribute('role','dialog');
        const heading=el(card,'div','trellis-map-row'),name=el(heading,'strong');
        name.id=card.id+'-name';
        card.setAttribute('aria-labelledby',name.id);
        const dismiss=button(heading,'×',()=>close(true));
        dismiss.setAttribute('aria-label','Close pin details');
        const type=el(card,'small','trellis-pin-type');
        const description=el(card,'p'), city=el(card,'div'), count=el(card,'div');
        const enter=button(card,'Zoom to garden',()=>{const node=trigger.node;close();zoom(node);});
        enter.classList.add('trellis-map-project-zoom');
        let timer,sticky=false,returning=false;
        const contains=node=>trigger?.contains(node)||card.contains(node);
        function position() {
            const anchor=trigger.getBoundingClientRect(),rect=hud.getBoundingClientRect();
            const x=anchor.left-rect.left, y=anchor.top-rect.top;
            const left=Math.max(8,Math.min(x,rect.width-card.offsetWidth-8));
            const below=y+anchor.height+8, above=y-card.offsetHeight-8;
            const top=below+card.offsetHeight<=rect.height-8?below:Math.max(8,above);
            card.style.left=left+'px'; card.style.top=top+'px';
        }
        function refresh() {
            if (card.inert) return;
            const info=details(trigger.node);
            name.textContent=trigger.node.name;
            type.textContent=info.type;
            description.textContent=info.description||'';
            city.textContent=info.city||'';
            count.textContent=info.count;
            enter.textContent=info.action;
            position();
        }
        function open(b,pin=false) {
            if (b.inert || !b.isConnected) return;
            if (trigger!==b) close();
            trigger=b;
            clearTimeout(timer);
            sticky ||= pin;
            card.inert=false;
            trigger.setAttribute('aria-expanded','true');
            refresh();
        }
        function close(restore=false) {
            clearTimeout(timer);
            sticky=false;
            card.inert=true;
            trigger?.setAttribute('aria-expanded','false');
            if (restore && trigger.isConnected) {
                returning=true;trigger.focus({preventScroll:true});returning=false;
            }
        }
        function leave() {
            clearTimeout(timer);
            if (!sticky && !contains(document.activeElement)) timer=setTimeout(close,160);
        }
        card.onpointerleave=leave;
        card.onpointerenter=()=>clearTimeout(timer);
        function bind(b) {
            b.setAttribute('aria-haspopup','dialog');
            b.setAttribute('aria-controls',card.id);
            b.setAttribute('aria-expanded','false');
            b.onpointerenter=e=>{
                clearTimeout(timer);
                if (e.pointerType!=='touch' && !sticky) timer=setTimeout(()=>open(b),200);
            };
            b.onpointerleave=()=>{if (!sticky) leave();};
            b.onfocus=()=>{if (!returning && b.matches(':focus-visible')) open(b);};
            b.onclick=e=>{
                if (sticky && trigger===b) return close();
                open(b,true);
                if (!e.detail) enter.focus({preventScroll:true});
            };
        }
        // Let a drag move the map under a pinned card. Only an outside click or
        // keyboard focus change should dismiss it.
        function outside(e) {
            if (e.type==='focusin' && !e.target.matches(':focus-visible')) return;
            if (!contains(e.target)) close();
        }
        function escape(e) {
            if (e.key==='Escape' && !card.inert) {
                e.preventDefault();e.stopPropagation();close(contains(document.activeElement));
            }
        }
        for (const event of ['click','focusin']) document.addEventListener(event,outside,true);
        document.addEventListener('keydown',escape,true);
        for (const event of ['pointerdown','mousedown','click','keydown','keyup','wheel'])
            card.addEventListener(event,e=>e.stopPropagation());
        close();
        return {bind,close,refresh,update(b,changed){
            if (trigger!==b) return;
            if (b.inert || !b.isConnected) {
                close();trigger=null;
                for (const label of [name,type,description,city,count,enter]) label.textContent='';
            }
            else if(changed) refresh();
            else if(!card.inert) position();
        },dispose(){
            close();
            for (const event of ['click','focusin']) document.removeEventListener(event,outside,true);
            document.removeEventListener('keydown',escape,true);
            card.remove();
        }};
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
        const diagramGestures=root.TrellisGestures?.install({box,graph,enabled:()=>!active(),
            onZoom:zoomed,onNativeZoom:expectNativeZoom});
        cleanup.push(()=>diagramGestures?.dispose());
        const preferred = () => personal().read('canvasView','Aerial');
        const selectedView = () => ui.getCurrentFile?.()?.__trellisStarterSetup ? preferred() : mode;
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
                const selected=selectedView();
                buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(selected===modes[i])));
                onChange?.(selected);
            };
            controls.add(update); update();
            return ()=>{controls.delete(update);field.remove();};
        }
        function choose(value) {
            if (modes.includes(value)) {
                const select=()=>{
                    excursion=automatic=null;
                    cancelZoom();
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
        let epoch=0, transition=false, placing=null, excursion=null, automatic=null;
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
        function resume(cell) {
            const next=returnView();
            if (!next) return;
            const saved=excursion;
            excursion=null;
            apply(next,{camera:saved.camera, garden:cell?.id ?? saved.camera.garden});
            if (!cell && session) session.placementSelection=saved.placementSelection;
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
                        excursion={...owner(), mode, preference:preferred(), camera:session.beforePlacement || cameraState(session),
                            placementSelection:session.placementSelection};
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
            if (!model.contains(cell) || graph.__trellisSharing?.isPendingCell?.(cell)) {
                return report(new Error('Garden unavailable. Wait for synchronization and select it again.'));
            }
            const item=session?.items.find(i=>i.cell===cell);
            if (item?.a) return focus(item);
            if (returnView() && S.anchor(cell.getAttribute(S.key))) return returnToMap(cell);
            return inDiagram(diagram);
        }
        function navigate(action) {
            if (transition) return;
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
                if (current?.target) focus(current.target,true);
            }).catch(error=>{transition=false;ui.handleError?.(error);});
        }
        function gardenOf(cell) {
            for(let c=cell;c;c=c.parent) if(S.garden(c)) return c;
            return null;
        }
        // Measure in model units. Map mode deliberately hides companions from
        // the graph view, so rendered states cannot describe the workspace.
        function readable(cell) {
            return cell && cell.visible!==false && !graph.__trellisSharing?.isPendingCell?.(cell) &&
                users()?.canReadCell?.(cell)!==false;
        }
        function workspaceFit(garden,page) {
            const group=page===ui.currentPage && graph.__trellisModules?.clusters?.getCluster?.(garden);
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
                scan(page===ui.currentPage ? model.getRoot() : page?.root);
            }
            const bounds=graph.getBoundingBoxFromGeometry(cells,true);
            return bounds?.width>0 && bounds.height>0 ?
                Math.min(box.clientWidth/bounds.width,box.clientHeight/bounds.height) : 0;
        }
        function diagramGarden() {
            const dashboard=graph.__trellisGardenDashboard;
            if (dashboard?.resolveContext) return dashboard.resolveContext().moduleCell;
            const selected=new Set(graph.getSelectionCells().map(gardenOf));
            return selected.size===1 ? [...selected][0] : null;
        }
        function atPoint(s,point) {
            const map=s.engine.map, z=map.getZoom(), lng=map.getCenter().lng;
            if (z<6 || s.blocked?.has(projectId())) return;
            const hits=[];
            for (const item of s.items) {
                const {cell,a}=item;
                if (!a || !readable(cell)) continue;
                const p=map.project([lng+S.wrap(a.lng-lng),a.lat]);
                const dx=point.x-p.x,dy=point.y-p.y,scale=S.scale(a.lat,z);
                const angle=(a.bearing-map.getBearing())*Math.PI/180;
                const x=dx*Math.cos(angle)+dy*Math.sin(angle),y=dy*Math.cos(angle)-dx*Math.sin(angle);
                if (Math.abs(x)<=cell.geometry.width*scale/2 && Math.abs(y)<=cell.geometry.height*scale/2)
                    hits.push({item,p,scale,distance:Math.hypot(dx,dy)});
            }
            return hits.find(hit=>hit.item===s.target) || hits.sort((a,b)=>a.distance-b.distance)[0];
        }
        let zoomFrame=0,nativeZoom=null,nativeTimer;
        function cancelZoom() {
            cancelAnimationFrame(zoomFrame);
            clearTimeout(nativeTimer);
            nativeZoom=null;
        }
        function centrePoint() {return {x:box.clientWidth/2,y:box.clientHeight/2};}
        function expectNativeZoom(inward,point) {
            cancelZoom();
            nativeZoom={inward,point,scale:view.scale};
            // draw.io batches fast wheel zoom and applies the scale after its preview.
            nativeTimer=setTimeout(()=>{nativeZoom=null;},(ui.wheelZoomDelay||500)+500);
        }
        function nativeScale() {
            if (nativeZoom && !active() && view.scale!==nativeZoom.scale) {
                const {scale,point,inward}=nativeZoom;
                if ((view.scale>scale)===inward) zoomed(inward,point);
                else cancelZoom();
            }
        }
        listen(view,'scale',nativeScale);
        listen(view,'scaleAndTranslate',nativeScale);
        cleanup.push(cancelZoom);
        function zoomed(inward,point=centrePoint()) {
            cancelZoom();
            const s=session, original=owner();
            if (s?.placement || transition || switching || ui.openingFile || original.file?.__trellisStarterSetup) return;
            zoomFrame=requestAnimationFrame(()=>{
                if (!currentOwner(original) || s!==session || s?.placement || transition || switching || ui.openingFile ||
                    !permitted() || !box.clientWidth || !box.clientHeight || ui.dialogs?.length) return;
                if (!s && !inward) {
                    const cell=diagramGarden();
                    if (!readable(cell) || !model.contains(cell)) return;
                    const a=S.anchor(cell.getAttribute(S.key)),state=view.getState(cell),scale=view.scale;
                    if (!a || !state || scale>=.5*workspaceFit(cell,ui.currentPage)) return;
                    const position={x:state.getCenterX()-box.scrollLeft,y:state.getCenterY()-box.scrollTop,scale};
                    const last=returnView() || (preferred()==='Diagram' ? personal().read('lastGeographicView','Aerial') : preferred());
                    navigate(()=>{
                        if (!currentOwner(original) || !permitted() || !readable(cell) || diagramGarden()!==cell ||
                            !model.contains(cell) || !S.anchor(cell.getAttribute(S.key))) return;
                        excursion=null;
                        automatic={...original,preference:preferred()};
                        apply(last==='Map'?'Map':'Aerial',{garden:cell.id,position});
                        api.notify?.();
                    });
                } else if (s?.engine && inward) {
                    const hit=atPoint(s,point);
                    if (!hit) return;
                    const {item,p,scale}=hit,fit=workspaceFit(item.cell,item.page);
                    if (!fit || scale<.65*fit) return;
                    navigate(()=>{
                        if (s!==session || s.placement || !permitted() || !s.items.includes(item) || !readable(item.cell)) return;
                        changePage(item);
                        const cell=item.cell;
                        if (!model.contains(cell)) return;
                        excursion=null;
                        automatic={...owner(),preference:preferred()};
                        apply('Diagram');
                        graph.__trellisModules?.clusters?.revealCell(cell);
                        graph.setSelectionCell(cell);
                        align(cell,p,scale);
                        api.notify?.();
                    });
                }
            });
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
        // Only user actions arm automatic navigation. Programmatic zoomTo,
        // Fit, camera restoration and the map's own alignment stay independent.
        for (const name of ['zoomIn','zoomOut']) {
            const action=ui.actions?.get?.(name), original=action?.funct;
            if (!original) continue;
            const routed=action.funct=function(...args) {
                const inward=name==='zoomIn';
                if (!active()) expectNativeZoom(inward,centrePoint());
                const result=original.apply(this,args);
                if (active()) zoomed(inward);
                return result;
            };
            cleanup.push(()=>{if (action.funct===routed) action.funct=original;});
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
            if (s!==session || s.schedulingMove || graph.__trellisSchedulingMode?.isActive() || !permitted() || !s.engine || s.placement || !s.target?.a || !s.camera) return; // CHANGE
            try { s.camera.assertOwner?.(); } catch { return; } // NEW: late move events must never write a departing user's coordinates or block teardown.
            s.camera.patch({view:cameraState(s)}); // CHANGE
        }
        function updateEdit(next) {
            const s = session;
            if (!s || s.edit === next) return;
            graph.stopEditing(false);
            epoch++; s.edit = next; graph.clearSelection();
            if (next) graph.__trellisModules?.clusters?.revealCell(next);
            box.classList.toggle('trellis-map-browse',!next);
            graph.refresh();
            if (next) {
                const previous=s.placementSelection;
                s.placementSelection=null;
                if (previous?.garden===next) graph.setSelectionCells(previous.cells.filter(cell=>model.contains(cell)));
                else graph.setSelectionCell(next);
            }
            api.notify?.();
        }
        function leave(returnView=true) {
            const s = session;
            if(returnView && s) remember(s); // NEW
            epoch++; session=null; mode='Diagram';
            if (!s) return;
            s.popover?.dispose();
            box.style.removeProperty('--trellis-garden-opacity');
            s.placement?.dispose(); // NEW
            s.resize?.disconnect(); cancelAnimationFrame(s.sizeFrame); s.off?.(); s.disconnectDirectory?.(); // CHANGE
            graph.__trellisModules?.hideCreationOverlay?.();
            s.gestures?.dispose(); s.storage?.dispose(); s.engine?.dispose();
            clearTimeout(s.timer);clearTimeout(s.recovery); cancelAnimationFrame(s.frame);
            box.classList.remove('trellis-map-live','trellis-map-browse');
            s.host.remove(); s.hud.remove();
            if (s.background) s.background.style.display = s.display;
            if (returnView) { graph.refresh(); restore(); }
            snapshots.clear(); api.notify?.();
        }
        function apply(value, destination) {
            if (disposed) return;
            cancelZoom();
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
        async function start(level=0,destination) {
            graph.__trellisModules?.hideCreationOverlay?.();
            diagramGestures?.reset();
            snapshot();
            const host = document.createElement('div'), hud = document.createElement('div');
            host.className='trellis-map-host'; hud.className='trellis-map-hud trellis-surfaces';
            box.before(host); box.after(hud);
            const s = session = {actor:users()?.getCurrentUser?.()?.id,document:model.getRoot(),level,host,hud, // CHANGE
                previews:new WeakMap(),items:[],communities:[],projects:[],background:view.getBackgroundPane?.(),
                canvas:el(hud,'canvas'),pins:el(hud,'div'),markers:new Map(),collapsed:false,edit:null};
            s.popover=pinPopover(hud,s.pins,node=>({
                ...(node.current?projectDetails(s):{}),...H.details(node)
            }),node=>navigate(()=>drill(s,node)));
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
            s.tree=el(panel,'div'); s.form=el(panel,'div');
            s.locationStatus=el(panel,'small','trellis-location-status'); // NEW
            s.locationStatus.setAttribute('role','status');
            s.notice=el(hud,'div','trellis-map-notice'); s.notice.setAttribute('role','status');
            s.credit=el(hud,'div','trellis-map-credit');
            const tools = el(hud,'div','trellis-map-tools');
            button(tools,'Explore',()=>{panel.hidden=!panel.hidden;if(panel.hidden)closePlacement(s);draw();});
            function step(inward) {
                const map=s.engine?.map;
                if (!map) return;
                map.jumpTo({zoom:map.getZoom()+(inward?1:-1)});
                zoomed(inward);
            }
            button(tools,'−',()=>step(false)).setAttribute('aria-label','Zoom out');
            button(tools,'+',()=>step(true)).setAttribute('aria-label','Zoom in');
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
            collect();
            s.storage = root.TrellisMapStorage.create(ui,panel,()=>s.items,change=>{
                if(session===s) { s.engine?.refresh(change); draw(); }
            },()=>session===s && permitted());
            measure(s);
            const engine = await root.TrellisMap.create(host,s.storage,text=>{
                s.notice.textContent=text;
                if(mode==='Aerial' && /no local imagery|partial imagery/i.test(text))
                    button(s.notice,'Switch to Map',()=>choose('Map'));
            },level);
            if (s!==session) {engine.dispose();return;}
            s.engine=engine;
            const map = engine.map;
            s.gestures=root.TrellisGestures?.install({box,graph,host,overlay:hud,map,onZoom:zoomed,onBlankTap:point=>{
                if (session!==s || s.placement || transition || !permitted() ||
                    root.TrellisContentPolicy?.isWorkspace?.(ui)===false) return;
                graph.__trellisModules?.showCreationOverlay?.(hud,point);
            }});
            map.on('move',()=>{
                if (session!==s) return;
                graph.__trellisModules?.hideCreationOverlay?.();
                draw();
            });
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
            // A saved overview can stay in browse mode without ever calling updateEdit.
            // The Diagram snapshot retains the selection for restore().
            graph.clearSelection();
            s.camera=projectId() && preferences.bucket('map-camera',[],{pageId:'project'}); // NEW
            const saved=destination?.camera || (s.camera && s.camera.read('view',null));
            const prior=saved && s.items.find(i=>i.a && i.cell.id===saved.garden && pageId(i.page)===saved.page);
            const requested=destination && s.items.find(i=>i.a && i.cell.id===destination.garden && i.page===ui.currentPage);
            if (destination?.position) {
                if (!requested) {leave();api.refreshControls();return;}
                // Hiding diagram scrollbars changes the size of the map viewport.
                // Compute its centre only once the geographic layout is mounted.
                const {x,y,scale}=destination.position, mid=centrePoint(),a=requested.a;
                s.target=requested;
                map.jumpTo({center:S.forward(a,(mid.x-x)/scale,(mid.y-y)/scale),
                    zoom:S.zoom(a.lat,scale),bearing:a.bearing});
                tree();
            } else if (destination && !destination.garden) map.jumpTo(saved);
            else if (destination && !requested && s.waitingForView) {
                s.pendingFocus=destination.garden;
                map.jumpTo(saved);
            } else if (requested && requested!==prior) focus(requested);
            else if (prior && prior.page===ui.currentPage && prior.a.lat===saved.anchor?.lat && prior.a.lng===saved.anchor?.lng && prior.a.bearing===saved.anchor?.bearing && Array.isArray(saved.center) && saved.center.every(Number.isFinite) && Number.isFinite(saved.zoom)) {
                s.target=prior; map.jumpTo(saved); tree();
            } else if (requested || item) focus(requested || item); else fit(s.items.filter(i=>i.a));
            map.on('moveend',()=>remember(s));
            s.off=root.trellisGardenCommunities?.onStatus?.(()=>{if(session===s) loadDirectory(s);});
            const reconnect=()=>loadDirectory(s); // NEW
            root.addEventListener('online',reconnect);root.addEventListener('offline',reconnect);
            // A library replica can disappear without a community directory event.
            const offShare=root.trellisShare?.onStatus?.(rows=>{
                if (session!==s || !Array.isArray(rows)) return;
                const blocked=new Set(rows.filter(p=>p.pending || p.revoked || p.retired || p.fenced || p.localRemoved).map(p=>p.diagramId));
                const changed=Array.from(blocked).some(id=>!s.blocked?.has(id)) ||
                    Array.from(s.blocked||[]).some(id=>!blocked.has(id));
                s.blocked=blocked;
                if (changed) {s.hierarchy=null;draw();loadDirectory(s);}
            });
            const offLock=root.trellisIdentity?.onLocked?.(()=>{if (session===s) leave(false);});
            s.disconnectDirectory=()=>{
                root.removeEventListener('online',reconnect);root.removeEventListener('offline',reconnect);
                offShare?.();offLock?.();
            };
            loadDirectory(s);
            draw();
        }
        function collect() {
            const s=session;
            if (!s) return;
            const access = permitted(), previous=s.target?.a;
            const waiting=s.waitingForView;
            s.waitingForView=false;
            s.hierarchy=null;
            s.items=S.entries(ui,cell=>{
                if(!access || users()?.canReadCell?.(cell)===false) return false;
                if(!graph.__trellisSharing?.isPendingCell?.(cell)) return true;
                s.waitingForView=true;
                return false;
            });
            const target=s.target?.cell || s.deferredTarget;
            s.target=s.items.find(i=>i.cell===target && i.a && i.page===ui.currentPage);
            s.deferredTarget=s.waitingForView && !s.target ? target : null;
            if (!s.target && s.edit) updateEdit(null);
            if (s.placementCell && !placing && (s.placement.stale ||
                !s.items.some(i=>i.cell===s.placementCell && canPlace(i)))) closePlacement(s);
            if (!s.placement && s.target && previous && (previous.lng!==s.target.a.lng || previous.lat!==s.target.a.lat || previous.bearing!==s.target.a.bearing)) {
                const a=s.target.a;
                s.engine?.map.jumpTo({center:[a.lng,a.lat],bearing:a.bearing});
            }
            if (!access) { s.previews=new WeakMap(); s.projects=[]; s.communities=[]; closePlacement(s); } // CHANGE
            if (!access) s.popover?.close();
            s.storage?.reconcile(); tree(); draw();
            if (s.pendingFocus && s.engine) {
                const pending=s.items.find(i=>i.a && i.cell.id===s.pendingFocus && i.page===ui.currentPage);
                if (pending || !s.waitingForView) s.pendingFocus=null;
                if (pending) return focus(pending);
            }
            if(waiting && !s.waitingForView && s.engine && !s.target && !target) {
                const first=s.items.find(i=>i.a && i.page===ui.currentPage);
                if(first) focus(first);
            }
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
        function focus(item,approved=false,animate=false) {
            if (!approved && session?.edit && item?.cell!==session.edit) return navigate(()=>focus(item,true,animate)); // NEW
            const s=session;
            if (!s || !item?.a || !permitted()) return;
            if (s.placement) closePlacement(s); // NEW
            changePage(item);
            const target=s.items.find(i=>i.cell===item.cell || i.page===item.page && i.cell.id===item.cell.id);
            if (!target?.a) return;
            s.hold=null;
            s.pendingFocus=null;
            s.target=target;
            const a=target.a,map=s.engine?.map;
            const camera={center:[a.lng,a.lat],zoom:S.zoom(a.lat,1),bearing:a.bearing};
            if (animate && !reducedMotion() && map?.easeTo) map.easeTo({...camera,duration:450});
            else map?.jumpTo(camera);
            tree(); draw();
        }
        function fit(items) {
            const map = session?.engine?.map, bounds=S.extent(items.flatMap(S.corners));
            if (!map || !bounds) return;
            session.hold=null;
            map.fitBounds(bounds,{padding:Math.min(64,box.clientWidth/5,box.clientHeight/5),maxZoom:23,duration:450});
        }
        /** Correct for any scroll compensation applied by the draw.io page layout. */
        function align(cell,point,scale) {
            const g=cell.geometry;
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
                    root.TrellisFieldRuntime.normalizePreviewColors(svg);
                    const uri='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(svg));
                    // Check before assigning src so a rejected preview never caches the policy's placeholder.
                    const source=root.TrellisContentPolicy?.imageSource(uri);
                    if (!source) return false;
                    const image=new Image();
                    image.onload=()=>{if(session===s && s.previews.get(item.cell)===saved) {
                        Object.assign(saved,{image,width,height,x,y});draw();
                    }};
                    image.src=source;
                } catch {return false;}
            }
            if (!saved.image) return false;
            ctx.save();ctx.translate(point.x,point.y);ctx.rotate((item.a.bearing-bearing)*Math.PI/180);
            ctx.scale(scale,scale);ctx.drawImage(saved.image,-saved.x,-saved.y,saved.width,saved.height);ctx.restore();
            return true;
        }
        /** Paint neighbouring diagrams as read-only geometry. Keep their children out of the live graph model. */
        function paintGarden(ctx,item,point,scale,bearing,geometryOnly=false) {
            if (!geometryOnly && previewGarden(ctx,item,point,scale,bearing)) return; // NEW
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
        function projectName(project) {
            const file=ui.getCurrentFile?.();
            return project?.name || file?.__trellisDisplayName || file?.getTitle?.() || 'Current project';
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
            if (node.item) return focus(node.item,true,true);
            const map=s.engine.map,duration=reducedMotion()?0:450;
            if (s.placement) closePlacement(s);
            const depth=Math.min(5,node.depth+1);
            // Isolate the selected branch so unrelated pins at the same coordinates
            // cannot obscure its children. Panning restores surrounding pins.
            s.hold={depth,branch:node.key};
            // A private/local read-only or published garden never changes the open project.
            if (node.depth===5) {
                const camera={center:node.coord,zoom:node.approximate?9:20,duration};
                if (duration && map.easeTo) map.easeTo(camera);
                else map.jumpTo(camera);
            } else {
                const bounds=S.extent(node.points);
                const maxZoom=node.depth===4 && node.children.every(c=>c.approximate)?9:H.zooms[depth];
                if (node.children.length===1 && node.depth===4 && node.children[0].item) {
                    // Keep even a single garden selectable before entering its editor.
                    const camera={center:node.coord,zoom:maxZoom,duration};
                    if (duration && map.easeTo) map.easeTo(camera);
                    else map.jumpTo(camera);
                } else {
                    const pad=Math.min(60,box.clientWidth/6,box.clientHeight/6);
                    const left=s.panel.hidden?pad:Math.min(box.clientWidth/2,s.panel.offsetWidth+pad);
                    map.fitBounds(bounds,{maxZoom,padding:{top:pad,bottom:pad,left,right:pad},duration,linear:true});
                }
            }
            draw();
        }
        function render(time) {
            const s=session;
            if (!s?.engine) return;
            s.frame=0;
            if (switching) return;
            const map=s.engine.map,z=map.getZoom(),w=box.clientWidth,h=box.clientHeight;
            if (!permitted() && (s.items.length || s.projects.length || s.communities.length)) {collect();return;}
            if (!w || !h) return;
            // The editor owns a private preview. Storage, camera history and
            // publishing continue to see only the committed entries in s.items.
            const entries=s.draft ? s.items.map(i=>i.cell===s.placementCell ? {...i,a:s.draft} : i) : s.items;
            const items=entries.filter(i=>i.a), focusItem=s.target;
            const id=projectId(),project=s.projects.find(p=>p.diagramId===id && !p.departing);
            const title=projectName(project);
            if (!s.hierarchy || s.title!==title || s.hierarchyId!==id) {
                s.hierarchyId=id;
                s.title=title;
                s.hierarchy=H.build({...s,items:entries},id,title);
            }
            const visible = coord => z>=6 || !map.transform?.isLocationOccluded?.(root.maplibregl.LngLat.convert(coord)); // Suppress far-side pins during the transition.
            const projectPoint = coord => {
                const centre=map.getCenter().lng;
                return map.project([centre+S.wrap(coord[0]-centre),coord[1]]);
            };
            const scale=S.scale(focusItem?.a.lat??map.getCenter().lat,z);
            // Fit animations can cross several scale bands. Keep the requested tier until the next zoom.
            if (s.hold && !map.isEasing?.()) {
                const center=map.getCenter();
                if (s.hold.zoom==null) Object.assign(s.hold,{zoom:z,lng:center.lng,lat:center.lat});
                else if (Math.abs(s.hold.zoom-z)>.00001) s.hold=null;
                else if (Math.abs(S.wrap(s.hold.lng-center.lng))>1e-8 || Math.abs(s.hold.lat-center.lat)>1e-8)
                    s.hold.branch=null;
            }
            s.depth=s.placementCell && z>=6 ? 5 : (s.hold?.depth??H.level(z,s.depth));
            const branch=s.hold?.branch;
            const selected=node=>node.key===branch || node.key.startsWith(branch+'/');
            const scoped=branch && s.hierarchy[s.depth].some(selected);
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
            const centre=focusItem && projectPoint([focusItem.a.lng,focusItem.a.lat]);
            const radius=focusItem && Math.hypot(focusItem.cell.geometry.width,focusItem.cell.geometry.height)*scale/2;
            s.placement?.render(); // NEW
            const rotating=focusItem && map.isEasing?.() && Math.abs(S.wrap(map.getBearing()-focusItem.a.bearing))>.001;
            if (s.edit && graph.__trellisSchedulingMode?.isActive()) {
                // The scheduler owns alignment and keeps the current garden editable at every fit scale.
            } else if (!s.placement && !s.hold && focusItem && !rotating && !s.collapsed && scale>=.08 && z>=6 && centre.x>=-radius && centre.x<=w+radius && centre.y>=-radius && centre.y<=h+radius) {
                if (Math.abs(S.wrap(map.getBearing()-focusItem.a.bearing))>.001) map.setBearing(focusItem.a.bearing);
                updateEdit(focusItem.cell);
                align(s.edit,projectPoint([focusItem.a.lng,focusItem.a.lat]),scale);
            } else if (s.edit) navigate(()=>updateEdit(null)); // CHANGE
            if (s.edit && !s.collapsed && blend>0) box.style.setProperty('--trellis-garden-opacity',1-blend);
            else box.style.removeProperty('--trellis-garden-opacity');
            if (s.canvas.width!==w) s.canvas.width=w;
            if (s.canvas.height!==h) s.canvas.height=h;
            s.canvas.style.opacity=1-blend;
            const ctx=s.canvas.getContext('2d');
            ctx.clearRect(0,0,w,h);
            const painted=scoped && s.depth===5 ?
                s.hierarchy[5].filter(selected).map(node=>node.item).filter(Boolean) : items;
            if (blend<1) for (const item of painted) {
                if (s.edit===item.cell) continue;
                const point=projectPoint([item.a.lng,item.a.lat]),k=S.scale(item.a.lat,z);
                const g=item.cell.geometry,r=Math.hypot(g.width,g.height)*k/2;
                if (z>=6 && (r>=14 || item.cell===s.placementCell) && point.x>=-r && point.y>=-r && point.x<=w+r && point.y<=h+r)
                    paintGarden(ctx,item,point,k,map.getBearing());
            }
            const candidates=[],seen=new Set();
            function add(nodes,opacity,inert) {
                for(const node of nodes) {
                    if (!inert && scoped && !selected(node)) continue;
                    if (node.item && (node.item.cell===s.edit || node.item===focusItem && rotating && !s.hold)) continue;
                    if (!visible(node.coord)) continue;
                    const {x,y}=projectPoint(node.coord);
                    if (x<0||x>w||y<0||y>h) continue;
                    candidates.push({node,x,y,originX:x,originY:y,opacity,inert});
                }
            }
            if (s.depth<4) add(s.hierarchy[s.depth],1,false);
            else {
                if (blend>0 || s.collapsed) add(s.hierarchy[4],blend,!s.collapsed);
                if (blend<1 || !s.collapsed) add(s.hierarchy[5],1-blend,s.collapsed);
            }
            const active=candidates.filter(p=>!p.inert);
            H.layout(active,w,h);
            for(const p of candidates) {
                const {node,x,y,originX,originY,opacity,inert}=p;
                seen.add(node.key);
                let b=s.markers.get(node.key);
                if (!b) {
                    b=button(s.pins,'',null);
                    b.classList.add('trellis-map-pin');
                    b.dataset.kind=node.kind;
                    pinIcon(b,node.kind);
                    if (node.depth!==5) b.badge=el(b,'span','trellis-pin-count');
                    b.label=el(b,'span','trellis-pin-label');
                    s.popover.bind(b);
                    s.markers.set(node.key,b);
                }
                const changed=b.node!==node;
                if (changed) {
                    b.node=node;
                    const info=H.details(node);
                    if (b.badge) b.badge.textContent=node.children.length;
                    b.label.textContent=node.name+(node.approximate?' (approx.)':'');
                    b.setAttribute('aria-label',[node.name,info.type,info.count].filter(Boolean).join(', '));
                }
                b.inert=inert;
                b.style.opacity=opacity;
                b.style.left=x+'px';b.style.top=y+'px';
                const distance=Math.hypot(x-originX,y-originY);
                if (distance>1) {
                    if (!b.line) b.line=el(s.pins,'span','trellis-pin-line');
                    Object.assign(b.line.style,{left:originX+'px',top:originY+'px',width:distance+'px',
                        transform:'rotate('+Math.atan2(y-originY,x-originX)+'rad)'});
                } else if (b.line) {b.line.remove();b.line=null;}
                b.label.hidden=x>w-145||active.some(q=>q!==p && q.x>x && q.x-x<165 && Math.abs(q.y-y)<32);
                s.popover.update(b,changed);
            }
            for (const [key,b] of s.markers) if (!seen.has(key)) {
                b.line?.remove();b.remove();s.popover.update(b);s.markers.delete(key);
            }
        }
        /** NEW: cancel any pending provider work before restoring diagram tools. */
        function closePlacement(s) {
            s.placement?.dispose();
            s.placement = null;
            if (s.placementCell) {
                s.placementCell=s.draft=s.hierarchy=null;
            }
            s.form.replaceChildren();
            if (s.beforePlacement) {
                const camera=s.beforePlacement;
                s.beforePlacement=null;
                s.engine.map.jumpTo(camera);
            }
            draw();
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
            cancelZoom();
            const dialog = el(document.body,'dialog','trellis-explore-picker trellis-surfaces');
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
            el(panel,'strong','','Explore · '+name);
            const form = el(panel,'form');
            const message = el(panel,'small');
            message.setAttribute('role','alert');
            const actions = el(panel,'div','trellis-location-actions');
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
                    const g=item.cell.geometry, r=Math.max(5,Math.hypot(g.width,g.height)*k/2);
                    if (point.x < -r || point.x > canvas.width+r || point.y < -r || point.y > canvas.height+r) continue;
                    if (r>5) paintGarden(ctx,item,point,k,map.getBearing(),true);
                    else {
                        ctx.fillStyle='#21674d'; ctx.beginPath(); ctx.arc(point.x,point.y,4,0,Math.PI*2); ctx.fill();
                    }
                }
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
                const streets=storage.streetZoom()>0 && !!engine.map.panBy;
                const aerial=layer==='Aerial' && storage.maxZoom()>6;
                return streets || aerial ? 18 : 10;
            }
            const layers=['Map','Aerial'].map(value=>button(tools,value,()=>{
                layer=value; updateLayer();
                if (engine && engine.map.getZoom()>14 && zoom()===10) engine.map.jumpTo({zoom:10});
            }));
            for (const [text,delta] of [['−',-1],['+',1]]) {
                button(tools,text,()=>engine?.map.jumpTo({zoom:engine.map.getZoom()+delta}))
                    .setAttribute('aria-label',delta>0?'Zoom in':'Zoom out');
            }
            button(tools,'Center pin',()=>{
                const p=editor?.point;
                if (p) engine.map.jumpTo({center:[p.lng,p.lat],zoom:zoom()});
            });
            const confirm=button(actions,'Use this location',()=>{
                try {
                    verify();
                    editor.validate();
                    if (!editor.point) throw Error('Select a garden location.');
                    close(editor.snapshot());
                } catch(error) { message.textContent=error.message; }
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
                editor=mount(form,{map,host:hud,zoom});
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
            if (picker || !s?.engine || s.placement || !permitted() || !graph.isEnabled() ||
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
            if (session!==s || !permitted()) return;
            const original=owner();
            s.beforePlacement=cameraState(s);
            if (s.edit) s.placementSelection={garden:s.edit,cells:graph.getSelectionCells()};
            s.panel.hidden=false;
            updateEdit(null);
            const form=el(s.form,'form');
            el(form,'strong','','New garden location');
            const editor=s.placement=root.TrellisLocationEditor.create(ui,form,{
                initialAnchor, external:{map:s.engine.map,host:s.hud},
                store:()=>root.TrellisProjectLocation.read(ui)?.references || graph.__trellisReferences.read(s.target?.cell)
            });
            const actions=el(form,'div','trellis-location-actions'), message=el(form,'small');
            message.setAttribute('role','alert');
            form.onsubmit=e=>{
                e.preventDefault();
                if (session!==s || s.placement!==editor || transition) return;
                try {
                    if (!currentOwner(original) || !permitted() || !graph.isEnabled()) throw Error('Workspace changed. Reopen placement.');
                    editor.validate();
                    const location=editor.attributes();
                    inDiagram(()=>graph.__trellisSettings?.createGarden(centerPoint(), {location,onClose:resume}));
                } catch (error) { message.textContent=error.message; }
            };
            el(actions,'button','','Continue').type='submit';
            button(actions,'Cancel',()=>closePlacement(s));
            form.scrollIntoView?.({block:'nearest'});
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
            const original=owner();
            s.hold=null;
            s.placementCell=target.cell;
            const form=el(s.form,'form');
            el(form,'strong','','Garden location \u00b7 '+target.name);
            const editor=s.placement=root.TrellisLocationEditor.create(ui,form,{
                cell:target.cell, external:{map:s.engine.map,host:s.hud},
                onDrop(point) {
                    pending=point;
                    s.draft=point;
                    s.hierarchy=null;
                    draw();
                    attemptDrop();
                },
                onInput:manualEdit,onValidation:attemptDrop,onChange:attemptDrop,
                store:()=>L.read(ui)?.references || graph.__trellisReferences.read(target.cell)
            });
            const actions=el(form,'div','trellis-location-actions'), message=el(form,'small');
            message.setAttribute('role','status');
            let pending=null;
            const save=el(actions,'button','','Save location');
            save.type='submit';
            const retry=button(actions,'Retry save',attemptDrop);
            const cancel=button(actions,'Cancel',()=>closePlacement(s));
            const removeButton=button(actions,'Remove location',()=>commit(true));
            retry.hidden=true;
            removeButton.hidden=!target.a;
            function manualEdit() {
                pending=s.draft=s.hierarchy=null;
                save.hidden=false;
                retry.hidden=true;
                cancel.textContent='Cancel';
                message.textContent='';
                draw();
            }
            form.addEventListener('input',manualEdit);
            function attemptDrop() {
                if (!pending || s!==session || s.placement!==editor || editor.point!==pending) return;
                save.hidden=retry.hidden=true;
                cancel.textContent='Cancel';
                if (editor.validating) message.textContent='Saving…';
                else if (editor.unavailable) message.textContent='Not saved. Retry or choose a climate fallback.';
                else commit(false,true);
            }
            function commit(remove,automatic=false) {
                if (s!==session || s.placement!==editor) return;
                try {
                    if (!currentOwner(original) || !canPlace(target) || !model.contains(target.cell) ||
                        graph.__trellisSharing?.isPendingCell?.(target.cell) ||
                        !s.items.some(i=>i.cell===target.cell && i.page===ui.currentPage)) throw Error('Garden changed. Reopen Explore.');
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
                    if (automatic) {
                        if (target.cell.getAttribute(S.key)!==values[S.key] || target.cell.getAttribute(L.GARDEN)!==values[L.GARDEN])
                            throw Error('The move was rejected. Check your access and retry.');
                        editor.acceptSaved();
                        pending=s.draft=null;
                        collect();
                        message.textContent='Saved';
                        cancel.textContent='Done';
                        removeButton.hidden=false;
                        return;
                    }
                    closePlacement(s); collect();
                    if (!remove) focus(s.items.find(i=>i.cell===target.cell));
                } catch (error) {
                    message.textContent='Not saved. '+error.message;
                    retry.hidden=!automatic;
                }
            }
            form.onsubmit=e=>{e.preventDefault();if (!save.hidden) commit(false);};
            form.scrollIntoView({block:'nearest'});
            draw();
        }
        async function loadDirectory(s) {
            const epoch=s.epoch=(s.epoch||0)+1;
            if (!permitted()) {s.hierarchy=null;s.communities=[];s.projects=[];tree();draw();return;} // CHANGE
            if(s.communities.length) {s.locationStatus.textContent='Updating locations…';draw();} // CHANGE
            const [c,p]=await Promise.allSettled([root.trellisGardenCommunities?.list({scope:'map'}),root.trellisGardenLibrary?.list({scope:'map'})]);
            if (s!==session || s.epoch!==epoch || !permitted()) return;
            const failed=c.status==='rejected'; // CHANGE: swap a verified listing only after the complete read.
            if (!failed) s.communities=c.value?.communities||[];
            else if (/invalid.proof|authentication|identity changed/i.test(c.reason?.message||'')) s.communities=[];
            s.projects=p.status==='fulfilled' ? p.value?.gardens||[] : [];
            s.hierarchy=null;
            const offline=root.navigator?.onLine===false;
            const states=c.value?.states||[];
            const status=offline||states.includes('offline')?'offline':failed||p.status==='rejected'||states.includes('failed')?'failed':states.includes('revoked')?'revoked':'current';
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
        function restorePreferredView() {
            if (disposed) return;
            if (automatic && currentOwner(automatic) && preferred()===automatic.preference) return;
            automatic=null;
            if (returnView() && preferred()===excursion.preference) return;
            excursion=null;
            // Avoid covering the blank startup workspace before a project opens.
            const file=ui.getCurrentFile?.();
            apply(file?.fileObject?.path || file?.__trellisStarterSetup ? preferred() : personal().read('canvasView','Diagram'));
        }
        function reload(file=false) {
            if (disposed) return;
            picker?.();
            excursion=automatic=null;
            if (session) leave(!file);
            restorePreferredView();
        }
        function onPage() {
            picker?.();
            if (!switching) {automatic=null;cancelZoom();}
            if (excursion && !currentOwner(excursion)) return reload(true);
            if (!session || switching) return;
            if (session.placement) closePlacement(session);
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
        // Policy refresh can precede restoration of the remembered view. Recheck
        // pending gardens when sharing settles, never authorize them prematurely.
        function sharingReady(event) {
            if(session && event.detail?.file===ui.getCurrentFile?.() && permitted() &&
                (session.waitingForView || session.items.some(i=>graph.__trellisSharing?.isPendingCell?.(i.cell)))) collect();
        }
        root.addEventListener('trellisSharingStatusChanged',sharingReady);
        cleanup.push(()=>root.removeEventListener('trellisSharingStatusChanged',sharingReady));
        function sessionChanged() { // CHANGE: a roster refresh for this document should preserve the live camera and edit selection.
            if (returnView() && permitted()) return;
            if (!session && automatic && currentOwner(automatic) && permitted()) return;
            if (!session || session.actor!==users()?.getCurrentUser?.()?.id || session.document!==model.getRoot() || !permitted()) return reload();
            collect();
        }
        // Convert a graph-space frame to a map camera in one jump. Use the current
        // projection so bearing, date-line wrapping and software maps agree.
        function applySchedulingView(scale, offsetX, offsetY) {
            const s=session, item=s?.target;
            if (!active() || !s?.engine || !s.edit || s.edit!==item?.cell || !item.a) return false;
            const map=s.engine.map, a=item.a, g=s.edit.geometry;
            let x=g.x+g.width/2, y=g.y+g.height/2;
            for (let p=s.edit.parent;p?.geometry;p=p.parent) { x+=p.geometry.x; y+=p.geometry.y; }
            const target={x:x*scale+offsetX,y:y*scale+offsetY};
            const lng=map.getCenter().lng, anchor=map.project([lng+S.wrap(a.lng-lng),a.lat]);
            const ratio=S.scale(a.lat,map.getZoom())/scale;
            const center=map.unproject([anchor.x+(box.clientWidth/2-target.x)*ratio,anchor.y+(box.clientHeight/2-target.y)*ratio]);
            s.schedulingMove=true;
            try {
                map.jumpTo({center,zoom:S.zoom(a.lat,scale)});
                align(s.edit,target,scale);
            } finally { s.schedulingMove=false; }
            return true;
        }

        const api=graph.__trellisGeographic={
            applySchedulingView,
            schedulingMaxScale:()=>active() && session?.target?.a ? Math.min(160,S.scale(session.target.a.lat,25)) : 160,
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
            if (active() && !switching && graph.getSelectionCells().some(c=>!inside(c,editing())))
                graph.setSelectionCells(graph.getSelectionCells().filter(c=>inside(c,editing())));
        });
        for (const name of ['trellisUsersSessionChanged','trellisUsersStoreChanged']) {
            root.addEventListener(name,sessionChanged);cleanup.push(()=>root.removeEventListener(name,sessionChanged));
        }
        cleanup.push(preferences.subscribe(reason=>{
            if (reason.identity && reason.profile && !root.trellisIdentity && session) sessionChanged(); // CHANGE
            else if (reason.identity) reload();
            else if (reason.reset || 'storage' in reason || reason.changed?.includes('"appearance"')) restorePreferredView();
        }));
        queueMicrotask(()=>{if(!disposed && !session && !picker) reload();});
        return api;
    }
    root.TrellisGeographic={install};
})(window);
