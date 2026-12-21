/** One session-scoped messaging controller owns the compact panel, expanded view, and drafts. */ // NEW
(function (root) { // NEW
    'use strict';
    const instances = new WeakMap();
    /** Badges represent known activity; source completeness is presented separately. */ // CHANGE
    function attentionLabel(summary) { return Number.isSafeInteger(summary?.count) && summary.count > 0 ? summary.count : ''; } // CHANGE
    const actionIcons = { // CHANGE: trusted, bundled outline geometry shared by every Member hub.
        'Contributions': 'M20 5c-2-2-6-2-8 1C10 3 6 3 4 5c-2 2-2 5 0 8l8 8 8-8c2-3 2-6 0-8Z',
        'Member hub': 'M20 21v-2a7 7 0 0 0-14 0v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0', // CHANGE
        'My profile': 'M20 21v-2a7 7 0 0 0-14 0v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0', // CHANGE
        'Messages': 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM2 6l10 7L22 6', // CHANGE
        'Members': 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75', // CHANGE
        'User settings': 'M10 2h4l.5 3 2 .8L19 4.5 21 8l-2.2 2v4l2.2 2-2 3.5-2.5-1.3-2 .8-.5 3h-4l-.5-3-2-.8L5 19.5 3 16l2.2-2v-4L3 8l2-3.5 2.5 1.3 2-.8.5-3ZM16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0', // CHANGE
        'Change password': 'M8 15a5 5 0 1 1 3.6-8.5L22 6v5h-4v4h-4l-2.4-2.4A5 5 0 0 1 8 15ZM7 10h.01', // CHANGE
        'Approve a device request': 'M12 22s9-4 9-11V5l-9-3-9 3v6c0 7 9 11 9 11ZM8 12l3 3 5-6', // CHANGE
        'Manage devices': 'M4 3h16v13H4V3ZM2 16h20v4H2v-4', // CHANGE
        'Account & devices': 'M4 3h16v13H4V3ZM2 16h20v4H2v-4', // CHANGE
        'Share selected areas': 'M8 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm14-7a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm0 14a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM8 11l8-5M8 13l8 5',
        'Manage access': 'M12 22s9-4 9-11V5l-9-3-9 3v6c0 7 9 11 9 11Z', // CHANGE
        'Log out': 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9', // CHANGE
        'Sign out': 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9' // CHANGE
    }; // CHANGE
    /** Native SVG needs no external assets, user markup, or independently focusable icon. */ // CHANGE
    function createActionIcon(action) { // CHANGE
        if (!Object.hasOwn(actionIcons, action)) return null; // CHANGE
        const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS(icon.namespaceURI, 'path'); // CHANGE
        for (const [key, value] of Object.entries({ viewBox: '0 0 24 24', width: '16', height: '16', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false', class: 'trellis-member-action-icon' })) icon.setAttribute(key, value); // CHANGE
        path.setAttribute('d', actionIcons[action]); icon.append(path); return icon; // CHANGE
    } // CHANGE
    /** Decorate only recognized account actions while preserving their labels, listeners, and badges. */ // CHANGE
    function decorateAction(control, action = control.textContent.trim()) { // CHANGE
        if (control.querySelector('.trellis-member-action-icon')) return control; // CHANGE
        const icon = createActionIcon(action); if (!icon) return control; // CHANGE
        const label = node('span', null, 'trellis-member-action-label'); // CHANGE
        for (const child of [...control.childNodes]) if (child.nodeType === 3) label.append(child); // CHANGE
        control.prepend(icon, label); control.classList.add('trellis-member-action'); return control; // CHANGE
    } // CHANGE
    function node(tag, text, className) { const value = document.createElement(tag); if (text != null) value.textContent = text; if (className) value.className = className; return value; }
    /** Action owners choose semantics; class names retain only component layout. */ // CHANGE
    function button(label, action, className, variant = 'neutral', options = {}) { const value = node('button', label, className); value.type = 'button'; root.Trellis?.ui?.applyButtonStyle?.(value, variant, { active: value.classList.contains('selected'), ...options }); if (options.title) value.title = options.title; value.addEventListener('click', action); return decorateAction(value, label); } // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
    /** Source health has its own live region and never replaces an operation's error message. */ // CHANGE
    function createSourceStatus(onRetry) { // CHANGE
        const element = node('div', null, 'trellis-member-source-status'), text = node('span'), retry = button('Retry', () => void onRetry(), 'trellis-member-source-retry', 'open'); // CHANGE
        let retryFocus = false; // CHANGE: native disabling may move focus to the document body.
        text.setAttribute('role', 'status'); element.append(text, retry); element.hidden = true; // CHANGE
        return { element, update(state, visible, fallback) { // CHANGE
            const hidden = !visible || state === 'idle', focused = document.activeElement === retry; // CHANGE
            if (focused && state === 'checking') retryFocus = true; // CHANGE
            text.setAttribute('aria-live', hidden ? 'off' : 'polite'); // CHANGE
            const message = state === 'checking' ? 'Checking for new activity…' : 'Some sources couldn’t be checked. Counts may be incomplete.'; // CHANGE
            if (text.textContent !== message) text.textContent = message; // CHANGE
            retry.disabled = state === 'checking'; element.hidden = hidden; // CHANGE
            if (hidden && visible && (focused || retryFocus && document.activeElement === document.body)) fallback?.focus({ preventScroll: true }); // CHANGE
            if (state !== 'checking' || !visible) retryFocus = false; // CHANGE
        } }; // CHANGE
    } // CHANGE
    function install(ui) {
        if (!root.trellisMemberHub || !root.trellisIdentity) return null;
        if (instances.has(ui)) return instances.get(ui);
        const service = root.trellisMemberHub, anchors = new Map(), photoDrafts = new Map(), drafts = new Map(), keptDrafts = new Map(), submissions = new Map(), editStarts = new Map(), summaryListeners = new Set(), sourceListeners = new Set(); // CHANGE
        let identity, generation = 0, identitySequence = 0, request = 0, panel, body, header, status, selected, view = 'account', expanded = false, visible = false, archiveView = false, summary, inbox, page, editing, timer, editTimer, busy = false, listScroll = 0, historyScroll = null, options = {}, disposed = false, composing = false, leaseTimer, pendingEdit, editSequence = 0, profileCleanup; // CHANGE // CHANGE
        let profileController, exitPrompt, lastEditingFocus, pointerInside = false, suppressPointerClick = false; // CHANGE
        let directoryState, directoryReturn = false, summarySequence = 0; // CHANGE: summary reads have their own ordering, independent of panel navigation.
        let initialChecking = false, retryTask, sourceHintPending = false, lastSourceStatus = 'idle', sourceView, messagesControl, refreshControl; // CHANGE
        const nameKey = id => 'name:' + id, renameKey = id => 'rename:' + id; // NEW
        function credentials(extra = {}) { if (!identity) throw Error('Log in to open Member hub.'); return { ...extra, expectedIdentityId: identity.identityId }; }
        function report(error) { if (visible && panel) root.TrellisLoading?.requireInput(panel, 'member-retry'); if (status) { status.textContent = error.message || String(error); status.setAttribute('role', 'alert'); } }
        async function perform(action) { if (busy) return; const scope = generation; busy = true; if (panel) panel.setAttribute('aria-busy', 'true'); try { await action(); } catch (error) { if (scope === generation) report(error); } finally { if (scope === generation) { busy = false; if (panel) panel.setAttribute('aria-busy', 'false'); } } } // CHANGE
        function disposeProfile() { if (profileCleanup) { profileCleanup(); profileCleanup = null; profileController = null; body?.replaceChildren(); } } // CHANGE
        /** Only lifecycle teardown bypasses the user-exit guard. */ // CHANGE
        function hideNow() { disposeProfile(); releaseEdit(); visible = false; lastEditingFocus = null; request++; // CHANGE
            if (panel) panel.hidden = true; clearTimeout(timer); clearTimeout(editTimer); updateAnchors(); updateSourceStatus(); } // CHANGE
        function hide() { return leave(hideNow); } // CHANGE
        /** User dismissal restores focus; workflow handoffs use hide without moving it. */ // CHANGE
        function close() { return leave(() => { const anchor = options.anchor; hideNow(); anchor?.focus({ preventScroll: true }); }); } // CHANGE
        const storedDrafts = new Map(), changedPhotos = new Set();
        function reset() { disposeProfile(); releaseEdit(); clearTimeout(editTimer); // CHANGE
            storedDrafts.clear(); changedPhotos.clear();
            generation++; identitySequence++; request++; summarySequence++; initialChecking = false; retryTask = null; sourceHintPending = false; exitPrompt?.finish(false, false); drafts.clear(); photoDrafts.clear(); keptDrafts.clear(); submissions.clear(); directoryState = null; directoryReturn = false; editStarts.clear(); identity = null; selected = null; page = null; summary = null; options = {}; editing = null; busy = false; view = 'account'; expanded = false; lastEditingFocus = null; body?.replaceChildren(); header?.replaceChildren(); if (status) status.textContent = ''; panel?.remove(); panel = body = header = status = sourceView = messagesControl = refreshControl = null; visible = false; updateAnchors(); publishSummary(); } // CHANGE
        /** A conversation can contain both an unsent message and an inline correction. */ // CHANGE
        function activeDraftKeys() { return view === 'conversation' ? [selected?.id, editing?.draftKey, selected && nameKey(selected.id), selected && renameKey(selected.id)].filter(Boolean) : []; } // CHANGE
        function draftChanged(key) { return changedPhotos.has(key) || drafts.has(key) && drafts.get(key) !== (keptDrafts.get(key) ?? ''); }
        async function restoreDraft(result, token, scope) {
            const key = result.conversationId;
            if (!service.messageDraft || !result.canSend || storedDrafts.has(key)) return;
            const args = conversationInput({ participants: result.participants });
            const saved = await service.messageDraft(args);
            if (scope !== generation || token !== request || !visible) return;
            const photos = saved?.photos || [];
            storedDrafts.set(key, { args, revision: saved?.revision ?? null, photos, text: saved?.text || '' });
            if (saved) {
                drafts.set(key, saved.text); keptDrafts.set(key, saved.text); photoDrafts.set(key, photos);
            }
        }
        // Serialize changes and skip intermediate keystrokes. Only send image bytes
        // across IPC when the immutable selection has actually changed.
        async function saveDraft(key, discard = false) {
            const state = storedDrafts.get(key);
            if (!state) return;
            const text = discard ? '' : drafts.get(key) || '';
            const photos = discard ? [] : photoDrafts.get(key) || state.photos;
            const ticket = state.ticket = {};
            const pending = state.pending;
            state.pending = (async () => {
                if (pending) await pending.catch(() => {});
                if (state.ticket !== ticket || storedDrafts.get(key) !== state) return;
                if (text === state.text && photos === state.photos) return;
                const change = { expected: state.revision, text, ...(photos === state.photos ? {} : { photos }) };
                const result = await service.messageDraft({ ...state.args, change });
                Object.assign(state, { text, photos, revision: result.revision });
            })();
            await state.pending;
            return state.revision;
        }
        function autosave(key) {
            const scope = generation;
            void saveDraft(key).catch(error => { if (scope === generation && selected?.id === key) report(error); });
        }
        function savingWork() { return busy || editing?.saving || profileController?.isSaving(); } // CHANGE
        function needsExitDecision() { return exitPrompt || savingWork() || view === 'profile' && profileController?.isDirty() || activeDraftKeys().some(draftChanged); } // CHANGE
        /** Resolve the decision before mutating navigation or releasing the current editor. */ // CHANGE
        function leave(action, keys = activeDraftKeys()) { // CHANGE
            if (disposed || exitPrompt) return Promise.resolve(false); // CHANGE
            const scope = generation; // CHANGE
            if (visible && savingWork()) { report(Error('Wait for the current action to finish before leaving.')); return Promise.resolve(false); } // CHANGE
            const profileDirty = visible && view === 'profile' && profileController?.isDirty(); // CHANGE
            const messageDirty = visible && keys.some(draftChanged); // CHANGE
            if (!profileDirty && !messageDirty) return Promise.resolve(action()).then(() => true); // CHANGE
            return confirmExit(profileDirty, keys).then(approved => { if (!approved || disposed || scope !== generation) return false; return Promise.resolve(action()).then(() => true); }); // CHANGE
        } // CHANGE
        /** Keep the form mounted and inert underneath a single, keyboard-contained decision. */ // CHANGE
        function confirmExit(profileDirty, keys) { // CHANGE
            const scope = generation, focus = lastEditingFocus?.isConnected ? lastEditingFocus : document.activeElement, selection = focus?.selectionStart == null ? null : [focus.selectionStart, focus.selectionEnd]; // CHANGE
            const overlay = node('div', null, 'trellis-member-exit-overlay'), dialog = node('section', null, 'trellis-member-exit-prompt'); // CHANGE
            dialog.setAttribute('role', 'alertdialog'); dialog.setAttribute('aria-modal', 'true'); dialog.setAttribute('aria-label', 'Unsaved changes'); // CHANGE
            const description = node('p', profileDirty ? 'Save your profile changes before leaving?' : 'Keep your unfinished message and photos before leaving?');
            const controls = node('div', null, 'trellis-member-controls'); dialog.append(description, controls); overlay.append(dialog); // CHANGE
            const submitted = keys.some(key => submissions.has(key)); // CHANGE
            if (submitted) description.textContent += ' A submitted message may already be saved or sent; its confirmation must be retained.'; // CHANGE
            return new Promise(resolve => { // CHANGE
                let saving = false; // CHANGE
                const prompt = { overlay, saving: () => saving, finish(approved, restoreFocus = true) { // CHANGE
                    if (exitPrompt !== prompt) return; exitPrompt = null; overlay.remove(); header.inert = body.inert = false; // CHANGE
                    if (restoreFocus && !approved) { const target = focus?.isConnected ? focus : panel; target?.focus({ preventScroll: true }); if (selection) focus?.setSelectionRange?.(...selection); } // CHANGE
                    resolve(approved && scope === generation); // CHANGE
                } }; // CHANGE
                const keep = button(profileDirty ? 'Save' : 'Keep draft', async () => { // CHANGE
                    if (saving) return; saving = true; for (const control of controls.children) control.disabled = true; // CHANGE
                    if (profileDirty) { // CHANGE
                        const saved = await profileController.save(); if (exitPrompt !== prompt || scope !== generation) return; // CHANGE
                        if (!saved || profileController.isDirty()) { prompt.finish(false); return; } // CHANGE
                    } else {
                        try {
                            for (const key of keys) if (!submissions.has(key)) await saveDraft(key);
                        } catch (error) { prompt.finish(false); if (scope === generation) report(error); return; }
                        if (scope !== generation) return;
                        for (const key of keys) {
                            if (drafts.has(key)) keptDrafts.set(key, drafts.get(key));
                            changedPhotos.delete(key);
                        }
                    }
                    prompt.finish(true); // CHANGE
                }, undefined, 'add'); // CHANGE
                const resume = button('Continue editing', () => { if (!saving) prompt.finish(false); }, undefined, 'close'); // CHANGE
                const discard = button('Discard', async () => {
                    if (saving || submitted) return;
                    saving = true;
                    try { for (const key of keys) await saveDraft(key, true); }
                    catch (error) { prompt.finish(false); if (scope === generation) report(error); return; }
                    if (scope !== generation) return;
                    for (const key of keys) {
                        drafts.delete(key); keptDrafts.delete(key); photoDrafts.delete(key); changedPhotos.delete(key); storedDrafts.delete(key);
                    }
                    prompt.finish(true);
                }, undefined, 'danger', { title: 'Discard this unsaved profile or message edit and continue.' }); discard.disabled = submitted; controls.append(keep, resume, discard); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                exitPrompt = prompt; header.inert = body.inert = true; panel.append(overlay); resume.focus({ preventScroll: true }); // CHANGE
            }); // CHANGE
        } // CHANGE
        function companion() { return ui.editor?.graph?.__trellisQuickstart?.getCompanion?.(panel); } // CHANGE
        function withinHub(target) { return !!(panel?.contains(target) || companion()?.contains(target)); } // CHANGE
        function isTrigger(target) { return options.anchor?.contains(target) || [...anchors.keys()].some(anchor => anchor.contains(target)); } // CHANGE
        function rememberEditingFocus(event) { if (body?.contains(event.target) && event.target.matches('input,textarea,select,[contenteditable="true"]')) lastEditingFocus = event.target; } // CHANGE
        /** Outside dismissal leaves focus and the action with a clean click's target. */ // CHANGE
        function outsidePointer(event) { // CHANGE
            if (event.isPrimary === false || event.button !== 0) return; // CHANGE
            pointerInside = withinHub(event.target); suppressPointerClick = false; // CHANGE
            if (exitPrompt && !exitPrompt.overlay.contains(event.target)) { event.preventDefault(); event.stopImmediatePropagation(); suppressPointerClick = true; return; } // CHANGE
            if (!visible || pointerInside || isTrigger(event.target)) return; // CHANGE
            if (needsExitDecision()) { event.preventDefault(); event.stopImmediatePropagation(); suppressPointerClick = true; } // CHANGE
            void hide(); // CHANGE
        } // CHANGE
        /** Also handle keyboard clicks; suppress the click belonging to a guarded pointerdown. */ // CHANGE
        function outsideClick(event) { // CHANGE
            if (event.button !== 0) return; // CHANGE
            if (suppressPointerClick) { suppressPointerClick = false; event.preventDefault(); event.stopImmediatePropagation(); return; } // CHANGE
            if (exitPrompt && !exitPrompt.overlay.contains(event.target)) { event.preventDefault(); event.stopImmediatePropagation(); return; } // CHANGE
            if (!visible || withinHub(event.target) || isTrigger(event.target) || event.detail > 0 && pointerInside) return; // CHANGE
            if (needsExitDecision()) { event.preventDefault(); event.stopImmediatePropagation(); } void hide(); // CHANGE
        } // CHANGE
        async function identityChanged(status) { // CHANGE: a native notification supersedes any unfinished initial read.
            if (disposed) return;
            const sequence = ++identitySequence;
            let next;
            try {
                next = status && Object.hasOwn(status,'session') ? status.session : await root.trellisIdentity.getSession();
            } catch (error) {
                if (disposed || sequence !== identitySequence) return;
                reset();
                if (!root.__trellisClosing) console.warn('Member identity unavailable', error.message);
                return;
            }
            if (sequence !== identitySequence || disposed) return;
            const different = next?.identityId !== identity?.identityId || next?.generation !== identity?.generation;
            if (different) { if (identity) reset(); identity = next; }
            await refreshSummary();
            if (different && visible) await render();
        }
        /** Subscribers observe cached attention without owning click handling or another poller. */ // CHANGE
        function subscribeSummary(listener) { summaryListeners.add(listener); listener(summary || null); return () => summaryListeners.delete(listener); } // CHANGE
        /** A failed presentation subscriber must not interrupt other consumers or messaging. */ // CHANGE
        function publishSummary() { for (const listener of summaryListeners) { try { listener(summary || null); } catch (error) { root.console?.error(error); } } updateSourceStatus(); } // CHANGE
        /** Foreground progress is separate from cached counts; routine background checks stay quiet. */ // CHANGE
        function sourceStatus() { return identity && (initialChecking || retryTask) ? 'checking' : identity && summary?.complete === false ? 'incomplete' : 'idle'; } // CHANGE
        function subscribeSourceStatus(listener) { sourceListeners.add(listener); listener(sourceStatus()); return () => sourceListeners.delete(listener); } // CHANGE
        function updateSourceStatus() { // CHANGE
            const state = sourceStatus(); sourceView?.update(state, visible && ['account', 'inbox'].includes(view), view === 'account' ? messagesControl : refreshControl); // CHANGE
            if (refreshControl?.isConnected) refreshControl.disabled = !!retryTask; // CHANGE
            if (state === lastSourceStatus) return; lastSourceStatus = state; // CHANGE
            for (const listener of sourceListeners) { try { listener(state); } catch (error) { root.console?.error(error); } } // CHANGE
        } // CHANGE
        /** All foreground source controls join one operation and cannot rebuild an active form or composer. */ // CHANGE
        function retrySources() { // CHANGE
            if (retryTask) return retryTask; if (disposed || !identity) return Promise.resolve(false); // CHANGE
            const scope = generation; summarySequence++; clearTimeout(timer); // CHANGE
            const task = Promise.resolve().then(async () => { // CHANGE
                try { // CHANGE
                    await service.refresh(credentials()); if (scope !== generation || disposed) return false; // CHANGE
                    await refreshSummary(); if (scope !== generation || disposed) return false; // CHANGE
                    if (visible && view === 'inbox') await loadInbox(); return summary?.complete === true; // CHANGE
                } catch (_) { // CHANGE
                    if (scope !== generation || disposed) return false; summarySequence++; initialChecking = false; // CHANGE
                    summary = { ...summary, identityId: identity.identityId, count: summary?.count || 0, complete: false }; updateAnchors(); publishSummary(); return false; // CHANGE
                } finally { if (scope === generation && retryTask === task) { retryTask = null; updateSourceStatus(); if (sourceHintPending) { sourceHintPending = false; schedule(); } } } // CHANGE: a source hint arriving during Retry still receives a fresh read.
            }); // CHANGE
            retryTask = task; updateSourceStatus(); return task; // CHANGE
        } // CHANGE
        function updateAnchors() {
            for (const [anchor, config] of anchors) {
                if (!anchor.isConnected) { anchors.delete(anchor); continue; }
                anchor.querySelector('.trellis-member-badge')?.remove();
                const labelNode = anchor.querySelector('.trellis-member-action-label') || [...anchor.childNodes].find(child => child.nodeType === 3); // CHANGE
                if (config.label) { if (labelNode) labelNode.textContent = config.label; else anchor.prepend(document.createTextNode(config.label)); } // CHANGE
                if (anchor.classList.contains('trellis-users-login-button')) {
                    anchor.dataset.trellisQuickstart = 'member-hub';
                    if (labelNode) labelNode.textContent = identity?.username || 'Login';
                    else anchor.prepend(document.createTextNode(identity?.username || 'Login'));
                }
                decorateAction(anchor, 'Member hub'); // CHANGE
                anchor.title = identity ? 'Open Member hub' : 'Log in to your Trellis identity'; // NEW
                if (identity && summary) { const label = attentionLabel(summary); if (label) anchor.append(node('span', label, 'trellis-member-badge')); } // CHANGE
                anchor.setAttribute('aria-label', identity ? (config.label || 'Member hub') + ': ' + identity.username + (attentionLabel(summary) ? ', ' + summary.count + ' known items need attention' : '') : 'Log in'); // CHANGE
                anchor.setAttribute('aria-expanded', String(visible && options.anchor === (config.anchor || anchor))); // CHANGE
            }
            if (messagesControl?.isConnected) { messagesControl.querySelector('.trellis-member-badge')?.remove(); const label = attentionLabel(summary); if (label) messagesControl.append(node('span', label, 'trellis-member-badge')); } // CHANGE: foreground retries update the mounted action without replacing it.
        }
        async function refreshSummary(refresh = false) {
            if (disposed) return; // CHANGE
            const currentGeneration = generation, sequence = ++summarySequence; // CHANGE
            try {
                if (!identity) { const next = await root.trellisIdentity.getSession(); if (currentGeneration !== generation || sequence !== summarySequence || disposed) return; identity = next; } if (!identity) { updateAnchors(); return; } // CHANGE
                if (!summary) { initialChecking = true; updateSourceStatus(); } // CHANGE
                const result = await service.summary(credentials({ refresh })); if (currentGeneration !== generation || sequence !== summarySequence || disposed || result.identityId !== identity?.identityId) return; // CHANGE
                initialChecking = false; summary = result; updateAnchors(); publishSummary(); // CHANGE
            } catch (error) { if (currentGeneration !== generation || sequence !== summarySequence || disposed) return; initialChecking = false; if (identity) { summary = { ...summary, identityId: identity.identityId, count: summary?.count || 0, canManageAccess: !!summary?.canManageAccess, complete: false }; updateAnchors(); publishSummary(); } } // CHANGE: source failures have their own status and preserve known counts.
        }
        function create() {
            if (panel) return;
            panel = node('section', null, 'trellis-member-hub trellis-surfaces'); panel.dataset.trellisSurface = 'canvas'; panel.setAttribute('aria-label', 'Member hub'); panel.setAttribute('role', 'region'); panel.tabIndex = -1;
            header = node('header', null, 'trellis-member-header'); body = node('div', null, 'trellis-member-body'); status = node('div', null, 'trellis-member-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
            sourceView = createSourceStatus(retrySources); // CHANGE
            panel.append(header, status, body); panel.addEventListener('mousedown', event => event.stopPropagation());
            root.TrellisQuickstartCatalog?.bindControls({ 'message-list': body, 'message-status': status }); // NEW
            document.body.append(panel); position();
        }
        function position() {
            if (!panel) return;
            panel.classList.toggle('trellis-member-expanded', expanded); panel.setAttribute('role', expanded ? 'dialog' : 'region'); if (expanded) panel.setAttribute('aria-modal', 'true'); else panel.removeAttribute('aria-modal'); panel.setAttribute('aria-label', expanded ? view === 'directory' ? 'Members directory' : 'Messages workspace' : 'Member hub'); // CHANGE
            if (expanded) { panel.style.top = ''; panel.style.right = ''; return; }
            const rect = options.anchor?.getBoundingClientRect?.(), top = Math.min(Math.max(12, rect?.bottom + 6 || 40), Math.max(12, root.innerHeight - 250));
            panel.style.top = top + 'px'; panel.style.right = Math.max(12, root.innerWidth - (rect?.right || root.innerWidth - 12)) + 'px';
            panel.style.setProperty('--member-available-height', Math.max(180, root.innerHeight - top - 12) + 'px');
        }
        function renderHeader() {
            header.replaceChildren();
            if (view !== 'account') header.append(button('← ' + (view === 'conversation' ? directoryReturn ? 'Members' : 'Messages' : 'Member hub'), () => void leave(() => { releaseEdit(); if (view !== 'conversation' && options.onBack) { hideNow(); options.onBack(); return; } view = view === 'conversation' ? directoryReturn ? 'directory' : 'inbox' : 'account'; directoryReturn = false; return render(); }), 'trellis-member-back', 'open')); // CHANGE: resolve unfinished work before following the caller's return navigation.
            if (expanded) { const chooser = node('select', null, 'trellis-member-group-picker'); chooser.setAttribute('aria-label', 'Project or community'); for (const group of summary?.groups || []) if (!!group.archived === archiveView && (view !== 'directory' || ['project', 'community'].includes(group.kind) && !!group.id)) { const option = node('option', group.name); option.value = group.key; option.selected = group.key === options.groupKey; chooser.append(option); } chooser.addEventListener('change', () => { const groupKey = chooser.value; chooser.value = options.groupKey || ''; void leave(() => { releaseEdit(); options.groupKey = groupKey; selected = null; view = view === 'directory' ? 'directory' : 'inbox'; return render(); }); }); header.append(chooser); } // CHANGE
            header.append(node('strong', view === 'account' ? 'Member hub' : view === 'manage' ? 'Manage access' : view === 'profile' ? 'My profile' : view === 'directory' ? 'Members' : 'Messages')); // CHANGE
            if (view === 'conversation' || view === 'inbox') header.append(button(expanded ? '↙ Compact' : '↗ Expand', () => { saveReadingPosition(); expanded = !expanded; position(); void render().then(() => { if (!body.querySelector('textarea:focus')) panel?.focus({ preventScroll: true }); }); }, 'trellis-member-expand', 'open')); // CHANGE: shared button contract.
            const closeButton = button('×', close, 'trellis-member-close', "close"); closeButton.setAttribute('aria-label', 'Close Member hub'); header.append(closeButton); // CHANGE
            root.TrellisQuickstartCatalog?.bindSurface(panel, view === 'account' ? 'accounts' : view === 'manage' ? 'management' : view === 'profile' ? 'profile' : 'messages', {}, header); // CHANGE
        }
        function saveReadingPosition() { const history = body?.querySelector('.trellis-member-history'); if (history && history.dataset.conversationId === selected?.id) { const bounds = history.getBoundingClientRect(), first = [...history.querySelectorAll('[data-message-id]')].find(row => row.getBoundingClientRect().bottom > bounds.top); historyScroll = { id: selected?.id, top: history.scrollTop, anchor: first?.dataset.messageId, offset: first ? first.getBoundingClientRect().top - bounds.top : 0, bottom: history.scrollHeight - history.scrollTop - history.clientHeight < 24 }; } } // CHANGE
        async function render() {
            root.TrellisLoading?.clearInput(panel); // NEW

            const loadingScope = root.TrellisLoading?.begin('member-view', { owner: panel }); // NEW: explicit work owns temporary background scheduling.
            try { // NEW
                if (loadingScope) await loadingScope.ready; // NEW

            if (!visible || exitPrompt) return; if (view !== 'profile') disposeProfile(); if (view === 'account' || view === 'manage' || view === 'profile') expanded = false; if (view === 'directory') expanded = true; create(); renderHeader(); position(); panel.hidden = false; status.textContent = ''; body.classList.remove('trellis-member-columns', 'trellis-directory-columns'); // CHANGE: confirmation preserves the mounted form and its controls.
            if (!identity) { body.replaceChildren(node('p', 'Log in to see your messages.'), button('Log in', login, undefined, "open")); return; } // CHANGE: shared button contract.
            if (view === 'profile') { if (!profileCleanup) { body.replaceChildren(); profileCleanup = root.TrellisProfileUI.mountSettings(body, { ui, layout: 'panel', focusPhoto: !!options.focusPhoto, focusField: options.focusField, onController: controller => { profileController = controller; } }); } } // CHANGE
            else if (view === 'account') renderAccount(); else if (view === 'manage') renderManage(); else if (view === 'conversation') await loadConversation(); else if (view === 'directory') { expanded = true; position(); await loadDirectory(); } else await loadInbox(); // CHANGE
            updateSourceStatus(); // CHANGE: global health is visible only beside aggregate counts.
            } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
        }
        function login() { void leave(() => { hideNow(); root.TrellisGardenHome?.showProjects(ui); const home = ui.__trellisGardenHome; if (home) { home.showIdentity = true; if (home.panel) home.panel.hidden = false; } }); } // CHANGE
        // Invitations follow the editor's live selection, independently of project management rights.
        function refreshShareControl() {
            if (!visible || view !== 'account') return;
            const control = body?.querySelector('[data-trellis-quickstart="share"]');
            if (!control) return;
            const share = ui.actions?.get?.('trellisShareGardenProject');
            const state = share?.getAvailability?.();
            control.disabled = !share || !(state?.ok ?? share.isEnabled?.() ?? true);
            control.title = control.disabled ? state?.reason || 'Select an area you can share.' : 'Invite someone to selected areas';
            if (control.disabled) control.setAttribute('aria-description', control.title);
            else control.removeAttribute('aria-description');
        }
        function renderAccount() {
            body.replaceChildren();
            const info = node('div', null, 'trellis-member-account'); info.append(node('strong', identity.username));
            info.append(button('Account & devices', () => void leave(() => { hideNow(); if (options.openAccount) options.openAccount(); else { root.TrellisGardenHome?.showAccount?.(ui); } }), 'trellis-member-link', "open")); // CHANGE
            root.TrellisQuickstartCatalog?.bindControls({ 'account-identity': info.firstElementChild, 'account-devices': info.lastElementChild, 'account-security': info.lastElementChild }); // NEW
            if (root.TrellisProfileUI && root.trellisIdentity?.getProfile) info.append(button('My profile', () => { view = 'profile'; void render(); }, 'trellis-member-link', 'open')); // NEW
            const messages = messagesControl = button('Messages', () => { view = 'inbox'; void render(); }, 'trellis-member-primary', "open"); if (attentionLabel(summary)) messages.append(node('span', attentionLabel(summary), 'trellis-member-badge')); // CHANGE
            body.append(info, messages, sourceView.element); updateSourceStatus(); // CHANGE: status sits directly below Messages.
            if (root.trellisContributions && root.TrellisInventories?.openExchange) body.append(button('Contributions', () => void leave(() => {
                hideNow(); return root.TrellisInventories.openExchange({ contributions: true });
            }), 'trellis-member-primary', 'open'));
            if (service.directory) body.append(button('Members', () => { view = 'directory'; archiveView = false; void render(); }, 'trellis-member-primary', 'open')); // NEW
            if (ui.getCurrentFile?.() && ui.actions?.get?.('trellisShareGardenProject')) {
                const share = button('Share selected areas', () => void leave(() => {
                    const action = ui.actions?.get?.('trellisShareGardenProject');
                    if (!action || action.isEnabled?.() === false) { refreshShareControl(); return; }
                    hideNow();
                    // Give the invitation dialog a visible return target when it captures focus.
                    (options.anchor || document.querySelector('.trellis-users-login-button'))?.focus({ preventScroll: true });
                    return action.funct();
                }), 'trellis-member-primary', 'open');
                share.dataset.trellisQuickstart = 'share';
                body.append(share);
                refreshShareControl();
            }
            if (summary?.canManageAccess) body.append(button('Manage access', () => { view = 'manage'; void render(); }, 'trellis-member-primary', "open")); // CHANGE: shared button contract.
            body.append(button('Sign out', () => void perform(async () => { await root.trellisIdentity.lock(); reset(); }), 'trellis-member-link', "close")); // CHANGE: shared button contract.
        }
        function renderManage() {
            body.replaceChildren(node('p', 'Choose a project where you manage access.'));
            for (const group of summary?.groups || []) if (group.canManageAccess) { // CHANGE
                body.append(node('h3', group.name));
                const scopes = group.manageableScopes?.length ? group.manageableScopes : [{ label: 'Project members' }];
                for (const scope of scopes) body.append(button(scope.label, () => void leave(() => perform(async () => { await openProject(group.id); if (scope.id) selectScope(scope); hideNow(); root.Trellis?.users?.openManageAccess?.(); })), 'trellis-member-item', 'open')); // CHANGE
            }
        }
        /** Directory controls retain their own state while existing message navigation owns drafts. */ // NEW
        function directoryContext() { // NEW
            const groups = (summary?.groups || []).filter(group => !group.archived && ['project', 'community'].includes(group.kind) && !!group.id); // NEW
            if (!groups.some(group => group.key === options.groupKey)) options.groupKey = groups[0]?.key; // NEW
            if (!directoryState || directoryState.key !== options.groupKey) directoryState = { key: options.groupKey, query: '', sort: 'name', direction: 'asc', projectId: '', selected: new Set(), rows: [], scroll: 0, detail: null }; // NEW
            return groups; // NEW
        } // NEW
        async function loadDirectory(after) {
            const loadingScope = root.TrellisLoading?.begin('member-view', { owner: panel }); // NEW: explicit work owns temporary background scheduling.
            try { // NEW
                if (loadingScope) await loadingScope.ready; // NEW
 // NEW
            const groups = directoryContext(), state = directoryState, token = ++request, scope = generation; // NEW
            if (!state.key) { body.replaceChildren(node('p', 'Join a project or community to browse its members.')); return; } // NEW
            if (!state.result) body.replaceChildren(node('p', 'Loading members…')); // NEW: a changed context never leaves actionable rows from its predecessor.
            const active = document.activeElement, focus = active?.dataset.directorySearch !== undefined ? { start: active.selectionStart, end: active.selectionEnd } : null; // NEW
            try { // NEW
                const value = await service.directory(credentials({ groupKey: state.key, query: state.query, sort: state.sort, direction: state.direction, projectId: state.projectId, ...(after ? { after } : {}) })); // NEW
                if (token !== request || scope !== generation || !visible || view !== 'directory' || directoryState !== state) return; // NEW
                state.result = value; state.rows = after ? [...state.rows, ...value.rows] : value.rows; // NEW
                if (value.memberIds) for (const id of state.selected) if (!value.memberIds.includes(id)) state.selected.delete(id); // NEW
                if (state.detail && value.memberIds && !value.memberIds.includes(state.detail.id)) state.detail = null; // NEW
                renderDirectory(groups); if (focus) { const search = body.querySelector('[data-directory-search]'); search?.focus({ preventScroll: true }); search?.setSelectionRange(focus.start, focus.end); } // NEW
            } catch (error) { if (token !== request || scope !== generation) return; if (error.code === 'MEMBER_ACCESS_REMOVED') { state.result = null; state.rows = []; state.detail = null; state.selected.clear(); body.replaceChildren(node('p', error.message)); } else if (after && error.code === 'MEMBER_INVALID_CURSOR') { state.scroll = 0; void loadDirectory(); } report(error); } // NEW
            } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
        } // NEW
        async function openDirectoryProfile() {
            const loadingScope = root.TrellisLoading?.begin('member-view', { owner: panel }); // NEW: explicit work owns temporary background scheduling.
            try { // NEW
                if (loadingScope) await loadingScope.ready; // NEW
 // NEW
            const state = directoryState, id = [...state.selected][0], scope = generation; if (state.selected.size !== 1) return; // NEW
            const result = await service.memberDetails(credentials({ groupKey: state.key, memberId: id })); // NEW
            if (scope !== generation || !visible || view !== 'directory' || state !== directoryState || state.selected.size !== 1 || !state.selected.has(id)) return; // NEW
            state.detail = result.member; renderDirectory(); if (root.innerWidth <= 650) body.querySelector('.trellis-directory-overview')?.scrollIntoView?.({ block: 'nearest' }); // CHANGE: reveal stacked profiles without shifting desktop layout.
            } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
        } // NEW
        async function messageDirectoryMembers(ids) { // NEW
            const state = directoryState, scope = generation; // NEW
            const result = await service.startConversation(credentials({ groupKey: state.key, participants: ids.filter(id => id !== identity.identityId) })); // NEW
            if (scope !== generation || !visible || state !== directoryState) return; // NEW
            directoryReturn = true; selected = { id: result.id, groupKey: state.key, participants: result.participants }; page = null; historyScroll = null; view = 'conversation'; await render(); // NEW
        } // NEW
        function directoryAvatar(person) { // NEW
            const avatar = person.avatar || person.profile?.avatar, source = avatar && root.TrellisPersonalProfile?.avatarImageSource(avatar); // NEW
            if (source) { const image = node('img', null, 'trellis-directory-avatar'); image.src = source; image.alt = ''; return image; } // NEW
            const initials = String(person.name || '?').split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase(); return node('span', initials, 'trellis-directory-avatar trellis-directory-initials'); // NEW
        } // NEW
        function directoryOverview(host, state) { // NEW
            const value = state.result, detail = state.detail; // NEW
            if (detail) { // NEW
                host.append(button('← Back to overview', () => { state.detail = null; renderDirectory(); }, undefined, 'open'), directoryAvatar(detail), node('h3', detail.name)); // NEW
                const message = button('Message', () => void perform(() => messageDirectoryMembers([detail.id])), undefined, 'open'); message.disabled = !detail.canMessage; host.append(message); // NEW
                if (detail.profile) for (const [key, label] of [['aboutMe', 'About me'], ['email', 'Contact email'], ['phone', 'Phone'], ['website', 'Website']]) if (detail.profile[key]) { host.append(node('h4', label)); const text = node('p'); renderText(text, detail.profile[key]); host.append(text); } // NEW
                if (!detail.profile) host.append(node('p', 'No profile shared through your joined projects.')); // NEW
                const owned = node('details'), title = node('summary', 'Scopes owned · ' + (detail.scopes ?? 'Unknown')); owned.append(title); owned.open = true; // NEW
                for (const scope of detail.ownership || []) { const link = button(scope.label, () => void leave(async () => { await openProject(scope.diagramId); selectScope(scope); hideNow(); }), 'trellis-member-item', 'open'); link.append(node('small', scope.projectName + ' · ' + scope.type)); owned.append(link); } // NEW
                host.append(owned); return; // NEW
            } // NEW
            const community = value.group.kind === 'community'; host.append(node('h3', community ? 'Community overview' : 'Garden overview'), node('p', value.group.name)); // NEW
            const count = value => value == null ? 'Unknown' : value; // NEW
            for (const item of value.overview) { // NEW
                const card = node('section', null, 'trellis-directory-overview-card'); card.append(node('strong', item.name || item.label)); // NEW
                if (community) { // NEW
                    card.append(node('small', item.joined ? 'Joined' : 'Not joined'), node('p', count(item.members) + ' members · ' + count(item.plantings) + ' planting groups')); // NEW
                    if (!item.joined && root.TrellisGardenHome?.requestCommunityAccess) card.append(button('Request access', () => void leave(() => { hideNow(); return root.TrellisGardenHome.requestCommunityAccess(ui, item.communityId, item.id); }), undefined, 'add')); // NEW
                } else { card.append(node('p', count(item.beds) + ' beds · ' + count(item.plantings) + ' planting groups'), button('Open garden', () => void leave(async () => { await openProject(item.diagramId); selectScope(item); hideNow(); }), undefined, 'open')); } // NEW
                host.append(card); // NEW
            } // NEW
            host.append(node('small', 'All existing planting groups, including proposed plans.')); // NEW
        } // NEW
        /** One table and one selection bar serve both project and community views. */ // NEW
        function renderDirectory(groups = directoryContext()) { // NEW
            const state = directoryState, value = state.result; if (!value || !visible || view !== 'directory') return; // NEW
            body.replaceChildren(); body.classList.add('trellis-directory-columns'); // NEW
            const navigation = node('nav', null, 'trellis-directory-groups'), overview = node('aside', null, 'trellis-directory-overview'), main = node('section', null, 'trellis-directory-main'); // NEW
            navigation.setAttribute('aria-label', 'Projects and communities'); overview.setAttribute('aria-label', state.detail ? 'Member profile' : 'Garden overview'); // NEW
            for (const [kind, label] of [['project', 'Projects'], ['community', 'Communities']]) { const matching = groups.filter(group => group.kind === kind); if (matching.length) navigation.append(node('h3', label)); for (const group of matching) navigation.append(button(group.name, () => { options.groupKey = group.key; void loadDirectory(); }, 'trellis-member-item' + (state.key === group.key ? ' selected' : ''), 'open')); } // NEW
            directoryOverview(overview, state); // NEW
            main.append(node('h3', value.group.name + ' · Members'), node('small', value.total + ' current members')); // NEW
            const controls = node('div', null, 'trellis-directory-controls'), search = node('input'); search.type = 'search'; search.placeholder = 'Search members'; search.setAttribute('aria-label', 'Search members'); search.dataset.directorySearch = ''; search.value = state.query; // NEW
            search.addEventListener('input', () => { state.query = search.value; state.scroll = 0; void loadDirectory(); }); controls.append(search); // NEW
            if (value.group.kind === 'community') { // NEW
                const filter = node('select'); filter.setAttribute('aria-label', 'Filter members by project'); const all = node('option', 'All projects'); all.value = ''; filter.append(all); // NEW
                for (const project of value.overview) { const option = node('option', project.name); option.value = project.id; filter.append(option); } filter.value = state.projectId; filter.addEventListener('change', () => { state.projectId = filter.value; state.scroll = 0; void loadDirectory(); }); controls.append(filter); // NEW
            } // NEW
            controls.append(button('Refresh', () => void perform(() => loadDirectory()))); main.append(controls); // NEW
            if (value.group.kind === 'community') main.append(node('p', 'Member statistics cover projects you’ve joined. Coverage: ' + value.coverage.available + ' available of ' + value.coverage.joined + ' joined projects (' + value.coverage.total + ' community projects).', 'trellis-directory-coverage')); // NEW
            if (!value.complete) main.append(node('p', 'Some joined projects are unavailable. Statistics are incomplete.')); // NEW
            if (value.coverage.unattributedPlantings) main.append(node('small', 'Some planting groups have unknown historical creators.')); // NEW
            const scroll = node('div', null, 'trellis-directory-table-scroll'), table = node('table'), head = node('thead'), headerRow = node('tr'); headerRow.append(node('th', 'Select')); // NEW
            for (const [key, label] of [['name', 'Member'], ...(value.group.kind === 'community' ? [['projects', 'Projects']] : []), ['plantings', 'Plantings created'], ['scopes', 'Scopes owned'], ['since', 'Member since']]) { // NEW
                const th = node('th'); if (key === 'projects') th.textContent = label; else { const active = state.sort === key; th.setAttribute('aria-sort', active ? state.direction === 'asc' ? 'ascending' : 'descending' : 'none'); const control = button(label, () => { state.direction = active ? state.direction === 'asc' ? 'desc' : 'asc' : ['plantings', 'scopes'].includes(key) ? 'desc' : 'asc'; state.sort = key; state.scroll = 0; void loadDirectory(); }, active ? 'trellis-directory-sort active' : 'trellis-directory-sort'); control.setAttribute('aria-label', 'Sort by ' + label + (active ? ', currently ' + (state.direction === 'asc' ? 'ascending' : 'descending') : '')); const icon = node('span', active ? state.direction === 'asc' ? '↑' : '↓' : '↕', 'trellis-directory-sort-icon'); icon.setAttribute('aria-hidden', 'true'); control.append(icon); th.append(control); } headerRow.append(th); // NEW
            } // NEW
            head.append(headerRow); table.append(head); const tbody = node('tbody'); // NEW
            for (const person of state.rows) { // NEW
                const row = node('tr'); row.tabIndex = 0; row.dataset.memberId = person.id; row.setAttribute('aria-selected', String(state.selected.has(person.id))); row.classList.toggle('selected', state.selected.has(person.id)); const checkCell = node('td'), check = node('input'); check.type = 'checkbox'; check.checked = state.selected.has(person.id); check.disabled = person.id === identity.identityId; check.setAttribute('aria-label', 'Select ' + person.name); // NEW
                check.addEventListener('change', () => { if (check.checked) state.selected.add(person.id); else state.selected.delete(person.id); renderDirectory(); }); checkCell.append(check); row.append(checkCell); // NEW
                const name = node('td'), label = node('span', person.name + (person.id === identity.identityId ? ' (You)' : '')); name.append(directoryAvatar(person), label); name.className = 'trellis-directory-person'; row.append(name); // NEW
                if (value.group.kind === 'community') { const projects = node('td', person.projects.map(project => project.name).join(', ')); if (!person.projects.some(project => project.joined)) projects.append(node('small', 'No joined projects in common')); row.append(projects); } // NEW
                row.append(node('td', person.plantings ?? '—'), node('td', person.scopes ?? '—'), node('td', person.since == null ? 'Unknown' : new Date(person.since).toLocaleDateString())); // NEW
                const select = event => { if (event.target.closest('input,button,a')) return; state.selected = new Set([person.id]); renderDirectory(); body.querySelector('[data-member-id="' + person.id + '"]')?.focus({ preventScroll: true }); }; row.addEventListener('click', select); row.addEventListener('keydown', event => { if ((event.key === 'Enter' || event.key === ' ') && !event.target.closest('input,button,a')) { event.preventDefault(); select(event); } }); tbody.append(row); // CHANGE
            } // NEW
            table.append(tbody); scroll.append(table); if (!state.rows.length) scroll.append(node('p', 'No members match your search.')); // NEW
            const paging = node('div', null, 'trellis-directory-controls'); paging.append(node('small', 'Showing ' + state.rows.length + ' of ' + value.filteredTotal + ' members')); if (value.next) paging.append(button('More members', () => void loadDirectory(value.next), undefined, 'open')); scroll.append(paging); scroll.addEventListener('scroll', () => { state.scroll = scroll.scrollTop; }); main.append(scroll); // NEW
            const selection = node('div', null, 'trellis-directory-selection'), ids = [...state.selected], count = ids.length; selection.setAttribute('aria-label', 'Member actions'); selection.append(node('span', count ? count + (count === 1 ? ' member selected' : ' members selected') : 'Select a user to message')); // NEW
            if (count === 1) selection.append(button('Open profile', () => void perform(openDirectoryProfile), undefined, 'open')); // NEW
            const person = count === 1 ? state.rows.find(person => person.id === ids[0]) : null, message = button(count === 1 && person ? 'Message ' + person.name : count ? 'Message selected (' + count + ')' : 'Message selected', () => void perform(() => messageDirectoryMembers(ids)), undefined, 'open'); message.disabled = !count || ids.includes(identity.identityId) || ids.some(id => { const row = state.rows.find(person => person.id === id); return row && !row.canMessage; }); selection.append(message); main.append(selection); // NEW
            body.append(navigation, main, overview); scroll.scrollTop = state.scroll; // CHANGE: DOM and focus order follow navigation, members, then right-side details.
        } // NEW
        function groupNavigation(host) {
            for (const [kind, title] of [['project', 'Projects'], ['community', 'Communities']]) {
                const groups = (summary?.groups || []).filter(group => group.kind === kind && !!group.archived === archiveView); if (!groups.length) continue;
                host.append(node('h3', title));
                for (const group of groups) { const control = button(group.name, () => void leave(() => { releaseEdit(); selected = null; options.groupKey = group.key; view = 'inbox'; return render(); }), 'trellis-member-item' + (options.groupKey === group.key ? ' selected' : ''), 'open'); if (group.count) control.append(node('span', group.count, 'trellis-member-badge')); host.append(control); } // CHANGE
            }
            host.append(button(archiveView ? 'Active messages' : 'Archived', () => void leave(() => { releaseEdit(); archiveView = !archiveView; options.groupKey = null; selected = null; view = 'inbox'; return render(); }), 'trellis-member-link', 'open')); // CHANGE
        }
        function listItems(host, rows) {
            for (const [kind, label] of [['conversation', 'Conversations'], ['workflow', 'Requests & activity']]) {
                const selectedRows = rows.filter(row => kind === 'conversation' ? row.kind === 'conversation' : row.kind !== 'conversation'); if (!selectedRows.length) continue;
                host.append(node('h3', label));
                for (const row of selectedRows) {
                    if (row.kind === 'offer-inquiry') { // NEW
                        const card = node('article', null, 'trellis-member-item');
                        card.append(node('strong', row.label), node('p', row.detail));
                        if (!row.available) card.append(node('small', 'Offer changed or withdrawn'));
                        for (const action of ['accept','decline','block']) {
                            if (action === 'accept' && (!row.available || row.readable === false)) continue;
                            card.append(button(action[0].toUpperCase() + action.slice(1), () => void perform(async () => {
                                if (action === 'block' && !root.confirm('Block future inquiries from this person?')) return;
                                const result = await service.answerInquiry(credentials({ groupKey: row.groupKey, id: row.id, requestId: row.requestId, action }));
                                if (result.state === 'queued') card.replaceChildren(node('p', 'Decision queued.'));
                                else { await refreshSummary(); await render(); }
                            })));
                        }
                        host.append(card); continue;
                    }
                    const item = button(row.label, () => { if (row.kind === 'conversation' && view === 'conversation' && selected?.id === row.id) return; void leave(() => { if (row.kind !== 'conversation') return perform(() => openWorkflow(row)); releaseEdit(); selected = row; options.groupKey = row.groupKey; historyScroll = null; editing = null; view = 'conversation'; return render(); }); }, 'trellis-member-item' + (selected?.id === row.id ? ' selected' : ''), 'open'); // CHANGE
                    if (row.kind === 'conversation') item.append(node('small', row.participants ? 'Private · ' + row.participants.length + ' participants' : 'Shared with project/community members'));
                    else item.append(node('small', row.detail));
                    if (row.needsAction || row.unread) item.append(node('span', row.needsAction ? 'Action needed' : row.muted ? 'Unread · muted' : 'Unread', 'trellis-member-unread'));
                    host.append(item);
                }
            }
            if (!rows.length) host.append(node('p', summary?.complete === false ? 'No known unread activity.' : 'No messages in this view.')); // CHANGE
        }
        function renderLayout(rows, detail) {
            body.replaceChildren(); body.classList.toggle('trellis-member-columns', expanded);
            if (view === 'inbox') panel.insertBefore(sourceView.element, body); updateSourceStatus(); // CHANGE: source health stays above the inbox grid and out of conversations.
            if (expanded) { const groups = node('nav', null, 'trellis-member-groups'), list = node('nav', null, 'trellis-member-list'); groups.setAttribute('aria-label', 'Projects and communities'); groupNavigation(groups); listItems(list, rows); body.append(groups, list, detail || node('p', 'Choose a conversation or workflow item.')); }
            else if (detail) body.append(detail);
            else {
                const groups = node('div', null, 'trellis-member-groups'); groupNavigation(groups); body.append(groups);
                const list = node('div', null, 'trellis-member-list'); if (options.groupKey) listItems(list, rows); else list.append(node('p', 'Choose a project or community.')); list.scrollTop = listScroll; list.addEventListener('scroll', () => { listScroll = list.scrollTop; }); body.append(list); // CHANGE
            }
        }
        async function loadInbox(after) {
            const loadingScope = root.TrellisLoading?.begin('member-view', { owner: panel }); // NEW: explicit work owns temporary background scheduling.
            try { // NEW
                if (loadingScope) await loadingScope.ready; // NEW

            const token = ++request, scope = generation, summaryToken = ++summarySequence; // CHANGE
            try {
                const result = await service.inbox(credentials({ groupKey: options.groupKey, archived: archiveView, ...(after ? { after } : {}) }));
                if (token !== request || scope !== generation || !visible) return;
                inbox = after ? { ...result, rows: [...inbox.rows, ...result.rows] } : result; if (summaryToken === summarySequence) { initialChecking = false; summary = result; updateAnchors(); publishSummary(); } // CHANGE: combined-menu subscribers receive inbox counts too.
                renderLayout(inbox.rows); const controls = node('div', null, 'trellis-member-controls');
                refreshControl = button('Refresh', () => void retrySources()); refreshControl.disabled = !!retryTask; controls.append(refreshControl); // CHANGE
                if (ui.getCurrentFile?.() && ui.editor?.graph?.__trellisReferences && root.Trellis?.users?.openWorkflowMessagesDialog) controls.append(button('Reference changes in current project', () => void leave(() => { const saved = {view, selected, expanded}; const result = root.Trellis.users.openWorkflowMessagesDialog(); if (result?.ok) { options.restore = saved; hideNow(); } }), undefined, 'open')); // CHANGE: recover unsent local drafts without scanning unopened projects or requiring an inbox notification.
                const group = result.groups.find(group => group.key === options.groupKey);
                if (group?.canSend && !archiveView) controls.append(button('New private conversation', () => void perform(chooseMembers), undefined, "open")); // CHANGE: shared button contract.
                if (result.next) controls.append(button('More', () => void loadInbox(result.next), undefined, "open")); // CHANGE: shared button contract.
                const alert = node('label'), checkbox = node('input'); checkbox.type = 'checkbox'; alert.append(checkbox, document.createTextNode(' Desktop message alerts on this computer')); controls.append(alert);
                void service.notificationPreferences(credentials()).then(value => { if (token === request) checkbox.checked = value.desktop; }).catch(report);
                checkbox.addEventListener('change', () => void perform(() => service.notificationPreferences(credentials({ desktop: checkbox.checked })))); body.append(controls);
                updateSourceStatus(); // CHANGE
            } catch (error) { if (token === request) report(error); }
            } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
        }
        async function chooseMembers() {
            const loadingScope = root.TrellisLoading?.begin('member-view', { owner: panel }); // NEW: explicit work owns temporary background scheduling.
            try { // NEW
                if (loadingScope) await loadingScope.ready; // NEW

            const scope = generation, members = await service.members(credentials({ groupKey: options.groupKey })); if (scope !== generation || !visible) return; // CHANGE
            const form = node('form', null, 'trellis-member-picker'), title = node('h3', 'Choose private participants'); form.append(title, node('p', 'The participant list stays fixed. Rejoining members regain the full conversation.'));
            const boxes = [];
            for (const person of members.filter(person => person.id !== identity.identityId)) { const label = node('label'), input = node('input'); input.type = 'checkbox'; input.value = person.id; boxes.push(input); label.append(input, document.createTextNode(' ' + person.name)); form.append(label); }
            const submit = button('Open conversation', () => form.requestSubmit(), undefined, "add"); form.append(submit, button('Cancel', () => void render(), undefined, "close")); // CHANGE: shared button contract.
            form.addEventListener('submit', event => { event.preventDefault(); void perform(async () => { const result = await service.startConversation(credentials({ groupKey: options.groupKey, participants: boxes.filter(input => input.checked).map(input => input.value) })); if (scope !== generation) return; selected = { id: result.id, groupKey: options.groupKey, participants: result.participants, label: members.filter(person => result.participants.includes(person.id) && person.id !== identity.identityId).map(person => person.name).join(', ') }; view = 'conversation'; await render(); }); });
            body.replaceChildren(form); title.tabIndex = -1; title.focus();
            } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
        }
        async function loadConversation(older) {
            const loadingScope = root.TrellisLoading?.begin('member-view', { owner: panel }); // NEW: explicit work owns temporary background scheduling.
            try { // NEW
                if (loadingScope) await loadingScope.ready; // NEW

            const token = ++request, scope = generation; if (!selected) { view = 'inbox'; return await render(); }
            try {
                const previous = page?.conversationId === selected.id ? page : null, result = await service.conversation(credentials({ groupKey: selected.groupKey, conversationId: selected.id, participants: selected.participants, ...(previous ? { sinceVersion: previous.version } : {}), ...(older ? { after: older } : {}) })); // CHANGE
                if (token !== request || scope !== generation || !visible) return;
                if (previous && !result.historyReset) { const merged = new Map(previous.messages.map(message => [message.id, message])); for (const message of [...result.messages, ...(result.updates || [])]) merged.set(message.id, message); result.messages = [...merged.values()].sort((a, b) => (a.ordinal || a.acceptedAt) - (b.ordinal || b.acceptedAt)); if (!older) result.next = previous.next; } // CHANGE
                await restoreDraft(result, token, scope);
                if (token !== request || scope !== generation || !visible) return;
                const naming = renameKey(selected.id), pendingName = submissions.get(naming); // NEW
                if (pendingName) { const outcome = await service.operationStatus(credentials({ operationId: pendingName.operationId })); if (token !== request || scope !== generation || !visible) return; if (outcome.state === 'accepted') { submissions.delete(naming); drafts.delete(naming); keptDrafts.delete(naming); } else if (['rejected', 'cancelled'].includes(outcome.state)) { submissions.delete(naming); report(Error(outcome.reason || 'The name could not be saved. Your draft is retained.')); } } // NEW
                page = result; page.acknowledged = result.readThrough || 0; selected = { ...selected, kind: 'conversation', participants: result.participants, label: result.label || selected.label }; renderConversation(); if (result.historyReset) status.textContent = 'Conversation updated. Reload older messages as needed.'; // CHANGE
            } catch (error) { if (token === request) report(error); }
            } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
        }
        function renderText(host, text) {
            const expression = /https?:\/\/[^\s<>]+/g; let offset = 0;
            for (const match of text.matchAll(expression)) { host.append(document.createTextNode(text.slice(offset, match.index))); const link = node('a', match[0]); link.href = match[0]; link.rel = 'noopener noreferrer'; link.target = '_blank'; link.addEventListener('click', event => { if (ui.openLink) { event.preventDefault(); ui.openLink(link.href); } }); host.append(link); offset = match.index + match[0].length; }
            host.append(document.createTextNode(text.slice(offset)));
        }
        function conversationInput(extra = {}) { return credentials({ groupKey: selected.groupKey, conversationId: selected.id, participants: selected.participants, ...extra }); }
        /** Resolve each attachment from the currently authorized message. Never pass raw addresses to IPC. */ // NEW
        function messagePhotos(row, message) {
            const scope = generation, thread = selected.id;
            for (let index = 0; index < message.photoCount; index++) {
                const preview = node('img'), status = node('small');
                preview.alt = 'Message photo'; preview.width = 120;
                const load = async thumbnail => {
                    status.textContent = 'Loading photo…';
                    try {
                        const result = await service.conversation(conversationInput({ photo: { id: message.id, index, thumbnail } }));
                        if (generation !== scope || selected?.id !== thread || !row.isConnected) return;
                        status.textContent = '';
                        if (thumbnail) { preview.src = result.dataUrl; return; }
                        const viewer = node('dialog'), image = node('img');
                        image.alt = 'Message photo'; image.src = result.dataUrl;
                        image.style.maxWidth = '90vw'; image.style.maxHeight = '80vh';
                        viewer.append(image, button('Close photo', () => viewer.close()));
                        viewer.onclose = () => viewer.remove(); row.append(viewer); viewer.showModal();
                    } catch { status.textContent = 'Photo unavailable. Open to retry.'; }
                };
                row.append(preview, button('Open photo', () => void load(false)), status);
                void load(true);
            }
        }
        /** Keep unsent images scoped to this composer's identity and conversation. */ // NEW
        function attachPhotos(form, draftKey) {
            const picker = node('input'), tray = node('div'), scope = generation;
            picker.type = 'file'; picker.accept = 'image/png,image/jpeg,image/webp'; picker.multiple = true; picker.hidden = true;
            function draw() {
                tray.replaceChildren();
                const photos = photoDrafts.get(draftKey) || [];
                photos.forEach((photo, index) => {
                    const preview = node('img'); preview.src = photo.thumbnail; preview.width = 90; preview.alt = 'Unsent photo';
                    tray.append(preview, button('Remove photo', () => {
                        if (busy || submissions.has(draftKey)) return;
                        if (scope !== generation || selected?.id !== draftKey) return;
                        photoDrafts.set(draftKey, photos.filter((_, i) => i !== index));
                        changedPhotos.add(draftKey); autosave(draftKey); draw();
                    }));
                });
            }
            picker.addEventListener('change', () => void perform(async () => {
                try {
                    const photos = [...(photoDrafts.get(draftKey) || [])];
                    if (photos.length + picker.files.length > 3) throw Error('Choose up to three photos.');
                    for (const file of picker.files) {
                        const photo = await root.TrellisObservationPhotos.normalize(file);
                        if (scope !== generation || selected?.id !== draftKey || submissions.has(draftKey)) return;
                        photos.push(photo);
                    }
                    photoDrafts.set(draftKey, photos);
                    changedPhotos.add(draftKey); autosave(draftKey);
                    draw();
                } finally { picker.value = ''; }
            }));
            form.append(picker, button('Choose photos', () => { if (!submissions.has(draftKey)) picker.click(); }), tray); draw();
        }
        /** Optional initial names and explicit renames share the existing protected draft lifecycle. */ // NEW
        function conversationNameControls(title) { // NEW
            if (!selected.participants) return; // NEW
            title.append(node('small', page.participantLabel || selected.participants.join(', '))); // NEW
            if (page.renamedBy) title.append(node('small', 'Last named by ' + page.renamedBy)); // NEW
            if (page.namePending) title.append(node('small', 'Waiting for encrypted conversation name…')); // NEW
            if (page.archived || !page.canSend) return; // NEW
            const initial = !page.latestOrdinal && !page.messages.length, key = initial ? nameKey(selected.id) : renameKey(selected.id), pending = submissions.get(key); // NEW
            if (!initial && !drafts.has(key) && !pending) { title.append(button('Rename conversation', () => { drafts.set(key, page.name || ''); keptDrafts.set(key, page.name || ''); renderConversation(); body.querySelector('[data-conversation-name]')?.focus(); }, undefined, 'open')); return; } // NEW
            const form = node('form', null, 'trellis-member-name-form'), label = node('label', initial ? 'Conversation name (optional)' : 'Conversation name'), input = node('input', null, 'trellis-member-name-input'); input.type = 'text'; input.maxLength = 120; input.value = drafts.get(key) ?? page.name ?? ''; input.dataset.conversationName = key; input.setAttribute('aria-label', initial ? 'Conversation name (optional)' : 'Conversation name'); input.readOnly = !!pending || initial && (submissions.has(selected.id) || page.outbox?.some(job => job.action === 'send')); // NEW
            input.addEventListener('input', () => drafts.set(key, input.value)); input.addEventListener('focus', () => { composing = true; }); input.addEventListener('blur', () => { composing = false; }); label.append(input); form.append(label, node('small', initial ? 'Visible to all participants. Saved with your first message.' : 'Any current participant can rename this conversation. Clear the field to use participant names.')); // NEW
            if (!initial) { // NEW
                const save = button(pending ? 'Confirm name update' : 'Save name', () => form.requestSubmit(), undefined, 'add', { title: pending ? 'Confirm the pending conversation name update.' : 'Save this conversation’s name.' }), cancel = button('Cancel', () => { drafts.delete(key); keptDrafts.delete(key); renderConversation(); }, undefined, 'close'); cancel.disabled = !!pending; form.append(save, cancel); // NEW // CHANGE: P2 tooltip scope and prerequisites.
                form.addEventListener('submit', event => { event.preventDefault(); const scope = generation; void perform(async () => { const attempt = submissions.get(key) || { name: input.value, expectedNameVersion: page.nameVersion || 0, operationId: root.crypto.randomUUID() }; submissions.set(key, attempt); try { await service.renameConversation(conversationInput(attempt)); } catch (error) { if (scope === generation && ['MEMBER_MESSAGE_REJECTED', 'MEMBER_IDENTITY_CHANGED'].includes(error.code)) submissions.delete(key); throw error; } if (scope === generation) { await loadConversation(); if (submissions.has(key)) status.textContent = 'Name update queued. Waiting for confirmation.'; } }); }); // NEW
            } else form.addEventListener('submit', event => event.preventDefault()); title.append(form); // NEW
        } // NEW
        /** Release only this lease generation; late callbacks cannot close its replacement. */ // CHANGE
        function releaseEdit() { // CHANGE
            editSequence++; pendingEdit = null; clearTimeout(leaseTimer);
            const edit = editing; editing = null; composing = false; // CHANGE
            if (!edit) return;
            const message = page?.conversationId === edit.args.conversationId && page.messages.find(message => message.id === edit.id); // CHANGE
            if (message && edit.sessionId && Number.isFinite(edit.expiresAt) && Number.isFinite(edit.remainingMs)) { message.editUntil = Math.min(Date.now(), edit.expiresAt) + edit.remainingMs; message.editSession = null; } // CHANGE
            if (edit.sessionId) void service.endEdit({ ...edit.args, sessionId: edit.sessionId, operationId: root.crypto.randomUUID() }).catch(error => { if (edit.scope === generation && visible) report(error); });
        } // CHANGE
        function cancelEdit() {
            if (editing?.saving || editing?.uncertain) return;
            const id = editing?.id, keys = editing ? [editing.draftKey] : []; // CHANGE
            void leave(() => { saveReadingPosition(); releaseEdit(); renderConversation(); // CHANGE
                [...body.querySelectorAll('[data-message-id]')].find(row => row.dataset.messageId === id)?.querySelector('.trellis-member-edit-button')?.focus({ preventScroll: true }); // CHANGE
            }, keys); // CHANGE
        } // CHANGE
        /** Renewal remains independent of rendering, typing and new-message submissions. */ // CHANGE
        function renewEditor(edit) {
            clearTimeout(leaseTimer);
            if (editing !== edit || !visible || edit.scope !== generation) return;
            leaseTimer = root.setTimeout(async () => {
                try {
                    const result = await service.renewEdit({ ...edit.args, sessionId: edit.sessionId, operationId: root.crypto.randomUUID() });
                    if (editing !== edit || edit.scope !== generation) return;
                    edit.expiresAt = result.expiresAt; renewEditor(edit);
                } catch (error) {
                    if (editing !== edit || edit.scope !== generation) return;
                    edit.error = error.message || String(error);
                    if (Date.now() >= edit.expiresAt || error.code === 'MEMBER_MESSAGE_REJECTED') { edit.sessionId = null; renderConversation(); report(Error(edit.error + ' Reconnect and retry Save edit to start a fresh session.')); }
                    else { report(error); renewEditor(edit); }
                }
            }, 5000);
        } // CHANGE
        async function startEdit(message) {
            if (editing?.saving || editing?.uncertain || pendingEdit) return;
            const currentScope = generation; // CHANGE
            if (editing && (editing.id === message.id || !await leave(() => releaseEdit(), [editing.draftKey]) || currentScope !== generation)) return; // CHANGE
            saveReadingPosition(); releaseEdit(); const token = ++editSequence, scope = generation;
            const args = conversationInput({ messageId: message.id, expectedVersion: message.version }), draftKey = args.conversationId + ':edit:' + message.id; // CHANGE
            const submitted = submissions.get(draftKey); // CHANGE: revisiting an uncertain save must confirm the original operation, not acquire a new lease.
            if (submitted) { editing = { ...message, args: submitted, draftKey, scope, sessionId: submitted.sessionId, uncertain: true }; renderConversation(); body.querySelector('.trellis-member-inline-editor textarea')?.focus({ preventScroll: true }); return; } // CHANGE
            const attempt = editStarts.get(draftKey) || { ...args, operationId: root.crypto.randomUUID() }; editStarts.set(draftKey, attempt); // CHANGE
            pendingEdit = { id: message.id }; renderConversation();
            try {
                const result = await service.beginEdit(attempt); editStarts.delete(draftKey); // CHANGE
                if (token !== editSequence || scope !== generation || !visible || selected?.id !== args.conversationId) {
                    if (result.sessionId) void service.endEdit({ ...args, sessionId: result.sessionId, operationId: root.crypto.randomUUID() }).catch(() => {});
                    return;
                }
                if (result.expiresAt <= Date.now()) throw Object.assign(Error('The editing session expired. Retry Edit to open a fresh editor.'), { code: 'MEMBER_MESSAGE_REJECTED' }); // CHANGE
                editing = { ...message, args, draftKey, scope, sessionId: result.sessionId, remainingMs: result.remainingMs, expiresAt: result.expiresAt }; // CHANGE
                if (!drafts.has(draftKey)) drafts.set(draftKey, message.text);
                if (!keptDrafts.has(draftKey)) keptDrafts.set(draftKey, message.text); // CHANGE
                pendingEdit = null; renderConversation(); body.querySelector('.trellis-member-inline-editor textarea')?.focus({ preventScroll: true }); renewEditor(editing);
            } catch (error) { if (token === editSequence && scope === generation) { if (['MEMBER_MESSAGE_REJECTED', 'MEMBER_IDENTITY_CHANGED', 'MEMBER_OFFLINE'].includes(error.code)) editStarts.delete(draftKey); pendingEdit = null; renderConversation(); report(error); } } // CHANGE
        } // CHANGE
        /** Uncertain saves retain immutable text and operation ID until the outcome is known. */ // CHANGE
        async function saveEdit(edit, input) {
            if (editing !== edit || edit.saving || edit.invalid || edit.scope !== generation) return;
            const text = input.value;
            if (!text.trim()) { report(Error('Enter a message.')); input.focus(); return; }
            edit.saving = true; edit.error = null; saveReadingPosition(); renderConversation();
            try {
                let attempt = submissions.get(edit.draftKey);
                if (!attempt) {
                    if (!edit.sessionId || Date.now() >= edit.expiresAt) {
                        const session = await service.beginEdit({ ...edit.args, operationId: root.crypto.randomUUID() });
                        edit.sessionId = session.sessionId; edit.expiresAt = session.expiresAt; edit.remainingMs = session.remainingMs; renewEditor(edit);
                    }
                    attempt = { ...edit.args, text, operationId: root.crypto.randomUUID(), sessionId: edit.sessionId }; submissions.set(edit.draftKey, attempt); // CHANGE
                }
                await service.edit({ ...edit.args, ...attempt });
                if (edit.scope !== generation) return;
                submissions.delete(edit.draftKey); drafts.delete(edit.draftKey); keptDrafts.delete(edit.draftKey); // CHANGE
                if (editing === edit) { clearTimeout(leaseTimer); editing = null; }
                if (selected?.id === edit.args.conversationId && visible) { await loadConversation(); [...body.querySelectorAll('[data-message-id]')].find(row => row.dataset.messageId === edit.id)?.querySelector('.trellis-member-edit-button')?.focus({ preventScroll: true }); }
            } catch (error) {
                if (editing !== edit || edit.scope !== generation) return;
                edit.saving = false; edit.uncertain = !['MEMBER_MESSAGE_REJECTED', 'MEMBER_IDENTITY_CHANGED', 'MEMBER_OFFLINE'].includes(error.code);
                if (!edit.uncertain) { submissions.delete(edit.draftKey); if (page?.messages.find(message => message.id === edit.id)?.version !== edit.args.expectedVersion) edit.invalid = true; } // CHANGE
                edit.error = error.message || String(error); renderConversation(); report(error);
            }
        } // CHANGE
        function inlineEditor(edit) {
            const form = node('form', null, 'trellis-member-inline-editor'), input = node('textarea'); input.rows = 2; input.setAttribute('aria-label', 'Edit message'); input.dataset.editMessageId = edit.id;
            input.value = drafts.get(edit.draftKey) ?? edit.text; input.readOnly = !!(edit.saving || edit.uncertain);
            input.addEventListener('input', () => drafts.set(edit.draftKey, input.value));
            input.addEventListener('compositionstart', () => { composing = true; }); input.addEventListener('compositionend', () => { composing = false; schedule(); });
            const actions = node('div', null, 'trellis-member-message-actions');
            const save = button(edit.saving ? 'Saving…' : edit.uncertain ? 'Confirm edit' : 'Save edit', () => form.requestSubmit(), undefined, 'add', { title: edit.saving ? 'Wait for this message edit to finish saving.' : edit.uncertain ? 'Confirm the outcome of the original message edit.' : 'Save this message edit.' }); save.disabled = !!(edit.saving || edit.invalid); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            const cancel = button('Cancel edit', cancelEdit, undefined, 'close'); cancel.disabled = !!(edit.saving || edit.uncertain); actions.append(save, cancel); form.append(input, actions);
            if (edit.error) { const error = node('small', edit.error, 'trellis-member-edit-error'); error.setAttribute('role', 'alert'); form.append(error); }
            form.addEventListener('submit', event => { event.preventDefault(); void saveEdit(edit, input); });
            input.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing && (event.ctrlKey || event.metaKey)) { event.preventDefault(); form.requestSubmit(); } });
            return form;
        } // CHANGE
        function renderConversation() {
            if (!page || !selected || !visible || exitPrompt) return; // CHANGE
            if (editing && !page.messages.some(message => message.id === editing.id)) releaseEdit(); // CHANGE
            const displayedPage = page, scope = generation, conversationId = selected.id; clearTimeout(editTimer); // CHANGE
            const deadlines = page.messages.filter(message => message.author === identity.identityId && !message.deleted && message.editUntil > Date.now()).map(message => message.editUntil); if (deadlines.length) editTimer = root.setTimeout(() => { if (scope === generation && visible && view === 'conversation' && !composing) { saveReadingPosition(); renderConversation(); } }, Math.max(1, Math.min(...deadlines) - Date.now() + 1)); // NEW
            saveReadingPosition(); // CHANGE
            const active = document.activeElement, focused = body.contains(active) && active.tagName === 'TEXTAREA' ? { editId: active.dataset.editMessageId, start: active.selectionStart, end: active.selectionEnd, scroll: active.scrollTop } : null; // CHANGE // NEW
            const detail = node('section', null, 'trellis-member-detail'), title = node('div', null, 'trellis-member-conversation-title');
            title.append(node('small', page.groupName), node('h3', selected.label || 'Shared conversation'), node('small', selected.participants ? 'Private · ' + selected.participants.length + ' participants' : 'Shared with current and future members'));
            conversationNameControls(title); // NEW
            if (page.archived) title.append(node('p', 'Archived · read-only history from before you left.'));
            else title.append(button(page.muted ? 'Unmute' : 'Mute', () => void perform(async () => { await service.setMuted(conversationInput({ muted: !page.muted })); page.muted = !page.muted; await refreshSummary(); renderConversation(); })));
            const history = node('div', null, 'trellis-member-history'); history.setAttribute('role', 'log'); history.setAttribute('aria-label', 'Conversation'); history.dataset.conversationId = conversationId; history.tabIndex = 0; // CHANGE
            if (page.next) history.append(button('Older messages', () => { saveReadingPosition(); void loadConversation(page.next); }, undefined, "open")); // CHANGE: shared button contract.
            for (const message of page.messages) {
                const row = node('article', null, 'trellis-member-message' + (message.author === identity.identityId ? ' own' : '')); row.dataset.messageId = message.id;
                row.append(node('strong', message.authorName), node('small', ' · ' + new Date(message.acceptedAt).toLocaleString() + (message.edited ? ' · Edited' : '')));
                const activeEdit = editing?.id === message.id ? editing : null; // CHANGE
                if (activeEdit) {
                    if (!activeEdit.saving && !activeEdit.uncertain && (page.archived || !page.canSend || message.deleted || message.version !== activeEdit.version)) { activeEdit.sessionId = null; activeEdit.error = 'This message or your access changed. Cancel this edit and reopen the message.'; activeEdit.invalid = true; clearTimeout(leaseTimer); }
                    row.append(inlineEditor(activeEdit));
                } else {
                    const text = node('div', null, 'trellis-member-message-text'); if (message.deleted) text.textContent = 'Message deleted'; else if (message.pendingHistory) text.textContent = 'Waiting for encrypted history…'; else renderText(text, message.text); row.append(text);
                    if (message.photoCount && !message.deleted) messagePhotos(row, message); // NEW
                    if (!message.deleted && !message.pendingHistory) for (const link of message.references || []) row.append(button(link.label, () => void perform(async () => { if (!root.TrellisInventories?.openResource) throw Error('Open Exchange to enable Trellis resource links.'); await root.TrellisInventories.openResource(ui, link.reference); }), 'trellis-member-message-reference', 'open')); // NEW: native navigation checks current access when the reference is opened.
                    if (message.author === identity.identityId && !message.deleted && !message.pendingHistory && !page.archived) {
                        const actions = node('div', null, 'trellis-member-message-actions');
                        if (Date.now() < message.editUntil) { const edit = button(pendingEdit?.id === message.id ? 'Connecting…' : 'Edit', () => void startEdit(message), 'trellis-member-edit-button'); edit.disabled = !!(pendingEdit || editing?.saving || editing?.uncertain); actions.append(edit); }
                        const remove = button('Delete', () => { if (!root.confirm('Delete this message? Previously received archives and copies can retain its text.')) return; void perform(async () => { await service.remove(conversationInput({ messageId: message.id })); await loadConversation(); }); }, undefined, 'danger', { title: 'Delete this message. Previously received archives and copies can retain its text.' }); remove.disabled = !!(editing?.saving || editing?.uncertain); actions.append(remove); row.append(actions); // CHANGE: P2 tooltip scope and prerequisites.
                    }
                } // CHANGE
                history.append(row);
            }
            if (!page.messages.length) history.append(node('p', 'Start the conversation.'));
            for (const job of page.outbox || []) {
                const row = node('article', null, 'trellis-member-message own pending'); row.append(node('strong', identity.username), node('p', job.text), node('small', job.state === 'queued' ? 'Waiting to send' : job.state === 'sending' ? 'Sending · waiting for confirmation' : job.state === 'accepted-pending' ? 'Sent · waiting for history' : 'Not sent: ' + job.reason)); // CHANGE
                if (job.state === 'queued') { row.append(button('Edit queued message', () => void perform(async () => { await service.cancelQueued(credentials({ operationId: job.id })); drafts.set(selected.id, job.text); await loadConversation(); body.querySelector('.trellis-member-composer textarea')?.focus(); })), button('Cancel queued message', () => void perform(async () => { await service.cancelQueued(credentials({ operationId: job.id })); await loadConversation(); }), undefined, "danger", { title: 'Cancel this queued outgoing message.' })); } // CHANGE // CHANGE: shared button contract. // CHANGE: P2 tooltip scope and prerequisites.
                if (job.state === 'rejected') row.append(button('Use text in composer', () => { drafts.set(selected.id, job.text); renderConversation(); body.querySelector('.trellis-member-composer textarea')?.focus(); }), button('Dismiss', () => void perform(async () => { await service.cancelQueued(credentials({ operationId: job.id })); await loadConversation(); }), undefined, "close")); // NEW // CHANGE: shared button contract.
                history.append(row);
            }
            detail.append(title, history);
            if (page.canSend) {
                const form = node('form', null, 'trellis-member-composer'), input = node('textarea'); input.rows = 2; input.setAttribute('aria-label', 'Write a message'); // CHANGE
                root.TrellisQuickstartCatalog?.bindControls({ 'message-composer': input }); // NEW
                 input.placeholder = 'Write a message…';
                const draftKey = selected.id; input.readOnly = submissions.has(draftKey); input.value = drafts.get(draftKey) || ''; // CHANGE
                input.addEventListener('input', () => {
                    if (scope !== generation || submissions.has(draftKey)) return;
                    drafts.set(draftKey, input.value); autosave(draftKey);
                });
                input.addEventListener('compositionstart', () => { composing = true; }); input.addEventListener('compositionend', () => { composing = false; schedule(); }); // NEW
                const send = button(submissions.has(draftKey) ? 'Confirm send' : 'Send', () => form.requestSubmit(), 'trellis-member-send', 'add', { title: submissions.has(draftKey) ? 'Confirm the outcome of the original message send.' : 'Send the composed message to this conversation.' }); form.append(input, send); // CHANGE: shared button contract. // CHANGE: P2 tooltip scope and prerequisites.
                attachPhotos(form, draftKey); form.append(send); // CHANGE: Send remains the last stop in the keyboard focus cycle.
                form.addEventListener('submit', event => { event.preventDefault(); const text = input.value, photos = photoDrafts.get(draftKey); if (!text.trim() && !photos?.length || scope !== generation || selected?.id !== conversationId) return; const original = selected.id; // CHANGE
                    void perform(async () => {
                        const name = drafts.get(nameKey(original));
                        input.readOnly = true;
                        try {
                            let attempt = submissions.get(draftKey);
                            if (!attempt) {
                                const revision = await saveDraft(draftKey);
                                if (scope !== generation || selected?.id !== original) return;
                                attempt = { text, ...(photos?.length ? { photos: [...photos] } : {}),
                                    operationId: revision || root.crypto.randomUUID(), ...(revision ? { draftRevision: revision } : {}),
                                    ...(!page.latestOrdinal && selected.participants && name?.trim() ? { name: name.trim() } : {}) };
                                submissions.set(draftKey, attempt);
                            }
                            await service.send(conversationInput(attempt));
                        } catch (error) {
                            if (scope !== generation) return;
                            if (!submissions.has(draftKey) || ['MEMBER_MESSAGE_REJECTED', 'MEMBER_IDENTITY_CHANGED'].includes(error.code)) {
                                submissions.delete(draftKey); input.readOnly = false;
                            } else send.textContent = 'Confirm send';
                            throw error;
                        }
                        if (scope !== generation) return;
                        submissions.delete(draftKey); storedDrafts.delete(draftKey); changedPhotos.delete(draftKey);
                        photoDrafts.delete(draftKey); drafts.delete(draftKey); keptDrafts.delete(draftKey);
                        drafts.delete(nameKey(original)); keptDrafts.delete(nameKey(original));
                        if (selected?.id === original) await loadConversation();
                    });
                });
                input.addEventListener('keydown', event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); form.requestSubmit(); } }); detail.append(form);
            }
            const listRows = inbox?.rows?.filter(row => row.groupKey === selected.groupKey) || []; if (!listRows.some(row => row.id === selected.id)) listRows.unshift(selected); renderLayout(listRows, detail); // CHANGE
            if (focused) { const input = focused.editId ? [...body.querySelectorAll('.trellis-member-inline-editor textarea')].find(input => input.dataset.editMessageId === focused.editId) : body.querySelector('.trellis-member-composer textarea'); input?.focus({ preventScroll: true }); input?.setSelectionRange(focused.start, focused.end); if (input) input.scrollTop = focused.scroll; } // CHANGE // NEW
            if (historyScroll?.id === selected.id && !historyScroll.bottom) { history.scrollTop = historyScroll.top; const anchor = [...history.querySelectorAll('[data-message-id]')].find(row => row.dataset.messageId === historyScroll.anchor); if (anchor) history.scrollTop += anchor.getBoundingClientRect().top - history.getBoundingClientRect().top - historyScroll.offset; } else history.scrollTop = history.scrollHeight; // CHANGE
            history.addEventListener('scroll', () => { saveReadingPosition(); acknowledge(); });
            function acknowledge() { if (scope !== generation || selected?.id !== conversationId || displayedPage !== page || !visible) return; const latestVisible = page.latestOrdinal == null || page.messages.some(message => message.ordinal === page.latestOrdinal); if (document.hasFocus() && !page.archived && page.version && latestVisible && history.scrollHeight - history.scrollTop - history.clientHeight < 24 && !page.messages.some(message => message.pendingHistory)) { const through = page.version; if (page.acknowledged >= through) return; page.acknowledged = through; void service.markRead(conversationInput({ through })).then(() => refreshSummary()).catch(error => { if (scope === generation) report(error); }); } } // CHANGE
            root.requestAnimationFrame(acknowledge);
        }
        async function openProject(diagramId) {
            if (ui.getCurrentFile?.()?.__trellisLibraryProject?.diagramId === diagramId) return true;
            const container = ui.dialog?.container, home = ui.__trellisGardenHome, scope = generation; // NEW
            if (container && !container.querySelector('.trellis-splash-root') && !(home?.projectsRoot && container.contains(home.projectsRoot))) throw Error('Finish the current editor action before opening this project.'); // NEW
            const opened = await root.TrellisGardenHome.openPath(ui, null, { diagramId, download: diagramId, isActive: () => scope === generation }); if (!opened) throw Error('The project was not opened. Your Messages view is preserved.'); return true; // CHANGE
        }
        function selectScope(scope) { // NEW
            if (scope.pageId && ui.pages && ui.selectPage) { const target = ui.pages.find(page => (page.getId?.() || page.node?.getAttribute('id')) === scope.pageId); if (target && target !== ui.currentPage) ui.selectPage(target); }
            const graph = ui.editor.graph, cell = graph.getModel().getCell(scope.id || scope.scopeCellId); if (cell) graph.setSelectionCell(cell);
        } // NEW
        async function openWorkflow(row) {
            const saved = { view, selected, expanded }; options.restore = saved; hideNow(); // CHANGE
            if (row.kind === 'exchange') await root.TrellisInventories?.openExchange({ activity: true, agreementId: row.route.agreementId });
            else if (row.kind === 'community') root.TrellisGardenHome?.showProjects(ui, { section: 'requests' });
            else {
                await openProject(row.route.diagramId);
                if (row.kind === 'coordination') { const sharing = ui.editor.graph.__trellisSharing || root.Trellis?.sharing; if (!sharing?.showCoordinationSettings) throw Error('Reopen this project in a compatible Trellis build to review coordination.'); await sharing.showCoordinationSettings(); options.restore = saved; return; } // NEW
                if (row.kind === 'change-rejection') { const sharing = ui.editor.graph.__trellisSharing || root.Trellis?.sharing; if (!sharing?.reviewNotification) throw Error('Reopen this project in a compatible Trellis build to view the rejection.'); await sharing.reviewNotification(row.route.notificationId); options.restore = saved; return; } // NEW: details and read acknowledgement belong to the authenticated project review service.
                selectScope(row.route); const graph = ui.editor.graph, cell = graph.getModel().getCell(row.route.scopeCellId); if (cell) graph.setSelectionCell(cell); // CHANGE
                root.Trellis?.users?.openWorkflowMessagesDialog?.({ scopeCell: cell });
            }
            options.restore = saved;
        }
        async function open(next = {}) {
            const scope = generation, sameConversation = visible && !next.onBack && view === 'conversation' && next.view === 'conversation' && next.conversationId === selected?.id && (!next.groupKey || next.groupKey === selected?.groupKey); // CHANGE
            if (disposed || exitPrompt || (visible && !sameConversation && !await leave(() => {})) || scope !== generation) return false; // CHANGE
            if (next.conversationId !== selected?.id || next.groupKey && next.groupKey !== selected?.groupKey) releaseEdit(); // CHANGE
            if (next.view && next.view !== 'conversation') directoryReturn = false; // NEW
            options = { ...options, ...next, anchor: next.anchor, onBack: next.onBack, openAccount: next.openAccount }; root.Trellis?.users?.hideManageAccess?.(); create(); visible = true; // CHANGE: return callbacks and anchors belong to this opening, never the previous surface.
            if (next.onBack) { selected = null; options.groupKey = next.view === 'directory' ? next.groupKey : null; options.restore = null; expanded = false; archiveView = false; } // CHANGE: combined menu destinations start at the active inbox or management root without discarding drafts.
            if (next.view) view = next.view;
            else if (options.restore) { ({ view, selected, expanded } = options.restore); options.restore = null; }
            else view = 'account';
            if (next.groupKey) options.groupKey = next.groupKey;
            if (next.conversationId) { selected = { id: next.conversationId, groupKey: next.groupKey, participants: next.participants ?? null, label: next.label || 'Conversation' }; view = 'conversation'; }
            if (!summary && identity && ['account', 'inbox'].includes(view)) { panel.hidden = false; renderHeader(); if (view === 'account') renderAccount(); else panel.insertBefore(sourceView.element, body); } // CHANGE: the initial foreground count request has a visible status region.
            await refreshSummary(); if (scope !== generation || disposed || !visible) return false; // CHANGE
            if (next.group) { const group = summary?.groups?.find(group => group.kind === next.group.kind && group.id === next.group.id && !group.archived); if (!group) { report(Error('Current project or community membership is required.')); return false; } options.groupKey = group.key; } // NEW
            await render(); if (scope !== generation || disposed || !visible) return false; updateAnchors(); panel?.focus({ preventScroll: true }); // CHANGE
            return visible; // CHANGE
        }
        /** Optional label preserves action text; anchor keeps placement stable after an enclosing disclosure closes. */ // CHANGE
        function bind(anchor, config = {}) {
            if (!anchors.has(anchor)) anchor.addEventListener('click', event => { event.preventDefault(); event.stopImmediatePropagation(); const current = anchors.get(anchor) || {}, positionAnchor = current.anchor || anchor; if (visible && options.anchor === positionAnchor) hide(); else void open({ ...current, anchor: positionAnchor }); }, true); // CHANGE: callers may position the hub at a persistent trigger outside a dismissed account form.
            anchors.set(anchor, config); updateAnchors();
        }
        function schedule() { summarySequence++; clearTimeout(timer); if (retryTask) { sourceHintPending = true; return; } timer = root.setTimeout(async () => { if (disposed || retryTask) return; await refreshSummary(); if (exitPrompt) return; if (visible && view === 'inbox') await loadInbox(); else if (visible && view === 'conversation' && !composing) { saveReadingPosition(); await loadConversation(); } else if (visible && view === 'directory' && !body?.querySelector('input:focus,select:focus')) await loadDirectory(); else if (visible && view === 'account') renderAccount(); }, 150); } // CHANGE: source hints fence old responses before the debounce expires.
        /** The decision owns Escape and Tab even when focus was in the floating guide. */ // CHANGE
        function guardKeys(event) { // CHANGE
            if (!visible) return; // CHANGE
            if (exitPrompt) { // CHANGE
                if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); if (!exitPrompt.saving()) exitPrompt.finish(false); } // CHANGE
                else if (event.key === 'Tab') { // CHANGE
                    const controls = [...exitPrompt.overlay.querySelectorAll('button:not([disabled])')], first = controls[0], last = controls.at(-1); // CHANGE
                    if (!exitPrompt.overlay.contains(event.target) || event.shiftKey && event.target === first || !event.shiftKey && event.target === last) { event.preventDefault(); (event.shiftKey ? last : first)?.focus(); } event.stopImmediatePropagation(); // CHANGE
                } else if (!exitPrompt.overlay.contains(event.target)) { event.preventDefault(); event.stopImmediatePropagation(); } // CHANGE
            } else if (event.key === 'Escape' && withinHub(event.target)) { event.preventDefault(); event.stopImmediatePropagation(); if (editing && !editing.uncertain) cancelEdit(); else void close(); } // CHANGE
        } // CHANGE
        /** The expanded inbox and its owned guide form one keyboard boundary. */ // NEW
        function containGuideTab(event) { // NEW
            if (!visible || !expanded || event.key !== 'Tab') return; // NEW
            const companion = ui.editor?.graph?.__trellisQuickstart?.getCompanion?.(panel); // NEW
            if (!panel?.contains(event.target) && !companion?.contains(event.target)) return; // NEW
            const controls = [panel, companion].filter(Boolean).flatMap(host => [...host.querySelectorAll('button:not([disabled]),a[href],textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex="0"]')]).filter(control => !control.hidden && !control.closest('[hidden]')); // NEW
            const first = controls[0], last = controls.at(-1); // NEW
            if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) { event.preventDefault(); last?.focus(); } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === panel)) { event.preventDefault(); first?.focus(); } // NEW
        } // NEW
        document.addEventListener('keydown', guardKeys, true); document.addEventListener('keydown', containGuideTab, true); document.addEventListener('pointerdown', outsidePointer, true); document.addEventListener('click', outsideClick, true); document.addEventListener('focusin', rememberEditingFocus, true); // CHANGE
        (ui.destroyFunctions ||= []).push(() => { disposed = true; reset(); clearTimeout(timer); root.removeEventListener('resize', position); root.removeEventListener('focus', schedule); document.removeEventListener('keydown', guardKeys, true); document.removeEventListener('keydown', containGuideTab, true); document.removeEventListener('pointerdown', outsidePointer, true); document.removeEventListener('click', outsideClick, true); document.removeEventListener('focusin', rememberEditingFocus, true); }); // CHANGE
        const offStatus = service.onStatus(schedule), offLock = root.trellisIdentity.onLocked(reset);
        const offIdentity = root.trellisIdentity.onStatus(status => void identityChanged(status));
        const selection = ui.editor?.graph?.getSelectionModel?.();
        selection?.addListener?.('change', refreshShareControl);
        root.addEventListener('trellisUsersStoreChanged', refreshShareControl);
        root.addEventListener('trellisSharingStatusChanged', refreshShareControl);
        ui.destroyFunctions.push(() => {
            selection?.removeListener?.(refreshShareControl);
            root.removeEventListener('trellisUsersStoreChanged', refreshShareControl);
            root.removeEventListener('trellisSharingStatusChanged', refreshShareControl);
        });
        root.addEventListener('resize', position); root.addEventListener('focus', schedule);
        const offOpen = service.onOpen?.(target => { if (identity?.identityId === target.identityId) { if (target.workflow?.kind === 'change-rejection') void perform(() => openWorkflow(target.workflow)); else void open({ ...target, view: 'conversation' }); } });
        ui.destroyFunctions.push(() => { offStatus?.(); offLock?.(); offIdentity?.(); offOpen?.(); });
        const controller = { open, bind, hide, subscribeSummary, subscribeSourceStatus, retrySources, refresh: refreshSummary, getState: () => ({ view, expanded, visible, conversationId: selected?.id }) }; instances.set(ui, controller); // CHANGE
        void identityChanged(); return controller;
    }
    root.TrellisMemberHub = Object.freeze({ install, attentionLabel, createActionIcon, decorateAction, createSourceStatus, open: (ui, options) => install(ui)?.open(options), bindAccount: (ui, anchor, options) => install(ui)?.bind(anchor, options), subscribeSummary: (ui, listener) => install(ui)?.subscribeSummary(listener) || (() => {}) }); // CHANGE: presentation helpers and source subscriptions stay renderer-local.
})(window); // NEW
