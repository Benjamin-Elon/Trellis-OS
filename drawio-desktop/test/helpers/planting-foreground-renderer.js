/** Test-only observers and fixtures. All measured interaction is delivered by Electron's native input API. */ // NEW
(function () { // NEW
    const ui = smokeUi, graph = ui.editor.graph, model = graph.model, frame = () => new Promise(resolve => requestAnimationFrame(resolve)); // NEW
    const config = window.foregroundProfileConfig || { groups: 250, circles: 1000, plantsPerGroup: 4, gutter: 80, camera: null }; // CHANGE
    const imageCache = graph.__trellisPlantingGroup?.imageCache; // CHANGE
    const settle = async () => { await frame(); await frame(); }; // NEW
    const owner = Trellis.users.getCurrentUser()?.id || Trellis.sharing.context()?.userId; if (!owner) throw Error('Authenticated production project is required'); // CHANGE: newly created private projects can start with an empty canvas.
    let groups = [], bed, note, garden, timers = null, restore = [], sample = null, raf = null, capture = null, revision = 0, variant = 'native', camera = null, baseline = null; // CHANGE
    const xml = attributes => { const node = mxUtils.createXmlDocument().createElement('object'); Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, String(value))); return node; }; // NEW
    const value = attributes => xml({ trellis_owner_user_id: owner, ...attributes }); // NEW
    function assert(condition, message) { if (!condition) throw Error(message); } // NEW
    function visible() { assert(document.visibilityState === 'visible' && document.hasFocus(), 'FOCUS_LOST'); } // NEW
    function snapshot() { // NEW
        const cells = Object.values(model.cells), states = graph.view.states.getValues(); return { groups: cells.filter(cell => cell.getAttribute?.('tiler_group') === '1').length, circles: cells.filter(cell => cell.getAttribute?.('plant_tiler') === '1').length, summaries: cells.filter(cell => cell.getAttribute?.('lod_summary') === '1').length, renderedGroups: states.filter(state => state.cell.getAttribute?.('tiler_group') === '1').length, renderedCircles: states.filter(state => state.cell.getAttribute?.('plant_tiler') === '1').length, states: states.length, drawingNodes: graph.view.drawPane.querySelectorAll('*').length, cache: imageCache.snapshot(), coverage: coverage(), camera, scale: graph.view.scale, width: graph.container.clientWidth, height: graph.container.clientHeight, dpr: devicePixelRatio }; // CHANGE
    } // NEW
    async function acceptSetup(expectedRevision = revision) { // CHANGE
        await Trellis.sharing.settleObjectEdits({ release: true }); // CHANGE: the native command boundary already saves collaboration changes and can release completed, unpinned holds.
        assert(expectedRevision === revision, 'PROFILE_CANCELLED'); // CHANGE
        if (ui.getCurrentFile().isModified()) await new Promise((resolve, reject) => ui.getCurrentFile().save(false, resolve, reject)); // CHANGE: local-only files still need native persistence; avoid saving a collaborative transaction twice.
        await Trellis.sharing.whenHistoryPublished(); await Trellis.sharing.whenEditingReady(); // CHANGE
        assert(expectedRevision === revision, 'PROFILE_CANCELLED'); // CHANGE
        assert(!ui.getCurrentFile().isModified(), 'Fixture setup must be saved before input'); // CHANGE
    } // NEW
    /** Reserve the ordinary floating dashboard, then apply the requested gutter inside the canvas. */ // CHANGE
    function usableViewport() { // CHANGE
        const box = graph.container.getBoundingClientRect(); // CHANGE
        const result = { left: box.left + graph.container.clientLeft, top: box.top + graph.container.clientTop, right: box.left + graph.container.clientLeft + graph.container.clientWidth, bottom: box.top + graph.container.clientTop + graph.container.clientHeight }; // CHANGE
        for (const node of document.querySelectorAll('.trellis-garden-dashboard-toolbar-panel')) { // CHANGE
            const panel = node.getBoundingClientRect(); // CHANGE
            if (panel.width > (result.right - result.left) / 2 && panel.top <= result.top + 100 && panel.bottom > result.top) result.top = Math.min(result.bottom, panel.bottom); // CHANGE
        } // CHANGE
        return result; // CHANGE
    } // CHANGE
    function gardenRect() { const box = graph.view.getState(garden).shape.node.getBoundingClientRect(); return { left: box.left, top: box.top, width: box.width, height: box.height }; } // CHANGE
    async function centerGarden() { // CHANGE
        const expectedRevision = revision; // CHANGE
        for (let attempt = 0; attempt < 3; attempt++) { // CHANGE
            assert(expectedRevision === revision, 'PROFILE_CANCELLED'); // CHANGE
            const box = gardenRect(), viewport = usableViewport(); // CHANGE
            graph.container.scrollLeft += box.left + box.width / 2 - (viewport.left + viewport.right) / 2; // CHANGE
            graph.container.scrollTop += box.top + box.height / 2 - (viewport.top + viewport.bottom) / 2; await settle(); // CHANGE
        } // CHANGE
        assert(expectedRevision === revision, 'PROFILE_CANCELLED'); // CHANGE
    } // CHANGE
    async function fitGarden() { // CHANGE
        const expectedRevision = revision; // CHANGE
        graph.clearSelection(); await settle(); // CHANGE
        assert(expectedRevision === revision, 'PROFILE_CANCELLED'); // CHANGE
        const viewport = usableViewport(), box = gardenRect(); // CHANGE
        const scale = Math.floor(graph.view.scale * Math.min((viewport.right - viewport.left - 2 * config.gutter) / box.width, (viewport.bottom - viewport.top - 2 * config.gutter) / box.height) * 1000 + 1e-6) / 1000; // CHANGE
        assert(scale > 0, 'Canvas cannot accommodate the requested gutter'); // CHANGE
        graph.view.setScale(config.camera?.scale ?? camera?.scale ?? scale); await settle(); assert(expectedRevision === revision, 'PROFILE_CANCELLED'); // CHANGE
        graph.view.getState(garden).shape.node.scrollIntoView({ block: 'center', inline: 'center' }); await settle(); assert(expectedRevision === revision, 'PROFILE_CANCELLED'); await centerGarden(); // CHANGE
        camera = { scale: graph.view.scale, garden: gardenRect(), viewport: usableViewport() }; // CHANGE
        if (config.camera) { // CHANGE
            const tolerance = 1 / devicePixelRatio + .05; // CHANGE
            for (const field of ['left', 'top', 'width', 'height']) assert(Math.abs(camera.garden[field] - config.camera.garden[field]) <= tolerance, 'Fitted camera differs from qualification: ' + field); // CHANGE
        } // CHANGE
    } // CHANGE
    /** Screen-space bounds remain available from native shapes even while their drawing nodes are detached. */ // CHANGE
    function circleRect(state, transform = null) { // CHANGE
        if (state.shape?.node?.isConnected) return state.shape.node.getBoundingClientRect(); // CHANGE
        const box = state.shape?.boundingBox || state, matrix = transform || graph.view.drawPane.getScreenCTM(); // CHANGE
        const first = new DOMPoint(box.x, box.y).matrixTransform(matrix), last = new DOMPoint(box.x + box.width, box.y + box.height).matrixTransform(matrix); // CHANGE
        return { left: Math.min(first.x, last.x), top: Math.min(first.y, last.y), right: Math.max(first.x, last.x), bottom: Math.max(first.y, last.y), width: Math.abs(last.x - first.x), height: Math.abs(last.y - first.y) }; // CHANGE
    } // CHANGE
    function coverage() { // CHANGE
        const viewport = usableViewport(), states = graph.view.states.getValues().filter(state => state.cell.getAttribute?.('plant_tiler') === '1'); // CHANGE
        const inside = box => box.width > 0 && box.height > 0 && box.left >= viewport.left - .5 && box.top >= viewport.top - .5 && box.right <= viewport.right + .5 && box.bottom <= viewport.bottom + .5; // CHANGE
        const transform = graph.view.drawPane.getScreenCTM(), outside = states.filter(state => !inside(circleRect(state, transform))).map(state => state.cell.id); // CHANGE
        const liveLabels = states.filter(state => state.text?.node?.isConnected).length; // CHANGE
        return { visibleCircles: states.length - outside.length, outside: outside.slice(0, 8), liveLabels, viewport }; // CHANGE
    } // CHANGE
    function assertCoverage(value) { assert(value.visibleCircles === config.circles, 'Plant artwork leaves the usable viewport: ' + JSON.stringify(value)); } // CHANGE
    async function warm() { // CHANGE
        const expectedRevision = revision; await imageCache.whenIdle(); await settle(); assert(expectedRevision === revision, 'PROFILE_CANCELLED'); const result = snapshot(); assertCoverage(result.coverage); // CHANGE
        if (variant !== 'native') { const selected = graph.getSelectionCells(), eligible = groups.filter(group => !selected.some(cell => cell === group || model.isAncestor(group, cell))); assert(eligible.every(group => imageCache.shapeFor(group)), 'Cache failed to warm all eligible unselected groups'); } // CHANGE
        return result; // CHANGE
    } // CHANGE
    async function prepareVariant(next) { // CHANGE
        assert(['native', 'svg', 'png'].includes(next), 'Unknown cache format'); uninstall(); graph.stopEditing(true); graph.clearSelection(); imageCache.setEnabled(false); // CHANGE
        const expectedRevision = revision; // CHANGE
        const changed = baseline.filter(entry => !entry.geometry.equals(model.getGeometry(model.getCell(entry.id)))); // CHANGE
        if (changed.length) { await Trellis.sharing.whenEditingReady(); assert(expectedRevision === revision, 'PROFILE_CANCELLED'); graph.__trellisEditContext.apply({ cells: [garden], kind: 'manual' }, () => { for (const entry of changed) model.setGeometry(model.getCell(entry.id), entry.geometry.clone()); }); await acceptSetup(expectedRevision); } // CHANGE: native drag effects, including parent extension, must not change the next format's starting geometry.
        await fitGarden(); assert(expectedRevision === revision, 'PROFILE_CANCELLED'); const before = signature(), beforeCache = imageCache.snapshot(), started = performance.now(); let modelEvents = 0, coldMs; const observeChange = () => modelEvents++; model.addListener(mxEvent.CHANGE, observeChange); // CHANGE
        try { imageCache.setFormat(next === 'native' ? 'svg' : next); imageCache.setEnabled(next !== 'native'); variant = next; await imageCache.whenIdle(); await settle(); assert(expectedRevision === revision, 'PROFILE_CANCELLED'); coldMs = performance.now() - started; } finally { model.removeListener(observeChange); } // CHANGE
        const after = signature(); assert(JSON.stringify(before) === JSON.stringify(after) && modelEvents === 0, 'Cache switching changed XML, dirty state, Undo or model events'); // CHANGE
        const result = snapshot(); assertCoverage(result.coverage); // CHANGE
        assert(next === 'native' ? result.cache.entries === 0 : result.cache.cached === config.groups && groups.every(group => imageCache.shapeFor(group)), 'Warm cache did not cover all eligible groups: ' + JSON.stringify(result.cache)); // CHANGE
        assert(result.coverage.liveLabels === config.circles, 'Plant labels must remain individually live'); // CHANGE
        const work = Object.fromEntries(['captures', 'captureMs', 'activationMs', 'rasterMs', 'failures', 'evictions', 'downsampledCaptures'].map(key => [key, result.cache[key] - beforeCache[key]])); // CHANGE
        return { variant: next, coldMs, work, modelEvents, fixture: result }; // CHANGE
    } // CHANGE
    async function resetView() { uninstall(); const expectedRevision = revision; graph.stopEditing(true); graph.clearSelection(); graph.view.setScale(camera.scale); await settle(); assert(expectedRevision === revision, 'PROFILE_CANCELLED'); await centerGarden(); return warm(); } // CHANGE: restore the fitted view directly; do not create transient full-size PNG captures between blocks.
    async function fixture() { // CHANGE
        const count = config.groups; // CHANGE
        uninstall(); graph.stopEditing(true); graph.clearSelection(); graph.__trellisPlantingGroup.imageCache.setEnabled(false); // NEW
        const expectedRevision = revision; camera = null; // CHANGE
        const layer = graph.getDefaultParent(); // CHANGE: preserve the authenticated root and its membership identity.
        const columns = Math.ceil(Math.sqrt(count)), width = columns * 170 + 60, height = Math.ceil(count / columns) * 135 + 100; // NEW
        const diagnostics = [], previousLog = console.log, previousDebug = window.__TRELLIS_USERS_DEBUG__; // NEW
        if (window.foregroundSetupDebug) { window.__TRELLIS_USERS_DEBUG__ = true; console.log = function (...args) { for (const detail of args) if (detail?.decisions) diagnostics.push({ change: detail.change, cellId: detail.cell?.id, admin: detail.currentUser?.admin, pending: detail.pendingCreation, decisions: detail.decisions }); return previousLog.apply(this, args); }; } // NEW
        try { // CHANGE
            garden = model.getCell('profile-garden'); // NEW
            if (!garden) { // NEW: a planting's parent must be accepted before the native createPlanting permission can authorize it.
                graph.__trellisEditContext.apply({ cells: [layer], kind: 'manual' }, () => { garden = graph.insertVertex(layer, 'profile-garden', value({ garden_module: 1, label: 'Foreground profile', trellis_reference_pending: 1 }), 10, 10, width + 40, height + 70, 'swimlane;module=1;module_margin=0;fillColor=#edf4e7;verticalAlign=top;'); }); // CHANGE
                console.log('CLUSTER_STAGE: foreground garden creation accepted locally'); await Trellis.sharing.whenEditingReady(); // NEW: subsequent setup commands wait for the native activity acquisition.
                const definitions = await graph.__trellisReferences.initialize(garden); // NEW: production first-settings preparation, not a fixture catalog override.
                await Trellis.sharing.whenEditingReady(); // NEW
                assert(expectedRevision === revision, 'PROFILE_CANCELLED'); // CHANGE
                graph.__trellisEditContext.apply({ cells: [garden], kind: 'manual' }, () => definitions.apply()); // NEW
                console.log('CLUSTER_STAGE: foreground definitions initialized'); // NEW
                await acceptSetup(expectedRevision); garden = model.getCell('profile-garden'); console.log('CLUSTER_STAGE: foreground garden setup committed'); // CHANGE
            } // NEW
            assert(Trellis.users.canCreatePlanting(garden), 'Accepted garden must permit planting creation'); // NEW
            await Trellis.sharing.whenEditingReady(); // NEW
            assert(expectedRevision === revision, 'PROFILE_CANCELLED'); // CHANGE
            console.log('CLUSTER_STAGE: foreground scene construction'); // NEW
            graph.__trellisEditContext.apply({ id: 'foreground-fixture', kind: 'manual', cells: [garden], title: 'Construct controlled profiling garden' }, () => { // CHANGE
            graph.removeCells(graph.getChildCells(garden, true, true)); // CHANGE: replace only owned fixture content, preserving accepted garden and membership identities.
            const geometry = model.getGeometry(garden).clone(); geometry.width = width + 40; geometry.height = height + 70; model.setGeometry(garden, geometry); // NEW
            bed = graph.insertVertex(garden, 'profile-bed', value({ garden_bed: 1, label: 'Occupied bed', user_bed_name: 'Occupied bed' }), 5, 35, width, height - 25, 'fillColor=#f6f7ef;strokeColor=#687c43;verticalAlign=top;'); // NEW
            note = graph.insertVertex(garden, 'profile-note', value({ label: 'Note B' }), 220, 3, 100, 25, 'html=1;fillColor=none;strokeColor=none;fontSize=12;'); // NEW
            groups = []; const dimensions = [65, 85]; // CHANGE: native two-column, two-row tiling at the unchanged 30 cm spacing.
            function prototype(summary, index) { // NEW: retain native template plantings; create-and-delete would leave orphan tile changes in one permission transaction.
                const cell = graph.insertVertex(garden, 'crop-' + index, value({ tiler_group: 1, plant_name: 'Radish', plant_abbr: 'RAD', spacing_cm: 30, bed_auto_fit: 0, season_start_year: TrellisPreferences.gardenView(ui).getYear(garden), plant_circle_detail_mode: summary ? 'collapsed' : 'expanded' }), 20 + index % columns * 170, 65, ...dimensions, 'fillColor=none;strokeColor=#444;verticalAlign=top;rotation=0;'); // NEW
                USL.tiler.retileGroup(graph, cell); return cell; // NEW
            } // NEW
            groups.push(prototype(false, 0)); // CHANGE
            }); // CHANGE
            await acceptSetup(expectedRevision); garden = model.getCell('profile-garden'); bed = model.getCell('profile-bed'); graph.__trellisModules.clusters.revealCell(garden); graph.foldCells(false, false, [garden, bed]); graph.refresh(); graph.__trellisQuickstart?.close(); await fitGarden(); // CHANGE
            for (let first = 1; first < count; first += 25) { // CHANGE: bounded native commands keep setup responsive without disabling application listeners or permissions.
                assert(expectedRevision === revision, 'PROFILE_CANCELLED'); // CHANGE
                const additions = [], template = model.getCell('crop-0'); garden = model.getCell('profile-garden'); // CHANGE
                for (let index = first; index < Math.min(count, first + 25); index++) { // CHANGE
                    const group = model.cloneCells([template], true)[0]; group.id = 'crop-' + index; group.geometry.x = 20 + index % columns * 170; group.geometry.y = 65 + Math.floor(index / columns) * 135; // CHANGE
                    let childIndex = 0; const identify = cell => { for (const child of cell.children || []) { child.id = group.id + '-native-' + childIndex++; identify(child); } }; identify(group); groups.push(group); additions.push(group); // CHANGE
                } // CHANGE
                await Trellis.sharing.whenEditingReady(); assert(expectedRevision === revision, 'PROFILE_CANCELLED'); graph.__trellisEditContext.apply({ cells: [garden], kind: 'manual' }, () => graph.addCells(additions, garden)); await acceptSetup(expectedRevision); // CHANGE
                console.log('CLUSTER_STAGE: foreground plantings committed ' + groups.length + '/' + count); // CHANGE
            } // CHANGE
            console.log('CLUSTER_STAGE: foreground scene committed'); // CHANGE
        } catch (error) { error.message += ' ' + JSON.stringify(diagnostics); throw error; } finally { console.log = previousLog; window.__TRELLIS_USERS_DEBUG__ = previousDebug; } // CHANGE
        garden = model.getCell('profile-garden'); bed = model.getCell('profile-bed'); note = model.getCell('profile-note'); groups = groups.map(cell => model.getCell(cell.id)); // NEW: native save reconciliation may replace cell objects.
        graph.__trellisModules.clusters.revealCell(garden); graph.foldCells(false, false, [garden, bed]); graph.refresh(); // NEW: use normal foreground navigation and expansion rather than overriding visibility.
        graph.__trellisQuickstart?.close(); await fitGarden(); // CHANGE: dismiss first-run guidance through its native Close action before fitting the test scene.
        ui.editor.undoManager.clear(); await settle(); await new Promise(resolve => setTimeout(resolve, 250)); await settle(); // NEW
        const result = snapshot(), expectedCircles = config.circles; // CHANGE
        assert(result.groups === count && result.circles === expectedCircles, 'Fixture circle/group counts changed: ' + JSON.stringify(result)); // NEW
        const ancestors = []; for (let cell = groups[0]; cell; cell = model.getParent(cell)) ancestors.push({ id: cell.id, visible: graph.isCellVisible(cell), nativeVisible: model.isVisible(cell), collapsed: graph.isCellCollapsed(cell), state: !!graph.view.getState(cell), current: model.getCell(cell.id) === cell }); // NEW
        assert(result.renderedGroups === count && result.renderedCircles === expectedCircles, 'Fixture rendering coverage changed: ' + JSON.stringify({ result, ancestors })); // NEW
        assert(!result.cache.enabled && result.cache.entries === 0, 'Image cache must remain disabled'); // NEW
        assert(result.summaries === 0 && groups.every(group => graph.getChildVertices(group).filter(cell => cell.getAttribute('plant_tiler') === '1').length === config.plantsPerGroup), 'Native tiling must produce exactly four plants per group without summaries'); // CHANGE
        assertCoverage(result.coverage); // CHANGE
        assert(graph.isCellMovable(bed) && graph.isCellMovable(groups[0]) && graph.isCellEditable(note), 'Production authority rejected a fixture target'); // NEW
        baseline = [garden, bed, note, ...groups].map(cell => ({ id: cell.id, geometry: model.getGeometry(cell).clone() })); // CHANGE
        return result; // NEW
    } // NEW
    function labelKind(state) { const cell = state?.cell; return cell?.getAttribute?.('plant_tiler') === '1' ? 'plant' : cell?.getAttribute?.('tiler_group') === '1' ? 'group-title' : cell?.getAttribute?.('lod_summary') === '1' ? 'summary' : 'other'; } // NEW
    function hook(object, name, category, predicate = () => true) { // NEW
        const original = object?.[name]; if (typeof original !== 'function') return; // NEW
        const replacement = function (...args) { if (!predicate(this, args)) return original.apply(this, args); return timers.timed(typeof category === 'function' ? category(this, args) : category, () => { timers.count(name); return original.apply(this, args); }); }; // NEW
        Object.defineProperty(replacement, 'name', { value: 'profiling_' + name }); // NEW: observer frames remain identifiable in raw CPU profiles.
        object[name] = replacement; restore.push(() => { if (object[name] === replacement) object[name] = original; }); // NEW
    } // NEW
    function install() { // NEW
        uninstall(); timers = createExclusiveTimers(() => performance.now()); // NEW
        for (const name of ['validate', 'validateCell', 'validateCellState', 'updateCellState', 'updateVertexState', 'updateEdgeState', 'updateBoundingBox']) hook(graph.view, name, 'geometry-validation'); // NEW
        hook(graph.cellRenderer, 'redrawLabel', (_self, args) => 'labels.' + labelKind(args[0])); // NEW
        for (const name of ['redrawShape', 'redrawCellOverlays', 'redrawControl']) hook(graph.cellRenderer, name, 'drawing-updates'); // NEW
        for (const name of ['redraw', 'updateBoundingBox', 'updateSize']) hook(mxText.prototype, name, self => 'labels.' + labelKind(self.state), self => self.state?.view === graph.view); // NEW
        return restore.length; // NEW
    } // NEW
    function uninstall() { cancel(); capture = null; restore.splice(0).reverse().forEach(operation => operation()); timers = null; } // NEW
    function point(cell) { // CHANGE
        const state = graph.view.getState(cell); assert(state?.shape?.node, 'Target has no native drawing'); // CHANGE
        const boxes = [state.text?.node?.getBoundingClientRect(), ...graph.getChildVertices(cell).filter(child => child.getAttribute('plant_tiler') === '1').map(child => circleRect(graph.view.getState(child))), state.shape.node.getBoundingClientRect()].filter(box => box?.width > 0 && box.height > 0); // CHANGE
        for (const box of boxes) { // CHANGE
            const target = { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) }, node = document.elementFromPoint(target.x, target.y); // CHANGE
            if (!node || !graph.container.contains(node) || node.closest('button,[role="button"],.mxPopupMenu,.geDialog') || /resize|crosshair/.test(getComputedStyle(node).cursor)) continue; // CHANGE
            const local = mxUtils.convertPoint(graph.container, target.x, target.y); let hit = graph.getCellAt(local.x, local.y); // CHANGE
            while (hit && hit !== cell) hit = model.getParent(hit); // CHANGE: validate a native hit; do not substitute a target or selection rule.
            if (hit === cell) return target; // CHANGE
        } // CHANGE
        throw Error('No unambiguous native target at the fitted scale: ' + cell.id); // CHANGE
    } // NEW
    async function prepare(phase, index) { // NEW
        const startedRevision = revision; // NEW
        await Trellis.sharing.whenEditingReady(); // NEW: the previous input's native activity acquisition completes outside the next measured input window.
        assert(startedRevision === revision, 'PROFILE_CANCELLED'); // NEW: a suspended preparation cannot select a target after its capture has been discarded.
        visible(); assert(imageCache.snapshot().enabled === (variant !== 'native'), 'Cache variant changed'); // CHANGE
        const group = groups[phase === 'group-drag' ? 0 : index % 2], cell = phase === 'bed-drag' ? bed : phase === 'label-edit' ? note : group; // CHANGE
        if (['group-drag', 'bed-drag', 'label-edit'].includes(phase)) { graph.setSelectionCell(cell); await settle(); } // NEW
        assert(startedRevision === revision, 'PROFILE_CANCELLED'); visible(); // NEW
        const bounds = graph.container.getBoundingClientRect(); let target; // NEW
        if (phase === 'pan') target = { x: Math.round(bounds.right - 100), y: Math.round(bounds.bottom - 100) }; // CHANGE
        else if (phase === 'zoom') { const viewport = usableViewport(); target = { x: Math.round((viewport.left + viewport.right) / 2), y: Math.round((viewport.top + viewport.bottom) / 2) }; } // CHANGE
        else target = point(cell); // CHANGE
        const hit = document.elementFromPoint(target.x, target.y); assert(hit && graph.container.contains(hit), 'Native input target is obscured: ' + JSON.stringify({ phase, target, canvas: { left: bounds.left, top: bounds.top, right: bounds.right, bottom: bounds.bottom }, hit: hit?.outerHTML?.slice(0, 500), scroll: [graph.container.scrollLeft, graph.container.scrollTop], translate: graph.view.translate })); // NEW
        return { ...target, cellId: cell.id, scale: graph.view.scale, zoomModifiers: Graph.zoomWheel ? [] : ['control'], direction: (index % 2 ? -1 : 1) * (phase === 'pan' ? -1 : 1) }; // CHANGE
    } // NEW
    function beginSample(phase, index) { // NEW
        visible(); assert(!sample, 'A sample is already active'); const start = performance.now(); // NEW
        sample = { phase, index, start, frames: [], modelChanges: 0, scale: graph.view.scale, pan: [graph.view.translate.x, graph.view.translate.y, graph.container.scrollLeft, graph.container.scrollTop], geometry: model.getGeometry(phase === 'bed-drag' ? bed : groups[phase === 'group-drag' ? 0 : index % 2]).clone() }; // CHANGE
        if (phase === 'bed-drag') sample.members = groups.map(cell => ({ id: cell.id, geometry: model.getGeometry(cell).clone() })); // NEW: all fixture plantings occupy this bed; native movement must carry their unchanged geometry together.
        sample.listener = () => sample && sample.modelChanges++; model.addListener(mxEvent.CHANGE, sample.listener); timers?.start(); // NEW
        if (capture) { performance.mark('PF:sample-start:' + capture.id + ':' + index); if (['pan', 'group-drag', 'bed-drag'].includes(phase)) performance.mark('PF:preview-start:' + capture.id + ':' + index); } // CHANGE
        let previous = null; const tick = now => { if (!sample) return; if (previous !== null) sample.frames.push(now - previous); previous = now; raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick); // CHANGE: a callback's frame timestamp can precede the sample start; retain complete frame intervals only.
    } // NEW
    async function finishSample(target) { // NEW
        const active = sample, phase = active?.phase; assert(phase, 'No active sample'); // CHANGE
        if (phase === 'zoom') { const deadline = performance.now() + 3000; while (graph.view.scale === active.scale && performance.now() < deadline) { await frame(); assert(sample === active, 'PROFILE_CANCELLED'); } assert(graph.view.scale !== active.scale, 'Native zoom input did not change scale'); } // CHANGE
        if (phase === 'label-edit') { const deadline = performance.now() + 3000; while (graph.cellEditor.getEditingCell() && performance.now() < deadline) { await frame(); assert(sample === active, 'PROFILE_CANCELLED'); } assert(!graph.cellEditor.getEditingCell(), 'Native editor did not commit'); } // CHANGE
        await settle(); assert(sample === active, 'PROFILE_CANCELLED'); visible(); // CHANGE: old frame promises cannot finish or stop the timers of a replacement sample.
        if (phase === 'selection') assert(graph.getSelectionCells().some(cell => cell.id === target.cellId), 'Native selection hit a different cell'); // NEW
        if (phase === 'pan') assert(JSON.stringify(sample.pan) !== JSON.stringify([graph.view.translate.x, graph.view.translate.y, graph.container.scrollLeft, graph.container.scrollTop]), 'Native pan input did not move the view'); // NEW
        if (phase === 'group-drag' || phase === 'bed-drag') { const after = model.getGeometry(model.getCell(target.cellId)); assert(!sample.geometry.equals(after) && after.width === sample.geometry.width && after.height === sample.geometry.height, 'Native drag input must move without resizing'); } // CHANGE
        if (phase === 'bed-drag') { const after = model.getGeometry(bed), dx = after.x - sample.geometry.x, dy = after.y - sample.geometry.y; for (const member of sample.members) { const moved = model.getGeometry(model.getCell(member.id)); assert(Math.abs(moved.x - member.geometry.x - dx) < .001 && Math.abs(moved.y - member.geometry.y - dy) < .001 && moved.width === member.geometry.width && moved.height === member.geometry.height, 'Occupied-bed drag did not carry ' + member.id); } } // NEW
        if (phase === 'label-edit') assert(note.getAttribute('label') === target.text, 'Native label value differs from committed text'); // NEW
        const ended = performance.now(), result = { latencyMs: ended - sample.start, previewMs: sample.previewMs ?? null, commitMs: sample.commitStart == null ? null : ended - sample.commitStart, occupiedPlantings: sample.members?.length ?? null, frames: sample.frames, modelChanges: sample.modelChanges, accounting: timers?.stop() || null }; // CHANGE
        if (['hover', 'pan', 'zoom', 'selection'].includes(phase)) assert(result.modelChanges === 0, 'Unexpected model changes during ' + phase); // NEW
        if (capture) { if (sample.commitStart != null) performance.mark('PF:commit-end:' + capture.id + ':' + sample.index); performance.mark('PF:sample-end:' + capture.id + ':' + sample.index); } // CHANGE
        model.removeListener(sample.listener); cancelAnimationFrame(raf); raf = null; sample = null; // CHANGE
        const after = snapshot(); assertCoverage(after.coverage); result.coverage = after.coverage; result.cache = after.cache; result.scale = after.scale; result.drawingNodes = after.drawingNodes; result.states = after.states; return result; // CHANGE: expensive coverage and resource checks occur after the measured window.
    } // NEW
    function cancel() { revision++; if (sample?.listener) model.removeListener(sample.listener); if (raf != null) cancelAnimationFrame(raf); raf = null; sample = null; if (timers) timers.stop(); } // CHANGE
    async function idle(ms) { beginSample('idle', 0); const active = sample; await new Promise(resolve => setTimeout(resolve, ms)); assert(sample === active, 'PROFILE_CANCELLED'); return finishSample({}); } // CHANGE
    function previewEnd() { sample.commitStart = performance.now(); sample.previewMs = sample.commitStart - sample.start; if (capture) { performance.mark('PF:preview-end:' + capture.id + ':' + sample.index); performance.mark('PF:commit-start:' + capture.id + ':' + sample.index); } } // NEW
    function signature() { return { xml: mxUtils.getXml(new mxCodec().encode(model)), modified: ui.getCurrentFile().isModified(), undo: ui.editor.undoManager.history.length }; } // CHANGE
    function cleanup() { uninstall(); imageCache.setEnabled(false); } // CHANGE
    function environment() { // CHANGE
        const limits = window.TrellisPerformance?.install(ui)?.get(), style = getComputedStyle(document.documentElement); // CHANGE
        return { visible: document.visibilityState, focused: document.hasFocus(), dpr: devicePixelRatio, viewport: [innerWidth, innerHeight], canvas: [graph.container.clientWidth, graph.container.clientHeight], settings: { perPlanting: limits?.perPlanting, total: limits?.total, expandedGroups: limits?.expandedGroups, zoomWheel: Graph.zoomWheel, zoomFactor: graph.zoomFactor, useCssTransforms: graph.useCssTransforms, gridEnabled: graph.isGridEnabled(), surface: style.getPropertyValue('--trellis-surface-base'), ink: style.getPropertyValue('--trellis-surface-ink') } }; // CHANGE
    } // CHANGE
    window.foregroundPlanting = { fixture, prepareVariant, resetView, warm, prepare, beginSample, previewEnd, finishSample, idle, install, uninstall, cleanup, snapshot, settle, frame, cancel, signature, environment, phaseStart(id) { capture = { id }; performance.mark('PF:start:' + id); }, phaseEnd() { performance.mark('PF:end:' + capture.id); capture = null; } }; // CHANGE
})(); // NEW
