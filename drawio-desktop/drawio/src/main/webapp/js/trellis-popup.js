/** Bounded, non-modal popup presentation. Feature owners retain drafts and domain commands. */ // NEW
(function (root) { // NEW
    'use strict'; // NEW
    if (root.TrellisPopup) return; // NEW
    const opened = [], selectionGuards = new WeakMap(); // NEW
    const rectOf = value => typeof value === 'function' ? value() : value?.getBoundingClientRect?.(); // NEW
    /** Resolve the nearest usable content area; graph callers pass their visible canvas explicitly. */ // NEW
    function boundaryFor(anchor, fallback) { // NEW
        return anchor?.closest?.('.trellis-settings-body,.usl-scheduler-body,.yp-scroll-body,.trellis-account-panel,.trellis-library-detail,.trellis-identity-gate-body,.geDialog,.geTransDialog') || fallback || anchor?.ownerDocument?.documentElement; // NEW
    } // NEW
    /** All inputs and outputs use viewport CSS pixels, including anchors supplied by graph controllers. */ // NEW
    function place(anchor, bounds, size, placement = 'bottom-start') { // NEW
        const width = Math.min(size.width, bounds.right - bounds.left), height = Math.min(size.height, bounds.bottom - bounds.top); // NEW
        const below = Math.max(0, bounds.bottom - anchor.bottom - 6), above = Math.max(0, anchor.top - bounds.top - 6); // NEW
        let upward = placement.startsWith('top'); // NEW
        if ((upward ? above : below) < height && (upward ? below : above) > (upward ? above : below)) upward = !upward; // NEW
        const available = upward ? above : below, expanded = available < Math.min(height, 160); // NEW
        const maxHeight = Math.min(height, expanded ? bounds.bottom - bounds.top : available); // NEW
        const actualHeight = Math.min(height, maxHeight); // NEW
        const preferredLeft = placement.endsWith('center') ? (anchor.left + anchor.right - width) / 2 : placement.endsWith('end') ? anchor.right - width : anchor.left; // CHANGE: end alignment preserves right-aligned menu triggers.
        const left = Math.max(bounds.left, Math.min(preferredLeft, bounds.right - width)); // NEW
        const preferredTop = expanded ? anchor.top : upward ? anchor.top - actualHeight - 6 : anchor.bottom + 6; // NEW
        return { left, top: Math.max(bounds.top, Math.min(preferredTop, bounds.bottom - actualHeight)), width, maxHeight, upward, expanded }; // NEW
    } // NEW
    /** Prefer the rendered graph shape; fallback states already include graph zoom and translation. */ // NEW
    function graphAnchor(graph, cells) { // NEW
        const host = graph.container, h = host.getBoundingClientRect(); let result; // NEW
        for (const cell of cells) { // NEW
            const state = graph.view?.getState(cell); if (!state || graph.isCellVisible?.(cell) === false) continue; // NEW
            const shape = state.shape?.node?.getBoundingClientRect?.(); // NEW
            const r = shape?.width && shape?.height ? shape : { left: h.left + host.clientLeft + state.x - host.scrollLeft + (graph.panDx || 0), top: h.top + host.clientTop + state.y - host.scrollTop + (graph.panDy || 0), width: state.width, height: state.height }; // NEW
            const right = r.left + r.width, bottom = r.top + r.height; // NEW
            result = result ? { left: Math.min(result.left, r.left), top: Math.min(result.top, r.top), right: Math.max(result.right, right), bottom: Math.max(result.bottom, bottom) } : { left: r.left, top: r.top, right, bottom }; // NEW
        } // NEW
        return result; // NEW
    } // NEW
    /** Keep DOM ownership intact while promoting paint to the native top layer. */ // NEW
    function create({ element, owner = element.parentElement, anchor, boundary, placement = 'bottom-start', requestClose }) { // NEW
        const doc = element.ownerDocument, win = doc.defaultView || root; // NEW
        let active = false, disposed = false, frame = null, resize, mutations, closing = false; // NEW
        const original = { width: element.style.width, minWidth: parseFloat(element.style.minWidth) || 0, maxWidth: parseFloat(element.style.maxWidth), maxHeight: element.style.maxHeight, display: element.style.display }; // NEW
        element.setAttribute('popover', 'manual'); element.dataset.trellisPopup = ''; // NEW
        function isTop() { return opened.filter(entry => entry.document === doc).at(-1)?.element === element; } // NEW
        function contains(target) { // NEW
            const workflow = owner.closest?.('.geDialog,.geTransDialog,[role=dialog],.trellis-account-panel,.trellis-projects-root,.geDiagramContainer') || owner; // NEW: a field's companion belongs to its enclosing workflow rather than the field wrapper.
            return element.contains(target) || (typeof anchor !== 'function' && anchor?.contains?.(target)) || root.Trellis?.quickstart?.getCompanion?.(element)?.contains(target) || root.Trellis?.quickstart?.getCompanion?.(workflow)?.contains(target); // NEW
        } // NEW
        function hide() { // NEW
            if (!active) return; active = false; // NEW
            const index = opened.findIndex(entry => entry.element === element); if (index >= 0) opened.splice(index, 1); // NEW
            if (frame != null) (win.cancelAnimationFrame || win.clearTimeout).call(win, frame); frame = null; // NEW
            resize?.disconnect(); mutations?.disconnect(); // NEW
            doc.removeEventListener('scroll', moved, true); win.removeEventListener('resize', moved); // NEW
            doc.removeEventListener('mousedown', outside, true); doc.removeEventListener('pointerdown', outside, true); doc.removeEventListener('focusin', outside, true); doc.removeEventListener('keydown', keydown, true); // NEW
            if (element.hidePopover) { try { element.hidePopover(); } catch (_) { /* Already closed by its owner. */ } } // NEW
            element.hidden = true; element.style.display = 'none'; // NEW
        } // NEW
        function close(reason, event) { // NEW
            if (!active || closing) return; closing = true; // NEW
            try { return requestClose ? requestClose(reason, event) : hide(); } finally { closing = false; } // NEW
        } // NEW
        function reposition() { // NEW
            if (!active) return false; // NEW
            if (!owner?.isConnected || !element.isConnected) { close('owner-lost'); hide(); disposed = true; return false; } // NEW
            const boundaryNode = boundary || boundaryFor(typeof anchor === 'function' ? owner : anchor); // NEW
            const a = rectOf(anchor), b = boundaryNode === doc.documentElement ? { left: 0, top: 0, right: win.innerWidth, bottom: win.innerHeight, width: win.innerWidth, height: win.innerHeight } : rectOf(boundaryNode); // NEW
            if (!a || !b) { close('anchor-hidden'); return false; } // NEW
            // Layout-free hosts exercise lifecycle; native Chromium owns geometry verification. // NEW
            if (!b.width && !b.height && !win.ResizeObserver) return true; // NEW
            const bounds = { left: Math.max(0, b.left) + 8, top: Math.max(0, b.top) + 8, right: Math.min(win.innerWidth, b.right) - 8, bottom: Math.min(win.innerHeight, b.bottom) - 8 }; // NEW
            const hiddenOwner = owner.closest?.('[hidden]'); // NEW
            let visible = owner === boundary ? { ...bounds } : { left: 0, top: 0, right: win.innerWidth, bottom: win.innerHeight }; // NEW
            // A toolbar trigger may sit outside the popup's usable content boundary. // NEW
            for (let node = typeof anchor === 'function' ? owner : anchor.parentElement; node?.nodeType === 1; node = node.parentElement) { // NEW
                const style = win.getComputedStyle(node), r = node.getBoundingClientRect(); // NEW
                if (/auto|scroll|hidden|clip/.test(style.overflowX || style.overflow)) { visible.left = Math.max(visible.left, r.left); visible.right = Math.min(visible.right, r.right); } // NEW
                if (/auto|scroll|hidden|clip/.test(style.overflowY || style.overflow)) { visible.top = Math.max(visible.top, r.top); visible.bottom = Math.min(visible.bottom, r.bottom); } // NEW
            } // NEW
            if (hiddenOwner || bounds.right <= bounds.left || bounds.bottom <= bounds.top || a.right <= visible.left || a.left >= visible.right || a.bottom <= visible.top || a.top >= visible.bottom) { close('anchor-hidden'); return false; } // NEW
            element.style.maxWidth = Math.max(0, Math.min(bounds.right - bounds.left, Number.isFinite(original.maxWidth) ? original.maxWidth : Infinity)) + 'px'; // NEW
            element.style.width = original.width; element.style.left = '0px'; element.style.top = '0px'; element.style.maxHeight = Math.max(0, bounds.bottom - bounds.top) + 'px'; // NEW
            const measured = element.getBoundingClientRect(), cap = parseFloat(original.maxHeight); // NEW
            const size = { width: Math.max(measured.width, Math.min(original.minWidth, bounds.right - bounds.left)), height: Math.min(Math.max(measured.height, element.scrollHeight + element.offsetHeight - element.clientHeight), Number.isFinite(cap) ? cap : Infinity) }; // NEW
            const p = place(a, bounds, size, placement); // NEW
            for (const [key, value] of Object.entries({ left: p.left, top: p.top, width: p.width, maxHeight: p.maxHeight })) element.style[key] = value + 'px'; // NEW
            element.dataset.trellisPopupPlacement = p.expanded ? 'expanded' : p.upward ? 'top' : 'bottom'; // NEW
            return true; // NEW
        } // NEW
        function moved(event) { // NEW
            if (event?.type === 'scroll' && element.contains(event.target)) return; // NEW
            if (active && frame == null) frame = (win.requestAnimationFrame || (fn => win.setTimeout(fn, 0))).call(win, () => { frame = null; reposition(); }); // NEW
        } // NEW
        function outside(event) { if (active && isTop() && !contains(event.target)) close('outside', event); } // NEW
        function keydown(event) { // NEW
            if (!active || !isTop() || event.key !== 'Escape') return; // NEW
            event.preventDefault(); event.stopImmediatePropagation(); close('escape', event); // NEW
        } // NEW
        function open() { // NEW
            if (disposed || !owner?.isConnected) return false; // NEW
            if (active) return reposition(); // NEW
            element.hidden = false; element.style.display = original.display === 'none' ? '' : original.display; // NEW
            Object.assign(element.style, { position: 'fixed', inset: 'auto', margin: '0', transform: 'none', boxSizing: 'border-box', minWidth: '0', minHeight: '0', overflow: 'auto', pointerEvents: 'auto' }); // NEW
            element.showPopover?.(); active = true; opened.push({ element, document: doc }); // NEW
            doc.addEventListener('scroll', moved, true); win.addEventListener('resize', moved); // NEW
            doc.addEventListener('mousedown', outside, true); doc.addEventListener('pointerdown', outside, true); doc.addEventListener('focusin', outside, true); doc.addEventListener('keydown', keydown, true); // NEW
            if (win.ResizeObserver) { resize = new win.ResizeObserver(moved); for (const target of [element, owner, typeof anchor === 'function' ? null : anchor, typeof boundary === 'function' ? null : boundary]) if (target?.nodeType === 1) resize.observe(target); } // NEW
            if (win.MutationObserver) { // NEW
                mutations = new win.MutationObserver(records => { // NEW
                    if (!owner.isConnected || !element.isConnected) { close('owner-lost'); hide(); return; } // NEW
                    if (records.every(record => record.type === 'attributes' && record.target === element && ['style', 'data-trellis-popup-placement'].includes(record.attributeName))) return; // NEW: placement's own writes must not schedule another measurement.
                    const selector = '.geDialog,.geTransDialog,[aria-modal=true],[data-trellis-edit-decision]'; // NEW
                    const modal = records.flatMap(record => [...record.addedNodes]).filter(node => node.nodeType === 1).some(node => [node, ...node.querySelectorAll(selector)].some(candidate => candidate.matches(selector) && !candidate.contains(owner))); // NEW
                    if (modal) close('modal'); else moved(); // NEW
                }); mutations.observe(doc.body, { childList: true, subtree: true }); // NEW
                mutations.observe(element, { attributes: true, characterData: true, subtree: true }); // NEW: filtered rows and cached disclosures can grow beneath the existing height cap without resizing the border box.
            } // NEW
            return reposition(); // NEW
        } // NEW
        return { open, hide, reposition: moved, dispose() { hide(); disposed = true; element.removeAttribute('popover'); delete element.dataset.trellisPopup; } }; // NEW
    } // NEW
    /** Register local popup drafts with the existing editing guard, never a second confirmation UI. */ // NEW
    function editor({ ui, element, popup, title, cells, capture, restore, save, valid = () => true, discard, reveal, returnFocus }) { // NEW
        const graph = ui.editor.graph, sharing = graph.__trellisSharing || root.Trellis?.sharing; // NEW
        const originalFile = ui.getCurrentFile?.(), originalRoot = graph.getModel?.().getRoot?.(), actor = graph.__trellisUsers?.getCurrentUser?.()?.id, featureValid = valid; // NEW
        valid = () => { try { return featureValid() && originalFile === ui.getCurrentFile?.() && originalRoot === graph.getModel?.().getRoot?.() && actor === graph.__trellisUsers?.getCurrentUser?.()?.id; } catch (_) { return false; } }; // CHANGE: destroyed graph/identity owners invalidate rather than revive a draft. // NEW // NEW
        const page = String(ui.currentPage?.getId?.() || ui.currentPage?.id || ''); // NEW
        const handle = sharing?.registerObjectForm?.({ title, element, cells, targets: cells.map(cell => JSON.stringify([page, String(cell.id)])), capture, restore, save: async options => valid() ? save(options) : false, discard, freeze() { popup.hide(); discard(); } }); // NEW
        const focusReturn = reason => { if (reason === 'escape' && returnFocus) { const win = element.ownerDocument.defaultView; (win.requestAnimationFrame || win.setTimeout).call(win, returnFocus); } }; // NEW
        const panHandler = graph.panningHandler; let panning = false; // NEW
        const followPan = () => popup.reposition(), endPan = () => { panning = false; popup.reposition(); }; // NEW
        let panConnected = false, retired = false; // NEW
        const viewEvents = [root.mxEvent?.SCALE, root.mxEvent?.TRANSLATE, root.mxEvent?.SCALE_AND_TRANSLATE].filter(Boolean);
        function disconnectPan() {
            if (!panConnected) return;
            panConnected = false;
            panHandler?.removeListener?.(followPan);
            panHandler?.removeListener?.(endPan);
            graph.removeListener?.(followPan);
            graph.view?.removeListener?.(followPan);
        }
        function connectPan() {
            if (panConnected || retired) return;
            panConnected = true;
            panHandler?.addListener?.(root.mxEvent?.PAN || 'pan', followPan);
            panHandler?.addListener?.(root.mxEvent?.PAN_END || 'panEnd', endPan);
            if (graph.__trellisOverlayViewport) {
                graph.addListener('zoomPreview', followPan);
                for (const event of viewEvents) graph.view.addListener(event, followPan);
            }
        }
        // Retained drafts stay registered; their movement subscriptions exist only while visible. // NEW
        const openPopup = popup.open, hidePopup = popup.hide, disposePopup = popup.dispose; // NEW
        popup.open = () => { const result = openPopup(); if (result !== false) connectPan(); return result; }; // NEW
        popup.hide = () => { disconnectPan(); return hidePopup(); }; popup.dispose = () => { disconnectPan(); return disposePopup(); }; // NEW
        /** Ask the graph's own gesture policy; panning is movement, not editor navigation. */ // NEW
        function panGesture(event) { // NEW
            if (!graph.container?.contains(event?.target)) return false; // NEW
            if (event.type === 'focusin') return !!panHandler?.isActive?.() || panning && !!graph.isMouseDown; // NEW
            if (!['pointerdown', 'mousedown'].includes(event.type)) return false; // NEW
            const point = root.mxUtils?.convertPoint?.(graph.container, event.clientX, event.clientY), cell = point && graph.getCellAt?.(point.x, point.y), state = cell && graph.view?.getState(cell); // NEW
            const me = typeof root.mxMouseEvent === 'function' ? new root.mxMouseEvent(event, state) : { getEvent: () => event, getState: () => state, getCell: () => cell }; // NEW
            panning = !!(ui.isSpaceDown?.() || panHandler?.isForcePanningEvent?.(me) || panHandler?.isPanningTrigger?.(me)); return panning; // NEW
        } // NEW
        let pending = null, lastFocus = element.querySelector('input,select,textarea,button'); // NEW
        const rememberFocus = event => { lastFocus = event.target; }; element.addEventListener('focusin', rememberFocus); // NEW
        async function requestClose(reason, event) { // NEW
            if (reason === 'outside' && panGesture(event)) return; // NEW
            if (pending) return pending; // NEW
            if (reason === 'owner-lost') { discard(reason); return true; } // NEW: owner teardown is invalidation, not a request to navigate away.
            if (reason === 'anchor-hidden' || reason === 'modal') { popup.hide(); return; } // NEW
            if (!valid() || !handle?.dirty()) { discard(reason); focusReturn(reason); return true; } // NEW
            event?.preventDefault(); event?.stopImmediatePropagation(); // NEW
            const activeElement = element.ownerDocument.activeElement, focus = element.contains(activeElement) ? activeElement : lastFocus; popup.hide(); // CHANGE
            const stopClick = event => { if (!event.target.closest?.('[data-trellis-edit-decision]')) { event.preventDefault(); event.stopImmediatePropagation(); } }; // NEW
            element.ownerDocument.addEventListener('click', stopClick, true); // NEW
            pending = handle.transition(() => { discard(reason); focusReturn(reason); return true; }).then(result => { // NEW
                if (result === false && valid()) { reveal?.(); popup.open(); (focus?.isConnected ? focus : element.querySelector('input,button,select'))?.focus({ preventScroll: true }); } // NEW
                if (result !== false && reason === 'outside' && event?.target?.isConnected) { // NEW
                    const target = event.target, win = element.ownerDocument.defaultView; // NEW
                    win.setTimeout(() => { // NEW
                        if (!target.isConnected || originalFile !== ui.getCurrentFile?.() || actor !== graph.__trellisUsers?.getCurrentUser?.()?.id) return; // NEW
                        const control = target.closest?.('button,input,select,textarea,[aria-disabled="true"]'); if (control?.disabled || control?.getAttribute('aria-disabled') === 'true' || target.closest?.('[inert]')) return; // NEW: a deferred action must still be available after the decision.
                        if (event.type === 'focusin') target.focus?.({ preventScroll: true }); // NEW
                        else if (event.type === 'pointerdown' || event.type === 'mousedown') for (const type of ['mousedown', 'mouseup', 'click']) target.dispatchEvent(new win.MouseEvent(type, { bubbles: true, cancelable: true, clientX: event.clientX, clientY: event.clientY, button: event.button, ctrlKey: event.ctrlKey, shiftKey: event.shiftKey, altKey: event.altKey, metaKey: event.metaKey })); // NEW
                    }, 0); // NEW
                } // NEW
                return result; // NEW
            }).finally(() => { element.ownerDocument.removeEventListener('click', stopClick, true); pending = null; }); return pending; // NEW
        } // NEW
        const selection = graph.getSelectionModel?.(); let guards; // NEW
        if (selection?.setCells && handle) { // NEW
            guards = selectionGuards.get(selection); // NEW
            if (!guards) { // NEW
                const original = selection.setCells; guards = new Set(); selectionGuards.set(selection, guards); // NEW
                selection.setCells = function (next) { // NEW
                    const current = graph.getSelectionCells?.() || [], same = (next || []).length === current.length && (next || []).every(cell => current.includes(cell)); // NEW
                    const dirty = !same && [...guards].find(entry => entry.dirty()); // NEW
                    if (!dirty) return original.apply(this, arguments); // NEW
                    const args = arguments; return Promise.resolve(dirty.requestClose('navigation')).then(allowed => allowed === false ? false : selection.setCells.apply(selection, args)); // NEW
                }; // NEW
            } // NEW
        } // NEW
        const guard = { requestClose, dirty: () => !!handle?.dirty() }; guards?.add(guard); // NEW
        return { requestClose, guarded: !!handle, active: () => valid() && (!handle || handle.active()), dirty: () => !!handle?.dirty(), async commit() { if (!valid()) return false; return handle ? handle.commit() : save({}); }, dispose() { retired = true; disconnectPan(); element.removeEventListener('focusin', rememberFocus); guards?.delete(guard); handle?.dispose(true); } }; // NEW
    } // NEW
    root.TrellisPopup = Object.freeze({ create, boundaryFor, place, graphAnchor, editor }); // NEW
})(window); // NEW
