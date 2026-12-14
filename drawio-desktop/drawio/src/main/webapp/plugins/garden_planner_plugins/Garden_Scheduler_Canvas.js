/** Canvas presentation for the existing scheduler. Authored graph changes remain owned by scheduler Save. */ // NEW
(function (root) {
    'use strict';
    const MODE = 'schedule', MARGIN = 24, GAP = 16, MIN_COLUMN = 380, MAX_COLUMN = 520, MAX_OCCUPANCY = 680; // CHANGE
    const day = value => { const stamp = /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? Date.parse(value + 'T00:00:00Z') : NaN; return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === value ? stamp : NaN; }; // CHANGE: normalized invalid dates cannot fabricate occupancy.
    const iso = value => new Date(value).toISOString().slice(0, 10);
    const overlap = (left, right) => Number.isFinite(day(left.startISO)) && Number.isFinite(day(left.endISO)) && Number.isFinite(day(right.startISO)) && Number.isFinite(day(right.endISO)) && day(left.startISO) < day(right.endISO) && day(right.startISO) < day(left.endISO);
    const cellId = cell => String(cell?.id || '');

    /** Native graph and overlay coordinates share scale and translation; scroll is part of the viewport, never the model. */ // NEW
    function captureViewport(graph) {
        return { scale: graph.view.scale, x: graph.view.translate.x, y: graph.view.translate.y, left: graph.container.scrollLeft, top: graph.container.scrollTop };
    }

    /** Interpolate graph zoom and pan, preserving the final screen position and cancelling obsolete frames. */ // CHANGE
    function createCamera(graph, window) {
        let frame = null, generation = 0;
        const request = fn => window.requestAnimationFrame ? window.requestAnimationFrame(fn) : window.setTimeout(() => fn(Date.now()), 16);
        const cancel = () => { generation++; if (frame != null) { if (window.cancelAnimationFrame) window.cancelAnimationFrame(frame); else window.clearTimeout(frame); } frame = null; };
        function apply(value) {
            const offsetX = value.scale * value.x - value.left, offsetY = value.scale * value.y - value.top; // CHANGE: preserve the requested screen origin across draw.io's canvas normalization.
            graph.view.scaleAndTranslate(value.scale, value.x, value.y);
            graph.container.scrollLeft = graph.view.scale * graph.view.translate.x - offsetX; // CHANGE: validation may replace the requested translation when zoom changes page padding.
            graph.container.scrollTop = graph.view.scale * graph.view.translate.y - offsetY; // CHANGE
        }
        function move(target, done) {
            cancel(); const version = generation, initial = captureViewport(graph), duration = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 500;
            if (!duration) { apply(target); done?.(); return; }
            let start = null;
            const step = now => {
                if (generation !== version) return;
                if (start == null) start = now;
                const progress = Math.min(1, (now - start) / duration), fraction = progress < .5 ? 4 * progress ** 3 : 1 - (-2 * progress + 2) ** 3 / 2;
                const value = {}; for (const key of Object.keys(initial)) value[key] = initial[key] + (target[key] - initial[key]) * fraction;
                apply(value);
                if (progress < 1) frame = request(step); else { frame = null; apply(target); done?.(); }
            };
            frame = request(step);
        }
        return { move, cancel, apply };
    }

    /** Expose only viewport mathematics for deterministic geometry tests. */ // NEW
    /** Keep the full plot until the editor reaches its minimum. Fitting and placement share this calculation. */ // CHANGE
    function columnWidth(width, stacked) { // CHANGE
        const available = width - 2 * MARGIN; // CHANGE
        return Math.min(MAX_COLUMN, stacked ? available : Math.max(MIN_COLUMN, available - GAP - MAX_OCCUPANCY)); // CHANGE
    } // CHANGE

    function fitViewport(bounds, width, height, occupancyHeight, stacked, side, panelHeight, initial, top = MARGIN) { // CHANGE
        const reserve = stacked ? 0 : columnWidth(width, stacked) + GAP; // CHANGE
        const bedHeight = Math.max(32, height - top - MARGIN - occupancyHeight - GAP - (stacked ? panelHeight + GAP : 0));
        const scale = Math.max(.005, Math.min((width - 2 * MARGIN - reserve) / Math.max(1, bounds.width), bedHeight / Math.max(1, bounds.height)));
        const centerX = stacked ? width / 2 : side === 'left' ? (width + reserve) / 2 : (width - reserve) / 2;
        const centerY = top + occupancyHeight + GAP + (stacked ? panelHeight + GAP : 0) + bedHeight / 2;
        const offsetX = centerX - (bounds.x + bounds.width / 2) * scale, offsetY = centerY - (bounds.y + bounds.height / 2) * scale;
        const x = Math.max(initial.x, offsetX / scale), y = Math.max(initial.y, offsetY / scale);
        return { scale, x, y, left: Math.max(0, x * scale - offsetX), top: Math.max(0, y * scale - offsetY) };
    }

    /** Four hit targets flank the true time span without altering its dates or colliding on short bars. */ // CHANGE
    function layoutActions(start, end, width, size = 26) { // CHANGE
        size = Math.min(size, Math.max(18, (width - 12) / 4)); // CHANGE: narrow touch layouts retain four separate targets.
        const gap = 4, center = Math.max(2 * size + 1.5 * gap, Math.min(width - 2 * size - 1.5 * gap, (start + end) / 2)), edit = center - size - gap / 2, companion = center + gap / 2; // CHANGE
        return [Math.max(0, Math.min(start - size - gap, edit - size - gap)), edit, companion, Math.min(width - size, Math.max(end + gap, companion + size + gap))]; // CHANGE
    } // CHANGE

    function install(ui) {
        const graph = ui.editor.graph, model = graph.getModel(), document = graph.container.ownerDocument, window = document.defaultView;
        if (graph.__trellisSchedulingMode) return graph.__trellisSchedulingMode;
        let session = null, operation = 0, disposed = false, viewFrame = null, opening = null; // CHANGE
        const removers = [], camera = createCamera(graph, window), nativeHistory = { undo: ui.actions?.get('undo')?.funct, redo: ui.actions?.get('redo')?.funct }; // CHANGE: preserve the shell's guarded history dispatch.
        const page = () => ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || '';
        const navigator = () => graph.__trellisBedSuccessionNavigator;
        const current = state => session === state && !state.closed && model.getRoot() === state.modelRoot && page() === state.page;
        const editing = () => !!session?.editing; // CHANGE: browsing occupancy never locks the graph or owns an interaction mode.
        const api = () => root.USL?.scheduler;
        const node = (tag, className, text) => { const value = document.createElement(tag); if (className) value.className = className; if (text != null) value.textContent = text; return value; };

        /** Pair every subscription with graph disposal, including native listeners lacking an unsubscribe return value. */ // NEW
        function listen(target, event, handler, dom = false) {
            if (dom) { target.addEventListener(event, handler); removers.push(() => target.removeEventListener(event, handler)); }
            else if (target?.addListener) { target.addListener(event, handler); removers.push(() => target.removeListener(handler)); }
        }
        function button(text, action, variant = 'neutral', label = text) {
            const value = node('button', '', text); value.type = 'button'; value.setAttribute('aria-label', label);
            root.Trellis?.ui?.applyButtonStyle?.(value, variant, { compact: true });
            value.addEventListener('click', event => { event.stopPropagation(); void Promise.resolve().then(action).catch(error => report(error)); });
            return value;
        }
        function report(error) { if (session) { session.notice.textContent = error?.message || String(error); session.notice.setAttribute('role', 'alert'); } else ui.handleError?.(error); }
        function contextFor(target) {
            const context = navigator()?.getSchedulingOccupancy?.(target);
            if (!context?.target || !context.bounds) throw new Error('Select a garden bed or planting group before scheduling.');
            return context;
        }
        function schedulingAccess(cell, creatingInBed = false) { // CHANGE: distinguish an empty season from operations on an existing crop.
            if (!cell || model.getCell(cell.id) !== cell) return { allowed: false, reason: 'This planting is no longer available.' }; // CHANGE
            if (graph.isEnabled?.() === false || graph.isCellLocked?.(cell)) return { allowed: false, reason: 'This planting is read-only.' }; // CHANGE
            const users = graph.__trellisUsers || root.Trellis?.users; // CHANGE
            if (creatingInBed && users?.getBedSchedulingDecision) return users.getBedSchedulingDecision(cell); // NEW
            if (users && users.isEnabled?.() !== false) { const decision = users.getPermissionDecision?.('managePlanting', cell) || { allowed: users.canManagePlanting?.(cell) !== false }; if (!decision.allowed) return { allowed: false, reason: decision.reason && decision.reason !== 'This action is not permitted.' ? decision.reason : 'You do not have permission to schedule this planting.' }; } // CHANGE
            return users?.canEditCell?.(cell) === false ? { allowed: false, reason: 'You do not have permission to schedule this planting.' } : { allowed: true, reason: '' }; // CHANGE
        } // CHANGE
        function emitMode() {
            const Event = root.CustomEvent || document.defaultView.CustomEvent;
            root.dispatchEvent?.(new Event('trellisInteractionModeChanged', { detail: { activeMode: root.Trellis?.interactionModes?.getActive?.()?.mode || (editing() ? MODE : '') } })); // CHANGE
            if (typeof mxEventObject !== 'undefined') graph.getSelectionModel().fireEvent(new mxEventObject('change'));
            graph.__trellisPlantingGroup?.overlay?.syncSelection();
        }
        function axisBounds(state) {
            let start = `${state.year}-01-01`, end = `${state.year}-12-31`;
            for (const item of [...state.context.items, ...(state.preview ? [state.preview] : [])]) {
                if (item.perennial || !Number.isFinite(day(item.startISO)) || !Number.isFinite(day(item.endISO)) || item.endISO < start || item.startISO > end) continue;
                if (item.startISO < start) start = item.startISO; if (item.endISO > end) end = item.endISO;
            }
            return { startISO: start, endISO: end };
        }
        function dateLabel(value) { return Number.isFinite(day(value)) ? new Date(day(value)).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : 'Dates missing'; }

        /** Confirmations are scoped to one live operation and resolve to Keep editing if dismissed or invalidated. */ // NEW
        function choose(state, title, message, choices) {
            state.cancelChoice?.();
            return new Promise(resolve => {
                const shade = node('div', 'trellis-scheduling-shade'), dialog = node('div', 'trellis-scheduling-choice');
                dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true'); dialog.setAttribute('aria-label', title);
                dialog.append(node('strong', '', title), node('div', 'trellis-scheduling-choice-message', message));
                const actions = node('div', 'trellis-scheduling-choice-actions'), previous = document.activeElement;
                const finish = value => { shade.remove(); state.cancelChoice = null; if (previous?.isConnected) previous.focus({ preventScroll: true }); resolve(current(state) ? value : 'keep'); };
                state.cancelChoice = () => finish('keep');
                for (const [value, label] of choices) actions.appendChild(button(label, () => finish(value), value === 'save' || value === 'confirm' ? 'add' : value === 'discard' ? 'close' : 'neutral'));
                dialog.appendChild(actions); shade.appendChild(dialog); state.host.appendChild(shade);
                shade.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); finish('keep'); } if (event.key === 'Tab') { const buttons = [...actions.querySelectorAll('button')], index = buttons.indexOf(document.activeElement); if (event.shiftKey && index === 0 || !event.shiftKey && index === buttons.length - 1) { event.preventDefault(); buttons[event.shiftKey ? buttons.length - 1 : 0].focus(); } } });
                actions.firstElementChild?.focus({ preventScroll: true });
            });
        }
        async function resolveDraft(state) {
            if (!current(state)) return false;
            if (state.loading) { operation++; state.loading = false; closeEditor(state); return true; }
            const editor = state.editor; if (!editor) return true;
            if (editor.bridge.busy?.()) return false; // CHANGE: native Save owns its transaction until it settles.
            if (editor.bridge.frozen()) { const choice = await choose(state, 'This draft is no longer editable', 'The existing recovery controls retain this draft. Discard this editor to continue scheduling?', [['keep', 'Keep editing'], ['discard', 'Discard and continue']]); if (choice === 'discard' && current(state)) { closeEditor(state); return true; } return false; } // CHANGE
            const dirty = editor.creating || JSON.stringify(editor.bridge.capture()) !== editor.baseline; // CHANGE: edits made after a saved planting's optional-default failure are still a new draft.
            if (!dirty) { closeEditor(state); return true; }
            const choice = await choose(state, 'Unsaved planting changes', 'Save this planting before continuing?', [['keep', 'Keep editing'], ['discard', 'Discard and continue'], ['save', 'Save and continue']]);
            if (!current(state) || state.editor !== editor) return false;
            if (choice === 'discard') { closeEditor(state); return true; }
            if (choice === 'save') { state.resolvingDraft = true; try { await editor.bridge.save(); return current(state) && !state.editor; } finally { state.resolvingDraft = false; } } // CHANGE: keep the interaction owner until a pending navigation or native history action can run.
            return false;
        }
        async function navigate(state, action) { if (!await resolveDraft(state) || !current(state)) return false; if (state.editing && !state.editor && !state.loading) leaveEditor(state, false); await action(); return true; } // CHANGE

        /** Release editing without removing the shared Occupancy surface or losing a queued action. */ // CHANGE
        function leaveEditor(state, restore) { // CHANGE
            if (!current(state)) return; const entry = state.entry; operation++; camera.cancel(); state.loading = false; closeEditor(state); state.editing = false; // CHANGE
            state.revealPending = false; state.revealing = false; state.preserveViewport = true; // CHANGE: returning to browsing must not override Save/Cancel's camera contract.
            if (restore && state.entryYear) state.year = state.entryYear; // CHANGE
            root.Trellis?.interactionModes?.release(MODE, state.ownerId, 'closed'); state.notice.textContent = ''; renderOccupancy(state); emitMode(); // CHANGE
            if (restore && entry) camera.move(entry); // CHANGE
        } // CHANGE

        /** Detach only this editor and preview owner. Saved plantings and earlier history entries are retained. */ // NEW
        function closeEditor(state) {
            const editor = state.editor; state.editor = null; state.preview = null; state.layout = null; state.acknowledgement = null;
            state.occupancy.remove(); state.host.appendChild(state.occupancy);
            editor?.cleanup?.(); editor?.bridge.root.remove(); editor?.bridge.timeline.remove();
            graph.__trellisPlantingSpacingEditor?.clear(state.ownerId); // CHANGE
            graph.__trellisPlantingGroup?.preview?.clear(state.ownerId);
            if (current(state)) { renderOccupancy(state); position(state); }
        }

        /** Full row context is visible while hovering, focusing, or selecting; actions never depend on hover alone. */ // NEW
        function renderOccupancy(state, reveal = false) { // CHANGE
            if (!current(state)) return;
            if (reveal && !state.editing) { state.preserveViewport = false; if (!state.manuallyMoved) state.revealPending = true; } // CHANGE: authored content can grow the card without changing selection.
            const focused = document.activeElement?.dataset?.schedulingFocus, scroll = state.rows?.scrollTop || 0;
            const timeline = state.editor?.bridge.timeline; timeline?.remove(); state.occupancy.replaceChildren();
            const head = node('div', 'trellis-scheduling-occupancy-head'), year = node('div', 'trellis-scheduling-year'); state.occupancy.dataset.occupancyNavigator = '1'; // CHANGE
            root.TrellisQuickstartCatalog?.bindSurface(state.occupancy, 'succession', { objectId: state.target.id }); // CHANGE
            head.append(node('strong', '', state.context.scope === 'bed' ? 'Occupancy' : 'Occupancy · planting cluster'));
            const changeYear = delta => navigate(state, () => { state.year += delta; renderOccupancy(state); }); // CHANGE: browsing years does not move the camera.
            const input = node('input'); input.type = 'number'; input.min = '1900'; input.max = '3000'; input.value = state.year; input.setAttribute('aria-label', 'Scheduling season year');
            input.addEventListener('change', () => { const value = Number(input.value); if (Number.isInteger(value) && value >= 1900 && value <= 3000) void navigate(state, () => { state.year = value; renderOccupancy(state); }).then(changed => { if (!changed && current(state)) input.value = state.year; }).catch(report); else input.value = state.year; }); // CHANGE: year browsing never moves the camera.
            year.append(button('‹', () => changeYear(-1), 'neutral', 'Previous season'), input, button('›', () => changeYear(1), 'neutral', 'Next season')); head.appendChild(year); state.occupancy.appendChild(head);
            const bounds = axisBounds(state), start = day(bounds.startISO), span = Math.max(86400000, day(bounds.endISO) - start);
            const percent = value => Math.max(0, Math.min(100, (day(value) - start) / span * 100));
            const axis = node('div', 'trellis-scheduling-row trellis-scheduling-axis'); axis.dataset.occupancyNavigatorAxis = '1'; axis.append(node('span', '', 'Planting')); // CHANGE
            const ticks = node('div', 'trellis-scheduling-ticks');
            for (const date = new Date(start); date.getTime() <= day(bounds.endISO); date.setUTCMonth(date.getUTCMonth() + 2)) { const tick = node('span', '', date.toLocaleDateString(undefined, { month: 'short', ...(date.getUTCMonth() === 0 ? { year: '2-digit' } : {}), timeZone: 'UTC' })), offset = percent(iso(date)); tick.style.left = offset + '%'; tick.style.transform = offset < 5 ? 'none' : offset > 95 ? 'translateX(-100%)' : 'translateX(-50%)'; ticks.appendChild(tick); } // CHANGE: endpoint labels stay inside the shared plot.
            const today = new Date(), todayISO = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`; // CHANGE
            state.todayPercent = day(todayISO) >= start && day(todayISO) <= day(bounds.endISO) ? percent(todayISO) : null; // CHANGE: one marker covers the shared plotting viewport, including the editable track.
            state.axisTicks = ticks; // CHANGE
            axis.appendChild(ticks); state.occupancy.appendChild(axis); // CHANGE
            const rows = state.rows = node('div', 'trellis-scheduling-rows');
            const items = state.context.items.filter(item => !state.preview?.cellId || item.cellId !== state.preview.cellId).slice();
            if (state.preview) items.push({ ...state.preview, cellId: state.preview.cellId || '__scheduler_draft', draft: true });
            items.sort((a, b) => String(a.startISO || '').localeCompare(String(b.startISO || '')) || String(a.cellId).localeCompare(String(b.cellId)));
            for (const item of items) {
                const dated = Number.isFinite(day(item.startISO)) && Number.isFinite(day(item.endISO));
                if (dated && (item.endISO < bounds.startISO || item.startISO > bounds.endISO)) continue;
                const row = node('div', 'trellis-scheduling-row'); row.dataset.plantingId = item.cellId;
                row.dataset.occupancyNavigatorRow = item.cellId; row.dataset.schedulingFocus = item.cellId + ':row'; row.tabIndex = 0; // CHANGE: keyboard focus reveals the same controls as pointer hover.
                row.setAttribute('role', 'group'); row.setAttribute('aria-label', item.label || item.cropName || 'Planting'); root.TrellisQuickstartCatalog?.bindControls({ 'succession-edit': row }); // CHANGE
                if (item.cellId === state.selectedId || item.draft) row.classList.add('selected');
                const select = () => !row.isConnected || item.draft || item.cellId === state.selectedId ? undefined : navigate(state, () => selectPlanting(state, item.cellId)); // CHANGE: selecting the active preview is not a draft handoff.
                const label = node('div', 'trellis-scheduling-label'), crop = button(item.cropName || item.label || 'Planting', select, 'neutral'); // CHANGE
                crop.dataset.schedulingFocus = item.cellId + ':select'; label.appendChild(crop);
                row.addEventListener('keydown', event => { if (event.target === row && ['Enter', ' '].includes(event.key)) { event.preventDefault(); crop.click(); } }); row.addEventListener('click', event => { if (!event.target.closest('button,input,select')) crop.click(); }); // CHANGE: preserve row selection without nesting interactive buttons.
                if (item.varietyName) label.appendChild(node('span', 'trellis-scheduling-secondary', item.varietyName));
                if (dated && (item.startISO < bounds.startISO || item.endISO > bounds.endISO)) label.appendChild(node('span', 'trellis-scheduling-secondary', `${dateLabel(item.startISO)} – ${dateLabel(item.endISO)}`)); // CHANGE: clipped perennials retain their true lifespan dates.
                const track = node('div', 'trellis-scheduling-track'), bar = button('', select, 'neutral', `${item.label || item.cropName}: ${dateLabel(item.startISO)} to ${dateLabel(item.endISO)}`); track.dataset.occupancyNavigatorTrack = item.cellId; track.dataset.startPercent = dated ? percent(item.startISO) : 0; track.dataset.endPercent = dated ? percent(item.endISO) : 100; // CHANGE
                bar.classList.add('trellis-scheduling-bar'); if (item.draft) bar.classList.add('draft'); // CHANGE: preserve button semantics.
                if (dated) { bar.style.left = percent(item.startISO) + '%'; bar.style.width = Math.max(0, percent(item.endISO) - percent(item.startISO)) + '%'; } else { bar.style.left = '0'; bar.style.width = '100%'; bar.classList.add('undated'); bar.textContent = 'Dates missing'; } // CHANGE: hit targets spread independently; short bars retain their exact represented duration.
                track.appendChild(bar);
                if (state.preview && !item.draft && overlap(item, state.preview)) {
                    const begin = item.startISO > state.preview.startISO ? item.startISO : state.preview.startISO, end = item.endISO < state.preview.endISO ? item.endISO : state.preview.endISO;
                    const marker = node('span', 'trellis-scheduling-overlap'); marker.style.left = percent(begin) + '%'; marker.style.width = Math.max(.5, percent(end) - percent(begin)) + '%'; marker.setAttribute('aria-hidden', 'true'); track.appendChild(marker);
                    const relationship = state.preview.relationships?.get(String(item.plantId)), rating = relationship?.rating == null || relationship?.known === false || !String(relationship.rating).trim() ? NaN : Number(relationship.rating), relation = Number.isFinite(rating) ? rating < 0 ? 'Incompatible' : rating > 0 ? 'Companion' : 'Neutral' : 'Unknown compatibility'; // CHANGE
                    const description = `${relation} · ${Math.round((day(end) - day(begin)) / 86400000)} days overlap · ${dateLabel(begin)} to ${dateLabel(end)}`;
                    label.appendChild(node('span', 'trellis-scheduling-overlap-label', description)); bar.setAttribute('aria-label', `${item.label || item.cropName}: ${description}`); bar.title = description;
                }
                if (!item.draft) {
                    const actions = node('div', 'trellis-scheduling-row-actions');
                    for (const [action, text, name] of [['before', '+', 'Add turnover before'], ['edit', '✎', 'Edit planting'], ['companion', '+', 'Add companion'], ['after', '+', 'Add turnover after']]) {
                        const value = button(text, () => edit(state, action, item.cellId), action === 'edit' ? 'open' : 'add', name + ' ' + (item.cropName || item.label));
                        value.dataset.schedulingAction = action; value.dataset.schedulingFocus = item.cellId + ':' + action; value.title = name;
                        const access = schedulingAccess(model.getCell(item.cellId)); value.disabled = !access.allowed; if (!access.allowed) value.title = access.reason; // CHANGE
                        if (access.allowed && (action === 'before' && !Number.isFinite(day(item.startISO)) || action === 'after' && !Number.isFinite(day(item.endISO)) || action === 'companion' && !dated)) { value.disabled = true; value.title = 'Set the source occupancy dates first.'; } // CHANGE
                        actions.appendChild(value);
                    }
                    track.appendChild(actions);
                }
                row.append(label, track);
                if (item.draft && timeline && timeline.style.display !== 'none') { track.replaceChildren(timeline); track.classList.add('trellis-scheduling-expanded'); } // CHANGE: the real scheduler replaces this crop's track; perennials/invalid models retain their occupancy fallback.
                rows.appendChild(row);
            }
            if (!rows.children.length) { const empty = node('div', 'trellis-scheduling-empty'), add = button('Schedule Planting', () => edit(state, 'new'), 'add'), access = schedulingAccess(state.context.bed || state.target, !!state.context.bed); add.disabled = !access.allowed; add.title = access.reason; empty.append(node('div', '', 'No plantings in this season'), add); rows.appendChild(empty); } // CHANGE: this is the only generic scheduling entry point.
            state.occupancy.appendChild(rows); rows.scrollTop = scroll;
            const active = rows.querySelector('[data-planting-id].selected'); if (state.editor && active) { const box = active.getBoundingClientRect(), viewport = rows.getBoundingClientRect(); if (box.bottom > viewport.bottom) rows.scrollTop += box.bottom - viewport.bottom; } // CHANGE: expanded milestones remain reachable without scrolling the canvas.
            state.occupancy.appendChild(state.notice); // CHANGE: status/errors stay inside the overlay instead of a viewport strip.
            if (state.todayPercent != null) { state.today = node('div', 'trellis-scheduling-today'); state.today.dataset.occupancyToday = '1'; state.today.appendChild(node('span', '', 'Today')); state.occupancy.appendChild(state.today); } else state.today = null; // CHANGE
            if (focused) [...state.occupancy.querySelectorAll('[data-scheduling-focus]')].find(value => value.dataset.schedulingFocus === focused)?.focus({ preventScroll: true });
            position(state); schedulePosition(); // CHANGE: selection listeners may mount the planting panel after this renderer.
        }
        function selectPlanting(state, id) {
            const cell = model.getCell(id); if (!cell) return;
            if (!state.editing) { state.manuallyMoved = false; state.preserveViewport = false; state.revealPending = true; } // CHANGE
            state.selectedId = id; state.selecting = true; try { graph.setSelectionCell(cell); } finally { state.selecting = false; }
            const quickstart = graph.__trellisQuickstart; quickstart?.recordPlantingAction?.('occupancy-select', quickstart.capture?.(), { plantingId: id }); // CHANGE: preserve native Occupancy guide evidence.
            renderOccupancy(state);
        }

        /** Convert the floating dashboard's visible bottom edge into graph viewport coordinates. */ // CHANGE
        function editorTop(state) { // CHANGE
            const panel = document.querySelector('.trellis-garden-dashboard-toolbar-panel'); // CHANGE
            if (panel !== state.toolbar) { // CHANGE: the dashboard may mount after the graph controller or replace its panel.
                if (state.toolbar) state.resizeObserver?.unobserve(state.toolbar); // CHANGE
                state.toolbar = panel; // CHANGE
                if (panel) state.resizeObserver?.observe(panel); // CHANGE
            } // CHANGE
            const toolbar = panel?.getBoundingClientRect(); // CHANGE
            if (!toolbar?.height) return MARGIN; // CHANGE
            const viewport = graph.container.getBoundingClientRect(); // CHANGE
            if (toolbar.bottom <= viewport.top || toolbar.top >= viewport.bottom) return MARGIN; // CHANGE
            return Math.max(MARGIN, Math.ceil(toolbar.bottom - viewport.top) + 8); // CHANGE
        } // CHANGE

        /** Measure native shapes/labels and the selected planting panel in one viewport coordinate frame. */ // CHANGE
        function clearanceBounds(state) { // CHANGE
            const container = graph.container, viewport = container.getBoundingClientRect(), scale = graph.view.scale, box = state.context.bounds; // CHANGE
            const origin = viewport.top + container.clientTop, fallback = (box.y + graph.view.translate.y) * scale - container.scrollTop; // CHANGE
            let top = Infinity, bottom = -Infinity; // CHANGE
            const include = element => { // CHANGE
                if (!element?.isConnected) return; // CHANGE
                const rect = element.getBoundingClientRect(), style = window.getComputedStyle(element); // CHANGE
                if (!rect.height || style.display === 'none' || style.visibility === 'hidden') return; // CHANGE
                top = Math.min(top, rect.top - origin); bottom = Math.max(bottom, rect.bottom - origin); // CHANGE
            }; // CHANGE
            for (const cell of state.context.bed ? [state.context.bed] : state.context.cells) { // CHANGE
                const view = graph.view.getState(cell); include(view?.shape?.node); // CHANGE
                const label = view?.text?.boundingBox; // CHANGE: HTML label nodes may be full-size positioning wrappers; mxGraph owns the painted label bounds.
                const labelStyle = view?.text?.node?.isConnected ? window.getComputedStyle(view.text.node) : null; // CHANGE
                if (label?.height && labelStyle && labelStyle.display !== 'none' && labelStyle.visibility !== 'hidden') { // CHANGE
                    top = Math.min(top, label.y - container.scrollTop + (graph.panDy || 0)); bottom = Math.max(bottom, label.y + label.height - container.scrollTop + (graph.panDy || 0)); // CHANGE
                } // CHANGE
            } // CHANGE
            const nativeTop = Number.isFinite(top) ? top : fallback, nativeBottom = Number.isFinite(bottom) ? bottom : fallback + box.height * scale; // CHANGE
            const panels = new Set(); // CHANGE
            for (const entry of graph.__trellisPlantingGroup?.overlay?.registry?.values() || []) { // CHANGE
                if (!state.context.cells.some(cell => cellId(cell) === String(entry.sourceId)) || !entry.panel?.isConnected) continue; // CHANGE
                panels.add(entry.panel); include(entry.panel); // CHANGE
            } // CHANGE
            for (const panel of state.observedPanels || []) if (!panels.has(panel)) state.resizeObserver?.unobserve(panel); // CHANGE
            for (const panel of panels) if (!state.observedPanels?.has(panel)) state.resizeObserver?.observe(panel); // CHANGE
            state.observedPanels = panels; // CHANGE
            return { top: Number.isFinite(top) ? top : fallback, nativeTop, nativeBottom }; // CHANGE
        } // CHANGE

        /** Reveal on layout requests; graph navigation itself never requests a corrective pan. */ // CHANGE
        function revealOccupancy(state) { // CHANGE
            if (state.revealing) return; // CHANGE: navigator refreshes during animation must not repeatedly restart the same pan.
            state.revealPending = false; // CHANGE
            if (state.editing || state.manuallyMoved) return; // CHANGE
            const delta = Math.max(0, editorTop(state) - parseFloat(state.occupancy.style.top)); // CHANGE
            if (delta < 1) return; // CHANGE
            const initial = captureViewport(graph); // CHANGE
            state.revealing = true; // CHANGE
            camera.move({ ...initial, y: initial.y + delta / initial.scale }, () => { state.revealing = false; if (current(state)) { position(state); if (state.revealPending) schedulePosition(); } }); // CHANGE
        } // CHANGE

        /** Browsing follows the bed. Editing keeps both headers visible during graph navigation. */ // CHANGE
        function position(state) {
            if (!current(state)) return;
            const container = graph.container, width = container.clientWidth || window.innerWidth, height = container.clientHeight || window.innerHeight;
            state.host.style.left = container.scrollLeft + 'px'; state.host.style.top = container.scrollTop + 'px'; state.host.style.width = width + 'px'; state.host.style.height = height + 'px';
            const box = state.context.bounds, scale = graph.view.scale, x = (box.x + graph.view.translate.x) * scale - container.scrollLeft; // CHANGE
            const stacked = state.stacked = width < 2 * MIN_COLUMN + GAP + 2 * MARGIN; // CHANGE
            const panelWidth = columnWidth(width, stacked), beside = state.editing && !stacked; // CHANGE
            const top = state.editorTop = state.editing ? editorTop(state) : MARGIN; // CHANGE
            const availableHeight = height - top - MARGIN; // CHANGE
            const panelHeight = state.panelHeight = Math.max(130, Math.min(stacked ? availableHeight * .4 : availableHeight, 720)); // CHANGE
            const plotWidth = Math.min(MAX_OCCUPANCY, Math.max(160, width - 2 * MARGIN - (beside ? panelWidth + GAP : 0))); // CHANGE
            state.occupancy.style.width = plotWidth + 'px'; // CHANGE
            const rowLimit = Math.max(64, Math.min(260, availableHeight * (stacked ? .22 : .32))); // CHANGE
            state.rows.style.maxHeight = rowLimit + 'px'; // CHANGE
            positionPlot(state); // CHANGE: resolve scroll gutters and annotations before measuring the card.
            const occupancyHeight = state.occupancy.offsetHeight || 100;
            const clearance = clearanceBounds(state); // CHANGE
            state.fitBounds = { ...box, y: (clearance.nativeTop + container.scrollTop) / scale - graph.view.translate.y, height: (clearance.nativeBottom - clearance.nativeTop) / scale }; // CHANGE: fitting includes the rendered header and parent content offsets.
            state.occupancyReserve = occupancyHeight + Math.max(0, rowLimit - state.rows.offsetHeight); // CHANGE
            const center = x + box.width * scale / 2, leftSide = state.side === 'left'; // CHANGE
            const leftLimit = beside && leftSide ? MARGIN + panelWidth + GAP : 8; // CHANGE
            const rightLimit = width - plotWidth - (beside && !leftSide ? MARGIN + panelWidth + GAP : 8); // CHANGE
            const occupancyLeft = Math.max(leftLimit, Math.min(rightLimit, center - plotWidth / 2)); // CHANGE
            state.occupancy.style.left = occupancyLeft + 'px'; // CHANGE
            state.occupancy.style.top = Math.min(state.editing ? top : Infinity, clearance.top - occupancyHeight - GAP) + 'px'; // CHANGE: viewport clamping must never push Occupancy onto the bed or planting panel.
            if (state.editor?.column) {
                const column = state.editor.column; column.style.width = panelWidth + 'px'; column.style.height = panelHeight + 'px'; // CHANGE
                const besideLeft = Math.min(x, occupancyLeft) - panelWidth - GAP; // CHANGE
                const besideRight = Math.max(x + box.width * scale, occupancyLeft + plotWidth) + GAP; // CHANGE
                const preferred = stacked ? center - panelWidth / 2 : leftSide ? besideLeft : besideRight; // CHANGE
                column.style.left = Math.max(MARGIN, Math.min(width - MARGIN - panelWidth, preferred)) + 'px'; // CHANGE
                column.style.top = (stacked ? top + occupancyHeight + GAP : top) + 'px'; // CHANGE
            }
        }

        /** Use one plot coordinate system for action anchors and the single Today line. */ // CHANGE
        function positionPlot(state) { // CHANGE
            state.axisTicks.parentElement.style.paddingRight = Math.max(0, state.rows.offsetWidth - state.rows.clientWidth) + 'px'; // CHANGE: the shared scale reserves the same scrollbar gutter as its rows.
            state.editor?.bridge.layoutTimeline?.(); // CHANGE: native milestone collision offsets follow the shared plot after resize and browser zoom.
            for (const track of state.rows.querySelectorAll('.trellis-scheduling-track')) { // CHANGE
                for (const label of track.querySelectorAll('[data-scheduler-boundary-percent]')) { const width = track.clientWidth, textWidth = label.offsetWidth; if (width) { label.style.left = Math.max(0, Math.min(width - textWidth, width * Number(label.dataset.schedulerBoundaryPercent) / 100 - textWidth / 2)) + 'px'; label.style.transform = 'none'; } } // CHANGE
                const actions = track.querySelector('.trellis-scheduling-row-actions'); if (!actions) continue; const width = track.clientWidth || Math.max(128, (state.occupancy.offsetWidth || 680) - 128), size = Math.min(window.matchMedia?.('(pointer:coarse)').matches ? 44 : 26, (width - 12) / 4); // CHANGE
                const positions = layoutActions(Number(track.dataset.startPercent) / 100 * width, Number(track.dataset.endPercent) / 100 * width, width, size); [...actions.children].forEach((control, index) => { control.style.left = positions[index] + 'px'; control.style.width = size + 'px'; control.style.setProperty('min-width', size + 'px', 'important'); }); // CHANGE
            } // CHANGE
            if (!state.today) return; const panel = state.occupancy.getBoundingClientRect(), axis = state.axisTicks.getBoundingClientRect(), rows = state.rows.getBoundingClientRect(), width = state.axisTicks.clientWidth || Math.max(128, (state.occupancy.offsetWidth || 680) - 128); // CHANGE
            state.today.style.left = (axis.left - panel.left + width * state.todayPercent / 100) + 'px'; state.today.style.top = (axis.top - panel.top + 14) + 'px'; state.today.style.height = Math.max(20, rows.bottom - axis.top - 14) + 'px'; // CHANGE
            state.today.firstChild.style.transform = state.todayPercent < 8 ? 'none' : state.todayPercent > 92 ? 'translateX(-100%)' : 'translateX(-50%)'; // CHANGE
        } // CHANGE
        function fit(state) {
            if (!current(state)) return; position(state);
            state.revealing = false; state.revealPending = false; // CHANGE: the editing fit supersedes any browsing pan.
            const container = graph.container;
            const target = fitViewport(state.fitBounds, container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight, state.occupancyReserve, state.stacked, state.side, state.panelHeight, captureViewport(graph), state.editorTop); // CHANGE
            state.manuallyMoved = false; camera.move(target, () => { if (current(state)) { state.fitted = captureViewport(graph); position(state); } });
        }
        function schedulePosition() {
            if (!session || viewFrame != null) return;
            const request = callback => window.requestAnimationFrame ? window.requestAnimationFrame(callback) : window.setTimeout(callback, 16); // CHANGE
            viewFrame = request(() => { viewFrame = request(() => { // CHANGE: planting overlays finish their own coalesced layout before measurement.
                viewFrame = null; const state = session; if (!state) return; position(state); // CHANGE
                if (state.revealPending) revealOccupancy(state); // CHANGE
            }); }); // CHANGE
        }

        /** Preview input stays in model coordinates so native renderer redraws survive graph zoom and scrolling. */ // NEW
        function previewLayout(state, preview) {
            if (!current(state) || !preview) return;
            state.layout = preview;
            graph.__trellisPlantingSpacingEditor?.preview(preview, state.ownerId); // CHANGE: the existing renderer projects model coordinates and replaces the real shapes exactly once.
        }
        function incompatibilitySignature(state, items, relationships) {
            return JSON.stringify([state.preview?.plantId, state.preview?.startISO, state.preview?.endISO, items.filter(item => Number(relationships.get(String(item.plantId))?.rating) < 0).map(item => [String(item.cellId || item.groupId), item.startISO || item.bedEntryISO, item.endISO || item.harvestEndISO, Number(relationships.get(String(item.plantId))?.rating)]).sort((a, b) => a[0].localeCompare(b[0]))]);
        }

        /** Adapt native editor mounting without replacing its controls, task editors, popovers, or save transaction. */ // NEW
        function presentation(state, token, action) {
            let bridge = null;
            const valid = () => current(state) && token === operation;
            const value = {
                get mounted() { return valid() && !!state.editor; },
                occupancy: () => state.context,
                axisBounds: update => { if (update) { state.preview = { ...state.preview, ...update }; if (Number.isInteger(update.seasonYear)) state.year = update.seasonYear; } return axisBounds(state); }, // CHANGE: calculate the native timeline against the newest draft window.
                bind: config => { bridge = config; },
                present(editorRoot, _width, _height, _modal, _closable, cleanup) {
                    if (!valid()) { cleanup(); return false; }
                    const column = node('div', 'trellis-scheduling-column'); column.setAttribute('aria-label', 'Planting scheduler');
                    while (editorRoot.firstChild) column.appendChild(editorRoot.firstChild);
                    editorRoot.append(column, state.occupancy); editorRoot.classList.add('trellis-scheduling-editor-owner'); editorRoot.removeAttribute('style');
                    state.host.appendChild(editorRoot); column.setAttribute('inert', ''); bridge.timeline.setAttribute('inert', ''); state.editor = { bridge, column, cleanup, creating: action !== 'edit', committed: false }; // CHANGE: the inline loading Cancel remains usable during initialization.
                    const reset = button('⛶', () => fit(state), 'open', 'Reset scheduling view'); reset.title = 'Fit the bed and scheduling overlays'; reset.classList.add('trellis-scheduling-side'); column.querySelector('.usl-scheduler-header')?.appendChild(reset); // CHANGE
                    const side = button(state.side === 'left' ? '→' : '←', () => { state.side = state.side === 'left' ? 'right' : 'left'; side.textContent = state.side === 'left' ? '→' : '←'; position(state); fit(state); }, 'open', 'Move scheduler to the other side'); side.classList.add('trellis-scheduling-side'); column.querySelector('.usl-scheduler-header')?.appendChild(side);
                    state.editor.baseline = JSON.stringify(bridge.capture()); renderOccupancy(state); position(state); return true;
                },
                publish(preview) {
                    if (!valid()) return;
                    const previousYear = state.year; state.preview = preview; if (Number.isInteger(preview.seasonYear)) state.year = preview.seasonYear;
                    renderOccupancy(state); if (previousYear !== state.year && value.mounted) position(state);
                },
                previewLayout: preview => { if (valid()) previewLayout(state, preview); },
                saved: target => { if (valid() && state.editor) { state.editor.committed = true; state.editor.creating = false; state.editor.baseline = JSON.stringify(state.editor.bridge.capture()); state.selectedId = cellId(target); state.context = contextFor(state.target); } }, // CHANGE: a retained defaults retry has a committed planting and a fresh draft baseline.
                close: reason => { if (valid()) { if (state.resolvingDraft) closeEditor(state); else leaveEditor(state, reason !== 'save'); } }, // CHANGE: Save retains the camera; Cancel restores the per-editor entry view.
                freeze: () => { if (valid() && state.editor) { state.editor.column.setAttribute('inert', ''); graph.__trellisPlantingSpacingEditor?.clear(state.ownerId); state.notice.textContent = 'Editing access changed. Your draft is retained by the recovery controls.'; } }, // CHANGE
                async confirmOverlap(items, relationships, isCurrent) {
                    if (state.preview) { state.preview.relationships = relationships; renderOccupancy(state); } // CHANGE: the confirmation and row badges use the same freshly loaded relationships.
                    const signature = incompatibilitySignature(state, items, relationships);
                    const names = items.filter(item => Number(relationships.get(String(item.plantId))?.rating) < 0).map(item => item.cropName || item.label || 'Planting').join(', ');
                    const result = await choose(state, 'Save with incompatible overlap?', `${state.preview?.label || 'This planting'} overlaps ${names}. The overlap is marked in Occupancy. Save this planting with the overlap?`, [['keep', 'Keep editing'], ['confirm', 'Save with overlap']]);
                    if (result !== 'confirm' || !valid() || !isCurrent()) return false;
                    state.acknowledgement = signature; return true;
                },
                overlapIsCurrent: (items, relationships) => valid() && state.acknowledgement === incompatibilitySignature(state, items, relationships)
            };
            return value;
        }
        /** Every crop action resolves the old draft before acquiring the next editing owner. */ // CHANGE
        async function edit(state, action, id, recoveryIsCurrent = () => true) { // CHANGE
            return navigate(state, async () => { // CHANGE
                if (!state.editing && graph.__trellisSharing?.transitionEditor && await graph.__trellisSharing.transitionEditor(() => true) === false) return; // CHANGE
                if (!current(state) || !recoveryIsCurrent()) return; // CHANGE
                const source = model.getCell(id) || model.getCell(state.selectedId) || state.context.cells[0]; // CHANGE
                if (id && !model.getCell(id)) throw new Error('This planting is no longer available.'); // CHANGE
                const newBedTarget = action === 'new' && state.context.bed; // NEW
                const access = schedulingAccess(newBedTarget || source, !!newBedTarget); if (!access.allowed) throw new Error(access.reason); // CHANGE
                state.entry = captureViewport(graph); state.entryYear = state.year; state.editing = true; // CHANGE
                if (action !== 'new' && source) { state.selectedId = cellId(source); state.selecting = true; try { graph.setSelectionCell(source); } finally { state.selecting = false; } } // CHANGE: the editor and graph selection refer to the same crop.
                const modes = root.Trellis?.interactionModes, hooks = { beforeClose: () => resolveDraft(state), close: () => { if (current(state) && state.editing) leaveEditor(state, true); } }; // CHANGE
                if (modes && !await (modes.requestAsync ? modes.requestAsync(MODE, state.ownerId, hooks) : modes.request(MODE, state.ownerId, hooks))) { state.editing = false; return; } // CHANGE
                if (!current(state) || model.getCell(state.target.id) !== state.target || !recoveryIsCurrent()) { modes?.release(MODE, state.ownerId, 'retired'); return; } // CHANGE
                const token = ++operation; state.loading = true; state.notice.setAttribute('role', 'status'); state.notice.replaceChildren(node('span', '', 'Loading scheduler… '), button('Cancel', () => leaveEditor(state, true), 'close', 'Cancel scheduler loading')); emitMode(); fit(state); // CHANGE
                const reference = state.context.items.find(item => item.cellId === cellId(source)), boundary = action === 'before' ? reference?.startISO : action === 'after' ? reference?.endISO : null; // CHANGE
                const host = presentation(state, token, action), options = { presentation: host, year: Number.isFinite(day(boundary)) ? Number(boundary.slice(0, 4)) : action === 'edit' ? Number(source?.getAttribute?.('season_start_year')) || state.year : state.year, recoveryIsCurrent: () => current(state) && operation === token && recoveryIsCurrent() }; // CHANGE
                try { // CHANGE
                    if (action === 'edit') await api().openScheduleDialog(ui, source, options); // CHANGE
                    else if (action === 'new' && state.context.bed) await api().openBedScheduleDialog(ui, state.context.bed, options); // CHANGE
                    else { if (!source) throw new Error('A bed or existing planting footprint is required.'); await api().openDerivedScheduleDialog(ui, source, { ...options, mode: action === 'companion' ? 'companion' : action === 'new' ? 'planting' : 'turnover', direction: action === 'before' ? 'before' : 'after' }); } // CHANGE
                    if (current(state) && operation === token) { state.loading = false; if (state.editor) { state.editor.column.removeAttribute('inert'); state.editor.bridge.timeline.removeAttribute('inert'); state.editor.baseline = JSON.stringify(state.editor.bridge.capture()); } state.notice.textContent = ''; position(state); } // CHANGE
                } catch (error) { if (current(state) && operation === token) { leaveEditor(state, false); report(error); } } // CHANGE
            }); // CHANGE
        } // CHANGE

        /** Browsing and editing keep the same DOM surface and seasonal context. */ // CHANGE
        function contextKey(context) { return context.bed ? 'bed:' + cellId(context.bed) : 'cluster:' + context.cells.map(cellId).sort().join(','); } // CHANGE
        function show(target, options = {}) { // CHANGE
            if (disposed) return null; if (editing()) return session; // CHANGE
            const otherMode = root.Trellis?.interactionModes?.getActive?.()?.mode; let context; // CHANGE
            try { if (!target || otherMode && otherMode !== MODE) throw new Error('No browsable selection'); context = contextFor(target); } catch (_) { if (session) finish(session, false); return null; } // CHANGE
            if (session && !current(session)) finish(session, false); // CHANGE
            if (session) { // CHANGE
                const state = session; // CHANGE
                if (contextKey(context) !== contextKey(state.context) || context.selectedId !== state.selectedId) { state.manuallyMoved = false; state.preserveViewport = false; } // CHANGE
                if (!state.manuallyMoved && !state.preserveViewport && !state.revealing) state.revealPending = true; // CHANGE
                if (contextKey(context) === contextKey(state.context)) { state.context = context; state.target = context.target; state.selectedId = context.selectedId; if (options.year) state.year = Number(options.year); renderOccupancy(state); } else switchTarget(state, context, options); // CHANGE
                return state; // CHANGE
            } // CHANGE
            const state = { target: context.target, context, selectedId: context.selectedId, year: Number(options.year || target?.getAttribute?.('season_start_year')) || root.TrellisPreferences?.gardenView(ui)?.getYear?.(context.bed || context.target) || new Date().getFullYear(), side: 'left', ownerId: 'canvas-scheduler:' + cellId(context.target), page: page(), modelRoot: model.getRoot(), closed: false, editor: null, editing: false, revealPending: true }; // CHANGE
            session = state; buildSurface(state); renderOccupancy(state); return state; // CHANGE
        } // CHANGE
        function open(target, options = {}) { // CHANGE
            if (opening) return opening.then(() => openWorkspace(target, options)); // CHANGE
            opening = openWorkspace(target, options).finally(() => { opening = null; }); return opening; // CHANGE
        } // CHANGE
        async function openWorkspace(target, options = {}) { // CHANGE
            if (disposed) throw new Error('The canvas scheduler has been disposed.'); // CHANGE
            if (options.recoveryIsCurrent && !options.recoveryIsCurrent()) return null; // CHANGE
            const context = contextFor(target || graph.getSelectionCell()); // CHANGE
            if (session && options.recoveryIsCurrent && session.editor?.bridge.frozen()) leaveEditor(session, false); // CHANGE
            if (session && !await navigate(session, () => switchTarget(session, context, options))) return session; // CHANGE
            const state = session || show(target || graph.getSelectionCell(), options); if (!state) return null; // CHANGE
            await edit(state, options.action || 'new', cellId(target), options.recoveryIsCurrent); return current(state) ? state : null; // CHANGE
        } // CHANGE
        function switchTarget(state, context, options = {}) { state.target = context.target; state.context = context; state.selectedId = context.selectedId; state.year = Number(options.year || context.target?.getAttribute?.('season_start_year')) || state.year; renderOccupancy(state); } // CHANGE
        function buildSurface(state) {
            state.host = node('div', 'trellis-scheduling-canvas trellis-surfaces'); state.host.dataset.trellisSurface = 'overlay'; // CHANGE: an overlay must leave the real graph visible beneath it.
            const style = node('style'); style.textContent = styles(); state.host.appendChild(style);
            state.occupancy = node('div', 'trellis-scheduling-occupancy'); state.occupancy.setAttribute('aria-label', 'Planting occupancy'); state.host.appendChild(state.occupancy);
            state.notice = node('div', 'trellis-scheduling-notice'); state.notice.setAttribute('role', 'status'); state.notice.setAttribute('aria-live', 'polite'); state.notice.textContent = state.context.bed ? '' : 'No bed conditions recorded. Using this planting cluster; bed capacity is unavailable.'; // CHANGE
            for (const name of ['pointerdown', 'mousedown', 'dblclick']) state.host.addEventListener(name, event => { if (event.target.closest('button,input,select,textarea,.trellis-scheduling-column,.trellis-scheduling-occupancy,.trellis-scheduling-choice')) event.stopPropagation(); });
            graph.container.appendChild(state.host);
            if (window.ResizeObserver) { // CHANGE
                state.resizeObserver = new window.ResizeObserver(entries => { // CHANGE
                    if (!current(state)) return; // CHANGE
                    if (!state.editing && !state.manuallyMoved && !state.preserveViewport && !state.revealing && entries.some(entry => state.observedPanels?.has(entry.target))) state.revealPending = true; // CHANGE
                    if (state.editing && entries.some(entry => entry.target === state.toolbar) && state.editorTop !== editorTop(state)) resizeWorkspace(); // CHANGE
                    else schedulePosition(); // CHANGE
                }); // CHANGE
                state.resizeObserver.observe(state.occupancy); state.resizeObserver.observe(graph.container); // CHANGE
            } // CHANGE
            if (window.MutationObserver) { // CHANGE
                const isPanel = node => node.nodeType === 1 && (node.matches('.manual-link-task-schedule-overlay') || node.querySelector('.manual-link-task-schedule-overlay')); // CHANGE
                state.panelObserver = new window.MutationObserver(records => { // CHANGE: observe only planting changes, excluding our own layout writes.
                    if (records.some(record => record.target.closest?.('.manual-link-task-schedule-overlay') || [...record.addedNodes, ...record.removedNodes].some(isPanel))) schedulePosition(); // CHANGE
                }); // CHANGE
                state.panelObserver.observe(graph.container, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] }); // CHANGE
            } // CHANGE
        }
        function finish(state, restore) { // CHANGE
            if (session !== state) return; const entry = state.entry, canRestore = restore && state.editing && model.getRoot() === state.modelRoot && page() === state.page; // CHANGE
            operation++; state.cancelChoice?.(); state.closed = true; state.resizeObserver?.disconnect(); state.panelObserver?.disconnect(); closeEditor(state); state.editing = false; session = null; state.host.remove(); camera.cancel(); // CHANGE
            root.Trellis?.interactionModes?.release(MODE, state.ownerId, 'closed'); emitMode(); if (canRestore && entry) camera.move(entry); // CHANGE
        } // CHANGE
        async function history(state, direction, event) { // CHANGE: repeats must not resolve a draft or confirm a skip.
            if (event?.repeat || state.historyPending) return false; // NEW
            state.historyPending = true; // NEW
            let result = false; // NEW
            try { // NEW
                await navigate(state, async () => { // NEW
                    const token = operation, target = state.target; // NEW
                    result = await (nativeHistory[direction] ? nativeHistory[direction].call(ui.actions.get(direction), event) : ui.editor.undoManager?.[direction]?.(event)); // NEW
                    if (current(state) && token === operation && target === state.target && graph.model.contains(target)) { // NEW
                        state.context = contextFor(target); renderOccupancy(state); // NEW
                    } // NEW
                }); // NEW
                return result; // NEW
            } finally { state.historyPending = false; } // NEW
        } // NEW

        /** The mode disables authored geometry actions, while generated scheduler transactions keep their native permissions. */ // NEW
        for (const name of ['isCellMovable', 'isCellResizable', 'isCellRotatable', 'isCellEditable', 'isCellDeletable', 'isCellCloneable', 'isCellConnectable', 'isCellImportable', 'isCellBendable', 'isLabelMovable']) { // CHANGE: palette imports and edge/label handles follow the same geometry policy.
            const original = graph[name]; if (typeof original !== 'function') continue;
            const wrapper = function (cell) { // CHANGE
                if (editing() && !(name === 'isCellDeletable' && graph.__trellisPlantingGroup?.isRemovingLayoutChild?.(cell))) return false; // CHANGE
                return original.apply(this, arguments); // CHANGE: preserve permissions and collaboration locks during layout replacement.
            }; // CHANGE
            graph[name] = wrapper; removers.push(() => { if (graph[name] === wrapper) graph[name] = original; }); // CHANGE
        }
        for (const name of ['undo', 'redo', 'delete', 'deleteAll', 'deleteLabels', 'cut', 'paste', 'pasteHere', 'pasteSize', 'pasteData', 'duplicate', 'group', 'ungroup', 'autosize', 'lockUnlock', 'bringForward', 'sendBackward', 'toFront', 'toBack', 'turn', 'flipH', 'flipV', 'alignLeft', 'alignCenter', 'alignRight', 'alignTop', 'alignMiddle', 'alignBottom', 'distributeHorizontal', 'distributeVertical']) { // CHANGE: native canvas actions cannot bypass the mode's geometry restrictions.
            const action = ui.actions?.get(name), original = action?.funct; if (!original) continue;
            const wrapper = function (event) { if (!editing()) return original.apply(this, arguments); if (name === 'undo' || name === 'redo') return history(session, name, event); }; // CHANGE
            action.funct = wrapper; removers.push(() => { if (action.funct === wrapper) action.funct = original; });
        }
        listen(graph.getSelectionModel(), 'change', () => {
            const state = session; if (!state || state.selecting || state.editor?.bridge.busy?.()) return; if (!state.editing) { show(graph.getSelectionCell()); return; } // CHANGE // CHANGE: selection of a newly saved cluster member cannot trigger an unsaved-draft prompt inside Save.
            let context; try { context = contextFor(graph.getSelectionCell()); } catch (_) { return; }
            if (cellId(context.target) !== cellId(state.target)) void navigate(state, () => switchTarget(state, context)).then(() => { if (current(state) && cellId(state.target) !== cellId(context.target)) { state.selecting = true; try { graph.setSelectionCell(model.getCell(state.selectedId) || state.target); } finally { state.selecting = false; } } }).catch(report); // CHANGE: Keep editing restores the selection belonging to the retained workspace.
        });
        listen(model, 'change', () => {
            const state = session; if (!state) return;
            if (!current(state)) { finish(state, false); return; }
            if (model.getCell(state.target.id) !== state.target) { finish(state, true); return; }
            state.context = contextFor(state.target); if (!state.editor) renderOccupancy(state, true); else { renderOccupancy(state); state.editor.bridge.refresh(); } // CHANGE
        });
        for (const event of ['scale', 'translate', 'scaleAndTranslate']) listen(graph.view, event, schedulePosition);
        for (const event of ['pan', 'refresh', 'trellisOverlayVisibilityChanged']) listen(graph, event, schedulePosition); // CHANGE: transient native pan and restored panels also change their painted bounds.
        listen(graph.container, 'scroll', schedulePosition, true);
        const interrupt = event => { if (session && !event.target.closest('.trellis-scheduling-canvas')) { camera.cancel(); session.manuallyMoved = true; session.revealPending = false; session.revealing = false; } }; // CHANGE
        listen(graph.container, 'pointerdown', interrupt, true); listen(graph.container, 'wheel', interrupt, true);
        function resizeWorkspace() { // CHANGE
            if (!session) return; // CHANGE
            if (session.editing && !session.manuallyMoved) fit(session); else { // CHANGE
                if (!session.editing) { session.manuallyMoved = false; session.preserveViewport = false; session.revealPending = true; } // CHANGE
                position(session); schedulePosition(); // CHANGE
            } // CHANGE
        } // CHANGE
        listen(window, 'resize', resizeWorkspace, true); // CHANGE
        listen(window, 'trellisUsersSessionChanged', () => { if (session && current(session)) renderOccupancy(session); }, true); // CHANGE
        listen(ui.editor, 'pageSelected', () => { if (session && !current(session)) finish(session, false); });
        listen(ui.editor, 'fileLoaded', () => { if (session && !current(session)) finish(session, false); });
        function dispose() { if (disposed) return; if (session) finish(session, false); disposed = true; camera.cancel(); removers.splice(0).reverse().forEach(remove => remove()); if (viewFrame != null) { if (window.cancelAnimationFrame) window.cancelAnimationFrame(viewFrame); else window.clearTimeout(viewFrame); } }
        const destroy = graph.destroy; if (destroy) graph.destroy = function () { dispose(); return destroy.apply(this, arguments); };
        const controller = { open, show, close: () => session ? navigate(session, () => leaveEditor(session, true)) : Promise.resolve(), isActive: editing, getSession: () => session, dispose }; // CHANGE
        graph.__trellisSchedulingMode = controller; return controller;
    }

    /** All presentation styles are scoped and use the product's existing surface and button tokens. */ // NEW
    function styles() { return `
      .trellis-scheduling-canvas{position:absolute;z-index:10030;pointer-events:none;font:12px Arial,sans-serif;color:var(--trellis-surface-ink,#3d352c);overflow:hidden;background:transparent!important} /* CHANGE */
      .trellis-scheduling-occupancy,.trellis-scheduling-column{position:absolute;pointer-events:auto;background:var(--trellis-surface-base,#faf7f0);border:1px solid var(--trellis-surface-border,#dfd3c2);border-radius:6px;box-sizing:border-box;box-shadow:0 2px 8px #0002}
      .trellis-scheduling-occupancy{padding:9px;font:12px/1.35 Arial,sans-serif}.trellis-scheduling-occupancy-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:7px;gap:8px}.trellis-scheduling-year{display:flex;align-items:center;gap:4px}.trellis-scheduling-year input{width:65px;min-width:0;background:var(--trellis-control-background,#fff);color:inherit;border:1px solid var(--trellis-control-border,#a78a6f);border-radius:3px;padding:3px} /* CHANGE */
      .trellis-scheduling-year button{padding:2px 5px!important;min-width:22px!important}.trellis-scheduling-row{display:grid;grid-template-columns:100px minmax(0,1fr);gap:4px 8px;border-top:1px solid var(--trellis-surface-border,#dfd3c2);padding:5px 0;align-items:center}.trellis-scheduling-label{min-width:0;overflow-wrap:anywhere}.trellis-scheduling-label>button{display:block;border:0!important;box-shadow:none!important;background:transparent!important;color:inherit!important;font-weight:700!important;text-align:left!important;padding:0!important;min-height:20px!important}.trellis-scheduling-row.selected>.trellis-scheduling-label{color:var(--trellis-blue,#06f)}
      .trellis-scheduling-secondary{display:block;font-size:11px;color:var(--trellis-surface-muted,#746654)}.trellis-scheduling-axis{font-size:11px;color:var(--trellis-surface-muted,#746654);border-top:0}.trellis-scheduling-ticks{position:relative;height:16px}.trellis-scheduling-ticks>span{position:absolute;transform:translateX(-15%)}
      .trellis-scheduling-track{position:relative;height:54px;background:repeating-linear-gradient(to right,transparent 0,transparent calc(16.666% - 1px),var(--trellis-surface-border,#eee) calc(16.666% - 1px),var(--trellis-surface-border,#eee) 16.666%)}.trellis-scheduling-bar{position:absolute!important;top:3px!important;height:17px!important;min-height:17px!important;padding:0!important;background:var(--trellis-green-soft,#dcebd8)!important;border:1px solid var(--trellis-green,#7b9b71)!important;border-radius:3px!important;box-shadow:none!important;min-width:3px!important}.trellis-scheduling-bar.draft{background:var(--trellis-blue-soft,#edf4ff)!important;border:1px dashed var(--trellis-blue,#06f)!important}.trellis-scheduling-bar.undated{background:transparent!important;border-style:dashed!important;font-size:11px!important;color:var(--trellis-surface-muted,#746654)!important}
      .trellis-scheduling-overlap{position:absolute;top:4px;height:15px;pointer-events:none;background:repeating-linear-gradient(135deg,var(--trellis-warning,#aa762f) 0,var(--trellis-warning,#aa762f) 1px,var(--trellis-warning-soft,#fff0d0) 1px,var(--trellis-warning-soft,#fff0d0) 5px)}.trellis-scheduling-overlap-label{display:block;font-size:11px;color:var(--trellis-warning,#9d5a04)}.trellis-scheduling-row-actions{position:absolute;left:0;bottom:1px;display:flex;gap:4px;visibility:hidden}.trellis-scheduling-row:hover .trellis-scheduling-row-actions,.trellis-scheduling-row:focus-within .trellis-scheduling-row-actions,.trellis-scheduling-row.selected .trellis-scheduling-row-actions{visibility:visible}.trellis-scheduling-row-actions>button{font-size:12px!important;min-height:24px!important;min-width:26px!important;padding:2px 6px!important}
      .trellis-scheduling-rows{overflow:auto;scrollbar-gutter:stable}.trellis-scheduling-expanded{grid-column:2;min-width:0}.trellis-scheduling-expanded>.usl-scheduler-section{margin:0!important;border:0!important;box-shadow:none!important;background:transparent!important}.trellis-scheduling-expanded .usl-scheduler-section-heading{display:none!important}.trellis-scheduling-occupancy-note,.trellis-scheduling-empty{font-size:11px;padding-top:6px;color:var(--trellis-surface-muted,#746654)} /* CHANGE */
      .trellis-scheduling-editor-owner.usl-scheduler-dialog{position:absolute!important;inset:0!important;display:block!important;width:100%!important;height:100%!important;max-width:none!important;max-height:none!important;overflow:visible!important;pointer-events:none!important;background:transparent!important;border:0!important;box-shadow:none!important}.trellis-scheduling-column{display:flex;flex-direction:column;overflow:hidden}.trellis-scheduling-column .usl-scheduler-body{min-height:0;flex:1;overflow:auto}.trellis-scheduling-column .usl-scheduler-layout{display:block!important}.trellis-scheduling-column .usl-scheduler-main{display:block!important}.trellis-scheduling-column .usl-scheduler-summary{display:block!important}.trellis-scheduling-column [data-scheduler-summary-field]{min-width:0!important}.trellis-scheduling-column .usl-scheduler-row{display:flex!important;flex-wrap:wrap;gap:5px}.trellis-scheduling-column .usl-scheduler-row>label{width:100%!important}.trellis-scheduling-column .usl-scheduler-body>div{max-width:100%!important}.trellis-scheduling-column .usl-scheduler-section{min-width:0!important}.trellis-scheduling-side{margin-left:auto}.trellis-scheduling-column .usl-scheduler-header{display:flex;gap:6px;align-items:center}.trellis-scheduling-column .usl-scheduler-footer>div{flex-wrap:wrap!important;gap:6px!important}
      .trellis-scheduling-column{container-type:inline-size} /* CHANGE */
      .usl-scheduler-context{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(120px,100%),1fr));gap:8px 12px;align-items:start} /* CHANGE */
      .usl-scheduler-context [data-scheduler-summary-field="feasibility"]{grid-column:1/-1} /* CHANGE */
      .usl-scheduler-context [hidden]{display:none!important} /* CHANGE */
      .trellis-scheduling-editor-owner .usl-scheduler-timing-popover,.trellis-scheduling-editor-owner [data-scheduler-bed-popover],.trellis-scheduling-editor-owner [role=dialog]{pointer-events:auto!important}.trellis-scheduling-column .manual-link-spacing-overhang{white-space:normal!important} /* CHANGE: feedback is laid out inside Occupancy. */
      .trellis-scheduling-shade{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:#0004;z-index:30;pointer-events:auto;padding:20px}.trellis-scheduling-choice{background:var(--trellis-surface-base,#faf7f0);color:var(--trellis-surface-ink,#3d352c);border:1px solid var(--trellis-surface-border,#dfd3c2);border-radius:6px;padding:18px;max-width:420px;box-shadow:0 6px 24px #0003}.trellis-scheduling-choice-message{margin:12px 0;line-height:1.5;overflow-wrap:anywhere}.trellis-scheduling-choice-actions{display:flex;justify-content:flex-end;gap:7px;flex-wrap:wrap}
      .trellis-scheduling-track{height:34px}.trellis-scheduling-bar{top:50%!important;transform:translateY(-50%);height:22px!important} /* CHANGE */
      .trellis-scheduling-bar{min-width:0!important;border:0!important;box-shadow:inset 0 0 0 1px var(--trellis-green,#7b9b71)!important}.trellis-scheduling-bar.draft,.trellis-scheduling-bar.undated{box-shadow:none!important;outline:1px dashed var(--trellis-blue,#06f);outline-offset:-1px} /* CHANGE: outlines cannot enlarge a short occupancy interval. */
      .trellis-scheduling-row-actions{inset:0;pointer-events:none}.trellis-scheduling-row-actions>button{position:absolute;top:50%;transform:translateY(-50%);height:26px;padding:0!important;pointer-events:auto} /* CHANGE */
      .trellis-scheduling-row:focus-within .trellis-scheduling-row-actions,.trellis-scheduling-row:focus .trellis-scheduling-row-actions{visibility:visible} /* CHANGE */
      .trellis-scheduling-track.trellis-scheduling-expanded{height:auto;min-height:58px;background:none;grid-column:2}.trellis-scheduling-expanded .usl-scheduler-section-body{padding:0!important}.trellis-scheduling-expanded [data-scheduler-timeline]{padding:0!important;margin:0!important} /* CHANGE */
      .trellis-scheduling-occupancy{position:absolute}.trellis-scheduling-ticks{height:30px}.trellis-scheduling-ticks>span{bottom:0} /* CHANGE */
      .trellis-scheduling-occupancy>.trellis-scheduling-today{position:absolute;border-left:1px dashed var(--trellis-blue,#06f);pointer-events:none;z-index:3}.trellis-scheduling-today>span{position:absolute;top:-14px;white-space:nowrap;font-size:11px;line-height:14px;color:var(--trellis-blue,#06f);background:var(--trellis-surface-base,#faf7f0)} /* CHANGE */
      .trellis-scheduling-canvas .trellis-scheduling-notice{position:static;pointer-events:auto;font-size:11px;text-align:left;padding:5px 0 0;background:transparent}.trellis-scheduling-notice:empty{display:none}.trellis-scheduling-empty{text-align:center;padding:14px 0}.trellis-scheduling-empty>button{margin-top:8px} /* CHANGE */
      @media(pointer:coarse){.trellis-scheduling-row-actions>button{min-width:44px!important;min-height:44px!important}.trellis-scheduling-track{height:74px}.trellis-scheduling-row-actions{visibility:visible}}
    `; }
    root.TrellisSchedulerCanvas = { install, captureViewport, fitViewport, createCamera, layoutActions }; // NEW
})(typeof window !== 'undefined' ? window : globalThis);
