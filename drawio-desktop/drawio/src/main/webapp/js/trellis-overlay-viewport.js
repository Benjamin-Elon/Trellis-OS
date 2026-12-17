(function (root) {
'use strict';
// HTML siblings of the SVG draw pane do not inherit draw.io's temporary CSS zoom.
// Cache anchors in diagram coordinates so preview, pinch and committed view changes
// can share one placement pass without re-reading shapes or rendering controls.
function createTrellisOverlayViewport(graph) {
    if (!graph?.container || !graph.view) return null;
    if (graph.__trellisOverlayViewport) return graph.__trellisOverlayViewport;
    const view = graph.view, win = graph.container.ownerDocument.defaultView;
    const placements = new Map();
    // Graph-local controls inherit scroll. Only controls constrained by screen
    // edges need a fresh placement when the camera itself hasn't changed.
    const scrollPlacements = new Map();
    const pendingControls = new Set();
    let frame = null, previewFactor = 1, disposed = false;

    function camera(includePreview = true) {
        const style = includePreview && view.getDrawPane?.()?.style;
        const factor = style?.transform ? previewFactor : 1;
        const origin = factor === 1 ? [0, 0] : style.transformOrigin.split(' ').map(parseFloat);
        const scale = (Number(view.scale) || 1) * factor;
        return {
            scale,
            x: (view.translate?.x || 0) * scale + (origin[0] || 0) * (1 - factor),
            y: (view.translate?.y || 0) * scale + (origin[1] || 0) * (1 - factor)
        };
    }

    function anchor(bounds, base = camera()) {
        // mxGraphView reuses and mutates cell states when it validates a scale.
        const { x, y, width = 0, height = 0 } = bounds;
        return current => {
            const ratio = current.scale / base.scale;
            return {
                x: current.x + (x - base.x) * ratio,
                y: current.y + (y - base.y) * ratio,
                width: width * ratio, height: height * ratio
            };
        };
    }

    // Cache committed coordinates once per content refresh. A DOM rectangle
    // measured mid-zoom already includes the preview, so use its live base.
    let cleanupQueued = false;
    function forget(node) {
        placements.delete(node);
        scrollPlacements.delete(node);
    }
    function register(node, place, onScroll = false) {
        if (disposed) return;
        placements.set(node, place);
        if (onScroll) scrollPlacements.set(node, place);
        else scrollPlacements.delete(node);
        if (!cleanupQueued) {
            cleanupQueued = true;
            Promise.resolve().then(() => {
                cleanupQueued = false;
                for (const el of placements.keys()) if (!el.isConnected) forget(el);
            });
        }
    }

    function pin(node, x, y, rendered = false) {
        const base = camera(rendered);
        function place(current) {
            const ratio = current.scale / base.scale;
            const dx = current.x + (x - base.x) * ratio - x;
            const dy = current.y + (y - base.y) * ratio - y;
            node.style.translate = dx || dy ? dx + 'px ' + dy + 'px' : '';
        }
        register(node, place);
        if (previewFactor !== 1 || node.style.translate) place(camera());
    }

    function track(node, place, rendered = false) {
        const base = camera(rendered);
        function update(current) {
            const ratio = current.scale / base.scale;
            const dx = current.x - base.x * ratio, dy = current.y - base.y * ratio;
            place((x, y) => ({ x: dx + x * ratio, y: dy + y * ratio }), ratio, current.scale);
        }
        register(node, update);
        update(camera());
    }

    function box(node, x, y, width, height, padding = 0) {
        track(node, (project, ratio) => {
            const point = project(x, y);
            move(node, point.x - padding, point.y - padding);
            node.style.width = width * ratio + padding * 2 + 'px';
            node.style.height = height * ratio + padding * 2 + 'px';
        });
    }

    // Only for external groups. Shapes inside the draw pane inherit its transform.
    function geometry(node, x = 0, y = 0) {
        if (view.getDrawPane?.()?.contains?.(node)) return;
        node.style.transformOrigin = '0 0';
        track(node, (project, ratio) => {
            const p = project(x, y);
            node.style.translate = p.x === x && p.y === y ? '' : (p.x - x) + 'px ' + (p.y - y) + 'px';
            node.style.scale = ratio === 1 ? '' : String(ratio);
        });
    }

    // draw.io fades its native overlay and decorator panes during fast zoom.
    // Keep Trellis guides below both, in the same SVG coordinate system.
    let guides;
    function guidePane() {
        const native = view.getOverlayPane?.();
        if (!native?.parentNode || native.namespaceURI !== 'http://www.w3.org/2000/svg') return native;
        if (guides?.parentNode !== native.parentNode) {
            guides?.remove();
            guides = graph.container.ownerDocument.createElementNS(native.namespaceURI, 'g');
            guides.setAttribute('class', 'trellis-diagram-guides');
            native.parentNode.insertBefore(guides, native);
        }
        return guides;
    }

    function guide(node) {
        const pane = guidePane();
        if (!node || !pane || pane !== guides) return;
        if (node.parentNode !== pane) pane.appendChild(node);
        for (const path of node.querySelectorAll('path,rect,ellipse,polygon,polyline')) {
            path.setAttribute('vector-effect', 'non-scaling-stroke');
        }
        geometry(node);
    }

    function highlight(instance) {
        const repaint = instance.repaint;
        instance.repaint = function () {
            repaint.apply(this, arguments);
            guide(this.shape?.node);
        };
        return instance;
    }

    function follow(node, bounds, place, onScroll = false) {
        const base = camera(), project = anchor(bounds, base);
        register(node, current => place(project(current), current.scale), onScroll);
        place(bounds, base.scale);
    }

    // A rendered SVG rectangle already includes the preview. mxCellState is in
    // committed view coordinates, and the geometry fallback is in model units.
    function fromView(bounds) { return anchor(bounds, camera(false))(camera()); }
    function fromModel(bounds, includePreview = true) {
        return anchor(bounds, { scale: 1, x: 0, y: 0 })(camera(includePreview));
    }

    // Individual CSS translation preserves a control's own transform (e.g. avatar
    // alignment). Keep left/top as the settled positions for existing consumers.
    function move(node, x, y) {
        const style = node.style;
        if (previewFactor !== 1 && style.left && style.top) {
            style.translate = (x - parseFloat(style.left)) + 'px ' + (y - parseFloat(style.top)) + 'px';
        } else {
            style.translate = '';
            style.left = Math.round(x) + 'px';
            style.top = Math.round(y) + 'px';
        }
    }

    let projecting = false;
    function position() {
        frame = null;
        const pending = projecting ? placements : scrollPlacements;
        projecting = false;
        if (disposed) return;
        if (pending.size) {
            const current = camera();
            pending.forEach((place, node) => {
                if (!node.isConnected) forget(node);
                else if (!node.hidden && node.style.display !== 'none') place(current);
            });
        }
        // A group of buttons or a HUD may also need to clear a screen edge.
        // Do this once, after all of its individual anchors have been projected.
        if (pendingControls.size) {
            const controls = Array.from(pendingControls);
            pendingControls.clear();
            for (const place of controls) place();
        }
    }

    function schedule() {
        if (frame == null && !disposed && (pendingControls.size || (projecting ? placements : scrollPlacements).size))
            frame = win.requestAnimationFrame ? win.requestAnimationFrame(position) : win.setTimeout(position, 0);
    }

    function requestPosition(place) {
        if (disposed) return;
        pendingControls.add(place);
        schedule();
    }

    // A pinch can commit inside an animation frame. Flush after synchronous scroll
    // corrections, before paint, rather than trailing the diagram by another frame.
    let committing = false;
    function commit() {
        if (committing || disposed) return;
        committing = true;
        Promise.resolve().then(() => {
            committing = false;
            if (!view.getDrawPane?.()?.style.transform) previewFactor = 1;
            if (frame != null) (win.cancelAnimationFrame || win.clearTimeout).call(win, frame);
            projecting = true;
            position();
        });
    }

    function preview(_sender, event) {
        if (graph.__trellisSchedulingMode?.isActive?.() || graph.__trellisGeographic?.active?.()) return;
        previewFactor = event.getProperty('factor');
        projecting = placements.size > 0;
        schedule();
    }

    const originalDestroy = graph.destroy;
    graph.destroy = function () {
        api.destroy();
        return originalDestroy?.apply(this, arguments);
    };
    graph.addListener('zoomPreview', preview);
    for (const event of [mxEvent.SCALE, mxEvent.TRANSLATE, mxEvent.SCALE_AND_TRANSLATE].filter(Boolean)) view.addListener(event, commit);
    graph.container.addEventListener('scroll', schedule, { passive: true });
    const api = graph.__trellisOverlayViewport = {
        pin, track, box, geometry, guidePane, guide, highlight,
        follow, anchor, camera, move, fromView, fromModel,
        forget, requestPosition,
        destroy() {
            if (disposed) return;
            disposed = true;
            guides?.remove();
            delete graph.__trellisOverlayViewport;
            if (frame != null) (win.cancelAnimationFrame || win.clearTimeout).call(win, frame);
            graph.removeListener?.(preview);
            view.removeListener?.(commit);
            graph.container.removeEventListener('scroll', schedule);
            placements.clear();
            scrollPlacements.clear();
            pendingControls.clear();
        }
    };
    return api;
}
root.TrellisOverlayViewport = Object.freeze({ install: createTrellisOverlayViewport });
})(window);
