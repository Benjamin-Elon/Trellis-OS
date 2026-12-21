/** Local folding adapter. Native geometry remains the display model; encoders see authored geometry. */ // NEW
(function (root) {
    'use strict';
    // The view adds this translation to the top-level cell's origin once. Descendants,
    // incident edges, hit testing and fold bounds then follow native graph rendering.
    function moduleLayout(ui) {
        const graph = ui.editor.graph, model = graph.getModel(), history = ui.editor.undoManager;
        const preferences = root.TrellisPreferences?.install(ui);
        const edits = new WeakMap(), zero = Object.freeze({ x: 0, y: 0 });
        const scope = () => preferences?.bucket('module-layout', [], { windowLocal: true });
        const eligible = cell => cell && model.getParent(cell) === graph.getDefaultParent() &&
            model.getParent(model.getParent(cell)) === model.getRoot() && model.getCell(cell.id) === cell && /(?:^|;)module=1(?:;|$)/.test(cell.style || '') &&
            model.getGeometry(cell) && !model.getGeometry(cell).relative;
        let bucket, offsets = new Map();
        function load() {
            const next = scope();
            if (bucket === next) return;
            bucket = next;
            const saved = bucket?.read('offsets', []);
            offsets = new Map();
            if (Array.isArray(saved)) for (const item of saved) {
                if (!Array.isArray(item)) continue;
                const [id, x, y] = item;
                if (typeof id === 'string' && Number.isFinite(x) && Number.isFinite(y) && (x || y)) offsets.set(id, { x, y });
            }
        }
        function offset(cell) {
            return offsets.size && cell && offsets.has(String(cell.id)) && eligible(cell) ? offsets.get(String(cell.id)) : zero;
        }
        function displacement(cell) {
            if (offsets.size) {
                for (let current = cell; current; current = model.getParent(current)) {
                    const delta = offset(current);
                    if (delta !== zero) return delta;
                }
            }
            return zero;
        }
        const originalOffset = graph.getChildOffsetForCell;
        graph.getChildOffsetForCell = function (cell) {
            const base = originalOffset?.apply(this, arguments);
            const delta = offset(cell);
            if (delta === zero) return base;
            return new root.mxPoint((base?.x || 0) + delta.x, (base?.y || 0) + delta.y);
        };
        // Native resize previews rebuild screen bounds from the parent's origin.
        // Translate only that preview origin, keeping the committed bounds in model units.
        const createHandler = graph.createHandler;
        if (createHandler) graph.createHandler = function (state) {
            const handler = createHandler.apply(this, arguments);
            if (!handler?.resizeVertex || !eligible(state?.cell)) return handler;
            const resize = handler.resizeVertex;
            handler.resizeVertex = function () {
                const delta = offset(this.state.cell);
                if (delta === zero) return resize.apply(this, arguments);
                const parent = this.parentState, view = this.state.view;
                const preview = Object.create(parent || null);
                preview.x = (parent?.x ?? view.translate.x * view.scale) + delta.x * view.scale;
                preview.y = (parent?.y ?? view.translate.y * view.scale) + delta.y * view.scale;
                this.parentState = preview;
                try { return resize.apply(this, arguments); }
                finally { this.parentState = parent; }
            };
            return handler;
        };
        function entries() {
            return Array.from(offsets, ([id, point]) => [id, point.x, point.y]);
        }
        const originalExport = graph.getExportVariables;
        graph.getExportVariables = function () {
            const result = originalExport?.apply(this, arguments) || {};
            if (!offsets.size) return result;
            const page = preferences.context().pageId;
            return { ...result, __trellisModuleLayout: { [page]: entries().filter(([id]) => eligible(model.getCell(id))) } };
        };
        function apply(changes, side) {
            const affected = [];
            for (const change of changes) {
                const cell = model.getCell(change.id);
                if (!eligible(cell)) continue;
                const point = change[side];
                if (point.x || point.y) offsets.set(change.id, point);
                else offsets.delete(change.id);
                affected.push(cell);
            }
            if (!affected.length) return;
            bucket.patch({ offsets: entries() });
            for (const cell of affected) graph.view.invalidate(cell);
            graph.view.validate();
            graph.selectionCellsHandler?.refresh?.();
            graph.fireEvent(new root.mxEventObject('trellisModuleLayoutChanged', 'cells', affected));
            graph.sizeDidChange?.();
        }
        function commit(targets) {
            load();
            if (!history || !bucket || !preferences.context().ready || graph.__trellisSessionHistory?.busy?.()) return false;
            const changes = [];
            for (const [cell, after] of targets) {
                if (!eligible(cell)) continue;
                const before = offset(cell);
                if (Number.isFinite(after.x) && Number.isFinite(after.y) &&
                    (before.x !== after.x || before.y !== after.y)) changes.push({ id: String(cell.id), before, after });
            }
            if (!changes.length) return false;
            const owner = bucket.key('offsets');
            const current = () => owner === scope()?.key('offsets') && changes.some(item => eligible(model.getCell(item.id)));
            // An explicit history entry has no model changes. It never notifies model
            // observers, even when the native undo manager is used without sharing.
            const edit = new root.mxUndoableEdit(graph);
            function replay(undo) {
                if (current()) { load(); apply(changes, undo ? 'before' : 'after'); }
                edit.undone = undo; edit.redone = !undo;
            }
            edit.undo = () => replay(true);
            edit.redo = () => replay(false);
            edits.set(edit, current);
            apply(changes, 'after');
            history.undoableEditHappened(edit);
            return true;
        }
        function reset() {
            load();
            return commit(new Map([...offsets.keys()].map(id => model.getCell(id)).filter(eligible).map(cell => [cell, zero])));
        }
        return {
            load, offset, displacement, eligible, commit, reset,
            available: () => !!history && !!preferences && !graph.__trellisGeographic?.active?.(),
            hasOffsets: () => [...offsets.keys()].some(id => eligible(model.getCell(id))),
            historyEntry: edit => edits.get(edit)
        };
    }
    function install(ui) {
        const graph = ui.editor.graph, model = graph.getModel?.(); // CHANGE
        if (root.mxCellCodec && !root.mxCellCodec.prototype.__trellisPersonalEncoding) { // NEW
            const encode=root.mxCellCodec.prototype.encode; root.mxCellCodec.prototype.encode=function() { return cleanEncoded(encode.apply(this,arguments)); }; root.mxCellCodec.prototype.__trellisPersonalEncoding=true; // NEW
        } // NEW
        if (!model || graph.__trellisLocalView) return graph.__trellisLocalView;
        const authored = new Map(), layout = moduleLayout(ui);
        let preferenceKey = '', preferenceBucket = null, preferences = {}, depth = 0, applying = false; // CHANGE
        const pageId = () => ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || '';
        const objectKey = cell => JSON.stringify([pageId(), String(cell.id)]);
        const clone = value => value?.clone ? value.clone() : value;
        let pendingFolds = null, flushingFolds = false; // NEW: suppressed model edits still need native rendering notifications.

        /** Deliver already-applied folds only to the graph, after the complete display transaction. */ // NEW
        function flushFoldRendering() { // NEW
            if (!pendingFolds || flushingFolds || depth || model.updateLevel || model.endingUpdate || suspended || presentationDepth || mutationDepth || encoding || applying) return; // NEW
            const previous = graph.__trellisLocalViewChanging, internal = graph.__trellisUsersInternalChange; // NEW
            let rendered = false;
            flushingFolds = true; graph.__trellisLocalViewChanging = true; graph.__trellisUsersInternalChange = true; // NEW
            try { // NEW
                while (pendingFolds && !model.updateLevel) { // NEW: cluster normalization can enqueue more native folds while processing this batch.
                    const pending = pendingFolds; pendingFolds = null; // NEW
                    if (pending.root !== model.getRoot() || pending.page !== pageId()) continue;
                    fold(() => graph.graphModelChanged(pending.changes));
                    rendered = true;
                } // NEW
            } finally { flushingFolds = false; graph.__trellisLocalViewChanging = previous; graph.__trellisUsersInternalChange = internal; } // NEW
            // Native fold events precede view validation and private folds never emit model CHANGE.
            if (rendered) graph.fireEvent(new root.mxEventObject('trellisLocalFoldsRendered'));
        } // NEW

        // Presentation journals retain the actual authored cells, including native undo references. // NEW
        const presentations = new Map(); // NEW
        const valueOrigins = new WeakMap(), trackedValues = new WeakSet(); // CHANGE: remember XML clones made before an authored transaction suspends presentation.
        const hasPresentationPreferences = () => Array.from(presentations.values()).some(entry => entry.adapter.always || Object.keys(entry.preferences).length); // CHANGE: automatic device limits are active without explicit fold choices.
        let presentationChanges = [], presentationDepth = 0, suspended = 0, mutationDepth = 0, transaction = false, endingTransaction = false, history = false, encoding = 0; // CHANGE

        /** Direct replay changes no history, events, attribution, or dirty state. */ // NEW
        function replayPresentation(reverse) { // NEW
            const previous = graph.__trellisLocalViewChanging; // NEW
            graph.__trellisLocalViewChanging = true; presentationDepth++; // NEW
            try { // NEW
                const changes = reverse ? presentationChanges.slice().reverse() : presentationChanges; // NEW
                for (const change of changes) change.execute(); // NEW
            } finally { presentationDepth--; graph.__trellisLocalViewChanging = previous; } // NEW
        } // NEW

        function suspendPresentations() { // CHANGE
            if (suspended++ !== 0) return; // NEW
            replayPresentation(true); // NEW
        } // NEW

        /** Track only displayed XML instances, without patching DOM or graph prototypes. */ // NEW
        function trackValueClones(value, cell) { // NEW
            if (!value?.nodeType || trackedValues.has(value)) return; // NEW
            trackedValues.add(value); // NEW
            const cloneNode = value.cloneNode; // NEW
            value.cloneNode = function (deep) { // NEW
                // Once a clone becomes the live value it is the new baseline. Keeping its
                // first ancestor loses an edit that restores an earlier value (e.g. 60 → 120 → 60).
                const origin = cell.value === this ? this : valueOrigins.get(this) || this;
                const copy = cloneNode.call(this, deep);
                valueOrigins.set(copy, origin);
                trackValueClones(copy, cell);
                return copy;
            }; // NEW
        } // NEW

        /** Collect only this synchronous rendering operation, before native END_UPDATE observers run. */ // NEW
        function renderPresentation(operation, adapter) { // CHANGE: task layouts also journal direct host cell assignments.
            const before = adapter?.capture?.(); // NEW
            const edit = model.currentEdit, start = edit.changes.length; // NEW
            const previous = graph.__trellisLocalViewChanging, internal = graph.__trellisUsersInternalChange; // NEW
            presentationDepth++; graph.__trellisLocalViewChanging = true; graph.__trellisUsersInternalChange = true; // NEW
            model.beginUpdate(); // NEW
            try { return operation(); } // NEW
            finally { // NEW
                if (model.currentEdit === edit) { // CHANGE
                    const changes = edit.changes.splice(start); // NEW
                    if (adapter?.capture) { // NEW
                        let target = before; // NEW
                        const after = adapter.capture(); // NEW
                        presentationChanges.push({ execute() { adapter.replay(target); target = target === before ? after : before; } }); // NEW
                    } else presentationChanges.push(...changes); // NEW
                } // NEW
                try { model.endUpdate(); } // NEW
                finally { presentationDepth--; graph.__trellisLocalViewChanging = previous; graph.__trellisUsersInternalChange = internal; } // NEW
            } // NEW
        } // NEW

        /** Reject malformed entries individually; storage failure never prevents a local view change. */ // NEW
        function loadPresentationPreferences(entry) { // NEW
            if (entry.adapter.getState) { entry.preferences = entry.adapter.getState(); return; } // NEW: structured feature state has its own owner and persistence.
            const bucket=root.TrellisPreferences?.install(ui).bucket('presentation:'+entry.name,[],{windowLocal:true}); // CHANGE
            if (entry.bucket===bucket) return; entry.bucket=bucket; entry.preferences={}; // CHANGE
            for (const field of bucket?.fields() || []) { try { const identity=JSON.parse(field), value=bucket.read(field,null); if (Array.isArray(identity) && identity.length===2 && identity.every(part => typeof part==='string') && typeof value==='boolean') entry.preferences[field]=value; } catch (_) { /* A malformed object preference does not discard the other subjects. */ } } // CHANGE
        } // CHANGE

        function rebuildPresentations() { // NEW
            presentationChanges = []; // NEW
            for (const entry of presentations.values()) { // NEW
                loadPresentationPreferences(entry); // NEW
                renderPresentation(() => entry.adapter.restore(entry.preferences, pageId()), entry.adapter); // CHANGE // NEW
            } // NEW
            for (const change of presentationChanges) if (change.cell) trackValueClones(change.cell.value, change.cell); // CHANGE
            if ([...presentations.values()].some(entry => entry.adapter.capture)) for (const cell of Object.values(model.cells || {})) trackValueClones(cell.value, cell); // NEW // NEW
        } // NEW

        function resumePresentations(rebuild) { // NEW
            if (--suspended !== 0) return; // NEW
            if (rebuild) rebuildPresentations(); else replayPresentation(false); // CHANGE
            if ([...presentations.values()].some(entry => entry.adapter.capture)) for (const cell of Object.values(model.cells || {})) trackValueClones(cell.value, cell); // NEW // NEW
            if (rebuild) { // CHANGE
                graph.view?.states?.visit?.((_key, state) => { if (!model.contains(state.cell)) graph.view.removeState(state.cell); }); // NEW: suppressed model edits must still remove orphaned summary/circle DOM.
                graph.updateSelection?.(); // NEW: prune deleted objects only after local children are back in the model.
            } // NEW
            flushFoldRendering(); // NEW: native fold changes may have waited for the planting display to be restored.
        } // NEW

        const updateSelection = graph.updateSelection; // NEW
        if (updateSelection) graph.updateSelection = function () { // NEW
            if (!suspended && !presentationDepth) return updateSelection.apply(this, arguments); // NEW: native CHANGE processing must not deselect temporarily detached local circles.
        }; // NEW

        /** Canonical edits may be nested inside an existing native transaction. */ // NEW
        function editPresentationBase(operation) { // NEW
            if (presentationDepth || suspended) return operation(); // NEW
            suspendPresentations(); // NEW
            try { return operation(); } // NEW
            finally { resumePresentations(true); graph.view?.revalidate?.(); } // NEW
        } // NEW

        /** Change objects are sometimes constructed from a clone of the displayed XML value. */ // NEW
        function preparePresentationChange(change) { // NEW
            const incoming = change.constructor?.name === 'mxValueChange' && change.value; // NEW
            const cell = change.cell, displayed = valueOrigins.get(incoming) || (!suspended && cell?.value); // CHANGE: canonical tiler writes must not be compared with an old personal view.
            const prepare = Array.from(presentations.values(), entry => entry.adapter.prepareChange?.(change)).filter(Boolean); // NEW
            return () => { // NEW
                if (incoming?.nodeType === 1 && displayed?.nodeType === 1 && cell.value?.nodeType === 1 && cell.value !== displayed) { // NEW
                    const value = cell.value.cloneNode(true), names = new Set([...Array.from(displayed.attributes, attr => attr.name), ...Array.from(incoming.attributes, attr => attr.name)]); // NEW
                    for (const name of names) if (incoming.getAttribute(name) !== displayed.getAttribute(name)) { // NEW
                        if (incoming.hasAttribute(name)) value.setAttribute(name, incoming.getAttribute(name)); else value.removeAttribute(name); // NEW
                    } // NEW
                    change.value = change.previous = value; // NEW
                } // NEW
                for (const apply of prepare) change = apply(change) || change; // NEW
                return change; // NEW
            }; // NEW
        } // NEW

        // Native execute runs change.execute BEFORE beginUpdate, so both boundaries are necessary. // NEW
        const presentationExecute = model.execute, presentationBegin = model.beginUpdate, presentationEnd = model.endUpdate; // NEW
        model.execute = function (change) { // NEW
            if (!hasPresentationPreferences() || presentationDepth || depth) return presentationExecute.call(this, change); // CHANGE: ordinary edits pay no rendering cost before any personal choice exists.
            const prepare = preparePresentationChange(change); // NEW
            if (suspended) return presentationExecute.call(this, prepare()); // NEW: a circle selected before beginUpdate may now be detached from the authored model.
            mutationDepth++; suspendPresentations(); // NEW
            try { return presentationExecute.call(this, prepare()); } // NEW
            finally { mutationDepth--; resumePresentations(true); graph.view?.revalidate?.(); } // NEW
        }; // NEW
        model.beginUpdate = function () { // NEW
            if (hasPresentationPreferences() && !this.updateLevel && !presentationDepth && !suspended && !depth && !mutationDepth) { transaction = true; suspendPresentations(); } // CHANGE
            return presentationBegin.apply(this, arguments); // NEW
        }; // NEW
        model.endUpdate = function () { // NEW
            const outer = transaction && this.updateLevel === 1 && !endingTransaction; // CHANGE
            if (outer) endingTransaction = true; // NEW: nested edits from native publish observers remain on the same canonical base.
            try { return presentationEnd.apply(this, arguments); } // NEW
            finally { // CHANGE: a native outer edit can contain private folds even without planting preferences.
                try { if (outer) { endingTransaction = false; if (!this.updateLevel && transaction) { transaction = false; resumePresentations(true); graph.view?.revalidate?.(); } } } // CHANGE
                finally { flushFoldRendering(); } // NEW
            } // CHANGE
        }; // NEW
        model.addListener?.(root.mxEvent.START_EDIT, () => { // NEW
            if (hasPresentationPreferences() && !model.updateLevel && !presentationDepth && !suspended && !depth) { history = true; suspendPresentations(); } // CHANGE
        }); // NEW
        model.addListener?.(root.mxEvent.END_EDIT, () => { // NEW
            if (history) { history = false; resumePresentations(true); graph.view?.revalidate?.(); } // NEW
        }); // NEW

        /** Register a graph-local renderer; its preferences and journal never enter authored XML. */ // NEW
        function registerPresentation(name, adapter) { // NEW
            if (presentations.has(name)) return presentations.get(name).api; // NEW
            const entry = { name, adapter, key: null, preferences: {} }; // NEW
            const api = { // NEW
                get: cell => { loadPresentationPreferences(entry); return entry.preferences[objectKey(cell)]; }, // NEW
                preferences() { loadPresentationPreferences(entry); return { ...entry.preferences }; }, // NEW: admission previews the same remembered choices as rendering.
                set(cell, expanded) { // NEW
                    loadPresentationPreferences(entry); // NEW
                    entry.preferences[objectKey(cell)] = !!expanded; // NEW
                    entry.bucket?.patch({[objectKey(cell)]:!!expanded}); // CHANGE: one subject cannot overwrite another window's folds.
                    if (model.updateLevel && !suspended) { transaction = true; suspendPresentations(); } // NEW: the first toggle inside a real edit waits until that edit publishes.
                    else editPresentationBase(() => {}); // CHANGE
                }, // NEW
                refresh: () => editPresentationBase(() => {}), // NEW: refresh feature-owned structured views.
                authored: editPresentationBase // NEW
            }; // NEW
            entry.api = api; presentations.set(name, entry); // NEW
            editPresentationBase(() => {}); // NEW
            return api; // NEW
        } // NEW

        function foldBucket() { return root.TrellisPreferences?.install(ui).bucket('native-folds', [], { windowLocal: true }); } // CHANGE
        function storageKey() { return foldBucket()?.key('scope') || ''; } // CHANGE
        function persist() { // CHANGE
            const bucket = foldBucket(); if (!bucket) return; for (const [field,value] of Object.entries(preferences)) if (bucket.read(field,null) !== value) bucket.patch({ [field]: value }); // CHANGE
        } // CHANGE
        function capture(cell) {
            if (!authored.has(cell)) authored.set(cell, { geometry: clone(model.getGeometry(cell)), collapsed: !!cell.collapsed, geometries: new WeakMap() }); // CHANGE
        }
        const geometryChanged = model.geometryForCellChanged; // CHANGE: this boundary also sees native undo/redo.
        model.geometryForCellChanged = function (cell, geometry) { // CHANGE
            if (depth) { capture(cell); if (geometry) authored.get(cell).geometries.set(geometry, clone(authored.get(cell).geometry)); } // CHANGE
            else if (authored.has(cell) && geometry && !graph.__trellisSharingApplying) {
                const original = authored.get(cell), previous = model.getGeometry(cell), next = clone(geometry);
                if (previous) original.geometries.set(previous, clone(original.geometry)); // NEW: native geometry undo retains the matching authored preimage.
                // Translate deliberate edits from the locally folded orientation back to the persisted orientation. // NEW
                if (!!cell.collapsed !== original.collapsed) next.swap?.();
                if (previous && original.geometry) {
                    // A garden resize moves the centre of its folded card by half the
                    // size delta. Persist the motion of each rectangle in its own frame.
                    const centered = root.TrellisSpatial?.garden?.(cell) && /(?:^|;)module=1(?:;|$)/.test(cell.style) &&
                        !/(?:^|;)collapsible=0(?:;|$)/.test(cell.style);
                    const dx = geometry.x - previous.x + (centered ? (geometry.width - previous.width) / 2 : 0);
                    const dy = geometry.y - previous.y + (centered ? (geometry.height - previous.height) / 2 : 0);
                    function translate(rect, base) {
                        rect.x = base.x + dx - (centered ? (rect.width - base.width) / 2 : 0);
                        rect.y = base.y + dy - (centered ? (rect.height - base.height) / 2 : 0);
                    }
                    translate(next, original.geometry);
                    if (next.alternateBounds && original.geometry.alternateBounds)
                        translate(next.alternateBounds, original.geometry.alternateBounds);
                    if (!original.geometry.alternateBounds && geometry.width === previous.width && geometry.height === previous.height) next.alternateBounds = null; // NEW: moving a personal fold does not persist its generated alternate bounds.
                }
                original.geometry = original.geometries.has(geometry) ? clone(original.geometries.get(geometry)) : next; // CHANGE
                original.geometries.set(geometry, clone(original.geometry)); // NEW
            }
            return geometryChanged.apply(this, arguments); // CHANGE
        };
        // A temporary collapse hides an open workspace without losing the user's choice.
        // Explicit folds still store booleans, including when overriding a temporary fold.
        const automatic = 'auto';
        let automaticDepth = 0;
        function automaticFold(operation) {
            return fold(() => {
                automaticDepth++;
                try { return operation(); } finally { automaticDepth--; }
            });
        }
        const setCollapsed = model.setCollapsed;
        model.setCollapsed = function (cell, collapsed) {
            if (graph.__trellisSharingApplying && !depth) return setCollapsed.apply(this, arguments); // NEW: incoming authored bases are distinct from personal folding.
            if (!depth) return fold(() => this.setCollapsed(cell, collapsed));
            capture(cell); preferences[objectKey(cell)] = collapsed && automaticDepth ? automatic : !!collapsed;
            return setCollapsed.apply(this, arguments);
        };

        /** An outer transaction removes only fold-generated edits before native dirty/undo/history listeners run. */ // NEW
        function fold(operation) {
            if (depth) return operation();
            const edit = model.currentEdit, start = edit?.changes.length || 0;
            const internal = graph.__trellisUsersInternalChange, previous = graph.__trellisLocalViewChanging; // CHANGE
            const foldRoot = model.getRoot(), foldPage = pageId(); // NEW
            depth++; graph.__trellisLocalViewChanging = true; graph.__trellisUsersInternalChange = true;
            model.beginUpdate();
            try { return operation(); }
            finally {
                if (model.currentEdit === edit) { // CHANGE
                    const changes = edit.changes.splice(start); // CHANGE: keep native invalidation data outside document history.
                    if (changes.length && foldRoot === model.getRoot() && foldPage === pageId()) { // NEW
                        if (!pendingFolds || pendingFolds.root !== foldRoot || pendingFolds.page !== foldPage) pendingFolds = { root: foldRoot, page: foldPage, changes: [] }; // NEW
                        for (const change of changes) pendingFolds.changes.push(change); // NEW
                    } // NEW
                } // CHANGE
                try { model.endUpdate(); }
                finally { // CHANGE
                    depth--; graph.__trellisLocalViewChanging = previous; graph.__trellisUsersInternalChange = internal; // CHANGE
                    try { persist(); } finally { flushFoldRendering(); } // CHANGE
                } // CHANGE
            }
        }
        for (const name of ['foldCells', 'cellsFolded']) if (graph[name]) {
            const original = graph[name];
            graph[name] = function () { const args = arguments; return fold(() => original.apply(this, args)); };
        }

        /** Temporary direct assignments affect synchronous encoding only; no model events or view invalidation occur. */ // NEW
        function canonical(operation) {
            if (encoding) return operation(); // NEW: nested encoders must not replay the same journal twice.
            encoding++; suspendPresentations(); // NEW
            const display = [];
            for (const [cell, state] of authored) {
                display.push([cell, cell.geometry, cell.collapsed]);
                cell.geometry = state.geometry; cell.collapsed = state.collapsed;
            }
            const canonicalRestores = []; // NEW
            try { // CHANGE
                for (const entry of presentations.values()) if (entry.adapter.canonical) { // NEW
                    const journal = presentationChanges, snapshot = entry.adapter.capture?.(); presentationChanges = []; // NEW
                    try { canonicalRestores.push(renderPresentation(() => entry.adapter.canonical(), entry.adapter)); } // NEW
                    catch (error) { if (snapshot) entry.adapter.replay(snapshot); throw error; } // NEW
                    finally { presentationChanges = journal; } // NEW
                } // NEW
                return operation(); // CHANGE
            }
            finally { // CHANGE
                for (const restore of canonicalRestores.reverse()) restore(); // NEW
                for (const [cell, geometry, collapsed] of display) { cell.geometry = geometry; cell.collapsed = collapsed; } // CHANGE
                try { resumePresentations(false); } finally { encoding--; flushFoldRendering(); } // CHANGE
            } // CHANGE
        }
        let restoringFolds = false;
        function restore() {
            layout.load();
            const next=foldBucket(); // CHANGE
            if (next !== preferenceBucket) { // CHANGE
                preferenceBucket=next; preferences = {}; // CHANGE
                try { const bucket = foldBucket(); preferences = {}; for (const field of bucket?.fields() || []) preferences[field] = bucket.read(field, false); } // CHANGE
                catch (error) { ui.editor.setStatus?.('Local folding preferences could not be read: ' + error.message); }
            }
            const page = pageId();
            restoringFolds = true;
            try {
                fold(() => {
                    for (const [key, collapsed] of Object.entries(preferences)) {
                        const [savedPage, id] = JSON.parse(key), cell = savedPage === page && model.getCell(id);
                        if (!cell || !!cell.collapsed === !!collapsed) continue;
                        if (collapsed === automatic) automaticFold(() => graph.foldCells(true, false, [cell]));
                        else graph.foldCells(!!collapsed, false, [cell]);
                    }
                });
            } finally { restoringFolds = false; }
            if (!suspended && !presentationDepth) editPresentationBase(() => {}); // NEW
        }
        /** Incoming authored objects replace their canonical bases, then the personal view is reapplied. */ // NEW
        function apply(operation) {
            if (applying) return operation(); // NEW
            applying = true; // NEW
            suspendPresentations(); // NEW
            for (const [cell, state] of authored) { // CHANGE
                if (!!cell.collapsed !== state.collapsed) graph.removeStateForCell(cell); // NEW: direct base restoration must recreate the fold icon, as native collapse processing does.
                cell.geometry = state.geometry; cell.collapsed = state.collapsed; // CHANGE
            } // CHANGE
            authored.clear();
            try { return operation(); }
            finally { try { restore(); resumePresentations(true); graph.view?.revalidate?.(); } finally { applying = false; flushFoldRendering(); } } // CHANGE
        }
        if (ui.getXmlFileData) {
            const encode = ui.getXmlFileData;
            ui.getXmlFileData = function () { const args = arguments; return canonical(() => cleanEncoded(encode.apply(this, args))); };
        }
        if (ui.editor.getGraphXml) { // NEW: XML export also uses this native encoder directly.
            const encode = ui.editor.getGraphXml; // NEW
            ui.editor.getGraphXml = function () { const args = arguments; return canonical(() => cleanEncoded(encode.apply(this, args))); }; // NEW
        } // NEW
        if (graph.cloneCells) { // NEW: copied plantings start from authored detail without inheriting personal state.
            const cloneCells = graph.cloneCells; // NEW
            graph.cloneCells = function () { const args = arguments; return canonical(() => { const copies = cloneCells.apply(this, args); copies.forEach(cleanCell); return copies; }); }; // NEW
        } // NEW
        let refreshScheduled = null; // NEW
        /** Coalesce module/identity changes until native transactions and presentation replay have settled. */ // NEW
        function refresh() { // NEW
            if (disposed) return; // NEW
            if (suspended || presentationDepth || depth || mutationDepth || encoding || applying || model.updateLevel || model.endingUpdate) { // NEW
                if (refreshScheduled == null) refreshScheduled = root.setTimeout(() => { refreshScheduled = null; refresh(); }, 0); // NEW
                return; // NEW
            } // NEW
            if (refreshScheduled != null) { root.clearTimeout(refreshScheduled); refreshScheduled = null; } // NEW
            editPresentationBase(() => {}); // NEW
        } // NEW
        let disposed = false; // NEW

        const api = { canonical, apply, restore, refresh, registerPresentation, automaticFold, moduleLayout: layout,
            isRestoringFolds: () => restoringFolds,
            wasAutoFolded: cell => preferences[objectKey(cell)] === automatic,
            isChanging: () => depth > 0 || presentationDepth > 0, isApplying: () => applying };
        graph.__trellisLocalView = api;
        function localFileLoaded() { authored.clear(); preferenceKey = ''; preferenceBucket=null; restore(); } // CHANGE
        ui.editor.addListener?.('fileLoaded', localFileLoaded); // CHANGE
        ui.editor.addListener?.('pageSelected', restore);
        // Policy refreshes also emit session events. Replaying unchanged folds calls
        // mxCellEditor.stopEditing and steals focus from open dialogs.
        const localIdentityChanged = () => {
            if (!disposed && foldBucket() !== preferenceBucket) apply(() => {});
        };
        root.addEventListener?.('trellisUsersSessionChanged', localIdentityChanged); // CHANGE
        const unsubscribePreferences = root.TrellisPreferences?.install(ui).subscribe(reason => { if (reason.identity) localIdentityChanged(); }); // CHANGE
        function disposeLocalView() { // CHANGE
            if (disposed) return; disposed = true; if (refreshScheduled != null) root.clearTimeout(refreshScheduled); unsubscribePreferences?.(); // CHANGE
            root.removeEventListener?.('trellisUsersSessionChanged', localIdentityChanged); ui.editor.removeListener?.(localFileLoaded); ui.editor.removeListener?.(restore); // CHANGE
        } // CHANGE
        graph.addListener?.(root.mxEvent?.DESTROY || 'destroy', disposeLocalView); // CHANGE
        const destroyLocalViewGraph = graph.destroy; // CHANGE
        if (typeof destroyLocalViewGraph === 'function') graph.destroy = function () { disposeLocalView(); return destroyLocalViewGraph.apply(this, arguments); }; // CHANGE
        restore(); return api;
    }
    const retired = /^(?:__trellisScheduleOrderDirty|current_year|year_hidden|task_seen_created_json|task_view_mode|task_selected_day|task_selected_week_start|task_page_anchor_card_id|repeat_expanded|unit_system|default_bed_(?:width|length)_cm|default_path_.+_(?:width_cm|enabled))$/; // NEW
    function cleanCell(cell) { if (cell.value?.attributes) for (const attr of Array.from(cell.value.attributes)) if (retired.test(attr.name)) cell.value.removeAttribute(attr.name); for (const child of cell.children || []) cleanCell(child); } // NEW
    function cleanEncoded(node) { // CHANGE
        if (!node?.nodeType) return node; // CHANGE
        function visit(element) { // NEW
            if (element.attributes) for (const attr of Array.from(element.attributes)) { // NEW
                if (retired.test(attr.name) || element.nodeName === 'mxGraphModel' && /^(?:grid|gridSize|guides|tooltips|connect|arrows|fold)$/.test(attr.name)) element.removeAttribute(attr.name); // NEW
            } // NEW
            if (element.nodeName === 'diagram' && !element.getElementsByTagName('mxGraphModel').length && element.textContent.trim() && root.Graph?.decompress && root.Graph?.compressNode) { // NEW
                try { // NEW: untouched compressed pages have no native cells to pass through the cell encoder.
                    const document=root.mxUtils.parseXml(root.Graph.decompress(element.textContent)), model=document.documentElement; // NEW
                    if (model?.nodeName === 'mxGraphModel') { const before=root.mxUtils.getXml(model); visit(model); if (root.mxUtils.getXml(model)!==before) element.textContent=root.Graph.compressNode(model); } // NEW
                } catch (_) { /* Preserve unreadable authored page content for the existing recovery path. */ } // NEW
            } // NEW
            for (const child of Array.from(element.childNodes || [])) visit(child); // NEW
        } // NEW
        visit(node); return node; // CHANGE
    } // CHANGE
    /** Task presentation is captured independently from editable XML for raster/PDF export. */ // NEW
    // Export works on a detached rendering model. Editable XML stays at project positions.
    function applyModuleLayout(graph, projection, page) {
        const entries = projection?.[page || ''];
        if (!Array.isArray(entries)) return;
        const model = graph.getModel();
        model.beginUpdate();
        try {
            for (const item of entries) {
                if (!Array.isArray(item)) continue;
                const [id, dx, dy] = item;
                const cell = model.getCell(id), geometry = cell && model.getGeometry(cell);
                if (!geometry || !Number.isFinite(dx) || !Number.isFinite(dy)) continue;
                const moved = geometry.clone();
                moved.translate(dx, dy);
                model.setGeometry(cell, moved);
            }
        } finally { model.endUpdate(); }
    }

    function applyTaskProjection(graph, projection, page) { // NEW
        const model=graph.getModel(), entries=projection?.[page || '']; if (!Array.isArray(entries)) return; // NEW
        const parents=[]; model.beginUpdate(); try { for (const entry of entries) { const cell=model.getCell(entry.id); if (!cell) continue; const doc=root.mxUtils.parseXml(entry.xml), codec=new root.mxCodec(doc); codec.lookup=id => model.getCell(id); const copy=codec.decodeCell(doc.documentElement,false); if (!copy) continue; model.setValue(cell,copy.value); model.setGeometry(cell,copy.geometry); model.setStyle(cell,copy.style); model.setVisible(cell,entry.visible); parents.push([cell,entry.parent,entry.index]); } for (const [cell,parent,index] of parents) { const target=model.getCell(parent); if (target && cell.parent !== target) model.add(target,cell,index); } } finally { model.endUpdate(); } // NEW
    } // NEW
    /** Apply captured planting visuals only to an isolated export model, never its embedded XML. */ // NEW
    function applyCellProjection(graph, projection, page, kind = 'tiler_group') { // NEW
        const entries = projection?.[page || '']; // CHANGE: unpaged exports use the same empty identity as the editor.
        if (!Array.isArray(entries)) return; // NEW
        const model = graph.getModel(); // NEW
        model.beginUpdate(); // NEW
        try { // NEW
            for (const entry of entries) { // NEW
                const group = model.getCell(entry.id); // NEW
                if (!group || (kind === 'role_card' ? !/(?:^|;)role_card=1(?:;|$)/.test(group.style || '') : group.getAttribute?.(kind) !== '1')) continue; // CHANGE // NEW
                const doc = root.mxUtils.parseXml(entry.xml), decoder = new root.mxCodec(doc); // NEW
                const copies = Array.from(doc.documentElement.childNodes).filter(node => node.nodeType === 1).map(node => decoder.decodeCell(node)); // NEW
                const display = copies.find(cell => cell.id === group.id); // NEW
                if (!display) continue; // NEW
                for (const child of (group.children || []).slice()) model.remove(child); // NEW
                model.setValue(group, display.value); model.setStyle(group, display.style); if (kind === 'role_card') model.setGeometry(group, display.geometry); // CHANGE // NEW
                for (const child of (display.children || []).slice()) model.add(group, child); // NEW
            } // NEW
        } finally { model.endUpdate(); } // NEW
    } // NEW
    /** Personal generated labels are applied exclusively to a detached visual export model. */ // NEW
    function applyLabelProjection(graph, projection, page) { // NEW
        const labels=projection?.[page || ''], model=graph.getModel(); if (!labels || typeof labels!=='object') return; // NEW
        model.beginUpdate(); try { for (const [id,label] of Object.entries(labels)) { const cell=model.getCell(id); if (!cell || typeof label!=='string') continue; const value=cell.value?.cloneNode ? cell.value.cloneNode(true) : label; if (value?.nodeType===1) value.setAttribute('label',label); model.setValue(cell,value); } } finally {model.endUpdate();} // NEW
    } // NEW
    /** Stroke-only decoration is applied to export copies after other display projections. */
    function applyMapProjection(graph, projection, page) { // CHANGE
        const entries = projection?.[page || '']; if (!Array.isArray(entries)) return; // CHANGE
        const model = graph.getModel(); model.beginUpdate(); // CHANGE
        try { for (const entry of entries) { const cell = model.getCell(entry.id); if (!cell) continue; let style = model.getStyle(cell); // CHANGE
            for (const key of ['strokeColor', 'strokeWidth', 'dashed', 'strokeOpacity']) if (entry.style?.[key] != null) style = root.mxUtils.setStyle(style, key, String(entry.style[key])); // CHANGE
            model.setStyle(cell, style); // CHANGE
        } } finally { model.endUpdate(); } // CHANGE
    } // CHANGE
    root.TrellisLocalView = Object.freeze({ applyMapProjection, applyModuleLayout, install, cleanEncoded, applyTaskProjection, applyCellProjection, applyLabelProjection, applyPlantingProjection: applyCellProjection }); // CHANGE
})(typeof window !== 'undefined' ? window : globalThis);
