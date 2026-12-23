// Geographic state is local to one editor. Public locations are display data only.
(function(root) {
    'use strict';
    const pageId=page=>String(page?.getId?.() ?? page?.id ?? '');
    const address=(project,page,cell)=>JSON.stringify([project,pageId(page),String(cell.id)]);

    function data(ui,{users,permitted,projectId,current}) {
        const graph=ui.editor.graph;
        const readable=cell=>!!cell && cell.visible!==false &&
            !graph.__trellisSharing?.isPendingCell?.(cell) && users()?.canReadCell?.(cell)!==false;
        const owned=s=>current(s) && s.project===projectId() && s.actor===users()?.getCurrentUser?.()?.id &&
            s.file===ui.getCurrentFile?.();
        const available=s=>permitted() && (!s || owned(s) && !s.blocked?.has(s.project));
        // Community publications have their own authority. Revocation of a
        // private replica removes its exact points without hiding verified pins.
        async function directory(s) {
            const epoch=s.epoch=(s.epoch||0)+1;
            if (!permitted()) {
                s.hierarchy=null;s.communities=[];s.projects=[];
                return {status:'revoked'};
            }
            const [c,p]=await Promise.allSettled([
                root.trellisGardenCommunities?.list({scope:'map'}),root.trellisGardenLibrary?.list({scope:'map'})
            ]);
            if (s.epoch!==epoch || !owned(s) || !permitted()) return;
            const failed=s.directoryFailed=c.status==='rejected';
            if (!failed) s.communities=c.value?.communities||[];
            else if (/invalid.proof|authentication|identity changed/i.test(c.reason?.message||'')) s.communities=[];
            s.accessRemoved=new Set(p.value?.accessRemovedDiagramIds || []);
            s.projects=p.status==='fulfilled' ? (p.value?.gardens||[])
                .filter(row=>!s.revoked?.has(row.diagramId) && !s.accessRemoved.has(row.diagramId))
                .map(row=>s.blocked?.has(row.diagramId)?{...row,available:false,mapGardens:undefined,path:null}:row) : [];
            s.hierarchy=null;
            const states=c.value?.states||[];
            const status=root.navigator?.onLine===false || states.includes('offline') ? 'offline' :
                failed || p.status==='rejected' || states.includes('failed') ? 'failed' :
                states.includes('revoked') ? 'revoked' : 'current';
            s.mapOffline=status==='offline'||status==='failed';
            const dates=s.communities.map(row=>row.lastSync).filter(Boolean);
            return {status,time:dates.length?Math.min(...dates):null};
        }
        function collect(s) {
            const project=projectId();
            s.waitingForView=false;
            s.items=available(s) ? root.TrellisSpatial.entries(ui,cell=>{
                if (graph.__trellisSharing?.isPendingCell?.(cell)) {
                    s.waitingForView=true;
                    return false;
                }
                return cell.visible!==false && users()?.canReadCell?.(cell)!==false;
            }) : [];
            s.byKey=new Map();
            for (const i of s.items) {
                i.key=address(project,i.page,i.cell);
                s.byKey.set(i.key,i);
            }
            s.located=s.items.filter(i=>i.a);
            s.hierarchy=null;
        }
        function block(s,rows) {
            const next=new Set(rows.filter(p=>p.pending || p.revoked || p.retired || p.fenced || p.localRemoved).map(p=>p.diagramId));
            const revoked=new Set(rows.filter(p=>p.revoked || p.retired || p.fenced).map(p=>p.diagramId));
            if (next.size===(s.blocked?.size||0) && [...next].every(id=>s.blocked.has(id)) &&
                revoked.size===(s.revoked?.size||0) && [...revoked].every(id=>s.revoked.has(id))) return false;
            s.revoked=revoked;
            s.blocked=next;
            // A status change supersedes any directory read still in flight.
            s.epoch=(s.epoch||0)+1;
            s.projects=s.projects.filter(p=>!next.has(p.diagramId));
            s.hierarchy=null;
            return true;
        }
        function hierarchy(s,title) {
            const id=projectId();
            if (!s.hierarchy || s.title!==title || s.hierarchyId!==id) {
                s.hierarchyId=id;
                s.title=title;
                s.hierarchy=root.TrellisMapHierarchy.build(s,id,title);
            }
            return s.hierarchy;
        }
        return {readable,available,collect,block,hierarchy,directory};
    }

    // Only changes made by the synchronous command are eligible. Keep the
    // command installed until the outer edit context has validated or rolled back.
    function commands(graph,allowed) {
        const model=graph.getModel();
        let current=null;
        function run(cell,attributes,{beds,footprint,publication=false,authorize=()=>true}={}) {
            if (current || !allowed() || !authorize() || !model.contains(cell)) throw Error('Garden access changed.');
            const cells=[cell,...(beds?.cells||[])];
            const targets=new Set(beds?.cells||[]);
            const verify=()=>{
                if (!publication) root.TrellisGardenPlacement.verify(cell,footprint,attributes);
            };
            const transaction=current={changes:new Set(),authorize};
            function apply() {
                model.beginUpdate();
                const edit=transaction.edit=model.currentEdit, start=edit.changes.length;
                try {
                    if (footprint) {
                        const original=root.TrellisSpatial.gardenBounds(cell);
                        if (graph.__trellisModules?.applyGardenFootprint)
                            graph.__trellisModules.applyGardenFootprint(cell,footprint);
                        else if (footprint.dx || footprint.dy || footprint.width!==original.width || footprint.height!==original.height)
                            throw Error('Garden resizing is unavailable. Reopen the garden and retry.');
                    }
                    const bedStart=edit.changes.length;
                    beds?.apply();
                    for (let i=start;i<edit.changes.length;i++) {
                        const change=edit.changes[i];
                        if (i<bedStart) {
                            // Resizing changes the garden, shifts its local origin and
                            // can move adjacent modules to enforce external margins.
                            const target=change.cell;
                            if (change.geometry && target && (target===cell ||
                                target.parent===cell && (footprint.dx || footprint.dy) ||
                                target.parent===graph.getDefaultParent() && /(?:^|;)module=1(?:;|$)/.test(target.style)))
                                transaction.changes.add(change);
                            continue;
                        }
                        // A bed refit replaces the generated plant tiles in its authorized groups.
                        const tile=change.child||change.cell;
                        const generated=tile?.getAttribute?.('plant_tiler')==='1' &&
                            [tile.parent,change.parent,change.previous].some(parent=>targets.has(parent));
                        if (generated || targets.has(change.cell) || targets.has(change.child))
                            transaction.changes.add(change);
                    }
                    for (const [name,value] of Object.entries(attributes)) {
                        const change=new root.mxCellAttributeChange(cell,name,value);
                        transaction.changes.add(change);
                        model.execute(change);
                    }
                    verify();
                } catch (error) {
                    for (const change of edit.changes.splice(start).reverse()) change.execute();
                    throw error;
                } finally { model.endUpdate(); }
            }
            try {
                const context=graph.__trellisEditContext;
                if (context?.apply) context.apply(publication?{cells}:{cells,manualSources:cells,includeAncestors:false,finalize:verify},apply);
                else apply();
                if (transaction.edit?.__trellisUsersRejected)
                    throw Error(transaction.edit.__trellisUsersRejectedReason || 'The change was rejected.');
            } finally { current=null; }
        }
        return {
            publish(cell,value,authorize) {
                run(cell,{trellis_geographic_publication:value},{publication:true,authorize});
            },
            place(cell,values,options) {
                const anchor=root.TrellisSpatial.key,location=root.TrellisProjectLocation.GARDEN;
                const attributes={[anchor]:values[anchor],[location]:values[location]};
                if (values[anchor]===null) attributes.trellis_geographic_publication=null;
                run(cell,attributes,options);
            },
            active:()=>!!current,
            accepts:(edit,change)=>!!current && edit===current.edit && current.changes.has(change) &&
                allowed() && current.authorize()
        };
    }
    // Navigation and drafts outlive any one WebGL context. Only the rendering
    // surface is replaced, so overlays and form listeners stay attached.
    function session(initial,{current,mode,notice,onMove,draw}) {
        const s={...initial,items:[],located:[],communities:[],projects:[],markers:new Map(),
            collapsed:false,focused:false,level:0};
        s.state=()=>{
            const map=s.engine.map,c=map.getCenter();
            return {center:[root.TrellisSpatial.wrap(c.lng),c.lat],bearing:0,zoom:map.getZoom(),
                page:pageId(s.target?.page),garden:s.target?.cell.id,anchor:s.target?.a};
        };
        s.history=()=>({focused:s.focused,back:s.back,hold:s.placementOrigin?.hold ?? s.hold,
            panel:s.placementOrigin?.panel ?? s.panel.hidden});
        s.rememberOverview=page=>{
            s.back={camera:s.state(),page:pageId(page),target:s.target?.key,focused:s.focused,
                hold:s.hold,panel:s.panel.hidden};
        };
        s.select=(item,explicit=false)=>{
            s.target=item;
            s.focused=!!item && explicit;
        };
        // The placement editor retains this small camera interface across swaps.
        s.viewport={};
        for (const key of ['getCenter','getBearing','getZoom','project','unproject','jumpTo','fitBounds','setBearing'])
            s.viewport[key]=(...args)=>s.engine.map[key](...args);
        let generation=0,surface;
        s.replace=async level=>{
            clearTimeout(s.recovery);s.recovery=null;
            const ticket=++generation;
            const valid=()=>current(s) && ticket===generation;
            const slot=root.document.createElement('div');
            slot.className='trellis-map-surface';
            slot.style.cssText='position:absolute;inset:0;visibility:hidden';
            s.host.append(slot);
            let next;
            try {
                next=await root.TrellisMap.create(slot,s.storage,text=>{
                    if (valid()) notice(text);
                },level);
                if (!valid()) {next.dispose();slot.remove();return;}
                const map=next.map;
                const old=s.engine;
                next.setMode(mode());
                if (old) map.jumpTo(s.state());
                const previous=surface;
                s.globe?.dispose();
                s.globe=null;
                surface=slot;
                s.level=level;s.engine=next;
                s.gestures?.setMap(map);
                const live=()=>current(s) && s.engine===next;
                map.on('move',()=>{if(live()) onMove(s,false);});
                map.on('moveend',()=>{if(live()) onMove(s,true);});
                map.on('webglcontextrestored',()=>{
                    if (!live()) return;
                    clearTimeout(s.recovery);s.recovery=null;draw();
                });
                map.on('webglcontextlost',()=>{
                    if (!live() || s.recovery || level>=2) return;
                    s.recovery=setTimeout(()=>{if(live()) void s.replace(level+1);},2000);
                });
                slot.style.visibility='';
                old?.dispose();
                previous?.remove();
                if (old) {map.resize();draw();}
                return map;
            } catch (error) {
                if (next!==s.engine) {next?.dispose();slot.remove();}
                if (!valid()) return;
                if (level<2) return s.replace(level+1);
                if (!s.engine) throw error;
                notice('Map recovery failed. Your draft remains open. Cancel or return to Diagram when ready.');
            }
        };
        s.release=()=>{
            generation++;
            clearTimeout(s.recovery);
            s.globe?.dispose();
            s.gestures?.dispose();s.engine?.dispose();s.storage?.dispose();
            surface?.remove();
        };
        return s;
    }
    root.TrellisGeographicCore={data,commands,session,pageId,address};
})(window);
