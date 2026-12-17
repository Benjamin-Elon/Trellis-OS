// A disposable placement graph. The live graph is only touched by the caller's save transaction.
(function (root) {
    'use strict';
    const S=root.TrellisSpatial;

    function size(ui,cell,units) {
        const g=S.gardenBounds(cell);
        const defaults=ui.editor.graph.__trellisSettings?.gardenDimensions?.(units || root.TrellisPreferences?.units?.(ui));
        return {width:g?.width ?? defaults?.width ?? 400,height:g?.height ?? defaults?.height ?? 800,dx:0,dy:0};
    }
    // Capture identities as well as coordinates. Deleting or replacing an object invalidates the draft.
    function baseline(cell) {
        if (!cell?.geometry) return ()=>true;
        const items=[];
        function visit(c) {
            items.push([c,c.parent,c.geometry,c.style,c.children?.length || 0,c.value?.outerHTML ?? c.value]);
            for (const child of c.children || []) visit(child);
        }
        visit(cell);
        return ()=>items.every(([c,p,g,s,n,v])=>(c.value?.outerHTML ?? c.value)===v && c.parent===p && c.geometry===g && c.style===s && (c.children?.length || 0)===n);
    }
    const rotation=c=>Number(/(?:^|;)rotation=([-.\d]+)/.exec(c.style)?.[1]||0);
    function turn(x,y,degrees) {
        const r=degrees*Math.PI/180;
        return {x:x*Math.cos(r)-y*Math.sin(r),y:x*Math.sin(r)+y*Math.cos(r)};
    }
    // Positions stay in the original garden frame until Save. Fork the map on
    // every change so a cancelled Settings picker cannot mutate its parent draft.
    function draft(ui,cell,g) {
        if (g.beds || !cell) return g;
        const graph=ui.editor.graph, beds=new Map();
        function visit(parent,x,y) {
            for (const c of parent.children||[]) {
                const r=c.geometry;
                if (!c.vertex || !r || r.relative || c.visible===false ||
                    graph.__trellisSharing?.isPendingCell?.(c) || graph.__trellisUsers?.canReadCell?.(c)===false ||
                    c.getAttribute?.('tiler_group')==='1') continue;
                if (['garden_bed','gardenBed','is_garden_bed'].some(key=>c.getAttribute?.(key)==='1')) {
                    if (graph.__trellisUsers?.canEditCell?.(c)!==false) {
                        const {width,height}=r;
                        beds.set(c,{x:x+r.x,y:y+r.y,width,height,rotation:rotation(c),parentX:x,parentY:y,
                            moveX:0,moveY:0});
                    }
                } else visit(c,x+r.x,y+r.y);
            }
        }
        visit(cell,0,0);
        return {...g,beds,garden:cell};
    }
    function changes(g) {
        return [...(g?.beds || [])].filter(([cell,b])=>b.moveX || b.moveY ||
            b.width!==cell.geometry.width || b.height!==cell.geometry.height || b.rotation!==rotation(cell) ||
            b.x!==b.parentX+cell.geometry.x || b.y!==b.parentY+cell.geometry.y);
    }
    function prepare(graph,g) {
        const edits=changes(g);
        if (!edits.length) return {cells:[],apply(){}};
        if (!graph.__trellisBedTransforms?.preparePlacement) throw Error('Bed editing is unavailable. Reopen this garden.');
        return graph.__trellisBedTransforms.preparePlacement(edits,g);
    }
    // Check the actual graph before the transaction can publish a partial placement.
    function verify(cell,g,attributes) {
        for (const [key,value] of Object.entries(attributes || {})) {
            if ((cell.getAttribute(key) ?? null)!==(value ?? null))
                throw Error('Location was rejected. Check your access and retry.');
        }
        if (!g) return;
        const close=(a,b)=>Math.abs(a-b)<1e-6;
        const rect=S.gardenBounds(cell);
        if (!rect || !close(rect.width,g.width) || !close(rect.height,g.height))
            throw Error('Garden size was rejected. Check that all contents fit and retry.');
        for (const [bed,b] of g.beds || []) {
            const r=bed.geometry;
            let x=r?.x, y=r?.y, parent=bed.parent;
            while (parent && parent!==cell) {
                x+=parent.geometry?.x;
                y+=parent.geometry?.y;
                parent=parent.parent;
            }
            if (parent!==cell || !r || !close(x,b.x-g.dx) || !close(y,b.y-g.dy) ||
                !close(r.width,b.width) || !close(r.height,b.height) || !close(S.wrap(rotation(bed)-b.rotation),0))
                throw Error('Bed placement was rejected. Check the bed position and retry.');
        }
    }
    function bounds(b) {
        const r=b.rotation*Math.PI/180, cos=Math.abs(Math.cos(r)),sin=Math.abs(Math.sin(r));
        const w=b.width*cos+b.height*sin,h=b.height*cos+b.width*sin;
        const left=b.x+(b.width-w)/2,top=b.y+(b.height-h)/2;
        return {left,top,right:left+w,bottom:top+h};
    }
    function contents(cell,beds) {
        const extent={left:Infinity,top:Infinity,right:-Infinity,bottom:-Infinity};
        for(const c of cell?.children || []) {
            const r=beds?.get(c) || c.geometry;
            if (!r || !c.vertex || r.relative) continue;
            const angle=(r.rotation ?? rotation(c))*Math.PI/180;
            const cos=Math.abs(Math.cos(angle)),sin=Math.abs(Math.sin(angle));
            const ex=(Math.max(r.width,r.width*cos+r.height*sin)-r.width)/2;
            const ey=(Math.max(r.height,r.height*cos+r.width*sin)-r.height)/2;
            extent.left=Math.min(extent.left,r.x-ex);
            extent.right=Math.max(extent.right,r.x+r.width+ex);
            extent.top=Math.min(extent.top,r.y-ey);
            extent.bottom=Math.max(extent.bottom,r.y+r.height+ey);
        }
        return extent;
    }
    // dx/dy are cumulative displacements of the top-left edge in unrotated garden units.
    function resize(g,extent,min,index,dx,dy) {
        const left=[0,3,5].includes(index),right=[2,4,7].includes(index);
        const top=index<3,bottom=index>=5;
        const x=left?Math.min(dx,Math.max(0,Math.min(g.width-min.width,extent.left-g.dx))):0;
        const y=top?Math.min(dy,Math.max(0,Math.min(g.height-min.height,extent.top-g.dy))):0;
        const w=right?Math.max(dx,Math.min(0,Math.max(min.width,extent.right-g.dx)-g.width)):0;
        const h=bottom?Math.max(dy,Math.min(0,Math.max(min.height,extent.bottom-g.dy)-g.height)):0;
        return {...g,width:g.width+w-x,height:g.height+h-y,dx:g.dx+x,dy:g.dy+y};
    }
    function resizeAnchor(point,before,after) {
        const x=after.dx-before.dx+(after.width-before.width)/2;
        const y=after.dy-before.dy+(after.height-before.height)/2;
        const [lng,lat]=S.forward(point,x,y);
        return S.anchor({...point,lng,lat});
    }

    function create(ui,{host,map,redraw},cell,point,footprint,update) {
        const graph=ui.editor.graph;
        const container=document.createElement('div');
        container.className='trellis-placement-graph';
        host.append(container);
        const PreviewGraph=typeof root.Graph==='function'?root.Graph:root.mxGraph;
        const preview=new PreviewGraph(container,null,null,null,null,true);
        preview.isSpecialColor ||= graph.isSpecialColor?.bind(graph) || (()=>false);
        preview.getCompositeParent ||= cell=>cell; // The bare mxGraph host has no composite shapes.
        preview.setGridEnabled(false);
        preview.setCellsEditable(false);
        preview.setCellsMovable(true);
        preview.setCellsResizable(true);
        preview.setConnectable(false);
        preview.autoScroll=preview.autoExtend=preview.resizeContainer=false;
        preview.isCellRotatable=()=>true;
        preview.isLabelMovable=()=>false;
        const min=graph.__trellisModules?.getGardenModuleMinimumSize?.(cell) || {width:60,height:40};
        const style='shape=rectangle;fillColor=#b7edb0;fillOpacity=15;strokeColor=#186644;strokeWidth=2;rotatable=1;resizable=1;';
        const proxy=preview.insertVertex(null,null,'',0,0,footprint().width,footprint().height,style);
        const hint=document.createElement('div');
        hint.className='trellis-placement-hint';
        hint.setAttribute('role','status');
        host.append(hint);
        const format=n=>graph.__gardenScaleController?.formatLengthFromUnits(n,cell) || Number((n*S.metresPerUnit).toFixed(2))+' m';
        const dimensions=g=>format(g.width)+' × '+format(g.height);
        const events=new AbortController();
        // Live redraw replaces the inner SVG element holding implicit touch capture.
        // Keep the pointer on the persistent shape group until release or pinch.
        container.addEventListener('pointerdown',e=>{
            if (e.pointerType==='touch' && e.isTrusted)
                e.target.closest('[data-placement-object]')?.setPointerCapture(e.pointerId);
        },{capture:true,signal:events.signal});
        let handler,frame,lastFit,disposed=false;
        function schedule(){
            if (!disposed && !frame) frame=requestAnimationFrame(()=>{frame=0;render();});
        }
        function rotate(delta) {
            const a=point();
            const b=selectedBed();
            if (b) {
                // Preserve the rigid transform separately from edge resizes.
                const orig=selection().geometry;
                const x=b.parentX+orig.x+orig.width/2+b.moveX-b.x-b.width/2;
                const y=b.parentY+orig.y+orig.height/2+b.moveY-b.y-b.height/2;
                const d=turn(x,y,delta);
                return updateBed({...b,rotation:S.wrap(b.rotation+delta),moveX:b.moveX+d.x-x,moveY:b.moveY+d.y-y});
            }
            if (a) update(S.anchor({...a,bearing:a.bearing+delta}),footprint());
            schedule();
        }
        function PlacementHandler(state) {
            this.rotationEnabled=true;
            this.livePreview=false;
            this.manageSizers=true;
            mxVertexHandler.call(this,state);
        }
        mxUtils.extend(PlacementHandler,mxVertexHandler);
        PlacementHandler.prototype.createCustomHandles=()=>null;
        PlacementHandler.prototype.isRecursiveResize=()=>false;
        PlacementHandler.prototype.createSizer=function(cursor,index,...args) {
            const sizer=mxVertexHandler.prototype.createSizer.call(this,cursor,index,...args);
            sizer.node.dataset.placementHandle=index===mxEvent.ROTATION_HANDLE?'rotate':String(index);
            return sizer;
        };
        // mxVertexHandler has already transformed pointer motion into local axes here.
        PlacementHandler.prototype.union=function(rect,dx,dy,index) {
            const g=footprint();
            const bed=selectedBed();
            if (bed) {
                const next=resize({...bed,dx:0,dy:0},contents(null),{width:1,height:1},index,Math.round(dx),Math.round(dy));
                const d=turn(next.dx+(next.width-bed.width)/2,next.dy+(next.height-bed.height)/2,bed.rotation);
                this.proposal={...bed,x:bed.x+d.x+(bed.width-next.width)/2,y:bed.y+d.y+(bed.height-next.height)/2,
                    width:next.width,height:next.height};
                return new mxRectangle(rect.x+next.dx,rect.y+next.dy,next.width,next.height);
            }
            const next=this.proposal=resize(g,contents(cell,g.beds),min,index,Math.round(dx),Math.round(dy));
            return new mxRectangle(rect.x+next.dx-g.dx,rect.y+next.dy-g.dy,next.width,next.height);
        };
        PlacementHandler.prototype.updateHint=function(){
            if(this.currentAlpha!=null) hint.textContent=Math.round(S.wrap(this.currentAlpha+map.getBearing()-(selectedBed()?point().bearing:0)))+'°';
            else if(this.proposal) hint.textContent=dimensions(this.proposal);
        };
        PlacementHandler.prototype.reset=function(){
            this.proposal=null;
            mxVertexHandler.prototype.reset.call(this);
            schedule();
        };
        PlacementHandler.prototype.resizeCell=function(){
            if (!this.proposal || !point()) return;
            if (selectedBed()) return updateBed(this.proposal);
            const a=resizeAnchor(point(),footprint(),this.proposal);
            if (a) update(a,this.proposal);
        };
        PlacementHandler.prototype.rotateCell=(_,delta)=>rotate(delta);
        PlacementHandler.prototype.rotateClick=()=>rotate(90);
        preview.createVertexHandler=state=>(handler=new PlacementHandler(state));
        const proxies=new Map([[proxy,null]]);
        for (const [bed,b] of footprint().beds || []) {
            const fill=/(?:^|;)fillColor=(#[a-f\d]{6})/i.exec(bed.style)?.[1] || '#80b693';
            const shape=/ellipse/.test(bed.style)?'ellipse':'rectangle';
            const style='shape='+shape+';fillColor='+fill+';fillOpacity=60;strokeColor=#286349;strokeOpacity=60;rotatable=1;resizable=1;';
            const vertex=preview.insertVertex(null,null,'',0,0,b.width,b.height,style);
            proxies.set(vertex,{bed,style});
        }
        preview.getSelectionModel().setSingleSelection(true);
        preview.setCellsCloneable(false);
        preview.setDropEnabled(false);
        // Beds are siblings of the outline so they can be edited independently.
        // Include them in its live preview while keeping a single drop target.
        const drag=preview.graphHandler;
        const addStates=drag.addStates.bind(drag);
        drag.maxLivePreview=proxies.size;
        drag.addStates=(vertex,states)=>{
            let count=addStates(vertex,states);
            if (vertex===proxy) {
                for (const bed of proxies.keys()) if (bed!==proxy) count+=addStates(bed,states);
            }
            return count;
        };
        const selection=()=>proxies.get(preview.getSelectionCell())?.bed;
        const selectedBed=()=>footprint().beds?.get(selection());
        function updateBed(next,clamp=false) {
            const g=footprint(), bed=selection(), r=bounds(next);
            const left=bed.parent===cell?g.dx:next.parentX,top=bed.parent===cell?g.dy:next.parentY;
            const parent=bed.parent===cell?g:bed.parent.geometry;
            const dx=Math.max(left-r.left,Math.min(0,left+parent.width-r.right));
            const dy=Math.max(top-r.top,Math.min(0,top+parent.height-r.bottom));
            if (r.right-r.left>parent.width+1e-6 || r.bottom-r.top>parent.height+1e-6 ||
                !clamp && (Math.abs(dx)>1e-6 || Math.abs(dy)>1e-6)) {
                hint.textContent='Keep the bed inside the garden.';
                return;
            }
            if (clamp) {
                next.x+=dx; next.y+=dy; next.moveX+=dx; next.moveY+=dy;
            }
            update(point(),{...g,beds:new Map(g.beds).set(bed,next)});
            schedule();
        }
        function moveBy(dx,dy) {
            const a=point(), b=selectedBed();
            if (!a || !dx && !dy) return;
            if (b) {
                const d=turn(dx,dy,map.getBearing()-a.bearing);
                updateBed({...b,x:b.x+d.x,y:b.y+d.y,moveX:b.moveX+d.x,moveY:b.moveY+d.y},true);
            } else {
                const d=turn(dx,dy,map.getBearing());
                const [lng,lat]=S.forward({...a,bearing:0},d.x,d.y);
                update(S.anchor({...a,lat,lng}),footprint());
            }
        }
        // Native mxGraph supplies the drag preview and the unscaled delta.
        // Keep proxy geometry derived from the draft even after a map zoom.
        drag.moveCells=(cells,dx,dy)=>{
            if (cells.length===1 && proxies.has(cells[0])) {
                preview.setSelectionCell(cells[0]);
                moveBy(dx,dy);
            }
        };
        preview.getSelectionModel().addListener(mxEvent.CHANGE,()=>schedule());
        function render() {
            if (disposed || handler?.index!=null) return;
            const a=point(), g=footprint();
            container.hidden=hint.hidden=!a;
            if (!a) return;
            // Keep the handles reachable when the window shrinks, until the user navigates.
            if (lastFit && !map.isEasing?.()) {
                if (Math.abs(map.getZoom()-lastFit.zoom)>1e-6 ||
                    Math.abs(map.getCenter().lat-lastFit.lat)>1e-7 ||
                    Math.abs(S.wrap(map.getCenter().lng-lastFit.lng))>1e-7) lastFit=null;
                else if (host.clientWidth!==lastFit.width || host.clientHeight!==lastFit.height) return fit();
            }
            const k=S.scale(a.lat,map.getZoom()),lng=map.getCenter().lng;
            const p=map.project([lng+S.wrap(a.lng-lng),a.lat]);
            const angle=S.wrap(a.bearing-map.getBearing());
            const bed=selectedBed();
            hint.textContent=dimensions(bed || g)+' · '+Math.round(bed?.rotation ?? a.bearing)+'°';
            preview.model.beginUpdate();
            try {
                for (const [vertex,item] of proxies) {
                    const b=item && g.beds.get(item.bed);
                    const size=b || g;
                    const offset=b ? turn(b.x+b.width/2-g.dx-g.width/2,b.y+b.height/2-g.dy-g.height/2,angle) : {x:0,y:0};
                    const geo=new mxGeometry(offset.x+(g.width-size.width)/2,offset.y+(g.height-size.height)/2,size.width,size.height);
                    const nextStyle=(item?.style || style)+'rotation='+S.wrap(angle+(b?.rotation || 0))+';';
                    if (vertex.style!==nextStyle) preview.model.setStyle(vertex,nextStyle);
                    if (!vertex.geometry.equals(geo)) preview.model.setGeometry(vertex,geo);
                }
            } finally {preview.model.endUpdate();}
            const tx=p.x/k-g.width/2,ty=p.y/k-g.height/2;
            if (preview.view.scale!==k || preview.view.translate.x!==tx || preview.view.translate.y!==ty)
                preview.view.scaleAndTranslate(k,tx,ty);
            for (const [vertex,item] of proxies) {
                const node=preview.view.getState(vertex)?.shape?.node;
                if (node) node.dataset.placementObject=item?'bed':'garden';
            }
            if (!preview.getSelectionCell()) preview.setSelectionCell(proxy);
        }
        function fit() {
            const a=point(),g=footprint();
            if (!a) return;
            const w=host.clientWidth || graph.container.clientWidth || 800;
            const h=host.clientHeight || graph.container.clientHeight || 600;
            const outline=bounds({x:0,y:0,width:g.width,height:g.height,rotation:a.bearing});
            const k=Math.min(Math.max(96,w-124)/(outline.right-outline.left),
                Math.max(96,h-340)/(outline.bottom-outline.top),2);
            const zoom=Math.min(25,S.zoom(a.lat,k));
            lastFit={width:host.clientWidth,height:host.clientHeight,lat:a.lat,lng:a.lng,zoom};
            const camera={center:[a.lng,a.lat],bearing:0,zoom};
            if (map.moveCamera) map.moveCamera(camera);
            else map.jumpTo(camera);
            render();
        }
        function cancelDrag(){
            drag.reset();
            preview.isMouseDown=false;
            preview.currentPointerId=null;
            handler?.reset();
            schedule();
            redraw?.();
        }
        container.addEventListener('trellis-cancel-drag',cancelDrag);
        root.addEventListener('keydown',e=>{
            const step={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key];
            if (!step || !point() || e.target.closest?.('input,textarea,select,[contenteditable=true]') ||
                e.altKey || e.ctrlKey || e.metaKey || preview.isMouseDown || handler?.index!=null) return;
            e.preventDefault(); e.stopImmediatePropagation();
            const factor=e.shiftKey?10:1;
            moveBy(step[0]*factor,step[1]*factor);
        },{capture:true,signal:events.signal});
        return {render,fit,dispose(){
            disposed=true;events.abort();cancelAnimationFrame(frame);
            preview.destroy();container.remove();hint.remove();
        }};
    }
    root.TrellisGardenPlacement={size,baseline,resize,resizeAnchor,contents,create,draft,prepare,verify};
})(window);
