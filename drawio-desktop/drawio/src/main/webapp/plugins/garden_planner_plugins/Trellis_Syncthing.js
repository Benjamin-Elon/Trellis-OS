// NEW: Renderer orchestration for managed canvas sharing; credentials stay in Electron.
Draw.loadPlugin(function (ui) {
    'use strict';
    const GRAPH_OVERLAY_Z = Object.freeze({ ANNOTATION: 10000, CONNECTION: 10010, CONTROL: 10020, CONTROL_TOP: 10030 }); // CHANGE: nonmodal activity details share the Trellis overlay-layer contract.
    const protocol = window.TrellisSyncContract; // NEW: index.html installs the shared protocol contract before plugins.
    if (!protocol) throw new Error('The synchronization contract was not loaded.'); // NEW
    window.TrellisLocalView?.install(ui); // NEW: local-only diagrams use the same folding mechanics.
    const bridge = window.trellisShare;
    if (!bridge || typeof bridge.setContext !== 'function') return;
    const graph = ui.editor.graph;
    const editContext = window.TrellisEditContext?.install(ui); // NEW: automation and manual changes can coexist in one native edit.
    let sharingDisposed = false; const sharingDisposers = []; // CHANGE
    function listenSharing(target, name, handler, capture) { target.addEventListener(name, handler, capture); sharingDisposers.push(() => target.removeEventListener(name, handler, capture)); } // CHANGE
    let info = null;
    let lastStatus = null;
    let refreshing = false;
    let identityJoinInProgress = false; // NEW: guided authentication acquires its account hold after opening the authenticated collaboration session.
    let refreshFinished = null, finishRefresh = null; // NEW: callers opening a dialog await an in-flight context refresh.
    let importRunning = false;
    let dialog = null;
    let syncPopover = null; // NEW: one nonmodal status panel belongs to the current file and author.
    let savedQueue = Promise.resolve();
    let saveOperationSequence = 0; // NEW: diagnostic IDs carry no document or invitation contents.
    const publishedIds = new Set(); // CHANGE: only recent UI receipts; signed transport heads own durable deduplication.
    const queuedHistory = new Map();
    let remoteBaselinePending = false; // NEW: imported history may arrive after its diagram replacement.
    let modelRevision = 0, tracksModelChanges = false, remoteReadTask = null; // CHANGE: invalidate captures without serializing the live graph.
    let background = null, backgroundFile = null, dirtyObjects = new Set(), savedObjects = new Map(), conflictDialog = null; // NEW
    let saveStatusOwner = null, recoveryStatusNode = null; // CHANGE: recovery controls survive ordinary save-status rendering.
    let assetAvailability = null, assetSequence = null; // CHANGE: retain observations independently of mutable status objects.
    const explicitMode = !window.__trellisLiveUpdatesForBenchmark; // CHANGE: missing review code must never silently enable automatic content updates.
    let incoming = null, viewIdentity = null, pendingHash = null, pendingReviewRevision = null, refreshingTargets = new Set(), formTargets = []; // CHANGE
    const releasingClaims = new Set(); // NEW: intentional handoffs must not produce hold-loss discard notices.
    let activityRevision = -1; const lossChecks = new Map(), discardFailures = new Map(); // CHANGE // CHANGE: observations and retained drafts belong to one renderer context.
    const composingFields = new Set(); // CHANGE: an active IME composition is not an editing pause.
    const gardenCreations = new Map(), creationMembers = new Map(), creationDrafts = new Map(), creationEditors = new Set(); // NEW: presentation state is private to the current author/document, never save authority.
    let creationEdits = new WeakMap(), creationDraftObserver = null; // NEW: native edits retain their creation identity through Undo/Redo without serializing it.
    let refreshSaveBarrier = Promise.resolve(); // NEW: autosave waits until incoming patches are acknowledged or restored.
    let indexedPending = null, pendingKeys = new Set(), pendingStructure = false; // NEW
    const timings = value => { try { window.TrellisSyncTiming?.({ ...value, diagramId: info?.diagramId }); if (value.phase?.startsWith('activity-') || value.phase === 'editing-loss-cleanup') bridge.editingDiagnostic?.({ phase: value.phase, durationMs: value.durationMs, code: value.code })?.catch?.(() => {}); } catch (_) {} }; // CHANGE: bounded operational diagnostics also reach the normal desktop log without requiring timing instrumentation.
    const users = () => graph.__trellisUsers || window.Trellis && window.Trellis.users;
    const file = () => ui.getCurrentFile && ui.getCurrentFile();
    const history = () => graph.__trellisHistory || window.Trellis && window.Trellis.history;
    if (ui.setStatusText && ui.statusContainer) { // NEW: trusted UI callbacks receive real controls after document HTML sanitization.
        const renderStatus = ui.setStatusText; // NEW
        ui.setStatusText = function () { // NEW
            const recoveryFocus = recoveryStatusNode?.contains(document.activeElement) ? document.activeElement : null; // CHANGE
            const result = renderStatus.apply(this, arguments), current = file(), generation = contextGeneration, actor = context().userId; // CHANGE: old status controls belong to the original author as well as the document.
            const message = ui.statusContainer.textContent, syncMessage = window.mxResources?.get?.('fileChangedSync'); // NEW
            const callback = ui.editor.statusFunction || (current && syncMessage && message.includes(syncMessage) ? () => ui.synchronizeCurrentFile?.(false) : null); // NEW
            if (typeof callback === 'function' && message) { // NEW
                const container = document.createElement('div'), control = document.createElement('button'); container.className = 'geStatusAlert'; container.dataset.action = 'statusFunction'; control.type = 'button'; control.textContent = message; // NEW
                window.Trellis?.ui?.applyButtonStyle?.(control, 'neutral', { compact: true }); // CHANGE: trusted status actions use shared utility styling.
                control.addEventListener('click', event => { event.stopPropagation(); if (file() === current && generation === contextGeneration && context().userId === actor) callback(); }); // CHANGE
                control.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); control.click(); } }); // NEW
                container.appendChild(control); ui.statusContainer.replaceChildren(container); // NEW: no document markup or sanitizer exemption is introduced.
            } // NEW
            if (recoveryStatusNode) { ui.statusContainer.appendChild(recoveryStatusNode); if (recoveryFocus && document.activeElement === document.body) recoveryFocus.focus(); } // CHANGE
            return result; // NEW
        }; // NEW
    } // NEW
    function pathKey(value) { // NEW: filesystem identity must survive Windows slash and drive-letter variations.
        const normalized = String(value || '').replace(/\\/g, '/'); return /^[a-z]:\//i.test(normalized) || normalized.startsWith('//') ? normalized.toLowerCase() : normalized; // NEW
    } // NEW
    function context() {
        const current = file();
        const parent = graph.getDefaultParent();
        const diagramId = history() && history().getDiagramId ? history().getDiagramId() : parent.getAttribute && (parent.getAttribute('trellis_history_id') || parent.getAttribute('trellis_users_diagram_id'));
        return { documentGeneration: contextGeneration, diagramPath: current && current.fileObject && current.fileObject.path || null, diagramId: diagramId || '', userId: users() && users().getCurrentUser() && users().getCurrentUser().id || '' };
    }
    function request(action, payload) {
        return new Promise((resolve, reject) => window.electron.request({ action, ...payload }, resolve, message => reject(new Error(message))));
    }
    async function hash(text) {
        const bytes = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
        return Array.from(new Uint8Array(bytes)).map(value => value.toString(16).padStart(2, '0')).join('');
    }
    function status(message, action) { if (ui.editor.setStatus) ui.editor.setStatus(String(message), action); } // CHANGE
    /** The status sanitizer owns ordinary messages; only trusted recovery DOM is appended afterward. */ // CHANGE
    function renderRecoveryStatus(node) { // CHANGE
        if (recoveryStatusNode !== node) recoveryStatusNode?.remove(); recoveryStatusNode = node; // CHANGE
        const host = ui.statusContainer || document.body; if (node && node.parentNode !== host) host.appendChild(node); // CHANGE: stripped-down embedding hosts retain an accessible recovery action too.
    } // CHANGE
    /** Review stale objects before the recovery action opens a new, clean editor. */ // CHANGE
    async function openCurrentRecovery(descriptor, open, isCurrent) { // CHANGE
        await readRemote('get'); if (!isCurrent()) return false; // CHANGE
        const key = JSON.stringify([descriptor.pageId, descriptor.targetId]), cell = resolveEditorCell(key); // CHANGE
        if (!cell) throw new Error('This object was deleted.'); // CHANGE
        if (isPendingCell(cell)) { await incoming?.reviewTargets([key], { label: 'Open current version', isCurrent, run: () => isCurrent() ? open(descriptor, isCurrent) : false }); return false; } // CHANGE
        return open(descriptor, isCurrent); // CHANGE
    } // CHANGE
    // Progress is displayed alongside the editor's status without changing
    // ownership of the save countdown or the native callback.
    function saveStatusText() {
        const host = ui.statusContainer;
        if (!host) return ui.editor.getStatus?.() ?? '';
        return Array.from(host.childNodes).filter(node => !node.classList?.contains('trellis-history-progress') && node !== recoveryStatusNode)
            .map(node => node.textContent).join('');
    }
    /** Preserve unrelated notices, callbacks and alerts when refreshing local save progress. */ // NEW
    function setSaveStatus(current, message, submitting = false) { // NEW
        if (file() !== current || !isCollaborative()) return; // NEW
        const visible = saveStatusText();
        const owned = saveStatusOwner?.file === current && saveStatusOwner.generation === contextGeneration && saveStatusOwner.message === visible; // NEW
        const saved = current.allChangesSavedKey && window.mxResources?.get?.(current.allChangesSavedKey); // NEW
        if (ui.editor.statusFunction || ui.statusContainer?.querySelector('.geStatusAlert, [data-action]')) return;
        if (!submitting && visible && !owned && visible !== saved) return;
        if (!message && !owned) return; // NEW
        if (visible !== message) status(message); // NEW
        if (message) ui.statusContainer?.querySelector('.geStatusDiv')?.classList.add('trellis-save-message');
        saveStatusOwner = message ? { file: current, generation: contextGeneration, message } : null; // NEW
    } // NEW
    /** Drop only our own text when a file or author context is invalidated. */ // NEW
    function clearSaveStatus() { // NEW
        const visible = saveStatusText();
        if (saveStatusOwner?.message === visible && !ui.editor.statusFunction) status(''); // NEW
        saveStatusOwner = null; // NEW
    } // NEW
    /** The countdown measures the editing pause, never a promise of completed persistence. */ // NEW
    function renderSaveStatus(current) { // NEW
        if (file() !== current || backgroundFile !== current || !background || window.__trellisClosing) return; // NEW
        const timing = background.getSaveStatus(), batch = current.__trellisSaveBatch, stage = current.__trellisSaveStage; // NEW
        if (current.__trellisStarterSetup && !batch) { setSaveStatus(current, ''); return; } // CHANGE: setup edits have no autosave countdown.
        if (timing.state === 'saving' || current.__trellisCollaborativeSaving || batch?.capturedRevision != null && stage === 'saving garden') return; // NEW: finish displaying an active capture before counting down newer edits.
        if (!current.isModified()) { setSaveStatus(current, ''); return; } // NEW
        if (!coordinationAvailable()) { setSaveStatus(current, lastStatus?.editingAvailability?.reason || info?.editingAvailability?.reason || 'Waiting for saving to become available…'); return; } // NEW
        const seconds = Math.ceil(timing.remainingMs / 1000); // NEW
        let message; // NEW
        if (timing.busy) message = 'Waiting for editing to finish…'; // NEW
        else if (seconds > 0 && (!batch || batch.automatic)) message = 'Changes waiting to save · ' + seconds + ' ' + (seconds === 1 ? 'second' : 'seconds') + ' remaining'; // NEW
        else if (stage === 'waiting for editing access') message = 'Waiting for editing access…'; // NEW
        else if (stage === 'queued') message = 'Waiting for queued save…'; // NEW
        else message = 'Preparing to save…'; // NEW
        setSaveStatus(current, message); // NEW
    } // NEW
    function objectFingerprint(key) { // NEW: encode only the affected cell; never serialize the whole document for a badge.
        if (key === '*') return ui.getFileData(); // NEW: genuinely project-wide structural changes require the complete envelope.
        const [page, id] = JSON.parse(key), currentPage = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || ''; // NEW
        let cell = page === currentPage ? graph.getModel().getCell?.(id) : null; // CHANGE
        if (!cell) { const target = ui.pages?.find(item => (item.getId?.() || item.node?.getAttribute('id') || '') === page); const visit = value => { if (!value) return null; if (String(value.id) === id) return value; for (const child of value.children || []) { const found = visit(child); if (found) return found; } return null; }; cell = visit(target?.root); } // NEW
        if (!cell) return null; // NEW
        const encode = () => { // CHANGE: a planting's pending baseline includes the actual content represented by its group badge.
            const codec = new mxCodec(), values = []; // CHANGE
            const visit = node => { values.push(mxUtils.getXml(codec.encode(node))); for (const child of node.children || []) visit(child); }; // CHANGE
            if (cell.getAttribute?.('tiler_group') === '1' || cell.getAttribute?.('planting_id') || /(?:^|;)tiler_group=1(?:;|$)/.test(cell.style || '')) { visit(cell); return JSON.stringify(values); } // CHANGE
            return mxUtils.getXml(codec.encode(cell)); // CHANGE
        }; // CHANGE
        return graph.__trellisLocalView?.canonical ? graph.__trellisLocalView.canonical(encode) : encode(); // NEW
    } // NEW
    function resetObjectBaselines() { // NEW
        savedObjects = new Map(); dirtyObjects = new Set(); // NEW
        const currentPage = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || ''; // NEW
        const visit = (cell, page) => { if (!cell) return; const key = JSON.stringify([page, String(cell.id)]); savedObjects.set(key, objectFingerprint(key)); for (const child of cell.children || []) visit(child, page); }; // NEW
        if (ui.pages?.length) for (const page of ui.pages) visit(page.root, page.getId?.() || page.node?.getAttribute('id') || ''); // NEW
        else visit(graph.getModel().getRoot?.(), currentPage); // NEW
    } // NEW
    function pendingObjects() { // NEW
        const tracked = dirtyObjects.size; // NEW
        for (const key of dirtyObjects) if ((savedObjects.get(key) || null) === objectFingerprint(key)) dirtyObjects.delete(key); // NEW
        if (tracked && !dirtyObjects.size && !holdEditors?.pinnedTargets().length) file()?.setModified(false); // NEW: undo to the saved baseline must not launch a no-op content save.
        return [...dirtyObjects]; // NEW
    } // NEW
    /** Forget presentation state without changing holds, dirty objects, or serialized content. */ // NEW
    function resetGardenCreations() { // NEW
        gardenCreations.clear(); creationMembers.clear(); creationDrafts.clear(); creationEditors.clear(); creationEdits = new WeakMap(); // NEW
        creationDraftObserver?.disconnect(); creationDraftObserver = null; // NEW
    } // NEW
    /** Capture only the real factory's accepted native creation edit; selection cannot create a group. */ // NEW
    function observeGardenCreation(edit, page) { // NEW
        const source = graph.__trellisModuleCreation; // NEW
        if (!creationEdits.has(edit) && source?.gardenId && source.actorUserId === context().userId && !edit.undone && !edit.redone) { // NEW
            const gardenKey = JSON.stringify([page, String(source.gardenId)]); // NEW
            if (!gardenCreations.has(gardenKey) && edit.changes.some(change => change.constructor?.name === 'mxChildChange' && String(change.child?.id) === String(source.gardenId) && change.parent && !change.previous)) { // NEW
                const descriptor = { gardenKey, cells: source.cells.slice() }; // NEW
                Object.defineProperty(edit, '__trellisGardenCreation', { value: descriptor, configurable: true }); // NEW
                const group = { ...descriptor, garden: source.cells.find(cell => String(cell.id) === String(source.gardenId)), edit, revision: modelRevision, file: file(), generation: contextGeneration, userId: context().userId, sessionId: localSessionId, saved: false, manualEdits: new Map() }; // NEW
                gardenCreations.set(gardenKey, group); creationEdits.set(edit, group); // NEW
                for (const cell of group.cells) creationMembers.set(JSON.stringify([page, String(cell.id)]), { group, cell }); // NEW
            } // NEW
        } // NEW
        for (const change of edit.changes) { // NEW
            if (editContext?.kindOf(change) !== 'manual' || !editContext.isContentChange(change)) continue; // NEW
            const cell = editContext.logicalCell(change.cell || change.child), member = creationMembers.get(JSON.stringify([page, String(cell?.id)])); // NEW
            if (!member || member.group.edit === edit) continue; // NEW: creating the garden is not a later manual edit to its starter content.
            const first = member.group.manualEdits.get(cell.id); // NEW
            if (!first || first.undone || first.__trellisUsersRejected) member.group.manualEdits.set(cell.id, edit); // NEW: the first active manual edit suffices; do not retain every later Undo record.
        } // NEW
    } // NEW
    /** Saved creation groups stop aggregating pending work; untouched initial holds still need no editing label. */ // NEW
    function untouchedCreationMember(key, includeSaved = false) { // NEW
        const member = creationMembers.get(key), group = member?.group; // NEW
        if (!group || group.file !== file() || group.generation !== contextGeneration || group.userId !== context().userId || group.sessionId && group.sessionId !== localSessionId || group.edit.undone || group.edit.__trellisUsersRejected || !includeSaved && group.saved) return null; // NEW
        if (!group.garden?.parent || !member.cell.parent || member.cell.getAttribute?.('trellis_starter_attribution_pending') !== '1') return null; // NEW
        const [page, id] = JSON.parse(key), currentPage = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || ''; // NEW
        if (page === currentPage && graph.getModel?.().getCell(id) !== member.cell) return null; // NEW: a remote/root replacement cannot inherit stale session presentation state.
        const first = group.manualEdits.get(member.cell.id); // NEW
        if (first && !first.undone && !first.__trellisUsersRejected) return null; // NEW
        return member; // NEW
    } // NEW
    /** Project status only: every original key remains in dirtyObjects, save captures and recovery journals. */ // NEW
    function creationPendingKeys(keys, state) { // NEW
        if (state === 'failed' || state === 'conflict') return [...keys]; // NEW: errors retain their actual affected-object anchors.
        return [...new Set([...keys].map(key => untouchedCreationMember(key)?.group.gardenKey || key))]; // NEW
    } // NEW
    function captureGardenCreations(capturedRevision) { // NEW
        return [...gardenCreations.values()].filter(group => !group.saved && group.revision <= capturedRevision && !group.edit.undone && !group.edit.__trellisUsersRejected && group.garden?.parent); // NEW: record membership at capture, before typing or Undo can change the live graph.
    } // NEW
    function finishGardenCreations(captured, current, generation, userId) { // NEW
        if (file() !== current || contextGeneration !== generation || context().userId !== userId) return; // NEW: late native completion cannot retire another author or document's new groups.
        for (const group of captured) group.saved = true; // NEW: a successful captured creation is saved even if the user undid it while persistence was in flight.
    } // NEW
    /** Draft visibility follows its real editor lifetime, including cancellation before a model edit. */ // NEW
    function pruneCreationDrafts() { // NEW
        let changed = false; // NEW
        for (const [key, drafts] of creationDrafts) { // NEW
            for (const draft of drafts) { // NEW
                let visible = draft.element.isConnected && (!draft.editor || creationEditors.has(draft.editor)) && (!draft.nativeCell || graph.cellEditor?.editingCell === draft.nativeCell); // NEW
                for (let node = draft.element; visible && node; node = node.parentElement) if (node.hidden || node.style?.display === 'none') visible = false; // NEW
                if (!visible) { drafts.delete(draft); changed = true; } // NEW
            } // NEW
            if (!drafts.size) creationDrafts.delete(key); // NEW
        } // NEW
        if (!creationDrafts.size) { creationDraftObserver?.disconnect(); creationDraftObserver = null; } // NEW
        return changed; // NEW
    } // NEW
    /** Reuse trusted typing signals and existing editor target bindings; focus is never editing intent. */ // NEW
    function rememberCreationDraft(field) { // NEW
        const page = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || '', binding = field.closest('[data-collaboration-object-id],[data-spacing-row-cell]'); // NEW
        const nativeCell = graph.cellEditor?.textarea?.contains(field) ? graph.cellEditor.editingCell : null; // NEW
        const registered = [...creationEditors].find(entry => { const element = typeof entry.config.element === 'function' ? entry.config.element() : entry.config.element; return element?.contains(field); }); // NEW
        const element = registered ? typeof registered.config.element === 'function' ? registered.config.element() : registered.config.element : nativeCell ? graph.cellEditor.textarea : field.closest('[role="dialog"],.geDialog,.usl-scheduler-dialog,.trellis-object-details') || binding; // NEW
        if (!element) return; // NEW
        const id = nativeCell ? (editContext?.logicalCell(nativeCell) || nativeCell).id : binding?.dataset.collaborationObjectId || binding?.dataset.spacingRowCell; // NEW
        const targets = registered ? typeof registered.config.targets === 'function' ? registered.config.targets() : registered.config.targets : id ? [JSON.stringify([page, String(id)])] : selectedObjectKeys(); // NEW
        for (const key of targets || []) if (untouchedCreationMember(key, true)) { // NEW
            const drafts = creationDrafts.get(key) || new Set(); // NEW
            if (![...drafts].some(draft => draft.element === element)) drafts.add({ element, nativeCell, editor: registered }); // NEW
            creationDrafts.set(key, drafts); // NEW
        } // NEW
        if (creationDrafts.size && !creationDraftObserver && window.MutationObserver) { // NEW
            creationDraftObserver = new window.MutationObserver(() => { if (pruneCreationDrafts()) renderBadges(); }); // NEW
            creationDraftObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'style'] }); // NEW
        } // NEW
        renderBadges(); // NEW
    } // NEW
    /** Preserve the registered editor API while removing cancelled draft intent immediately on disposal. */ // NEW
    function registerSharingEditor(config) { // NEW
        const editor = holdEditors?.register(config); if (!editor) return editor; // NEW
        const entry = { config }, dispose = editor.dispose; creationEditors.add(entry); // NEW
        editor.dispose = function () { creationEditors.delete(entry); try { return dispose.apply(this, arguments); } finally { pruneCreationDrafts(); renderBadges(); } }; // NEW
        return editor; // NEW
    } // NEW
    function startBackground() { // NEW
        if (sharingDisposed) return; // CHANGE
        const current = file(); if (!isCollaborative() || backgroundFile === current || !window.TrellisBackgroundSaving || !bridge.activityAction) return; // NEW
        clearSaveStatus(); background?.dispose(); backgroundFile = current; resetObjectBaselines(); current.autosaveDelay = window.TrellisBackgroundSaving.QUIET_PERIOD_MS; current.maxAutosaveDelay = Infinity; // CHANGE
        const generation = contextGeneration, shareId = info.shareId, expectedUserId = context().userId; // CHANGE
        background = window.TrellisBackgroundSaving.create({ // NEW
            pending: pendingObjects, viewing: selectedObjectKeys, revision: () => modelRevision, // NEW
            busy: () => [...composingFields].some(field => field.isConnected && !field.closest('[data-trellis-frozen]')), // CHANGE
            publish: async input => { if (file() !== current || generation !== contextGeneration) return; const result = await bridge.activityAction({ shareId, expectedUserId, ...input, pending: creationPendingKeys(input.pending, input.saveState) }); if (file() === current && generation === contextGeneration) adoptActivity(result.collaboration); }, // CHANGE: peers receive the same garden summary while private save tracking stays per object.
            onStatusChange: () => { if (file() === current && generation === contextGeneration && expectedUserId === context().userId) { renderSaveStatus(current); announce(); } }, // CHANGE: save failures update the toolbar and popover before the next transport observation.
            report: message => { if (file() === current && generation === contextGeneration && expectedUserId === context().userId) status(message); }, // CHANGE: publication failures must not fail again through a missing reporter.
            diagnostic: event => timings(event), // CHANGE: heartbeat timing never includes private form values.
        }); // NEW
        current.isAutosaveNow = function () { const marker = {}; this.__trellisAutomaticRequest = marker; Promise.resolve().then(() => { if (this.__trellisAutomaticRequest === marker) delete this.__trellisAutomaticRequest; }); return true; }; // CHANGE: a native no-op autosave must not misclassify a later manual Save.
        const previousChanged = current.fileChanged; // CHANGE
        if (previousChanged && !current.__trellisQuietStatusHook) { current.__trellisQuietStatusHook = true; current.fileChanged = function () { // CHANGE: install once per file; native fileChanged announces Saving before its timer fires.
            const key = this.savingStatusKey; if (file() === current && isCollaborative()) this.savingStatusKey = null; // CHANGE
            try { return previousChanged.apply(this, arguments); } finally { this.savingStatusKey = key; if (file() === current && isCollaborative()) { renderSaveStatus(current); announce(); } } // CHANGE: pending local edits appear immediately in an open status panel.
        }; } // CHANGE
        void background.publish(); // NEW
    } // NEW
    function adoptActivity(next, intentional = false) { // CHANGE
        if (!next || !isCollaborative()) return; // CHANGE
        if (bridge.activityAction && !Number.isSafeInteger(next.observationRevision)) return false; // CHANGE: an unversioned durable-claim projection is never native activity ownership, including during startup.
        if (next.actorUserId && next.actorUserId !== context().userId) return false; // CHANGE
        if (next.sessionId && localSessionId && next.sessionId !== localSessionId) return false; // CHANGE
        if (Number.isSafeInteger(next.observationRevision)) { if (next.observationRevision <= activityRevision) return false; activityRevision = next.observationRevision; } else if (activityRevision >= 0) return false; // CHANGE: unversioned/cached content cannot replace authoritative activity.
        const previous = collaboration?.holds?.filter(hold => hold.sessionId === localSessionId) || []; // CHANGE
        const started = window.performance.now(); // NEW
        const people = users()?.listUsers?.() || [], named = value => ({ ...value, name: people.find(user => user.id === value.userId)?.name || value.name || value.userId }); // NEW
        const { policy, policyHash, policyRevision, ...activity } = next; // CHANGE: permission snapshots have a separate adoption boundary and clock.
        collaboration = { ...collaboration, ...activity, holds: (next.holds || []).map(named), presence: (next.presence || []).map(named), pendingChanges: (next.pendingChanges || []).map(named) }; localSessionId = next.sessionId || localSessionId; // CHANGE
        if (lastStatus) lastStatus.collaboration = collaboration; holdEditors?.update(collaboration.holds, localSessionId); // CHANGE
        const revoked = previous.filter(hold => collaboration.losses?.some(loss => loss.key === hold.key && loss.claimId === hold.claimId && loss.code === 'ACCESS_CHANGED')); // CHANGE
        if (revoked.length) void discardLostHolds(revoked.map(hold => hold.key), 'Your access to this object changed.').catch(() => {}); // CHANGE: invalidate the current editor before policy revalidation changes the author.
        announce(); // CHANGE
        timings({ phase: 'activity render', durationMs: window.performance.now() - started }); // NEW
        if (window.TrellisSyncTiming && window.requestAnimationFrame) window.requestAnimationFrame(() => timings({ phase: 'activity paint', durationMs: window.performance.now() - started })); // NEW
        if (explicitMode && !intentional) { const lost = previous.filter(hold => !revoked.includes(hold) && !releasingClaims.has(hold.claimId) && !collaboration.holds.some(item => item.claimId === hold.claimId && item.sessionId === localSessionId)); if (lost.length) void confirmLostHolds(lost); } return true; // CHANGE
    } // NEW
    /** Refresh only activity authority, without renewing a lease or changing graph content. */ // CHANGE
    async function refreshActivity() { // CHANGE
        const current = file(), generation = contextGeneration, expectedUserId = context().userId; // CHANGE
        const result = await bridge.activityAction({ shareId: info.shareId, expectedUserId, kind: 'snapshot' }); // CHANGE
        if (file() !== current || generation !== contextGeneration || expectedUserId !== context().userId) throw new Error('The project or author changed during editing-status confirmation.'); // CHANGE
        if (!result?.ok || !Number.isSafeInteger(result.collaboration?.observationRevision)) throw new Error('Editing status unconfirmed. Your draft has not been reverted.'); // CHANGE
        adoptActivity(result.collaboration, true); return collaboration; // CHANGE
    } // CHANGE
    /** Native editors and countdowns must confirm the same claim generation before freezing a draft. */ // CHANGE
    async function loseEditorHolds(targets, reason, claims) { // CHANGE
        if (bridge.activityAction) { // CHANGE
            const state = await refreshActivity(); // CHANGE
            if (claims?.size && targets.every(key => state.holds.some(hold => hold.key === key && hold.claimId === claims.get(key) && hold.sessionId === localSessionId && (!Number.isFinite(hold.expiresAt) || hold.expiresAt > Date.now())))) return; // CHANGE
            const losses = (state.losses || []).filter(loss => targets.includes(loss.key) && (!claims?.size || claims.get(loss.key) === loss.claimId)); // CHANGE: a delayed callback names only its original claim generation.
            reason = losses[0]?.reason || reason; // CHANGE
            return discardLostHolds(targets, reason, false, losses); // CHANGE
        } // CHANGE
        return discardLostHolds(targets, reason); // CHANGE
    } // CHANGE
    /** Confirm absence independently of content saves; a failed status read cannot authorize rollback. */ // CHANGE
    function confirmLostHolds(holds) { // CHANGE
        const current = file(), generation = contextGeneration, expectedUserId = context().userId, shareId = info?.shareId; // CHANGE
        const valid = () => file() === current && contextGeneration === generation && context().userId === expectedUserId && info?.shareId === shareId; // CHANGE
        return Promise.all(holds.map(hold => { // CHANGE
            if (lossChecks.has(hold.claimId)) return lossChecks.get(hold.claimId); // CHANGE
            let confirmed = false; // CHANGE
            const task = Promise.resolve().then(async () => { // CHANGE
                if (bridge.activityAction) { const result = await bridge.activityAction({ shareId, expectedUserId, kind: 'snapshot' }); if (!valid()) return; if (!result?.ok || !result.collaboration || !Number.isSafeInteger(result.collaboration.observationRevision)) throw new Error('A fresh editing-status observation is unavailable.'); adoptActivity(result.collaboration, true); } // CHANGE
                if (!valid() || releasingClaims.has(hold.claimId) || collaboration?.holds?.some(item => item.claimId === hold.claimId && item.sessionId === localSessionId)) return; // CHANGE
                const reported = collaboration?.losses?.find(item => item.key === hold.key && item.claimId === hold.claimId), competing = collaboration?.holds?.some(item => item.sessionId !== localSessionId && (item.key === hold.key || item.key === '*' || hold.key === '*')); // CHANGE
                const reason = reported?.reason || (competing ? 'Another concurrent editor has priority for this object.' : hold.requested && hold.expiresAt <= Date.now() ? 'The requested editing handoff deadline ended.' : 'Your editing ownership ended or access to this object changed.'); // CHANGE
                confirmed = true; await discardLostHolds([hold.key], reason, false, [reported || hold]); // CHANGE: retain the observed identity even when the live hold has disappeared.
            }).catch(error => { if (valid() && !confirmed) status('Editing status unconfirmed. Your draft has not been reverted. ' + error.message); }).finally(() => { if (lossChecks.get(hold.claimId) === task) lossChecks.delete(hold.claimId); }); // CHANGE
            lossChecks.set(hold.claimId, task); return task; // CHANGE
        })); // CHANGE
    } // CHANGE
    function applyDraftResolution(resolution, current) { // NEW
        applyRemote(resolution.baseXml, current); resetObjectBaselines(); applyRemote(resolution.remainingXml, current); // NEW
        collaborationBaseline = resolution.baseXml; current.data = resolution.baseXml; observedXml = resolution.remainingXml; // NEW
        for (const group of resolution.review.groups) for (const key of group.keys) dirtyObjects.add(key); // NEW
        current.setModified(!!resolution.remaining?.length); current.__trellisConflict = resolution.remaining?.length ? true : null; // NEW
        background?.state(resolution.remaining?.length ? 'conflict' : 'saved'); pendingObjects(); renderBadges(); // NEW
    } // NEW
    async function showDraftConflicts() { // NEW
        const current = file(), generation = contextGeneration, revision = modelRevision, baseXml = collaborationBaseline || current.data, xml = ui.getFileData(); // NEW
        const result = await coordinate({ kind: 'draft-review', baseXml, xml }); // NEW
        if (!result || file() !== current || generation !== contextGeneration) return; // NEW
        const root = showDialog('Review local changes', showSharingDialog); // CHANGE: reuse the existing focus trap, keyboard handling and semantic controls.
        const selected = new Map(), message = document.createElement('p'), overlay = root.closest('.trellis-collaboration-dialog'); let submitting = false; root.appendChild(message); if (!result.review.groups.length) message.textContent = 'No local changes to review.'; // CHANGE
        for (const group of result.review.groups) { // NEW
            const section = document.createElement('details'); section.open = true; const heading = document.createElement('summary'), check = document.createElement('input'); check.type = 'checkbox'; check.checked = true; check.setAttribute('aria-label', 'Select ' + group.labels.join(', ')); selected.set(group.id, check); heading.appendChild(check); heading.appendChild(document.createTextNode(' ' + group.labels.join(', ') + (group.conflict ? ' · conflict' : ' · non-conflicting'))); section.appendChild(heading); // NEW
            for (const detail of group.details || []) for (const field of detail.fields) { const comparison = document.createElement('pre'); comparison.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;'; comparison.textContent = field.name + '\nBefore: ' + field.before + '\nAccepted: ' + field.accepted + '\nMine: ' + field.mine; section.appendChild(comparison); } // NEW
            check.addEventListener('change', () => updatePartial()); root.appendChild(section); // CHANGE: partial application follows the reviewed selection.
        } // NEW
        const actions = document.createElement('div'); root.appendChild(actions); // NEW
        const resolve = async mode => { // NEW
            if (file() !== current || generation !== contextGeneration || revision !== modelRevision) { dialogFeedback(message, 'Your draft changed. Close this review and reopen it.', 'error'); return; } // NEW
            const groups = [...selected].filter(([, check]) => check.checked).map(([id]) => id); // NEW
            if (!groups.length) { dialogFeedback(message, 'Select at least one complete change group.', 'error'); return; } // NEW
            submitting = true; overlay.__submitting = true; for (const control of root.querySelectorAll('button,input')) control.disabled = true; // CHANGE
            try { // NEW
                // NEW
                const applied = await coordinate({ kind: 'draft-resolve', baseXml, xml, token: result.review.token, groups, mode }); // NEW
                if (!applied?.ok) { dialogFeedback(message, applied?.reason || 'Resolution failed. Your changes remain open.', 'error'); return; } // NEW
                if (file() !== current || generation !== contextGeneration || revision !== modelRevision) { dialogFeedback(message, 'The document changed. Reopen the review before applying changes.', 'error'); return; } // NEW
                applyDraftResolution(applied.resolution, current); notifyManagedSave(current, generation, context().userId); overlay.__submitting = false; closeDialog(); conflictDialog = null; // CHANGE
            } catch (error) { dialogFeedback(message, error.message, 'error'); } // NEW
            finally { submitting = false; overlay.__submitting = false; for (const control of root.querySelectorAll('button,input')) control.disabled = false; updatePartial(); } // CHANGE
        }; // NEW
        for (const [label, mode, variant] of [['Keep accepted version', 'accepted', 'neutral'], ['Apply my version', 'mine', 'add']]) { const control = button(label, () => resolve(mode), actions, variant); control.disabled = !result.review.groups.length; control.dataset.keepDisabled = String(control.disabled); } // CHANGE // NEW
        const partial = button('Apply non-conflicting edits', () => resolve('non-conflicting'), actions, 'add', "Apply only local edits that do not conflict with the current shared document."); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
        function updatePartial() { partial.disabled = submitting || !result.review.groups.some(group => selected.get(group.id)?.checked && !group.conflict && !group.alreadyApplied); partial.dataset.keepDisabled = String(partial.disabled); } updatePartial(); // NEW
        button('Resolve later', async () => { closeDialog(); conflictDialog = null; }, actions, 'close'); // CHANGE
        conflictDialog = root; // CHANGE
    } // NEW
    function announce() {
        window.dispatchEvent(new window.CustomEvent('trellisSharingStatusChanged', { detail: { info, status: lastStatus, file: file() } })); // CHANGE: navigation observers can reject notifications belonging to an obsolete document.
        updateSyncPopover(); if (updateDialog) updateDialog(); renderBadges(); // CHANGE: update status only; never rebuild active forms.
    }
    /** Progress belongs to one file and must never block a save if an observer fails. */ // NEW
    function saveProgress(current, stage, operation) { // CHANGE
        if (operation) operation.stage = stage; // CHANGE: progress remains associated with the capture that owns the work.
        current.__trellisSaveStage = stage; // NEW
        renderSaveStatus(current); // NEW: access and queue transitions need not wait for the next heartbeat.
        try { announce(); } catch (_) {} // NEW: manual save stages update status without letting a presentation failure block persistence.
        for (const listener of current.__trellisSaveObservers || []) { try { listener(stage); } catch (_) {} } // NEW
    } // NEW
    async function saveCurrent(options = {}) { // CHANGE
        const current = file(); // CHANGE
        if (!current) throw new Error('Open a garden project before sharing.'); // CHANGE: project terminology.
        const listeners = current.__trellisSaveObservers ||= new Set(), observer = options.onProgress; // NEW
        if (observer) listeners.add(observer); // NEW
        try { // NEW
            if (observer) { try { observer(current.__trellisSaveStage || 'queued'); } catch (_) {} } // NEW
            await new Promise((resolve, reject) => { if (options.automatic) current.__trellisAutomaticRequest = true; current.save(false, resolve, error => reject(new Error(error && error.message || String(error))), undefined, undefined, () => reject(new Error('Save cancelled. The invitation has not been prepared.'))); }); // CHANGE: automatic release uses the same quiet queue; explicit actions still flush it.
        } finally { if (observer) listeners.delete(observer); } // NEW
    } // CHANGE
    let boundContext = null; // NEW
    async function synchronizeContext() {
        if (sharingDisposed) return; // CHANGE: all readiness callers share this native watch/context ownership boundary.
        const current = file(), generation = contextGeneration;
        if (ui.watchFile && current) await ui.watchFile(current);
        if (file() !== current || generation !== contextGeneration) return; // CHANGE: an old observer cannot bind its replacement.
        const binding = context();
        await bridge.setContext(binding);
        if (file() === current && generation === contextGeneration) boundContext = { current, generation, userId: binding.userId };
    }
    /** Wait for native acknowledgement as well as renderer membership before starting map I/O. */ // NEW
    async function whenMapReady() {
        const current = file(), generation = contextGeneration, member = context().userId;
        const valid = () => current && file() === current && generation === contextGeneration && context().userId === member;
        const bound = () => boundContext?.current === current && boundContext.generation === generation && boundContext.userId === member;
        if (!current || users()?.isEnabled?.() && !member) return false;
        if (users()?.membershipState?.().state === 'checking') await users().whenLoginRestored();
        if (valid() && !bound()) await synchronizeContext();
        return valid() && bound();
    }
    let documentReady = null, classifiedFile = null; // NEW: one readiness result belongs to one document, actor and generation.
    const openingWaiters = new Set(); // NEW
    /** Opening accepts a classified read-only/login state; starter initialization remains authenticated. */ // NEW
    function settleOpeningReady(error) { // NEW
        for (const entry of openingWaiters) { // NEW
            const stale = file() !== entry.file || !entry.waitingLogin && (contextGeneration !== entry.generation || context().userId !== entry.actor); // CHANGE
            if (entry.waitingLogin && !sharingDisposed && !stale) continue; // CHANGE: login restoration establishes the actor; disposal and file replacement still settle immediately.
            if (!error && !stale && (classifiedFile !== entry.file || entry.actor && isCollaborative() && (!graph.__trellisSharedPolicy || explicitMode && viewIdentity !== entry.actor))) continue; // NEW
            openingWaiters.delete(entry); // NEW
            if (error || stale) entry.reject(error || new Error('The user or document changed during opening.')); else entry.resolve(); // NEW
        } // NEW
    } // NEW
    async function whenOpenReady() { // NEW
        if (sharingDisposed) throw new Error('The sharing editor has closed.'); // CHANGE
        const current = file(); // CHANGE
        return new Promise((resolve, reject) => { // NEW
            const entry = { file: current, waitingLogin: true, resolve, reject }; openingWaiters.add(entry); // CHANGE: own the waiter before awaiting login.
            Promise.resolve().then(() => { // CHANGE
                if (!openingWaiters.has(entry)) return; // CHANGE
                if (sharingDisposed || file() !== current) throw new Error('The garden changed during opening.'); // CHANGE
                return users()?.whenLoginRestored?.(); // CHANGE
            }).then(() => { // CHANGE
                if (!openingWaiters.has(entry)) return; // CHANGE
                if (sharingDisposed || file() !== current) throw new Error('The garden changed during opening.'); // CHANGE
                entry.waitingLogin = false; entry.generation = contextGeneration; entry.actor = context().userId; // CHANGE: retain the existing post-login actor binding.
                settleOpeningReady(); if (openingWaiters.has(entry)) void refresh(); // CHANGE
            }).catch(error => { if (openingWaiters.delete(entry)) reject(error); }); // CHANGE
        }); // NEW
    } // NEW
    function invalidateDocumentReady(error) { // NEW: obsolete waiters fail immediately, even if their old request never returns.
        if (documentReady && !documentReady.settled) { documentReady.settled = true; documentReady.reject(error || new Error('The user or document changed during initialization.')); } // NEW
        documentReady = null; settleOpeningReady(error); // CHANGE
    } // NEW
    function settleDocumentReady(error) { // NEW
        settleOpeningReady(error); // NEW: completion is independent of stricter starter authentication and history import.
        const entry = documentReady; if (!entry || entry.settled || entry.actor === null) return; // NEW
        if (file() !== entry.file || contextGeneration !== entry.generation || context().userId !== entry.actor) error = new Error('The user or document changed during initialization.'); // NEW
        if (!error && info?.managed && !entry.actor) error = new Error('Log in before initializing this garden project.'); // NEW
        if (!error && (classifiedFile !== entry.file || isCollaborative() && (!graph.__trellisSharedPolicy || explicitMode && viewIdentity !== entry.actor))) return; // CHANGE
        entry.settled = true; // NEW
        if (error) { entry.error = error; entry.reject(error); } else entry.resolve({ file: entry.file, userId: entry.actor, diagramId: context().diagramId, generation: entry.generation, managed: !!info?.managed }); // NEW
    } // NEW
    // A successful open can outlive a rejected starter edit. Re-read the
    // coordinator's accepted policy on Retry without replacing the open model.
    async function refreshStarterPermissions(current, actor, generation) {
        const active = () => !sharingDisposed && file() === current && current.__trellisStarterSetup &&
            contextGeneration === generation && context().userId === actor;
        const changed = new Error('The project or signed-in user changed. Reopen the project from Garden Projects.');
        if (!active()) throw changed;
        await refresh();
        if (!active()) throw changed;
        if (!isCollaborative()) throw new Error('Project permissions are unavailable. Reopen the project from Garden Projects.');
        const result = await coordinate({ kind: 'get' });
        if (!active() || !result) throw changed;
        if (result.ok === false) throw new Error(result.reason || 'Could not refresh project permissions. Retry garden setup.');
        return { file: current, userId: actor, diagramId: context().diagramId, generation, managed: true };
    }
    function whenDocumentReady(options) {
        if (sharingDisposed) return Promise.reject(new Error('The sharing editor has closed.')); // CHANGE
        const current = file(), actor = context().userId;
        if (options?.retryStarter && current?.__trellisStarterSetup && documentReady?.settled && !documentReady.error &&
            documentReady.file === current && documentReady.generation === contextGeneration && documentReady.actor === actor) {
            return refreshStarterPermissions(current, actor, contextGeneration);
        }
        if (documentReady && !documentReady.error && documentReady.file === current && documentReady.generation === contextGeneration && (documentReady.actor === null || documentReady.actor === actor)) return documentReady.promise; // NEW
        invalidateDocumentReady(); // CHANGE
        const entry = { file: current, generation: contextGeneration, actor: null, settled: false }; // NEW
        entry.promise = new Promise((resolve, reject) => { entry.resolve = resolve; entry.reject = reject; }); documentReady = entry; // NEW
        Promise.resolve().then(async () => { // NEW
            await users()?.restorePortableLogin?.(); // NEW
            if (file() !== current || contextGeneration !== entry.generation || documentReady !== entry) throw new Error('The document changed during initialization.'); // NEW
            entry.actor = context().userId; // NEW
            if (info?.managed && !entry.actor) throw new Error('Log in before initializing this garden project.'); // NEW
            settleDocumentReady(); if (!entry.settled) await refresh(); // NEW
        }).catch(error => { if (!entry.settled) { entry.settled = true; entry.error = error; entry.reject(error); } }); // NEW
        return entry.promise; // NEW
    } // NEW
    async function refresh() {
        if (sharingDisposed) return; // CHANGE
        if (refreshing) { const generation = contextGeneration; await refreshFinished; if (generation === contextGeneration && file() && (classifiedFile !== file() || explicitMode && isCollaborative() && context().userId && viewIdentity !== context().userId)) return refresh(); return; } // CHANGE: a previous document or user's refresh cannot initialize the next view.
        const openedFile = file(), generation = contextGeneration; // NEW
        refreshing = true; let failure = null; // CHANGE
        refreshFinished = new Promise(resolve => { finishRefresh = resolve; }); // NEW
        try {
            await synchronizeContext();
            if (sharingDisposed || file() !== openedFile || generation !== contextGeneration) return; // NEW
            const current = context();
            if (!current.diagramPath) {
                // The library can open a standalone document directly from local storage.
                info = openedFile?.__trellisLocalGarden ? { managed: false, localOnly: true } : null;
                lastStatus = null; classifiedFile = openedFile; settleDocumentReady(); announce(); return;
            }
            const result = await bridge.getStatus();
            if (sharingDisposed || file() !== openedFile || generation !== contextGeneration) return; // NEW
            const entry = (result.canvases || []).find(canvas => pathKey(canvas.diagramPath) === pathKey(current.diagramPath)); // CHANGE
            if (!entry) { if (classifiedFile !== openedFile || !info?.managed) info = null; lastStatus = null; classifiedFile = openedFile; settleDocumentReady(); announce(); return; } // CHANGE: an owner temporarily missing its known project reports uncertainty, not sharing disabled.
            const nextInfo = await bridge.getSyncthingShareInfo({ diagramPath: current.diagramPath }); // CHANGE
            if (sharingDisposed || file() !== openedFile || generation !== contextGeneration) return; // CHANGE
            const assetContextChanged = info?.assetBaseUrl !== nextInfo.assetBaseUrl; info = nextInfo; if (file() && (info.managed || info.localOnly)) file().__trellisDisableDrafts = true; // CHANGE
             graph.__trellisProjectFormat = info.managed ? 2 : 1; window.TrellisContentPolicy?.setAssetBase(info?.assetBaseUrl); // CHANGE
            if (assetContextChanged) refreshManagedImages(); // CHANGE: unchanged context must not refresh the complete graph.
            lastStatus = entry; classifiedFile = openedFile; // CHANGE
            assetAvailability = entry.state; // CHANGE
            assetSequence = entry.folderSequence ?? null; // CHANGE
            if (isCollaborative() && (collaborationBaseline == null || explicitMode && viewIdentity !== current.userId) && current.userId) { // CHANGE: each authenticated user restores their remembered objects.
                const opened = file(); collaborationBaseline = opened.data; observedXml = collaborationBaseline; // NEW
                const baseline = await coordinate({ kind: explicitMode ? 'open-view' : 'get' }); // CHANGE
                if (sharingDisposed || !baseline || file() !== opened || generation !== contextGeneration) return; collaborationBaseline = baseline.xml; adoptActivity(baseline.collaboration); // CHANGE: initialization cannot replace a newer independent ownership observation.
                if (explicitMode) { // NEW
                    viewIdentity = current.userId;
                    if (baseline.xml !== opened.data && !identityJoinInProgress) applyRemote(baseline.xml, opened); // CHANGE: retain the just-proven account mutation until its explicit claim and save.
                    incoming?.setGroups(baseline.groups || []); pendingHash = baseline.collaboration?.hash; pendingReviewRevision = baseline.collaboration?.reviewRevision || 0; // CHANGE
                } // NEW
            } // NEW
            settleDocumentReady(); // NEW: history may depend on readiness; resolve before importing history.
            startBackground(); // NEW: begin independent services only after the document/user baseline is initialized.
            await importNewHistory();
            if (!sharingDisposed && generation === contextGeneration && file() === openedFile) announce(); // CHANGE
        } catch (err) { failure = err; if (!sharingDisposed && generation === contextGeneration && file() === openedFile) status(err.message + (explicitMode && /Remembered view unavailable/.test(err.message) ? ' Use Extras → Recover Remembered View.' : '')); } // CHANGE
        finally { refreshing = false; finishRefresh(); if (!sharingDisposed && generation === contextGeneration) settleDocumentReady(failure); } // CHANGE
    }
    /** Invalidate rendered managed images only when their base or download availability changes. */ // CHANGE
    function refreshManagedImages() { // CHANGE
        if (sharingDisposed) return; // CHANGE
        const states = graph.view?.states?.getValues?.(); // CHANGE
        if (!states) { graph.refresh?.(); return; } // CHANGE: compatibility with older graph integrations.
        let invalidated = false; // CHANGE
        for (const state of states) if (/assets\/[a-f0-9]{16}/.test(String(state.style?.image || '') + String(state.cell?.value?.outerHTML || state.cell?.value || ''))) { graph.view.invalidate(state.cell); invalidated = true; } // CHANGE
        if (invalidated) graph.view.validate(); // CHANGE
    } // CHANGE
    /** Apply native differences while keeping decoded incoming pages separate from live model objects. */ // CHANGE
    function applyRemote(xml, current, stat, savedDraft) {
        if (sharingDisposed) return; // CHANGE: patch from a captured save when newer local edits exist.
        if (graph.__trellisLocalView && !graph.__trellisLocalView.isApplying()) return graph.__trellisLocalView.apply(() => applyRemote(xml, current, stat, savedDraft)); // NEW: restores and reopen preserve personal folds.
        const oldUsersInternal = graph.__trellisUsersInternalChange;
        graph.__trellisSharingApplying = true;
        graph.__trellisUsersInternalChange = true;
        try {
            const nativePatch = isCollaborative() && current.patch && ui.diffPages && ui.getPagesForXml && ui.pages?.length; // CHANGE
            const pages = ui.getPagesForXml && (current.setShadowPages || nativePatch) ? ui.getPagesForXml(xml) : null; // CHANGE: decode incoming XML once.
            if (pages?.length) window.TrellisContentPolicy?.validateWorkspaceIdentity?.(ui.pages?.[0]?.getId?.(), pages[0].getId?.()); // NEW
            let changed = true; // CHANGE
            if (nativePatch) { // CHANGE
                const patches = [ui.diffPages(savedDraft ? ui.getPagesForXml(savedDraft) : ui.pages, pages)]; // CHANGE: clean updates use native live pages rather than encoding the document.
                changed = current.ignorePatches ? !current.ignorePatches(patches) : Object.keys(patches[0]).length > 0; // CHANGE
                if (changed) current.patch(patches, null, false, false); // CHANGE
            } // CHANGE
            else ui.setFileData(xml); // CHANGE: retain initial-load fallback when the native page patcher is unavailable.
            current.data = xml;
            if (isCollaborative()) { collaborationBaseline = xml; observedXml = savedDraft ? ui.getFileData() : xml; } // NEW
            current.stat = stat || current.stat;
            current.inConflictState = false;
            current.setModified(!!savedDraft); // CHANGE: a peer patch must not acknowledge newer unsaved input.
            if (current.setShadowPages && pages) current.setShadowPages(pages); // CHANGE
            if (changed && users()?.revalidateCurrentSession) users().revalidateCurrentSession(); // CHANGE
            if (changed && !savedDraft && history()?.applyRemoteBaseline) history().applyRemoteBaseline(); // CHANGE
            if (changed) remoteBaselinePending = true; // CHANGE: empty native diffs do not rebuild history baselines.
        } finally {
            graph.__trellisUsersInternalChange = oldUsersInternal;
            graph.__trellisSharingApplying = false;
        }
    }
    async function adoptCanvas(result) {
        const preferenceOwner=window.TrellisPreferences.global().bucket('native-paths',[],{global:true}); // NEW: adoption cannot resume under another person's history.
        const current = file();
        const oldPath = current.fileObject && current.fileObject.path;
        current.fileObject = { path: result.diagramPath, name: result.filename, type: 'utf-8' };
        current.title = result.filename;
        const stat=await request('fileStat', { file: result.diagramPath }); preferenceOwner.assertOwner(); // CHANGE
        if (file()!==current) throw new Error('The open project changed before sharing completed.'); // NEW
        applyRemote(result.xml, current, stat); // CHANGE
        if (oldPath && !result.retainedSource && ui.getRecent) { // CHANGE: explicit re-sharing keeps the retained source in recent files.
            const recent = ui.getRecent();
            if (Array.isArray(recent)) window.localStorage.setItem(window.TrellisPreferences.pathKey('.recent',preferenceOwner.owner), JSON.stringify(recent.filter(entry => entry.id !== oldPath || entry.mode != null)));
        }
        if (current.addToRecent) current.addToRecent();
        if (current.descriptorChanged) current.descriptorChanged();
        await synchronizeContext();
        info = result;
        queuedHistory.clear(); // NEW: pre-sharing history remains local.
        if (result.startup && !result.startup.ok) status(result.startup.reason);
        await refresh();
    }
    async function ensureManaged() {
        await synchronizeContext();
        let result = await bridge.getSyncthingShareInfo({ diagramPath: context().diagramPath });
        if (!result.ok) throw new Error(result.reason);
        if (result.localOnly) { // CHANGE: retained projects require reviewed creation of a separate current share.
            const current = file(); if (!current) throw new Error('Open the retained project before re-sharing.'); // CHANGE
            await saveCurrent(); await synchronizeContext(); // CHANGE
            const preview = await bridge.reshareCanvas({ shareId: result.shareId, operation: 'preview' }); // CHANGE
            const approved = await new Promise(resolve => ui.confirm('Create a new shared project from this saved copy and ' + preview.assetCount + ' referenced assets? The original project, assets, histories, recovery data and old sharing records will be retained. People and computers need new invitations.', () => resolve(true), () => resolve(false), 'Create new share', 'Cancel', false)); // CHANGE
            if (!approved) throw new Error('Re-sharing cancelled.'); // CHANGE
            if (file() !== current) throw new Error('The open project changed. Review re-sharing again.'); // CHANGE
            result = await bridge.reshareCanvas({ shareId: result.shareId, operation: 'commit', reviewToken: preview.reviewToken }); await adoptCanvas(result); return result; // CHANGE
        } // CHANGE
        if (result.managed) { info = result; return result; }
        // Use the editor dialog rather than a blocking browser prompt that can strand Electron input focus. // CHANGE
        const approved = await new Promise(resolve => { // NEW
            ui.confirm('Share this entire project, including people, files, and new saved versions, with approved devices? Editing permissions do not hide content. The project will move to Documents/Trellis/Shared Canvases.', // CHANGE: project terminology. // CHANGE: plain-language UI. // CHANGE: plain-language UI.
                () => resolve(true), () => resolve(false), 'Continue', 'Cancel', false); // NEW: explicit buttons always settle the setup decision.
        }); // NEW
        if (!approved) throw new Error('Sharing setup cancelled.'); // CHANGE
        const current = file();
        if (!current) throw new Error('Open a garden project before sharing.'); // CHANGE: project terminology.
        // Setup saves existing files; unsaved canvases receive their first save directly in the managed folder.
        if (current.fileObject && current.fileObject.path) await saveCurrent();
        else current.data = ui.getFileData();
        await synchronizeContext();
        result = await bridge.setupCanvas({ ...context(), protocolVersion: protocol.garden, filename: current.getTitle && current.getTitle() || 'Garden.drawio', xml: current.getData() }); // CHANGE: managed storage always uses protocol 5 and format 2.
        await adoptCanvas(result);
        return result;
    }
    async function prepareInvite(result, options = {}) { // CHANGE
        if (info?.localOnly) throw new Error(info.reason || 'Sharing is disabled for this old project.'); // CHANGE
        const current = file(), shareId = info?.shareId, generation = contextGeneration, started = window.performance.now(); // NEW
        await saveCurrent(options); // CHANGE
        await synchronizeContext(); // CHANGE
        if (file() !== current || contextGeneration !== generation || info?.shareId !== shareId) throw new Error('The project changed before preparing the invitation.'); // NEW
        try { options.onProgress?.('preparing invitation'); } catch (_) {} // NEW
        const block = await window.trellisInvitations.createProject({ shareId, inviteId: result.invite.id, code: result.code }); // CHANGE
        if (file() !== current || contextGeneration !== generation || info?.shareId !== shareId) throw new Error('The project changed before preparing the invitation.'); // NEW
        if (!block?.link) throw new Error('The invitation link could not be prepared.'); // NEW
        await releaseUnpinnedHolds(); // NEW: handing off a saved invitation must not leave its account/grant objects held by the sender.
        if (file() !== current || contextGeneration !== generation || info?.shareId !== shareId) throw new Error('The project changed before preparing the invitation.'); // NEW
        timings({ phase: 'invitation', durationMs: window.performance.now() - started }); // NEW
        return block; // CHANGE: reuse the exact exchange and its native QR code across all delivery options.
    } // CHANGE
    /** Validate retained email/copy text without saving again or changing the invitation code. */ // NEW
    async function validateInvite(result) { // NEW
        const current = file(), shareId = info?.shareId, generation = contextGeneration; // NEW
        await synchronizeContext(); // NEW
        const value = await bridge.createInviteBlock({ shareId, inviteId: result.invite.id, code: result.code }); // NEW
        if (file() !== current || generation !== contextGeneration || info?.shareId !== shareId) throw new Error('The project changed before validating the invitation.'); // NEW
        if (!value?.ok || !value.block) throw new Error(value?.reason || 'This invitation is no longer valid.'); // NEW
    } // NEW
    function historyRecorded(event) {
        const entry = event.detail;
        if (!graph.__trellisSharingApplying) remoteBaselinePending = false; // NEW: imported history must not erase a newer local edit baseline.
        if (info && info.managed && entry && entry.revision.diagramHistoryId === info.diagramId && !graph.__trellisSharingApplying) { // CHANGE
            queuedHistory.set(entry.revision.id, entry); // CHANGE
            while (queuedHistory.size > 100) queuedHistory.delete(queuedHistory.keys().next().value); // NEW: old private intermediates remain in local history, outside the save queue.
        } // NEW
    }
    function rememberPublished(id) { // NEW
        publishedIds.add(id); // NEW
        while (publishedIds.size > 100) publishedIds.delete(publishedIds.values().next().value); // NEW
    } // NEW
    async function publishSavedHistory(savedXml, checkpoint, isCurrent) { // CHANGE
        if (!info || !info.managed || graph.__trellisSharingApplying) return; // CHANGE
        const entries = checkpoint ? [checkpoint] : []; // CHANGE: a newer recorder event cannot substitute or bundle a different saved version.
        if (!entries.length) return;
        const shareId = info.shareId; // NEW
        await synchronizeContext();
        if (!isCurrent() || shareId !== info?.shareId) return; // NEW
        const savedHash = await hash(savedXml); if (!isCurrent()) return; // NEW
        const historyResult = await bridge.exportHistory({ shareId, savedHash, entries }); // CHANGE
        if (!isCurrent()) return; // NEW
        if (historyResult?.storage) graph.__ccSharedHistoryStorage = historyResult.storage; // CHANGE: preserve the last explicitly inspected disk totals.
        if (historyResult?.generation && historyResult.generation !== checkpoint.revision.generation && history()?.refresh) await history().refresh(); // CHANGE: unchanged generations do not reload the entire timeline on save.
        // CHANGE: an open storage panel must not turn ordinary publication into an archive scan; its explicit inspection refresh owns disk accounting.
        entries.forEach(entry => { rememberPublished(entry.revision.id); queuedHistory.delete(entry.revision.id); }); // CHANGE
    }
    function savedCheckpoint(entry) {
        if (!entry || publishedIds.has(entry.revision.id) || info && info.createdAt && entry.revision.timestamp < info.createdAt) return null;
        return entry; // CHANGE: main-process transport assigns the published parent directly, without traversing private revision history.
    }
    async function importNewHistory() {
        if (sharingDisposed || !info || !info.managed || importRunning || !history() || !history().importShared) return; // CHANGE
        importRunning = true;
        const capturedInfo = info, capturedFile = file(), generation = contextGeneration, owner = history(); // CHANGE
        const current = () => !sharingDisposed && generation === contextGeneration && info === capturedInfo && file() === capturedFile && history() === owner; // CHANGE
        try {
            const result = await bridge.importHistory({ shareId: capturedInfo.shareId }); // CHANGE: indexed transport heads replace lifetime receipt arrays.
            if (!current()) return; // CHANGE
            if (result.generation && result.generation !== graph.__ccImportedHistoryGeneration) { publishedIds.clear(); queuedHistory.clear(); graph.__ccImportedHistoryGeneration = result.generation; } // CHANGE
            if (owner.refreshStorage) await owner.refreshStorage(); // CHANGE: background import does not reload the entire timeline.
            if (!current()) return; // CHANGE: storage refresh can settle after native destruction.
            for (const entry of result.entries || []) { await owner.importShared(entry); if (!current()) return; rememberPublished(entry.revision.id); } // CHANGE: an obsolete importer cannot dispatch the next entry or update the retired baseline/UI.
            if (remoteBaselinePending && (result.entries || []).length && file() && !file().isModified() && history().applyRemoteBaseline) { // NEW: never replace the baseline after local work has begun.
                remoteBaselinePending = !history().applyRemoteBaseline();
            }
            if (result.errors && result.errors.length) status('Some shared history could not be imported: ' + result.errors[0].reason);
        } finally { importRunning = false; }
    }
    function installFileHooks() {
        const current = file();
        if (!current || current.__trellisSharingHooks) return;
        current.__trellisSharingHooks = true;
        const originalSave = current.save;
        const originalAutosave = current.isAutosave, originalOptional = current.isAutosaveOptional; // NEW
        current.isAutosave = function () { return !this.__trellisStarterSetup && (file() === current && isCollaborative() ? !!current.fileObject && coordinationAvailable() && !lastStatus?.pending && !['revoked', 'awaitingApproval'].includes(lastStatus?.state) : originalAutosave ? originalAutosave.apply(this, arguments) : false); }; // CHANGE
        current.isAutosaveOptional = function () { return file() === current && isCollaborative() ? false : originalOptional ? originalOptional.apply(this, arguments) : true; }; // NEW
        current.save = function () {
            const automatic = !!current.__trellisAutomaticRequest; delete current.__trellisAutomaticRequest; // NEW
            const starter = current.__trellisStarterSetup; // CHANGE
            if (starter && (arguments[7] !== starter || !starter.isCurrent?.())) { // CHANGE: only the confirmed starter can enter the managed save queue.
                if (typeof arguments[2] === 'function') arguments[2]({ message: 'Finish Garden Settings before saving this project.' }); // CHANGE
                return; // CHANGE
            } // CHANGE
            const pending = current.__trellisNamingMove || (file() === current && refreshing && refreshFinished); // CHANGE
            if (pending) {
                const args = arguments, generation = contextGeneration, actor = context().userId, revision = modelRevision;
                const login = users()?.membershipState?.().login;
                const wait = pending === refreshFinished ? boundedAccess(pending) : pending;
                wait.then(() => {
                    if (file() !== current || generation !== contextGeneration || actor !== context().userId ||
                        login !== users()?.membershipState?.().login || revision !== modelRevision)
                        throw new Error('The project, user or draft changed. Retry saving the current draft.');
                    current.__trellisAutomaticRequest = automatic;
                    current.save.apply(current, args);
                }).catch(reason => { if (typeof args[2] === 'function') args[2](reason); });
                return;
            }
            if (file() === current && isCollaborative()) { saveCollaborative(current, arguments[1], arguments[2], automatic); return; } // CHANGE
            return originalSave.apply(this, arguments);
        };
        const originalSaved = current.fileSaved;
        current.fileSaved = function () {
            const args = Array.from(arguments);
            const savedXml = args[0];
            const success = args[2];
            args[2] = function () {
                const generation = contextGeneration, actor = context().userId; // NEW
                const matches = () => file() === current && generation === contextGeneration && actor === context().userId; // NEW
                savedQueue = savedQueue.then(async function () {
                    const historyStarted = window.performance.now(); // NEW: history is measured separately from project persistence and activity.
                    let checkpoint = null; // NEW
                    // Flush stable history only if the in-memory canvas still matches the saved work.
                    if (matches() && info?.managed && pathKey(current.fileObject?.path) === pathKey(info.diagramPath) && history()?.flushForSharing && !current.isModified()) { // CHANGE: plain local files need no sharing checkpoint.
                        checkpoint = savedCheckpoint(await history().flushForSharing()); // CHANGE
                        if (!matches()) return; // NEW
                        queuedHistory.clear(); // NEW: unsaved intermediate revisions are never published.
                        if (checkpoint) queuedHistory.set(checkpoint.revision.id, checkpoint);
                    } else return;
                    const sharedXml = explicitMode ? (await coordinate({ kind: 'history-state' }))?.xml : savedXml; // NEW: history always describes the accepted project, never the stale view.
                    if (!matches() || !checkpoint || checkpoint.xml && checkpoint.xml !== sharedXml) return; // NEW: a superseding save owns its own history completion.
                    if (sharedXml) await publishSavedHistory(sharedXml, checkpoint, matches); // CHANGE
                    timings({ phase: 'history completion', durationMs: window.performance.now() - historyStarted }); // NEW
                }).catch(err => { if (matches()) status('Shared history export failed: ' + err.message); }); // CHANGE
                if (success) success.apply(this, arguments);
            };
            return originalSaved.apply(this, args);
        };
    }
    function assetUrl(reference) {
        return info && info.assetBaseUrl && /^assets\/[a-f0-9]{16}(?:\.[a-z0-9_-]+)?$/.test(reference || '') ? new URL(reference, info.assetBaseUrl).href : reference;
    }
    if (graph.getImage) { const original = graph.getImage; graph.getImage = function () { return assetUrl(original.apply(this, arguments)); }; }
    if (graph.getLabel) { // NEW: resolve copied HTML images for rendering without writing local paths into shared XML.
        const original = graph.getLabel;
        graph.getLabel = function () {
            const label = original.apply(this, arguments);
            if (!info || typeof label !== 'string' || !/src=["']assets\//i.test(label)) return label;
            const template = document.createElement('template');
            template.innerHTML = label;
            for (const image of template.content.querySelectorAll('img[src]')) image.setAttribute('src', assetUrl(image.getAttribute('src')));
            return template.innerHTML;
        };
    }
    if (ui.openLink) { const original = ui.openLink; ui.openLink = function (reference) { if (info && /^assets\//.test(reference || '')) { bridge.saveAsset({ shareId: info.shareId, relativePath: reference }).then(result => { if (!result.ok) status(result.reason); }).catch(err => status(err.message)); return; } return original.apply(this, arguments); }; }
    const originalHandleFileChange = ui.handleFileChange;
    const originalSynchronizeCurrentFile = ui.synchronizeCurrentFile; // NEW: native Synchronize/Reload must enter review rather than merging the projection.
    if (originalSynchronizeCurrentFile) ui.synchronizeCurrentFile = function () {
        if (explicitMode && isCollaborative()) return readRemote('get').then(() => incoming?.reviewAll()).catch(error => status(error.message));
        return originalSynchronizeCurrentFile.apply(this, arguments);
    }; // NEW
    if (originalHandleFileChange) ui.handleFileChange = function (curr, prev, current) { // CHANGE
        const generation = contextGeneration, deliver = async () => { // NEW
            if (classifiedFile !== current) await whenDocumentReady(); // NEW: an early own write must not enter the native external-conflict path.
            if (file() !== current || contextGeneration !== generation) return; // NEW
            if (!info?.managed || !current.fileObject || pathKey(current.fileObject.path) !== pathKey(info.diagramPath)) return originalHandleFileChange.call(ui, curr, prev, current); // CHANGE
            return readRemote('get', curr); // CHANGE: the main process verifies the projection and preserves unexpected external content.
        }; // NEW
        return deliver().catch(err => { if (file() === current && contextGeneration === generation) status(err.message); }); // CHANGE
    }; // CHANGE
    let updateDialog = null; // NEW
    let collaborationBaseline = null, observedXml = null, localSessionId = null, acquiring = false, editingForm = null; // NEW
    let collaboration = null, collaborationSave = Promise.resolve(), contextGeneration = 0; // NEW
    let discardQueue = Promise.resolve(), discardFailure = null, retryDiscard = null, saveFence = Promise.resolve(); const unsavedActions = [], discardingTargets = new Map(), lossCleanupTasks = new Map(), retiredClaims = new Set(); // CHANGE
    const coordinationAvailable = () => info?.editingAvailability?.available !== false && lastStatus?.editingAvailability?.available !== false; // NEW: connection loss alone does not disable the local coordinator.
    const isCollaborative = () => !!(info && protocol.supportedGardens.includes(info.protocolVersion) && bridge.collaborationAction); // NEW
    /** Verify recovery against accepted content independently of the remembered/displayed graph. */ // CHANGE
    function editorRecoverySource(verify, descriptor) { // CHANGE
        const current = file(), generation = contextGeneration, actor = context().userId; // CHANGE
        if (!verify) return { localXml: ui.getFileData(), acceptedXml: collaborationBaseline || current.data }; // CHANGE
        const valid = () => file() === current && generation === contextGeneration && actor === context().userId; // CHANGE
        return (async () => { // CHANGE
            await discardQueue; if (!valid()) throw new Error('The project or author changed.'); if (discardFailure) throw discardFailure; // CHANGE
            const pageId = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || ''; if (pageId !== descriptor.pageId) throw new Error('Open the original diagram page and retry restoration.'); // CHANGE: leaving a page does not revoke access or destroy its retained draft.
            const result = await coordinate({ kind: 'history-state' }); // CHANGE: reuse the authenticated accepted-state reader without applying incoming content.
            if (!valid()) throw new Error('The project or author changed.'); // CHANGE
            if (!result?.ok || typeof result.xml !== 'string') throw new Error('Current scheduling data could not be verified.'); // CHANGE
            if (bridge.activityAction) await refreshActivity(); if (!valid()) throw new Error('The project or author changed.'); // CHANGE
            const key = JSON.stringify([descriptor.pageId, descriptor.targetId]), cell = resolveEditorCell(key), policy = users(); // CHANGE
            let allowed = !!cell; // CHANGE: recovery must use the same authority as opening the original editor.
            if (cell && descriptor.mode === 'bed' && policy?.getBedSchedulingDecision) allowed = policy.getBedSchedulingDecision(cell).allowed; // NEW
            else if (cell && (descriptor.mode === 'bed' || descriptor.kind === 'year-planner')) allowed = policy?.canEditCell?.(cell) !== false; // CHANGE
            else if (cell) allowed = policy?.canManagePlanting?.(cell) !== false; // CHANGE
            const blocked = collaboration?.holds?.some(hold => hold.sessionId !== localSessionId && (hold.key === key || hold.key === '*')); // CHANGE
            return { localXml: ui.getFileData(), acceptedXml: result.xml, exists: !!cell, allowed, blocked: blocked ? 'Another person is editing this object. Try again shortly.' : '' }; // CHANGE
        })(); // CHANGE
    } // CHANGE
    const holdEditors = window.TrellisEditingHolds?.create(ui, { isCollaborative, status, renderRecovery: renderRecoveryStatus, openCurrentRecovery, recoverySource: editorRecoverySource, logicalTarget: logicalObjectKey, claim: targets => coordinate({ kind: 'claim', targets }), release: (targets, options = { automatic: true }) => releaseHolds(targets, options), lose: loseEditorHolds, refresh: bridge.activityAction ? refreshActivity : undefined, targetState: objectFingerprint, validate: async targets => { await discardQueue; if (discardFailure) throw discardFailure; if (targets.some(key => { try { return isPendingCell(graph.getModel().getCell(JSON.parse(key)[1])); } catch (_) { return false; } })) throw new Error('Refresh this object before starting another edit.'); } }); // CHANGE: acquisition waits until terminal claims and affected actions have been retired.
    function describeStatus(state = lastStatus) { // NEW
        if (info?.localOnly || state?.localOnly) return 'Local only · Sharing off'; // CHANGE
        if (!state) return info?.managed ? 'Checking connection' : 'Not shared'; // CHANGE: missing transport observations do not reclassify managed projects.
        if (state.pending) return 'Awaiting approval'; // NEW
        if (state.state === 'revoked' || state.revoked) return 'Access removed'; // NEW: an intentional pause never hides removed access.
        if (state.state !== 'unavailable' && state.paused) return 'Paused'; // NEW: global pause is independent of the cached transport state.
        if (info && protocol.supportedGardens.includes(info.protocolVersion) && ['upToDate', 'syncing'].includes(state.state) && (state.connectedPeers ?? state.connectedCollaborators) === 0) return 'Working locally'; // CHANGE: a failed service must remain distinguishable from healthy local work.
        return ({ upToDate: 'Up to date', syncing: 'Syncing', paused: 'Paused', awaitingApproval: 'Awaiting approval', revoked: 'Access removed', unavailable: 'Unavailable' })[state.state] || 'Checking connection'; // CHANGE
    } // NEW
    /** Count confirmed canvas sessions, not connected computers or activity on selected objects. */ // CHANGE
    function canvasPeople() { // CHANGE
        const actor = users()?.getCurrentUser?.(), directory = new Map((users()?.listUsers?.() || []).map(person => [person.id, person])); // CHANGE
        if (!actor?.id) return { summary: 'Sign in to see who has this garden project open.', people: [] }; // CHANGE: project terminology.
        const people = new Map([[actor.id, { id: actor.id, name: directory.get(actor.id)?.name || actor.name || 'Unknown user', local: true }]]); // CHANGE
        const available = Array.isArray(collaboration?.sessions); // CHANGE
        for (const session of available ? collaboration.sessions : []) { // CHANGE
            if (session.online === true && session.userId && !people.has(session.userId)) people.set(session.userId, { id: session.userId, name: directory.get(session.userId)?.name || 'Unknown user' }); // CHANGE
        } // CHANGE
        return { summary: available ? people.size + (people.size === 1 ? ' person' : ' people') + ' with this project open' : 'People status unavailable', people: [...people.values()].sort((a, b) => Number(!!b.local) - Number(!!a.local) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id)) }; // CHANGE: project terminology.
    } // CHANGE
    /** Save errors belong to this window; another session's pending notice is not local save authority. */ // CHANGE
    function canvasSaveStatus() { // CHANGE
        const current = file(), state = backgroundFile === current ? background?.getSaveStatus?.().state : null; // CHANGE
        if (current?.__trellisConflict || state === 'conflict') return { text: 'Local changes need conflict review.', action: 'review', label: 'Review changes' }; // CHANGE
        if (state === 'saving' || current?.__trellisCollaborativeSaving) return { text: 'Saving local changes…' }; // CHANGE
        if (state === 'failed') return { text: 'Local save failed. Your changes are still pending.', action: 'save', label: 'Retry save' }; // CHANGE
        return { text: current?.isModified() ? 'Changes are waiting to be saved locally.' : 'Local changes are saved.' }; // CHANGE
    } // CHANGE
    /** Green describes normal operation, including transfers; it never certifies remote delivery. */ // NEW
    function getSyncSummary() { // NEW
        const local = canvasSaveStatus(), state = lastStatus, localOnly = info?.localOnly || state?.localOnly || classifiedFile === file() && !info?.managed; // NEW
        const peers = state && Object.prototype.hasOwnProperty.call(state, 'connectedPeers') ? state.connectedPeers : state?.connectedCollaborators; // NEW: explicit unknown computer counts must not fall back to counts of people.
        const connectionText = localOnly ? 'Sharing is off.' : peers == null ? 'Connected computers: unknown.' : peers === 0 ? 'No other computers are connected.' : peers + (peers === 1 ? ' other computer is connected.' : ' other computers are connected.'); // NEW
        let tone = 'yellow', statusText = 'Checking connection'; // NEW
        if (local.action) { tone = 'red'; statusText = local.action === 'review' ? 'Changes need conflict review' : 'Local save failed'; } // NEW
        else if (!localOnly && (state?.revoked || info?.revoked || state?.state === 'revoked' || state?.state === 'unavailable')) { tone = 'red'; statusText = state?.revoked || info?.revoked || state?.state === 'revoked' ? 'Access removed' : 'Sync unavailable'; } // NEW
        else if (!localOnly && (state?.pending || state?.state === 'awaitingApproval')) statusText = 'Awaiting approval'; // NEW
        else if (!localOnly && (state?.paused || state?.state === 'paused')) statusText = 'Sync paused'; // NEW
        else if (!localOnly && collaboration?.pending) statusText = 'Waiting for missing change records'; // NEW
        else if (localOnly) { tone = 'white'; statusText = 'Local only'; } // NEW
        else if (['upToDate', 'syncing'].includes(state?.state) && peers != null) { tone = peers === 0 ? 'white' : 'green'; statusText = peers === 0 ? 'Working locally' : state.state === 'syncing' ? 'Syncing normally' : 'Up to date'; } // NEW
        const reason = localOnly ? info?.reason : !local.action && (tone === 'red' || tone === 'yellow') ? state?.reason : ''; // NEW
        return { tone, statusText, saveText: local.text, connectionText, reason: reason || '', canShowDetails: !!info?.managed }; // NEW
    } // NEW
    /** Release document listeners without stealing focus from an outside click or navigation. */ // NEW
    function closeSyncPopover(restoreFocus = false) { // NEW
        if (!syncPopover) return; // NEW
        const entry = syncPopover; syncPopover = null; entry.cleanup(); entry.panel.remove(); entry.anchor.setAttribute('aria-expanded', 'false'); entry.anchor.removeAttribute('aria-controls'); // NEW
        if (restoreFocus && entry.anchor.isConnected) entry.anchor.focus(); // NEW
    } // NEW
    /** Keep a detached status surface inside the window at every zoom and toolbar position. */ // NEW
    function positionSyncPopover() { // NEW
        if (!syncPopover) return; // NEW
        const { anchor, panel } = syncPopover, rect = anchor.getBoundingClientRect(); // NEW
        panel.style.maxWidth = Math.max(0, window.innerWidth - 16) + 'px'; panel.style.maxHeight = Math.max(0, window.innerHeight - 16) + 'px'; // NEW
        const bounds = panel.getBoundingClientRect(); // NEW
        panel.style.left = Math.max(8, Math.min(rect.right - bounds.width, window.innerWidth - bounds.width - 8)) + 'px'; // NEW
        panel.style.top = Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - bounds.height - 8)) + 'px'; // NEW
    } // NEW
    /** Preserve controls and focus when transport and save observations update independently. */ // NEW
    function updateSyncPopover() { // NEW
        if (!syncPopover) return; // NEW
        const entry = syncPopover; // NEW
        if (!entry.anchor.isConnected || entry.current !== file() || entry.generation !== contextGeneration || entry.actor !== context().userId) { closeSyncPopover(); return; } // NEW
        const summary = getSyncSummary(); // NEW
        const summaryKey = JSON.stringify(summary); if (entry.summaryKey === summaryKey) return; entry.summaryKey = summaryKey; // NEW: unchanged heartbeats must not rewrite live regions or force layout.
        for (const key of ['statusText', 'saveText', 'connectionText', 'reason']) if (entry[key].textContent !== summary[key]) entry[key].textContent = summary[key]; // NEW
        entry.reason.hidden = !summary.reason; entry.details.hidden = !summary.canShowDetails; // NEW
        entry.statusText.style.color = summary.tone === 'red' ? 'var(--trellis-red,#b91c1c)' : summary.tone === 'yellow' ? 'var(--trellis-warning,#92400e)' : 'var(--trellis-surface-ink,#111827)'; // NEW
        positionSyncPopover(); // NEW
    } // NEW
    /** Toggle a small status dialog; detailed management continues through the existing dialog. */ // NEW
    function toggleSyncPopover(anchor) { // NEW
        if (syncPopover?.anchor === anchor) { closeSyncPopover(true); return; } // NEW
        closeSyncPopover(); if (!anchor?.isConnected) return; // NEW
        const panel = document.createElement('section'); panel.id = 'trellis-sync-status-popover'; panel.className = 'trellis-surfaces'; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Sync status'); panel.tabIndex = -1; // NEW
        panel.style.cssText = 'position:fixed;width:320px;overflow:auto;box-sizing:border-box;padding:14px;border:1px solid var(--trellis-control-border,#9ca3af);border-radius:6px;background:var(--trellis-surface-base,#fff);color:var(--trellis-surface-ink,#111827);box-shadow:0 8px 20px rgba(0,0,0,.18);font:13px Arial,sans-serif;z-index:' + GRAPH_OVERLAY_Z.CONTROL_TOP + ';'; // NEW
        const live = document.createElement('div'); live.setAttribute('aria-live', 'polite'); live.setAttribute('aria-atomic', 'true'); panel.appendChild(live); // NEW
        const entry = { anchor, panel, current: file(), generation: contextGeneration, actor: context().userId }; // NEW
        for (const key of ['statusText', 'saveText', 'connectionText', 'reason']) { const row = document.createElement('p'); row.dataset.syncRow = key; row.style.cssText = 'margin:0 0 8px;line-height:1.5;overflow-wrap:anywhere;'; if (key === 'statusText') row.style.fontWeight = 'bold'; live.appendChild(row); entry[key] = row; } // NEW
        entry.details = button('More details…', async () => { closeSyncPopover(true); await showSharingDialog(); }, panel, 'open'); // NEW
        entry.details.style.cssText = 'border:0;background:transparent;color:var(--trellis-button-ink,var(--trellis-blue,#1d4ed8));text-decoration:underline;cursor:pointer;padding:0;margin:4px 0 0;font:inherit;'; // NEW: use the shared navigation color in both themes.
        const outside = event => { if (!panel.contains(event.target) && !anchor.contains(event.target)) closeSyncPopover(); }; // NEW
        const escape = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); closeSyncPopover(true); } }; // NEW
        for (const type of ['pointerdown', 'click', 'keydown']) panel.addEventListener(type, event => event.stopPropagation()); // NEW: native popover controls must not invoke canvas shortcuts.
        document.addEventListener('pointerdown', outside, true); document.addEventListener('focusin', outside, true); document.addEventListener('keydown', escape, true); // NEW
        window.addEventListener('resize', positionSyncPopover); window.addEventListener('scroll', positionSyncPopover, true); // NEW
        entry.cleanup = () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('focusin', outside, true); document.removeEventListener('keydown', escape, true); window.removeEventListener('resize', positionSyncPopover); window.removeEventListener('scroll', positionSyncPopover, true); }; // NEW
        syncPopover = entry; document.body.appendChild(panel); anchor.setAttribute('aria-haspopup', 'dialog'); anchor.setAttribute('aria-expanded', 'true'); anchor.setAttribute('aria-controls', panel.id); updateSyncPopover(); panel.focus(); // NEW
    } // NEW
    /** Set the tone with the message, including when a dialog recovers. */ // NEW
    function dialogFeedback(node, text, tone) { // NEW
        node.style.color = tone === 'error' ? 'var(--trellis-red,#b91c1c)' : tone === 'warning' ? 'var(--trellis-warning,#92400e)' : ''; // NEW
        node.textContent = text; // NEW
    } // NEW
    function note(panel, text) { const p = document.createElement('p'); p.textContent = text; p.style.cssText = 'line-height:1.5;color:var(--trellis-surface-muted,#4b5563);margin:10px 0;'; panel.appendChild(p); return p; } // NEW
    function button(label, handler, parent, variant = 'open', tooltip) { // CHANGE: every action uses the existing semantic style contract. // CHANGE: P2 tooltip scope and prerequisites.
        const element = document.createElement('button'); element.type = 'button'; element.textContent = label; if (tooltip) element.title = tooltip; // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
        if (window.Trellis && window.Trellis.ui && window.Trellis.ui.applyButtonStyle) window.Trellis.ui.applyButtonStyle(element, variant); // NEW
        else { const color = { open: '#2563eb', add: '#188038', close: '#b91c1c', danger: '#b91c1c', neutral: '#6b7280' }[variant]; element.style.cssText = 'padding:6px 10px;border:1px solid ' + color + ';border-radius:6px;background:var(--trellis-surface-base,#fff);color:' + color + ';cursor:pointer;'; } // NEW
        element.style.margin = '4px 6px 4px 0'; // NEW
        element.addEventListener('click', async () => { // CHANGE
            if (element.disabled) return; const panel = element.closest('[role="dialog"]'), restoreActivityFocus = element.hasAttribute('data-activity-action') && document.activeElement === element; element.disabled = true; // CHANGE: native Chromium drops focus when an activity control becomes disabled.
            try { await handler(); } catch (err) { const target = panel && panel.querySelector('[data-status]'); if (target && panel.isConnected) { dialogFeedback(target, err.message, 'error'); target.setAttribute('role', 'alert'); } else status(err.message); } // CHANGE
            finally { if (element.isConnected && element.dataset.keepDisabled !== 'true') element.disabled = false; if (restoreActivityFocus && panel?.isConnected && document.activeElement === document.body) (element.isConnected && !element.hidden && !element.disabled ? element : panel.querySelector('[data-activity-close]'))?.focus(); } // CHANGE: restore activity focus after completion unless the user moved it elsewhere.
        }); // CHANGE
        parent.appendChild(element); return element; // CHANGE
    } // CHANGE
    function closeDialog() { // NEW
        if (!dialog || dialog.__submitting) return; const previous = dialog.__previousFocus, onClose = dialog.__onClose; dialog.remove(); dialog = null; updateDialog = null; onClose?.(); // CHANGE
        if (previous && previous.isConnected && previous.focus) previous.focus(); // NEW
    } // NEW
    function showDialog(title, back) { // CHANGE
        const previous = dialog && dialog.__previousFocus || document.activeElement; if (dialog) dialog.remove(); updateDialog = null; // CHANGE
        dialog = document.createElement('div'); dialog.__previousFocus = previous; dialog.className = 'trellis-collaboration-dialog'; // CHANGE
        dialog.classList.add('trellis-surfaces'); // NEW: shared surface hierarchy.
        dialog.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:2147483100;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;'; // CHANGE
        const panel = document.createElement('section'); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-label', title); panel.tabIndex = -1; // NEW
        panel.style.cssText = 'width:640px;max-width:100%;max-height:calc(100vh - 32px);overflow:auto;background:var(--trellis-surface-base,#fff);color:var(--trellis-surface-ink,#111827);border:1px solid var(--trellis-surface-border,#d1d5db);border-radius:8px;padding:20px;font:13px Arial;box-sizing:border-box;box-shadow:0 12px 40px #0003;'; // CHANGE
        const header = document.createElement('div'); header.style.cssText = 'display:flex;justify-content:space-between;gap:12px;align-items:center;'; // CHANGE
        const heading = document.createElement('h2'); heading.textContent = title; heading.style.cssText = 'font-size:19px;margin:0;flex:1;'; // CHANGE
        if (back) button('Back', back, header, 'neutral'); header.appendChild(heading); button('Close', closeDialog, header, 'close').dataset.activityClose = ''; panel.appendChild(header); // CHANGE: a disappearing activity action can return keyboard focus to Close.
        const message = document.createElement('p'); message.dataset.status = ''; message.setAttribute('role', 'status'); message.setAttribute('aria-live', 'polite'); panel.appendChild(message); // CHANGE
        dialog.appendChild(panel); document.body.appendChild(dialog); // CHANGE
        for (const type of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'click', 'dblclick', 'keypress', 'keyup']) dialog.addEventListener(type, e => e.stopPropagation()); // NEW
        dialog.addEventListener('keydown', e => { // CHANGE
            e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); closeDialog(); return; } // CHANGE
            if (e.key === 'Tab') { const controls = [...panel.querySelectorAll('button,input,textarea,select,summary,a[href],[tabindex="0"]')].filter(n => !n.disabled && !n.closest('[hidden]') && (!n.closest('details:not([open])') || n.tagName === 'SUMMARY' && !n.parentElement.parentElement.closest('details:not([open])'))); const first = controls[0], last = controls[controls.length - 1]; if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) { e.preventDefault(); last?.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); } } // NEW
        }); // CHANGE
        window.setTimeout(() => { if (panel.isConnected) (panel.querySelector('input,textarea,select') || panel).focus(); }, 0); return panel; // CHANGE
    } // CHANGE
    function field(panel, label, multiline) { // CHANGE
        const wrapper = document.createElement('label'); wrapper.textContent = label; wrapper.style.cssText = 'display:block;margin:14px 0;line-height:1.4;'; // CHANGE
        const input = document.createElement(multiline ? 'textarea' : 'input'); input.style.cssText = 'display:block;box-sizing:border-box;width:100%;margin-top:6px;padding:8px;border:1px solid var(--trellis-control-border,#9ca3af);border-radius:6px;font:13px Arial;'; // CHANGE
        if (multiline) { input.rows = 4; input.style.resize = 'vertical'; } wrapper.appendChild(input); panel.appendChild(wrapper); return input; // CHANGE
    } // CHANGE
    function details(panel, title) { const d = document.createElement('details'), summary = document.createElement('summary'); summary.textContent = title; d.appendChild(summary); d.dataset.trellisSurface = 'inset'; summary.dataset.trellisSurface = 'header'; d.style.cssText = 'margin:16px 0;padding-top:12px;'; panel.appendChild(d); return d; } // CHANGE: shared inset surfaces keep native disclosure behavior.
    function copyBlock(panel, label, value) { // NEW
        const block = field(panel, label, true); block.value = value; block.readOnly = true; // NEW
        button('Copy', async () => { try { await window.navigator.clipboard.writeText(value); dialogFeedback(panel.querySelector('[data-status]'), 'Copied.'); } catch (_) { block.focus(); block.select(); throw new Error('Copy was unavailable. The complete text is selected; use your copy shortcut.'); } }, panel, 'add'); return block; // NEW
    } // NEW
    function showJoinDialog() { window.TrellisGardenHome.showProjects(ui, { focus: 'join' }); } // CHANGE
    function showAddComputer() { // CHANGE
        const panel = showDialog('Connect another computer', showSharingDialog); // CHANGE
        note(panel, 'Sign in with your existing Trellis identity on the new computer. Approved project access then follows your identity.'); // CHANGE
        window.TrellisConnections.mount(panel, { role: 'author' }); // CHANGE
    } // CHANGE
    function showApproveComputer() { window.TrellisInvitations.inbox(ui); } // CHANGE
    /** Render inert computer rows separately from mounted inputs and actions. */ // NEW
    function renderCoordinationBackups(groups, snapshot, expanded) { // NEW
        for (const [source, group] of Object.entries(groups)) { // NEW
            const entries = snapshot.backups.filter(item => item.source === source); // NEW
            if (group.section) group.section.hidden = source === 'hosted' && snapshot.current.source === 'hosted' && !entries.length; // NEW
            group.title.textContent = (source === 'project' ? 'Garden project' : source === 'community' ? 'Community' : 'Hosted') + ' · ' + entries.length + (entries.length === 1 ? ' backup' : ' backups'); // NEW
            const fingerprint = JSON.stringify([entries, expanded.has(source)]); if (group.fingerprint === fingerprint) continue; group.fingerprint = fingerprint; // NEW
            group.rows.replaceChildren(); // NEW
            for (const item of expanded.has(source) ? entries : entries.slice(0, 3)) { // NEW
                const row = document.createElement('div'); row.className = 'trellis-coordination-backup'; row.dataset.backupDevice = item.deviceId; // NEW
                const computer = document.createElement('span'); computer.textContent = '#' + item.rank + ' ' + item.name + ' · ' + item.computer; computer.title = (item.roles || []).join(', '); // NEW
                const readiness = document.createElement('span'); readiness.textContent = item.ready ? 'Ready' : item.connected === true ? 'Checking readiness' : item.connected === false ? 'Offline' : 'Connection unknown'; // NEW
                readiness.style.color = item.ready ? 'var(--trellis-green,#188038)' : ''; // NEW
                const uptime = document.createElement('span'); uptime.textContent = item.percent == null ? 'No history' : item.percent.toFixed(1) + '%' + (item.provisional ? ' · limited history' : ''); // NEW // CHANGE: plain-language UI.
                uptime.title = Math.floor(item.covered / 86400000) + ' days accounted for · ' + (item.reportedAt ? 'Reported ' + new Date(item.reportedAt).toLocaleString() : 'No report received'); // NEW
                row.append(computer, readiness, uptime); group.rows.appendChild(row); // NEW
            } // NEW
            if (!entries.length) note(group.rows, source === 'community' && !snapshot.policy.community ? 'Community backups are disabled.' : 'No eligible backups.'); // NEW
            group.more.hidden = entries.length <= 3; group.more.textContent = expanded.has(source) ? 'Show fewer' : 'Show all ' + entries.length; // NEW
        } // NEW
    } // NEW
    /** Coverage reuses the existing authenticated collaboration action and inert copy/paste controls. */ // NEW
    function showHostedCoverage(snapshot) { // NEW
        const panel = showDialog('Project hosting', showSharingDialog), hosting = snapshot.hosting || { state: 'not-enrolled' }; // NEW // CHANGE: plain-language UI.
        const openedFile = file(), openedGeneration = contextGeneration, openedUser = context().userId, openedShare = info.shareId; // NEW
        async function coverageAction(input) { // NEW
            const active = () => panel.isConnected && file() === openedFile && contextGeneration === openedGeneration && context().userId === openedUser && info?.shareId === openedShare; // NEW
            if (!active()) throw new Error('Project or author changed. Reopen hosting coverage.'); // NEW
            const result = await coordinate({ kind: 'coordination', shareId: openedShare, expectedUserId: openedUser, ...input }); // NEW
            if (!active()) throw new Error('Project or author changed during hosting preparation.'); return result; // NEW
        } // NEW
        panel.style.width = '1040px'; // NEW
        const summary = note(panel, hosting.state === 'grace' ? 'Coverage is in its 14-day grace period. ' + Math.max(0, Math.ceil((hosting.endsAt - Date.now()) / 86400000)) + ' days remaining.' : hosting.state === 'active' ? 'Coverage active for this shared project.' : hosting.state === 'retained' ? 'Hosting stopped. The hosted copy is kept for recovery for 30 days.' : 'No active hosted project coverage.'); // NEW // CHANGE: plain-language UI.
        summary.style.cssText = 'font-weight:bold;padding:14px;border-radius:6px;background:' + (hosting.state === 'grace' ? 'var(--trellis-surface-warning,#fff3d6)' : 'var(--trellis-surface-section,#f6f4ed)') + ';'; // CHANGE
        const grid = document.createElement('div'); grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:16px;margin:16px 0;'; panel.appendChild(grid); // NEW
        const coverage = document.createElement('section'), copy = document.createElement('section'); for (const card of [coverage, copy]) { card.className = 'trellis-coordination-card'; card.style.cssText = 'padding:14px;min-width:0;'; card.dataset.trellisSurface = 'section'; grid.appendChild(card); } // NEW
        const coverageTitle = document.createElement('h3'); coverageTitle.style.margin = '0 0 12px'; coverageTitle.textContent = 'Coverage'; coverage.appendChild(coverageTitle); // NEW
        note(coverage, 'Applies to: This shared project'); note(coverage, 'Collaborators: All authorized project members'); note(coverage, 'Community membership: Not required'); note(coverage, 'Hosting: ' + (hosting.enabled ? 'Enabled' : 'Not enabled')); // NEW // CHANGE: plain-language UI.
        note(coverage, 'Community hosting is free. Hosting this project requires separate project coverage.'); // NEW
        if (snapshot.current.source === 'hosted') note(coverage, 'Choose a ready backup computer in Sharing settings before turning off hosting.'); // NEW // CHANGE: plain-language UI.
        const copyTitle = document.createElement('h3'); copyTitle.style.margin = '0 0 12px'; copyTitle.textContent = 'Hosted copy'; copy.appendChild(copyTitle); // NEW
        const copyStatus = note(copy, 'Hosted copy: ' + (({ synchronized: 'Synchronized', 'catching-up': 'Catching up', unavailable: 'Unavailable' })[hosting.synchronization] || 'Not enrolled')); copyStatus.style.fontWeight = 'bold'; // NEW
        if (hosting.synchronization === 'synchronized') copyStatus.style.color = 'var(--trellis-success,#08723a)'; // NEW
        if (hosting.lastVerifiedAt) note(copy, 'Last verified hosted acknowledgement: ' + new Date(hosting.lastVerifiedAt).toLocaleString()); // CHANGE
        note(copy, 'Sharing supported by: ' + (snapshot.current.source === 'hosted' ? 'Trellis hosted service' : snapshot.current.name)); note(copy, snapshot.current.source === 'hosted' ? 'Hosting: Active' : 'Hosting: Standby'); // NEW // CHANGE: plain-language UI.
        note(copy, 'Available project computers can keep saves working if hosting is offline.'); // NEW // CHANGE: plain-language UI.
        const lifecycle = document.createElement('section'); lifecycle.className = 'trellis-coordination-card'; lifecycle.style.padding = '14px'; lifecycle.dataset.trellisSurface = 'section'; panel.appendChild(lifecycle); const lifecycleTitle = document.createElement('h3'); lifecycleTitle.style.margin = '0 0 12px'; lifecycleTitle.textContent = 'When coverage ends'; lifecycle.appendChild(lifecycleTitle); // NEW
        const stages = document.createElement('div'); stages.style.cssText = grid.style.cssText; stages.style.gridTemplateColumns = 'repeat(auto-fit,minmax(min(100%,220px),1fr))'; lifecycle.appendChild(stages); // NEW
        for (const [title, text] of [['1 · Grace period', 'Hosting continues for 14 days after paid coverage ends.'], ['2 · Coordination stops', 'Trellis attempts a safe handoff, then hosting stops accepting new work. Without a ready successor, shared editing waits.'], ['3 · Recovery window', 'The hosted copy is retained for 30 more days, then deleted.']]) { const stage = document.createElement('div'), heading = document.createElement('strong'); heading.textContent = title; stage.appendChild(heading); note(stage, text); stages.appendChild(stage); } // NEW // CHANGE: plain-language UI.
        note(lifecycle, 'Copies on member computers are retained.'); // NEW
        const setup = details(panel, 'Pilot enrollment and renewal'); setup.open = hosting.state !== 'active'; // NEW
        note(setup, 'The pilot administrator issues coverage through signed files. No checkout is available in the pilot.'); // NEW
        const request = button('Copy hosting request', async () => { const result = await coverageAction({ operation: 'hosting-request' }); copyBlock(setup, 'Send this request to the pilot administrator', JSON.stringify(result.enrollment, null, 2)); }, setup, 'open'); // NEW
        const offer = field(setup, 'Operator-signed coverage offer', true); offer.maxLength = 262144; // NEW
        const consentLabel = document.createElement('label'), consent = document.createElement('input'); consent.type = 'checkbox'; consentLabel.append(consent, document.createTextNode(' I approve this service processing readable project data to validate changes.')); setup.appendChild(consentLabel); // NEW
        let operationId = window.crypto.randomUUID(); offer.addEventListener('input', () => { operationId = window.crypto.randomUUID(); }); // NEW
        const approve = button('Approve coverage offer', async () => { // NEW
            if (!consent.checked) throw new Error('Approve the hosting data-processing consent first.'); // NEW
            const input = JSON.parse(offer.value), result = await coverageAction({ operation: 'hosting', hosting: input, revision: snapshot.revision, operationId }); // NEW
            if (!result.ok) throw new Error(result.reason || 'Hosting approval is waiting for acceptance.'); note(setup, 'Approval submitted. Return to collaboration to verify acceptance, then export enrollment.'); // NEW
        }, setup, 'add', "Approve this project’s hosting offer."); // NEW // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
        const enrollment = button('Export accepted enrollment', async () => { const result = await coverageAction({ operation: 'hosting-enrollment' }); if (!result.enrollment.hosting) throw new Error('Wait for accepted hosting approval first.'); copyBlock(setup, 'Send this accepted enrollment to the pilot administrator', JSON.stringify(result.enrollment, null, 2)); }, setup, 'open', "Export this project’s accepted hosting enrollment."); // NEW // CHANGE: P2 tooltip scope and prerequisites.
        const disable = button('Turn off hosting…', async () => { // NEW // CHANGE: plain-language UI.
            if (!window.confirm('Turn off hosting for this project? The hosted copy is kept for 30 days. Members keep their copies.')) return; // NEW // CHANGE: plain-language UI.
            const result = await coverageAction({ operation: 'hosting', hosting: { enabled: false }, revision: snapshot.revision, operationId: window.crypto.randomUUID() }); if (!result.ok) throw new Error(result.reason || 'Disable request is awaiting acceptance.'); showSharingDialog(); // NEW
        }, coverage, 'danger', "Review turning off hosting for this project."); // CHANGE // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
        for (const control of [request, approve, enrollment]) control.disabled = !snapshot.canManage; disable.disabled = !snapshot.canManage || !hosting.enabled; // NEW
        note(panel, 'Only project administrators may approve or disable hosting. Hosting does not grant personal editing permissions.'); // NEW
        if (hosting.operatorFingerprint) note(panel, 'Approved service fingerprint: ' + hosting.operatorFingerprint); note(panel, 'Hosting improves continuity. Changes not yet replicated may be unavailable after a device failure.'); // NEW
    } // NEW
    /** Policy forms keep their draft through heartbeat updates; status changes never recreate their controls. */ // NEW
    function mountCoordinationSettings(panel, submit, options) { // NEW
        const section = details(panel, 'Sharing settings'); section.dataset.coordinationSettings = ''; section.open = !!options.coordination; // NEW // CHANGE: plain-language UI.
        const feedback = note(section, 'Loading sharing settings…'), form = document.createElement('div'); form.className = 'trellis-coordination-policy'; section.appendChild(form); // NEW // CHANGE: plain-language UI.
        const sources = document.createElement('div'), preferences = document.createElement('div'); form.append(sources, preferences); // NEW
        note(sources, 'Backup sources'); note(sources, 'Garden project computers · Included'); // NEW
        const communityLabel = document.createElement('label'), community = document.createElement('input'); community.type = 'checkbox'; communityLabel.append(community, document.createTextNode(' Community backups')); sources.appendChild(communityLabel); // NEW
        note(sources, 'Requires project approval and community consent.'); // NEW
        const hostedLabel = document.createElement('label'), hosted = document.createElement('input'); hosted.type = 'checkbox'; hosted.disabled = true; hostedLabel.append(hosted, document.createTextNode(' Hosting')); sources.appendChild(hostedLabel); // NEW // CHANGE: plain-language UI.
        const preferenceLabel = document.createElement('label'); preferenceLabel.textContent = 'Handoff preference'; const preset = document.createElement('select'); preset.style.cssText = 'display:block;max-width:100%;margin:8px 0;padding:6px;'; preferenceLabel.appendChild(preset); preferences.appendChild(preferenceLabel); // NEW
        for (const [value, text] of [['availability', 'Most available computer'], ['project-first', 'Project computers first'], ['community-first', 'Community backups first']]) { const option = document.createElement('option'); option.value = value; option.textContent = text; preset.appendChild(option); } // NEW // CHANGE: plain-language UI.
        note(preferences, 'Availability is based on the past 30 days. New computers have limited history.'); // NEW // CHANGE: plain-language UI. // CHANGE: plain-language UI.
        const coverage = button('Manage coverage', () => { if (latest) showHostedCoverage(latest); }, sources, 'open'); // NEW
        const coverageStatus = note(sources, ''); // NEW
        let latest = null, revision = 0, dirty = false, pending = null; // NEW
        function changed() { dirty = true; if (!community.checked && preset.value === 'community-first') preset.value = 'availability'; render(latest); } // NEW
        community.addEventListener('change', changed); hosted.addEventListener('change', changed); preset.addEventListener('change', changed); // NEW
        const save = button('Save changes', async () => { // NEW
            pending ||= { policy: { community: community.checked, hosted: hosted.checked, preset: preset.value }, revision }; // NEW
            render(latest); try { const result = await submit('policy', pending); if (!result) return; pending = null; dirty = false; render(result); } catch (error) { if (!['PEER_PENDING', 'COORDINATOR_HANDOFF_PENDING'].includes(error.code)) pending = null; render(latest); throw error; } // NEW
        }, section, 'add', "Save these changes for the current project."); save.dataset.activityAction = ''; // NEW // CHANGE: P2 tooltip scope and prerequisites.
        const discard = button('Discard changes', () => { if (pending) return; dirty = false; render(latest); }, section, 'close', "Discard these unsaved changes."); // NEW // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
        const requestHeading = note(section, ''), requests = document.createElement('div'), mounted = new Map(); section.appendChild(requests); // NEW
        function render(snapshot) { // NEW
            if (!snapshot) { community.disabled = preset.disabled = save.disabled = discard.disabled = true; save.title = discard.title = 'Wait for sharing settings to load.'; return; } latest = snapshot; // NEW // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
            coverageStatus.textContent = snapshot.hosting?.state === 'active' ? 'Project coverage active' : snapshot.hosting?.state === 'grace' ? 'Coverage in 14-day grace period' : snapshot.hosting?.state === 'retained' ? 'Hosted copy retained for recovery' : 'Project coverage not enrolled'; // NEW
            if (!dirty && !pending) { community.checked = snapshot.policy.community; hosted.checked = snapshot.policy.hosted; preset.value = snapshot.policy.preset; revision = snapshot.revision; } // NEW
            for (const option of preset.options) if (option.value === 'community-first') option.disabled = !community.checked; // NEW
            hosted.disabled = !snapshot.canManage || !!pending || !snapshot.hosting?.enabled; community.disabled = preset.disabled = !snapshot.canManage || !!pending; save.disabled = !snapshot.canManage || !dirty; discard.disabled = !dirty || !!pending; // NEW
            save.dataset.keepDisabled = String(save.disabled); save.textContent = pending ? 'Confirm save' : 'Save changes'; save.title = !snapshot.canManage ? 'Only project administrators can change sharing settings.' : pending ? 'Check whether these settings were saved.' : !dirty ? 'No unsaved changes.' : 'Save preferences for switching sharing computers.'; discard.title = pending ? 'Confirm the pending settings submission before discarding another draft.' : !dirty ? 'No unsaved changes.' : 'Discard your edits and reload saved settings.'; // NEW // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
            feedback.textContent = pending ? 'Confirmation pending. Choose Confirm save to check again.' : dirty && revision !== snapshot.revision ? 'Settings changed elsewhere. Discard your edits to load the latest settings.' : dirty ? 'Unsaved changes' : snapshot.canManage ? 'Changes apply the next time sharing switches computers.' : 'Only project admins can change these settings.'; // NEW // CHANGE: plain-language UI.
            const list = snapshot.canManage ? snapshot.requests : []; requestHeading.textContent = list.length ? 'Backup requests · ' + list.length : ''; // NEW
            section.firstElementChild.textContent = 'Sharing settings' + (list.length ? ' · ' + list.length + ' pending' : ''); // NEW // CHANGE: plain-language UI.
            const ids = new Set(list.map(item => item.id)); for (const [id, row] of mounted) if (!ids.has(id)) { if (row.contains(document.activeElement)) section.firstElementChild.focus(); row.remove(); mounted.delete(id); } // NEW
            for (const request of list) { // NEW
                if (mounted.has(request.id)) continue; const row = document.createElement('div'); row.dataset.coordinationRequest = request.id; // NEW
                note(row, request.name + ' · Computer ' + request.deviceId.slice(0, 8) + ' wants to help keep sharing available.'); // NEW // CHANGE: plain-language UI.
                for (const [operation, label, variant] of [['approve', 'Approve', 'add'], ['deny', 'Deny', 'danger']]) { const control = button(label, () => submit(operation, { deviceId: request.deviceId, requestId: request.id }), row, variant, operation === 'approve' ? 'Allow this computer to support sharing.' : 'Decline this computer’s request to support sharing.'); control.dataset.activityAction = ''; } // NEW // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
                requests.appendChild(row); mounted.set(request.id, row); // NEW
            } // NEW
        } // NEW
        render(null); return { section, render }; // NEW
    } // NEW
    /** Compose one stable two-column overview with settings beneath both columns. */ // NEW
    function mountCoordinationOverview(panel, left, right, options) { // NEW
        const coordinator = document.createElement('section'); coordinator.className = 'trellis-coordination-card'; coordinator.dataset.trellisSurface = 'section'; left.prepend(coordinator); // NEW
        const heading = document.createElement('h3'); heading.textContent = 'Computer supporting sharing'; coordinator.appendChild(heading); // NEW // CHANGE: plain-language UI.
        const computer = note(coordinator, 'Loading computer…'), connection = note(coordinator, ''), uptime = note(coordinator, ''), history = note(coordinator, ''); const uptimeLabel = document.createElement('p'); uptimeLabel.textContent = 'Availability over 30 days'; uptime.after(uptimeLabel); uptime.style.fontSize = '24px'; uptime.style.fontWeight = 'bold'; // NEW // CHANGE: plain-language UI. // CHANGE: plain-language UI.
        const action = button('Offer this computer', async () => { if (!snapshot) return; await submit(action.dataset.operation); }, coordinator, 'add', "Ask an administrator to let this computer support sharing."); action.dataset.activityAction = ''; // NEW // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
        const explanation = note(coordinator, ''); explanation.dataset.coordinationActionReason = ''; // NEW
        const title = document.createElement('h3'); title.textContent = 'Backup computers'; right.appendChild(title); const preference = note(right, ''), groups = {}, expanded = new Set(); const columns = document.createElement('div'); columns.className = 'trellis-coordination-backup'; columns.style.fontWeight = 'bold'; for (const text of ['Computer', 'Readiness', '30-day availability']) { const label = document.createElement('span'); label.textContent = text; columns.appendChild(label); } right.appendChild(columns); // NEW // NEW // CHANGE: plain-language UI. // CHANGE: plain-language UI.
        for (const source of ['project', 'community', 'hosted']) { // NEW
            const group = document.createElement('section'); right.appendChild(group); const title = document.createElement('h4'); group.appendChild(title); // NEW
            const rows = document.createElement('div'); group.appendChild(rows); const more = button('Show all', () => { if (expanded.has(source)) expanded.delete(source); else expanded.add(source); if (snapshot) renderCoordinationBackups(groups, snapshot, expanded); }, group, 'open'); // NEW
            groups[source] = { section: group, title, rows, more }; // CHANGE
        } // NEW
        const hostedNote = note(right, 'Hosting switches to a preferred backup computer when ready.'); // CHANGE // CHANGE: plain-language UI.
        let snapshot = null, reading = false, lastRead = 0; const operationIds = new Map(); // NEW
        async function submit(operation, fields = {}) { // NEW
            const key = JSON.stringify([operation, fields]); if (!operationIds.has(key)) operationIds.set(key, window.crypto.randomUUID()); // NEW
            let result, failure; await runActivityAction(panel, async () => { try { result = await coordinate({ kind: 'coordination', operation, ...fields, operationId: operationIds.get(key) }); if (result?.ok === false) throw Object.assign(new Error(result.reason || 'Coordination action failed.'), { code: result.code }); } catch (error) { failure = error; throw error; } }); // NEW
            if (snapshot) render(snapshot); if (failure) throw failure; // NEW
            if (!panel.isConnected || !result?.coordination) return null; operationIds.delete(key); render(result.coordination); return result.coordination; // NEW
        } // NEW
        const settings = mountCoordinationSettings(panel, submit, options); // NEW
        function render(value) { // NEW
            if (!panel.isConnected) return; snapshot = value; // NEW
            const current = value.current; computer.textContent = current.source === 'hosted' ? 'Trellis hosted service' : current.name + ' · ' + current.computer; connection.textContent = value.draining ? 'Switching sharing computers…' : current.connected === true ? 'Available' : current.connected === false ? 'Offline' : 'Connection unknown'; // NEW // CHANGE: plain-language UI.
            uptime.textContent = current.percent == null ? 'No availability history' : current.percent.toFixed(1) + '%'; // NEW // CHANGE: plain-language UI.
            const age = current.reportedAt ? Math.max(0, Math.floor((Date.now() - current.reportedAt) / 60000)) : null; history.textContent = Math.floor(current.covered / 86400000) + ' days of history' + (current.provisional ? ' · limited history' : '') + (age === null ? '' : '\nUpdated ' + (age < 1 ? 'just now' : age < 60 ? age + ' min ago' : Math.floor(age / 60) + ' hr ago')); history.style.whiteSpace = 'pre-line'; // NEW // CHANGE: plain-language UI.
            const operation = value.self.current ? 'step-down' : value.self.withdrawn ? 'volunteer' : value.self.eligible ? 'withdraw' : 'request'; action.dataset.operation = operation; // NEW
            action.textContent = ({ 'step-down': 'Step down', volunteer: 'Volunteer again', withdraw: 'Withdraw from backups', request: value.self.request?.status === 'pending' ? 'Request pending' : 'Offer this computer' })[operation]; // NEW // CHANGE: plain-language UI.
            window.Trellis?.ui?.applyButtonStyle?.(action, ['step-down', 'withdraw'].includes(operation) ? 'danger' : 'add'); // NEW
            action.disabled = !value.canAct || operation === 'step-down' && !value.canStepDown || operation === 'request' && value.self.request?.status === 'pending'; action.dataset.keepDisabled = String(action.disabled); action.title = !value.canAct ? 'You cannot change this computer’s sharing role with your current access.' : operation === 'step-down' && !value.canStepDown ? value.stepDownReason || 'Wait for a ready backup computer before stopping.' : operation === 'step-down' ? 'Switch sharing to a ready backup computer.' : operation === 'volunteer' ? 'Volunteer this computer for this project’s backups again.' : operation === 'withdraw' ? 'Withdraw this computer from this project’s backups.' : value.self.request?.status === 'pending' ? 'Waiting for administrator approval.' : 'Ask an administrator to let this computer support sharing.'; // NEW // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
            explanation.textContent = operation === 'step-down' && !value.canStepDown ? value.stepDownReason : operation === 'step-down' ? 'Switches sharing to a ready backup computer.' : operation === 'request' ? 'An administrator must approve. Your editing permissions stay the same.' : value.self.withdrawn ? 'This computer stays withdrawn until you volunteer again.' : 'Participation applies to this computer in this project.'; // NEW // CHANGE: plain-language UI.
            preference.textContent = 'Backup order: ' + ({ availability: 'Most available computer', 'project-first': 'Project computers first', 'community-first': 'Community backups first' })[value.policy.preset]; // NEW // CHANGE: plain-language UI. // CHANGE: plain-language UI.
            renderCoordinationBackups(groups, value, expanded); settings.render(value); // NEW
        } // NEW
        async function refreshStatus(force = false) { // NEW
            if (!panel.isConnected || reading || !force && Date.now() - lastRead < 5000) return; reading = true; lastRead = Date.now(); // NEW
            try { const result = await coordinate({ kind: 'coordination', operation: 'status' }); if (panel.isConnected && result?.coordination) render(result.coordination); else if (!snapshot) computer.textContent = 'Sharing computer unavailable'; } catch (error) { if (panel.isConnected && !snapshot) computer.textContent = 'Could not check sharing: ' + error.message; } finally { reading = false; } // NEW // CHANGE: plain-language UI.
        } // NEW
        return { refresh: refreshStatus, settings: settings.section }; // NEW
    } // NEW
    async function showSharingDialog(options = {}) { // CHANGE
        closeSyncPopover(); // NEW: opening full collaboration details retires the compact status surface.
        const current = file(), generation = contextGeneration, actor = context().userId; // CHANGE: an asynchronous refresh must not mount another project or author's dialog.
        await refresh(); // CHANGE
        if (file() !== current || contextGeneration !== generation || context().userId !== actor) return; // CHANGE
        if (!info?.managed) { alert('Create a managed project in Garden Projects to use sharing and Users. Local inventory and annual planning remain available in this file.'); return; } // CHANGE: standalone files cannot enter managed sharing controls.
        const panel = showDialog('Garden project collaboration'); // CHANGE
        panel.style.width = '980px'; panel.classList.add('trellis-coordination-dialog'); // NEW
        const style = document.createElement('style'); style.textContent = '.trellis-coordination-grid{display:grid;grid-template-columns:minmax(240px,1fr) minmax(0,2fr);gap:16px;margin:16px 0}.trellis-coordination-card{padding:14px;border:1px solid var(--trellis-surface-border,#d1d5db);border-radius:8px;min-width:0}.trellis-coordination-card h3{margin:0 0 12px}.trellis-coordination-card h4{padding:6px;background:var(--trellis-surface-header,#f2ece2);margin:12px 0 6px}.trellis-coordination-backup{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(90px,1fr) minmax(70px,1fr);gap:8px;padding:10px 4px;border-bottom:1px solid var(--trellis-surface-border,#d1d5db);line-height:1.4}.trellis-coordination-backup span{overflow-wrap:anywhere}.trellis-coordination-policy{display:grid;grid-template-columns:1fr 1fr;gap:20px}.trellis-coordination-policy label{display:block;line-height:1.5;margin:8px 0}@media(max-width:780px){.trellis-coordination-grid,.trellis-coordination-policy{grid-template-columns:1fr}.trellis-coordination-backup{grid-template-columns:minmax(0,1.3fr) 1fr 1fr}}'; panel.appendChild(style); // NEW
 // CHANGE: project terminology.
        panel.dataset.quickstartSurface = 'share'; panel.dataset.quickstartSession = 'sync'; // NEW
        panel.querySelector('[data-activity-close]').setAttribute('data-trellis-quickstart', 'mode-close'); // NEW
        panel.__activityContext = { file: file(), generation: contextGeneration, actor: context().userId, shareId: info?.shareId }; // CHANGE: reuse the existing guarded save/review action lifecycle.
        const canvasTitle = document.createElement('h3'); canvasTitle.textContent = info?.folderLabel || file()?.getTitle?.() || 'Current garden project'; panel.appendChild(canvasTitle); // CHANGE: project terminology.
        const health = document.createElement('div'); health.style.cssText = 'padding:14px;background:var(--trellis-surface-inset,#f9fafb);border:1px solid var(--trellis-surface-border,#e5e7eb);border-radius:6px;line-height:1.6;'; health.setAttribute('aria-live', 'polite'); panel.appendChild(health); // NEW
        health.dataset.trellisSurface = 'inset'; health.style.background = ''; health.style.borderColor = ''; // NEW: shared surface hierarchy.
        const syncStatus = note(health, ''), saveStatus = note(health, ''); syncStatus.dataset.canvasSyncStatus = ''; saveStatus.dataset.canvasSaveStatus = ''; // CHANGE
        const saveAction = button('', () => runActivityAction(panel, async () => { // CHANGE
            const current = canvasSaveStatus(); if (saveAction.hidden || current.action !== saveAction.dataset.action || !context().userId) return; // CHANGE
            if (current.action === 'review') await showDraftConflicts(); else if (current.action === 'save') await saveCurrent(); // CHANGE
        }), health); saveAction.dataset.activityAction = ''; // CHANGE
        health.style.padding = '10px 14px'; saveStatus.style.cssText += 'margin:4px 0;font-weight:bold;'; syncStatus.style.margin = '4px 0'; health.append(saveStatus, syncStatus); // NEW: saved work precedes transport status.
        const grid = document.createElement('div'); grid.className = 'trellis-coordination-grid'; const left = document.createElement('div'), right = document.createElement('section'); right.className = 'trellis-coordination-card'; right.dataset.trellisSurface = 'section'; grid.append(left, right); panel.appendChild(grid); // NEW
        const people = document.createElement('section'); people.className = 'trellis-coordination-card'; people.style.marginTop = '16px'; people.dataset.trellisSurface = 'section'; left.appendChild(people); // NEW
        const peopleCount = note(people, ''); peopleCount.setAttribute('aria-live', 'polite'); peopleCount.dataset.canvasPeopleCount = ''; peopleCount.style.fontWeight = 'bold'; // CHANGE
        const peopleList = document.createElement('ul'); peopleList.setAttribute('aria-label', 'People with this project open'); peopleList.dataset.canvasPeople = ''; people.appendChild(peopleList); // CHANGE: project terminology.
        let peopleFingerprint = '', pause = null, coordinationView = null; // CHANGE // CHANGE
        const update = () => { // CHANGE
            const unavailable = lastStatus?.state === 'unavailable' && !lastStatus.pending && !lastStatus.localOnly && !info?.localOnly; // CHANGE: keep transport failure distinct from healthy local work in this view.
            const explanation = info?.localOnly ? info.reason : !info?.managed ? 'This garden project is not shared. Select the areas to share, then choose “Share selected areas” to invite someone.' : lastStatus?.pending || lastStatus?.state === 'awaitingApproval' ? 'This computer is waiting for approval.' : lastStatus?.state === 'revoked' ? 'This computer’s access was removed.' : ''; // CHANGE: project terminology.
            syncStatus.textContent = [unavailable ? 'Unavailable' : describeStatus(), explanation, lastStatus?.reason, collaboration?.pending ? 'Waiting for missing change records.' : ''].filter(Boolean).join(' '); // CHANGE
            syncStatus.style.color = unavailable || lastStatus?.state === 'revoked' ? 'var(--trellis-red,#b91c1c)' : 'var(--trellis-surface-muted,#4b5563)'; // CHANGE
            const local = canvasSaveStatus(); saveStatus.style.color = local.action ? 'var(--trellis-red,#b91c1c)' : 'var(--trellis-surface-muted,#4b5563)'; saveStatus.textContent = local.text === 'Local changes are saved.' ? 'Saved on this computer' : local.text; if (local.text === 'Local changes are saved.') saveStatus.style.color = 'var(--trellis-green,#188038)'; // CHANGE
            const focused = document.activeElement === saveAction; saveAction.hidden = !local.action || !context().userId || !info?.managed; saveAction.dataset.action = local.action || ''; saveAction.textContent = local.label || ''; // CHANGE
            saveAction.disabled = !!panel.__activityBusy; saveAction.dataset.keepDisabled = String(!!panel.__activityBusy); // CHANGE
            if (focused && saveAction.hidden) panel.querySelector('[data-activity-close]')?.focus(); // CHANGE
            const people = canvasPeople(), fingerprint = JSON.stringify(people); // CHANGE
            if (fingerprint !== peopleFingerprint) { // CHANGE: heartbeat-only updates leave the names and all controls mounted.
                peopleFingerprint = fingerprint; peopleCount.textContent = people.summary; peopleList.replaceChildren(); // CHANGE
                for (const person of people.people) { const row = document.createElement('li'); row.textContent = person.name + (person.local ? ' (you)' : ''); row.dataset.userId = person.id; peopleList.appendChild(row); } // CHANGE
            } // CHANGE
            if (pause) { pause.textContent = lastStatus?.paused || lastStatus?.state === 'paused' ? 'Resume syncing' : 'Pause syncing'; pause.title = lastStatus?.paused || lastStatus?.state === 'paused' ? 'Resume syncing for this project.' : 'Pause syncing for this project.'; } // CHANGE: transfer progress can remain upToDate while this project is paused. // CHANGE: P2 tooltip scope and prerequisites.
            if (coordinationView) void coordinationView.refresh(); // NEW // CHANGE
        }; updateDialog = update; update(); // CHANGE
        if (!info?.managed) return; // NEW
        coordinationView = mountCoordinationOverview(panel, left, right, options); // NEW
        const advanced = details(panel, 'Advanced'); advanced.dataset.syncAdvanced = ''; // NEW
        const management = details(advanced, 'Manage syncing'); management.dataset.syncManagement = ''; // CHANGE
        pause = button(lastStatus?.paused || lastStatus?.state === 'paused' ? 'Resume syncing' : 'Pause syncing', async () => { await bridge.setPaused({ shareId: info.shareId, paused: !(lastStatus?.paused || lastStatus?.state === 'paused') }); await refresh(); if (panel.isConnected) update(); }, management, 'neutral', lastStatus?.paused || lastStatus?.state === 'paused' ? 'Resume syncing for this project.' : 'Pause syncing for this project.'); // CHANGE: resuming remains bound to this project's existing share ID. // CHANGE: P2 tooltip scope and prerequisites.
        if (users()?.isAdmin()) { // NEW
            management.firstElementChild.setAttribute('data-trellis-quickstart', 'share-manage-sync'); // NEW
            button('Add another computer', showAddComputer, management).setAttribute('data-trellis-quickstart', 'share-add-device'); button('Approve a computer', showApproveComputer, management); // CHANGE
        } // NEW
        button('Review local changes', showDraftConflicts, management, 'open'); // CHANGE
        if (users()?.isAdmin()) { // CHANGE
            const computers = details(management, 'Approved computers'); // CHANGE
            bridge.listRequests({ shareId: info.shareId }).then(membership => { if (!computers.isConnected) return; for (const member of membership.members || []) { const row = document.createElement('div'); const person = users().listUsers().find(u => u.id === member.userId); note(row, (person?.name || 'Unknown user') + (member.deviceId === info.deviceId ? ' · this computer' : '') + (member.deviceId === info.coordinatorDeviceId ? ' · manages approvals' : '') + '\nDevice: ' + member.deviceId); if (member.deviceId !== info.coordinatorDeviceId) button('Remove computer', async () => { const approved = await new Promise(resolve => ui.confirm('Remove this computer? This stops future sharing but cannot erase its downloaded copy.', () => resolve(true), () => resolve(false), 'Remove', 'Cancel', false)); if (approved) { await saveCurrent(); await synchronizeContext(); const result = await bridge.requestMembership({ shareId: info.shareId, operation: 'remove', targetDeviceId: member.deviceId }); dialogFeedback(panel.querySelector('[data-status]'), 'Removal pending: ' + result.requestId); } }, row, 'danger', 'Remove computer ' + member.deviceId + ' from future project sharing; its downloaded copy cannot be erased.'); computers.appendChild(row); } }).catch(err => note(computers, err.message)); // CHANGE: preserve membership actions under management, independently of presence. // CHANGE: P2 tooltip scope and prerequisites.
        } // CHANGE
        // CHANGE: technical management remains inside the overview's single Advanced disclosure.
        note(advanced, 'Sharing ID: ' + info.shareId + '\nLocal file: ' + info.diagramPath); // CHANGE
        button('Browse collaboration archive', showCollaborationArchive, advanced, 'open'); // CHANGE
        if (users()?.isAdmin()) { // NEW
            note(advanced, 'Replacing sharing requires everyone to join again. Use this only if switching to a backup cannot restore sharing.'); // NEW // CHANGE: plain-language UI.
            button('Create replacement share', async () => { const approved = await new Promise(resolve => ui.confirm('Create a replacement share? Everyone must join again.', () => resolve(true), () => resolve(false), 'Create replacement', 'Cancel', false)); if (!approved) return; await saveCurrent(); await synchronizeContext(); await adoptCanvas(await bridge.recovery({ shareId: info.shareId })); await showSharingDialog(); }, advanced, 'danger', "Create a replacement share for this project; everyone must join again."); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
        } // NEW
        const footer = document.createElement('div'); footer.style.cssText = 'border-top:1px solid var(--trellis-surface-border,#d1d5db);padding-top:10px;margin-top:12px;'; panel.appendChild(footer); // NEW
        if (users()?.openManageAccess) button('Manage access', () => { closeDialog(); users().openManageAccess(); }, footer, 'open'); // NEW
        if (window.TrellisGardenHome?.showAccount) button('Account & devices', () => { closeDialog(); window.TrellisGardenHome.showAccount(ui); }, footer, 'open'); // NEW
        note(footer, 'Trellis checks that a backup computer is ready before switching.'); // NEW // CHANGE: plain-language UI.
        await coordinationView.refresh(true); // NEW

    } // CHANGE
    /** Archive reads occur only after an explicit browse/page action; entries remain inert metadata. */ // NEW
    async function showCollaborationArchive() { // NEW
        const panel = showDialog('Collaboration archive', showSharingDialog), rows = document.createElement('div'), period = document.createElement('select'), label = document.createElement('label'); // NEW
        label.textContent = 'Sharing period '; period.setAttribute('aria-label', 'Sharing period'); label.appendChild(period); panel.appendChild(label); panel.appendChild(rows); // NEW // CHANGE: plain-language UI.
        const message = note(panel, 'Loading archived entries…'); message.setAttribute('aria-live', 'polite'); // NEW
        let epoch, next = null, generation = 0; // NEW
        const older = button('Older entries', () => load(next), panel, 'neutral'); older.hidden = true; // NEW
        button('Latest entries', () => load(), panel, 'neutral'); // NEW
        async function load(before) { // NEW
            const active = ++generation; message.style.color = 'var(--trellis-surface-muted,#4b5563)'; message.textContent = 'Loading archived entries…'; if (before === undefined) { next = null; older.hidden = true; } // CHANGE
            try { // NEW
                const page = await coordinate({ kind: 'archive-page', epoch, before, limit: 30 }); if (!panel.isConnected || active !== generation) return; // NEW
                if (!page?.ok) throw new Error(page?.reason || 'The collaboration archive is unavailable.'); // NEW
                if (before === undefined) rows.replaceChildren(); epoch = page.epoch; next = page.next; // NEW
                period.replaceChildren(); for (const entry of [...(page.periods || [])].reverse()) { const option = document.createElement('option'); option.value = entry.epoch; option.textContent = entry.current ? 'Current period' : 'Earlier period · ' + entry.deviceId; option.selected = entry.epoch === epoch; period.appendChild(option); } // NEW
                const actions = { save: 'Saved changes', edit: 'Updated objects', claim: 'Started editing', release: 'Finished editing', view: 'Opened a view', request: 'Requested editing', activity: 'Updated activity' }; // NEW
                for (const entry of page.records || []) { const person = users()?.listUsers().find(user => user.id === entry.userId), row = details(rows, (actions[entry.kind] || entry.kind) + ' · ' + (person?.name || entry.userId)); note(row, new Date(entry.acceptedAt).toLocaleString() + '\nAuthor device: ' + entry.deviceId + '\nSubmission: ' + entry.id + (entry.sourceId ? '\nOriginal submission: ' + entry.sourceId + '\nReconciled by device: ' + entry.reconciledBy : '')); } // CHANGE
                if (page.unavailable !== undefined) note(rows, 'An archived entry is unavailable on this computer.'); // CHANGE
                else if (!page.records?.length && before === undefined) note(rows, 'No archived entries in this period.'); // NEW
                older.hidden = next == null; message.textContent = next == null ? 'End of this period.' : 'More archived entries are available.'; // NEW
            } catch (error) { if (panel.isConnected && active === generation) dialogFeedback(message, error.message, 'error'); } // NEW
        } // NEW
        period.addEventListener('change', () => { epoch = period.value; void load(); }); await load(); // NEW
    } // NEW
    /** Recovery data is inert text for inspection/export, never an automatic restore or journal edit. */ // NEW
    function objectLabel(key) { // NEW
        if (key === '*') return 'project structure'; // NEW
        const reported = collaboration?.holds.find(h => h.key === key)?.objectLabel || collaboration?.presence.flatMap(p => p.objects || []).find(o => o.key === key)?.label; // NEW
        if (reported) return reported; // NEW
        try { const [page, id] = JSON.parse(key), currentPage = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || '', cell = page === currentPage && graph.getModel?.().getCell(id); return cell && (cell.getAttribute?.('label') || cell.getAttribute?.('value') || graph.convertValueToString?.(cell)) || id + (page === currentPage ? ' (deleted or unavailable)' : ' (other page)'); } catch (_) { return 'unavailable object'; } // NEW
    } // NEW
    /** Resolve activity for any loaded page without changing its signed source key. */ // CHANGE
    function logicalObjectKey(key) { // CHANGE
        if (key === '*') return key; // CHANGE
        const [page, id] = JSON.parse(key), currentPage = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || ''; // CHANGE
        let cell = page === currentPage ? graph.getModel?.().getCell?.(id) : null; // CHANGE
        if (!cell && page !== currentPage) { // CHANGE
            const visit = node => { if (!node || String(node.id) === id) return node; for (const child of node.children || []) { const found = visit(child); if (found) return found; } return null; }; // CHANGE
            cell = visit(ui.pages?.find(item => (item.getId?.() || item.node?.getAttribute('id') || '') === page)?.root); // CHANGE
        } // CHANGE
        if (!cell) return key; // CHANGE: unknown or deleted objects remain discoverable under their original identity.
        if (editContext) return JSON.stringify([page, String(editContext.logicalCell(cell).id)]); // CHANGE
        let logical = cell; const visited = new Set(); // CHANGE: older shells retain the same planting markers.
        for (let cursor = cell; cursor && !visited.has(cursor); cursor = graph.getModel?.().getParent?.(cursor) || cursor.parent) { // CHANGE
            visited.add(cursor); // CHANGE
            if (cursor.getAttribute?.('tiler_group') === '1' || cursor.getAttribute?.('planting_id') || /(?:^|;)tiler_group=1(?:;|$)/.test(cursor.style || '')) logical = cursor; // CHANGE
        } // CHANGE
        return JSON.stringify([page, String(logical.id)]); // CHANGE
    } // CHANGE
    function selectedObjectKeys() { // CHANGE
        const pageId = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || ''; return [...new Set((graph.getSelectionCells?.() || []).map(cell => logicalObjectKey(JSON.stringify([pageId, String(cell.id)]))))]; // CHANGE
    } // CHANGE
    /** Only planting selection retains a completed native hold; other objects keep their existing lifecycle. */ // CHANGE
    function selectedPlanting(key) { // CHANGE
        if (!selectedObjectKeys().includes(logicalObjectKey(key)) || key === '*') return false; // CHANGE
        const [page, id] = JSON.parse(logicalObjectKey(key)), currentPage = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || ''; // CHANGE
        const cell = page === currentPage && graph.getModel?.().getCell?.(id); // CHANGE
        return !!cell && (cell.getAttribute?.('tiler_group') === '1' || !!cell.getAttribute?.('planting_id') || /(?:^|;)tiler_group=1(?:;|$)/.test(cell.style || '')); // CHANGE
    } // NEW
    async function coordinate(input) { // NEW
        if (!isCollaborative()) return null; const current = file(), shareId = info.shareId, generation = contextGeneration, expectedUserId = context().userId; // CHANGE
        if (bridge.activityAction && ['claim', 'view', 'request', 'release'].includes(input.kind) && !(input.kind === 'claim' && input.usersPolicyAction === true)) { // CHANGE: protected account transitions synchronize the actor and adopt native policy through the content route.
            const { baseXml, xml, ...activity } = input; // CHANGE
            if (input.kind === 'release' && activity.claimIds === undefined) activity.claimIds = [...(collaboration?.holds || []).filter(hold => hold.sessionId === localSessionId), ...(collaboration?.losses || [])].filter(hold => !input.targets || input.targets.includes(hold.key)).map(hold => hold.claimId); // CHANGE: recovery and ordinary release name only their observed generation.
            const releasing = input.kind === 'release' ? (collaboration?.holds || []).filter(hold => hold.sessionId === localSessionId && (!input.targets || input.targets.includes(hold.key)) && !releasingClaims.has(hold.claimId)).map(hold => hold.claimId) : []; // CHANGE
            releasing.forEach(id => releasingClaims.add(id)); // CHANGE
            try { // CHANGE
                const result = input.kind === 'claim' && input.xml && !input.targets ? await bridge.collaborationAction({ shareId, ...input, ...(graph.__trellisProjectFormat === 2 ? { references: referenceDependencies() } : {}) }) : await bridge.activityAction({ shareId, expectedUserId, ...activity }); // CHANGE: native authority verifies new definition dependencies before granting a content-derived claim.
                if (file() !== current || generation !== contextGeneration || expectedUserId !== context().userId) return null; const adopted = adoptActivity(result.collaboration); // CHANGE
                if (input.kind === 'claim' && result.ok === false && adopted === false && input.targets?.length && input.targets.every(key => collaboration.holds.some(hold => hold.sessionId === localSessionId && (hold.key === key || hold.key === '*') && (!Number.isFinite(hold.expiresAt) || hold.expiresAt > Date.now())))) return { ...result, ok: true, collaboration }; // CHANGE: a stale refusal cannot reject a hold already confirmed by a newer observation.
                return result; // CHANGE: releasing one object must not hide a confirmed loss on a different object.
            } finally { releasing.forEach(id => releasingClaims.delete(id)); } // CHANGE
        } // CHANGE
        await synchronizeContext(); // CHANGE
        if (file() !== current || info?.shareId !== shareId || generation !== contextGeneration) throw new Error('The project changed before the collaboration action.'); // NEW
        let references;
        if (graph.__trellisProjectFormat === 2 && input.kind === 'history-preflight') {
            const { referenceDigests, ...proposal } = input;
            input = proposal;
            for (const digest of referenceDigests || []) {
                if (stagedReferenceDigests.has(digest)) continue;
                const store = window.TrellisReferenceCore.cachedSnapshot(digest);
                if (store) (references ||= {})[digest] = store;
            }
        } else if (graph.__trellisProjectFormat === 2 && ['save', 'claim', 'portable-export'].includes(input.kind)) {
            references = { ...referenceDependencies(), ...(input.references || {}) };
        }
        let contentInput = input; // CHANGE
        if (graph.__trellisProjectFormat === 2 && input.kind === 'save') { if (!window.TrellisObjectTransactions) await new Promise(resolve => mxscript('js/trellis-object-transactions.js', resolve)); const transport = graph.__trellisObjectTransactions || (graph.__trellisObjectTransactions = window.TrellisObjectTransactions.create()), transaction = transport.transaction(input.baseXml, input.xml); if (transaction) { const { baseXml, xml, ...rest } = input; contentInput = { ...rest, transaction }; } } // CHANGE: routine save IPC carries changed objects, not the full document twice.
        const result = await bridge.collaborationAction({ shareId, explicitRefresh: explicitMode, ...contentInput, ...(references ? { references } : {}) }); // CHANGE
        if (file() !== current || info?.shareId !== shareId || generation !== contextGeneration || expectedUserId !== context().userId) return null; // CHANGE: replies cannot install another actor's policy.
        for (const [hash, store] of Object.entries(result.collaboration?.references?.snapshots || {})) { if (!window.TrellisReferenceCore) await new Promise(resolve => mxscript('js/trellis-reference-core.js', resolve)); await window.TrellisReferenceCore.registerSnapshotAsync(store, hash); } // CHANGE: immutable cache publication cannot alter document authority.
        if (file() !== current || info?.shareId !== shareId || generation !== contextGeneration || expectedUserId !== context().userId) return null; // NEW: asynchronous verification cannot install another document's policy or dependency availability.
        for (const hash of Object.keys(result.collaboration?.references?.snapshots || {})) stagedReferenceDigests.add(hash); if (result.ok && references) for (const hash of Object.keys(references)) stagedReferenceDigests.add(hash); graph.__trellisReferenceUnavailable = result.collaboration?.references?.unavailable || {}; // CHANGE: install definitions before policy or decoded objects can be queried.
        adoptActivity(result.collaboration, ['release', 'discard-holds'].includes(input.kind) || input.kind === 'save' && result.code === 'HOLD_LOST'); // CHANGE: activity adoption alone determines loss; durable claims are separate.
        adoptPolicy(result.collaboration); // CHANGE: a newer heartbeat must not discard the accepted save's permission policy.
        if (explicitMode && result.ok === false && input.kind === 'claim' && !input.historyPreflight) await discardLostHolds(input.targets || formTargets, result.reason); // CHANGE: history probing cannot roll back the live graph.
        announce(); return result; // CHANGE
    } // NEW
    /** Stage only immutable definitions referenced by this document; the native owner verifies every digest. */ // NEW
    const stagedReferenceDigests = new Set(); ui.editor.addListener?.('fileLoaded', () => { stagedReferenceDigests.clear(); graph.__trellisObjectTransactions?.reset(); }); // CHANGE
    function referenceDependencies() { // NEW
        const C = window.TrellisReferenceCore, result = {}; if (!C) return result; // NEW
        const visit = cell => { if (!cell) return; const raw = cell.getAttribute?.(C.ATTR); if (raw) { const pointer = JSON.parse(raw); if (C.externalReference(pointer) && !stagedReferenceDigests.has(pointer.digest)) { const store = C.cachedSnapshot(pointer.digest); if (store) result[pointer.digest] = store; } } for (const child of cell.children || []) visit(child); }; // CHANGE: ordinary save payloads never retransmit definitions already staged in this project.
        if (ui.pages?.length) for (const page of ui.pages) visit(page.root); else visit(graph.getModel?.().getRoot?.()); return result; // NEW
    } // NEW
    /** Page identity is part of an object identity, including when IDs repeat on different pages. */ // CHANGE
    function resolveEditorCell(key, selectPage = false) { // CHANGE
        if (!key || key === '*') return null; const [page, id] = JSON.parse(key), currentPage = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || ''; // CHANGE
        if (page !== currentPage) { const target = ui.pages?.find(item => item.getId?.() === page); if (!target) return null; if (selectPage) ui.selectPage(target); else return null; } // CHANGE
        return graph.getModel?.().getCell(id) || null; // CHANGE
    } // CHANGE
    /** Apply one verified rollback while preserving unrelated typing and accepted saves. */ // CHANGE
    function reconcileRejected(result, captured, current, baseline) { // CHANGE
        const discarded = new Set(result.discardedKeys || []), affected = new Set(result.targets || []); // CHANGE
        const removed = unsavedActions.filter(({ edit, keys }) => keys.some(key => discarded.has(key) || discarded.has('*') || edit.undone && (affected.has(key) || affected.has('*')))); // CHANGE: undone affected work cannot reappear through Redo. // CHANGE
        const undo = ui.editor.undoManager, priorUndo = new Set(undo?.history || []), removedEdits = new Set(removed.map(action => action.edit)); // CHANGE
        if (result.xml !== captured) { // CHANGE
            const saved = current.data, live = ui.getFileData(); // CHANGE
            try { applyRemote(result.xml, current, current.stat, captured); } // CHANGE
            catch (error) { const applying = graph.__trellisSharingApplying; graph.__trellisSharingApplying = true; try { ui.setFileData(live); } finally { graph.__trellisSharingApplying = applying; collaborationBaseline = baseline; current.data = saved; current.setModified(true); } throw error; } // CHANGE
            collaborationBaseline = baseline; current.data = saved; observedXml = ui.getFileData(); current.setModified(observedXml !== baseline); // CHANGE
        } // CHANGE
        if (undo?.history) { const keep = edit => priorUndo.has(edit) && !removedEdits.has(edit); const before = undo.history.slice(0, undo.indexOfNextAdd).filter(keep).length; undo.history = undo.history.filter(keep); undo.indexOfNextAdd = before; } // CHANGE
        for (const action of removed) { action.edit.__trellisUsersRejected = true; unsavedActions.splice(unsavedActions.indexOf(action), 1); } // CHANGE
    } // CHANGE
    /** Close only affected legacy dialogs; unrelated stacked native dialogs keep their identity. */ // CHANGE
    function discardObjectDialogs(targets) { // CHANGE
        for (const binding of document.querySelectorAll('[data-collaboration-object-id],[data-spacing-row-cell]')) { // CHANGE
            if (!affectsTarget(targets, binding.dataset.collaborationObjectId || binding.dataset.spacingRowCell)) continue; // CHANGE
            const element = binding.closest('[role="dialog"],.geDialog,.usl-scheduler-dialog') || binding; // CHANGE
            if (element.matches('[data-trellis-collaborative-editor]') || element.querySelector('[data-trellis-collaborative-editor]')) continue; // CHANGE
            const native = ui.dialogs?.find(item => item.container === element || item.container?.contains(element)); // CHANGE
            if (native) { native.close?.(true); ui.dialogs = ui.dialogs.filter(item => item !== native); if (ui.dialog === native) ui.dialog = ui.dialogs.at(-1) || null; } // CHANGE
            else { const cancel = [...element.querySelectorAll('button')].find(control => /^(cancel|close)$/i.test(control.textContent.trim())); if (cancel) cancel.click(); else element.remove(); } // CHANGE
        } // CHANGE
    } // CHANGE
    /** Discard only the lost dependency group after accepted saves leave the rollback set. */ // CHANGE
    function discardLostHolds(targets, reason, insideSave = false, observedLosses = collaboration?.losses || []) { // CHANGE
        if (!targets?.length) return Promise.resolve(); // CHANGE
        const current = file(), generation = contextGeneration, actor = context().userId; // CHANGE
        const pendingSave = insideSave ? Promise.resolve() : saveFence, lossKey = JSON.stringify([...targets].sort()); // CHANGE
        const losses = observedLosses.filter(loss => targets.includes(loss.key) && typeof loss.claimId === 'string'); // CHANGE
        const cleanupKey = JSON.stringify([generation, actor, lossKey, losses.map(loss => loss.claimId).sort(), insideSave]); // CHANGE: a rejected in-flight save must not join the outer task waiting for that same save.
        if (lossCleanupTasks.has(cleanupKey)) return lossCleanupTasks.get(cleanupKey); // CHANGE: heartbeat and typing confirmations share one rollback and release.
        targets.forEach(key => discardingTargets.set(key, (discardingTargets.get(key) || 0) + 1)); // CHANGE
        let discardedEditors; // CHANGE
        try { // CHANGE
            discardedEditors = holdEditors?.discard(targets, { losses }); // CHANGE: capture an eligible private draft before invalidating native controls.
            if (graph.cellEditor?.editingCell && affectsTarget(targets, graph.cellEditor.editingCell.id)) { // CHANGE
                stoppingForSave = true; try { graph.stopEditing?.(true); } finally { stoppingForSave = false; } // CHANGE
            } // CHANGE
            discardObjectDialogs(targets); // CHANGE
            graph.__trellisObjectDetails?.discardHolds(targets); // CHANGE: cover details panels opened before editor registration.
            if (formTargets.some(key => targets.includes('*') || targets.includes(key))) { window.clearTimeout(formActivityTimer); editingForm = null; formTargets = []; } // CHANGE
        } catch (error) { discardedEditors = Promise.reject(error); } // CHANGE
        const editorCleanup = Promise.resolve(discardedEditors); editorCleanup.catch(() => {}); // CHANGE: rollback waits for prior work, while cleanup can fail immediately.
        const valid = () => file() === current && generation === contextGeneration && actor === context().userId; // CHANGE
        const operation = async () => { // CHANGE
            await editorCleanup; await pendingSave; if (!valid()) return; // CHANGE
            if (current.isModified() || unsavedActions.length) { // CHANGE: field-only loss still reaches claim cleanup below.
                const captured = ui.getFileData(), baseline = collaborationBaseline || current.data; // CHANGE
                const result = await coordinate({ kind: 'discard-holds', baseXml: baseline, xml: captured, targets, actions: unsavedActions.map(action => action.keys) }); // CHANGE
                if (!valid()) return; // CHANGE
                if (!result?.ok || typeof result.xml !== 'string') throw new Error(result?.reason || 'Affected changes could not be discarded.'); // CHANGE
                reconcileRejected(result, captured, current, baseline); // CHANGE
                discardObjectDialogs(result.discardedKeys || []); // CHANGE
                graph.__trellisObjectDetails?.discardHolds(result.discardedKeys || []); // CHANGE
                await holdEditors?.discard(result.discardedKeys || []); // CHANGE: dependent editors cannot retain rolled-back creations.
            } // CHANGE
            if (!valid()) return; // CHANGE
            const expired = losses.filter(loss => !retiredClaims.has(loss.claimId) && !collaboration?.holds?.some(hold => hold.sessionId === localSessionId && hold.claimId === loss.claimId)); // CHANGE
            if (bridge.activityAction && expired.length) { // CHANGE: ordinary release intentionally accepts only live holds; terminal cleanup must name the expired claims directly.
                const result = await coordinate({ kind: 'release', targets: [...new Set(expired.map(loss => loss.key))], claimIds: expired.map(loss => loss.claimId) }); // CHANGE
                if (!valid()) return; // CHANGE
                if (!result?.ok) throw new Error(result?.reason || 'The ended editing claim could not be released.'); // CHANGE
                expired.forEach(loss => retiredClaims.add(loss.claimId)); // CHANGE: an outer cleanup waiting for this save need not publish the same terminal release again.
                timings({ phase: 'editing-loss-cleanup', code: losses[0]?.code || 'HOLD_LOST' }); // CHANGE: operational diagnostics contain no draft values.
            } // CHANGE
            discardFailures.delete(lossKey); updateDiscardFailure(); // CHANGE
            const retainedDraft = holdEditors?.recoveryReady?.(targets); // CHANGE: restoration cannot race unfinished rollback or release.
            status(retainedDraft ? '' : reason + ' Affected unsaved changes were discarded.'); // CHANGE: recoverable editors use the compact action in the status area.
        }; // CHANGE
        const task = (insideSave ? operation() : discardQueue.catch(() => {}).then(operation)).catch(error => { // CHANGE
            if (valid()) { discardFailures.set(lossKey, { targets, reason, error, losses }); updateDiscardFailure(); status('Discard failed. Editing is blocked. ' + error.message, () => showDiscardFailure(targets, reason)); } // CHANGE
            throw error; // CHANGE
        }).finally(() => { // CHANGE
            if (valid()) for (const key of targets) { const count = discardingTargets.get(key) || 0; if (count <= 1) discardingTargets.delete(key); else discardingTargets.set(key, count - 1); } // CHANGE
            if (lossCleanupTasks.get(cleanupKey) === task) lossCleanupTasks.delete(cleanupKey); // CHANGE
        }); // CHANGE
        lossCleanupTasks.set(cleanupKey, task); // CHANGE
        if (!insideSave) discardQueue = task; return task; // CHANGE
    } // CHANGE
    function updateDiscardFailure() { // CHANGE
        const failed = discardFailures.values().next().value; discardFailure = failed?.error || null; retryDiscard = failed ? { targets: failed.targets, reason: failed.reason } : null; // CHANGE
    } // CHANGE
    /** Failed rollback offers a retry or a verified replacement, never draft restoration. */ // CHANGE
    function showDiscardFailure(targets, reason) { // CHANGE
        const panel = showDialog('Discarding changes is blocked'); note(panel, discardFailure?.message || reason); // CHANGE
        button('Retry discard', async () => { await discardLostHolds(targets, reason, false, discardFailures.get(JSON.stringify([...targets].sort()))?.losses); closeDialog(); }, panel); // CHANGE
        button('Open latest saved version', openLatestSavedVersion, panel, 'danger', "Open the latest saved project version; review any unsaved-work warning before continuing."); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
    } // CHANGE
    function resetFrozenEditors() { // CHANGE
        resetGardenCreations(); activityRevision = -1; lossChecks.clear(); lossCleanupTasks.clear(); retiredClaims.clear(); discardFailures.clear(); composingFields.clear(); // CHANGE
    } // CHANGE
    /** Serialize incoming reads and coalesce file notifications without delaying claims or saves. */ // CHANGE
    function readRemote(kind, stat) { // CHANGE
        const current = file(), generation = contextGeneration; // CHANGE
        if (remoteReadTask?.current === current && remoteReadTask.generation === generation) { if (stat) remoteReadTask.stat = stat; return remoteReadTask.promise; } // CHANGE
        const task = { current, generation, stat, promise: null }; remoteReadTask = task; // CHANGE
        task.promise = (async () => { // CHANGE
            do { // CHANGE
                const observedStat = task.stat, baseline = collaborationBaseline; task.stat = null; // CHANGE
                const result = await coordinate(kind === 'view' ? { kind, objects: selectedObjectKeys() } : { kind }); // CHANGE
                if (!result || file() !== current || generation !== contextGeneration) return; // CHANGE
                if (baseline !== collaborationBaseline) { task.stat ||= observedStat || {}; kind = 'get'; continue; } // CHANGE: a read started before a completed save cannot revert that save.
                if (explicitMode) { // CHANGE: only the guarded native patcher may adopt automatic updates.
                    if (pendingHash !== result.collaboration?.hash || pendingReviewRevision !== (result.collaboration?.reviewRevision || 0)) { // CHANGE
                        const changes = await coordinate({ kind: 'changes' });
                        if (changes && file() === current && generation === contextGeneration) { incoming?.setGroups(changes.groups || []); pendingHash = changes.collaboration?.hash; pendingReviewRevision = changes.collaboration?.reviewRevision || 0; } // CHANGE
                    }
                    await incoming?.updateAutomatically?.(); // NEW: safe automatic scopes resume after local editors release their blockers.
                } else if (result.xml && !current.isModified() && result.xml !== collaborationBaseline) applyRemote(result.xml, current, observedStat); // CHANGE
                if (result.projection) { // CHANGE: background refresh may discover the external write before a stat notification arrives.
                    if (observedStat) current.stat = observedStat; // CHANGE
                    if (result.projection.externalRecoveryPath) { // NEW
                        status('The saved garden was rebuilt from verified project records.', () => showSharingDialog().catch(error => status(error.message))); // CHANGE: reuse the guarded, keyboard-accessible trusted status control.
                    } else if (observedStat && current.inConflictState && !current.__trellisConflict) { // CHANGE
                        current.inConflictState = false; // NEW
                        const message = window.mxResources?.get?.('fileChangedSync'); // NEW
                        if (message && ui.editor.getStatus?.().includes(message)) ui.editor.setStatus(''); // NEW: clear this obsolete native warning, never an unrelated error or draft conflict.
                    } // NEW
                } // NEW
                kind = 'get'; // CHANGE: follow-up file notifications need no presence publication.
            } while (task.stat && file() === current && generation === contextGeneration); // CHANGE
        })().finally(() => { if (remoteReadTask === task) remoteReadTask = null; }); // CHANGE
        return task.promise; // CHANGE
    } // CHANGE
    async function releaseHolds(targets, options = {}) { // CHANGE
        const current = file(), shareId = info?.shareId, generation = contextGeneration, actor = context().userId; // CHANGE
        if (options.automatic && !options.persisted && current?.__trellisStarterSetup && current.isModified()) return; // CHANGE: retain claims on the unsaved cluster until its confirmed save.
        const originalClaims = options.claims || new Map((collaboration?.holds || []).filter(hold => hold.sessionId === localSessionId).map(hold => [hold.key, hold.claimId])); // CHANGE: completion carries the originating claim, never a newer replacement. // CHANGE
        if (!options.automatic && graph.isEditing?.()) { // CHANGE: a delayed automatic release must never commit a reopened label editor.
            stoppingForSave = true; // NEW
            try { graph.stopEditing(false); } finally { stoppingForSave = false; } // NEW
        } // NEW
        if (!options.persisted && (!options.automatic || current.isModified())) await saveCurrent(options); if (file() !== current || info?.shareId !== shareId || generation !== contextGeneration || actor !== context().userId) return; // CHANGE: closing a private text-only draft must not create a graph save.
        if (options.automatic) { // CHANGE: selection and pinned editors may change while waiting for the quiet period.
            const retained = holdEditors?.pinnedTargets() || []; // CHANGE: selection and ancestors are viewing, not unfinished editing.
            targets = (targets || []).filter(key => !retained.includes(key) && !selectedPlanting(key) && (!options.shouldRelease || options.shouldRelease(key))); // CHANGE: recheck after persistence so returning to the planting cancels a queued release.
            targets = targets.filter(key => (collaboration?.holds || []).some(hold => hold.key === key && hold.sessionId === localSessionId && hold.claimId === originalClaims.get(key))); if (!targets.length) return; // CHANGE: an old automatic handoff cannot release a newer hold generation.
        } // CHANGE
        targets = (targets || [...originalClaims.keys()]).filter(key => (collaboration?.holds || []).some(hold => hold.key === key && hold.sessionId === localSessionId && hold.claimId === originalClaims.get(key))); if (!targets.length) return; // CHANGE: explicit saves may also finish after another editor acquired a newer generation.
        const claims = targets.map(key => originalClaims.get(key)); // CHANGE
        claims.forEach(id => releasingClaims.add(id));
        try { return await coordinate({ kind: 'release', targets, claimIds: claims }); } finally { claims.forEach(id => releasingClaims.delete(id)); } // CHANGE
    } // NEW
    /** Share only a capture covering the same file generation, refresh barrier, and requested revision. */ // NEW
    /** Retire only captured, still-unmodified objects whose editor has not resumed. */ // CHANGE
    async function releaseSavedHolds(candidates, current, generation, actor) { // CHANGE
        if (file() !== current || generation !== contextGeneration || actor !== context().userId) return; // CHANGE
        const pinned = holdEditors?.pinnedTargets() || [], pending = new Set(pendingObjects()); // CHANGE
        const targets = [...candidates].filter(([key, claim]) => !pinned.includes(key) && !pending.has(key) && collaboration?.holds?.some(hold => hold.key === key && hold.claimId === claim && hold.sessionId === localSessionId)).map(([key]) => key); // CHANGE
        if (targets.length) await releaseHolds(targets, { automatic: true, claims: candidates, persisted: true }); // CHANGE
    } // CHANGE
    /** Failed native creation may have claimed new IDs before a later guard rejected the edit. */ // CHANGE
    async function releaseRemovedCreations(ids) { // CHANGE
        const current = file(), generation = contextGeneration, actor = context().userId, page = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || ''; // CHANGE
        await acquisitionPromise; // CHANGE
        if (current !== file() || generation !== contextGeneration || actor !== context().userId) return; // CHANGE
        const model = graph.getModel(), pinned = new Set(holdEditors?.pinnedTargets() || []); // CHANGE
        const keys = new Set(ids.filter(id => !model.getCell(id)).map(id => JSON.stringify([page, String(id)]))); // CHANGE
        const candidates = new Map((collaboration?.holds || []).filter(hold => hold.sessionId === localSessionId && keys.has(hold.key) && !pinned.has(hold.key)).map(hold => [hold.key, hold.claimId])); // CHANGE
        if (candidates.size) await releaseHolds([...candidates.keys()], { automatic: true, persisted: true, claims: candidates }); // CHANGE
    } // CHANGE
    /** Keep one immutable save identity across transport/native-completion retries of the same capture. */ // NEW
    function proposalIdFor(current, baseXml, xml, claimIds, usersPolicyAction = false) { // NEW
        const userId = context().userId, claims = JSON.stringify(claimIds.slice().sort()), pending = current.__trellisPendingProposal; // NEW
        if (pending && pending.userId === userId && pending.baseXml === baseXml && pending.xml === xml && pending.claims === claims && pending.usersPolicyAction === usersPolicyAction) return pending.id; // NEW
        const id = Array.from(window.crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, '0')).join(''); // NEW
        current.__trellisPendingProposal = { id, userId, baseXml, xml, claims, usersPolicyAction }; return id; // NEW
    } // NEW
    /** Time out only our wait. A late native reply must never submit this request. */ // NEW
    async function boundedAccess(readiness) {
        let timer;
        try {
            await Promise.race([readiness, new Promise((_, reject) => {
                timer = window.setTimeout(() => reject(new Error('Still checking project access. Your draft was preserved. Retry saving.')), 5000);
            })]);
        } finally { window.clearTimeout(timer); }
    }
    /** Preserve a single queued capture during a recheck. Never replay an uncertain submission. */ // NEW
    async function awaitMembership(batch, current, saveUser) {
        const state = users()?.membershipState?.();
        if (!state || state.state === 'idle') return;
        if (state.state === 'checking') {
            const revision = modelRevision;
            await boundedAccess(users().whenLoginRestored()); // CHANGE
            if (revision !== modelRevision) throw new Error('The draft changed during verification. Retry saving the latest changes.');
        }
        const verified = users().membershipState();
        if (verified.state !== 'granted' || !saveUser || saveUser !== context().userId || current !== file() ||
            batch.generation !== contextGeneration || batch.access?.login !== verified.login || batch.access?.document !== verified.document)
            throw new Error('Project access changed. Verify access before retrying this draft.');
    }
    async function saveCollaborative(current, success, error, automatic = false) { // CHANGE
        if (!coordinationAvailable()) { if (error) error(new Error(lastStatus?.editingAvailability?.reason || info?.editingAvailability?.reason || 'No usable coordinator is available.')); return; } // NEW: manual saves respect the same availability boundary as autosave.
        const priorRefresh = refreshSaveBarrier, generation = contextGeneration, saveUser = context().userId; // CHANGE: queued saves remain bound to their originating user.
        let batch = current.__trellisSaveBatch; // NEW
        if (!batch || batch.generation !== generation || batch.barrier !== priorRefresh || batch.capturedRevision !== null && (!tracksModelChanges || modelRevision > batch.capturedRevision)) { // CHANGE: a new recovery/refresh barrier cannot retarget a pending save that recovery is waiting to settle.
            batch = { id: ++saveOperationSequence, access: users()?.membershipState?.(), generation, barrier: priorRefresh, capturedRevision: null, promise: null, automatic, stage: 'queued', blockedBy: batch }; // CHANGE: one predecessor identity explains queue waits without treating a timer as progress.
            current.__trellisSaveBatch = batch; saveProgress(current, 'queued', batch); // NEW
            const started = window.performance.now(); // NEW
            const operation = async () => { // CHANGE
                timings({ operationId: batch.id, phase: 'save queue', automatic: batch.automatic, durationMs: window.performance.now() - started }); // CHANGE: diagnostics distinguish native autosave execution from an explicit save.
                if (batch.automatic && background) { saveProgress(current, 'waiting for an editing pause', batch); await background.waitForQuiet(() => batch.automatic); } // NEW: edits made after a follow-up was queued still reset its quiet period.
                saveProgress(current, 'waiting for editing access', batch); // NEW
                const claimStarted = window.performance.now(); // NEW
                let barrier; do { // NEW: a superseding explicit refresh updates the pending request without adding a queued snapshot.
                    barrier = batch.barrier; await barrier; // CHANGE
                    if (batch.generation !== contextGeneration || saveUser !== context().userId) throw new Error('The user or document changed before saving. The previous draft was not submitted under the new user.'); // NEW
                    await current.__trellisNamingSync; // NEW: capture a draft only after a shared-name update has patched its saved baseline.
                    await acquisitionPromise; await discardQueue.catch(() => {}); if (retryDiscard) await discardLostHolds(retryDiscard.targets, retryDiscard.reason, false, retryDiscard.losses); if (discardFailure) throw discardFailure; // CHANGE
                    if (batch.automatic && background) { saveProgress(current, 'waiting for an editing pause', batch); await background.waitForQuiet(() => batch.automatic); } // NEW: edits during access or refresh waits also restart the five-second quiet period.
                    if (file() !== current || !isCollaborative() || batch.generation !== contextGeneration || saveUser !== context().userId) throw new Error('The project or user changed before saving.'); // CHANGE
                } while (barrier !== batch.barrier); // NEW
                saveFence = new Promise(resolve => { batch.finishFence = resolve; }); // NEW
                timings({ operationId: batch.id, phase: 'save claims', durationMs: window.performance.now() - claimStarted }); // NEW
                if (explicitMode && !viewIdentity) throw new Error('Open or explicitly recover your remembered objects before saving.'); // NEW
                const captureStarted = window.performance.now(); // NEW
                await graph.__trellisEditContext?.whenSettled(); // CHANGE: final rendering and complete rollback precede every managed save capture.
                if (file() !== current || batch.generation !== contextGeneration || saveUser !== context().userId) throw new Error('The project or user changed before capture.'); // CHANGE
                await awaitMembership(batch,current,saveUser); // NEW
                graph.__trellisEditContext?.assertCapturable(); // CHANGE
                let captured = ui.getFileData(), capturedRevision = modelRevision; const generation = contextGeneration, baseline = collaborationBaseline || current.data; // CHANGE
                const releaseCandidates = new Map((collaboration?.holds || []).filter(hold => hold.sessionId === localSessionId && !(holdEditors?.pinnedTargets() || []).includes(hold.key)).map(hold => [hold.key, hold.claimId])); // CHANGE
                const capturedObjects = new Map([...dirtyObjects].map(key => [key, objectFingerprint(key)])); background?.state('saving'); // NEW
                let capturedCreations = captureGardenCreations(capturedRevision); // NEW
                window.traceAccess?.('save',{operation:batch.id,generation,revision:capturedRevision}); // NEW
                batch.capturedRevision = capturedRevision; // NEW: subscribers may only share a capture that covers their requested revision.
                timings({ operationId: batch.id, phase: 'save capture', durationMs: window.performance.now() - captureStarted, characters: captured.length }); // NEW
                saveProgress(current, 'saving garden', batch); // NEW
                setSaveStatus(current, 'Saving…', true); // CHANGE: report persistence only when an accepted capture is actually submitted.
                const claimIds = [...new Set((collaboration?.holds || []).filter(h => h.sessionId === localSessionId).map(h => h.claimId))]; // NEW: saves retain their editing generation; delayed drafts cannot reacquire a released hold.
                let result; current.__trellisCollaborativeSaving = true; // NEW
                try { result = await coordinate({ kind: 'save', proposalId: proposalIdFor(current, baseline, captured, claimIds, !!policyActionPending), baseXml: baseline, xml: captured, claimIds, usersPolicyAction: !!policyActionPending }); } finally { current.__trellisCollaborativeSaving = false; } // CHANGE: preserve one signed save intent while validating the exact invitation transition.
                const recovered = new Set(); // NEW: every retry must remove at least one rejected target from this capture.
                while (result?.code === 'HOLD_LOST' && result.targets?.some(key => !recovered.has(key))) { // NEW
                    result.targets.forEach(key => recovered.add(key)); await discardLostHolds(result.targets, result.reason, true); // CHANGE
                    if (file() !== current || generation !== contextGeneration) throw new Error('The diagram changed during recovery.'); // NEW
                    captured = ui.getFileData(); capturedRevision = modelRevision; batch.capturedRevision = capturedRevision; // NEW
                    capturedCreations = captureGardenCreations(capturedRevision); // NEW: recovery may remove a rejected creation from the submitted snapshot.
                    const freshClaims = [...new Set((collaboration?.holds || []).filter(h => h.sessionId === localSessionId).map(h => h.claimId))]; // NEW
                    result = await coordinate({ kind: 'save', proposalId: proposalIdFor(current, baseline, captured, freshClaims), baseXml: baseline, xml: captured, claimIds: freshClaims }); // CHANGE: changed recovery content gets a distinct immutable proposal.
                } // NEW
                if (!result || file() !== current || generation !== contextGeneration) throw new Error('The diagram changed before the save completed.'); // CHANGE
                const unchanged = () => tracksModelChanges ? modelRevision === capturedRevision : ui.getFileData() === captured; // CHANGE: native revision checks avoid full-document equality captures.
                if (!result.ok) { // CHANGE
                    if (result.code === 'CONFLICT') { current.__trellisConflict = result.review; background?.state('conflict'); status('Conflicting changes remain open. Use Sharing → Review local changes.'); } // NEW
                    else { background?.state('failed'); if (result.blocked || result.code === 'PERMISSION_DENIED') showBlockedEdit({ ...result, message: result.reason, targets: result.targets || result.blocked?.map(hold => hold.key) || [...dirtyObjects] }); else status(result.reason || 'Saving failed.'); } // NEW
                    if (!explicitMode && unchanged() && result.xml) applyRemote(result.xml, current); // CHANGE
                    throw new Error(result.reason || 'Saving failed.'); // CHANGE // CHANGE
                } // CHANGE
                const nativeStarted = window.performance.now(); // NEW
                const stat = await request('fileStat', { file: current.fileObject.path }); // CHANGE
                if (file() !== current || generation !== contextGeneration) throw new Error('The diagram changed before the save completed.'); // CHANGE
                if (result.resolution) { // NEW
                    current.stat = stat; // NEW
                    if (unchanged()) applyDraftResolution(result.resolution, current); // CHANGE
                    else { // CHANGE: acceptance advances independently of subsequent typing; never replace that newer draft.
                        if (current.patch && ui.diffPages && ui.getPagesForXml && ui.pages?.length) applyRemote(result.resolution.remainingXml, current, stat, captured); // CHANGE: apply only returned differences against the submitted capture.
                        collaborationBaseline = result.resolution.baseXml; current.data = collaborationBaseline; observedXml = ui.getFileData(); // CHANGE
                        for (const [key, fingerprint] of capturedObjects) if (!result.resolution.remaining?.includes(key)) { if (fingerprint == null) savedObjects.delete(key); else savedObjects.set(key, fingerprint); } // CHANGE
                        current.setModified(true); current.__trellisConflict = result.resolution.remaining?.length ? result.resolution.review : null; background?.state(current.__trellisConflict ? 'conflict' : 'pending'); // CHANGE
                    } // CHANGE
                    return new Promise((resolve, reject) => current.fileSaved(result.resolution.baseXml, null, () => { notifyManagedSave(current, generation, saveUser); resolve(); }, reject)); // CHANGE
                } // NEW
                current.stat = stat; current.data = explicitMode ? captured : result.xml; // CHANGE
                for (const [key, fingerprint] of capturedObjects) { if (fingerprint === null) savedObjects.delete(key); else savedObjects.set(key, fingerprint); dirtyObjects.add(key); } current.__trellisConflict = null; // CHANGE: deleted objects have an absent baseline; completed deletions do not accumulate in renderer bookkeeping.
                const policyCovered = !Number.isSafeInteger(result.collaboration?.policyRevision) || graph.__trellisSharedPolicy?.policyRevision >= result.collaboration.policyRevision; // CHANGE
                for (let index = unsavedActions.length - 1; index >= 0; index--) if (policyCovered && unsavedActions[index].revision <= capturedRevision) unsavedActions.splice(index, 1); // CHANGE: retain creation proof until policy adoption covers this accepted save.
                if (explicitMode) { collaborationBaseline = captured; current.setModified(!unchanged()); if (unchanged()) observedXml = captured; pendingHash = null; } // NEW: newer typing and unseen objects remain exactly as displayed.
                else if (unchanged()) { collaborationBaseline = result.xml; if (captured !== result.xml) applyRemote(result.xml, current, current.stat); else { current.setModified(false); observedXml = captured; } } // CHANGE
                else if (current.patch && ui.diffPages && ui.getPagesForXml && ui.pages?.length) applyRemote(result.xml, current, current.stat, captured); // NEW: apply only differences returned by the captured save, leaving subsequent local changes intact.
                else { collaborationBaseline = captured; current.setModified(true); } // NEW: compatibility fallback keeps the captured object bases so unseen peer changes cannot be mistaken for local reversions.
                return new Promise((resolve, reject) => current.fileSaved(explicitMode ? captured : result.xml, null, () => { current.contentChanged?.(); if (background && file() === current && generation === contextGeneration) pendingObjects(); finishGardenCreations(capturedCreations, current, generation, saveUser); void releaseSavedHolds(releaseCandidates, current, generation, saveUser).catch(error => status('Changes saved; releasing editing activity failed: ' + error.message)); background?.state(current.isModified() ? 'pending' : 'saved'); timings({ operationId: batch.id, phase: 'save native completion', durationMs: window.performance.now() - nativeStarted }); notifyManagedSave(current, generation, saveUser); resolve(); }, err => { background?.state('failed'); reject(err); })); // CHANGE: reconcile the captured objects before retiring their creation summary, avoiding a completion-time badge flash.
            }; // NEW
            const slowTimer = window.setInterval(() => { // NEW
                if (file() === current && batch.generation === contextGeneration && batch.stage !== 'waiting for an editing pause' && window.performance.now() - started >= 5000) { const stage = batch.stage === 'queued' && batch.blockedBy ? 'queued behind save #' + batch.blockedBy.id + ' (' + batch.blockedBy.stage + ')' : batch.stage; setSaveStatus(current, 'Still working: ' + (stage || 'saving garden') + ' (' + Math.floor((window.performance.now() - started) / 1000) + ' seconds).'); } // CHANGE: report the actual blocking operation while preserving unrelated warnings.
            }, 1000); // NEW
            batch.promise = collaborationSave.catch(() => {}).then(operation).catch(error => { if (file() === current && batch.generation === contextGeneration) background?.state(current.__trellisConflict ? 'conflict' : 'failed'); throw error; }).finally(() => { // CHANGE: transport and persistence exceptions also leave a precise recoverable failure badge.
                batch.finishFence?.(); // NEW: release waiting expiry processing after native save bookkeeping.
                batch.blockedBy = null; // CHANGE: completed batches do not retain the predecessor chain.
                window.clearInterval(slowTimer); if (current.__trellisSaveBatch === batch) { current.__trellisSaveBatch = null; delete current.__trellisSaveStage; } // NEW
                if (batch.generation === contextGeneration) renderSaveStatus(current); // NEW: resume the countdown for edits made during the completed capture.
                timings({ operationId: batch.id, phase: 'save total', durationMs: window.performance.now() - started }); // NEW
            }); // NEW
            collaborationSave = batch.promise; // CHANGE
        } else { if (batch.capturedRevision === null) batch.barrier = priorRefresh; if (!automatic) { batch.automatic = false; background?.flushQuiet(); } timings({ operationId: batch.id, phase: 'save coalesced', count: 1 }); } // CHANGE
        return batch.promise.then(() => { if (success) success(); }, err => { if (error) error({ message: err.message }); else status('Autosave failed: ' + err.message); }); // CHANGE
    } // CHANGE
    let acquisitionPromise = Promise.resolve(); // NEW
    let stoppingForSave = false; // NEW: mxGraph emits editingStopped even when no label editor was open.
    let editingLabel = false, labelClaim = Promise.resolve(), labelEditorRegistration = null; // CHANGE
    let pendingEdits = [], acquisitionObjects = new Set(), claimDispatched = false, policyActionPending = false; // NEW: one synchronous Users/domain action may produce several model edits before its atomic claim is sent.
    function editObjectIds(edit, manualOnly = false) { // CHANGE
        return (edit.changes || []).filter(change => !change.__trellisUsersActorStamp && (!manualOnly || !editContext || editContext.kindOf(change) === 'manual')).flatMap(change => { // CHANGE
            const cell = change.cell || change.child; if (!cell) return null; // NEW
            if (editContext) return editContext.changeCells(change).map(target => target.id); // CHANGE: detached children retain their pre-edit planting target.
            let planting = null; // NEW: retain the existing fallback for older shells without the context runtime.
            for (let cursor = cell; cursor; cursor = graph.getModel().getParent(cursor)) if (/(?:^|;)tiler_group=1(?:;|$)/.test(cursor.style || '') || cursor.getAttribute?.('planting_id')) planting = cursor; // NEW
            return (planting || cell).id; // NEW
        }).filter(Boolean); // NEW
    } // NEW
    function undoRejected(edit, reason) { // NEW
        for (const item of Array.isArray(edit) ? edit : [edit]) if (item) { item.__trellisUsersRejected = true; item.__trellisUsersRejectedReason = reason; } // CHANGE: initiating creation commands retain the specific rejection rather than reporting an unknown cluster error.
        for (let index = unsavedActions.length - 1; index >= 0; index--) if (unsavedActions[index].edit.__trellisUsersRejected) unsavedActions.splice(index, 1); // NEW
        const previous = graph.__trellisUsersInternalChange; graph.__trellisSharingApplying = true; graph.__trellisUsersInternalChange = true; // NEW
        try { for (const item of (Array.isArray(edit) ? [...edit].reverse() : [edit])) if (item?.undo) item.undo(); } finally { graph.__trellisSharingApplying = false; graph.__trellisUsersInternalChange = previous; observedXml = ui.getFileData(); } status(reason); // NEW
    } // NEW
    /** Reuse the existing all-or-nothing UndoableEdit rejection boundary. */ // NEW
    function installCollaborationHooks() { // NEW
        const model = graph.getModel?.(); if (!model?.addListener || model.__trellisCollaboration) return; model.__trellisCollaboration = true; // NEW
        tracksModelChanges = true; // CHANGE
        model.addListener('change', (_sender, event) => { // NEW
            const edit = event?.getProperty?.('edit'); // CHANGE: rejected transactions and their nested rollback cannot invalidate an accepted capture.
            if (graph.__trellisUsersRejecting || graph.__trellisLocalViewChanging || edit?.__trellisUsersRejected) return; // CHANGE
            if (edit?.changes?.length && editContext && edit.changes.every(change => change.__trellisUsersActorStamp || ['derived-presentation', 'attribution'].includes(editContext.kindOf(change)))) return; // CHANGE: presentation-only transactions cannot become pending content.
            modelRevision++; // CHANGE: internal and remote edits also invalidate pending captures.
            if (!isCollaborative() || identityJoinInProgress || graph.__trellisSharingApplying || graph.__trellisLocalViewChanging || graph.__trellisUsersRejecting || ui.openingFile || ui.__trellisDocumentResetDepth > 0) return; // CHANGE: native reset invalidates captures above, but never claims, dirties or publishes retired objects.
            if (!edit?.changes?.some(change => !change.__trellisUsersActorStamp) || edit.__trellisUsersRejected) return; // CHANGE
            if (!coordinationAvailable()) { undoRejected(edit, lastStatus?.editingAvailability?.reason || info?.editingAvailability?.reason || 'This scope is read-only until a coordinator is available.'); return; } // NEW: internal remote updates have already passed the trusted-update guard.
            if (explicitMode && editObjectIds(edit).some(id => isPendingCell(model.getCell(id)))) { undoRejected(edit, 'Refresh this object and its related changes before editing.'); return; } // NEW
            const before = observedXml || collaborationBaseline || file().data; // CHANGE: the first claim captures its snapshot in the existing deferred operation, without a redundant full-diagram serialization here.
            const page = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || ''; // NEW
            observeGardenCreation(edit, page); // NEW: register the group before either synchronous paint or activity publication.
            const keys = [...new Set(editObjectIds(edit))].map(id => JSON.stringify([page, String(id)])); // CHANGE: generated planting tiles share their source's pending status instead of creating hundreds of badges.
            if (editingForm?.isConnected && formTargets.some(key => keys.includes(key))) { editingForm = null; formTargets = []; } // CHANGE: applying a legacy object form completes its draft; persistence keeps the hold.
            for (const key of keys.length ? keys : ['*']) dirtyObjects.add(key); // NEW
            const badgeStarted = window.performance.now(); background?.changed(); renderBadges(); // CHANGE: rejection and recovery handling below remains intact.
            timings({ phase: 'pending badge', durationMs: window.performance.now() - badgeStarted }); // NEW
            if (window.TrellisSyncTiming && window.requestAnimationFrame) window.requestAnimationFrame(() => timings({ phase: 'pending badge paint', durationMs: window.performance.now() - badgeStarted })); // NEW
            unsavedActions.push({ edit, keys: keys.length ? [...new Set(keys)] : ['*'], revision: modelRevision }); // NEW
            if (!editObjectIds(edit, true).length) { if (acquiring && editObjectIds(edit).some(id => acquisitionObjects.has(id))) pendingEdits.push(edit); return; } // CHANGE: dependent generation rolls back with a rejected manual source; independent generation retains its own save/recovery tracking.
            if (acquiring) { const ids = editObjectIds(edit, true); if (!claimDispatched || ids.every(id => acquisitionObjects.has(id)) || graph.__trellisModuleCreation?.actorUserId === context().userId) { pendingEdits.push(edit); policyActionPending ||= !!graph.__trellisUsersInternalChange; for (const id of ids) acquisitionObjects.add(id); return; } undoRejected(edit, 'Wait for the pending editing hold before changing another object.'); return; } // CHANGE: authorized module creation joins the existing claim drain without waiting for persistence.
            acquiring = true; claimDispatched = false; policyActionPending = !!graph.__trellisUsersInternalChange; pendingEdits = [edit]; acquisitionObjects = new Set(editObjectIds(edit, true)); const current = file(), generation = contextGeneration; // CHANGE
            let capturedXml, capturedRevision; // CHANGE
            acquisitionPromise = Promise.resolve().then(async () => { // CHANGE: serialize an extending creation batch using the existing claim lane.
                let result, requested; // CHANGE
                do { // CHANGE
                    claimDispatched = true; capturedXml = ui.getFileData(); capturedRevision = modelRevision; requested = new Set(acquisitionObjects); // CHANGE
                    const targets = [...requested].map(id => JSON.stringify([page, String(id)])); result = await coordinate({ kind: 'claim', targets, baseXml: before, xml: capturedXml, usersPolicyAction: policyActionPending }); // CHANGE
                    if (file() !== current || generation !== contextGeneration || !result?.ok) return result; // CHANGE
                } while ([...acquisitionObjects].some(id => !requested.has(id))); // CHANGE: new roots added while a claim was in flight receive their own confirmed claim before saving.
                return result; // CHANGE
            }).then(async result => { // CHANGE
                if (file() !== current || generation !== contextGeneration || !result) return; // CHANGE
                if (!result.ok) undoRejected(pendingEdits, result.reason + ' Affected unsaved changes were discarded.'); // CHANGE
                else { observedXml = modelRevision === capturedRevision ? capturedXml : ui.getFileData(); editingForm = document.activeElement?.closest?.('[role="dialog"],.geDialog,.usl-scheduler-dialog'); } // CHANGE
            }).catch(async err => { // NEW
                if (file() !== current || generation !== contextGeneration) return; // CHANGE
                try { undoRejected(pendingEdits, err.message); } // CHANGE // NEW
                catch (discardError) { retainFailedCommit('Discard failed: ' + discardError.message); } // CHANGE // NEW
            }).finally(() => { if (generation === contextGeneration) { acquiring = false; pendingEdits = []; acquisitionObjects.clear(); } }); // NEW
        }); // NEW
        graph.getSelectionModel?.().addListener('change', () => { // NEW
            if (!isCollaborative() || graph.__trellisSharingApplying) return; const objects = selectedObjectKeys(); // NEW
            const holds = collaboration?.holds.filter(h => h.sessionId === localSessionId) || []; // NEW
            const pinned = holdEditors?.pinnedTargets() || []; // NEW
            const leaving = holds.filter(h => !pinned.includes(h.key) && !selectedPlanting(h.key)).map(h => h.key); // CHANGE: navigating among planting siblings continues the same editing session.
            const update = async () => { await coordinate({ kind: 'view', objects }); await acquisitionPromise; if (leaving.length) await releaseHolds(leaving, { automatic: true }); }; update().catch(err => status(err.message)); // CHANGE: navigation must not promote autosave to an immediate manual flush.
        }); // NEW
    } // NEW
    let formActivityTimer = null; // NEW
    /** Observe typing before registered-editor handlers consume it; do not turn private text into a graph change. */ // CHANGE
    for (const type of ['input', 'change', 'compositionstart', 'compositionupdate', 'compositionend']) listenSharing(document, type, event => { // CHANGE
        const field = event.target; if (!isCollaborative() || !event.isTrusted || !field.matches?.('input,textarea,select,[contenteditable="true"]') || field.closest('[data-trellis-frozen],.trellis-collaboration-dialog,.trellis-garden-share-dialog') || field.matches('input[type="search"],[data-trellis-search]') || /search|filter/i.test(field.name + ' ' + field.id)) return; // CHANGE
        if (!field.closest('[data-trellis-collaborative-editor],[data-collaboration-object-id],[data-spacing-row-cell],.trellis-object-details') && !graph.cellEditor?.textarea?.contains(field)) return; // CHANGE
        if (type === 'compositionstart') composingFields.add(field); if (type === 'compositionend') composingFields.delete(field); background?.activity(); // CHANGE
        if (type === 'input' || type === 'change' || type === 'compositionupdate') rememberCreationDraft(field); // NEW: only actual typing or a field change reveals the creator's editing label.
    }, true); // CHANGE
    listenSharing(document, 'input', event => { // NEW: form drafts reserve their object on actual typing, before Apply mutates the model.
        if (event.target.closest('[data-trellis-frozen]')) return; // CHANGE
        if (event.target.closest('[data-trellis-collaborative-editor]')) return; // NEW: registered editors own their claim and recovery lifecycle.
        if (!isCollaborative() || !event.isTrusted || event.target.closest('.trellis-collaboration-dialog,.trellis-garden-share-dialog')) return; // NEW
        const labelCell = editingLabel && graph.cellEditor?.textarea?.contains(event.target) ? graph.cellEditor.editingCell : null; // NEW
        if (labelCell) { // NEW: contenteditable native labels count as editing activity; viewing does not.
            const page = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || ''; // NEW
            labelEditorRegistration?.touch(); labelClaim = labelEditorRegistration?.acquire() || Promise.resolve(); labelClaim = labelClaim.catch(error => status(error.message)); return; // CHANGE // NEW
        } // NEW
        if (!event.target.matches?.('input,textarea,select,[contenteditable="true"]')) return; // CHANGE: independent rich-text details participate in existing object holds.
        const binding = event.target.closest('[data-collaboration-object-id],[data-spacing-row-cell]'); // NEW
        const form = event.target.closest('[role="dialog"],.geDialog,.usl-scheduler-dialog'); if (!binding && !form) return; // NEW
        rememberCreationDraft(event.target); // NEW: unregistered settings dialogs use the same existing selection/binding targets as their claim.
        const page = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || ''; // NEW
        const id = binding?.dataset.collaborationObjectId || binding?.dataset.spacingRowCell; const targets = id ? [logicalObjectKey(JSON.stringify([page, id]))] : selectedObjectKeys(); if (!targets.length) return; // CHANGE
        editingForm = form || binding; formTargets = targets; window.clearTimeout(formActivityTimer); // CHANGE
        formActivityTimer = window.setTimeout(() => coordinate({ kind: 'claim', targets }).then(result => { if (!result) return; if (!result.ok && editingForm?.isConnected) { if (explicitMode) { discardLostHolds(targets, result.reason).catch(() => {}); return; } let message = editingForm.querySelector('[data-collaboration-notice]'); if (!message) { message = note(editingForm, ''); message.dataset.collaborationNotice = ''; message.setAttribute('role', 'status'); } dialogFeedback(message, result.reason + ' Your form entries remain here. Request release before applying them.', 'error'); } }).catch(err => status(err.message)), 250); // CHANGE
    }, true); // NEW
    let badgeLayer = null, badgeFingerprint = '', popover = null, popoverKey = null; // CHANGE: activity details open only through deliberate activation.
    /** Resolve the current badge after live updates replace its original DOM node. */ // CHANGE
    function closeObjectPopover(restoreFocus = false) { // CHANGE
        const anchor = [...(badgeLayer?.querySelectorAll('[data-object-key]') || [])].find(badge => badge.dataset.objectKey === popoverKey); // CHANGE
        if (popover) popover.remove(); popover = null; popoverKey = null; // CHANGE
        anchor?.setAttribute('aria-expanded', 'false'); // CHANGE
        if (restoreFocus && anchor?.isConnected && !anchor.hidden) anchor.focus(); // CHANGE
    } // CHANGE
    listenSharing(document, 'pointerdown', event => { // CHANGE: dismiss without consuming the outside control's normal action or focus.
        if (popover && !popover.contains(event.target) && !badgeLayer?.contains(event.target)) closeObjectPopover(); // CHANGE
    }, true); // CHANGE
    listenSharing(document, 'keydown', event => { // CHANGE: Escape dismisses even after keyboard focus moves outside the panel.
        if (popover && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeObjectPopover(true); } // CHANGE
    }, true); // CHANGE
    /** A user can have several windows/devices; only this session may save this window's draft. */ // CHANGE
    function isLocalActivity(source) { return !!localSessionId && source.sessionId === localSessionId && (!source.userId || source.userId === context().userId) && (!source.deviceId || !info?.deviceId || source.deviceId === info.deviceId); } // CHANGE
    function activityPerson(source) { return isLocalActivity(source) ? source.name || 'You' : (source.name || source.userId || 'Unknown user') + (source.userId === context().userId ? ' (your other session)' : ''); } // CHANGE: retain familiar author names while distinguishing their other sessions.
    /** Shared presentation records keep pending work, presence and ownership independent. No diagram serialization. */ // CHANGE
    function objectActivity() { // CHANGE
        const entries = new Map(), publishedLocal = new Set(), holds = collaboration?.holds || [], state = background?.getSaveStatus?.().state || 'pending'; // CHANGE
        const add = (sourceKey, kind, source, visible = true) => { // CHANGE: aggregate display only; commands still address the original signed hold.
            const key = logicalObjectKey(sourceKey), entry = { key, sourceKey, kind, source, visible }, list = entries.get(key) || []; // CHANGE
            const previous = list.find(item => activityIdentity(item) === activityIdentity(entry)); // CHANGE
            if (previous) previous.visible ||= visible; else list.push(entry); entries.set(key, list); // CHANGE
        }; // CHANGE
        for (const pending of collaboration?.pendingChanges || []) { // CHANGE
            const local = isLocalActivity(pending), targets = local && pending.online ? creationPendingKeys(pending.targets, pending.saveState) : pending.targets; // CHANGE
            for (const key of targets) { add(key, 'pending', pending); if (local) publishedLocal.add(logicalObjectKey(key)); } // CHANGE
        } // CHANGE
        for (const key of creationPendingKeys(dirtyObjects, state)) if (!publishedLocal.has(logicalObjectKey(key))) add(key, 'pending', { userId: context().userId, sessionId: localSessionId, deviceId: info?.deviceId, online: true, saveState: state, name: 'You' }); // CHANGE
        for (const viewer of collaboration?.presence || []) for (const key of viewer.targets) add(key, 'viewing', viewer, !holds.some(hold => logicalObjectKey(hold.key) === logicalObjectKey(key) && hold.sessionId === viewer.sessionId && hold.deviceId === viewer.deviceId)); // CHANGE
        for (const hold of holds) add(hold.key, 'editing', hold, !(isLocalActivity(hold) && !hold.requested && !collaboration?.losses?.some(loss => loss.key === hold.key) && untouchedCreationMember(hold.key, true) && !creationDrafts.has(hold.key))); // CHANGE
        for (const turn of collaboration?.reservations || []) add(turn.key, 'turn', turn); // CHANGE
        return entries; // CHANGE
    } // CHANGE
    /** Use the same wording in badges, the live object dialog and the Sharing overview. */ // CHANGE
    function describeActivity(entry) { // CHANGE
        const { kind, source, key } = entry, person = activityPerson(source), subject = isLocalActivity(source) ? person === 'You' ? 'This window' : person + ' (this window)' : person, uncertain = source.online === false, suffix = uncertain ? ' · offline · status unconfirmed' : ''; // CHANGE
        if (kind === 'pending') { // CHANGE
            const state = source.saveState, meaning = state === 'failed' ? 'save failed' : state === 'conflict' ? 'conflict' : state === 'saving' ? 'saving changes' : 'changed · pending project save'; // CHANGE
            let detail = subject + (uncertain ? ' last reported ' : ' · ') + meaning + (uncertain ? '; current save status is unknown.' : '.'); // CHANGE
            if (!isLocalActivity(source)) { // CHANGE
                if (!(collaboration?.holds || []).some(hold => logicalObjectKey(hold.key) === key || hold.key === '*' || key === '*')) detail += ' No editing hold is reported for this object; this notice does not block editing.'; // CHANGE
            } // CHANGE
            return { label: person + ' · ' + meaning + suffix, detail }; // CHANGE
        } // CHANGE
        if (kind === 'editing') return { label: person + ' · editing' + suffix, detail: subject + ' is editing' + (uncertain ? ' (disconnected or presence unconfirmed)' : '') + '. ' + (source.requested ? 'Release requested. Editing ends in ' + Math.max(0, Math.ceil(((source.requestDeadline ?? source.expiresAt) - Date.now()) / 1000)) + ' seconds. ' : '') + 'The editing hold automatically releases after thirty seconds without a fresh session heartbeat.' }; // CHANGE
        if (kind === 'turn') return { label: person + ' · next turn', detail: subject + ' has the next editing turn. Begin within ' + Math.max(0, Math.ceil((source.until - Date.now()) / 1000)) + ' seconds.' }; // CHANGE
        return { label: person + ' · viewing' + suffix, detail: subject + (uncertain ? ' last reported viewing; current presence is unconfirmed.' : ' is viewing.') }; // CHANGE
    } // CHANGE
    function activityIdentity(entry) { return JSON.stringify([entry.key, entry.kind, entry.source.userId || '', entry.source.deviceId || '', entry.source.sessionId || '', entry.kind === 'editing' || entry.kind === 'turn' ? entry.sourceKey : '']); } // CHANGE: deduplicate child viewing while retaining separate claims and stable controls through save-state changes.
    /** A source's live state determines which existing workflow it may invoke. */ // CHANGE
    function activityCommand(entry) { // CHANGE
        if (entry.kind === 'editing') return { action: 'hold', label: isLocalActivity(entry.source) ? 'Release now' : 'Request release' }; // CHANGE
        if (entry.kind === 'pending' && isLocalActivity(entry.source) && entry.source.saveState !== 'saving') return entry.source.saveState === 'conflict' ? { action: 'review', label: 'Review changes' } : { action: 'save', label: entry.source.saveState === 'failed' ? 'Retry save' : 'Save now' }; // CHANGE
        return { action: '', label: '' }; // CHANGE
    } // CHANGE
    /** Reuse existing persistence/recovery commands; stale views cannot submit actions for a different author. */ // CHANGE
    async function runActivityAction(panel, operation) { // CHANGE
        const owner = panel.__activityContext, valid = () => panel.isConnected && file() === owner.file && contextGeneration === owner.generation && context().userId === owner.actor && info?.shareId === owner.shareId; // CHANGE
        if (panel.__activityBusy || !valid()) return; panel.__activityBusy = true; // CHANGE
        const error = panel.querySelector('[data-status]'); if (error) dialogFeedback(error, ''); // CHANGE
        for (const control of panel.querySelectorAll('[data-activity-action]')) { control.disabled = true; control.dataset.keepDisabled = 'true'; } // CHANGE
        try { await operation(); } catch (failure) { if (valid() && error) { dialogFeedback(error, failure.message, 'error'); error.setAttribute('role', 'alert'); } } // CHANGE
        finally { panel.__activityBusy = false; if (valid()) { announce(); for (const control of panel.querySelectorAll('[data-activity-action]')) { control.disabled = false; control.dataset.keepDisabled = 'false'; } } } // CHANGE
    } // CHANGE
    /** Keyed rows keep focused controls mounted while heartbeats update their descriptions. */ // CHANGE
    function renderActivityRows(container, entries, includeObject = false) { // CHANGE
        const panel = container.closest('[role="dialog"]'); panel.__activityContext ||= { file: file(), generation: contextGeneration, actor: context().userId, shareId: info?.shareId }; // CHANGE
        const existing = new Map([...container.children].map(row => [row.dataset.activityId, row])), seen = new Set(); // CHANGE
        for (const entry of entries) { // CHANGE
            const id = activityIdentity(entry); seen.add(id); let row = existing.get(id); // CHANGE
            if (!row) { row = document.createElement('div'); row.dataset.activityId = id; note(row, '').dataset.activityDescription = ''; container.appendChild(row); } // CHANGE
            row.__activityEntry = entry; const description = describeActivity(entry); row.querySelector('[data-activity-description]').textContent = (includeObject ? objectLabel(entry.key) + ': ' : '') + description.detail; // CHANGE
            const { action, label } = activityCommand(entry); // CHANGE
            let control = row.querySelector('[data-activity-action]'); // CHANGE
            if (action && !control) { // CHANGE
                control = button(label, () => runActivityAction(panel, async () => { // CHANGE
                    const current = row.__activityEntry, latest = [...objectActivity().values()].flat().find(item => activityIdentity(item) === id); // CHANGE
                    if (!latest || !row.dataset.action || activityCommand(latest).action !== row.dataset.action || latest.kind === 'editing' && latest.source.claimId !== current.source.claimId) return; // CHANGE: queued or hidden controls cannot submit after their applicable action changes.
                    if (row.dataset.action === 'save') await saveCurrent(); // CHANGE
                    else if (row.dataset.action === 'review') { closeObjectPopover(); await showDraftConflicts(); } // CHANGE
                    else if (isLocalActivity(latest.source)) await (holdEditors ? holdEditors.handoff([latest.sourceKey]) : releaseHolds([latest.sourceKey])); // CHANGE
                    else await coordinate({ kind: 'request', targets: [latest.sourceKey] }); // CHANGE
                }), row); control.dataset.activityAction = ''; // CHANGE
            } // CHANGE
            row.dataset.action = action; // CHANGE
            if (control) { const focused = document.activeElement === control; control.hidden = !action; control.textContent = label; control.disabled = !!panel.__activityBusy; control.dataset.keepDisabled = String(!!panel.__activityBusy); if (!action && focused) panel.querySelector('[data-activity-close]')?.focus(); } // CHANGE
            let scope = row.querySelector('[data-save-scope]'); if (action === 'save' && !scope) { scope = note(row, 'Saves all committed pending changes in this window.'); scope.dataset.saveScope = ''; } if (scope) scope.hidden = action !== 'save'; // CHANGE
        } // CHANGE
        for (const [id, row] of existing) if (!seen.has(id)) { const focused = row.contains(document.activeElement); row.remove(); if (focused) panel.querySelector('[data-activity-close]')?.focus(); } // CHANGE
    } // CHANGE
    function updateObjectPopover() { // CHANGE: live pending status and ownership retain focus and the open panel.
        if (!popover) return; // CHANGE
        const entries = objectActivity(), records = [...(entries.get(popoverKey) || []), ...(popoverKey === '*' ? [] : entries.get('*') || [])]; // CHANGE
        renderActivityRows(popover.querySelector('[data-activity-rows]'), records); // CHANGE
        popover.querySelector('[data-editing-status]').textContent = records.length ? '' : 'No viewing activity, pending changes, or editing holds are currently reported for this object.'; // CHANGE: automatic presence expiry leaves the open details panel useful without retaining a stale viewing row.
        const peers = lastStatus?.connectedPeers ?? lastStatus?.connectedCollaborators; // CHANGE
        popover.querySelector('[data-connection-status]').textContent = peers == null ? 'Connection status is unavailable; reported activity may be out of date.' : peers > 0 ? 'Other computers are connected; reported activity updates may be delayed.' : 'Working locally. No other computers are connected; their activity may be out of date.'; // CHANGE
        if (popover.isConnected) { const bounds = popover.getBoundingClientRect(); if (bounds.bottom > window.innerHeight - 12) popover.style.top = Math.max(12, window.innerHeight - bounds.height - 12) + 'px'; } // CHANGE: expanded session explanations and actions stay within the viewport.
    } // CHANGE
    function showObjectPopover(key, anchor) { // CHANGE
        if (popoverKey === key && popover) { closeObjectPopover(); return; } closeObjectPopover(); // CHANGE: activating another badge switches objects; the same badge toggles closed.
        popoverKey = key; anchor.setAttribute('aria-expanded', 'true'); popover = document.createElement('section'); popover.setAttribute('role', 'dialog'); popover.setAttribute('aria-label', 'Activity for ' + objectLabel(key)); // CHANGE
        popover.style.cssText = 'position:fixed;z-index:' + GRAPH_OVERLAY_Z.CONTROL_TOP + ';width:324px;max-width:calc(100vw - 24px);box-sizing:border-box;max-height:min(480px,calc(100vh - 24px));overflow:auto;padding:12px;background:var(--trellis-surface-base,#fff);color:var(--trellis-surface-ink,#111827);border:1px solid var(--trellis-control-border,#9ca3af);border-radius:6px;box-shadow:0 6px 18px #0003;font:13px Arial;'; // CHANGE: expanded activity details sit above ordinary controls and below modal dialogs.
        popover.classList.add('trellis-surfaces'); // NEW: shared surface hierarchy.
        const bounds = anchor.getBoundingClientRect(); popover.style.left = Math.max(12, Math.min(bounds.left, window.innerWidth - 324)) + 'px'; popover.style.top = Math.max(12, Math.min(bounds.bottom + 4, window.innerHeight - 312)) + 'px'; // NEW
        note(popover, objectLabel(key)); // NEW
        const rows = document.createElement('div'); rows.dataset.activityRows = ''; popover.appendChild(rows); // CHANGE
        note(popover, '').dataset.editingStatus = ''; note(popover, '').dataset.connectionStatus = ''; // CHANGE
        const error = note(popover, ''); error.dataset.status = ''; error.setAttribute('role', 'status'); // CHANGE
        // CHANGE: activity notifications keep this panel current; internal authority confirmation still uses refreshActivity.
        button('Close', () => closeObjectPopover(true), popover, 'close').dataset.activityClose = ''; updateObjectPopover(); // CHANGE
        for (const type of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'click', 'keydown', 'keypress', 'keyup']) popover.addEventListener(type, e => { e.stopPropagation(); }); // CHANGE: panel input must not invoke graph shortcuts or selection gestures.
        document.body.appendChild(popover); updateObjectPopover(); popover.querySelector('button:not([hidden])')?.focus(); // CHANGE: keep details open when the pointer leaves, and clamp the mounted panel.
    } // NEW
    function renderBadges() { // NEW
        if (!graph.container || !isCollaborative()) { badgeLayer?.remove(); badgeLayer = null; badgeFingerprint = ''; closeObjectPopover(); return; } // NEW
        pruneCreationDrafts(); // NEW
        const entries = new Map(), pageId = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || ''; // CHANGE
        for (const [key, records] of objectActivity()) { const labels = [...new Set(records.filter(entry => entry.visible).map(entry => describeActivity(entry).label))]; if (labels.length) entries.set(key, labels); } // CHANGE
        for (const [key] of entries) { // CHANGE: hidden objects remain listed in the overview, without thousands of hidden DOM badges.
            if (key === '*') { entries.delete(key); continue; } // CHANGE
            const [page, id] = JSON.parse(key); // CHANGE
            if (page !== pageId || !graph.view?.getState(graph.getModel?.().getCell(id))) entries.delete(key); // CHANGE
        } // CHANGE
        const fingerprint = JSON.stringify([pageId, ...entries]); // CHANGE: view changes rebuild badges when rendered membership changes.
        if (!badgeLayer) { badgeLayer = document.createElement('div'); badgeLayer.dataset.collaborationBadges = ''; badgeLayer.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:20;'; graph.container.appendChild(badgeLayer); } // NEW
        if (fingerprint !== badgeFingerprint) { // NEW
            badgeFingerprint = fingerprint; badgeLayer.replaceChildren(); // NEW
            for (const [key, labels] of entries) { // NEW
                if (key === '*') continue; const [page, id] = JSON.parse(key); if (page !== pageId) continue; const cell = graph.getModel?.().getCell(id); if (!cell) continue; // NEW
                const badge = button(labels.join(' · '), () => showObjectPopover(key, badge), badgeLayer); badge.dataset.objectKey = key; badge.setAttribute('aria-label', objectLabel(key) + ': ' + labels.join(', ')); badge.setAttribute('aria-haspopup', 'dialog'); badge.setAttribute('aria-expanded', String(popoverKey === key && !!popover)); // CHANGE: no native hover tooltip; native buttons retain Enter/Space activation.
                badge.style.cssText += 'position:absolute;pointer-events:auto;font-size:11px;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:color-mix(in srgb,var(--trellis-surface-base,#fff) 50%,transparent);'; // CHANGE: only the fill is translucent; text, border and focus outline remain opaque.
                for (const type of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'click', 'keydown', 'keypress', 'keyup']) badge.addEventListener(type, e => { e.stopPropagation(); }); // CHANGE
            } // NEW
        } // NEW
        for (const badge of badgeLayer.querySelectorAll('[data-object-key]')) { const [, id] = JSON.parse(badge.dataset.objectKey), cell = graph.getModel?.().getCell(id), state = graph.view?.getState(cell); badge.hidden = !state; if (state) { graph.__trellisOverlayViewport?.pin(badge, state.x + state.width, state.y); const left = state.x + state.width + 4 + 'px', top = state.y + 'px'; if (badge.style.left !== left) badge.style.left = left; if (badge.style.top !== top) badge.style.top = top; } } // CHANGE: do not rewrite stationary badge geometry.
        updateObjectPopover(); // NEW
    } // NEW
    const collaborationTimer = window.setInterval(async () => { // NEW
        if (sharingDisposed || !isCollaborative() || acquiring) return; // CHANGE
        try { // NEW
            if (editingForm && !editingForm.isConnected) { editingForm = null; const pinned = holdEditors?.pinnedTargets() || []; const targets = (collaboration?.holds || []).filter(hold => hold.sessionId === localSessionId && !pinned.includes(hold.key)).map(hold => hold.key); if (targets.length) await releaseHolds(targets, { automatic: true }); } // CHANGE
            await readRemote('view'); // CHANGE: retain cadence while serializing content applications.
        } catch (err) { status(err.message); } // NEW
    }, 5000); // NEW
    listenSharing(window, 'beforeunload', () => { window.clearInterval(collaborationTimer); closeObjectPopover(); closeSyncPopover(); }); // CHANGE
    const unsubscribeActivity = bridge.onActivity?.(snapshot => { if (sharingDisposed) return; // CHANGE
        if (snapshot.diagramPath === context().diagramPath && snapshot.shareId === info?.shareId) adoptActivity(snapshot.collaboration); }); // NEW
    listenSharing(window, 'beforeunload', () => { background?.dispose(); }); // NEW
    if (graph.view?.addListener) for (const event of ['scale', 'translate', 'scaleAndTranslate']) graph.view.addListener(event, renderBadges); // NEW
    graph.addListener?.('trellisModuleLayoutChanged', renderBadges);
    ui.editor.addListener?.('pageSelected', renderBadges); // NEW
    installCollaborationHooks(); // NEW
    if (graph.addListener) { // NEW: explicit native label-editing intent acquires a hold before text is committed.
        graph.addListener('startEditing', (_sender, event) => { // CHANGE
            if (!isCollaborative()) return; const cell = event.getProperty?.('cell') || graph.getSelectionCell?.(); if (!cell) return; // NEW
            const page = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || ''; let planting = null; // NEW
            for (let cursor = cell; cursor; cursor = graph.getModel().getParent(cursor)) if (/(?:^|;)tiler_group=1(?:;|$)/.test(cursor.style || '') || cursor.getAttribute?.('planting_id') || cursor.getAttribute?.('tiler_group') === '1') planting = cursor; // NEW
            labelEditorRegistration?.dispose(); labelEditorRegistration = null; // NEW
            labelEditorRegistration = holdEditors?.register({ // CHANGE: ordinary labels use the same editing lifecycle as planting labels. // NEW
                kind: 'label', title: 'Object label', element: () => graph.cellEditor?.textarea, targets: [JSON.stringify([page, planting?.id || cell.id])], restore: draft => { if (graph.cellEditor?.textarea) graph.cellEditor.textarea.innerHTML = draft.labelHtml; }, capture: () => ({ pageId: page, objectId: planting?.id || cell.id, labelCellId: cell.id, labelHtml: graph.cellEditor?.textarea?.innerHTML || '' }), // NEW
                save() { if (graph.cellEditor?.editingCell === cell) { stoppingForSave = true; try { graph.stopEditing(false); } finally { stoppingForSave = false; } } return true; }, // NEW
                discard() { if (graph.cellEditor?.editingCell === cell) { stoppingForSave = true; try { graph.stopEditing(true); } finally { stoppingForSave = false; } } } // NEW
            }); // NEW
            labelClaim = Promise.resolve(); // CHANGE: opening an unchanged label does not claim editing activity.
        }); // CHANGE
        graph.addListener('editingStarted', () => { editingLabel = true; labelEditorRegistration?.checkpoint?.(); }); // CHANGE // NEW
        graph.addListener('editingStopped', () => { const wasEditing = editingLabel; editingLabel = false; if (!wasEditing || stoppingForSave || !isCollaborative()) return; labelEditorRegistration?.complete?.(); labelEditorRegistration?.dispose(); labelEditorRegistration = null; labelClaim.then(() => { const pinned = holdEditors?.pinnedTargets() || [], targets = (collaboration?.holds || []).filter(hold => hold.sessionId === localSessionId && !pinned.includes(hold.key)).map(hold => hold.key); if (targets.length) return releaseHolds(targets, { automatic: true }); }).catch(err => status(err.message)); }); // CHANGE
    } // NEW
    window.Trellis = window.Trellis || {};
    function commentSaveContext() { // NEW: bind pending comment commands to a single managed file and user generation.
        return isCollaborative() ? JSON.stringify([contextGeneration, info.shareId, context().userId]) : null; // NEW
    } // NEW

    let discussionXml, discussionDocument; const discussionPages = new Map(); // NEW: decode a saved page only when a comment command needs its baseline.
    function savedDiscussion(pageId, objectId) { // NEW
        if (!isCollaborative() || !collaborationBaseline || explicitMode && viewIdentity !== context().userId) return undefined; // NEW
        if (discussionXml !== collaborationBaseline) { // NEW
            const parsed = window.mxUtils.parseXml(collaborationBaseline); // NEW
            if (parsed.getElementsByTagName('parsererror').length || !['mxfile', 'mxGraphModel'].includes(parsed.documentElement?.nodeName)) throw new Error('The saved discussion could not be read.'); // NEW
            discussionXml = collaborationBaseline; discussionDocument = parsed.documentElement; discussionPages.clear(); // NEW
        } // NEW
        if (!discussionPages.has(pageId)) { // NEW
            const standalone = discussionDocument.nodeName === 'mxGraphModel'; // NEW
            const page = standalone ? null : [...discussionDocument.getElementsByTagName('diagram')].find(node => node.getAttribute('id') === pageId); // NEW
            const model = standalone ? discussionDocument : page && window.Editor.parseDiagramNode(page, true); // NEW
            const modelRoot = model?.getElementsByTagName('root')[0]; // NEW
            if ((standalone || page) && !modelRoot) throw new Error('The saved discussion page could not be read.'); // NEW
            const objects = new Map(); // NEW
            for (const node of Array.from(modelRoot?.children || [])) { // NEW
                const id = node.getAttribute('id') || node.getElementsByTagName('mxCell')[0]?.getAttribute('id'); // NEW
                if (id) objects.set(id, node.getAttribute('trellis_comments_json') || ''); // NEW
            } // NEW
            discussionPages.set(pageId, objects); // NEW
        } // NEW
        return discussionPages.get(pageId).get(String(objectId)) ?? null; // NEW: an absent object is distinct from a saved object without comments.
    } // NEW

    function notifyManagedSave(current, generation, actor) { // NEW
        if (file() === current && generation === contextGeneration && actor === context().userId) { graph.fireEvent?.(new mxEventObject('trellisManagedSaveCompleted')); } // CHANGE
    } // NEW

    /** Explicit forms keep their private drafts until the existing claim and collaborative save have both settled. */ // CHANGE
    async function settleObjectEdits(options = {}) { // CHANGE
        if (!isCollaborative()) return; const current = file(), originalContext = commentSaveContext(); // CHANGE
        await acquisitionPromise; // CHANGE
        if (file() !== current || commentSaveContext() !== originalContext) throw new Error('The diagram or user changed before the edit was saved.'); // CHANGE
        await saveCurrent(options); // CHANGE: object commands may use the automatic quiet queue.
        if (file() !== current || commentSaveContext() !== originalContext) throw new Error('The diagram or user changed while saving the edit.'); // NEW
        if (options.release) await releaseUnpinnedHolds(); // CHANGE: command cleanup must not release an active planner's hold.
    } // CHANGE
    /** Hand off completed edits while retaining holds pinned by an active editor. */ // NEW
    async function releaseUnpinnedHolds() { // NEW
        const pinned = holdEditors?.pinnedTargets() || [], targets = (collaboration?.holds || []).filter(hold => hold.sessionId === localSessionId && !pinned.includes(hold.key)).map(hold => hold.key); // NEW
        if (targets.length) await coordinate({ kind: 'release', targets }); // NEW
    } // NEW
    let authorChangeTask = null; // CHANGE
    function prepareAuthorChange() { // CHANGE
        if (!isCollaborative() && !file()?.__trellisDisableDrafts) return true; // CHANGE: recognized local gardens also resolve the outgoing author's work.
        if (authorChangeTask) return authorChangeTask; // CHANGE
        const current = file(), generation = contextGeneration, actor = context().userId; // CHANGE
        const valid = () => file() === current && generation === contextGeneration && actor === context().userId; // CHANGE
        const run = async () => { // CHANGE
            if (await holdEditors?.transition() === false || !valid()) return false; // CHANGE
            await acquisitionPromise; await collaborationSave.catch(() => {}); await current.__trellisLocalSavePending; if (!valid()) return false; // CHANGE
            if (!current.isModified()) return true; // CHANGE
            const choice = await new Promise(resolve => { // CHANGE
                const panel = showDialog('Unsaved garden changes'); note(panel, 'Save or discard changes before changing the active author.'); // CHANGE
                window.TrellisLoading?.requireInput(panel, 'author-change'); // NEW
                dialog.__onClose = () => resolve('cancel'); // CHANGE
                const finish = value => { dialog.__onClose = null; closeDialog(); resolve(value); }; // CHANGE
                button('Save changes', () => finish('save'), panel, 'add', "Save these changes for the current project."); button('Discard changes', () => finish('discard'), panel, 'danger', "Discard these unsaved changes."); button('Cancel', () => finish('cancel'), panel, 'close'); // CHANGE // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
            }); // CHANGE
            if (!valid() || choice === 'cancel') return false; // CHANGE
            if (choice === 'discard') { await openLatestSavedVersion(); return context().userId === actor; } // CHANGE
            await saveCurrent(); // CHANGE
            return valid() && !current.isModified(); // CHANGE
        }; // CHANGE
        const task = run().catch(error => { status(error.message); return false; }).finally(() => { if (authorChangeTask === task) authorChangeTask = null; }); authorChangeTask = task; return task; // CHANGE
    } // CHANGE
    /** Failed compensation blocks persistence until verified saved content replaces the graph. */ // CHANGE
    function retainFailedCommit(reason) { // CHANGE
        if (!isCollaborative()) return; // CHANGE
        holdEditors?.freeze(['*'], reason); // CHANGE
        holdEditors?.setBlockedActions(['*'], [{ id: 'saved-version', label: 'Open latest saved version', run: openLatestSavedVersion }], 'Discards all unsaved work in this window.'); // CHANGE
        status(reason, () => showSavingRecovery(reason)); // CHANGE
    } // CHANGE
    window.Trellis.sharing = { prepareAuthorChange, commitOpenEditors: () => holdEditors?.commitOpenEditors(), hasUncommittedEditors: () => holdEditors?.hasUncommittedEditors(), editorRevision: () => holdEditors?.editorRevision(), retainFailedCommit, showBlockedEdit, openLatestSavedVersion, resolveEditorCell, ensureManaged, prepareInvite, validateInvite, showJoinDialog, showSharingDialog, showCoordinationSettings: () => showSharingDialog({ coordination: true }), refresh, whenDocumentReady, whenOpenReady, whenMapReady, context, describeStatus, settleObjectEdits, registerEditor: registerSharingEditor, rejectOperation: (edit, reason) => undoRejected(edit, reason), releaseRemovedCreations, registerObjectForm: config => holdEditors?.registerForm(config), whenEditingReady: async () => { const current = file(), generation = contextGeneration, actor = context().userId; await acquisitionPromise; if (current !== file() || generation !== contextGeneration || actor !== context().userId) throw new Error('The editing context changed before the operation could begin.'); }, transitionEditor: (operation, navigation) => holdEditors ? holdEditors.transition(operation, navigation) : Promise.resolve(operation()), activeEditorTargets: () => holdEditors?.activeTargets() || [], getStatus: () => lastStatus, getInfo: () => info, isApplyingRemote: () => !!graph.__trellisSharingApplying, isExplicitRefresh: () => explicitMode && isCollaborative(), isPendingCell, permissionChanges: () => unsavedActions.filter(action => !action.edit.__trellisUsersRejected && !action.edit.undone).flatMap(action => action.edit.changes || []), whenHistoryPublished: () => savedQueue, historyXml: async () => (await coordinate({ kind: 'history-state' }))?.xml, reviewNotification: id => incoming?.showNotification(id), getReviewGroups: () => incoming?.getGroups() || [], getPendingChanges: () => (incoming?.getGroups() || []).filter(group => group.pendingView !== false) }; // CHANGE: registered editors retain their API and report draft disposal to creation-badge presentation.
    /** Blocked operations retain their fields and expose existing activity/access commands in place. */ // CHANGE
    function showBlockedEdit(error, element) { // CHANGE
        const current = file(), generation = contextGeneration, actor = context().userId; // CHANGE
        const host = element || document.activeElement?.closest?.('[data-trellis-collaborative-editor]') || graph.container; // CHANGE
        if (!host) return; host.querySelector('[data-trellis-blocked-edit]')?.remove(); // CHANGE
        const notice = document.createElement('section'); notice.dataset.trellisBlockedEdit = ''; notice.dataset.trellisReviewAllow = ''; notice.setAttribute('role', 'status'); // CHANGE
        notice.style.cssText = 'padding:8px;margin:6px 0;border:1px solid #a65b00;background:#fff4d6;color:#452700;font:13px/1.4 Arial;'; // CHANGE
        note(notice, error.message || error.reason || 'Saving is blocked. Your entries remain here.'); const message = note(notice, ''); message.dataset.status = ''; // CHANGE
        const valid = () => notice.isConnected && file() === current && contextGeneration === generation && context().userId === actor; // CHANGE
        const run = action => async () => { if (!valid()) throw new Error('The editor or author changed.'); await action(); }; // CHANGE
        const holds = error.blocked || [], targets = error.targets || holds.map(hold => hold.key); // CHANGE
        if (holds.length) { // CHANGE
            button('View blocking edit', run(() => { showObjectPopover(holds[0].key, notice); if (popover) popover.style.zIndex = '2147483150'; }), notice); // CHANGE
            if (holds.some(hold => !hold.local && hold.sessionId !== localSessionId)) button('Request release', run(async () => { const result = await coordinate({ kind: 'request', targets: holds.filter(hold => !hold.local && hold.sessionId !== localSessionId).map(hold => hold.key) }); if (!result?.ok) throw new Error(result?.reason || 'Release could not be requested.'); message.textContent = 'Release requested. Retry Save when editing is available.'; }), notice); // CHANGE
        } else if (!actor) button('Project access', run(() => users()?.showAccessUnavailable?.()), notice); // CHANGE
        else if (error.code === 'PERMISSION_DENIED' || error.code === 'TRELLIS_EDIT_REJECTED') button('Request Access', run(() => { const cell = resolveEditorCell(targets[0], true); if (!cell) throw new Error('The object is no longer available.'); users()?.openAccessRequestDialog?.(cell); }), notice); // CHANGE
        host.prepend(notice); status(error.message || error.reason || 'Saving is blocked.', () => { if (valid()) notice.querySelector('button')?.focus(); }); // CHANGE
    } // CHANGE
    /** Replace a quarantined diagram only with verified accepted XML; failed loading retains quarantine. */ // CHANGE
    async function openLatestSavedVersion() { // CHANGE
        const current = file(), generation = contextGeneration, actor = context().userId, original = ui.getFileData(); // CHANGE
        const result = isCollaborative() ? await coordinate({ kind: 'reset-view' }) : await new Promise((resolve, reject) => { // CHANGE
            current.getLatestVersion(saved => resolve({ ok: true, xml: saved.getData(), stat: saved.stat }), error => reject(new Error(error?.message || String(error)))); // CHANGE: read the saved local file with native draft discovery disabled.
        }); // CHANGE
        if (!result?.ok || typeof result.xml !== 'string') throw new Error(result?.reason || 'The latest saved version could not be loaded.'); // CHANGE
        if (file() !== current || contextGeneration !== generation || context().userId !== actor) throw new Error('The document or author changed before recovery.'); // CHANGE
        if (!window.LocalFile || !ui.fileLoaded) throw new Error('Saved-version recovery is unavailable. Keep this diagram open and retry.'); // CHANGE
        // Decode every page before replacing the current file, including compressed pages. // CHANGE
        const parsed = window.mxUtils?.parseXml(result.xml); // CHANGE
        if (parsed) { // CHANGE
            if (parsed.getElementsByTagName('parsererror').length || !['mxGraphModel', 'mxfile'].includes(parsed.documentElement.nodeName)) throw new Error('The saved diagram is invalid.'); // CHANGE
            const pages = parsed.documentElement.nodeName === 'mxfile' ? [...parsed.getElementsByTagName('diagram')] : [parsed.documentElement]; // CHANGE
            if (!pages.length) throw new Error('The saved diagram has no pages.'); // CHANGE
            for (const page of pages) { const model = page.nodeName === 'diagram' ? window.Editor.parseDiagramNode(page, true) : page; if (!model?.getElementsByTagName('root').length) throw new Error('A saved diagram page is invalid.'); if (window.mxCodec && window.mxGraphModel) new window.mxCodec(model.ownerDocument).decode(model, new window.mxGraphModel()); } // CHANGE
        } // CHANGE
        const replacement = new window.LocalFile(ui, result.xml, current.getTitle()); replacement.__trellisDisableDrafts = true; replacement.fileObject = current.fileObject; replacement.stat = result.stat || current.stat; replacement.setModified(false); // CHANGE
        const replace = async () => { try { await ui.fileLoaded(replacement); } catch (error) { if (file() !== current) { try { await ui.fileLoaded(current); ui.setFileData(original); } catch (_) { /* The original error and capture quarantine remain authoritative. */ } } throw error; } }; // CHANGE
        if (editContext?.replaceDocument) await editContext.replaceDocument(replace); else await replace(); // CHANGE
        closeDialog(); status('Latest saved version opened.'); // CHANGE
    } // CHANGE
    function showSavingRecovery(reason) { // CHANGE
        const current = file(), generation = contextGeneration, actor = context().userId, panel = showDialog('Saving is blocked'); // CHANGE
        note(panel, reason); note(panel, 'Discards all unsaved work in this window.'); // CHANGE
        button('Open latest saved version', async () => { if (file() !== current || contextGeneration !== generation || context().userId !== actor) throw new Error('The document or author changed.'); await openLatestSavedVersion(); }, panel, 'danger', "Open the latest saved project version; review any unsaved-work warning before continuing."); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
    } // CHANGE
    /** Authenticate, initialize the remembered base, then claim and save the same account transition. */ // NEW
    window.Trellis.sharing.finishIdentityJoin = async function (options) { // NEW
        if (identityJoinInProgress) throw new Error('This invitation is already being completed.'); // NEW
        const current = file(); identityJoinInProgress = true; // NEW
        try { // NEW
            await refresh(); // CHANGE: classify the approved device before verifying its invitation proof.
            const result = await users().finishIdentityJoin(options); if (!result.ok) return result; // CHANGE: normal editing availability requires the invited account to be authenticated first.
            policyActionPending = true; // CHANGE: guided joins bypass the normal model claim hook; their verified account transition must retain its protected intent through the managed save.
            if (file() !== current) throw new Error('The project changed before the invitation could be saved.'); // NEW
            await refresh(); // CHANGE: native policy evaluates the verified provisional actor before its protected account transition.
            if (file() !== current || context().userId !== result.user.id) throw new Error('The project account changed before claiming this invitation.'); // CHANGE
            if (isCollaborative() && current.isModified()) { // CHANGE
                const claim = await coordinate({ kind: 'claim', baseXml: collaborationBaseline || current.data, xml: ui.getFileData(), usersPolicyAction: true }); // CHANGE
                if (!claim?.ok) throw new Error(claim?.reason || 'Project access is still loading. Resume the invitation.'); // CHANGE
            } // CHANGE
            const generation = contextGeneration, actor = context().userId, deadline = performance.now() + 10000; // CHANGE
            while (isCollaborative() && !coordinationAvailable()) { // CHANGE
                if (file() !== current || generation !== contextGeneration || actor !== context().userId) throw new Error('The project or account changed before accepting this invitation.'); // CHANGE
                if (performance.now() >= deadline) throw new Error(lastStatus?.editingAvailability?.reason || info?.editingAvailability?.reason || 'Waiting for a verified coordinator response.'); // CHANGE
                await new Promise(resolve => setTimeout(resolve, 100)); await refresh(); // CHANGE: retain real heartbeat timing and the public read-only boundary.
            } // CHANGE
            if (file() !== current || context().userId !== result.user.id) throw new Error('The project account changed before saving. Resume the invitation.'); // NEW
            await saveCurrent(); return result; // NEW
        } finally { identityJoinInProgress = false; } // NEW
    }; // NEW
    /** Generated descendants and derived tasks share source freshness; unrelated ancestors do not freeze content editing. */ // CHANGE
    function isPendingCell(cell) {
        const recoveryPage = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || ''; // NEW
        const frozen = holdEditors?.frozenTargets() || []; // CHANGE // CHANGE
        const active = holdEditors?.activeTargets() || []; // CHANGE // CHANGE
        if (discardFailure) return true; // CHANGE: failed rollback cannot release editing authority.
        if (frozen.length && cell && affectsTarget(frozen, cell.id, recoveryPage) && !affectsTarget(active, cell.id, recoveryPage)) return true; // CHANGE: close-time handlers cannot submit into a frozen object's live graph.
        if (discardingTargets.has('*')) return true; // CHANGE
        if (discardingTargets.size) for (let cursor = cell; cursor; cursor = graph.getModel?.().getParent(cursor)) if (discardingTargets.has(JSON.stringify([recoveryPage, String(cursor.id)]))) return true; // CHANGE: an empty recovery index cannot match any ancestor.
        if (!explicitMode || !isCollaborative() || !cell) return false;
        if (!viewIdentity) return true; // NEW: loading/recovery cannot expose editing against an unknown remembered base.
        const pending = incoming?.getGroups() || [], page = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || '';
        if (pending !== indexedPending) { indexedPending = pending; const stale = pending.filter(group => group.pendingView !== false); pendingKeys = new Set(stale.flatMap(group => [...group.keys, ...group.targets])); pendingStructure = stale.some(group => group.structural); } // CHANGE: an already-current shared review does not make the canvas stale.
        if (refreshingTargets.has('*') || pendingStructure) return true; // CHANGE
        if (!pendingKeys.size && !refreshingTargets.size) return false; // NEW: skip dependency parsing only after frozen, recovery, loading, and structural boundaries have been checked.
        let logical = cell; // NEW: ancestors are not automatically content dependencies; a new sibling must not freeze the entire canvas.
        for (let cursor = cell; cursor; cursor = graph.getModel().getParent(cursor)) if (/(?:^|;)tiler_group=1(?:;|$)/.test(cursor.style || '') || cursor.getAttribute?.('planting_id') || cursor.getAttribute?.('tiler_group') === '1') logical = cursor; // CHANGE
        const ids = new Set([String(cell.id), String(logical.id)]); // NEW
        const source = cell.getAttribute?.('derived_source_group_id'); if (source) ids.add(source); // NEW
        if (cell.getAttribute?.('kanban_card') === '1' || /(?:^|;)kanban_card=1(?:;|$)/.test(cell.style || '')) for (const id of String(cell.getAttribute?.('linkedTo') || '').split(',').map(value => value.trim()).filter(Boolean)) ids.add(id); // NEW
        for (const id of ids) {
            const key = JSON.stringify([page, id]), raw = JSON.stringify(['', id]); // CHANGE
            if (refreshingTargets.has(key) || pendingKeys.has(key) || (ui.pages?.length || 1) === 1 && pendingKeys.has(raw)) return true; // CHANGE
        }
        return false;
    }
    function adoptPolicy(state) { // NEW: Users reads effective policy without rewriting stale content or acquiring editing holds.
        if (state?.policyDelta && Number.isSafeInteger(graph.__trellisSharedPolicy?.policyRevision) && state.policyRevision <= graph.__trellisSharedPolicy.policyRevision) return false; // CHANGE: repeated status snapshots cannot request the predecessor of an already applied delta.
        if (state?.policyDelta && !state.policy) { const previous = graph.__trellisSharedPolicy, delta = state.policyDelta; if (!previous || previous.policyHash !== delta.baseHash) { void coordinate({ kind: 'get' }).catch(error => status(error.message)); return false; } const cells = new Map(previous.cells); for (const key of delta.removed) cells.delete(key); for (const cell of delta.cells) cells.set(cell.key, cell); state = { ...state, policy: { plotPolicy: delta.plotPolicy, store: delta.store, teams: delta.teams, cells: [...cells.values()] } }; } // CHANGE: a missing predecessor requests a full policy without applying an unbound delta.
        if (!explicitMode || !state?.policy) return;
        if (state.actorUserId && state.actorUserId !== context().userId || state.sessionId && localSessionId && state.sessionId !== localSessionId) return false; // CHANGE
        const previousRevision = graph.__trellisSharedPolicy?.policyRevision; // CHANGE
        if (Number.isSafeInteger(previousRevision) && (!Number.isSafeInteger(state.policyRevision) || state.policyRevision <= previousRevision)) return false; // CHANGE
        const previous = graph.__trellisSharedPolicy?.cells || new Map();
        const cells = new Map([...previous.keys()].map(key => [key, { attributes: {} }]));
        for (const cell of state.policy.cells) cells.set(cell.key, cell);
        graph.__trellisSharedPolicy = { ...state.policy, diagramId: info?.diagramId, policyRevision: state.policyRevision, policyHash: state.policyHash, cells }; // CHANGE
        collaboration = { ...collaboration, policy: state.policy, policyHash: state.policyHash, policyRevision: state.policyRevision }; if (lastStatus) lastStatus.collaboration = collaboration; // CHANGE
        users()?.revalidateCurrentSession?.();
        return true; // CHANGE
    }
    /** Match a lost logical parent without confusing reused IDs on other pages. */ // CHANGE
    function affectsTarget(targets, id, page = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || '') { // CHANGE
        let cell = graph.getModel?.().getCell(id); // CHANGE
        do { if (targets.includes('*') || targets.includes(JSON.stringify([page, String(cell?.id || id)])) || targets.includes(JSON.stringify(['', String(cell?.id || id)]))) return true; cell = cell && graph.getModel().getParent(cell); } while (cell); // CHANGE
        return false; // CHANGE
    } // CHANGE
    if (explicitMode && !window.TrellisIncomingChanges) { status('Incoming change review could not load. Reopen Trellis before editing shared garden projects.'); graph.setEnabled?.(false); return; } // CHANGE: project terminology.
    if (explicitMode) incoming = window.TrellisIncomingChanges.create(ui, { // NEW
        projectTitle: () => file()?.getTitle?.() || info?.filename || 'Current project', // NEW
        coordinate, status, timing: timings,
        settle: async () => { await acquisitionPromise; await collaborationSave; },
        beginRefresh: () => { // NEW: capture prior work before installing the save barrier, avoiding a save/refresh wait cycle.
            const claims = acquisitionPromise, saves = collaborationSave, previous = refreshSaveBarrier;
            let finish; refreshSaveBarrier = new Promise(resolve => { finish = resolve; });
            return { settle: async () => { await previous; await claims; await saves; }, finish };
        },
        blockedTargets: () => { const held = collaboration?.holds.filter(hold => hold.sessionId === localSessionId).map(hold => hold.key) || []; return [...(holdEditors?.pinnedTargets() || []), ...(acquiring ? ['*'] : []), ...(editingForm?.isConnected ? formTargets : []), ...(graph.isEditing?.() ? selectedObjectKeys() : []), ...(file()?.isModified() ? held.length ? held : ['*'] : [])]; }, // CHANGE
        freeze: targets => { refreshingTargets = new Set(targets); return () => { refreshingTargets.clear(); }; },
        applying: operation => {
            const before = graph.__trellisSharingApplying, internal = graph.__trellisUsersInternalChange;
            graph.__trellisSharingApplying = true; graph.__trellisUsersInternalChange = true;
            try { return operation(); } finally { graph.__trellisSharingApplying = before; graph.__trellisUsersInternalChange = internal; }
        },
        applyXml: xml => applyRemote(xml, file()),
        observe: () => { observedXml = ui.getFileData(); }, // NEW: update the claim base without advancing the saved or remembered objects.
        adopt: xml => { collaborationBaseline = xml; observedXml = file().isModified() ? ui.getFileData() : xml; file().data = xml; pendingHash = null; },
    }); // NEW
    for (const name of ['isCellEditable', 'isCellMovable', 'isCellResizable', 'isCellDeletable', 'isCellRotatable', 'isCellConnectable']) if (graph[name]) { const allowed = graph[name]; graph[name] = function (cell) { return !isPendingCell(cell) && allowed.apply(this, arguments); }; } // CHANGE
    window.Trellis.sharing.portableXml = async xml => { if (graph.__trellisProjectFormat !== 2) return xml; const result = await coordinate({ kind: 'portable-export', xml }); if (!result?.ok) throw new Error(result?.reason || 'The portable export could not resolve its definitions.'); return result.xml; }; // CHANGE: a captured local draft can export without accepting a conflict.
    window.Trellis.sharing.refreshHistoryStorage = async function () { // NEW
        const captured = info; if (!captured?.managed || !bridge.historyStorage) return;
        try { // NEW
            const result = await bridge.historyStorage({ shareId: captured.shareId });
            if (info === captured) { graph.__ccSharedHistoryStorage = result; await history()?.refreshStorage?.(); }
        } catch (_) { if (info === captured) { graph.__ccSharedHistoryStorage = null; await history()?.refreshStorage?.(); } } // NEW: unreadable storage is unavailable, not zero or an unhandled rejection.
    };
    window.Trellis.sharing.restoreHistory = async function (xml) { // NEW
        if (!info?.managed) { if (graph.__trellisLocalView) graph.__trellisLocalView.apply(() => ui.setFileData(xml)); else ui.setFileData(xml); return; } // CHANGE
        const current = file(), generation = contextGeneration;
        const proposal = { kind: 'claim', baseXml: collaborationBaseline || current.data, xml };
        const claim = await coordinate(proposal);
        if (!claim.ok) throw new Error(claim.reason || 'History restore could not acquire editing holds.');
        const result = await coordinate({ ...proposal, kind: 'save' });
        if (file() !== current || generation !== contextGeneration) throw new Error('The document changed before history restore completed.');
        if (!result.ok) throw new Error(result.reason || 'History restore was rejected by collaboration policy.');
        applyRemote(explicitMode ? xml : result.xml, current); // CHANGE: explicit restore is the user's own authorized edit.
        pendingHash = null; // NEW
    };
    window.Trellis.sharing.adoptOwnProjectName = async function (diagramId) { // NEW: the library's own rename is already accepted and remembered for this view.
        if (!explicitMode || !isCollaborative() || info.diagramId !== diagramId) return;
        const current = file(), before = collaborationBaseline, result = await coordinate({ kind: 'open-view', retry: true });
        if (!result || file() !== current) return;
        applyRemote(result.xml, current, current.stat, current.isModified() ? before : undefined);
        incoming?.setGroups(result.groups || []); pendingHash = result.collaboration?.hash;
    };
    /** Activity is always boolean: local persistence holds are inactive once their actual editor completes. */ // CHANGE
    window.Trellis.sharing.automationHolds = () => { // CHANGE
        if (!isCollaborative()) return []; // CHANGE
        const activeTargets = new Set(holdEditors?.activeTargets() || []); // CHANGE
        return (collaboration?.holds || []).map(hold => ({ ...hold, local: hold.sessionId === localSessionId, active: !!(hold.sessionId === localSessionId && (activeTargets.has(hold.key) || editingForm?.isConnected && formTargets.includes(hold.key))) })); // CHANGE: remote holds remain protected independently of their active flag.
    }; // CHANGE
    Object.assign(window.Trellis.sharing, { commentSaveContext, savedDiscussion, getSyncSummary, toggleSyncPopover, closeSyncPopover }); // CHANGE: compact status reuses the same document and save authority as collaboration details.
    graph.__trellisSharing = window.Trellis.sharing;
    // Wait only for work already in progress. History must never trigger a save. // NEW
    window.Trellis.sharing.waitForHistorySave = async function () { // NEW
        let fence; do { fence = saveFence; await fence; } while (fence !== saveFence); // NEW
    }; // NEW
    window.Trellis.sharing.preflightHistory = async function (proposal) { // NEW: holds protect a checked reversal until ordinary saving revalidates it.
        const current = file(), generation = contextGeneration, actor = context().userId; // NEW
        const currentContext = () => current === file() && generation === contextGeneration && actor === context().userId; // NEW
        if (!coordinationAvailable() || !localSessionId) return { ok: false, unavailable: true, reason: 'Undo/Redo awaits confirmed coordinator contact.' }; // NEW
        let fence; do { fence = saveFence; await fence; await acquisitionPromise; await discardQueue; } while (fence !== saveFence); // NEW: an in-flight save must publish this window's new baseline before checking its inverse.
        const retired = { ok: false, code: 'ACCESS_CHANGED', unavailable: true };
        if (!currentContext()) return retired;
        if (proposal.currentXml !== ui.getFileData()) return { ok: false, code: 'BASELINE_CHANGED', unavailable: true };
        const baseXml = collaborationBaseline || current.data, baseline = window.TrellisSessionHistory.capture(baseXml); // NEW
        let input = { kind: 'history-preflight', ...proposal, baseXml, expectedObjects: Object.fromEntries(proposal.keys.map(key => [key, window.TrellisSessionHistory.fingerprint(baseline.objects.get(key))])) }; // CHANGE
        const changedBase = () => baseXml !== (collaborationBaseline || current.data); // NEW
        let first = await coordinate(input); // CHANGE: legacy preflight advertises versioned evidence without weakening older coordinators.
        if (first?.historyEvidenceVersion === 2 && proposal.requirements && currentContext() && !changedBase()) { // CHANGE
            input = { ...input, evidenceVersion: 2, requirements: proposal.requirements, expectedObjects: Object.fromEntries(proposal.keys.map(key => [key, window.TrellisSessionHistory.evidence(baseline.objects.get(key), proposal.requirements[key])])) }; // CHANGE
            first = await coordinate(input); // CHANGE
        } // CHANGE
        if (!currentContext()) return retired;
        if (changedBase()) return { ok: false, code: 'BASELINE_CHANGED', unavailable: true };
        if (!first?.ok) return first;
        const existingClaims = new Set((collaboration?.holds || []).filter(hold => hold.sessionId === localSessionId).map(hold => hold.claimId)); // NEW
        const claim = await coordinate({ kind: 'claim', targets: first.targets, historyPreflight: true }); // NEW
        if (!currentContext()) return retired;
        if (!claim?.ok) return claim;
        const acquired = (collaboration?.holds || []).filter(hold => hold.sessionId === localSessionId && first.targets.includes(hold.key) && !existingClaims.has(hold.claimId)); // NEW
        const cancel = async () => { if (currentContext() && acquired.length) await coordinate({ kind: 'release', targets: acquired.map(hold => hold.key), claimIds: acquired.map(hold => hold.claimId) }); }; // NEW: a canceled preview must not leave unused new holds pinned.
        let result; try { result = await coordinate(input); } catch (error) { await cancel(); throw error; } // NEW: acquisition can await newer accepted changes, so recheck after it completes.
        if (!currentContext()) return retired;
        if (changedBase()) { await cancel(); return { ok: false, code: 'BASELINE_CHANGED', unavailable: true }; }
        if (!result?.ok) { await cancel(); return result; }
        const claimIds = new Map(result.targets.map(key => [key, collaboration?.holds.find(hold => hold.key === key && hold.sessionId === localSessionId)?.claimId])); // NEW
        const isCurrent = () => currentContext() && coordinationAvailable() && [...claimIds].every(([key, id]) => id && collaboration?.holds.some(hold => hold.key === key && hold.claimId === id && hold.sessionId === localSessionId && (hold.expiresAt == null || hold.expiresAt > Date.now()))); // NEW
        if (!isCurrent()) { await cancel(); return { ok: false, unavailable: true, reason: 'Editing access could not be confirmed. Try Undo/Redo again.' }; } // NEW
        return { ...result, isCurrent, cancel }; // NEW
    }; // NEW
    ui.actions.addAction('trellisJoinSharedCanvas', showJoinDialog).label = 'Join a garden project'; // CHANGE: project terminology.
    ui.actions.addAction('trellisCanvasSync', () => showSharingDialog().catch(err => status(err.message))).label = 'Garden project sync'; // CHANGE: project terminology.
    ui.actions.addAction('trellisIncomingChanges', () => incoming?.reviewAll().catch(err => status(err.message))).label = 'Review Incoming Changes'; // NEW
    ui.actions.addAction('trellisRecoverRememberedView', async () => { // NEW: recovery requires an explicit action, never silent adoption of current content.
        if (!explicitMode || !isCollaborative()) return;
        if (viewIdentity || file()?.isModified()) { status('Finish saving or discard the current changes. Use Review Incoming Changes for an available remembered view.'); return; } // NEW: recovery cannot bypass freshness or overwrite unsaved work.
        const panel = showDialog('Remembered view recovery'); note(panel, 'Opening the latest accepted objects replaces your unavailable remembered view.');
        button('Open latest accepted objects', async () => { const result = await coordinate({ kind: 'reset-view' }); if (!result) return; applyRemote(result.xml, file()); viewIdentity = context().userId; incoming?.setGroups(result.groups || []); pendingHash = null; closeDialog(); users()?.revalidateCurrentSession?.(); }, panel);
    }).label = 'Recover Remembered View'; // NEW
    const extras = ui.menus.get('extras');
    if (extras) { const original = extras.funct; extras.funct = function (menu, parent) { original.apply(this, arguments); ui.menus.addMenuItems(menu, ['-', 'trellisJoinSharedCanvas', 'trellisCanvasSync', 'trellisIncomingChanges', 'trellisRecoverRememberedView'], parent); }; } // CHANGE
    let sessionIdentity = context().userId; // NEW: Users also emits this event during same-user permission revalidation.
    listenSharing(window, 'trellisUsersSessionChanged', () => { // CHANGE
        if (syncPopover && syncPopover.actor !== context().userId) closeSyncPopover(); // NEW: a previous author's status surface cannot survive an identity switch.
        if (!explicitMode) { refresh().catch(err => status(err.message)); return; }
        const nextIdentity = context().userId; if (nextIdentity === sessionIdentity) return;
        sessionIdentity = nextIdentity; closeObjectPopover(); // CHANGE: activity actions belong to the previous author.
        invalidateDocumentReady(); // NEW
        const current = file(), previousIdentity = viewIdentity; contextGeneration++; // CHANGE
        clearSaveStatus(); background?.dispose(); background = null; backgroundFile = null; savedObjects.clear(); dirtyObjects.clear(); // CHANGE
        if (previousIdentity && current && isCollaborative()) void holdEditors?.discard(['*']).catch(error => status(error.message)); // CHANGE: forced transitions invalidate and close the previous author’s editors.
        holdEditors?.reset(); resetFrozenEditors(); localSessionId = null; labelEditorRegistration = null; unsavedActions.length = 0; discardingTargets.clear(); discardQueue = Promise.resolve(); discardFailure = null; retryDiscard = null; saveFence = Promise.resolve(); // CHANGE
        incoming?.reset(); viewIdentity = null; pendingHash = null; // CHANGE
        if (previousIdentity && current && isCollaborative() && current.isModified()) { // CHANGE
            try { applyRemote(current.data, current); ui.editor.undoManager?.clear?.(); } // CHANGE
            catch (error) { status('Could not clear the previous author’s changes. Reopen the garden. ' + error.message); return; } // CHANGE
        } // CHANGE: deliberate switches resolve first; forced revocation discards the outgoing author's pending view.
        refresh().catch(error => status(error.message)); // CHANGE

    });
    listenSharing(window, 'trellisProjectNamed', event => { // CHANGE
        if (info && info.diagramId === event.detail.diagramId) info.diagramPath = event.detail.path; // NEW
        const current = file(), metadata = graph.getModel?.().getCell?.('1'); // NEW
        if (explicitMode && isCollaborative()) { pendingHash = null; readRemote('view').catch(err => status(err.message)); return; } // NEW: path bookkeeping is immediate; remote canvas naming content still waits.
        if (!isCollaborative() || metadata?.getAttribute?.('trellis_project_name') === event.detail.projectName) { synchronizeContext().catch(err => status(err.message)); return; } // NEW
        const task = (current.__trellisNamingSync || Promise.resolve()).then(async () => { // NEW
            const result = await coordinate({ kind: 'get' }); // NEW
            if (file() !== current || !result) return; // NEW
            applyRemote(result.xml, current, current.stat, current.isModified() ? collaborationBaseline : undefined); // NEW: patch changes since the saved baseline, retaining unrelated unsaved objects.
        }); // NEW
        current.__trellisNamingSync = task; task.catch(err => status(err.message)).finally(() => { if (current.__trellisNamingSync === task) current.__trellisNamingSync = null; }); // NEW
    }); // NEW
    listenSharing(window, 'trellisHistoryRevisionRecorded', historyRecorded); // CHANGE
    const unsubscribeStatus = bridge.onStatus(canvases => { // CHANGE
        if (sharingDisposed) return; // CHANGE
        const current = context();
        const previousState = assetAvailability, previousSequence = assetSequence; // CHANGE
        lastStatus = canvases.find(canvas => pathKey(canvas.diagramPath) === pathKey(current.diagramPath)) || null; // CHANGE: live observations use the same filesystem identity as initial classification.
        assetAvailability = lastStatus?.state || null; // CHANGE
        assetSequence = lastStatus?.folderSequence ?? null; // CHANGE
        if (info?.assetBaseUrl && lastStatus?.state === 'upToDate' && (previousState !== 'upToDate' || previousSequence !== null && assetSequence !== null && previousSequence !== assetSequence)) refreshManagedImages(); // CHANGE: downloads may complete between two otherwise identical idle observations.
        if (lastStatus?.collaboration) { // CHANGE
            const next = { ...lastStatus.collaboration, sessionId: lastStatus.collaboration.sessionId || localSessionId }; // CHANGE
            adoptActivity(next); adoptPolicy(next); if (collaboration) lastStatus.collaboration = collaboration; // CHANGE: policy and activity order independently.
        } // CHANGE
        if (lastStatus && info) importNewHistory().catch(err => status(err.message));
        if (explicitMode && isCollaborative() && viewIdentity && (lastStatus?.collaboration?.hash !== pendingHash || (lastStatus?.collaboration?.reviewRevision || 0) !== pendingReviewRevision)) readRemote('view').catch(err => status(err.message)); // NEW
        announce();
    });
    ui.editor.addListener('pageSelected', () => { closeSyncPopover(); renderBadges(); }); // CHANGE: navigation also retires the detached status surface.
    const destroySharingGraph = graph.destroy; graph.destroy = function () { // CHANGE
        if (!sharingDisposed) { sharingDisposed = true; contextGeneration++; invalidateDocumentReady(new Error('The sharing editor has closed.')); info = null; classifiedFile = null; window.clearInterval(collaborationTimer); unsubscribeStatus?.(); unsubscribeActivity?.(); sharingDisposers.splice(0).reverse().forEach(dispose => dispose()); background?.dispose(); closeObjectPopover(); closeSyncPopover(); badgeLayer?.remove(); } // CHANGE
        return destroySharingGraph?.apply(this, arguments); // CHANGE
    }; // NEW: release detached controls and document listeners even without a dashboard.
    ui.editor.addListener('fileLoaded', () => { closeSyncPopover(); window.TrellisContentPolicy?.resetDocument(); contextGeneration++; modelRevision++; holdEditors?.reset(); resetFrozenEditors(); localSessionId = null; labelEditorRegistration = null; unsavedActions.length = 0; discardingTargets.clear(); discardQueue = Promise.resolve(); discardFailure = null; retryDiscard = null; saveFence = Promise.resolve(); // CHANGE
         clearSaveStatus(); background?.dispose(); background = null; backgroundFile = null; savedObjects.clear(); dirtyObjects.clear(); conflictDialog?.remove(); conflictDialog = null; // CHANGE
         invalidateDocumentReady(); classifiedFile = null; // CHANGE
         delete graph.__trellisSharedPolicy; remoteReadTask = null; window.clearTimeout(formActivityTimer); closeDialog(); acquiring = false; pendingEdits = []; acquisitionObjects.clear(); info = null; collaborationBaseline = null; observedXml = null; localSessionId = null; collaboration = null; viewIdentity = null; pendingHash = null; incoming?.reset(); refreshingTargets.clear(); formTargets = []; closeObjectPopover(); remoteBaselinePending = false; queuedHistory.clear(); publishedIds.clear(); installFileHooks(); refresh(); }); // CHANGE
    installFileHooks();
    refresh();
    if (window.CustomEvent) window.dispatchEvent(new window.CustomEvent('trellisGardenToolsReady')); // NEW: notify document startup after installing this tool's API.
});
