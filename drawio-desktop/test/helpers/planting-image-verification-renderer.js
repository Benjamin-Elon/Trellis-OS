/** Resource-pressure coverage uses genuine native ellipse states with a large legacy/manual footprint. */ // NEW
async function verifyBitmapBudget(check) { // NEW
    const { fixture, settle, xml } = plantingBenchmark, cache = graph.__trellisPlantingGroup.imageCache; // NEW
    const idle = async () => { await cache.whenIdle(); await settle(); await cache.whenIdle(); }; // NEW
    await fixture(1, 'summary'); graph.view.scaleAndTranslate(1, 0, 0); // NEW
    graph.removeCells(benchmarkGroups); const garden = graph.model.getCell('garden'); // NEW
    const group = graph.insertVertex(garden, 'large-bitmap', xml({ tiler_group: 1, plant_name: 'Large manual planting', spacing_cm: 100000, bed_auto_fit: 0, plant_circle_detail_mode: 'expanded', lod_collapsed: 0 }), 10, 30, 10000, 10000, 'fillColor=none;verticalAlign=top;'); // NEW
    const circle = parent => graph.insertVertex(parent, null, xml({ plant_tiler: 1, auto: 0, dirty: 1, label: 'RAD' }), parent === group ? 1000 : 40, parent === group ? 1000 : 40, parent === group ? 6000 : 80, parent === group ? 6000 : 80, 'shape=ellipse;fillColor=#ffffff;strokeColor=#111827;fontSize=8;html=0;'); // NEW
    circle(group); // NEW
    const create = document.createElement, canvases = []; // NEW
    document.createElement = function (name) { const result = create.apply(this, arguments); if (String(name).toLowerCase() === 'canvas') canvases.push(result); return result; }; // NEW
    let hold; // NEW
    try { // NEW
        cache.setFormat('png'); cache.setEnabled(true); await idle(); // NEW
        const snapshot = cache.snapshot(), raster = snapshot.rasters.find(row => row.groupId === group.id); // NEW
        check(!!cache.shapeFor(group) && raster?.downsampled && raster.effectiveDensity < devicePixelRatio, 'oversized PNG is proportionally downsampled instead of dropping to native rendering'); // NEW
        check(snapshot.pixelBytes <= snapshot.pixelBudget && snapshot.peakPixelBytes <= snapshot.pixelBudget && snapshot.reservedPixelBytes === 0, 'raster allocation respects the shared resident and reserved pixel budget'); // NEW
        check(canvases.length > 0 && canvases.every(canvas => canvas.width === 0 && canvas.height === 0), 'temporary raster canvases release their backing stores after encoding'); // NEW
        hold = cache.beginPreview([group]); // NEW
        const small = graph.insertVertex(garden, 'budget-blocked-bitmap', xml({ tiler_group: 1, plant_name: 'Small manual planting', spacing_cm: 100000, bed_auto_fit: 0, plant_circle_detail_mode: 'expanded', lod_collapsed: 0 }), 30, 30, 200, 200, 'fillColor=none;'); // NEW
        const tile = circle(small); await idle(); // NEW
        check(cache.snapshot().deferred > 0 && !cache.shapeFor(small) && graph.view.getState(tile).shape.node.isConnected, 'pinned previews defer new bitmaps without allocating beyond the pixel budget'); // NEW
        hold.clear(); hold = null; await idle(); // NEW
        check(!!cache.shapeFor(small) && cache.snapshot().deferred === 0 && cache.snapshot().evictions > 0, 'releasing a preview retries deferred captures and evicts an unpinned cache'); // NEW
        cache.setEnabled(false); const encode = HTMLCanvasElement.prototype.toDataURL; // NEW
        try { // NEW
            HTMLCanvasElement.prototype.toDataURL = () => { throw new Error('Injected PNG encoder failure'); }; cache.setEnabled(true); await idle(); // NEW
            check(cache.snapshot().cached === 0 && cache.snapshot().pixelBytes === 0 && cache.snapshot().reservedPixelBytes === 0 && cache.snapshot().pendingDecodes === 0 && canvases.every(canvas => canvas.width === 0 && canvas.height === 0), 'PNG encoding failures retain native artwork and release canvas/reservation resources'); // NEW
        } finally { HTMLCanvasElement.prototype.toDataURL = encode; } // NEW
    } finally { hold?.clear(); document.createElement = create; cache.setEnabled(false); await idle(); } // NEW
    check(cache.snapshot().pixelBytes === 0 && cache.snapshot().reservedPixelBytes === 0, 'disabling releases all bitmap accounting'); // NEW
} // NEW

/** Behavioral equivalence in Chromium, including live labels and retained native export shapes. */ // NEW
async function verifyPlantingImages(format = 'svg') { // CHANGE
    const { fixture, settle, xml, frame } = plantingBenchmark; // NEW
    const cache = graph.__trellisPlantingGroup.imageCache, checks = []; // NEW
    const check = (condition, description) => { if (!condition) throw Error(description); checks.push(description); }; // NEW
    const serialized = () => mxUtils.getXml(ui.getXmlFileData()); // NEW
    const idle = async () => { await cache.whenIdle(); await settle(); await cache.whenIdle(); }; // NEW
    const circles = group => graph.getChildVertices(group).filter(cell => cell.getAttribute('plant_tiler') === '1'); // NEW
    const shape = cell => graph.view.getState(cell).shape; // NEW
    const visible = node => !!node?.isConnected && getComputedStyle(node).visibility !== 'hidden'; // NEW
    /** Inspect actual PNG pixels; SVG retains its existing structural color checks. */ // NEW
    async function includesColor(uri, color) { // NEW
        if (!uri) return false; // NEW
        if (uri.startsWith('data:image/svg+xml')) return atob(uri.split(',')[1]).includes(color); // NEW
        const image = new Image(), canvas = document.createElement('canvas'), sample = document.createElement('canvas'); // NEW
        try { // NEW
            await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = uri; }); // NEW
            canvas.width = image.naturalWidth; canvas.height = image.naturalHeight; const context = canvas.getContext('2d'); context.drawImage(image, 0, 0); // NEW
            sample.width = sample.height = 1; const reference = sample.getContext('2d'); reference.fillStyle = color; reference.fillRect(0, 0, 1, 1); // NEW
            const expected = reference.getImageData(0, 0, 1, 1).data, pixels = context.getImageData(0, 0, canvas.width, canvas.height).data; // NEW
            for (let index = 0; index < pixels.length; index += 4) if (pixels[index + 3] > 64 && [0, 1, 2].every(channel => Math.abs(pixels[index + channel] - expected[channel]) <= 8)) return true; // NEW
            return false; // NEW
        } finally { image.onload = image.onerror = null; image.src = ''; canvas.width = canvas.height = sample.width = sample.height = 0; } // NEW
    } // NEW
    check(!cache.snapshot().enabled, 'prototype is disabled by default'); // NEW
    cache.setFormat(format); // NEW
    if (format === 'png') await verifyBitmapBudget(check); // NEW
    await fixture(4, 'detail'); graph.view.scaleAndTranslate(1, 0, 0); await settle(); // NEW
    const group = benchmarkGroups[0]; let tile = circles(group)[0]; const nativeState = graph.view.getState(tile), nativeShape = nativeState.shape, label = nativeState.text; // NEW
    const saved = serialized(), identities = circles(group).slice(); // NEW
    let changes = 0; const onChange = () => changes++; graph.model.addListener(mxEvent.CHANGE, onChange); // NEW
    undoManager.clear(); cache.setEnabled(true); await idle(); // NEW
    check(cache.snapshot().cached === 4, 'all compatible inactive plantings are cached'); // NEW
    check(cache.shapeFor(group).image.startsWith(format === 'png' ? 'data:image/png;' : 'data:image/svg+xml;'), 'requested image format is actually published'); // NEW
    if (format === 'png') { // NEW
        const snapshot = cache.snapshot(), raster = snapshot.rasters.find(row => row.groupId === group.id), bounds = cache.shapeFor(group).bounds; // NEW
        check(!raster.downsampled && raster.width === Math.round(bounds.width * devicePixelRatio) && raster.height === Math.round(bounds.height * devicePixelRatio), 'display-resolution PNG applies DPR once to already zoomed bounds'); // NEW
        check(Math.abs(bounds.x * devicePixelRatio - Math.round(bounds.x * devicePixelRatio)) < 1e-6 && Math.abs(bounds.y * devicePixelRatio - Math.round(bounds.y * devicePixelRatio)) < 1e-6, 'PNG capture origin is snapped to physical pixels'); // NEW
        check(snapshot.reservedPixelBytes === 0 && snapshot.pixelBytes === snapshot.rasters.reduce((total, row) => total + row.width * row.height * 4, 0), 'published PNG pixels have balanced decoded-storage accounting'); // NEW
    } // NEW
    check(shape(tile) === nativeShape && graph.view.getState(tile) === nativeState && !nativeShape.node.isConnected, 'native shape and geometry survive off the drawing pane'); // NEW
    check(label === nativeState.text && visible(label.node), 'individual plant labels remain live'); // NEW
    check(serialized() === saved && changes === 0 && undoManager.history.length === 0, 'caching changes no XML, model notifications or Undo entries'); // NEW
    check(circles(group).every((cell, index) => cell === identities[index]), 'authored child identities are preserved'); // NEW
    graph.model.removeListener(onChange); // NEW

    /** Feed actual native events into the existing deep-clickthrough and drag resolver. */ // NEW
    async function interactions(enabled) { // NEW
        cache.setEnabled(enabled); graph.clearSelection(); await idle(); // NEW
        const state = graph.view.getState(tile), rect = graph.container.getBoundingClientRect(); // NEW
        const point = { x: state.getCenterX(), y: state.getCenterY() }; // NEW
        const event = modifiers => new MouseEvent('mousedown', { bubbles: true, clientX: rect.left + point.x - graph.container.scrollLeft, clientY: rect.top + point.y - graph.container.scrollTop, ...modifiers }); // NEW
        const ids = () => graph.getSelectionCells().map(cell => cell.id).sort(); // NEW
        const result = []; // NEW
        for (const modifiers of [{}, {}, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }]) { // NEW
            graph.selectCellForEvent(graph.getCellAt(point.x, point.y), event(modifiers)); result.push(ids()); // NEW
        } // NEW
        const me = new mxMouseEvent(event({}), graph.view.getState(group)); me.graphX = point.x; me.graphY = point.y; // NEW
        result.push(graph.graphHandler.getInitialCellForEvent(me)?.id); // NEW
        result.push(graph.getCellAt(state.x + .1, state.y + .1)?.id || null); // NEW
        graph.clearSelection(); graph.selectRegion(new mxRectangle(state.x - 1, state.y - 1, state.width + 2, state.height + 2), event({})); result.push(ids()); // NEW
        graph.clearSelection(); return result; // NEW
    } // NEW
    check(JSON.stringify(await interactions(false)) === JSON.stringify(await interactions(true)), 'ordinary, repeated, Ctrl/Meta/Shift, gap, marquee and drag targeting match native behavior'); // NEW
    graph.setCellStyles('movable', '0', [tile]); graph.clearSelection(); await idle(); // NEW
    const lockedState = graph.view.getState(tile), lockedRect = graph.container.getBoundingClientRect(); // NEW
    const lockedEvent = new MouseEvent('mousedown', { clientX: lockedRect.left + lockedState.getCenterX(), clientY: lockedRect.top + lockedState.getCenterY() }); // NEW
    const lockedMouse = new mxMouseEvent(lockedEvent, graph.view.getState(group)); lockedMouse.graphX = lockedState.getCenterX(); lockedMouse.graphY = lockedState.getCenterY(); // NEW
    check(!!cache.shapeFor(group) && graph.graphHandler.getInitialCellForEvent(lockedMouse) === group, 'locked cached circles retain the existing nearest-movable-parent drag redirect'); // NEW
    graph.setCellStyles('movable', '1', [tile]); await idle(); // NEW
    graph.setSelectionCell(tile); // NEW
    check(nativeShape.node.isConnected && !cache.shapeFor(group), 'constituent selection restores artwork synchronously before handlers'); // NEW
    graph.clearSelection(); await idle(); // NEW
    graph.setSelectionCell(group); // NEW
    check(nativeShape.node.isConnected && !cache.shapeFor(group), 'programmatic group selection restores native artwork synchronously'); // NEW
    const preview = cache.beginPreview([group]); // NEW
    check(!!cache.shapeFor(group) && !nativeShape.node.isConnected, 'selected whole-group preview uses ready cached artwork'); // NEW
    preview.clear(); // NEW
    check(nativeShape.node.isConnected && !cache.shapeFor(group), 'preview cancellation restores selected native artwork'); // NEW
    const obsoletePreview = cache.beginPreview([group]); graph.clearSelection(); cache.setEnabled(false); cache.setEnabled(true); obsoletePreview.clear(); await idle(); // NEW
    check(!!cache.shapeFor(group), 'preview cleanup tolerates disabling and rebuilding the cache during a gesture'); // NEW
    graph.setSelectionCell(group); // NEW
    const handler = graph.graphHandler, previewXml = serialized(), labelBeforeDrag = graph.view.getState(tile).text.node.getBoundingClientRect(); // NEW
    handler.start(group, 0, 0, [group]); handler.allowLivePreview = true; handler.maxLivePreview = 1000; handler.checkPreview(); // NEW
    handler.updateLivePreview(11, 6); // NEW
    const labelDuringDrag = graph.view.getState(tile).text.node.getBoundingClientRect(); // NEW
    check(!!cache.shapeFor(group) && Math.abs(labelDuringDrag.x - labelBeforeDrag.x - 11) < 1 && Math.abs(labelDuringDrag.y - labelBeforeDrag.y - 6) < 1, 'native whole-planting drag moves cached artwork and live labels together'); // NEW
    handler.reset(); // NEW
    check(nativeShape.node.isConnected && !cache.shapeFor(group) && serialized() === previewXml, 'native drag cancellation restores selected artwork and leaves the model unchanged'); // NEW
    graph.clearSelection(); await idle(); // NEW
    const imageBeforeMove = cache.shapeFor(group)?.image; // NEW
    graph.moveCells([group], 7, 5); await idle(); // NEW
    check(cache.shapeFor(group)?.image === imageBeforeMove, 'planting translation reuses the SVG'); // NEW
    check(visible(label.node), 'labels remain live after movement'); // NEW
    const lightImage = cache.shapeFor(group).image; graph.container.style.colorScheme = 'dark'; ui.fireEvent(new mxEventObject('darkModeChanged')); await idle(); // NEW
    const darkImage = cache.shapeFor(group)?.image; // NEW
    const nativeDarkFill = cache.withLiveRendering(() => getComputedStyle(shape(tile).node.querySelector('ellipse')).fill); // NEW
    check(!!darkImage && darkImage !== lightImage && await includesColor(darkImage, nativeDarkFill), 'CSS-only dark-mode changes refresh artwork to the native resolved colors'); // CHANGE
    graph.container.style.colorScheme = 'light'; ui.fireEvent(new mxEventObject('darkModeChanged')); await idle(); // NEW
    const cachedBounds = JSON.stringify(shape(tile).boundingBox), nativeBounds = cache.withLiveRendering(() => JSON.stringify(shape(tile).boundingBox)); // NEW
    check(cachedBounds === nativeBounds, 'detached shapes retain the same current bounding boxes as native rendering'); // NEW

    graph.setCellStyles('rotation', '37', [group]); await new Promise(resolve => setTimeout(resolve, 200)); await idle(); // NEW
    check(!!cache.shapeFor(group) && graph.getCellAt(nativeState.getCenterX(), nativeState.getCenterY()), 'rotated artwork and native hit geometry remain available'); // NEW
    const measureLabel = () => { // NEW
        const text = graph.view.getState(tile).text, glyph = text.node.querySelector('text'), matrix = glyph?.getScreenCTM(); // NEW
        return glyph && parseFloat(getComputedStyle(glyph).fontSize) * Math.hypot(matrix.a, matrix.b); // NEW
    }; // NEW
    graph.view.setScale(.25); await idle(); const cachedFont = measureLabel(); // NEW
    cache.setEnabled(false); const nativeFont = measureLabel(); // NEW
    check(cachedFont >= 7.9 && Math.abs(cachedFont - nativeFont) < .1, 'minimum-size labels match native rendering at 25 percent zoom: ' + JSON.stringify({ cachedFont, nativeFont })); // NEW
    graph.view.setScale(1); graph.setCellStyles('rotation', '0', [group]); await new Promise(resolve => setTimeout(resolve, 200)); // NEW
    tile = circles(group)[0]; // NEW: authored rotation may legitimately regenerate tiler cells.
    cache.setEnabled(true); await idle(); // NEW

    const growth = graph.__trellisPlantingGroup.growth, scheduled = group.value.cloneNode(true); // CHANGE
    for (const [key, value] of Object.entries({ perennial: '1', lifespan_start: '2000-01-01', days_maturity: '100' })) scheduled.setAttribute(key, value); graph.model.setValue(group, scheduled); // CHANGE: cached blue artwork requires a valid estimate; unavailable growth is omitted.
    growth.setShowCurrentGrowth(graph.model.getCell('garden'), true); growth.refresh(); await idle(); // NEW
    const uri = cache.shapeFor(group)?.image; // NEW
    check(!!uri && await includesColor(uri, '#2563eb'), 'growth outline changes invalidate and refresh cached artwork'); // CHANGE
    graph.setSelectionCell(group); growth.setShowCurrentGrowth(graph.model.getCell('garden'), false); growth.refresh(); // NEW
    const changedGrowthPreview = cache.beginPreview([group]); // NEW
    check(!cache.shapeFor(group) && shape(tile).node.isConnected && !shape(tile).node.querySelector('ellipse[stroke="#2563eb"]'), 'selected growth changes cannot reuse an obsolete dormant image for a drag'); // NEW
    changedGrowthPreview.clear(); graph.clearSelection(); await idle(); // NEW
    const beforePreview = serialized(); // NEW
    graph.setSelectionCell(group); // NEW
    const bedPreview = graph.__trellisBedTransforms.createPreview([], [group]); bedPreview.update(() => ({ dx: 13, dy: 8 })); await settle(); // NEW
    check(!!document.querySelector('[data-trellis-bed-preview-cell="' + group.id + '"] image'), 'existing bed preview includes the cached circle image'); // NEW
    bedPreview.clear(); // NEW
    check(!document.querySelector('[data-trellis-bed-transform-preview]') && visible(graph.view.getState(tile).text.node) && serialized() === beforePreview, 'bed preview cleanup restores labels without model edits: ' + JSON.stringify({ wrappers: document.querySelectorAll('[data-trellis-bed-transform-preview]').length, labelVisible: visible(graph.view.getState(tile).text.node), sameXml: serialized() === beforePreview })); // NEW
    graph.clearSelection(); await idle(); // NEW

    graph.view.setCurrentRoot(group); await idle(); // NEW
    check(!cache.shapeFor(group) && circles(group).every(cell => shape(cell).node.isConnected), 'drilling into a planting keeps its root contents native'); // NEW
    graph.view.setCurrentRoot(null); graph.clearSelection(); await idle(); tile = circles(group)[0]; // NEW
    check(!!cache.shapeFor(group), 'leaving drill-down restores eligible planting images'); // NEW
 // NEW
    const exportSvg = () => { // NEW
        const svg = document.createElementNS(mxConstants.NS_SVG, 'svg'); // NEW
        new mxImageExport().drawState(graph.view.getState(graph.model.getRoot()), new mxSvgCanvas2D(svg)); // NEW
        return mxUtils.getXml(svg); // NEW
    }; // NEW
    const nativeExport = cache.withLiveRendering(exportSvg), cachedExport = exportSvg(); // NEW
    check(nativeExport === cachedExport && !/data:image\/(?:svg\+xml|png)/.test(cachedExport), 'native SVG exporters retain vector circles and existing growth export semantics'); // CHANGE
    const copy = graph.cloneCells([group])[0], copyXml = mxUtils.getXml(new mxCodec().encode(copy)); // NEW
    check(!/data:image\/(?:svg\+xml|png)/.test(copyXml) && copy.children.length === group.children.length, 'clipboard clones retain editable children without cache metadata'); // CHANGE

    const editBefore = serialized(), next = tile.value.cloneNode(true); next.setAttribute('notes', 'Actual edit'); // NEW
    undoManager.clear(); graph.model.setValue(tile, next); await idle(); // NEW
    check(serialized() !== editBefore && undoManager.canUndo(), 'authored circle edits persist normally'); // NEW
    undoManager.undo(); await idle(); check(serialized() === editBefore, 'Undo restores authored circle edits while cached'); // NEW
    undoManager.redo(); await idle(); check(tile.getAttribute('notes') === 'Actual edit', 'Redo restores authored circle edits while cached'); // NEW

    USL.tiler.setPlantingGroupDetail(group, false); await idle(); // NEW
    check(!cache.shapeFor(group) && graph.getChildVertices(group).some(child => child.getAttribute('lod_summary') === '1' && shape(child).node.isConnected), 'HTML LOD summaries stay native and uncached'); // NEW
    USL.tiler.setPlantingGroupDetail(group, true); graph.clearSelection(); await idle(); // NEW
    check(!!cache.shapeFor(group), 'LOD expansion rebuilds compatible artwork'); // NEW
    tile = circles(group)[0]; const neighbor = circles(group)[1]; // NEW
    undoManager.clear(); graph.moveCells([tile], neighbor.geometry.x - tile.geometry.x, neighbor.geometry.y - tile.geometry.y); graph.clearSelection(); await idle(); // NEW
    check(!cache.shapeFor(group) && circles(group).every(cell => shape(cell).node.isConnected), 'overlapping plant labels and circle bodies keep native interleaved stacking'); // NEW
    undoManager.undo(); graph.clearSelection(); await idle(); // NEW
    const policy = window.TrellisContentPolicy; cache.setEnabled(false); window.TrellisContentPolicy = null; cache.setEnabled(true); await idle(); // NEW
    check(cache.snapshot().cached === 0 && circles(group).every(cell => shape(cell).node.isConnected), 'unavailable image validation falls back to native artwork'); // NEW
    cache.setEnabled(false); window.TrellisContentPolicy = policy; cache.setEnabled(true); await idle(); // NEW
    const replaced = circles(group)[0]; graph.refresh(group); await idle(); // NEW
    check(!document.querySelector('svg image') || !shape(replaced).node.isConnected, 'native state replacement leaves no duplicated circle artwork'); // NEW
    graph.removeCells([group]); await idle(); // NEW
    check(!graph.model.contains(group) && !cache.shapeFor(group), 'deletion releases cached artwork'); // NEW
    undoManager.undo(); await idle(); // NEW
    check(graph.model.contains(group), 'deletion Undo preserves native authored objects'); // NEW
    cache.setEnabled(false); const BeforeSwitchImage = window.Image, switchXml = serialized(); // NEW
    window.Image = class { set src(value) { this.value = value; } }; cache.setFormat(format === 'png' ? 'svg' : 'png'); cache.setEnabled(true); await frame(); // NEW
    check(cache.snapshot().building, 'format-switch fixture has an in-flight capture'); // NEW
    cache.setFormat(format); window.Image = BeforeSwitchImage; await idle(); // NEW
    check(cache.snapshot().format === format && cache.snapshot().pendingDecodes === 0 && cache.snapshot().reservedPixelBytes === 0 && serialized() === switchXml, 'format switch cancels stale work and reservations without changing the model'); // NEW
    cache.setEnabled(false); cache.setEnabled(true); await frame(); // NEW
    await fixture(2, 'mixed'); cache.setEnabled(true); await idle(); // NEW
    check(cache.snapshot().cached === 1, 'context replacement discards obsolete queued image work'); // NEW
    const canonical = serialized(), projection = graph.getExportVariables().__trellisPlantingProjection;
    const ids = (nodes, attr) => Array.from(nodes).filter(node => node.getAttribute?.(attr) === '1').map(node => node.id || node.getAttribute('id')).sort();
    const inventory = nodes => ({ circles: ids(nodes,'plant_tiler'), summaries: ids(nodes,'lod_summary') });
    const children = xml => Array.from(mxUtils.parseXml(xml).getElementsByTagName('*'));
    const inventories = {
        live: inventory(Object.values(graph.model.cells)),
        canonical: inventory(children(canonical)),
        projection: inventory(projection.page.flatMap(row => children(row.xml)))
    }; // NEW
    cache.setEnabled(false); await idle(); const NativeImage = window.Image; // NEW
    window.Image = class { set src(value) { this.value = value; } }; cache.setEnabled(true); await frame(); // NEW: hold a decode open to exercise real cancellation rather than an idle teardown.
    check(cache.snapshot().building, 'teardown fixture has an in-flight image decode'); // NEW
    graph.destroy(); window.Image = NativeImage; await settle(); // NEW
    check(cache.snapshot().entries === 0 && !cache.snapshot().enabled && !cache.snapshot().building && cache.snapshot().queued === 0 && cache.snapshot().pixelBytes === 0 && cache.snapshot().reservedPixelBytes === 0 && cache.snapshot().pendingDecodes === 0, 'graph destruction releases caches, hooks and in-flight decode work'); // CHANGE
    return { checks, canonical, projection, inventories, snapshot: cache.snapshot() }; // NEW
} // NEW

