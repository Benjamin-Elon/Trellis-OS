// One navigation gesture can span the graph, map and marker layers.
(function (root) {
    'use strict';

    const pinchTolerance=4; // CSS pixels of separation change before zoom begins.
    const wheelPixelsPerZoomLevel=200; // A 100-pixel wheel step changes the map zoom by 0.5.

    function diagramMove(graph, from, to, factor) {
        const box=graph.container, view=graph.view;
        const scale=Math.max(.01,Math.min(160,view.scale*factor));
        const x=(box.scrollLeft+from.x)/view.scale-view.translate.x;
        const y=(box.scrollTop+from.y)/view.scale-view.translate.y;
        // Use the existing scroll range first. Page layout may adjust it again during zoom.
        if (graph.scrollbars) {
            box.scrollLeft=(x+view.translate.x)*scale-to.x;
            box.scrollTop=(y+view.translate.y)*scale-to.y;
        }
        view.scaleAndTranslate(scale,(box.scrollLeft+to.x)/scale-x,(box.scrollTop+to.y)/scale-y);
    }

    function mapMove(map,box,from,to,factor) {
        const cx=box.clientWidth/2,cy=box.clientHeight/2;
        const zoom=map.getZoom()+Math.log2(factor);
        if (map.panBy) {
            // MapLibre resolves the anchor and offset together, including on the globe.
            map.easeTo({center:map.unproject([from.x,from.y]),offset:[to.x-cx,to.y-cy],zoom,duration:0});
        } else {
            // Software projection is linear in screen coordinates, including at nonzero bearing.
            const ratio=2**(Math.max(0,Math.min(25,zoom))-map.getZoom());
            map.jumpTo({center:map.unproject([from.x-(to.x-cx)/ratio,from.y-(to.y-cy)/ratio]),zoom});
        }
    }

    function install({box,graph,host,overlay,map,enabled=()=>true,onBlankTap,onZoom,onNativeZoom}) {
        const events=new AbortController(), touches=new Map();
        const on=(node,name,fn)=>node.addEventListener(name,fn,{capture:true,passive:false,signal:events.signal});
        const stop=e=>{e.preventDefault();e.stopImmediatePropagation();};
        const local=e=>{
            const r=box.getBoundingClientRect();
            return {x:e.clientX-r.left,y:e.clientY-r.top};
        };
        const move=(from,to,factor=1)=>{
            if (map) mapMove(map,box,from,to,factor);
            else diagramMove(graph,from,to,factor);
        };
        function wheel(e) {
            if (e.defaultPrevented) return;
            // Diagram already supports native scrolling, trackpad pinch and editor shortcuts.
            const zoom=e.ctrlKey || e.altKey || graph?.isZoomWheelEvent?.(e);
            if (!map && (zoom || graph.scrollbars)) {
                if (zoom && e.deltaY) onNativeZoom?.(e.deltaY<0,local(e));
                return;
            }
            stop(e);
            const dx=e.deltaX*(e.deltaMode===1?16:e.deltaMode===2?box.clientWidth:1);
            const dy=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?box.clientHeight:1);
            if (zoom) {
                const p=local(e);
                if (dy) {
                    move(p,p,2**Math.max(-1,Math.min(1,-dy/wheelPixelsPerZoomLevel)));
                    onZoom?.(dy<0,p);
                }
            } else if (dx || dy) {
                const p={x:box.clientWidth/2,y:box.clientHeight/2};
                const horizontal=e.shiftKey && !dx;
                move(p,{x:p.x-(horizontal?dy:dx),y:p.y-(horizontal?0:dy)});
            }
        }

        // Single touches can belong to the editor. Once two fingers take over, keep
        // navigation in control until both lift so the last finger cannot drag an object.
        let first,owned=false,multi=false,frame=0,previous,pinching=false,mouse,lastZoom;
        const stationary=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)<=4;
        const objectAt=(e,p)=>graph && box.contains(e.target) && graph.getCellAt(p.x+box.scrollLeft,p.y+box.scrollTop);
        // The editable graph and the browse map share Diagram's four-pixel click threshold.
        function mouseDown(e) {
            if (mouse || touches.size || e.button!==0 && e.button!==1 ||
                e.target.closest('button,a,input,select,textarea,.maplibregl-ctrl')) return;
            const p=local(e);
            if (e.button===0 && objectAt(e,p)) return;
            stop(e);
            mouse={id:e.pointerId, point:p, dragging:e.button===1,
                tap:!e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey};
            e.currentTarget.setPointerCapture?.(e.pointerId);
        }
        function mouseMove(e) {
            if (mouse.id!==e.pointerId) return;
            stop(e);
            const p=local(e);
            if (!mouse.dragging && stationary(mouse.point,p)) return;
            mouse.dragging=true;
            move(mouse.point,p,1);
            mouse.point=p;
        }
        const suppressed=new Set();
        function sample() {
            const [a,b]=touches.values();
            if (!b) return {point:a};
            return {point:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},span:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};
        }
        function flush() {
            cancelAnimationFrame(frame);
            frame=0;
            if (!owned || (multi && touches.size!==2)) return;
            const next=sample();
            // Coalesce alternating pointer moves. Keep a fixed baseline through finger jitter.
            if (multi && Math.abs(next.span-previous.span)>pinchTolerance) pinching=true;
            const factor=pinching?next.span/previous.span:1;
            if (factor!==1 || next.point.x!==previous.point.x || next.point.y!==previous.point.y)
                move(previous.point,next.point,factor);
            if (factor!==1) lastZoom={inward:factor>1,point:next.point};
            else if (lastZoom) lastZoom.point=next.point;
            previous={point:next.point,span:pinching?next.span:previous.span};
        }
        function cancelDrag() {
            if (first?.marker) first.marker.dispatchEvent(new Event('trellis-cancel-drag'));
            if (!first?.graph) return;
            graph.tapAndHoldValid=false;
            graph.isMouseDown=false;
            graph.currentPointerId=null;
            graph.escape?.();
            graph.panningHandler?.reset();
        }
        function reset() {
            lastZoom=null;
            mouse=null;
            cancelAnimationFrame(frame);
            frame=0;
            if (!owned) cancelDrag();
            for (const id of touches.keys()) {
                if (box.hasPointerCapture?.(id)) box.releasePointerCapture(id);
            }
            touches.clear();
            first=previous=null;
            owned=multi=pinching=false;
        }
        function down(e) {
            if (e.pointerType!=='touch') return onBlankTap && mouseDown(e);
            const id=e.pointerId,p=local(e);
            if (!touches.size) {
                suppressed.clear();
                const marker=e.target.closest('.trellis-location-pin,.trellis-map-pin');
                const overGraph=graph && box.contains(e.target);
                const object=overGraph && map && objectAt(e,p);
                owned=!!map && !marker && !object;
                first={id,marker,graph:overGraph && !owned};
                if (owned && onBlankTap) first.tap=p;
                touches.set(id,p);
                if (!owned) return; // Preserve single-finger selection, object drags and pin taps.
                previous=sample();
            } else {
                if (owned && frame) flush();
                if (!owned) cancelDrag();
                owned=multi=true;
                touches.set(id,p);
                for (const key of touches.keys()) suppressed.add(key);
                previous=sample();
            }
            stop(e);
            // Keep capture on a stable element even when a marker disappears or the editor hides.
            for (const key of touches.keys()) {
                if (e.isTrusted && !box.hasPointerCapture(key)) box.setPointerCapture(key);
            }
        }
        function drag(e) {
            if (mouse) return mouseMove(e);
            if (!owned || !touches.has(e.pointerId)) return;
            stop(e);
            if (multi && touches.size!==2) return;
            const p=local(e);
            if (!multi && first.tap && stationary(first.tap,p)) return;
            first.tap=null;
            touches.set(e.pointerId,p);
            if (!frame) frame=requestAnimationFrame(flush);
        }
        function end(e) {
            if (mouse && mouse.id===e.pointerId) {
                const press=mouse;
                mouse=null;
                if (e.type==='pointerup') {
                    stop(e);
                    if (press.tap && !press.dragging && stationary(press.point,local(e))) onBlankTap(press.point);
                }
                return;
            }
            if (!touches.has(e.pointerId)) return;
            if (e.type==='lostpointercapture' && e.target!==box && owned) return;
            const tap=owned && !multi && first.tap && e.type==='pointerup' && stationary(first.tap,local(e)) && first.tap;
            if (owned) {
                if (e.type==='pointerup' && frame) flush();
                // Let mxEvent retire its original one-finger cache after the drag was cancelled.
                if (first.graph && first.id===e.pointerId && e.type==='pointerup') e.preventDefault();
                else stop(e);
            } else if (e.type!=='pointerup') cancelDrag();
            touches.delete(e.pointerId);
            if (!touches.size || e.type!=='pointerup') {
                // Release all captures before the controller swaps canvas hosts.
                const zoom=e.type==='pointerup' && lastZoom;
                first=null;
                reset();
                if (zoom) onZoom?.(zoom.inward,zoom.point);
            } else if (touches.size===2) {
                previous=sample();
                pinching=false;
            }
            if (tap) onBlankTap(tap);
        }
        function route(e) {
            if (!enabled()) return;
            const target=e.target;
            // Scheduling owns preview gestures on a fixed surface, including over a live map.
            if (graph?.__trellisSchedulingMode?.isActive()) return;
            if (target.closest('.trellis-scheduling-canvas')) return;
            const pin=target.closest('.trellis-map-pin,.trellis-location-pin');
            if (e.currentTarget===overlay && !pin) return;
            if (!pin && target.closest('input,select,textarea,[contenteditable="true"],[role="dialog"]') && !host?.contains(target)) return;
            if (e.type==='wheel') wheel(e);
            else if (e.type==='pointerdown') down(e);
            else if (e.pointerType==='touch' && suppressed.delete(e.pointerId)) stop(e);
        }
        for (const node of new Set([graph && box,host,overlay].filter(Boolean))) {
            for (const name of ['wheel','pointerdown','click']) on(node,name,route);
        }
        // MapLibre's dragPan also consumes TouchEvents. Pointer events above own touch here.
        if (host) for (const name of ['touchstart','touchmove','touchend','touchcancel'])
            on(host,name,e=>e.stopPropagation());
        on(root,'pointermove',drag);
        for (const name of ['pointerup','pointercancel','lostpointercapture']) on(root,name,end);
        on(root,'blur',e=>{if (e.target===root) reset();});
        return {reset,dispose(){reset();events.abort();}};
    }
    root.TrellisGestures={install};
})(window);
