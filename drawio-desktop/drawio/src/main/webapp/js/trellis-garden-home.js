/** Desktop identity/library presentation; document storage and authority stay behind narrow bridges. */ // CHANGE
(function(root) {
    'use strict';
    const PROJECT_FOLD_STORAGE_PREFIX = 'trellis.gardenProjects.folds.v1.'; // NEW: device-local preferences, separated by identity and signed-out use.
    const PROJECT_LAYOUT_STORAGE_PREFIX = 'trellis.gardenProjects.layout.v1.'; // NEW: visual preference stays local to each identity.
    function element(tag, text, className) {
        const node = document.createElement(tag);
        if (text != null) node.textContent = text;
        if (className) node.className = className;
        if (className === 'trellis-home-panel') { node.classList.add('trellis-surfaces'); node.dataset.trellisSurface = 'inset'; node.dataset.trellisSurfaceTheme = 'parchment'; } // CHANGE: startup identity and loading forms always use Parchment.
        return node;
    }
    /** Set feedback tone alongside text so a retry clears the previous outcome. */ // NEW
    function showFeedback(node, text, tone) { // NEW
        node.style.color = tone === 'error' ? 'var(--trellis-red,#b91c1c)' : tone === 'warning' ? 'var(--trellis-warning,#92400e)' : ''; // NEW
        node.textContent = text; // NEW
    } // NEW
    function button(text, action, variant = 'neutral', options) { // CHANGE: every library action declares its semantic intent.
        const node = element('button', text, 'geBtn'); node.type = 'button';
        root.Trellis?.ui?.applyButtonStyle?.(node, variant, options); // CHANGE: retain the host button fallback during early startup.
        if (options?.title) node.title = options.title; if (action) node.addEventListener('click', action); return node; // CHANGE: submit buttons use their form's handler. // CHANGE: P2 tooltip scope and prerequisites.
    }
    function input(label, type = 'text') {
        const wrap = element('label', null, 'trellis-home-field'), control = element(type === 'textarea' ? 'textarea' : 'input'); // CHANGE
        if (type === 'textarea') control.rows = 2; else control.type = type; control.setAttribute('aria-label', label); // CHANGE
        wrap.append(element('span', label), control); return { wrap, control };
    }
    function request(payload) {
        return new Promise((resolve, reject) => root.electron.request(payload, resolve, (message, error) => reject(error || new Error(message))));
    }
    async function chooseJson(isActive, options = {}) { // CHANGE: optional display metadata leaves existing package callers unchanged.
        const paths = await request({ action: 'showOpenDialog', properties: ['openFile'], filters: [{ name: 'Trellis setup / field packages', extensions: ['json'] }] });
        if (!paths?.length || (isActive && !isActive())) return null; // CHANGE
        const value = JSON.parse(await request({ action: 'readFile', filename: paths[0], encoding: 'utf8' })); if (isActive && !isActive()) return null; // CHANGE
        return options.includeFilename ? { value, filename: paths[0].split(/[\\/]/).pop() } : value; // CHANGE: expose only the display name to onboarding.
    }
    async function saveJson(value, name, isActive) { // CHANGE: cancellation and invalidation must not export an obsolete setup package.
        const filename = await request({ action: 'showSaveDialog', defaultPath: name, filters: [{ name: 'Trellis package', extensions: ['json'] }] });
        if (!filename || (isActive && !isActive())) return false; // CHANGE
        await request({ action: 'writeFile', path: filename, data: JSON.stringify(value, null, 2), enc: 'utf8' }); return true; // CHANGE
    }
    const EDITOR_BUSY = 'Trellis is busy. Finish the current operation, then open the garden again.'; // NEW
    /** Save/rename/retirement and navigation must never replace one another's document. */ // NEW
    function editorBusy(ui, creating = false) { // NEW
        const file = ui.getCurrentFile(), state = ui.__trellisGardenHome; // NEW
        return !!(root.__trellisClosing || ui.spinner?.active || ui.__trellisCheckingDrafts || ui.__trellisGardenOpening || state?.homeTransition || state?.accessReturn || state?.creating && !creating || state?.namingMove || state?.retirement || file?.savingFile || file?.__trellisCollaborativeSaving || file?.__trellisNamingMove); // CHANGE
    } // NEW
    /** One non-modal notice remains readable above dialogs without stealing their focus. */ // NEW
    function showEditorBusy() { // NEW
        let notice = document.querySelector('.trellis-editor-open-notice'); // NEW
        if (!notice) { notice = element('div', null, 'trellis-editor-open-notice'); notice.setAttribute('role', 'status'); notice.style.cssText = 'position:fixed;bottom:12px;left:12px;right:12px;width:fit-content;max-width:calc(100% - 48px);padding:8px 12px;background:#fff4ce;color:var(--trellis-surface-ink,#252525);border:1px solid #8a6d00;border-radius:4px;z-index:2147483647;pointer-events:none;'; document.body.append(notice); } // NEW
        notice.textContent = EDITOR_BUSY; // NEW
    } // NEW
    /** Capture the current authored content so asynchronous verification cannot discard newer edits. */ // NEW
    function replacementSnapshot(ui) { // NEW
        const file = ui.getCurrentFile(); // NEW
        return { file, modified: !!file?.isModified(), xml: file && ui.getXmlFileData ? mxUtils.getXml(ui.getXmlFileData(true, false, true)) : null }; // NEW
    } // NEW
    function validateReplacement(ui, snapshot) { // NEW
        const current = replacementSnapshot(ui); // NEW
        if (current.file !== snapshot.file || current.xml !== snapshot.xml || current.modified !== snapshot.modified || ui.editor?.graph?.isEditing?.()) throw new Error('The current garden changed while opening another garden. Open it again to review the latest changes.'); // NEW
        const file = current.file, state = ui.__trellisGardenHome; // NEW
        if (root.__trellisClosing || ui.spinner?.active || state?.homeTransition || state?.namingMove || state?.retirement || file?.savingFile || file?.__trellisCollaborativeSaving || file?.__trellisNamingMove) throw new Error(EDITOR_BUSY); // NEW
    } // NEW
    /** Confirm only when navigation actually replaces the current document. */ // CHANGE
    async function mayReplace(ui) { // CHANGE
        const file = ui.getCurrentFile(), graph = ui.editor?.graph; // CHANGE
        if (graph?.isEditing?.()) graph.stopEditing(); // NEW: include the active label in the existing discard decision.
        await graph?.__trellisReferences?.flushDrafts(); // NEW
        if (ui.getCurrentFile() !== file) throw new Error('The current garden changed. Open the garden again.'); // NEW
        const snapshot = replacementSnapshot(ui); // NEW
        if (!snapshot.modified) return true; // CHANGE
        const approved = await new Promise(resolve => ui.confirm(mxResources.get('allChangesLost'), () => resolve(false), () => resolve(true), mxResources.get('cancel'), mxResources.get('discardChanges'))); // CHANGE
        if (approved) validateReplacement(ui, snapshot); // NEW
        return approved; // NEW
    } // CHANGE
    /** External requests never interrupt a dialog or queue a later, surprising switch. */ // NEW
    async function openRequested(ui, options = {}) { // NEW
        if (root.TrellisIdentityGate?.enabled()) return root.TrellisIdentityGate.openRequested(ui, options, () => openRequestedReady(ui, options)); // NEW
        return openRequestedReady(ui, options); // NEW
    } // NEW
    async function openRequestedReady(ui, options = {}) { // NEW: the gate resumes only the originating request.
        const state = install(ui), container = ui.dialog?.container; // NEW
        if (options.path && projectPathKey(ui.getCurrentFile()?.fileObject?.path) === projectPathKey(options.path)) return true; // NEW: reopening the current garden never interrupts its work.
        const splash = container?.querySelector('.trellis-splash-root'); // NEW
        const projects = options.create && state?.projectsRoot?.isConnected && container?.contains(state.projectsRoot) && !state.creationForm?.isConnected && !state.confirmation && !state.communityDraft && state.mode === 'idle'; // NEW
        if (editorBusy(ui) || container && !splash && !projects) { showEditorBusy(); return false; } // NEW
        document.querySelector('.trellis-editor-open-notice')?.remove(); // NEW
        if (options.create) { showProjects(ui, { focus: 'create' }); return true; } // NEW
        if (!options.path) return false; // NEW
        return openPath(ui, options.path, { resumeStarter: true, garden: false }); // CHANGE
    } // NEW
    /** Open each native invitation once the existing editor dialog can safely yield focus. */ // NEW
    function queueInvitationReview(ui, state, invitation) { // NEW
        if (!root.trellisGardenJoin || state.hasJoinInvitation?.(invitation.text)) return; // NEW
        state.nativeInvitations ||= []; // NEW
        if (state.nativeInvitations.some(item => item.text === invitation.text && item.error === invitation.error)) return; // NEW
        state.nativeInvitations.push(invitation); // NEW
        if (!state.nativeInvitationTimer) drain(); // NEW
        function drain() { // NEW
            state.nativeInvitationTimer = null; // NEW
            if (!state.nativeInvitations.length) return; // NEW
            const container = ui.dialog?.container; // NEW
            const projectsIdle = state.projectsRoot?.isConnected && container?.contains(state.projectsRoot) && !state.creationForm?.isConnected && !state.confirmation && !state.communityDraft && state.mode === 'idle' && state.canReviewNativeInvite?.(); // NEW
            const modal = document.querySelector('.trellis-users-auth-overlay, .trellis-users-access-overlay, .trellis-users-access-dialog'); // CHANGE: current project-access screens own keyboard focus too.
            if (root.TrellisIdentityGate?.isReady?.(ui) === false || editorBusy(ui) || ui.editor?.graph?.isEditing?.() || modal || container && !container.querySelector('.trellis-splash-root') && !projectsIdle) { // NEW
                state.nativeInvitationTimer = root.setTimeout(drain, 200); // NEW
                return; // NEW
            } // NEW
            showProjects(ui, { focus: 'join' }); // CHANGE: mount the browser before consuming an invitation; its initial account read may rebuild the join guide.
            if (state.projectsRoot?.__sessionSettled === false) { state.nativeInvitationTimer = root.setTimeout(drain, 200); return; } // CHANGE
            const next = state.nativeInvitations.shift(); state.reviewInvitation?.(next); // CHANGE: preserve queued native files through onboarding and account hydration.
            if (state.nativeInvitations.length) state.nativeInvitationTimer = root.setTimeout(drain, 200); // NEW
        } // NEW
    } // NEW
    const OPEN_CANCELED = Symbol('garden opening canceled'); // NEW
    let openSequence = 0; // NEW
    /** Own one navigation's presentation and cancellation, independently of shared verification. */ // NEW
    function openingOperation(ui, options) { // NEW
        const loading = root.TrellisLoading?.begin('garden-open'), paintAbort = new root.AbortController(); // CHANGE
        const saving = !!(options.initialSave || options.saving); // NEW: ordinary Settings and initial setup share the same persistence presentation.
        const openingStarted = root.performance.now(); // NEW: diagnostic clock has no effect on preparation deadlines.
        const previousFocus = document.activeElement, baseDialog = ui.dialog, blocked = new Map(), frames = new Set(), promptLayers = new Map(); // CHANGE
        const overlay = element('div', null, 'trellis-garden-loading'), card = element('section', null, 'trellis-home-panel'); // NEW
        const title = element('h2', 'Opening garden'), stages = element('ol'), status = element('p', '', 'trellis-home-muted'), bar = element('progress'), slow = element('p', '', 'trellis-home-muted'); // NEW
        const labels = { create: 'Creating project…', download: 'Download garden', check: 'Check garden', read: 'Read project', validate: 'Validate project', open: 'Open editor', prepare: 'Prepare garden', settings: 'Loading Garden Settings…', save: 'Saving your garden project…', finish: 'Finishing project setup…' }; // CHANGE: initial persistence uses the same loading surface with its own lifetime.
        const rows = new Map(Object.entries(labels).map(([key, label]) => { const row = element('li', label); row.dataset.openStage = key; row.hidden = ['create', 'settings', 'save', 'finish'].includes(key); stages.append(row); return [key, row]; })); // CHANGE
        let closed = false, canceled = false, switching = false, suspended = false, paused = false, currentStage, timer, deadline, cancelWait, paintedStage, lastPaint = 0, yieldTimer, failure = OPEN_CANCELED, recovering = false, handedOff = false, starter = false, persisting = saving; // CHANGE
        const login = projectLoginKey(ui.__trellisGardenHome?.session); // NEW: retries cannot silently switch the project owner.
        const cancellation = new Promise(resolve => { cancelWait = resolve; }); // NEW
        const cancel = button('Cancel opening', () => operation.cancel(), 'close'); // NEW
        const requestId = 'garden-open-' + Date.now() + '-' + (++openSequence); // NEW
        title.id = requestId; card.classList.add('trellis-surfaces'); card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-labelledby', title.id); card.tabIndex = -1; // NEW
        status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); slow.setAttribute('role', 'status'); bar.max = 1; bar.setAttribute('aria-label', 'Current loading stage'); // NEW
        card.append(title, stages, status, bar, slow, cancel); overlay.append(card); // NEW
        document.body.append(overlay); // CHANGE: creation is visible before storage or editor work begins.
        function releaseControls() { for (const [node, value] of blocked) node.inert = value; blocked.clear(); } // NEW
        function releasePromptLayers() { for (const [node, value] of promptLayers) node.style.zIndex = value; promptLayers.clear(); } // NEW
        function armTimers() { // NEW: only preparation time counts, never time spent answering a prompt.
            root.clearTimeout(timer); root.clearTimeout(deadline); // NEW
            if (paused || suspended || handedOff || recovering || closed) return; // NEW
            timer = root.setTimeout(() => { if (operation.active()) slow.textContent = 'This is taking longer than usual. Trellis is still waiting for this step to finish.'; }, 10000); // NEW
            if (starter && !persisting) deadline = root.setTimeout(() => operation.invalidate(new Error('Garden preparation stopped responding. Retry or return to Garden Projects.')), 30000); // CHANGE: a display timeout cannot cancel durable persistence or authorize another submission.
        } // NEW
        function syncPrompts() { // NEW
            if (closed || handedOff || !root.document) return; // CHANGE
            if (saving && !options.isActive()) { operation.invalidate(); return; } // CHANGE: document/author replacement releases even a stalled save's cover.
            const accessSurface = document.querySelector('.trellis-users-auth-overlay, .trellis-users-access-unavailable, .trellis-users-access-error'); // NEW: checking stays on this loader; terminal access states take focus.
            const next = paused || (!starter && !!(ui.dialog && ui.dialog !== baseDialog)) || !!accessSurface; // CHANGE: Settings mounting must not prematurely expose the canvas.
            if (next || recovering) void loading?.pauseForInput(recovering ? 'recovery' : 'project-input'); else void loading?.resume(); // NEW
            overlay.hidden = !starter && next; card.hidden = starter && next; // CHANGE: retain an opaque screen behind starter prompts.
            releasePromptLayers(); // NEW
            if (starter && next) for (const node of [ui.dialog?.bg, ui.dialog?.container, accessSurface].filter(Boolean)) { promptLayers.set(node, node.style.zIndex); node.style.zIndex = '2000000002'; } // CHANGE: raise only the explicit prompt, keeping the opaque cover above editor overlays.
            if (next) { releaseControls(); if (accessSurface && !accessSurface.contains(document.activeElement)) (accessSurface.querySelector('button:not(:disabled), [role="dialog"]') || accessSurface).focus({ preventScroll: true }); } // CHANGE: release loader inertness before focusing access recovery.
            else { // NEW
                for (const node of document.body.children) if (node !== overlay && !blocked.has(node)) { blocked.set(node, node.inert); node.inert = true; } // NEW
                if (suspended || !overlay.contains(document.activeElement)) (recovering ? card.querySelector('button:not([hidden]):not(:disabled)') || card : starter || switching ? card : cancel).focus({ preventScroll: true }); // CHANGE
            } // NEW
            if (suspended !== next) { suspended = next; armTimers(); } // CHANGE
        } // NEW
        const observer = new root.MutationObserver(syncPrompts); observer.observe(document.body, { childList: true, subtree: true }); // NEW
        function keydown(event) { // NEW
            if (closed || suspended || handedOff) return; // CHANGE
            if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); if (!starter && !switching) operation.cancel(); } // CHANGE
            else if (event.key === 'Tab' || !overlay.contains(event.target)) { // CHANGE: recovery exposes two keyboard-accessible actions.
                event.preventDefault(); event.stopImmediatePropagation(); // NEW
                const controls = [...card.querySelectorAll('button')].filter(node => !node.hidden && !node.disabled), index = controls.indexOf(document.activeElement); // NEW
                (controls.length ? controls[index < 0 ? event.shiftKey ? controls.length - 1 : 0 : (index + (event.shiftKey ? controls.length - 1 : 1)) % controls.length] : card).focus({ preventScroll: true }); // CHANGE
            } // NEW
            else event.stopImmediatePropagation(); // NEW: editor shortcuts cannot operate behind the active card; button defaults remain available.
        } // NEW
        document.addEventListener('keydown', keydown, true); // NEW
        const unsubscribe = root.trellisGardenLibrary?.onOpenProgress?.(value => { // NEW
            if (!closed && !canceled && value.requestId === requestId && currentStage === 'check') operation.stage('check', value); // NEW
        }); // NEW
        const unload = () => { operation.invalidate(); operation.dispose(); }; root.addEventListener('unload', unload); // NEW
        const documentChanged = () => { if (saving && !options.isActive()) operation.invalidate(); }; // CHANGE
        if (saving) ui.editor?.addListener?.('fileLoaded', documentChanged); // CHANGE
        const operation = { // NEW
            requestId, // NEW
            diagnostic(phase, fields = {}) { try { root.TrellisGardenCreationTiming?.({ requestId, ...(options.parentRequestId ? { parentRequestId: options.parentRequestId } : {}), phase, elapsedMs: root.performance.now() - openingStarted, ...fields }); } catch (_) {} }, // CHANGE: first-save stages correlate with creation without document or user payloads.
            ready: loading?.ready, // NEW
            get starter() { return starter; }, get handedOff() { return handedOff; }, // NEW
            useStarter(creating = false) { // NEW: promotion also covers pending projects discovered during verification.
                starter = true; overlay.classList.add('trellis-garden-loading-starter'); title.textContent = saving ? 'Saving garden project…' : creating ? 'Creating garden project…' : 'Preparing garden project…'; stages.hidden = true; cancel.hidden = true; armTimers(); syncPrompts(); // CHANGE
            }, // NEW
            beginSave(saved) { persisting = true; title.textContent = 'Saving garden project…'; this.stage(saved ? 'finish' : 'save'); armTimers(); }, // NEW: a configured pending project can finish on its original cover without a preparation deadline.
            assertOwner() { // NEW
                if (starter && (login !== projectLoginKey(ui.__trellisGardenHome?.session) || this.file && this.file !== ui.getCurrentFile())) throw new Error('The project or signed-in user changed during garden setup. Reopen the project to continue.'); // NEW
            }, // NEW
            active: () => !closed && !canceled && (switching || !options.isActive || options.isActive()), // CHANGE: hiding the source dialog is part of a committed switch.
            assertActive() { if (!this.active()) throw failure; this.assertOwner(); }, // CHANGE
            cancel() { if (!starter && !switching) this.invalidate(); }, // CHANGE: starter preparation cannot be dismissed through the opening control.
            invalidate(error = saving ? new Error('The project or signed-in user changed while saving. Reopen the project to continue.') : OPEN_CANCELED) { if (!closed) { canceled = true; failure = error; cancelWait(error); if (saving) this.dispose(); } }, // CHANGE: stale saves stop controlling presentation while native persistence settles independently.
            async wait(task) { try { if (loading) await loading.ready; const result = await Promise.race([task, cancellation]); this.assertActive(); return result; } catch (error) { this.assertActive(); throw error; } }, // CHANGE: activate native scheduling before submitting loading work.
            async paint() { // NEW: a double animation frame gives Chromium a paint before synchronous work.
                this.assertActive(); // NEW
                if (!root.TrellisLoading?.backgrounded() && !document.hidden && paintedStage === currentStage && root.performance.now() - lastPaint < 16) { // CHANGE
                    await this.wait(root.scheduler?.yield ? root.scheduler.yield() : new Promise(resolve => { yieldTimer = root.setTimeout(resolve, 0); })); return; // NEW
                } // NEW
                if (root.TrellisLoading) await this.wait(root.TrellisLoading.yieldForProgress({ signal: paintAbort.signal })); // CHANGE: presentation cannot strand an opening when minimized between frames.
                else if (root.requestAnimationFrame && !document.hidden) await this.wait(new Promise(resolve => { // NEW: bounded compatibility for isolated legacy hosts that load Home without its coordinator.
                    let settled = false; // NEW
                    const finish = () => { if (settled) return; settled = true; root.clearTimeout(yieldTimer); for (const id of frames) root.cancelAnimationFrame?.(id); frames.clear(); resolve(); }; // NEW
                    const schedule = callback => { const id = root.requestAnimationFrame(() => { frames.delete(id); if (!settled) callback(); }); frames.add(id); }; // NEW
                    yieldTimer = root.setTimeout(finish, 50); schedule(() => schedule(finish)); // NEW
                })); // NEW
                paintedStage = currentStage; lastPaint = root.performance.now(); // NEW
                this.assertActive(); // NEW
            }, // NEW
            async prompt(action) { paused = true; armTimers(); syncPrompts(); try { return await this.wait(action()); } finally { paused = false; syncPrompts(); armTimers(); } }, // CHANGE
            skip(key) { rows.get(key).textContent = labels[key] + ' — Skipped'; rows.get(key).dataset.state = 'skipped'; }, // NEW
            stage(key, progress = {}) { // NEW
                if (starter && currentStage !== key) this.diagnostic(key); // NEW
                if (!this.active() || handedOff) return; // CHANGE
                if (currentStage !== key) { // NEW
                    if (currentStage) { const previous = rows.get(currentStage); if (previous.dataset.state !== 'skipped') { previous.dataset.state = 'complete'; previous.textContent = labels[currentStage] + ' — Done'; } previous.removeAttribute('aria-current'); } // CHANGE
                    currentStage = key; slow.textContent = ''; armTimers(); // CHANGE
                } // NEW
                const row = rows.get(key); row.dataset.state = 'active'; row.setAttribute('aria-current', 'step'); // NEW
                const measured = Number.isFinite(progress.total) && progress.total > 0 && Number.isFinite(progress.completed); // NEW
                const detail = starter ? ['create', 'settings', 'save', 'finish'].includes(key) ? labels[key] : 'Preparing garden…' : progress.message || labels[key] + '…'; // CHANGE
                status.textContent = detail + (measured && !starter ? ' ' + progress.completed + ' of ' + progress.total + (key === 'validate' ? ' pages' : ' items') : ''); // CHANGE
                bar.setAttribute('aria-label', labels[key]); // NEW
                if (measured && !starter) { bar.max = progress.total; bar.value = Math.max(0, Math.min(progress.completed, progress.total)); } else bar.removeAttribute('value'); // CHANGE
            }, // NEW
            handoff() { // NEW: release inertness before Garden Settings focuses its first input.
                this.assertActive(); handedOff = true; root.clearTimeout(timer); root.clearTimeout(deadline); observer.disconnect(); releaseControls(); releasePromptLayers(); overlay.remove(); // CHANGE
                this.cleanupSettings = null; // NEW: the mounted Settings dialog now owns its reference context.
                document.removeEventListener('keydown', keydown, true); // NEW
                if (ui.__trellisOpenOperation === this) { ui.__trellisOpenOperation = null; ui.__trellisGardenOpening = false; } // NEW
            }, // NEW
            async recover(error) { // NEW: recovery stays above the opaque cover and cannot dismiss into an unfinished canvas.
                this.invalidate(error); recovering = true; root.clearTimeout(timer); root.clearTimeout(deadline); slow.textContent = ''; // NEW
                this.cleanupSettings?.(); this.cleanupSettings = null; // NEW
                title.textContent = 'Garden project needs attention'; showFeedback(status, error.message, 'error'); bar.hidden = true; stages.hidden = true; cancel.hidden = true; // NEW
                return new Promise(resolve => { // NEW
                    const retry = button('Retry', () => resolve(true), 'open'), projects = button('Garden Projects', () => resolve(false), 'open'); // NEW
                    try { this.assertOwner(); } catch (_) { retry.disabled = true; } // NEW
                    card.append(retry, projects); syncPrompts(); (retry.disabled ? projects : retry).focus({ preventScroll: true }); // NEW
                    this.cleanupRecovery = () => resolve(false); // NEW
                }); // NEW
            }, // NEW
            commit() { this.assertActive(); switching = true; cancel.hidden = true; card.focus({ preventScroll: true }); }, // NEW
            dispose() { // NEW
                paintAbort.abort(); void loading?.finish(); // NEW
                if (closed) return; closed = true; root.clearTimeout(timer); root.clearTimeout(deadline); root.clearTimeout(yieldTimer); observer.disconnect(); unsubscribe?.(); root.trellisGardenLibrary?.detachOpenProgress?.(requestId); this.cleanupRecovery?.(); // CHANGE
                root.removeEventListener('unload', unload); if (saving) ui.editor?.removeListener?.(documentChanged); document.removeEventListener('keydown', keydown, true); this.cleanupTools?.(); this.cleanupOrdinaryDraft?.(); this.cleanupSettings?.(); for (const id of frames) root.cancelAnimationFrame(id); frames.clear(); releaseControls(); releasePromptLayers(); overlay.remove(); // CHANGE
                if (ui.__trellisOpenOperation === this) { ui.__trellisOpenOperation = null; ui.__trellisGardenOpening = false; } // NEW
                if (saving && !options.isActive()) return; // CHANGE: obsolete work must not restore focus into another author's document.
                const target = switching ? ui.diagramContainer : previousFocus; // NEW
                if (!ui.dialog && !document.querySelector('.trellis-users-auth-overlay, .trellis-users-access-overlay') && target?.isConnected) target.focus({ preventScroll: true }); // CHANGE: disposal cannot focus the blocked editor behind access guidance.
                else if (!switching && !document.querySelector('.trellis-users-access-overlay') && previousFocus?.isConnected && (!ui.dialog || ui.dialog === baseDialog)) previousFocus.focus({ preventScroll: true }); // CHANGE
            } // NEW
        }; // NEW
        ui.__trellisOpenOperation = operation; ui.__trellisGardenOpening = true; // NEW
        if (options.starter) operation.useStarter(options.creating); // NEW
        if (!options.download) operation.skip('download'); operation.stage(saving ? options.saved ? 'finish' : 'save' : options.creating ? 'create' : options.download ? 'download' : 'check'); syncPrompts(); // CHANGE
        return operation; // NEW
    } // NEW
    /** Present persistence without opening a project or completing starter setup; the caller owns save and cleanup. */ // NEW
    function beginSaving(ui, isActive) { // NEW
        const operation = openingOperation(ui, { starter: true, saving: true, isActive }); // NEW
        operation.file = ui.getCurrentFile(); // NEW
        return { paint: () => operation.paint(), wait: task => operation.wait(task), dispose: () => operation.dispose() }; // NEW
    } // NEW
    /** Own retries and cleanup across storage, loading and required setup; timeouts never cancel disk work. */ // NEW
    async function runOpening(ui, options, action) { // NEW
        let starter = !!options.starter, retrying = false, file; // CHANGE
        for (;;) { // NEW
            const operation = openingOperation(ui, { ...options, starter, isActive: retrying ? undefined : options.isActive }); // CHANGE
            operation.file = file; // NEW: retries retain the exact loaded file even when opening began as a download.
            try { if (operation.ready) await operation.ready; return await action(operation); } catch (error) { // CHANGE
                if (error === OPEN_CANCELED) return false; // NEW
                if (!operation.starter || operation.handedOff) throw error; // NEW
                starter = true; // NEW
                if (await operation.recover(error)) { retrying = true; file = operation.file; continue; } // CHANGE
                if (operation.file === ui.getCurrentFile() && operation.file?.__trellisStarterSetup) await ui.fileLoaded(null, true); // NEW: close only this attempt's generated, unsaved starter state.
                ui.hideDialog(); showProjects(ui); return false; // NEW
            } finally { root.clearTimeout(operation.downloadTimer); operation.dispose(); } // NEW
        } // NEW
    } // NEW
    /** The argument loader creates blank files on ENOENT; never use it here. */ // CHANGE
    async function openPath(ui, filename, options = {}) { // CHANGE
        if (root.TrellisIdentityGate?.enabled() && !root.TrellisIdentityGate.isReady(ui)) { await root.TrellisIdentityGate.ensure(ui); } // NEW
        if (!options.operation && options.isActive && !options.isActive()) return false; // CHANGE
        if (!options.operation && editorBusy(ui, options.creating)) { showEditorBusy(); return false; } // CHANGE
        if (!options.operation) return runOpening(ui, { ...options, starter: options.creating || options.starterPending }, operation => openPath(ui, filename, { ...options, operation })); // NEW
        const operation = options.operation; // CHANGE: creation can begin this operation before its first storage request.
        operation.diagramId = options.diagramId || options.download; // NEW: background revocation can invalidate only the selected opening.
        const current = ui.getCurrentFile(); // NEW
        if (operation.starter && current?.__trellisStarterSetup && (operation.file === current || projectPathKey(current.fileObject?.path) === projectPathKey(filename))) { // CHANGE: retries initialize the existing file instead of reloading or duplicating its garden.
            operation.file = current; operation.commit(); operation.stage('prepare'); // NEW
            return initializeProject(ui, operation); // NEW
        } // NEW
        let resumeStarter = false; // CHANGE: keep this opening operation through required starter setup.
        try { // CHANGE
            if (options.approval) validateReplacement(ui, options.approval); // CHANGE
            else if (!await operation.prompt(() => mayReplace(ui))) return false; // CHANGE
            operation.assertActive(); // CHANGE
            const snapshot = options.approval || replacementSnapshot(ui); // CHANGE
            let starterPending = !!options.starterPending; // CHANGE
            let garden = options.garden ?? true, localProject; // CHANGE: Browse also accepts ordinary draw.io diagrams.
            if (options.download) { // CHANGE
                operation.stage('download', { message: 'Waiting for an approved peer to deliver this garden…' }); // CHANGE
                await operation.wait(root.trellisGardenLibrary.download({ diagramId: options.download })); // CHANGE
                for (;;) { // CHANGE
                    const result = await operation.wait(root.trellisGardenLibrary.list()); // CHANGE
                    if (result.accessRemovedDiagramIds?.includes(options.download)) { removeProjectAccess(ui, ui.__trellisGardenHome, options.download); return false; } // NEW
                    const selected = result.gardens.find(garden => garden.diagramId === options.download); // CHANGE
                    if (!selected) throw new Error('This garden is no longer in the active library.'); // CHANGE
                    if (selected.available) { filename = selected.path; starterPending = !!selected.starterPending; break; } // CHANGE
                    operation.stage('download', { message: selected.reason || 'Waiting for an approved peer to deliver this garden…' }); // CHANGE
                    await operation.wait(new Promise(resolve => { // CHANGE
                        const timer = root.setTimeout(resolve, 2000); // CHANGE
                        operation.downloadTimer = timer; // CHANGE
                    })); // CHANGE
                } // CHANGE
            } // CHANGE
            operation.stage('check'); await operation.paint(); // CHANGE
            if (options.joinRequest || root.trellisGardenLibrary?.prepareOpen) { // CHANGE
                const prepared = await operation.wait(options.joinRequest ? root.trellisGardenJoin.prepareOpen(options.joinRequest) : root.trellisGardenLibrary.prepareOpen({ path: filename, requestId: operation.requestId, ...(operation.diagramId ? { diagramId: operation.diagramId } : {}) })); // CHANGE
                validateReplacement(ui, snapshot); // CHANGE
                if (prepared?.code === 'PROJECT_ACCESS_REMOVED') { const state = ui.__trellisGardenHome; if (state) mergeAccessNotices(state.projectSnapshot, prepared.accessNotices); removeProjectAccess(ui, state, prepared.diagramId); return false; } // CHANGE
                if (prepared?.ok === false) throw new Error(prepared.reason || 'This garden project is unavailable.'); // NEW
                operation.diagramId ||= prepared?.diagramId; // NEW
                if (prepared?.path) filename = prepared.path;
                localProject = prepared?.localProject; // CHANGE
                if (prepared?.managed || prepared?.shareId || options.joinRequest) garden = true; // CHANGE
                if ((options.resumeStarter || options.starterPending !== undefined || options.download) && typeof prepared?.starterPending === 'boolean') starterPending = prepared.starterPending; // CHANGE
            } else operation.skip('check'); // CHANGE
            if (starterPending && !operation.starter) operation.useStarter(false); // NEW
            operation.stage('read'); await operation.paint(); // CHANGE
            const input = localProject || await operation.wait(new Promise((resolve, reject) => { // CHANGE
                ui.readGraphFile((entry, data, stat, name, modified) => resolve({ entry, data, stat, name, modified }), reject, filename, true, { prepared: true }); // CHANGE
            })); // CHANGE
            if (!garden && ui.chooseOrdinaryDraft) Object.assign(input, await operation.wait(ui.chooseOrdinaryDraft(input, operation))); // CHANGE
            operation.assertActive(); validateReplacement(ui, snapshot); // CHANGE
            operation.stage('validate'); await operation.paint(); // CHANGE
            if (!input.data) throw new Error('The garden file is empty.'); // CHANGE
            const parsed = mxUtils.parseXml(input.data); // CHANGE
            if (!parsed.documentElement || !['mxfile', 'mxGraphModel'].includes(parsed.documentElement.nodeName) || parsed.getElementsByTagName('parsererror').length) throw new Error('The garden file is not valid diagram XML.'); // CHANGE
            const pages = parsed.documentElement.nodeName === 'mxfile' ? Array.from(parsed.getElementsByTagName('diagram')) : [parsed.documentElement]; // CHANGE
            if (!pages.length) throw new Error('The garden has no diagram pages.'); // CHANGE
            for (let index = 0; index < pages.length; index++) { // CHANGE
                operation.stage('validate', { completed: index, total: pages.length }); await operation.paint(); // CHANGE
                const page = pages[index], model = page.nodeName === 'diagram' ? root.Editor?.parseDiagramNode(page, true) : page; // CHANGE
                if (!model || model.nodeName !== 'mxGraphModel' || !model.getElementsByTagName('root').length) throw new Error('The garden contains an invalid diagram page.'); // CHANGE
                if (root.mxCodec && root.mxGraphModel) new root.mxCodec(model.ownerDocument).decode(model, new root.mxGraphModel()); // CHANGE
                operation.stage('validate', { completed: index + 1, total: pages.length }); // CHANGE
            } // CHANGE
            await operation.paint(); validateReplacement(ui, snapshot); // CHANGE
            const file = new LocalFile(ui, input.data, input.name || filename.replace(/^.*[\\/]/, '')); // CHANGE
            file.fileObject = input.entry; file.stat = input.stat;
            if (localProject) {
                const target = { diagramId: operation.diagramId, expectedIdentityId: input.identityId };
                const attr = 'trellis_owner_workspaces_json';
                let { revision, documentRevision, workspace } = input;
                const account = () => ui.editor.graph.getModel().getCell('workspace');
                file.__trellisLocalGarden = {
                    async refresh() {
                        const base = revision;
                        const { localProject: latest } = await root.trellisGardenLibrary.prepareOpen({ ...target, workspaceOnly: true });
                        if (!latest || ui.getCurrentFile() !== file) throw Error('Reopen the selected garden.');
                        if (base !== revision || latest.revision === base) return;
                        const cell = account();
                        if (documentRevision !== latest.documentRevision || cell?.getAttribute(attr) !== workspace)
                            throw Error('This project changed while you were editing it. Reopen it to review the latest inventory.');
                        // Refresh the hidden account without adding a stock transfer to the canvas undo history.
                        cell.value.setAttribute(attr, latest.workspace);
                        revision = latest.revision;
                        workspace = latest.workspace;
                    }
                };
                file.save = (_revision, success, failure) => {
                    const persist = async () => {
                        if (ui.getCurrentFile() !== file) throw Error('Reopen the selected garden.');
                        await file.__trellisLocalGarden.refresh();
                        const xml = ui.getFileData(true), raw = account()?.getAttribute(attr);
                        const result = await root.trellisGardenLibrary.saveLocalProject({ ...target, revision, xml });
                        revision = documentRevision = result.revision;
                        workspace = raw;
                        file.setData(xml);
                        if (ui.getCurrentFile() === file && xml === ui.getFileData(true)) file.setModified(false);
                    };
                    persist().then(() => success?.(), error => failure?.(error));
                };
            } // CHANGE
            if (operation.diagramId) file.__trellisLibraryProject = { diagramId: operation.diagramId, login: projectLoginKey(ui.__trellisGardenHome?.session) }; // NEW: late access changes belong to this document and identity generation.
            if (garden) file.__trellisDisableDrafts = true; // CHANGE
            file.setModified(!garden && !!input.modified); // CHANGE
            if (starterPending || options.creating) file.__trellisStarterSetup = { initialCityId: options.initialCityId }; // CHANGE: prefill context is not a live community link.
            operation.stage('open'); await operation.paint(); validateReplacement(ui, snapshot); operation.commit(); // CHANGE
            ui.hideDialog(); // CHANGE
            operation.file = file; // NEW: recovery may close only the file this attempt actually loaded.
            await operation.wait(Promise.resolve(ui.fileLoaded(file))); // CHANGE
            if (ui.fileLoadedError) throw ui.fileLoadedError; // CHANGE
            if (ui.getCurrentFile() !== file) throw new Error('The garden could not be opened.'); // CHANGE
            operation.stage('prepare'); await operation.paint(); // CHANGE
            if (!options.creating) { // CHANGE
                await operation.wait(waitForOpeningTools(ui, file, operation)); // CHANGE
                await operation.wait(root.Trellis?.users?.whenLoginRestored?.()); // CHANGE
                await operation.wait(root.Trellis?.sharing?.whenOpenReady?.()); // CHANGE
                await operation.wait(root.TrellisProjectLicense?.migrate(ui)); // NEW: initialize year-effective mode only after authenticated project authority and save hooks are ready.
                resumeStarter = starterPending; // CHANGE
            } // CHANGE
            if (ui.getCurrentFile() !== file) throw new Error('The garden changed during opening.'); // CHANGE
            await operation.paint(); // CHANGE
            if (!garden && input.draftPath) await operation.wait(request({ action: 'deleteFile', file: input.draftPath })); // CHANGE: ordinary draw.io recovery retains its existing consume-on-open behavior.
            if (resumeStarter || options.creating) return await initializeProject(ui, operation); // NEW: the same cover survives until Settings explicitly hands off focus.
        } catch (error) { // CHANGE
            if (error === OPEN_CANCELED) return false; // CHANGE
            throw error; // CHANGE
        } // CHANGE: the outer opening operation owns presentation disposal and recovery.
        return true; // CHANGE
    } // CHANGE
    /** Wait for the shipped tools on production editors, using their installation event rather than polling. */ // CHANGE
    async function waitForOpeningTools(ui, file, operation) { // CHANGE
        if (!ui.editor?.graph || !root.Draw?.loadPlugin || !root.trellisShare) return; // CHANGE
        const ready = () => root.Trellis?.users && root.Trellis?.sharing; // CHANGE
        if (ready()) return; // CHANGE
        await new Promise((resolve, reject) => { // CHANGE
            const cleanup = () => { root.removeEventListener('trellisGardenToolsReady', check); ui.editor.removeListener?.(check); }; operation.cleanupTools = cleanup; // CHANGE
            const check = () => { if (ui.getCurrentFile() !== file) { cleanup(); reject(new Error('The garden changed during opening.')); } else if (ready()) { cleanup(); resolve(); } }; // CHANGE
            root.addEventListener('trellisGardenToolsReady', check); ui.editor.addListener?.('fileLoaded', check); check(); // CHANGE
        }); // CHANGE
    } // CHANGE
    function install(ui) {
        if (ui.__trellisGardenHome || !root.trellisIdentity) return ui.__trellisGardenHome;
        const state = ui.__trellisGardenHome = { ui, panel: null, session: null, mode: 'idle', opening: false, search: '', reminder: null, persistenceWarning: null, renderVersion: 0, splashStatuses: new Set(), projectsVersion: 0, referenceVersion: 0, focus: 'open' }; // CHANGE
        root.TrellisMemberHub?.install(ui); // NEW
        initializeProjectSnapshots(state); state.projectFoldPreferences = new Map(); // NEW: retain usable preferences even when local storage is unavailable.
        root.addEventListener('trellisSharingStatusChanged', event => { // NEW
            const file = ui.getCurrentFile(), project = file?.__trellisLibraryProject, status = event.detail?.status; // NEW
            if (project && (!event.detail.file || event.detail.file === file) && project.login === projectLoginKey(state.session) && status && projectPathKey(status.diagramPath) === projectPathKey(file.fileObject?.path) && (status.revoked === true || status.state === 'revoked')) removeProjectAccess(ui, state, project.diagramId); // NEW
        }); // NEW
        // Each library visit refreshes independently of transport status and idle time. // CHANGE
        root.TrellisFieldRuntime?.install(ui); // NEW: install once; commands/plugins are resolved when used.
        const originalSplash = ui.showSplash.bind(ui); // NEW
        ui.editor?.addListener?.('fileLoaded', () => { ui.__trellisCheckingDrafts = false; }); // NEW: selecting a recovered draft completes startup navigation.
        ui.showSplash = function() { // CHANGE: entering Home retires the current document only after a confirmed save.
            if (!ui.getCurrentFile()) ui.__trellisCheckingDrafts = false; // NEW: an empty startup completes after draft discovery reaches Home.
            if (state.homeTransition) return state.homeTransition; // NEW: repeated requests share one transition.
            if (root.urlParams?.noFileMenu === '1') return; // NEW: preserve the host's no-file-menu guard.
            if (!ui.getCurrentFile()) { // NEW
                if (ui.dialog?.container?.querySelector('.trellis-splash-root')) return; // NEW
                return originalSplash.apply(ui, arguments); // NEW
            } // NEW
            const args = arguments; // NEW
            state.homeTransition = returnHome(ui, state, () => originalSplash.apply(ui, args)).finally(() => { // NEW
                state.homeTransition = null; watchSavedFile(); // NEW: detach saved-content monitoring from a retired document.
            }); // NEW
            return state.homeTransition; // NEW
        }; // NEW
        ui.pickFile = () => showProjects(ui, { focus: 'open' }); // CHANGE: ordinary Open always reaches the library, including an empty library.
        const newAction = ui.actions.get('new'); if (newAction) newAction.funct = () => openRequested(ui, { create: true }).catch(error => ui.handleError(error)); // NEW: preserve New's existing label and keyboard binding.
        root.electron?.registerMsgListener?.('trellisEditorOpen', options => { // CHANGE
            if (options.invitation) queueInvitationReview(ui, state, options.invitation); // NEW
            else openRequested(ui, options).catch(error => ui.handleError(error)); // NEW
        }); // NEW
        root.electron?.registerMsgListener?.('trellisEditorBusy', () => showEditorBusy()); // NEW
        const home = ui.actions.addAction('trellisHome', () => ui.showSplash(true)); home.label = 'Trellis Home';
        const projects = ui.actions.addAction('trellisGardenProjects', () => showProjects(ui)); projects.label = 'Garden Projects'; // NEW
        if (root.trellisGardenJoin) { const join = ui.actions.addAction('trellisJoinGardenProject', () => showProjects(ui, { focus: 'join' })); join.label = 'Join a garden project'; } // NEW
        if (ui.menus?.get('file')) {
            const menu = ui.menus.get('file'), original = menu.funct;
            menu.funct = function(menuRoot, parent) { original.apply(this, arguments); ui.menus.addMenuItems(menuRoot, ['-', 'trellisHome'], parent); }; // CHANGE: retain Home while removing standalone-project conversion from the UI.
        }
        const offIdentity = root.trellisIdentity.onStatus(async value => { // CHANGE: identity invalidation switches snapshots without refreshing cached metadata.
            if (root.TrellisIdentityGate?.enabled()) { await root.TrellisIdentityGate.statusChanged(ui, value); if (!value.session) return; } // NEW: forced loss retires the editor before any library refresh.
            const previousIdentity = state.session?.identityId; // CHANGE: preserve the old owner before activating the new tab preferences.
            const changed = JSON.stringify(value.session) !== JSON.stringify(state.session); // NEW
            if (changed) ui.__trellisOpenOperation?.invalidate(); // CHANGE: obsolete identity work must release the card and never navigate.
            if (!value.session) state.persistenceWarning = null; // NEW: a new session must not inherit an old persistence notice.
            if (state.session && !value.session && root.Trellis?.users?.getCurrentUser()?.portableIdentityId === state.session.identityId) root.Trellis.users.clearSession(); // CHANGE: revoked access bypasses the voluntary author-change prompt.
            if (changed && !value.session) { state.mode = 'idle'; state.reminder = null; } // CHANGE
            if (projectLoginKey(state.session) !== projectLoginKey(value.session)) { activateProjectSnapshot(state, value.session); // CHANGE
                 cancelProjectImageDrafts(state); // CHANGE: forced identity changes never offer to save as the replacement identity.
                 state.accountPopover?.dispose(); state.reminder = null; state.persistenceWarning = null; // CHANGE: account callbacks and notices cannot cross login generations.
                 state.splashAccountPopover?.dispose(); // CHANGE: Home account operations belong to the same login generation.
                 state.confirmation?.invalidate(); state.mode = 'idle'; state.showIdentity = false; state.referenceKey = null; state.session = value.session; drawProjects(ui, state); } // CHANGE
            state.session = value.session; state.sessionVersion = (state.sessionVersion || 0) + 1; updateSplashStatuses(state); // CHANGE
            if (previousIdentity && previousIdentity !== value.session?.identityId) state.resetJoinGuide?.(); // NEW
            state.updateJoinIdentity?.(); refreshPendingJoins(ui, state); // NEW
            updateProjectSections(state); // NEW: identity changes reset temporary search folds before asynchronous refreshes.
            if (changed) state.libraryIdentityId = value.session?.identityId; // NEW
            if (changed && state.mode === 'idle' && state.panel?.isConnected) await renderIdentity(ui, state).catch(error => { state.projectsStatus.textContent = error.message; }); // CHANGE
            if (changed && state.projectsRoot?.isConnected) refreshProjects(ui, state, { reopen: true }); // CHANGE
        });
        root.addEventListener('trellisReferenceCityChanged', () => {
            resetDirectoryPaging(state);
            state.homeCityReadVisit = null;
            void renderReferenceCity(ui, state);
            if (state.projectsRoot?.isConnected && state.session && pagedDirectoryEnabled() && isDirectoryScope(state.projectScope)) {
                void refreshPagedProjects(ui, state, { reconcile: true });
            }
        });
        const offDirectory = root.trellisGardenCommunities?.onStatus?.(() => {
            resetDirectoryPaging(state);
            if (state.projectsRoot?.isConnected && state.session && pagedDirectoryEnabled() && isDirectoryScope(state.projectScope) &&
                !state.sectionLoads.all?.loading && !state.activeLibraryDetail && !state.projectsRoot.querySelector('.trellis-avatar-editor')) {
                void refreshPagedProjects(ui, state, { reconcile: true });
            }
        });
        const offSharing = root.trellisShare?.onStatus?.(() => { if (state.projectsRoot?.isConnected || [...state.splashStatuses].some(node => node.isConnected)) refreshPendingJoins(ui, state); }); // NEW: transport progress updates invitations without refreshing project snapshots.
        const offLock = root.trellisIdentity.onLocked(() => {
            cancelProjectImageDrafts(state); // CHANGE: identity revocation bypasses voluntary navigation prompts.
            if (root.TrellisIdentityGate?.enabled()) { root.TrellisIdentityGate.statusChanged(ui, { session: null }).catch(error => ui.handleError(error)); return; } // NEW
            state.accountPopover?.dispose(); // CHANGE: retire account operations before the library is replaced.
            state.splashAccountPopover?.dispose(); // CHANGE: logout retires the Home account surface too.
            state.confirmation?.invalidate(); // CHANGE: retire the prompt before closing its underlying library.
            const wasProjects = !!state.projectsRoot?.isConnected; // NEW
            activateProjectSnapshot(state, null); state.reminder = null; state.persistenceWarning = null; state.session = null; state.mode = 'idle'; updateSplashStatuses(state); // CHANGE
            if (root.Trellis?.users) root.Trellis.users.clearSession();
            if (wasProjects) ui.hideDialog(); // NEW
            Promise.resolve(ui.fileLoaded(null)).then(() => wasProjects ? showProjects(ui) : ui.showSplash(true)).catch(error => ui.handleError(error)); // CHANGE
        });
        (ui.destroyFunctions ||= []).push(() => { offIdentity?.(); offLock?.(); offSharing?.(); offDirectory?.(); resetDirectoryPaging(state); });
        // Transport status remains independent of display snapshots. // CHANGE
        root.trellisGardenLibrary.onNaming?.(async message => { // NEW
            const release = () => { const held = state.namingMove; if (!held) return; held.file.__trellisNamingMove = null; held.resolve(); state.namingMove = null; }; // NEW
            if (message.phase === 'cancel') { release(); return {}; } // NEW
            const file = ui.getCurrentFile(), canonical = value => String(value || '').replace(/\\/g, '/').toLowerCase(); // NEW
            const metadata = ui.editor?.graph?.getModel?.().getCell?.('1')?.value; // NEW
            const diagramId = metadata?.getAttribute?.('trellis_users_diagram_id') || metadata?.getAttribute?.('trellis_history_id'); // NEW
            const previousHandle = diagramId === message.diagramId && (message.previousPaths || []).some(previous => canonical(previous) === canonical(file?.fileObject?.path)); // NEW
            if (!file?.fileObject || canonical(file.fileObject.path) !== canonical(message.oldPath) && !previousHandle) throw new Error('The open project changed before its filename could update.'); // CHANGE: retry missed commit notifications using both the historic path and stable document identity.
            if (message.phase === 'prepare') { // NEW
                if (state.retirement || root.__trellisClosing || file.savingFile || file.__trellisCollaborativeSaving) throw new Error('Filename update pending: wait for this project to finish saving.'); // NEW
                if (state.namingMove) throw new Error('Another filename update is in progress.'); // NEW
                const held = state.namingMove = { file, preferenceOwner:root.TrellisPreferences.global().bucket('native-paths',[],{global:true}) }; file.__trellisNamingMove = new Promise(resolve => { held.resolve = resolve; }); // NEW
                return {}; // NEW
            } // NEW
            if (message.phase !== 'commit' || state.namingMove?.file !== file) throw new Error('The filename update was not prepared.'); // NEW
            try { // NEW
                const preferenceOwner=state.namingMove.preferenceOwner; preferenceOwner.assertOwner(); // NEW
                const oldPath = file.fileObject.path, recent = ui.getRecent?.(); // NEW
                file.fileObject.path = message.path; file.fileObject.name = message.filename; file.title = message.filename; file.__trellisDisplayName = message.displayName; // NEW
                if (Array.isArray(recent)) root.localStorage.setItem(root.TrellisPreferences.pathKey('.recent',preferenceOwner.owner), JSON.stringify(recent.filter(entry => entry.id !== oldPath || entry.mode != null))); // NEW
                file.stat = await request({ action: 'fileStat', file: message.path }); // NEW
                await ui.watchFile?.(file); preferenceOwner.assertOwner(); file.addToRecent?.(); file.descriptorChanged?.(); // CHANGE // NEW
                root.dispatchEvent(new root.CustomEvent('trellisProjectNamed', { detail: message })); // NEW
                return {}; // NEW
            } finally { release(); } // NEW
        }); // NEW
        root.trellisGardenLibrary.onRetiring?.(async message => { // NEW
            const release = () => { // NEW
                const preparation = state.retirement; if (!preparation) return; // NEW
                preparation.model?.removeListener(preparation.changed); ui.editor?.graph?.setEnabled?.(preparation.enabled); root.__trellisClosing = preparation.closing; state.retirement = null; // NEW
            }; // NEW
            if (message.phase === 'cancel') { release(); return {}; } // NEW
            const file = ui.getCurrentFile(), filename = file?.fileObject?.path; // NEW
            const canonical = value => String(value || '').replace(/\\/g, '/').toLowerCase(); // NEW
            if (!filename || canonical(filename) !== canonical(message.path)) return {}; // NEW
            if (message.phase === 'prepare') { // NEW
                if (file.savingFile || file.__trellisNamingMove) throw new Error('Wait for this project to finish saving or renaming before deleting or leaving.'); // CHANGE // NEW
                release(); const graph = ui.editor?.graph, model = graph?.getModel(); // NEW
                const preparation = state.retirement = { file, model, dirty: false, enabled: graph?.isEnabled?.() ?? true, closing: root.__trellisClosing }; // NEW
                preparation.changed = () => { preparation.dirty = true; }; model?.addListener('change', preparation.changed); // NEW
                root.__trellisClosing = true; graph?.setEnabled?.(false); // NEW
                return {}; // CHANGE: retiring a garden never transfers unfinished diagram content for recovery.
            } // NEW
            if (message.phase === 'commit') { // NEW
                if (!state.retirement || state.retirement.file !== file || state.retirement.dirty || file.savingFile) throw new Error('The project changed during retirement. Its files were preserved; try again.'); // NEW
                await ui.fileLoaded(null, !!state.confirmation?.busy); release(); return {}; // CHANGE: an active lifecycle prompt keeps its library instead of opening a splash above it.
            } // NEW
            throw new Error('Unsupported project retirement phase.'); // NEW
        }); // NEW
        /** Observe completed saves without changing file save implementations or summarizing drafts. */ // NEW
        function watchSavedFile() { // NEW
            const file = ui.getCurrentFile(); if (file === state.savedFile) return; // NEW
            if (!state.confirmation?.busy) state.confirmation?.invalidate(); // CHANGE: a changed editor invalidates an unsubmitted confirmation.
            state.savedFile = file; // CHANGE: saved-content notifications do not invalidate display snapshots.
            if (file?.fileObject) root.trellisGardenLibrary.list().then(result => { const project = result.gardens.find(project => project.path === file.fileObject.path); if (project?.displayName && ui.getCurrentFile() === file) { file.__trellisDisplayName = project.displayName; file.descriptorChanged?.(); } }).catch(() => {}); // NEW: restore display text when reopening an already-named file.
        } // NEW
        ui.editor?.addListener?.('fileLoaded', watchSavedFile); watchSavedFile(); // NEW
        root.TrellisIdentityGate?.install(ui); // NEW: wrap Home and startup recovery after the existing lifecycle hooks.
        return state;
    }
    /** Save through the current file's hooks, then use normal lifecycle cleanup without opening a second splash. */ // NEW
    async function returnHome(ui, state, showSplash) { // NEW
        const file = ui.getCurrentFile(), graph = ui.editor?.graph; // NEW
        const busy = () => file.savingFile || file.__trellisCollaborativeSaving || file.__trellisNamingMove || state.namingMove || state.retirement || root.__trellisClosing; // NEW
        try { // NEW
            if (busy()) throw new Error('Wait for saving, renaming, or project retirement to finish, then try Home again.'); // NEW
            if (graph?.isEditing()) graph.stopEditing(); // NEW: commit the active label before determining whether a save is needed.
            await graph?.__trellisReferences?.flushDrafts(); // NEW
            if (ui.getCurrentFile() !== file) return; // NEW: reference persistence may outlive this document.
            if (busy()) throw new Error('Wait for saving, renaming, or project retirement to finish, then try Home again.'); // NEW
            if (file.isModified()) { // NEW: unchanged files, including untouched blanks, need no write or location prompt.
                const saved = await new Promise((resolve, reject) => { // NEW
                    file.save(false, () => resolve(true), // NEW
                        error => reject(error || new Error('The diagram could not be saved. Resolve any save conflict and try Home again.')), // NEW
                        null, null, () => resolve(false)); // NEW
                }); // NEW
                if (!saved) return; // NEW: native save cancellation is quiet and leaves the recovery draft intact.
            } // NEW
            if (ui.getCurrentFile() !== file) return; // NEW: a late save must never close a replacement document.
            if (graph?.isEditing()) graph.stopEditing(); // NEW: edits begun while saving must also be accounted for.
            if (file.isModified() || busy()) throw new Error('The diagram changed or another operation started while returning Home. Try Home again.'); // NEW
            await ui.fileLoaded(null, true); // NEW: close all pages, watchers, and undo history through the existing lifecycle.
            if (!ui.getCurrentFile()) showSplash(); // NEW
        } catch (error) { ui.handleError(error); } // NEW: failed saves preserve the open document and allow another attempt.
    } // NEW
    /** Import proves diagram access before saving linkage and relocating the file. */
    async function importCurrent(ui) { // CHANGE
        const users = root.Trellis?.users, file = ui.getCurrentFile(), session = await root.trellisIdentity.getSession(); // CHANGE
        if (!session || !users || !file?.fileObject?.path) throw new Error('Log in to your Trellis identity and open the diagram before adding it to Garden library.'); // CHANGE
        await users.whenLoginRestored?.(); // CHANGE: imported managed files may still be resolving their accepted member.
        const ready = await root.trellisIdentity.getSession(); // CHANGE
        if (ui.getCurrentFile() !== file || ready?.identityId !== session.identityId || ready.generation !== session.generation) throw new Error('The identity or diagram changed before import.'); // CHANGE
        const member = users.isEnabled() ? users.getCurrentUser() : null; // CHANGE
        if (users.isEnabled() && (!member || member.portableIdentityId !== session.identityId)) throw new Error('This identity does not have active project membership. Join through an approved invitation.'); // CHANGE
        const projectProfile = !member && root.TrellisProfileUI ? await root.TrellisProfileUI.current() : undefined; if (projectProfile === null) return; // NEW
        await new Promise((resolve, reject) => file.save(false, resolve, reject)); // CHANGE
        const active = await root.trellisIdentity.getSession(); // CHANGE
        if (ui.getCurrentFile() !== file || active?.identityId !== session.identityId || active.generation !== session.generation) throw new Error('The identity or diagram changed before import.'); // CHANGE
        const result = await root.trellisGardenLibrary.importCurrent({ path: file.fileObject.path, ...(member ? { diagramId: users.getDiagramKey(), userId: member.id } : {}), ...(projectProfile === undefined ? {} : { projectProfile }) }); // CHANGE
        if (result.path !== file.fileObject.path) await openPath(ui, result.path); // CHANGE
        ui.showSplash(true); // CHANGE
    } // CHANGE
    async function importGarden(ui) {
        const paths = await request({ action: 'showOpenDialog', properties: ['openFile'], filters: [{ name: 'Garden diagram', extensions: ['drawio'] }] });
        if (!paths?.length || !await openPath(ui, paths[0], { resumeStarter: true })) return; // CHANGE
        // Plugin loading and portable-session restoration can finish after fileLoaded.
        for (let i = 0; i < 40 && !root.Trellis?.users; i++) await new Promise(resolve => setTimeout(resolve, 100));
        await importCurrent(ui);
    }
    /** Wait for a selected download without replacing the editor until a local file exists. */ // NEW
    async function downloadAndOpen(ui, diagramId, state) { // CHANGE
        const browser = state.projectsRoot, identityId = state.session?.identityId; // CHANGE
        return openPath(ui, null, { download: diagramId, diagramId, isActive: () => browser.isConnected && identityId === state.session?.identityId }); // CHANGE
    } // CHANGE
    /** Load identity-local folds and apply search overrides without changing saved preferences. */ // NEW
    function updateProjectSections(state) { // NEW
        const scope = state.session?.identityId ? 'identity:' + state.session.identityId : 'signed-out'; // NEW
        if (!state.projectFoldPreferences.has(scope)) { // NEW
            let saved; // NEW
            try { saved = JSON.parse(root.localStorage.getItem(PROJECT_FOLD_STORAGE_PREFIX + scope)); } catch (_) { /* NEW: corrupt or inaccessible storage defaults to expanded. */ } // NEW
            state.projectFoldPreferences.set(scope, { details: saved?.details && typeof saved.details === 'object' ? saved.details : {} }); // CHANGE
        } // NEW
        const searching = !!state.search; // NEW
        if (scope !== state.projectFoldScope || searching !== state.projectFoldSearching) { // NEW
            state.projectSearchFolds = searching ? { details: {} } : null; // CHANGE
            state.projectFoldScope = scope; state.projectFoldSearching = searching; // NEW
        } // NEW
    } // CHANGE: category tabs replace the old top-level folds.
    /** Persist deliberate folds; search overrides remain temporary. */ // NEW
    function foldedGroup(state, key, title, defaultOpen = false) { // NEW
        const group = element('details', null, 'trellis-project-group'), summary = element('summary', title); // NEW
        group.setAttribute('data-project-details', key); summary.setAttribute('data-project-focus', key); group.append(summary); // NEW
        const folds = state.projectSearchFolds || state.projectFoldPreferences.get(state.projectFoldScope); // NEW
        group.open = typeof folds.details[key] === 'boolean' ? folds.details[key] : !!state.search || defaultOpen; // CHANGE
        summary.addEventListener('click', event => { // NEW
            event.preventDefault(); group.open = !group.open; // NEW
            const current = state.projectSearchFolds || state.projectFoldPreferences.get(state.projectFoldScope); current.details[key] = group.open; // NEW
            if (!state.projectSearchFolds) try { root.localStorage.setItem(PROJECT_FOLD_STORAGE_PREFIX + state.projectFoldScope, JSON.stringify(current)); } catch (_) { /* NEW: retain in-memory choices. */ } // NEW
        }); // NEW
        return group; // NEW
    } // NEW
    /** Host dialogs consume events, so outside dismissal and Escape run in capture. */ // NEW
    function installProjectPopovers(panel) { // NEW
        const selector = 'details[data-project-popover][open]', eventDocument = panel.ownerDocument; // CHANGE: teardown can run after a hosting window has begun closing.
        const actions = root.TrellisPopup && panel.matches('.trellis-projects-root') ? installProjectActionPopups(panel) : null; // NEW
        function close(popover) { popover.open = false; const menu = !actions?.managed(popover) && popover.querySelector(':scope > [popover]'); if (menu?.hidePopover && menu.matches(':popover-open')) menu.hidePopover(); popover.__trellisDismiss?.(); } // CHANGE: retain legacy disclosure cleanup outside the migrated Actions menus.
        function outside(event) { for (const popover of panel.querySelectorAll(selector)) if (!actions?.visible(popover) && !popover.contains(event.target) && !root.Trellis?.quickstart?.getCompanion?.(popover)?.contains(event.target)) close(popover); } // CHANGE: the active Actions controller owns its dismissal.
        function escape(event) { // NEW
            if (event.key !== 'Escape' || !panel.contains(eventDocument.activeElement)) return; // CHANGE
            const opened = [...panel.querySelectorAll(selector)].at(-1); // NEW
            if (actions?.visible(opened)) return; // NEW: shared popup handling consumes the innermost Escape.
            if (opened) { event.preventDefault(); event.stopImmediatePropagation(); close(opened); opened.querySelector('summary').focus({ preventScroll: true }); } // CHANGE
        } // NEW
        function toggled(event) { // CHANGE
            const details = event.target; // CHANGE
            if (details.matches?.(selector)) for (const other of panel.querySelectorAll(selector)) if (other !== details && !other.contains(details) && !details.contains(other)) close(other); // CHANGE: nested city pickers retain their account owner.
            if (details.matches?.('details[data-library-actions]')) { if (details.open) actions?.open(details); else actions?.close(details); } // NEW
        } // CHANGE
        eventDocument.addEventListener('pointerdown', outside, true); eventDocument.addEventListener('click', outside, true); eventDocument.addEventListener('focusin', outside, true); eventDocument.addEventListener('keydown', escape, true); panel.addEventListener('toggle', toggled, true); // CHANGE
        return () => { eventDocument.removeEventListener('pointerdown', outside, true); eventDocument.removeEventListener('click', outside, true); eventDocument.removeEventListener('focusin', outside, true); eventDocument.removeEventListener('keydown', escape, true); panel.removeEventListener('toggle', toggled, true); actions?.dispose(); }; // CHANGE
    } // NEW
    /** Own row-menu presentation independently of cached rows and their domain commands. */ // NEW
    function installProjectActionPopups(panel) { // NEW
        const entries = new Map(), doc = panel.ownerDocument; let disposed = false; // NEW
        function boundary() { // NEW
            const content = panel.querySelector('.trellis-library-content')?.getBoundingClientRect(), footer = panel.querySelector('.trellis-library-footer')?.getBoundingClientRect(); if (!content) return; // NEW
            const bottom = Math.min(content.bottom, footer?.top ?? content.bottom); // NEW
            return { left: content.left, top: content.top, right: content.right, bottom, width: content.width, height: Math.max(0, bottom - content.top) }; // NEW: the shared helper applies the gutter once.
        } // NEW
        function close(details, reason) { // NEW
            const entry = entries.get(details); entry?.popup.hide(); if (entry) entry.menu.style.visibility = entry.visibility; details.open = false; // NEW
            if (reason === 'escape' && details.isConnected) details.querySelector('summary')?.focus({ preventScroll: true }); // NEW
        } // NEW
        function retire(details) { // NEW
            const entry = entries.get(details); if (!entry) return; close(details); entries.delete(details); entry.popup.dispose(); entry.summary.removeEventListener('click', entry.triggerClick); // NEW
            if (details.__trellisDismiss === entry.dismiss) delete details.__trellisDismiss; if (details.__trellisActionsDispose === entry.retire) delete details.__trellisActionsDispose; // NEW
        } // NEW
        function prepare(details) { // NEW
            if (disposed) return; if (entries.has(details)) return entries.get(details); // NEW
            const menu = details.querySelector(':scope > .trellis-project-menu-items'), summary = details.querySelector('summary'); if (!menu || !summary) return; // NEW
            menu.hidden = true; Object.assign(menu.style, { display: 'none', width: '240px', minWidth: '0', maxWidth: '', maxHeight: '' }); // NEW: reset stale constraints when a cached row receives a fresh controller.
            const popup = root.TrellisPopup.create({ element: menu, owner: details, anchor: summary, boundary, placement: 'bottom-end', requestClose(reason) { close(details, reason); if (reason === 'owner-lost') retire(details); } }); // NEW
            const entry = { menu, summary, popup, visibility: menu.style.visibility, dismiss: () => close(details), retire: () => retire(details), triggerClick() { if (details.open) popup.hide(); } }; entries.set(details, entry); // NEW: hide before the summary's native closing default without toggling it twice.
            details.__trellisDismiss = entry.dismiss; details.__trellisActionsDispose = entry.retire; summary.addEventListener('click', entry.triggerClick); return entry; // NEW
        } // NEW
        /** Native disclosure delivery may be delayed; reveal only after synchronous placement. */ // NEW
        function open(details) { // NEW
            const entry = prepare(details); if (!entry) return; entry.menu.style.visibility = 'hidden'; // NEW
            if (entry.popup.open() !== false && details.open && !entry.menu.hidden) entry.menu.style.visibility = entry.visibility; else close(details); // NEW
        } // NEW
        function activate(event) { // NEW
            if (!root.Trellis?.quickstart?.getCompanion?.(panel)?.contains(event.target)) for (const [details, entry] of entries) if (!entry.menu.hidden && !details.contains(event.target)) close(details); // NEW: keyboard/programmatic clicks can arrive without a preceding pointer gesture.
            const button = event.target.closest?.('button'), details = button?.closest('details[data-library-actions]'); if (button && !button.disabled && entries.has(details)) close(details); // NEW: close before parent guards or the selected command can open a dialog.
        } // NEW
        const observer = new root.MutationObserver(() => { for (const details of entries.keys()) if (!details.isConnected || !panel.contains(details)) retire(details); }); observer.observe(panel, { childList: true, subtree: true }); // NEW: synchronous detach/reinsert keeps a cached row's controller.
        doc.addEventListener('click', activate, true); // NEW
        const api = { prepare, open, close, managed: details => entries.has(details), visible: details => !!entries.get(details) && !entries.get(details).menu.hidden, reposition() { for (const [details, entry] of entries) if (details.open && !entry.menu.hidden) entry.popup.reposition(); }, clear() { for (const details of [...entries.keys()]) retire(details); }, dispose() { disposed = true; observer.disconnect(); doc.removeEventListener('click', activate, true); api.clear(); if (panel.__trellisProjectActionPopups === api) delete panel.__trellisProjectActionPopups; } }; // NEW
        panel.__trellisProjectActionPopups = api; return api; // NEW
    } // NEW
    /** Only portable-identity tokens can establish distinct people across gardens. */ // NEW
    function peopleText(projects, aggregate = false, includeOnline = true) { // NEW
        projects = projects.filter(project => !project.accessNotice); // NEW: retained removals contribute no current membership or presence.
        const keys = new Set(), onlineKeys = new Set(); let membersComplete = true, presenceComplete = true; // NEW
        for (const project of projects) { // NEW
            for (const key of project.people?.memberKeys || []) keys.add(key); for (const key of project.people?.onlineMemberKeys || []) onlineKeys.add(key); // NEW
            membersComplete = membersComplete && project.people?.membershipComplete === true; presenceComplete = presenceComplete && project.people?.presenceComplete === true; // NEW
        } // NEW
        const single = projects.length === 1 ? projects[0] : null, people = single?.people; // CHANGE: one project's verified total needs no cross-project identity mapping.
        const total = single ? people?.userCount ?? single.userCount : membersComplete ? keys.size : null, online = single ? people?.onlineCount : onlineKeys.size; // NEW
        const complete = single ? people?.presenceComplete : presenceComplete && membersComplete; // NEW
        const onlineText = complete ? (online ?? 0) + ' online' : online > 0 ? 'at least ' + online + ' online' : 'online unknown'; // NEW
        const totalText = total != null ? total + (total === 1 ? ' user' : ' users') : keys.size ? 'at least ' + keys.size + (keys.size === 1 ? ' user' : ' users') + ' (total unknown)' : 'users unknown'; // CHANGE
        return includeOnline ? onlineText + ' / ' + totalText : totalText; // CHANGE: discovery never claims current presence. // NEW
    } // NEW
    /** Totals cover all visible gardens; presence explicitly covers accessible gardens only. */ // NEW
    function communityPeopleText(gardens) { // NEW
        gardens = gardens.filter(garden => !garden.accessNotice && !garden.project?.accessNotice); // NEW
        const projects = gardens.map(garden => garden.project || garden), accessible = gardens.filter(garden => garden.joined).map(garden => garden.project || garden); // NEW
        return peopleText(projects, true, false) + (accessible.length ? ' · ' + peopleText(accessible, true).split(' / ')[0] + ' in accessible gardens' : ''); // NEW
    } // NEW
    function entityCount(shown, total, noun) { return (shown === total ? shown : shown + ' of ' + total) + ' ' + (shown === total && total === 1 ? { projects: 'project', communities: 'community', diagrams: 'diagram' }[noun] || noun : noun); } // CHANGE
    function sectionCount(state, kind, shown, total, noun, projects) { state.projectSectionCounts[kind].textContent = entityCount(shown, total, noun) + (projects ? ' · ' + (kind === 'communities' ? communityPeopleText(projects) : peopleText(projects, true)) + removedCount(projects) : ''); } // CHANGE
    function removedCount(rows) { const count = rows.filter(row => row.accessNotice || row.project?.accessNotice).length; return count ? ' · ' + count + ' access removed' : ''; } // NEW
    /** Public coordinates only; unresolved destinations remain visible with unknown distance. */
    function cityDistance(origin, city) { // CHANGE
        if (!origin || !city || ![origin.latitude, origin.longitude, city.latitude, city.longitude].every(Number.isFinite)) return null; // CHANGE
        const radians = degrees => degrees * Math.PI / 180, a = Math.sin(radians(city.latitude - origin.latitude) / 2) ** 2 + Math.cos(radians(origin.latitude)) * Math.cos(radians(city.latitude)) * Math.sin(radians(city.longitude - origin.longitude) / 2) ** 2; // CHANGE
        return 6371.0088 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, a)))); // CHANGE
    } // CHANGE
    function projectCity(project) { return (project.project || project).moduleCities?.[0] || null; } // CHANGE
    function cityLabel(city) { return city ? [city.name, city.region, city.country].filter(Boolean).join(', ') : 'Location unavailable'; } // CHANGE
    /** Show complete place names and an unbroken distance measured from the identity's home city. */ // NEW
    function projectLocation(state, project) { // NEW
        const location = element('span', null, 'trellis-project-location trellis-home-muted'), distance = cityDistance(state.referenceCity, projectCity(project)) ?? project.distanceKm; // NEW
        location.append(element('span', cityLabel(projectCity(project)))); // NEW
        if (Number.isFinite(distance) && distance >= 0) { const line = element('span', null, 'trellis-project-distance'); line.append(element('span', distance < 1 ? '<1 km' : '~' + Math.round(distance) + ' km', 'trellis-project-distance-value'), document.createTextNode(' from your home city')); location.append(line); } // NEW
        return location; // NEW
    } // NEW
    /** Navigation preferences contain presentation only; each community retains its own query and scroll. */ // CHANGE
    const projectAccess = root.TrellisProjectAccess;
    const directoryKey = identity => 'trellis.gardenProjects.browse.v1.' + identity;
    function directoryChoices(state) {
        const identity = state.session?.identityId;
        if (!state.browseChoices || state.browseChoices.identity !== identity) {
            let value;
            try { if (identity) value = JSON.parse(root.localStorage.getItem(directoryKey(identity))); } catch (_) {}
            state.browseChoices = { identity,
                accessFilter: projectAccess && typeof value?.accessFilter === 'string' && Object.hasOwn(projectAccess.filters, value.accessFilter) ? value.accessFilter : 'all',
                sort: projectAccess && typeof value?.sort === 'string' && Object.hasOwn(projectAccess.sorts, value.sort) ? value.sort : 'access' };
        }
        const { accessFilter, sort } = state.browseChoices;
        return { accessFilter, sort, reveal: !!state.revealMatches && !!state.search?.trim() };
    }
    function installBrowseChoices(ui, state, toolbar) {
        if (!projectAccess) return;
        const filter = projectAccess.select('Filter by project access', projectAccess.filters);
        const sort = projectAccess.select('Sort garden projects', projectAccess.sorts);
        function change(expand) {
            const identity = state.session?.identityId, accessFilter = filter.value, order = sort.value;
            requestProjectImageNavigation(ui, state, () => {
                if (!identity || identity !== state.session?.identityId) return;
                state.revealMatches = expand;
                state.browseChoices = { identity, accessFilter, sort: order };
                try { root.localStorage.setItem(directoryKey(identity), JSON.stringify({ accessFilter, sort: order })); } catch (_) {}
                state.renderedRows = {};
                state.projectsBody.scrollTop = 0;
                root.clearTimeout(state.directorySearchTimer);
                resetDirectoryPaging(state);
                if (pagedDirectoryEnabled()) void refreshPagedProjects(ui, state);
                else drawProjects(ui, state);
            });
        }
        const offer = button('', () => change(!state.revealMatches), 'neutral');
        offer.classList.add('trellis-other-matches');
        offer.setAttribute('aria-live', 'polite');
        filter.addEventListener('change', () => change(false));
        sort.addEventListener('change', () => change(!!state.revealMatches));
        state.browseControls = { filter, sort, offer };
        toolbar.append(filter, sort, offer);
    }
    function updateBrowseChoices(state, extra = 0) {
        if (!state.browseControls) return;
        const { filter, sort, offer } = state.browseControls, choices = directoryChoices(state);
        const hidden = !state.session || !isDirectoryScope(state.projectScope) || state.projectScope === 'communities';
        filter.hidden = sort.hidden = hidden;
        filter.value = choices.accessFilter;
        sort.value = choices.sort;
        offer.hidden = hidden || !extra || !state.search.trim();
        offer.textContent = offer.hidden ? '' : choices.reveal ? 'Return to ' + projectAccess.filters[filter.value] :
            'Show ' + extra + (extra === 1 ? ' other match' : ' other matches');
    }
    function filteredProjects(state, rows, query, active) {
        const { accessFilter, reveal } = directoryChoices(state);
        const hits = rows.filter(project => !query || [project.name, project.description, project.gardenDescription,
            project.communityName, ...(project.moduleCities || []).map(cityLabel)].filter(Boolean).join(' ').normalize('NFKC').toLowerCase().includes(query.normalize('NFKC')));
        const visible = projectAccess ? hits.filter(row => projectAccess.matches(row, accessFilter)) : hits;
        if (active) updateBrowseChoices(state, hits.length - visible.length);
        return active && reveal ? hits : visible;
    }
    function accessCell(project, status) {
        const cell = element('span', null, 'trellis-project-availability trellis-home-muted');
        const label = project?.projectOwnership === 1 || project?.accessRole ? projectAccess?.label(project) : '';
        if (label) {
            cell.append(element('strong', label, 'trellis-project-role'));
            const time = projectAccess.verified(root.navigator?.onLine === false ? { ...project, roleStale: true } : project);
            if (time) cell.append(element('small', time));
        }
        if (status && (!label || project.joined !== false)) cell.append(element('span', status));
        return cell;
    }
    function libraryNavigation(state, session = state.session) { // CHANGE
        state.libraryNavigation ||= new Map(); const scope = session?.identityId || 'signed-out'; // CHANGE
        if (!state.libraryNavigation.has(scope)) { // CHANGE
            let active; try { active = root.localStorage.getItem('trellis.gardenProjects.navigation.v2.' + scope) || root.localStorage.getItem('trellis.gardenProjects.tab.v1.' + scope); } catch (_) {} // CHANGE
            if (!['all', 'private', 'shared', 'local'].includes(active) && !(root.trellisGardenCommunities && active?.startsWith('community:'))) active = 'all'; // CHANGE
            state.libraryNavigation.set(scope, { active, tabs: Object.fromEntries(['all', 'communities', 'shared', 'private', 'local', 'requests', 'trash'].map(key => [key, { query: '', scroll: 0 }])) }); // CHANGE
        } // CHANGE
        return state.libraryNavigation.get(scope); // CHANGE
    } // CHANGE
    /** Switch presentation on the mounted nodes; forms, focus, popovers and backend reads stay intact. */ // NEW
    function updateProjectLayout(state, requested) { // NEW
        if (requested && requested !== state.projectsRoot.dataset.projectLayout) state.projectImageRequest = (state.projectImageRequest || 0) + 1; // CHANGE: leaving and returning cannot revive an obsolete image read.
        const scope = state.session?.identityId || 'signed-out'; state.projectLayouts ||= new Map(); let layout = requested || state.projectLayouts.get(scope); // CHANGE: blocked storage still retains the chosen view for this session.
        if (!layout) { try { layout = root.localStorage.getItem(PROJECT_LAYOUT_STORAGE_PREFIX + scope); } catch (_) {} } // NEW
        layout = layout === 'cards' ? 'cards' : 'list'; state.projectsRoot.dataset.projectLayout = layout; // CHANGE: preserve saved Cards choices; missing or invalid preferences start with compact List.
        state.projectLayouts.set(scope, layout); if (state.layoutControls?.length) state.layoutControls[0].parentElement.hidden = ['trash', 'requests', 'local'].includes(state.projectTab) || !!state.activeLibraryDetail; // CHANGE
        if (requested) { try { root.localStorage.setItem(PROJECT_LAYOUT_STORAGE_PREFIX + scope, layout); } catch (_) {} } // NEW
        for (const control of state.layoutControls || []) { const active = control.dataset.projectLayout === layout; control.setAttribute('aria-pressed', String(active)); root.Trellis?.ui?.applyButtonStyle?.(control, 'mode', { compact: true, active }); } // NEW
        state.projectsRoot.__trellisProjectActionPopups?.reposition(); // NEW: CSS-only Cards/List changes can move an unchanged trigger box.
    } // NEW
    /** Retire image work when its identity or library host is no longer usable. */ // CHANGE
    function cancelProjectImageDrafts(state) { // CHANGE
        state.projectImageRequest = (state.projectImageRequest || 0) + 1; // CHANGE
        for (const control of state.projectsRoot?.querySelectorAll('.trellis-project-image-host .trellis-avatar-control') || []) if (control.trellisAvatarEdit) root.TrellisSplashEnhancements.finishAvatarEditing(control, false); // CHANGE
    } // CHANGE
    /** Resolve unfinished project crops before user navigation; only the chosen action is resumed. */ // CHANGE
    function requestProjectImageNavigation(ui, state, action, focusKey) { // CHANGE
        const control = [...state.projectsRoot?.querySelectorAll('.trellis-project-image-host .trellis-avatar-control') || []].find(control => control.trellisAvatarEdit); // CHANGE
        if (!control?.trellisAvatarEdit) return action(); // CHANGE
        if (state.confirmation || control.trellisAvatarEdit.saving) return false; // CHANGE: a pending save or existing prompt already owns this transition.
        const library = state.projectsRoot, login = projectLoginKey(state.session), draft = control.trellisAvatarEdit; // CHANGE
        const prompt = projectConfirmation(ui, state, 'Save image changes?', focusKey); // CHANGE: resumed row actions retain their trigger rather than restoring focus to the image.
        prompt.imageControl = control; // CHANGE: permission-driven row removal invalidates its prompt too.
        prompt.description.textContent = 'Save your image crop or discard it before continuing.'; // CHANGE
        function resume() { if (library.isConnected && state.projectsRoot === library && login === projectLoginKey(state.session)) action(); } // CHANGE
        const save = button('Save', async () => { // CHANGE
            if (!prompt.isActive() || prompt.busy) return; prompt.setBusy(true); // CHANGE
            const saved = await root.TrellisSplashEnhancements.saveAvatarDraft(control); // CHANGE
            if (!prompt.isActive()) return; prompt.setBusy(false); // CHANGE
            if (!saved) { showFeedback(prompt.error, control.trellisAvatarError?.textContent || 'Wait for the image to load, then retry saving or discard the crop.', 'error'); return; } // CHANGE
            prompt.close(); resume(); // CHANGE
        }, 'add'); // CHANGE
        const discard = button('Discard', () => { // CHANGE
            if (!prompt.isActive() || prompt.busy || control.trellisAvatarEdit !== draft) return; // CHANGE
            root.TrellisSplashEnhancements.finishAvatarEditing(control, false); prompt.close(); resume(); // CHANGE
        }, 'danger'); // CHANGE
        prompt.controls.prepend(save, discard); return false; // CHANGE
    } // CHANGE
    /** Capture navigation controls while leaving crop gestures, shape selection and form typing local. */ // CHANGE
    function installProjectImageNavigation(ui, state, panel) { // CHANGE
        panel.addEventListener('change', event => { // CHANGE
            const garden = event.target; // CHANGE
            if (!garden.matches('select[aria-label="Garden project"]') || garden.value === '__new' || ![...panel.querySelectorAll('.trellis-project-image-field .trellis-avatar-control')].some(control => control.trellisAvatarEdit)) return; // CHANGE
            const requested = garden.value; garden.value = '__new'; event.stopImmediatePropagation(); // CHANGE
            requestProjectImageNavigation(ui, state, () => { if (garden.isConnected) { garden.value = requested; garden.dispatchEvent(new root.Event('change', { bubbles: true })); } }); // CHANGE: choosing an existing garden cannot hide an unfinished creation crop.
        }, true); // CHANGE
        panel.addEventListener('click', event => { // CHANGE
            const control = [...panel.querySelectorAll('.trellis-project-image-host .trellis-avatar-control')].find(control => control.trellisAvatarEdit); // CHANGE
            const target = event.target.closest('button,summary,a'); // CHANGE
            if (target?.getAttribute('aria-label')?.startsWith('Reload ')) return; // CHANGE: refreshes retain eligible crops and can retire revoked permissions.
            if (target?.dataset.projectLayout === panel.dataset.projectLayout || target?.dataset.libraryTab === state.projectScope) return; // CHANGE: selecting the current view does not interrupt a crop.
            if (!control || !target || control.parentNode.contains(target) || control.trellisAvatarEdit.panel.contains(target)) return; // CHANGE
            event.preventDefault(); event.stopImmediatePropagation(); // CHANGE
            const focusKey = target.getAttribute('data-project-focus'); // CHANGE
            requestProjectImageNavigation(ui, state, () => { const next = target.isConnected ? target : [...panel.querySelectorAll('[data-project-focus]')].find(node => node.getAttribute('data-project-focus') === focusKey && !node.closest('[hidden]')); if (next && !next.disabled && !next.closest('[hidden]')) next.click(); }, focusKey); // CHANGE
        }, true); // CHANGE
    } // CHANGE
    /** Public proof records contain references; only the authorized native broker can supply display bytes. */ // NEW
    async function loadProjectPhoto(photo, project, slot, active, display, unavailable) {
        if (photo.dataUrl) { display(photo.dataUrl); return; }
        if (photo.version !== '2' || !project.communityId || !root.trellisGardenCommunities?.image) { unavailable(); return; }
        await Promise.resolve(); // Wait for the row to be mounted.
        if (!active()) return;
        try {
            const result = await root.trellisGardenCommunities.image({ communityId: project.communityId, diagramId: project.diagramId, slot, ref: photo.ref });
            if (!active()) return;
            if (result.pending || !result.dataUrl) unavailable();
            else display(result.dataUrl);
        } catch { if (active()) unavailable(); }
    } // NEW
    /** Render both compositions on stable hosts; layout switches only change their visibility. */ // NEW
    function decorateProjectRow(row, project, readable = true, ui, state, editing = false, journalManager = false) { // CHANGE
        row.classList.add('trellis-library-project'); // CHANGE
        const slot = element('div', null, 'trellis-project-preview'); row.prepend(slot); // CHANGE
        const canEdit = editing && readable && project.available && !project.departing && !project.accessNotice && (project.canEditImages ?? project.canRename) && root.TrellisSplashEnhancements && root.trellisGardenLibrary.projectImages;
        const canViewJournal = !journalManager && root.trellisJournal && root.TrellisJournal && project.diagramId && !project.accessNotice;
        const context = { images: project.projectImages || project.summary?.projectImages || null, versions: null, editVersions: {} }; // CHANGE
        const login = state && projectLoginKey(state.session), active = () => slot.isConnected && (!state || login === projectLoginKey(state.session)); // NEW
        const controls = []; // NEW
        function update() { // NEW
            for (const entry of controls) { // NEW
                entry.host.classList.toggle('has-custom-thumbnail', !!context.images?.thumbnail); // NEW
                root.TrellisSplashEnhancements.renderAvatarControl(entry.control); // NEW
            } // NEW
        } // NEW
        async function hydrate(target) {
            const loadingScope = root.TrellisLoading?.begin('library-load'); // NEW: explicit work owns temporary background scheduling.
            try { // NEW
                if (loadingScope) await loadingScope.ready; // NEW
 // NEW
            if (!active()) return false; // NEW
            const scope = state.projectScope, layout = state.projectsRoot.dataset.projectLayout; // CHANGE
            const request = state.projectImageRequest = (state.projectImageRequest || 0) + 1; // CHANGE: only the latest attempted editor may accept an asynchronous read.
            context.loading ||= root.trellisGardenLibrary.projectImages({ diagramId: project.diagramId }); // NEW
            try { // CHANGE
                const result = await context.loading; if (!active() || request !== state.projectImageRequest || scope !== state.projectScope || layout !== state.projectsRoot.dataset.projectLayout || row.closest('[hidden]')) return false; context.images = result.images; context.versions = result.versions; context.editVersions[target] = result.versions[target]; update(); // CHANGE: navigation during a read cannot start a hidden editor.
                if (target === 'thumbnail' && !result.images?.full) throw new Error('Add a full project image before customizing its thumbnail.'); return true; // NEW
            } finally { context.loading = null; } // NEW
            } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
        } // NEW
        async function save(target, image) { // NEW
            if (!active() || !context.versions) throw new Error('Reopen the project image editor.'); // NEW
            const result = await root.trellisGardenLibrary.setProjectImage({ diagramId: project.diagramId, target, image, expectedVersion: context.editVersions[target] }); // NEW
            if (!active()) return false; context.images = result.images; context.versions = result.versions; update(); // NEW
            const display = root.TrellisProjectImages.display(result.images);
            project.projectImages = display;
            if (project.summary) project.summary = { ...project.summary, projectImages: display };
            // The journal edits a copy. Publish its display pixels even if Done closes the editor before the next tick.
            const publish = () => {
                if (login === projectLoginKey(state.session)) void refreshManagedProject(ui, state, project.diagramId, { fields: { projectImages: display }, images: true });
            };
            if (journalManager) publish();
            else root.setTimeout(publish, 0); // Allow an inline crop and its pending navigation to finish first.
            return true;
        } // NEW
        for (const target of ['full', 'thumbnail']) { // NEW
            const host = element('div', null, 'trellis-project-image-host trellis-project-image-' + target); host.dataset.projectImageTarget = target; slot.append(host); // NEW
            const record = () => { // CHANGE: an inherited thumbnail begins with the cover's wide composition.
                const full = context.images?.full; // CHANGE
                return target === 'thumbnail' ? context.images?.thumbnail || (full && { ...full, shape: 'landscape', editing: full.editing && { ...full.editing, shape: 'landscape' } }) : full; // CHANGE
            }; // CHANGE
            const saved = record(), cover = target === 'full';
            const sourceSlot = saved?.ref && saved.ref.hash === context.images?.full?.ref?.hash ? 'full' : target;
            host.classList.toggle('has-custom-thumbnail', !!context.images?.thumbnail); // NEW
            if (canEdit) { // NEW
                // Keep brokered pixels local to this control. A later private read always wins.
                let preview;
                const read = () => context.versions ? record() : preview || record();
                const photo = root.TrellisSplashEnhancements.createAvatarControl(document, { read, write: image => save(target, image), clear: () => save(target, null) }, {
                    editorHost: row, placeholderIcon: 'image', label: target === 'full' ? 'project image' : 'project thumbnail', aspectRatio: target === 'full' ? 16 / 9 : 1, exportWidth: target === 'full' ? 640 : 96, exportHeight: target === 'full' ? 360 : 96, // CHANGE: controls mount below the row while the image stays anchored.
                    shapeFormats: target === 'thumbnail' ? { landscape: { aspectRatio: 16 / 9, exportWidth: 96, exportHeight: 54 } } : null, // CHANGE
                    isActive: () => active() && !row.closest('[hidden]') && (journalManager || !state.activeLibraryDetail && state.projectsRoot.dataset.projectLayout === (target === 'full' ? 'cards' : 'list')), // CHANGE: late file-picker and image decodes must still own the visible image.
                    shapes: target === 'full' ? [] : ['landscape', 'circle', 'rounded', 'square', 'hexagon'], defaultShape: target === 'full' ? 'square' : 'landscape', allowRemove: target === 'thumbnail', canRemove: () => !!context.images?.thumbnail, removeLabel: 'Use full image instead', beforeEdit: () => hydrate(target) // CHANGE
                }); // NEW
                const control = photo.querySelector('.trellis-avatar-control');
                host.append(photo); controls.push({ host, control });
                if (saved?.version === '2') {
                    void loadProjectPhoto(saved, project, sourceSlot, () => active() && !context.versions, dataUrl => {
                        preview = { version: '1', dataUrl, shape: saved.shape };
                        root.TrellisSplashEnhancements.renderAvatarControl(control);
                    }, () => { control.title = 'Image unavailable'; });
                }
            } else { // NEW
                const frame = element('div', null, 'trellis-project-image-frame');
                frame.dataset.shape = saved?.shape || 'square';
                if (saved) {
                    const image = element('img'); image.alt = 'Image for ' + project.name;
                    const unavailable = () => frame.replaceChildren(element('span', 'Image unavailable'));
                    image.addEventListener('error', unavailable); frame.append(image);
                    void loadProjectPhoto(saved, project, sourceSlot, active, dataUrl => { image.src = dataUrl; }, unavailable);
                }
                else frame.append(element('span', project.accessNotice ? 'Access removed' : 'No project image'));
                host.append(frame);
                root.TrellisSplashEnhancements?.decoratePhotoFrame?.(frame, { shape: frame.dataset.shape, hasImage: !!saved, large: cover });
            } // NEW
            if (canViewJournal) {
                host.append(journalButton(state, { kind: 'project', id: project.diagramId }, project.name,
                    project.diagramId + ':journal:' + target, () => openJournal(ui, state, { ...project, kind: 'project' })));
            }
        } // NEW
        return row; // CHANGE
    } // CHANGE
    // Keep the action outside both the crop mask and the editor's navigation exception.
    function journalButton(state, owner, name, focusKey, open) {
        const label = owner.kind === 'project' ? 'View journal' : 'View community journal';
        const trigger = button(label + ' →', open, 'neutral', { padding: '2px', radius: '5px' });
        trigger.classList.add('trellis-journal-trigger');
        trigger.dataset.projectFocus = focusKey;
        trigger.setAttribute('aria-label', label + ' for ' + name);
        queueJournalIndicator(trigger, state, owner);
        return trigger;
    }
    /** Coalesce controls created in one render; refresh only on navigation or a local acknowledgement. */
    function queueJournalIndicator(control, state, owner) {
        if (!root.trellisJournal?.summary || !state?.session) return; // NEW
        control.dataset.journalKind = owner.kind; control.dataset.journalId = owner.id; // NEW
        const login = projectLoginKey(state.session); // NEW
        if (state.journalIndicatorLogin !== login) { root.clearTimeout(state.journalIndicatorTimer); state.journalIndicatorTimer = null; state.journalIndicatorQueue = new Map(); state.journalIndicatorVersions = new Map(); state.journalIndicatorLogin = login; state.journalIndicatorCache = new Map(); } // NEW
        const key = owner.kind + ':' + owner.id, cached = state.journalIndicatorCache.get(key); // NEW
        if (cached?.complete) paintJournalIndicator(control, cached); // NEW
        state.journalIndicatorQueue ||= new Map(); state.journalIndicatorQueue.set(key, owner); // NEW
        if (state.journalIndicatorTimer) return; // NEW
        state.journalIndicatorTimer = root.setTimeout(async () => { // NEW
            state.journalIndicatorTimer = null; const owners = [...state.journalIndicatorQueue.values()], identityId = state.session.identityId, generation = state.session.generation, visit = state.projectVisit, versions = new Map(); state.journalIndicatorQueue.clear(); // NEW
            for (const owner of owners) { const key = owner.kind + ':' + owner.id, version = (state.journalIndicatorVersions.get(key) || 0) + 1; state.journalIndicatorVersions.set(key, version); versions.set(key, version); } // NEW
            for (let offset = 0; offset < owners.length; offset += 100) { // NEW
                try { // NEW
                    const result = await root.trellisJournal.summary({ owners: owners.slice(offset, offset + 100), expectedIdentityId: identityId, expectedGeneration: generation }); // CHANGE
                    if (projectLoginKey(state.session) !== login || result.identityId !== identityId || state.projectVisit !== visit) return; // NEW
                    for (const status of result.journals) { // NEW
                        const key = status.owner.kind + ':' + status.owner.id; if (state.journalIndicatorVersions.get(key) !== versions.get(key)) continue; if (status.complete || status.code === 'JOURNAL_ACCESS_REMOVED') state.journalIndicatorCache.set(key, status); // NEW
                        for (const target of state.projectsRoot?.querySelectorAll('[data-journal-id]') || []) if (target.dataset.journalKind === status.owner.kind && target.dataset.journalId === status.owner.id && (status.complete || status.code === 'JOURNAL_ACCESS_REMOVED')) paintJournalIndicator(target, status); // NEW
                    } // NEW
                } catch (_) { /* Keep the last verified indicator when synchronization is unavailable. */ } // NEW
            } // NEW
        }, 0); // NEW
    } // NEW
    function paintJournalIndicator(control, status) { // NEW
        control.querySelectorAll('.trellis-journal-unread-dot').forEach(dot => dot.remove()); // NEW
        const unread = status.tracking && status.unread;
        if (unread) control.title = 'Unread journal posts';
        else if (control.closest('.trellis-project-image-thumbnail')) control.removeAttribute('title');
        else control.title = 'View journal';
        if (!control.dataset.journalLabel) control.dataset.journalLabel = control.getAttribute('aria-label') || control.textContent.trim(); // NEW
        control.setAttribute('aria-label', control.dataset.journalLabel + (unread ? ' · Unread journal posts' : '')); // NEW
        if (unread) { const dot = element('span', null, 'trellis-journal-unread-dot'); dot.setAttribute('aria-hidden', 'true'); control.prepend(dot); }
    } // NEW
    function refreshJournalIndicators(state, owner) { // NEW
        for (const control of state.projectsRoot?.querySelectorAll('[data-journal-id]') || []) if (!owner || control.dataset.journalKind === owner.kind && control.dataset.journalId === owner.id) queueJournalIndicator(control, state, { kind: control.dataset.journalKind, id: control.dataset.journalId }); // NEW
    } // NEW
    /** Journal navigation shares the library identity fence and existing image crop controls. */ // NEW
    function openJournal(ui, state, entity, onImagesChanged) {
        state.projectImageRequest = (state.projectImageRequest || 0) + 1;
        const login = projectLoginKey(state.session), kind = entity.kind || 'community'; // NEW
        const owner = { kind, id: kind === 'project' ? entity.diagramId : entity.id };
        const getCover = () => entity.projectImages?.full?.dataUrl || entity.summary?.projectImages?.full?.dataUrl;
        const isActive = () => !!state.projectsRoot?.isConnected && projectLoginKey(state.session) === login;
        const focusKey = document.activeElement?.dataset.projectFocus;
        return root.TrellisJournal.show({
            owner, name: entity.name, description: entity.description, identityId: state.session.identityId, generation: state.session.generation,
            onReadChange: () => { if (projectLoginKey(state.session) === login) refreshJournalIndicators(state, owner); },
            cover: getCover(), getCover, isActive, onImagesChanged,
            // Saving a crop can replace the library row while the viewer is open.
            getReturnFocus: () => focusKey && isActive() ? [...state.projectsRoot.querySelectorAll('.trellis-journal-trigger')]
                .find(control => control.dataset.projectFocus === focusKey && control.getClientRects().length) : null,
            manageImages: kind === 'project' && entity.available ? host => {
                const row = element('div', null, 'trellis-library-project-management');
                decorateProjectRow(row, entity, true, ui, state, true, true);
                host.append(row);
            } : undefined
        });
    } // NEW
    /** Creation keeps its image draft local until the containing project is submitted. */ // NEW
    function projectImageField(initial = null) { // NEW
        const host = element('div', null, 'trellis-project-image-field trellis-project-image-host trellis-project-image-full'); let image = initial; // NEW
        root.TrellisQuickstartCatalog?.bindControls({ 'projects-image': host }); // NEW
        host.append(element('span', 'Project image (optional)')); // CHANGE: creation may use the existing image-less placeholder.
        const photo = root.TrellisSplashEnhancements?.createAvatarControl(document, { read: () => image, write: value => { image = value; return true; }, clear: () => false }, { placeholderIcon: 'image', label: 'project image', aspectRatio: 16 / 9, exportWidth: 640, exportHeight: 360, shapes: [], defaultShape: 'square', allowRemove: false }); // CHANGE: creation uses the user photo's compact controls.
        if (photo) host.append(photo); // NEW
        return { host, value() { // NEW
            if (photo?.querySelector('.trellis-avatar-control')?.trellisAvatarEdit) throw new Error('Save or cancel the image crop before continuing.'); // NEW
            return image; // CHANGE: an absent image is valid once any active crop has been saved or canceled.
        } }; // NEW
    } // NEW
    function outstandingRequests(requests) { return requests.filter(request => ['queued', 'waiting', 'pending'].includes(request.status)).length; } // CHANGE

    /** One project dialog owns identity controls and all lists; refreshes preserve forms. */ // CHANGE
    /** Named guide requests reveal existing controls without rebuilding forms or changing saved folds. */ // NEW
    function applyProjectHighlight(state, options) {
        if (options?.highlight) { // NEW
            const previous = state.quickstartHighlight;
            if (previous?.diagramId === options.diagramId && previous?.target === options.highlight) { previous.path = options.communityPath || 'choose'; } // NEW: keep the pending read's request identity when the user changes paths.
            else state.quickstartHighlight = { target: options.highlight, diagramId: options.diagramId, path: options.communityPath || 'choose', identityId: state.session?.identityId || null };
        } // NEW
        const request = state.quickstartHighlight, panel = state.projectsRoot;
        if (!request || !panel?.isConnected) return;
        if (state.session && request.diagramId && !request.readStarted) { // NEW: a newly created project's cached row may predate its saved ownership metadata.
            request.readStarted = true; request.loading = true;
            refreshProjects(state.quickstartUi, state, { diagramId: request.diagramId }).finally(() => { if (state.quickstartHighlight === request && panel.isConnected) { request.loading = false; applyProjectHighlight(state); } });
        }
        for (const select of panel.querySelectorAll('select[data-quickstart-project]')) { // NEW
            const project = state.libraryProjects.find(row => row.diagramId === select.dataset.quickstartProject && row.available && row.canRename);
            const placeholder = select.querySelector('[data-quickstart-pending]');
            if (placeholder && project) { placeholder.disabled = false; placeholder.textContent = project.name; placeholder.removeAttribute('data-quickstart-pending'); }
            const submit = select.closest('form')?.querySelector('button[type="submit"]');
            if (submit && placeholder?.disabled) { submit.disabled = true; submit.dataset.quickstartDisabled = 'true'; if (!request.loading) state.projectsStatus.textContent = 'This project is not available for community sharing yet. Close Garden Projects, check your connection and administrator access, and retry from the guide. You can also skip this optional step.'; } // NEW
            else if (submit?.dataset.quickstartDisabled) { submit.disabled = false; delete submit.dataset.quickstartDisabled; }
        }
        panel.dataset.quickstartSurface = 'projects'; panel.dataset.quickstartIntent = request.target; // NEW
        for (const node of panel.querySelectorAll('[data-trellis-quickstart="community-sharing"]')) node.removeAttribute('data-trellis-quickstart'); // NEW
        const targetTab = request.target === 'community-sharing' ? 'communities' : 'private'; if (state.projectTab !== targetTab) state.setProjectView?.(targetTab); // CHANGE
        let node;
        if (request.target === 'community-sharing') {
            const rows = state.communitiesRows;
            if (!rows) { state.projectsStatus.textContent = 'Community sharing is unavailable in this build. Close Garden Projects and skip community sharing for now.'; return; }
            rows.hidden = false; rows.style.display = ''; // NEW: temporary reveal; saved folds remain untouched.
            const create = state.creationButtons.find(control => control.dataset.quickstartProjectKind === 'communities');
            if (create) create.hidden = false;
            node = request.loading ? state.communityQuickstartTitle : request.path === 'create' ? create : request.path === 'existing' ? [...rows.querySelectorAll('[data-quickstart-community-add]')].find(control => !control.closest('details:not([open])')) || rows.querySelector('details > summary') : state.communityQuickstartTitle;
            if (!node) { node = create; state.projectsStatus.textContent = state.sectionLoads?.communities?.loading ? 'Communities are loading. Wait for this section, or use its Reload control if loading fails.' : state.search ? 'Search may hide the community. Clear the search to reveal it, or create a community.' : 'No existing community is available here. Create a community with this project, or skip community sharing for now.'; } // NEW
            if (!state.session) state.projectsStatus.textContent = 'Log in using the account control above to share this project with a community.';
        } else if (request.target === 'create-project') node = state.creationButtons.find(control => control.dataset.quickstartProjectKind === 'project');
        if (node) { const menu = node.closest('.trellis-library-create'); if (menu) menu.open = true; node.setAttribute('data-trellis-quickstart', request.target); node.scrollIntoView?.({ block: 'nearest' }); }
    }

    /** Keep invitation progress independent of project filters and preserve form drafts during transport updates. */ // NEW
    async function refreshPendingJoins(ui, state) { // NEW
        if (!root.trellisGardenJoin) return; // NEW
        const key = projectLoginKey(state.session); // NEW
        if (state.joinRead?.key === key) return state.joinRead.promise; // NEW
        if (state.joinOwner !== key) { state.joinOwner = key; state.pendingJoins = []; state.joinDetails?.replaceChildren(); } // NEW
        if (!state.session) { state.drawPendingJoins?.(); updateSplashStatuses(state); return; } // NEW
        const work = { key }; state.joinRead = work; // NEW
        work.promise = (async () => { // NEW
            try { // NEW
                const result = await root.trellisGardenJoin.list({ identityId: state.session.identityId, generation: state.session.generation }); // NEW
                if (key !== projectLoginKey(state.session)) return; // NEW
                state.pendingJoins = result.requests; state.joinListError = result.errors?.join(' ') || ''; state.drawPendingJoins?.(); updateSplashStatuses(state); // NEW
                state.updateJoinProgress?.(); // NEW
            } catch (error) { if (key === projectLoginKey(state.session)) { state.joinListError = error.message; state.drawPendingJoins?.(); } } // NEW
            finally { if (state.joinRead === work) state.joinRead = null; } // NEW
        })(); // NEW
        return work.promise; // NEW
    } // NEW
    /** The browser owns the guide; identity fields continue to use the existing account forms. */ // NEW
    function mountJoinGuide(ui, state, host, options) { // NEW
        if (!root.trellisGardenJoin) return; // NEW
        const owner = state.projectsRoot, guide = element('section', null, 'trellis-join-guide'), editor = element('div'), pending = element('section'); // NEW
        guide.setAttribute('aria-label', 'Join a garden project'); pending.setAttribute('aria-label', 'Pending invitations'); // NEW
        guide.dataset.trellisSurface = 'group'; pending.dataset.trellisSurface = 'group'; // CHANGE: joining and pending invitations are structural groups on the library canvas.
        const heading = element('h3', 'Join a garden project'), message = element('p'), details = element('div'), list = element('div'); // NEW
        message.setAttribute('role', 'status'); message.setAttribute('aria-live', 'polite'); state.joinDetails = details; // NEW
        const label = element('label', 'Invitation link'), text = element('textarea'); text.rows = 3; text.maxLength = 8192; text.setAttribute('aria-label', 'Invitation link'); // CHANGE
         label.append(text); // NEW
        text.style.cssText = 'display:block;width:100%;box-sizing:border-box;resize:vertical;'; // NEW
        const previewHost = element('div'), identityHint = element('p'), name = input('Display name'), sender = input('Sender email (optional)', 'email'); // NEW
        name.control.setAttribute('data-trellis-quickstart', 'join-name'); sender.control.setAttribute('data-trellis-quickstart', 'join-sender'); // NEW
        name.control.maxLength = 160; name.control.readOnly = true; let preview = null, selected = null, busy = false; // NEW
        const alive = () => owner.isConnected && state.projectsRoot === owner; // NEW
        const auth = () => ({ identityId: state.session?.identityId, generation: state.session?.generation }); // NEW
        const joinTargets = { Continue: 'join-continue', 'Open project': 'join-open', 'Check progress': 'join-progress', 'Retry finishing join': 'join-retry' }; // CHANGE
        const guidance = step => { // CHANGE
            if (guide.dataset.quickstartJoin !== step) guide.dataset.quickstartJoin = step; // CHANGE
            const form = ['request', 'waiting'].includes(step) ? 'join-' + step : ''; // NEW
            if (guide.dataset.quickstartForm !== form) guide.dataset.quickstartForm = form; // NEW
        };
        text.setAttribute('data-trellis-quickstart', 'join-text'); // NEW
        function action(title, operation, variant = 'open') { // NEW
            const control = button(title, async () => { // NEW
                if (busy) return; busy = true; control.disabled = true; const login = projectLoginKey(state.session); // NEW
                const valid = () => alive() && login === projectLoginKey(state.session); // NEW
                try { await operation(valid); } catch (error) { if (valid()) { showFeedback(message, error.message, 'error'); message.setAttribute('role', 'alert'); } } // NEW
                finally { busy = false; if (control.isConnected) control.disabled = false; state.updateJoinIdentity?.(); } // NEW
            }, variant); if (joinTargets[title]) control.setAttribute('data-trellis-quickstart', joinTargets[title]); return control; // CHANGE
        } // NEW
        state.updateJoinIdentity = () => { if (alive()) identityHint.textContent = state.session ? 'Continue using ' + state.session.username + '.' : 'Continue to create or connect your own Trellis identity.'; }; // CHANGE
        async function review(valid) { // CHANGE
            const link = text.value.trim();
            // Native .trellis-invite files contain an invitation block, not a URL.
            // Keep the block on the local bridge and require an explicit request after review.
            if (link.includes('-----BEGIN TRELLIS INVITE-----')) {
                const project = await root.trellisGardenJoin.preview({ ...auth(), text: link });
                if (!valid() || text.value.trim() !== link) return;
                preview = project;
                const request = action('Request to join', async current => {
                    if (!valid() || preview !== project || text.value.trim() !== link) return;
                    const joined = await root.trellisGardenJoin.start({ ...auth(), text: link });
                    if (!current() || preview !== project || text.value.trim() !== link) return;
                    preview = null;
                    text.value = '';
                    inspect.disabled = true;
                    previewHost.replaceChildren();
                    selected = joined;
                    drawRequest();
                }, 'add');
                request.disabled = !state.session;
                request.setAttribute('data-trellis-quickstart', 'join-request');
                previewHost.replaceChildren(element('h4', project.label), element('p', 'Invited email: ' + project.email), identityHint, request);
                state.updateJoinIdentity();
                return;
            }
            await root.TrellisInvitations.open(ui, link);
            if (valid() && text.value.trim() === link) { text.value = ''; inspect.disabled = true; }
        } // CHANGE
        const inspect = action('Continue', review); // CHANGE
        text.addEventListener('input', () => { preview = null; previewHost.replaceChildren(); inspect.disabled = !text.value.trim(); guidance(inspect.disabled ? 'invitation' : 'review'); }); inspect.disabled = true; // NEW
        function setInvitation(value) { // NEW
            text.value = value; preview = null; previewHost.replaceChildren(); inspect.disabled = false; guidance('review'); // CHANGE
        } // NEW
        const progressLabel = request => ({ waiting: 'Waiting for approval', downloading: 'Downloading', ready: 'Ready to open', expired: 'Invitation expired', revoked: 'Access removed', complete: 'Joined' })[request.state] || 'Checking invitation'; // NEW
        async function selectRequest(request, valid = alive) { // NEW
            selected = request; editor.hidden = false; details.replaceChildren(element('p', 'Checking invitation…')); // NEW
            const resumed = await root.trellisGardenJoin.resume({ ...auth(), id: request.id }); if (!valid()) return; selected = resumed; drawRequest(); // NEW
        } // NEW
        /** Open through the validated native lifecycle; closing the old guide is expected during this navigation. */ // NEW
        function drawRequest() { // NEW
            if (!alive() || !selected) return; const request = selected; details.replaceChildren(element('h4', request.label), element('p', progressLabel(request)), element('p', 'Invited email: ' + request.email)); // NEW
            guidance(request.state === 'complete' ? 'ready' : request.state); // NEW
            showFeedback(message, ''); if (request.reason) details.append(element('p', request.reason)); if (request.warning) { const warning = element('p'); showFeedback(warning, request.warning, 'warning'); details.append(warning); } // NEW
            if (request.state === 'waiting') details.append(element('p', 'Your request is delivered automatically. Keep Trellis running to receive approval and download.')); // CHANGE
            if (request.state === 'ready' || request.state === 'complete') details.append(action('Open project', async valid => { try { await finishInvitationRequest(ui, state, request, valid); } catch (error) { if (state.projectsRoot?.isConnected) state.showJoinCompletion?.(request, { reason: error.message }); } })); // NEW
            if (!['expired', 'revoked', 'complete'].includes(request.state)) details.append(action('Check progress', valid => selectRequest(request, valid), 'neutral')); // NEW
            if (['expired', 'revoked'].includes(request.state)) details.append(element('p', 'Ask the sender for a fresh invitation, then paste it above.')); // NEW
        } // NEW
        state.showJoinCompletion = (request, result) => { // NEW
            if (!alive()) return; editor.hidden = false; selected = request; drawRequest(); guidance('retry'); showFeedback(message, result.reason || 'Resume the invitation to finish.', 'error'); message.setAttribute('role', 'alert'); // NEW
            const display = input('Display name'); display.control.value = request.displayName || state.session?.username || ''; // NEW
            if (/name/i.test(result.reason || '')) details.append(display.wrap); // CHANGE: identity membership has no project credential.
            details.append(action('Retry finishing join', async valid => { // NEW
                await finishInvitationRequest(ui, state, request, valid, display.wrap.isConnected ? display.control.value : undefined); // CHANGE
            })); // NEW
        }; // NEW
        state.updateJoinProgress = () => { // NEW
            if (!alive() || !selected) return; const latest = state.pendingJoins?.find(request => request.id === selected.id); // NEW
            if (latest && (latest.state !== selected.state || latest.reason !== selected.reason || latest.path !== selected.path || latest.label !== selected.label)) { selected = { ...selected, ...latest }; drawRequest(); } // CHANGE: projection renames refresh the Open target without depending on a state transition.
        }; // NEW
        state.drawPendingJoins = () => { // NEW
            if (!alive()) return; list.replaceChildren(); const requests = state.pendingJoins || []; pending.hidden = !requests.length && !state.joinListError; if (state.joinButton) state.joinButton.textContent = 'Join a garden project' + (requests.length ? ' (' + requests.length + ' pending)' : ''); // NEW
            if (state.joinListError) { const error = element('p'); showFeedback(error, state.joinListError, 'error'); list.append(error); } // NEW
            for (const request of requests) { const row = element('div', null, 'trellis-home-row'); row.append(element('strong', request.label), element('span', progressLabel(request)), action('Resume invitation', valid => selectRequest(request, valid))); list.append(row); } // NEW
        }; // NEW
        editor.append(heading, element('p', 'Open or paste a Trellis invitation link. Requests and results are delivered automatically.')); // CHANGE // CHANGE
        editor.append(label, inspect, previewHost, message, details); editor.hidden = options.focus !== 'join'; guide.hidden = options.focus !== 'join'; // CHANGE
        const openGuide = () => { guide.hidden = false; editor.hidden = false; if (!selected && !preview) guidance(text.value.trim() ? 'review' : 'invitation'); text.focus(); }; // NEW
        const joinButton = button('Join a garden project', openGuide, 'add'); state.joinButton = joinButton; joinButton.setAttribute('data-trellis-quickstart', 'join-start'); // NEW
        guidance(editor.hidden ? 'start' : 'invitation'); // NEW
        pending.append(element('h3', 'Pending invitations'), list); guide.append(joinButton, editor, pending); host.append(guide); // CHANGE
        state.openJoinGuide = () => { if (alive()) openGuide(); }; // NEW
        state.canReviewNativeInvite = () => alive() && !busy && !text.value.trim() && !selected; // NEW
        state.hasJoinInvitation = value => alive() && value && text.value === value; // NEW
        state.reviewInvitation = ({ text: value, error }) => { // NEW
            if (!alive()) return; // NEW
            if (error) { showFeedback(message, error, 'error'); message.setAttribute('role', 'alert'); return; } // NEW
            setInvitation(value); inspect.click(); // NEW: use the same validation and identity checks as pasted invitations.
        }; // NEW
        state.resetJoinGuide = () => { if (alive()) { text.value = ''; preview = null; selected = null; previewHost.replaceChildren(); details.replaceChildren(); showFeedback(message, ''); inspect.disabled = true; guidance(editor.hidden ? 'start' : 'invitation'); } }; // NEW
        for (const type of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'click', 'dblclick', 'keypress', 'keyup']) guide.addEventListener(type, event => event.stopPropagation()); // NEW: preserve native field defaults without triggering editor shortcuts.
        guide.addEventListener('keydown', event => { if (event.key !== 'Escape') event.stopPropagation(); }); // NEW
        state.updateJoinIdentity(); state.drawPendingJoins(); refreshPendingJoins(ui, state); // NEW
        if (options.focus === 'join') root.setTimeout(() => { if (alive()) text.focus(); }, 0); // NEW
    } // NEW
    /** Mount one sidebar browser; navigation changes presentation without reloading its catalog. */ // CHANGE
    function showProjects(ui, options = {}) { // CHANGE
        if (root.TrellisIdentityGate?.enabled() && !root.TrellisIdentityGate.isReady(ui)) { root.TrellisIdentityGate.ensure(ui).then(() => showProjects(ui, options)).catch(error => ui.handleError(error)); return; } // CHANGE
        const state = install(ui); if (!state) return; state.quickstartUi = ui; // CHANGE
        if (state.projectsRoot?.isConnected) { if (options.focus === 'join') state.openJoinGuide?.(); if (options.focus === 'create') { state.focus = 'create'; state.setProjectView('all'); state.projectsRoot.__focused = false; focusProjectRows(state); } applyProjectHighlight(state, options); return; } // CHANGE
        state.projectVisit = (state.projectVisit || 0) + 1; // CHANGE
        for (const refresh of state.projectSnapshot.rowRefresh?.values() || []) { refresh.state = 'checking'; refresh.request = null; } // CHANGE
        const splashVisible = !!document.querySelector('.trellis-splash-root'), fromSplash = splashVisible || !ui.getCurrentFile(); if (splashVisible) ui.hideDialog(); // CHANGE
        state.focus = options.focus || 'open'; state.mode = 'idle'; state.opening = true; // CHANGE
        const panel = element('section', null, 'trellis-projects-root trellis-library-sidebar-layout'), header = element('header', null, 'trellis-projects-header'), top = element('div', null, 'trellis-projects-top'); // CHANGE
        panel.setAttribute('aria-label', 'Garden Projects'); panel.classList.add('trellis-surfaces'); panel.dataset.trellisSurfaceTheme = 'parchment'; // CHANGE
        const heading = element('h2', 'Garden Projects'), account = element('div', null, 'trellis-projects-account'), workspace = element('div', null, 'trellis-library-workspace'), sidebar = element('nav', null, 'trellis-library-sidebar'), content = element('div', null, 'trellis-library-content'), body = element('div', null, 'trellis-projects-body'); // CHANGE
        sidebar.id = 'trellis-library-navigation'; sidebar.setAttribute('aria-label', 'Project library'); body.dataset.trellisSurface = 'canvas'; // CHANGE
        const navigationToggle = button('Navigation', () => { const open = panel.dataset.navigationOpen !== 'true'; panel.dataset.navigationOpen = String(open); navigationToggle.setAttribute('aria-expanded', String(open)); if (open) state.projectTabs[state.projectTab]?.focus(); }, 'neutral'); // NEW
        navigationToggle.classList.add('trellis-library-navigation-toggle'); navigationToggle.setAttribute('aria-controls', sidebar.id); navigationToggle.setAttribute('aria-expanded', 'false'); // NEW
        const inventoryButton = button('Inventories ▾', event => root.TrellisInventories?.showMenu(event.currentTarget, { ui, surfaceTheme: 'parchment' }), 'open'); inventoryButton.setAttribute('aria-haspopup', 'menu'); inventoryButton.setAttribute('aria-expanded', 'false'); // CHANGE
        const createMenu = element('details', null, 'trellis-project-menu trellis-library-create'), createTrigger = element('summary', '＋ Create ▾'), createItems = element('div', null, 'trellis-project-menu-items'); // NEW
        createMenu.dataset.projectPopover = 'actions'; createTrigger.setAttribute('aria-label', 'Create'); root.Trellis?.ui?.applyButtonStyle?.(createTrigger, 'add'); createMenu.append(createTrigger, createItems); // NEW
        top.append(heading, navigationToggle, createMenu, inventoryButton, account); header.append(top); content.append(body); workspace.append(sidebar, content); panel.append(header, workspace); // CHANGE
        Object.assign(state, { projectsRoot: panel, projectsBody: body, accountHost: account, projectTabs: {}, projectSections: {}, tabActionPanels: {}, tabCreationForms: {}, libraryDetails: new Map(), managementPanels: new Map(), scopeDetails: new Map(), activeLibraryDetail: null, navigationToggle }); // CHANGE
        installProjectImageNavigation(ui, state, panel); // CHANGE
        state.projectScope = options.focus === 'create' ? 'all' : libraryNavigation(state).active; state.projectTab = state.projectScope.startsWith('community:') ? 'communities' : state.projectScope; state.selectedCommunityId = state.projectScope.startsWith('community:') ? state.projectScope.slice(10) : null; state.view = 'active'; // NEW
        state.libraryProjects ||= []; state.localProjects ||= []; state.creationButtons = []; state.renderedRows = {}; state.projectRowNodes = new Map(); state.sectionLoads ||= {}; state.projectLoadHeaders = {}; state.projectSectionLabels = {}; state.projectSectionCounts = {}; // CHANGE
        state.setProjectView = requested => selectLibraryScope(ui, state, requested); // CHANGE
        const directory = button('Browse communities ↗', async () => { if (!state.communityDirectoryUrl) return; try { await request({ action: 'openExternal', url: state.communityDirectoryUrl }); } catch (error) { showFeedback(state.projectsStatus, 'Could not open the community website: ' + error.message, 'error'); } }, 'neutral'); // NEW
        directory.disabled = true; directory.classList.add('trellis-library-directory'); const comingSoon = element('span', 'Coming soon', 'trellis-home-muted trellis-library-coming-soon'); sidebar.append(directory, comingSoon); // NEW
        if (root.trellisApp?.getInfo) root.trellisApp.getInfo().then(info => { if (state.projectsRoot !== panel || !panel.isConnected) return; const url = info.communityDirectoryUrl; state.communityDirectoryUrl = typeof url === 'string' && /^https:\/\//i.test(url) ? url : null; directory.disabled = !state.communityDirectoryUrl; comingSoon.hidden = !!state.communityDirectoryUrl; }).catch(() => {}); // NEW
        const categories = element('div', null, 'trellis-library-nav-group'); categories.append(element('h3', 'Garden projects')); sidebar.append(categories); // NEW
        function navigationButton(key, label, host) { // NEW
            const control = button(label, () => state.setProjectView(key), 'neutral'); control.classList.add('trellis-library-nav-item'); control.dataset.libraryTab = key; control.dataset.label = label; control.setAttribute('data-project-focus', 'navigation:' + key); host.append(control); state.projectTabs[key] = control; return control; // NEW
        } // NEW
        for (const [key, label] of [['all', 'All gardens'], ['private', 'Private'], ['shared', 'Shared']]) navigationButton(key, label, categories); // NEW
        if (root.trellisGardenCommunities) { const communities = element('div', null, 'trellis-library-nav-group'), title = navigationButton('communities', 'Your communities', communities); title.classList.add('trellis-library-nav-heading'); state.communityNavigation = element('div'); state.removedCommunityNavigation = element('div', null, 'trellis-library-removed-communities'); communities.append(state.communityNavigation, state.removedCommunityNavigation); sidebar.append(communities); } // NEW
        const standalone = element('div', null, 'trellis-library-nav-group trellis-library-standalone-navigation'); navigationButton('local', 'Standalone diagrams', standalone); sidebar.append(standalone); // NEW: standalone files have a destination outside the garden categories.
        const utilities = element('div', null, 'trellis-library-nav-group trellis-library-utilities'); if (root.trellisGardenCommunities) navigationButton('requests', 'Requests', utilities); navigationButton('trash', 'Trash', utilities); state.trashTab = state.projectTabs.trash; sidebar.append(utilities); // CHANGE: the retired Projects guide has no library Help entry.
        sidebar.addEventListener('keydown', event => { if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || !event.target.matches('[data-library-tab]')) return; const controls = [...sidebar.querySelectorAll('[data-library-tab]')].filter(control => !control.closest('[hidden]')), index = controls.indexOf(event.target), next = event.key === 'Home' ? 0 : event.key === 'End' ? controls.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + controls.length) % controls.length; event.preventDefault(); event.stopPropagation(); controls[next].focus(); }); // NEW
        const identity = element('section', null, 'trellis-home-panel'); identity.setAttribute('aria-label', 'Identity'); identity.hidden = true; identity.addEventListener('click', () => { identity.hidden = false; }, true); state.panel = identity; // CHANGE
        const search = input('Search garden projects'), status = element('div', null, 'trellis-home-muted'), toolbar = element('div', null, 'trellis-library-toolbar'); status.setAttribute('aria-live', 'polite'); // CHANGE
        const layoutControls = element('div', null, 'trellis-library-view trellis-mode-toggle'); layoutControls.setAttribute('role', 'group'); layoutControls.setAttribute('aria-label', 'Project display'); state.layoutControls = []; // CHANGE
        for (const layout of ['cards', 'list']) { const control = button(layout === 'cards' ? 'Cards' : 'List', () => { if (panel.dataset.projectLayout === layout) return; const scroll = body.scrollTop; updateProjectLayout(state, layout); body.scrollTop = scroll; }, 'mode', { compact: true }); control.classList.remove('geBtn'); control.dataset.projectLayout = layout; layoutControls.append(control); state.layoutControls.push(control); } // CHANGE
        toolbar.append(search.wrap);
        installBrowseChoices(ui, state, toolbar);
        toolbar.append(layoutControls, button('Browse files…', event => browseLocalFiles(ui, state, event.currentTarget), 'open')); body.append(identity, status); // CHANGE
        search.control.placeholder = 'Search garden projects'; state.searchField = search.wrap; state.searchControl = search.control; state.projectsStatus = status; state.libraryToolbar = toolbar; state.search = libraryNavigation(state).tabs[state.projectScope]?.query || ''; search.control.value = state.search; // CHANGE
        root.TrellisQuickstartCatalog?.bindControls({ 'projects-list': search.control, 'projects-status': status, 'projects-actions': sidebar }); state.referenceKey = null; // CHANGE
        mountJoinGuide(ui, state, body, options); const join = body.querySelector('.trellis-join-guide > button'); if (join) { root.Trellis?.ui?.applyButtonStyle?.(join, 'open'); top.insertBefore(join, inventoryButton); } // CHANGE
        const results = element('div', null, 'trellis-library-results'), detailHost = element('div', null, 'trellis-library-details'); state.libraryResults = results; state.libraryDetailHost = detailHost; body.append(toolbar, results, detailHost); // NEW
        for (const kind of ['all', 'private', 'shared', 'local', ...(root.trellisGardenCommunities ? ['communities', 'requests'] : []), 'trash']) { // CHANGE
            const label = ({ all: 'All gardens', private: 'Private gardens', shared: 'Shared gardens', local: 'Standalone diagrams', communities: 'Your communities', requests: 'Requests', trash: 'Trash' })[kind], section = element('section', null, 'trellis-projects-section'), title = element('h3', null, 'trellis-projects-heading'), counts = element('span', '', 'trellis-projects-count'); // CHANGE
            title.append(element('span', label, 'trellis-projects-title'), counts); title.tabIndex = -1; section.dataset.trellisSurface = 'canvas'; section.setAttribute('aria-label', label); state.projectSectionLabels[kind] = label; state.projectSectionCounts[kind] = counts; state.projectSections[kind] = section; installLoadHeader(ui, state, kind, title); // CHANGE
            const rows = element('div', null, 'trellis-projects-rows'); rows.id = 'trellis-projects-' + kind + '-rows'; const browseHeader = element('div', null, 'trellis-library-browse-header'); browseHeader.append(title); section.append(browseHeader, rows); results.append(section); state[kind + 'Rows'] = rows; if (kind === 'communities') state.communityQuickstartTitle = title; // CHANGE
            if (kind === 'communities' && root.TrellisInvitations?.pasteCommunity) {
                title.append(button('Paste community link', () => root.TrellisInvitations.pasteCommunity(ui), 'neutral'));
            }
        } // CHANGE
        state.trashSection = state.projectSections.trash; state.communityRequestRows = state.requestsRows; // CHANGE
        for (const [kind, label] of [['project', 'Create Garden Project'], ...(root.trellisGardenCommunities ? [['communities', 'Garden community']] : [])]) { // NEW
            const create = button(label, () => { createMenu.open = false; if (kind === 'communities') { state.setProjectView(kind); showCommunityCreation(ui, state); } else showCreationForm(ui, state); }, 'add'); create.dataset.quickstartProjectKind = kind; create.disabled = !state.session; state.creationButtons.push(create); createItems.append(create); // NEW
        } // NEW
        const folder = element('div', null, 'trellis-library-folder'), folderControls = element('div', null, 'trellis-library-folder-controls'), footer = element('footer', null, 'trellis-home-row trellis-library-footer'); state.folderLabel = folder; state.folderControls = folderControls; // CHANGE
        folderControls.append(folder, button('Change folder…', async () => { try { const result = await root.trellisGardenLibrary.selectLocalFolder(); if (result.ok) await refreshProjects(ui, state, { only: ['local'] }); } catch (error) { showFeedback(status, error.message, 'error'); } }, 'neutral')); footer.append(folderControls, button('Close', () => ui.hideDialog(true), 'close')); footer.lastElementChild.setAttribute('data-trellis-quickstart', 'mode-close'); content.append(footer); state.libraryFooter = footer; // CHANGE
        panel.dataset.quickstartSurface = 'projects'; updateProjectSections(state); const removePopoverListeners = installProjectPopovers(panel); // CHANGE
        ui.showDialog(panel, Math.max(240, Math.min(1280, (root.innerWidth || 1000) - 40)), Math.max(180, Math.min(840, (root.innerHeight || 900) - 70)), true, true, cancel => { // CHANGE
            if ([...panel.querySelectorAll('.trellis-project-image-host .trellis-avatar-control')].some(control => control.trellisAvatarEdit)) { requestProjectImageNavigation(ui, state, () => ui.hideDialog(cancel)); return false; } // CHANGE: native Close and backdrop dismissal use the same crop prompt.
            state.projectImageRequest = (state.projectImageRequest || 0) + 1; // CHANGE
            resetDirectoryPaging(state);
            root.clearTimeout(state.directorySearchTimer);
            state.projectPreviews?.dispose(); state.projectPreviews = null; root.TrellisInventories?.closeMenu?.(inventoryButton); state.accountPopover?.dispose(); state.confirmation?.invalidate(); state.quickstartHighlight = null; // CHANGE
            libraryNavigation(state).tabs[state.projectScope] = { query: state.search, scroll: body.scrollTop }; removePopoverListeners(); state.opening = false; state.projectsVersion++; if (state.panel === identity) state.panel = null; // CHANGE
            if (cancel && fromSplash) root.setTimeout(() => { if (!ui.getCurrentFile()) ui.showSplash(true); }, 0); // CHANGE
        }, true); // CHANGE
        ui.dialog?.container?.classList.add('trellis-projects-dialog'); ui.dialog?.container?.setAttribute('data-trellis-surface-theme', 'parchment'); // CHANGE
        search.control.addEventListener('input', () => {
            const query = search.control.value;
            search.control.value = state.search;
            requestProjectImageNavigation(ui, state, () => {
                resetDirectoryPaging(state);
                state.revealMatches = false;
                search.control.value = state.search = query;
                libraryNavigation(state).tabs[state.projectScope].query = query;
                drawProjects(ui, state);
                if (pagedDirectoryEnabled() && state.session) {
                    root.clearTimeout(state.directorySearchTimer);
                    state.directorySearchTimer = root.setTimeout(() => void refreshProjects(ui, state, { section: state.projectTab }), 200);
                }
            });
        });
        drawProjects(ui, state); applyProjectHighlight(state, options); updateLoadHeaders(state); // CHANGE
        panel.__sessionSettled = false; const sessionVersion = state.sessionVersion || 0; root.trellisIdentity.getSession().then(session => { if (!panel.isConnected || state.projectsRoot !== panel || sessionVersion !== (state.sessionVersion || 0)) return; activateProjectSnapshot(state, session); state.session = session; drawProjects(ui, state); refreshJournalIndicators(state); updateLoadHeaders(state); refreshProjects(ui, state, { reopen: true }); }).catch(() => {}).finally(() => { panel.__sessionSettled = true; }); // CHANGE: native invitation delivery waits until initialization cannot erase its preview.
        renderIdentity(ui, state).catch(error => { showFeedback(status, error.message, 'error'); refreshProjects(ui, state); }); // CHANGE
    } // CHANGE
    /** A scope owns its draft and browsing position; switching it never performs a library read. */ // NEW
    function selectLibraryScope(ui, state, requested, cropResolved = false) { // CHANGE
        if (!cropResolved && requested !== state.projectScope) return requestProjectImageNavigation(ui, state, () => selectLibraryScope(ui, state, requested, true)); // CHANGE: programmatic navigation shares the user transition boundary.
        const saved = libraryNavigation(state), scope = requested === 'active' ? saved.active : requested; // NEW
        if (!state.projectTabs[scope] && !scope.startsWith('community:')) return; // NEW
        resetDirectoryPaging(state);
        root.clearTimeout(state.directorySearchTimer);
        if (scope !== state.projectScope) state.revealMatches = false;
        if (scope !== state.projectScope) state.projectImageRequest = (state.projectImageRequest || 0) + 1; // CHANGE
        saved.tabs[state.projectScope] = { query: state.search || '', scroll: state.projectsBody.scrollTop }; state.scopeDetails.set(state.projectScope, state.activeLibraryDetail); // NEW
        for (const popover of state.projectsRoot.querySelectorAll('[data-project-popover][open]')) { popover.open = false; popover.__trellisDismiss?.(); } // NEW
        state.projectScope = scope; state.projectTab = scope.startsWith('community:') ? 'communities' : scope; state.selectedCommunityId = scope.startsWith('community:') ? scope.slice(10) : null; state.view = scope === 'trash' ? 'trash' : 'active'; // NEW
        saved.tabs[scope] ||= { query: '', scroll: 0 }; state.search = saved.tabs[scope].query; state.searchControl.value = state.search; state.activeLibraryDetail = state.scopeDetails.get(scope) || null; state.actionPanel = state.activeLibraryDetail; // NEW
        if (!['trash', 'requests', 'communities'].includes(scope)) { saved.active = scope; try { root.localStorage.setItem('trellis.gardenProjects.navigation.v2.' + (state.session?.identityId || 'signed-out'), scope); } catch (_) {} } // NEW
        const compact = root.innerWidth < 760; state.projectsRoot.dataset.navigationOpen = 'false'; state.navigationToggle.setAttribute('aria-expanded', 'false'); drawProjects(ui, state); state.projectsBody.scrollTop = saved.tabs[scope].scroll; // NEW
        if (compact || document.activeElement?.closest('[hidden]')) state.projectSections[state.projectTab]?.querySelector('h3')?.focus({ preventScroll: true }); // CHANGE
        if (pagedDirectoryEnabled() && state.session) void refreshProjects(ui, state, { section: state.projectTab }); // NEW // NEW
    } // NEW
    /** Keep forms mounted outside refreshed results, including when users browse another scope. */ // NEW
    function updateLibraryDetailVisibility(state) { // NEW
        const active = state.activeLibraryDetail; state.libraryResults.hidden = !!active; state.libraryToolbar.hidden = !!active; state.libraryDetailHost.hidden = !active; // NEW
        for (const panel of state.libraryDetails.values()) panel.hidden = panel !== active; state.creationForm = active?.querySelector('form[data-library-creation]') || null; state.actionPanel = active; if (state.folderControls) state.folderControls.hidden = !!active || state.projectTab !== 'local'; updateProjectLayout(state); // NEW
    } // NEW
    function updateSplashStatuses(state) { // NEW
        for (const node of state.splashStatuses) { // NEW
            if (!node.isConnected && node.__trellisWasConnected) { state.splashStatuses.delete(node); continue; } // CHANGE: constructor-time splash nodes are still detached.
            node.__trellisWasConnected = node.__trellisWasConnected || node.isConnected; // NEW
            const count = state.joinOwner === projectLoginKey(state.session) ? state.pendingJoins?.length || 0 : 0; // NEW
            node.textContent = (state.session ? '' : 'Not logged in') + (count ? (state.session ? '' : ' · ') + count + (count === 1 ? ' pending invitation' : ' pending invitations') : ''); // CHANGE: invitation updates never replace the account trigger or its active form.
            node.hidden = !node.textContent; // CHANGE: signed-in identity is displayed by the adjacent account button.
            const host = node.parentElement?.querySelector('.trellis-splash-account-host'); // CHANGE
            if (host && state.session) renderAccount(state, { host, surface: node.closest('.trellis-splash-root'), splash: true }); // CHANGE
            else if (host) { state.splashAccountPopover?.dispose(); host.replaceChildren(); } // CHANGE
        } // NEW
    } // NEW
    /** Report opening failures above the mounted library; cancellation remains silent. */ // NEW
    async function browseLocalFiles(ui, state, trigger) { // CHANGE
        const library = state.projectsRoot; // NEW: a later library must not inherit this operation's focus callback.
        try { // NEW
            const paths = await request({ action: 'showOpenDialog', properties: ['openFile'], filters: [{ name: 'Garden project', extensions: ['drawio'] }] }); // NEW
            if (paths?.length) await openPath(ui, paths[0], { resumeStarter: true, garden: false }); // CHANGE
        } catch (error) { // CHANGE
            const failure = typeof error?.message === 'string' && error.message.trim() ? error : new Error(typeof error === 'string' && error.trim() ? error : 'The file could not be opened. Try again or choose another file.'); // NEW: IPC failures may contain only a string or no useful message.
            ui.handleError(failure, 'Couldn’t open this file', () => root.setTimeout(() => { // NEW: reuse the existing stacked error dialog for every Browse failure.
                if (state.projectsRoot === library && trigger?.isConnected && !trigger.disabled) trigger.focus({ preventScroll: true }); // NEW: preserve the current library and its scroll position.
            }, 0), true); // NEW: restore focus after either button or dialog dismissal.
        } // CHANGE
    } // NEW
    /** Seed only this newly created project, through the same module mechanics as New Diagram. */ // NEW
    const starterInitializations = new WeakMap(); // NEW: concurrent submissions share this exact file's initializer.
    const starterPreparations = new WeakMap(); // NEW: a timed-out Settings preparation must settle before another can start for this file.
    function initializeProject(ui, presentation) { // CHANGE
        const file = ui.getCurrentFile(); if (!file) return Promise.reject(new Error('Open the created project before initializing its garden.')); // NEW
        if (starterInitializations.has(file)) return starterInitializations.get(file); // NEW
        const operation = initializeStarter(ui, presentation).catch(error => { if (starterInitializations.get(file) === operation) starterInitializations.delete(file); throw error; }); // CHANGE
        starterInitializations.set(file, operation); return operation; // NEW
    } // NEW
    async function initializeStarter(ui, presentation) { // CHANGE
        const graph = ui.editor.graph, file = ui.getCurrentFile(); // CHANGE
        presentation.stage('prepare'); presentation.assertActive(); // CHANGE
        const ready = () => graph.__trellisStarterSettings && graph.__trellisModules && graph.__trellisTaskManager && graph.__trellisRoadmapManager && root.Trellis?.users && (!root.trellisShare || root.Trellis?.sharing); // CHANGE
        presentation.diagnostic?.('tools:waiting'); // NEW
        if (!ready()) await presentation.wait(new Promise((resolve, reject) => { // CHANGE: react to real plugin installation instead of polling startup timing.
            const finish = error => { root.clearTimeout(timer); root.removeEventListener('trellisGardenToolsReady', check); ui.editor.removeListener?.(check); error ? reject(error) : resolve(); }; // NEW
            const check = () => { if (file !== ui.getCurrentFile()) finish(new Error('The document changed during garden initialization.')); else if (ready()) finish(); }; // NEW
            const timer = root.setTimeout(() => finish(new Error('The garden tools did not finish loading. Retry opening this project.')), 10000); // NEW
            presentation.cleanupTools = () => finish(new Error('Garden preparation was interrupted.')); // CHANGE
            root.addEventListener('trellisGardenToolsReady', check); ui.editor.addListener?.('fileLoaded', check); check(); // NEW
        })); // CHANGE
        presentation.diagnostic?.('tools:ready'); // NEW
        const users = root.Trellis?.users, portableLogin = await presentation.wait(users?.restorePortableLogin()); // CHANGE: retain proof of the account that will seed the role card.
        if (file !== ui.getCurrentFile()) return false; // NEW
        presentation.diagnostic?.('sharing:waiting'); // NEW
        const documentReady = await presentation.wait(root.Trellis?.sharing?.whenDocumentReady
            ? root.Trellis.sharing.whenDocumentReady({ retryStarter: !!file.__trellisStarterSetup?.retryStarter })
            : root.Trellis?.sharing?.refresh?.());
        if (file !== ui.getCurrentFile()) return false; // NEW
        const sharing = root.Trellis?.sharing, coordinationDeadline = root.performance.now() + 10000; // NEW
        while (sharing?.getInfo?.()?.editingAvailability?.available === false || sharing?.getStatus?.()?.editingAvailability?.available === false) { // NEW
            if (root.performance.now() >= coordinationDeadline) throw new Error(sharing.getStatus?.()?.editingAvailability?.reason || sharing.getInfo?.()?.editingAvailability?.reason || 'Saving is not ready. Retry opening this project.'); // NEW
            await presentation.wait(new Promise(resolve => root.setTimeout(resolve, 100))); if (file !== ui.getCurrentFile()) return false; // CHANGE
            await presentation.wait(sharing.refresh?.()); if (file !== ui.getCurrentFile()) return false; // CHANGE
        } // NEW: starter factories use the same verified editing boundary as ordinary user commands.
        presentation.diagnostic?.('sharing:ready'); // NEW
        if (!ready() || !users?.isLoggedIn()) throw new Error('The project was created. Retry after the garden tools finish loading.'); // CHANGE
        const setup = file.__trellisStarterSetup = { ...file.__trellisStarterSetup }; // CHANGE: late preparations retain their original attempt's guards.
        const actor = users.getCurrentUser?.()?.id, login = projectLoginKey(ui.__trellisGardenHome?.session); // CHANGE
        setup.isCurrent = () => file === ui.getCurrentFile() && users.isLoggedIn() && actor === users.getCurrentUser?.()?.id && login === projectLoginKey(ui.__trellisGardenHome?.session); // CHANGE
        setup.assertCurrent = () => { presentation.assertActive(); if (!setup.isCurrent() || root.__trellisClosing) throw new Error('The project or signed-in user changed during garden setup. Reopen the project to continue.'); }; // CHANGE
        setup.onPreparationStage = phase => presentation.diagnostic?.(phase); // NEW
        setup.onSettingsReady = () => { setup.assertCurrent(); presentation.handoff(); }; // CHANGE
        setup.registerPreparationCleanup = cleanup => { presentation.cleanupSettings = cleanup; }; // NEW: the cover releases reference resources if preparation times out or unloads.
        setup.assertCurrent(); // NEW
        file.clearAutosave?.(); // CHANGE
        const parent = graph.getDefaultParent(), children = graph.model.getChildren(parent) || []; // NEW
        const existingGarden = children.find(cell => cell.value?.getAttribute?.('garden_module') === '1'); // NEW
        const settings = graph.__trellisStarterSettings; // CHANGE
        let saved = !!existingGarden && settings.isConfigured(existingGarden); // CHANGE
        let garden = existingGarden;
        if (!garden) {
            if (children.length) throw new Error('This page already contains objects but has no starter garden. Return to Garden Projects to review the project. Its contents were preserved.');
            const identity = ui.__trellisGardenHome?.session?.identityId;
            if (!actor || !portableLogin?.ok || !portableLogin.user?.admin || portableLogin.user.id !== actor ||
                (identity && portableLogin.user.portableIdentityId && portableLogin.user.portableIdentityId !== identity)) {
                throw new Error(users.usesProjectOwnership?.() ? 'Sign in as a Project Owner and retry garden setup.' : 'Sign in as the project admin and retry garden setup.');
            }
            if (documentReady?.managed && (documentReady.file !== file || documentReady.userId !== actor ||
                !documentReady.diagramId || documentReady.diagramId !== graph.__trellisSharedPolicy?.diagramId)) {
                setup.retryStarter = true;
                throw new Error('The editing permissions do not match this project and account. Retry or reopen the project from Garden Projects.');
            }
            presentation.diagnostic?.('starter-factory:waiting');
            const context = graph.__trellisEditContext || root.TrellisEditContext?.install(ui);
            const create = () => graph.__trellisModules.createModuleAtPoint({ x: 30, y: 40 }, 'garden', { starterAdminId: actor });
            try {
                garden = context ? context.scope('generated-content', create) : create();
                if (!garden) throw new Error('The starter garden was not added to the canvas. Retry garden setup.');
            } catch (error) {
                setup.retryStarter = true;
                presentation.diagnostic?.('starter-factory:failed');
                throw error;
            }
            presentation.diagnostic?.('starter-factory:ready');
        }
        const modules = graph.__trellisModules; // NEW
        if (!saved && existingGarden && modules.ensureGardenTeamModule && modules.ensureGardenTaskModule && modules.ensureGardenRoadmapModule) { // CHANGE
            const command = graph.__trellisRoadmapManager.runModelCommand; // NEW
            const ensure = () => { modules.ensureGardenTeamModule(garden, { insideUpdate: true }); modules.ensureGardenTaskModule(garden, { insideUpdate: true, createMainBoard: true }); modules.ensureGardenRoadmapModule(garden); }; // NEW
            if (command) command(ensure, { throwOnRejection: true }); else ensure(); // NEW
        } // NEW
        graph.setSelectionCell(garden); // NEW
        let finishing; // NEW: duplicate confirmations share the same in-flight work.
        /** Retain Settings underneath a painted, non-cancelable save cover; retries retain completed persistence. */ // NEW
        async function finishSetup() { // NEW
            const progress = presentation.handedOff ? openingOperation(ui, { starter: true, initialSave: true, saved, parentRequestId: presentation.requestId, isActive: setup.isCurrent }) : presentation; // NEW
            progress.file = file; progress.diagramId = file.__trellisLibraryProject?.diagramId; progress.beginSave(saved); // NEW
            const started = root.performance.now(), documentSkipped = saved; let outcome = 'failed'; // NEW
            progress.diagnostic('first-save:start', { documentSkipped }); // NEW
            try { // NEW
                await progress.paint(); setup.assertCurrent(); // NEW: Chromium paints the cover before capture or backend work begins.
                progress.diagnostic('first-save:paint', { durationMs: root.performance.now() - started }); // NEW
                if (!saved) { // NEW
                    const documentStarted = root.performance.now(); let documentOutcome = 'failed'; // NEW
                    try { // NEW
                        await progress.wait(new Promise((resolve, reject) => file.save(false, resolve, reject, undefined, undefined, undefined, undefined, setup))); // NEW: only the active Settings confirmation authorizes this save.
                        saved = true; documentOutcome = 'completed'; setup.assertCurrent(); // NEW
                    } finally { progress.diagnostic('first-save:document', { durationMs: root.performance.now() - documentStarted, outcome: documentOutcome }); } // NEW
                } // NEW
                progress.stage('finish'); await progress.paint(); setup.assertCurrent(); // NEW
                const setupStarted = root.performance.now(); let setupOutcome = 'failed'; // NEW
                try { // NEW
                    await progress.wait(root.trellisGardenLibrary.completeStarter({ path: file.fileObject.path })); // NEW
                    setup.assertCurrent(); setupOutcome = 'completed'; // NEW
                } finally { progress.diagnostic('first-save:setup', { durationMs: root.performance.now() - setupStarted, outcome: setupOutcome }); } // NEW
                delete file.__trellisStarterSetup; outcome = 'completed'; // NEW
            } finally { // NEW
                progress.diagnostic('first-save:total', { durationMs: root.performance.now() - started, outcome, documentSkipped }); // NEW
                if (progress !== presentation) progress.dispose(); // NEW: restore Settings and its existing Retry path on failure.
            } // NEW
        } // NEW
        setup.finish = () => { // CHANGE: library retries skip the document once its save succeeded.
            setup.assertCurrent(); // CHANGE
            return finishing ||= finishSetup().finally(() => { finishing = null; }); // NEW
        }; // CHANGE
        if (saved) { // CHANGE
            await presentation.wait(setup.finish()); presentation.handoff(); // CHANGE
        } // NEW
        else { // CHANGE
            let finish; // CHANGE
            const completed = new Promise(resolve => { finish = resolve; }); // CHANGE
            presentation.stage('settings'); // NEW
            const previous = starterPreparations.get(file); if (previous) await presentation.wait(previous.catch(() => {})); // CHANGE
            setup.assertCurrent(); // NEW
            const preparing = Promise.resolve().then(() => { setup.assertCurrent(); return settings.open(garden, setup, finish); }); // NEW
            starterPreparations.set(file, preparing); // NEW
            void preparing.finally(() => { if (starterPreparations.get(file) === preparing) starterPreparations.delete(file); }).catch(() => {}); // NEW
            await presentation.wait(preparing); // CHANGE
            if (!await completed) return false; // CHANGE
        } // CHANGE
        if (!setup.isCurrent()) return false; // CHANGE
        // Settings has closed and the starter is durable. Restore the user's
        // canvas choice only on the document that completed setup.
        graph.__trellisGeographic?.restorePreferredView?.();
        root.TrellisMapStorage?.resumeSaved?.(()=>setup.isCurrent() && ui.getCurrentFile()===file);
        graph.__trellisQuickstart?.offerFirstBed?.(garden);
        return true; // NEW
    } // NEW
    /** Retain one storage request independently of its foreground timeout and publish its late library result. */ // NEW
    async function createStarterProject(ui, draft, options) { // NEW
        if (!await mayReplace(ui) || options.isActive && !options.isActive()) return false; // NEW
        if (!draft.created && draft.projectProfile === undefined && root.TrellisProfileUI) { const profile = await root.TrellisProfileUI.current(); if (profile === null || options.isActive && !options.isActive()) return false; draft.projectProfile = profile; } // NEW: setup reads the shared personal profile without an additional review.
        const approval = replacementSnapshot(ui), state = ui.__trellisGardenHome, cache = state.projectSnapshot, login = projectLoginKey(state.session); // NEW
        return runOpening(ui, { starter: true, creating: true, isActive: options.isActive }, async operation => { // NEW
            await operation.paint(); // CHANGE: paint the creation dialog before starting storage work.
            if (!draft.created) { // NEW
                draft.request ||= root.trellisGardenLibrary.create({ name: options.name, fullImage: draft.fullImage, ...(draft.projectProfile === undefined ? {} : { projectProfile: draft.projectProfile }) }).then(created => { // NEW
                    draft.created = created; // NEW
                    if (cache === state.projectSnapshot && login === projectLoginKey(state.session) && created.entry) { // NEW
                        cache.revision = (cache.revision || 0) + 1; cache.rowVersions ||= new Map(); cache.rowVersions.set(created.entry.diagramId, cache.revision); // NEW
                        cache.libraryProjects = [...cache.libraryProjects.filter(project => project.diagramId !== created.entry.diagramId), { ...created.entry, path: created.path, source: 'library', available: true, classification: 'private' }]; // NEW
                        persistProjectSnapshot(state); // NEW
                    } // NEW
                    return created; // NEW
                }).catch(error => { draft.request = null; throw error; }); // NEW
                await operation.wait(draft.request); // NEW
            } // NEW
            return openPath(ui, draft.created.path, { approval, creating: true, initialCityId: options.initialCityId, operation }); // CHANGE
        }); // NEW
    } // NEW
    /** Cancellation precedes creation; retries reuse the exact project already created. */ // NEW
    function showCreationForm(ui, state) {
        if (!state.session || state.creating) return;
        const kind = 'project';
        if (!['all', 'private', 'shared'].includes(state.projectTab)) state.setProjectView('all');
        const retained = state.tabCreationForms[kind]; if (retained?.isConnected) { state.activeLibraryDetail = retained.closest('.trellis-project-action'); state.scopeDetails.set(state.projectScope, state.activeLibraryDetail); updateLibraryDetailVisibility(state); retained.querySelector('input')?.focus(); return; } // CHANGE
        const { panel, close } = projectActionPanel(state, 'Create Garden Project'), form = element('form', null, 'trellis-home-form'), name = input('Project name'), status = element('div', null, 'trellis-home-muted'); // CHANGE
        form.dataset.libraryCreation = kind; name.control.required = true; name.control.maxLength = 240; // CHANGE
        const submit = button('Create project', null, 'add'), actions = element('div', null, 'trellis-home-row trellis-library-form-actions'); submit.type = 'submit'; actions.append(submit, button('Cancel', close, 'close')); form.append(name.wrap, actions, status); panel.append(form); state.creationForm = form; state.tabCreationForms[kind] = form; // CHANGE
        const draft = {}, imageField = projectImageField(); form.insertBefore(imageField.host, actions); // CHANGE
        form.addEventListener('submit', async event => { // CHANGE
            event.preventDefault(); if (state.creating || !name.control.value.trim()) return; state.creating = true; submit.disabled = true; // CHANGE
            try { if (!draft.created) draft.fullImage = imageField.value(); if (await createStarterProject(ui, draft, { name: name.control.value, isActive: () => form.isConnected })) close(); } // CHANGE
            catch (error) { showFeedback(status, error.message, 'error'); if (!form.isConnected) ui.handleError(error); } // CHANGE
            finally { state.creating = false; submit.disabled = false; } // CHANGE
        }); name.control.focus(); // CHANGE
    } // CHANGE
    /** Share the existing country/region/city picker without coupling form drafts to refreshes. */
    function homeCityField(state, initial = null, options = {}) { // CHANGE: settings reuse the account picker with their captured catalog.
        const wrap = element('div', null, 'trellis-home-field'), picker = element('details', null, 'trellis-city-picker'), control = element('summary', cityLabel(initial)), popup = element('div', null, 'trellis-city-popup'), search = input('Search city, country, or region'), tree = element('div', null, 'trellis-city-tree'), status = element('p', '', 'trellis-home-muted'); // CHANGE
        let selected = initial, cities = [], loading = false; const owner = projectLoginKey(state.session); // CHANGE
        picker.setAttribute('data-project-popover', 'city'); control.setAttribute('aria-label', 'Home city'); root.Trellis?.ui?.applyButtonStyle?.(control, 'neutral'); // CHANGE
        const placeholder = options.placeholder || 'Choose a home city'; // CHANGE
        control.setAttribute('aria-label', options.label || 'Home city'); // CHANGE
        control.textContent = selected ? cityLabel(selected) : placeholder; status.setAttribute('aria-live', 'polite'); popup.append(search.wrap, tree, status); picker.append(control, popup); wrap.append(element('span', options.label || 'Home city (required)'), picker); // CHANGE
        let popupController; // NEW: onboarding deliberately retains its inline city catalog.
        function cityPopup() { // NEW
            if (!root.TrellisPopup || wrap.closest('.trellis-identity-gate')) return null; // NEW
            return popupController ||= root.TrellisPopup.create({ element: popup, owner: wrap, anchor: control, boundary: () => root.TrellisPopup.boundaryFor(control).getBoundingClientRect(), requestClose(reason) { popupController.hide(); picker.open = false; if (reason === 'escape') control.focus({ preventScroll: true }); } }); // NEW
        } // NEW
        function choose(city) { selected = city; control.textContent = cityLabel(city); control.dataset.cityId = city.cityId; popupController?.hide(); picker.open = false; drawCities(); control.focus({ preventScroll: true }); options.onChange?.(city); } // CHANGE: retain current selection markers when the dropdown reopens.
        function drawCities() { // CHANGE
            const opened = new Set([...tree.querySelectorAll('details[open]')].map(node => node.dataset.cityGroup)), query = search.control.value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(), countries = new Map(); tree.replaceChildren(); // CHANGE
            const geographicOrder = (a, b) => (a.country || 'Unknown country').localeCompare(b.country || 'Unknown country') || (a.region || 'Other regions').localeCompare(b.region || 'Other regions') || a.name.localeCompare(b.name); // CHANGE: country and region order must not depend on which city sorts first.
            for (const city of cities.filter(city => [city.name, city.region, city.country].join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(query)).sort(geographicOrder)) { // CHANGE
                const country = city.country || 'Unknown country', region = city.region || 'Other regions'; if (!countries.has(country)) countries.set(country, new Map()); const regions = countries.get(country); if (!regions.has(region)) regions.set(region, []); regions.get(region).push(city); // CHANGE
            } // CHANGE
            function lazyGroup(label, key, open, populate) { // CHANGE
                const group = element('details'); group.dataset.cityGroup = key; group.open = open; group.append(element('summary', label)); let built = false; // CHANGE
                function build() { if (group.open && !built) { built = true; populate(group); } } // CHANGE
                group.addEventListener('toggle', build); build(); return group; // CHANGE
            } // CHANGE
            for (const [country, regions] of countries) tree.append(lazyGroup(country, country, !!query || opened.has(country) || selected && (selected.country || 'Unknown country') === country, group => { // CHANGE
                for (const [region, matches] of regions) { const key = JSON.stringify([country, region]); group.append(lazyGroup(region, key, !!query || opened.has(key) || selected && (selected.country || 'Unknown country') === country && (selected.region || 'Other regions') === region, children => { // CHANGE
                    for (const city of matches) { const buttonNode = button(city.name, () => choose(city), 'neutral'); buttonNode.setAttribute('aria-label', cityLabel(city)); buttonNode.setAttribute('aria-pressed', String(String(city.cityId) === String(selected?.cityId))); children.append(buttonNode); } // CHANGE
                })); } // CHANGE
            })); // CHANGE
            if (!countries.size) tree.append(element('p', cities.length ? 'No matching cities.' : 'No cities with coordinates are available.', 'trellis-home-muted')); // CHANGE
        } // CHANGE
        async function load() { // CHANGE
            if (loading) return; loading = true; retry.disabled = true; showFeedback(status, 'Loading cities…'); // CHANGE
            try { const catalog = await (options.loadCities ? options.loadCities() : root.trellisGardenLibrary.cities()); if (owner !== projectLoginKey(state.session) || !wrap.isConnected) return; cities = catalog.cities; if (!cities.length) throw new Error('No cities are available.'); drawCities(); showFeedback(status, ''); retry.hidden = true; } // CHANGE
            catch (error) { if (wrap.isConnected && owner === projectLoginKey(state.session)) { showFeedback(status, error.message, 'error'); retry.hidden = false; } } // CHANGE
            finally { loading = false; retry.disabled = false; } // CHANGE
        } // CHANGE
        const retry = button('Retry city catalog', load, 'neutral'); retry.hidden = true; popup.append(retry); // CHANGE
        search.control.addEventListener('input', drawCities); picker.addEventListener('toggle', () => { if (picker.open) { cityPopup()?.open(); if (!cities.length) void load(); if (!popup.contains(document.activeElement)) search.control.focus({ preventScroll: true }); } else popupController?.hide(); }); // CHANGE: a delayed disclosure event must not steal focus back from a keyboard-selected result.
        popup.addEventListener('keydown', event => { if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return; const controls = [...tree.querySelectorAll('button')].filter(node => !node.closest('details:not([open])')); if (!controls.length) return; event.preventDefault(); const index = controls.indexOf(document.activeElement); controls[(index + (event.key === 'ArrowDown' ? 1 : -1) + controls.length) % controls.length].focus(); }); // CHANGE
        root.queueMicrotask(() => { if (wrap.isConnected) void load(); }); // CHANGE: catalog readiness does not depend on a delayed native toggle event.
        return { wrap, control, value() { if (!selected) throw new Error('Choose a home city.'); return selected.cityId; }, // CHANGE
            setCities(rows, id) { cities = rows; selected = rows.find(city => String(city.cityId) === String(id)) || null; control.textContent = selected ? cityLabel(selected) : placeholder; drawCities(); }, // CHANGE
            installDismissal() { const dismiss = installProjectPopovers(wrap); return () => { dismiss(); popupController?.dispose(); }; } // CHANGE: editor hosts need the same capture-phase dismissal as account forms.
        }; // CHANGE
    } // CHANGE
    /** Read the signed origin once per visit, independently of live garden listings. */
    async function renderReferenceCity(ui, state) {
        const loadingScope = root.TrellisLoading?.begin('library-load'); // NEW: explicit work owns temporary background scheduling.
        try { // NEW
            if (loadingScope) await loadingScope.ready; // NEW
 // CHANGE
        const cache = state.projectSnapshot, login = projectLoginKey(state.session), visit = state.projectVisit, revision = state.homeCityRevision || 0; // CHANGE
        if (!state.session) { state.referenceCity = null; state.referenceKey = 'signed-out'; return; } // CHANGE
        if (state.homeCityReadVisit === visit && state.homeCityReadLogin === login) return; // CHANGE
        state.homeCityReadVisit = visit; state.homeCityReadLogin = login; // CHANGE
        try { // CHANGE
            const reference = await root.trellisGardenLibrary.getReferenceCity(); if (cache !== state.projectSnapshot || login !== projectLoginKey(state.session)) return; // CHANGE
            state.referenceCity = reference.city; state.referenceKey = login; state.homeCityError = ''; drawProjects(ui, state); // CHANGE
        } catch (error) { if (cache === state.projectSnapshot && login === projectLoginKey(state.session) && revision === (state.homeCityRevision || 0)) { state.referenceKey = null; state.homeCityReadVisit = null; state.homeCityError = 'Home city unavailable: ' + error.message; showFeedback(state.projectsStatus, state.homeCityError, 'error'); } } // CHANGE
        } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
    } // CHANGE

    /** Runtime snapshots stay window-local; only public display fields survive restarts. */ // CHANGE
    function projectLoginKey(session) { return session ? session.identityId + ':' + session.generation : ''; } // CHANGE
    function projectPathKey(filename) { const normalized = String(filename || '').replace(/\\/g, '/'); return /^[a-z]:/i.test(normalized) || /Win/i.test(root.navigator?.platform || '') ? normalized.toLowerCase() : normalized; } // CHANGE
    const snapshotDefaults = () => ({ accessNotices: [], libraryProjects: [], localProjects: [], communities: [], communityRequests: [], trashedProjects: [], sectionLoads: {}, referenceCity: null, referenceData: null, localFolder: '' }); // CHANGE
    /** Keep standalone copies distinct from managed records even when they share a diagram ID. */ // NEW
    function projectRefreshKey(project) { // NEW
        return project.source === 'local' ? 'local:' + projectPathKey(project.path) : 'project:' + (project.diagramId || projectPathKey(project.path)); // NEW
    } // NEW
    /** Mark only the rows owned by the requested source/category; coalesced reads share one request. */ // NEW
    function beginRowRefresh(cache, source, options, request) { // NEW
        cache.rowRefresh ||= new Map(); const keys = [], assigned = new Set(cache.communities.flatMap(community => community.gardens.map(garden => garden.diagramId))); // NEW
        if (source === 'library') { // NEW
            const projects = [...cache.libraryProjects, ...cache.communities.flatMap(community => community.gardens.filter(garden => garden.joined))]; // NEW
            for (const project of projects) { // NEW
                const category = assigned.has(project.diagramId) ? 'communities' : project.shared || project.classification === 'shared' ? 'shared' : 'private'; // NEW
                if (options.diagramId ? project.diagramId === options.diagramId : options.reopen || !options.section || category === options.section) keys.push(projectRefreshKey(project)); // NEW
            } // NEW
        } else if (source === 'local') keys.push(...cache.localProjects.map(projectRefreshKey)); // NEW
        else if (source === 'communities') for (const community of cache.communities) { // NEW
            keys.push('community:' + community.id); for (const garden of community.gardens) if (!garden.joined) keys.push('discovery:' + community.id + ':' + garden.diagramId); // NEW
        } // NEW
        for (const key of keys) { // NEW
            const previous = cache.rowRefresh.get(key); // NEW
            if (previous?.request === request || previous?.request?.sequence > request.sequence) continue; // NEW
            cache.rowRefresh.set(key, { state: 'checking', request }); // NEW
        } // NEW
    } // NEW
    /** Publish freshness only alongside an accepted row; a newer request owns its indicator. */ // NEW
    function acceptRowRefresh(cache, key, row, response, lastKnown = false) {
        cache.rowRefresh ||= new Map(); const request = cache.refreshResults?.get(response), previous = cache.rowRefresh.get(key); // NEW
        if (!request || previous?.request?.sequence > request.sequence) return; // NEW: retained rows used by another source's reload are not a fresh response.
        cache.rowRefresh.set(key, { request, state: lastKnown || row.metadataError || row.source === 'local' && row.available === false ? 'last-known' : 'updated' });
    } // NEW
    /** A completed source may retain a discovery placeholder without publishing a current project row. */ // NEW
    function settleRowRefresh(cache, response) { // NEW
        const request = cache.refreshResults?.get(response); if (!request) return; // NEW
        for (const refresh of cache.rowRefresh?.values() || []) if (refresh.request === request && refresh.state === 'checking') refresh.state = 'last-known'; // NEW
    } // NEW
    /** Visible text carries the meaning; the dot is decorative and adds no keyboard stop. */ // NEW
    function rowRefreshIndicator(key) { // NEW
        const indicator = element('span', null, 'trellis-project-refresh'), dot = element('span', null, 'trellis-project-refresh-dot'); // NEW
        indicator.dataset.projectRefresh = key; dot.setAttribute('aria-hidden', 'true'); indicator.append(dot, element('span', 'Last-known', 'trellis-project-refresh-label')); return indicator; // NEW
    } // NEW
    /** Update status in place so checking, failure and success never rebuild a row or its controls. */ // NEW
    function updateRowRefreshIndicators(state) { // NEW
        if (!state.projectsRoot?.isConnected) return; // NEW
        for (const task of state.projectSnapshot.reads?.values() || []) { const request = task.rowRefreshRequest; if (request?.phase === 'pending') beginRowRefresh(state.projectSnapshot, request.source, request.options, request); } // NEW: rows discovered by another source inherit the matching unfinished read.
        for (const indicator of state.projectsRoot.querySelectorAll('[data-project-refresh]')) { // NEW
            if (indicator.dataset.projectRefreshState === 'access-removed') continue; // NEW
            const refresh = state.projectSnapshot.rowRefresh?.get(indicator.dataset.projectRefresh), status = refresh?.state === 'checking' && refresh.request?.phase === 'failed' ? 'last-known' : refresh?.state || 'last-known'; // NEW
            if (indicator.dataset.projectRefreshState === status) continue; // NEW
            indicator.dataset.projectRefreshState = status; indicator.querySelector('.trellis-project-refresh-label').textContent = { checking: 'Checking…', 'last-known': 'Last-known', updated: 'Updated' }[status]; // CHANGE
            const explanation = { checking: 'Refreshing this entry’s library information.', 'last-known': 'The refresh did not complete. Previously known library information is shown.', updated: 'Library information refreshed successfully. Garden saving and synchronization have their own status.' }[status]; // NEW
            // Project rows use a styled tooltip. A native title here would show the same text twice.
            if (!indicator.closest('.trellis-library-project')) indicator.title = explanation;
            indicator.setAttribute('aria-description', explanation);
            indicator.closest('.trellis-home-garden')?.querySelector('.trellis-library-open')?.setAttribute('aria-description', explanation);
        } // NEW
    } // NEW
    const PROJECT_CACHE_PREFIX = 'trellis.gardenProjects.snapshot.v1.', PROJECT_CACHE_LIMIT = 2 * 1024 * 1024; // NEW: bound synchronous storage work; persistence remains optional.
    /** Explicitly project display fields; credentials, private rosters, telemetry and live tokens never enter storage. */ // NEW
    function cachedCity(city) { // NEW
        if (!city || typeof city !== 'object') return null; const item = {}; // NEW
        for (const key of ['cityId', 'name', 'region', 'state', 'country', 'latitude', 'longitude']) if (typeof city[key] === 'string' || Number.isFinite(city[key])) item[key] = city[key]; // NEW
        return item; // NEW
    } // NEW
    function cachedGarden(value) { // NEW
        if (!value || typeof value.name !== 'string' || !(typeof value.diagramId === 'string' || typeof value.path === 'string')) throw new Error('Invalid cached garden.'); // NEW
        const result = {}; // NEW
        if (value.projectOwnership === 1) {
            result.projectOwnership = 1;
            if (projectAccess && projectAccess.role(value) && Number.isFinite(value.roleVerifiedAt)) {
                result.accessRole = projectAccess.role(value);
                result.roleVerifiedAt = value.roleVerifiedAt;
                result.roleStale = true;
            }
        }
        const displayImages = value.projectImages || value.summary?.projectImages; if (displayImages && root.TrellisProjectImages) result.projectImages = root.TrellisProjectImages.display(displayImages); // NEW: editing sources cannot enter the display cache.
        for (const key of ['diagramId', 'path', 'name', 'description', 'source', 'classification', 'projectName', 'displayName', 'suffix', 'reason']) if (typeof value[key] === 'string') result[key] = value[key]; // NEW
        for (const key of ['available', 'shared', 'starterPending', 'localOnly', 'departing', 'canRename', 'canEditImages', 'canEditSuffix', 'joined', 'locationsComplete']) if (typeof value[key] === 'boolean') result[key] = value[key]; // NEW
        for (const key of ['userCount', 'distanceKm', 'gardenModuleCount', 'summaryUpdatedAt']) if (Number.isFinite(value[key])) result[key] = value[key]; // NEW
        result.moduleCities = (Array.isArray(value.moduleCities) ? value.moduleCities : []).map(cachedCity).filter(Boolean); // CHANGE
        const userCount = value.people?.userCount ?? value.userCount; result.people = { userCount: Number.isFinite(userCount) ? userCount : null, onlineCount: null, memberKeys: [], onlineMemberKeys: [], membershipComplete: false, presenceComplete: false }; // NEW
        return result; // CHANGE: runtime row refresh status is deliberately excluded from persistence.
    } // NEW
    /** Safe display-only notice DTOs survive restart; private intent and loss evidence stay in main. */ // NEW
    function cachedAccessNotice(value) { // NEW
        if (!value || !['garden', 'community'].includes(value.entityType) || typeof value.entityId !== 'string' || typeof value.lossId !== 'string' || typeof value.display?.name !== 'string') throw new Error('Invalid access notice.'); // NEW
        const garden = cachedGarden({ ...value.display, diagramId: value.entityId }), display = {}; // NEW
        for (const key of ['name', 'description', 'classification', 'distanceKm', 'moduleCities', 'gardenModuleCount', 'locationsComplete']) if (garden[key] !== undefined) display[key] = garden[key]; // NEW
        for (const key of ['communityId', 'communityName']) if (typeof value.display[key] === 'string') display[key] = value.display[key]; // NEW
        if (value.display.homeLocation?.kind === 'city') display.homeLocation = root.TrellisProjectLocation.homeLocation(value.display.homeLocation); if (value.display.homeCity) display.homeCity = cachedCity(value.display.homeCity); // CHANGE
        if (Array.isArray(value.display.gardenIds)) display.gardenIds = value.display.gardenIds.filter(id => typeof id === 'string'); // NEW
        return { entityType: value.entityType, entityId: value.entityId, lossId: value.lossId, cycle: Number.isSafeInteger(value.cycle) ? value.cycle : 1, display, dismissed: value.dismissed === true, restored: value.restored === true, inactive: value.inactive === true, deviceOnly: value.deviceOnly === true, canRequest: value.canRequest === true, ...(typeof value.requestCommunityId === 'string' || value.requestCommunityId === null ? { requestCommunityId: value.requestCommunityId } : {}), request: value.request && typeof value.request.id === 'string' && ['queued', 'pending', 'waiting', 'approved', 'denied', 'unavailable'].includes(value.request.status) ? { id: value.request.id, status: value.request.status } : null }; // NEW
    } // NEW
    /** Causal cycles and monotone terminal states prevent late reads from resurrecting removed controls. */ // NEW
    function mergeAccessNotices(cache, incoming) { // NEW
        const notices = new Map(cache.accessNotices.map(n => [n.entityType + ':' + n.entityId + ':' + n.deviceOnly, n])); // NEW
        for (const raw of incoming || []) { // NEW
            const next = cachedAccessNotice(raw), key = next.entityType + ':' + next.entityId + ':' + next.deviceOnly, previous = notices.get(key); // NEW
            if (previous && previous.cycle > next.cycle) continue; // NEW
            if (previous?.lossId === next.lossId) { // NEW
                const order = ['queued', 'pending', 'waiting', 'approved', 'denied', 'unavailable']; // NEW
                next.dismissed ||= previous.dismissed; next.restored ||= previous.restored; next.inactive ||= previous.inactive; // CHANGE
                if (previous.request && (!next.request || order.indexOf(previous.request.status) > order.indexOf(next.request.status))) next.request = previous.request; // NEW
                if (!Object.hasOwn(raw, 'requestCommunityId')) { next.canRequest = previous.canRequest; next.requestCommunityId = previous.requestCommunityId; } // NEW
                if (!next.display.communityId && previous.display.communityId) next.display = { ...previous.display, ...next.display }; // NEW
            } // NEW
            notices.set(key, next); // NEW
        } // NEW
        cache.accessNotices = [...notices.values()]; // NEW
        for (const notice of cache.accessNotices) if (notice.entityType === 'garden' && notice.restored && !cache.accessNotices.some(other => other.entityType === 'garden' && other.entityId === notice.entityId && !other.restored && !other.inactive)) cache.accessRemoved?.delete(notice.entityId); // NEW: verified restoration releases the old opening/discovery fence before community rows merge.
    } // NEW
    /** A response naming an older loss cannot close, delete, or regroup a subsequently restored row. */ // NEW
    function staleAccessRemoval(cache, response, entityId, entityType = 'garden') { // NEW
        const removals = (response?.accessNotices || []).filter(n => n.entityType === entityType && n.entityId === entityId && !n.restored && !n.inactive); // NEW
        return removals.length > 0 && removals.every(n => !cache.accessNotices.some(current => current.lossId === n.lossId && !current.restored && !current.inactive)); // NEW
    } // NEW
    const gardenCategories = ['all', 'private', 'shared'];

    // Totals belong to the account, even when a search or tab change replaces the current page.
    function rememberGardenCounts(cache, counts) {
        if (!counts) return;
        cache.gardenCounts ||= {};
        for (const key of gardenCategories) {
            const count = counts[key];
            if (Number.isSafeInteger(count) && count >= 0) cache.gardenCounts[key] = count;
        }
    }

    /** Read a replaceable display snapshot, never a source of opening or write authority. */ // NEW
    function restoreProjectSnapshot(scope) { // NEW
        const cache = { ...snapshotDefaults(), reads: new Map() }; // NEW
        try { // NEW
            const raw = root.localStorage.getItem(PROJECT_CACHE_PREFIX + scope); if (!raw || raw.length > PROJECT_CACHE_LIMIT) return cache; // NEW
            const saved = JSON.parse(raw); if (saved.version !== 1 || saved.scope !== scope) return cache; // NEW
            const libraryProjects = saved.libraryProjects.map(cachedGarden), localProjects = saved.localProjects.map(cachedGarden); // NEW
            const communities = saved.communities.map(community => { // NEW
                if (typeof community.id !== 'string' || typeof community.name !== 'string') throw new Error('Invalid cached community.'); // NEW
                return { id: community.id, name: community.name, homeLocation: community.homeLocation, homeCity: cachedCity(community.homeCity), description: typeof community.description === 'string' ? community.description : '', gardens: community.gardens.map(cachedGarden) }; // NEW
            }); // NEW
            if (scope === 'signed-out' && (libraryProjects.length || communities.length)) return cache; // NEW
            const accessNotices = scope === 'signed-out' ? [] : (saved.accessNotices || []).map(cachedAccessNotice); // NEW
            Object.assign(cache, { accessNotices, libraryProjects, localProjects, communities, localFolder: typeof saved.localFolder === 'string' ? saved.localFolder : '' }); // CHANGE
            if (scope !== 'signed-out') rememberGardenCounts(cache, saved.gardenCounts);
            for (const kind of ['communities', 'shared', 'private']) cache.sectionLoads[kind] = { lastKnown: true, ...(Number.isFinite(saved.updatedAt?.[kind]) ? { updatedAt: saved.updatedAt[kind] } : {}) }; // NEW: local-action rows can be cached before the first full listing succeeds.
        } catch (_) { /* NEW: missing, corrupt, obsolete or unavailable storage follows ordinary loading. */ } // NEW
        return cache; // NEW
    } // NEW
    /** Persist accepted merges, including local mutations, without retaining runtime loading/error state. */ // NEW
    function persistProjectSnapshot(state) { // NEW
        const cache = state.projectSnapshot, scope = state.projectSnapshotKey; // NEW
        if (state.projectSnapshots.get(scope) !== cache) return; // NEW
        try { // NEW
            const saved = { version: 1, scope, accessNotices: scope === 'signed-out' ? [] : cache.accessNotices.map(cachedAccessNotice), libraryProjects: scope === 'signed-out' ? [] : cache.libraryProjects.map(cachedGarden), localProjects: cache.localProjects.map(cachedGarden), localFolder: cache.localFolder, communities: scope === 'signed-out' ? [] : cache.communities.map(community => ({ id: community.id, name: community.name, homeLocation: community.homeLocation, homeCity: cachedCity(community.homeCity), description: community.description, gardens: community.gardens.map(cachedGarden) })), updatedAt: {} }; // NEW
            if (scope !== 'signed-out') saved.gardenCounts = cache.gardenCounts;
            for (const kind of ['communities', 'shared', 'private']) if (Number.isFinite(cache.sectionLoads[kind]?.updatedAt)) saved.updatedAt[kind] = cache.sectionLoads[kind].updatedAt; // NEW
            const raw = JSON.stringify(saved); if (raw.length <= PROJECT_CACHE_LIMIT && raw !== cache.persisted) { root.localStorage.setItem(PROJECT_CACHE_PREFIX + scope, raw); cache.persisted = raw; } // NEW
        } catch (_) { /* NEW: quota or storage failure never prevents browsing or opening. */ } // NEW
    } // NEW
    /** Confirmed removal fences older reads and returns only the affected active document, without saving. */ // NEW
    function removeProjectAccess(ui, state, diagramId, revision = Infinity) { // NEW
        if (!state?.session || !diagramId) return; // NEW
        const cache = state.projectSnapshot, login = projectLoginKey(state.session); // NEW
        if (state.projectSnapshots.get(state.projectSnapshotKey) !== cache) return; // NEW: an unloaded window cannot publish or navigate.
        if ((cache.rowVersions?.get(diagramId) || 0) > revision) return; // NEW
        resetDirectoryPaging(state);
        cache.accessRemoved ||= new Set(); // NEW
        if (!cache.accessRemoved.has(diagramId)) { // NEW
            cache.accessRemoved.add(diagramId); cache.revision = (cache.revision || 0) + 1; cache.rowVersions ||= new Map(); cache.rowVersions.set(diagramId, cache.revision); // NEW
        } // NEW
        cache.libraryProjects = cache.libraryProjects.filter(project => project.diagramId !== diagramId); cache.localProjects = cache.localProjects.filter(project => project.diagramId !== diagramId); // NEW
        cache.communities = cache.communities.map(community => ({ ...community, gardens: community.gardens.map(garden => garden.diagramId === diagramId ? { ...garden, joined: false, canAdminister: false } : garden) })); // NEW
        const page = cache.pagedDirectory;
        if (page?.status === 'ready' && page.gardens.some(row => row.diagramId === diagramId)) {
            publishDirectoryPage(cache, { ...page, total: Math.max(0, page.total - 1) });
        }
        cache.accessNotice = 'Your access to this garden project was removed.'; persistProjectSnapshot(state); // NEW
        if (state.projectsRoot?.isConnected) { drawProjects(ui, state); updateLoadHeaders(state); } // NEW
        const operation = ui.__trellisOpenOperation; // NEW
        if (operation?.diagramId === diagramId) { operation.invalidate(); operation.dispose(); } // NEW
        const file = ui.getCurrentFile(), project = file?.__trellisLibraryProject; // NEW
        if (!project || project.diagramId !== diagramId || project.login !== login || state.accessReturn) return; // NEW
        const returning = state.accessReturn = { file, login }; // NEW
        returning.task = (async () => { // NEW
            try { // NEW
                if (file !== ui.getCurrentFile() || login !== projectLoginKey(state.session) || state.projectSnapshots.get(state.projectSnapshotKey) !== cache) return; // NEW
                ui.editor?.graph?.stopEditing?.(true); // NEW: cancel the active label instead of committing it.
                await ui.fileLoaded(null, true); // NEW: existing lifecycle closes pages, editors and watchers; no save or discard prompt.
                if (!ui.getCurrentFile() && login === projectLoginKey(state.session) && state.projectSnapshots.get(state.projectSnapshotKey) === cache) { ui.hideDialog(); showProjects(ui); updateLoadHeaders(state); } // NEW
            } catch (error) { if (login === projectLoginKey(state.session)) ui.handleError(error); } // NEW
            finally { if (state.accessReturn === returning) state.accessReturn = null; } // NEW
        })(); // NEW
    } // NEW
    function initializeProjectSnapshots(state) { // CHANGE
        state.projectSnapshots = new Map(); state.projectSnapshotKey = 'signed-out'; state.projectSnapshot = restoreProjectSnapshot('signed-out'); state.projectSnapshots.set('signed-out', state.projectSnapshot); // CHANGE
        root.addEventListener('unload', () => { state.projectSnapshots.clear(); state.projectRowNodes?.clear(); state.projectSnapshot = snapshotDefaults(); }); // CHANGE: release runtime state; accepted display fields remain in the device-local cache.
        for (const key of Object.keys(snapshotDefaults())) Object.defineProperty(state, key, { get: () => state.projectSnapshot[key], set: value => { state.projectSnapshot[key] = value; } }); // CHANGE: presentation aliases contain no DOM or form state.
    } // CHANGE
    function activateProjectSnapshot(state, session) { // CHANGE
        if (state.projectSnapshotKey === (session?.identityId || 'signed-out') && projectLoginKey(state.session) === projectLoginKey(session)) return; // CHANGE: duplicate lock/status notifications reuse the same pending entry.
        resetDirectoryPaging(state);
        root.clearTimeout(state.directorySearchTimer);
        state.projectsRoot?.__trellisProjectActionPopups?.clear();
        state.revealMatches = false;
        if (state.session && projectLoginKey(state.session) !== projectLoginKey(session)) state.libraryNavigation?.delete(state.session.identityId);
        if (state.quickstartHighlight?.identityId && state.quickstartHighlight.identityId !== session?.identityId) state.quickstartHighlight = null; // NEW
        else if (state.quickstartHighlight && session?.identityId) state.quickstartHighlight.identityId = session.identityId; // NEW: initial asynchronous identity restoration retains the caller's request.
        state.editPrompt?.(); state.editPrompt = null; for (const panel of state.libraryDetails?.values() || []) panel.remove(); state.libraryDetails?.clear(); state.managementPanels?.clear(); state.scopeDetails?.clear(); state.activeLibraryDetail = null; Object.values(state.tabCreationForms || {}).forEach(form => form?.remove()); Object.values(state.tabActionPanels || {}).forEach(panel => panel?.remove()); state.tabCreationForms = {}; state.tabActionPanels = {}; state.creationForm = null; state.actionPanel = null; state.communityDraft = null; state.communityGardenDrafts = new Map(); state.homeCityError = ''; state.referenceVersion++; // CHANGE: identity changes retire drafts and pending reference UI work.
        for (const load of Object.values(state.projectSnapshot.sectionLoads)) if (load.loading) { load.loading = false; load.attempted = load.updatedAt != null; load.task = null; } state.projectSnapshot.edits?.clear(); // CHANGE: obsolete generations may not publish; successful snapshots remain reusable.
        const key = session?.identityId || 'signed-out'; // CHANGE
        if (!state.projectSnapshots.has(key)) state.projectSnapshots.set(key, restoreProjectSnapshot(key)); // CHANGE
        state.projectSnapshotKey = key; state.projectSnapshot = state.projectSnapshots.get(key); state.projectSnapshot.reads.clear(); if (!state.referenceData) state.projectSnapshot.referenceTask = null; state.renderedRows = {}; state.projectRowNodes = new Map(); state.referenceKey = null; state.projectsVersion++; // CHANGE
        const navigation = libraryNavigation(state, session); state.projectScope = state.focus === 'create' ? 'all' : navigation.active; state.projectTab = state.projectScope.startsWith('community:') ? 'communities' : state.projectScope; state.selectedCommunityId = state.projectScope.startsWith('community:') ? state.projectScope.slice(10) : null; navigation.tabs[state.projectScope] ||= { query: '', scroll: 0 }; state.view = 'active'; state.search = navigation.tabs[state.projectScope].query; if (state.searchControl) state.searchControl.value = state.search; // CHANGE
        state.projectSnapshot.rowRefresh?.clear(); // NEW: restored identities must not inherit a previous login generation's green indicators.
    } // CHANGE
    /** Header controls and static timestamps are independent of folds and row rendering. */ // CHANGE
    function installLoadHeader(ui, state, kind, title) { // CHANGE
        const status = element('span', '', 'trellis-projects-loading'), updated = element('time', '', 'trellis-projects-updated'), reload = button('Reload', () => refreshProjects(ui, state, kind === 'all' ? { only: ['library', 'accessible'] } : { section: kind }), 'neutral'); // CHANGE: garden reloads do not scan standalone files.
        status.setAttribute('aria-live', 'polite'); status.setAttribute('data-project-loading', kind); reload.setAttribute('aria-label', 'Reload ' + ({ all: 'all gardens', communities: 'garden communities', shared: 'shared projects', private: 'private projects', local: 'standalone diagrams', requests: 'access requests', trash: 'Trash' })[kind]); // CHANGE
        for (const node of [status, updated, reload]) title.insertBefore(node, title.querySelector('.trellis-projects-toggle')); state.projectLoadHeaders[kind] = { title, status, updated, reload }; // CHANGE
    } // CHANGE
    function updateLoadHeaders(state) { // CHANGE
        for (const [kind, header] of Object.entries(state.projectLoadHeaders || {})) { // CHANGE
            const sources = ['shared', 'private', ...(root.trellisGardenCommunities ? ['communities'] : [])].map(source => state.sectionLoads[source] || {}), dates = sources.map(source => source.updatedAt).filter(value => value != null); // NEW
            const load = kind === 'all' ? { loading: sources.some(source => source.loading), lastKnown: sources.some(source => source.lastKnown), error: [...new Set(sources.map(source => source.error).filter(Boolean))].join(' · '), updatedAt: dates.length ? Math.min(...dates) : null } : state.sectionLoads[kind] || {}, busy = !!load.loading || [...(state.projectSnapshot.edits?.values() || [])].some(edit => kind === 'all' || edit.section === kind); // CHANGE: the unified list exposes failures from its underlying sources.
            header.title.setAttribute('aria-busy', String(busy)); header.reload.disabled = busy; showFeedback(header.status, busy ? load.lastKnown ? 'Last-known list · Updating…' : 'Loading…' : load.error ? (load.lastKnown ? 'Last-known list · ' : '') + 'Reload failed: ' + load.error : load.lastKnown ? 'Last-known list' : '', !busy && load.error ? 'error' : undefined); header.status.classList.toggle('is-loading', busy); // CHANGE
            const date = load.updatedAt == null ? null : new Date(load.updatedAt), fullTime = date ? date.toLocaleString() : ''; header.updated.textContent = date ? 'Updated at ' + date.toLocaleTimeString() : ''; header.updated.setAttribute('aria-label', date ? 'Updated at ' + fullTime : 'Not loaded'); header.updated.setAttribute('aria-description', fullTime); header.updated.title = fullTime; if (date) header.updated.dateTime = date.toISOString(); else header.updated.removeAttribute('datetime'); // CHANGE
        } // CHANGE
        if (state.folderLabel) { state.folderLabel.replaceChildren(element('strong', 'Diagram folder'), element('span', state.localFolder || 'No folder selected', 'trellis-home-muted')); state.folderLabel.lastElementChild.title = state.localFolder; } // CHANGE: shorten long paths visually while retaining their complete accessible text.
        if (state.projectsStatus) showFeedback(state.projectsStatus, [state.projectSnapshot.accessNotice, state.communityNotice, state.homeCityError].filter(Boolean).join(' '), state.projectSnapshot.accessNotice || state.homeCityError ? 'error' : undefined); // CHANGE: access removal remains visible after returning to the library.
        updateRowRefreshIndicators(state); // NEW
    } // CHANGE
    /** Merge selected categories and transfers; unrelated rows keep their displayed snapshot. */ // CHANGE
    function publishProjectRows(cache, gardens, section, diagramId, revision = cache.revision || 0, response) { // CHANGE
        const assigned = new Set(cache.communities.flatMap(community => community.gardens.map(garden => garden.diagramId))); // CHANGE
        const category = garden => assigned.has(garden.diagramId) ? 'communities' : garden.classification === 'shared' || garden.shared ? 'shared' : 'private'; // CHANGE
        const old = new Map(cache.libraryProjects.map(garden => [garden.diagramId || projectPathKey(garden.path), garden])), fresh = new Map(gardens.map(garden => [garden.diagramId || projectPathKey(garden.path), garden])), published = new Set(); // CHANGE
        for (const [id, garden] of old) { if ((cache.rowVersions?.get(id) || 0) > revision || staleAccessRemoval(cache, response, id)) continue; const next = fresh.get(id); if (diagramId ? garden.diagramId === diagramId : section === 'all' || category(garden) === section || next && category(next) !== category(garden)) old.delete(id); } // CHANGE
        for (const [id, garden] of fresh) { if ((cache.rowVersions?.get(id) || 0) > revision) continue; const previous = cache.libraryProjects.find(row => (row.diagramId || projectPathKey(row.path)) === id); if (diagramId ? garden.diagramId === diagramId : section === 'all' || category(garden) === section || !previous && category(garden) === 'communities' || previous && category(previous) !== category(garden)) { old.set(id, garden); published.add(garden.diagramId); cache.accessRemoved?.delete(garden.diagramId); acceptRowRefresh(cache, projectRefreshKey(garden), garden, response); } } // CHANGE
        cache.libraryProjects = [...old.values()]; cache.trashedProjects = cache.trashedProjects.filter(garden => !garden.diagramId || !published.has(garden.diagramId)); // CHANGE: an authoritative active row transfers out of cached Trash.
        settleRowRefresh(cache, response); // NEW: unrelated pending requests cannot leave an unpublished project labeled as checking.
    } // CHANGE
    /** A retained dialog gets one initial focus, including when reopening from fresh cached rows. */ // NEW
    function focusProjectRows(state) { // NEW
        const panel = state.projectsRoot; if (panel.__focused || state.confirmation) return; // CHANGE
        const create = state.focus === 'create' && state.session ? state.creationButtons.find(control => control.dataset.quickstartProjectKind === 'project' && !control.disabled) : null; // NEW: New creates a garden rather than a community.
        if (state.focus === 'create' && state.session && !create) return; // NEW: wait for the creation controls to become ready.
        if (create && !state.creationForm?.isConnected) { create.click(); panel.__focused = true; state.creationForm?.querySelector('input')?.focus({ preventScroll: true }); return; } // NEW: make the requested creation control visible before focusing.
        const visible = [state.allRows, state.communitiesRows, state.sharedRows, state.privateRows, state.localRows].filter(Boolean).flatMap(rows => [...rows.querySelectorAll('button:not(:disabled):not([data-empty-action])')]).find(control => !control.closest('[hidden]') && !control.closest('details:not([open])')); // CHANGE: the default unified list receives the same initial keyboard focus as the category lists.
        if (!visible && state.focus !== 'create' && Object.values(state.sectionLoads).some(load => load.loading)) return; panel.__focused = true; // CHANGE
        (create || visible || state.projectTabs[state.projectScope] || state.projectTabs[state.projectTab])?.focus({ preventScroll: true }); // CHANGE
    } // NEW
    const pagedDirectoryEnabled = () => root.TrellisSyncContract?.community >= 3 && !!root.trellisGardenCommunities?.browse; // NEW
    const directorySections = [...gardenCategories, 'communities'];
    const isDirectoryScope = scope => directorySections.includes(scope) || scope.startsWith('community:');

    /** A page, its community groups and the display cache must reference the same accepted rows. */
    function publishDirectoryPage(cache, page) {
        // A previously prepared or late page cannot re-enable a revoked project.
        const removed = new Set(cache.accessRemoved);
        for (const notice of cache.accessNotices) {
            if (notice.entityType === 'garden' && !notice.restored && !notice.inactive) removed.add(notice.entityId);
        }
        const gardens = page.gardens.filter(row => !removed.has(row.diagramId) || (row.catalogOnly && !row.joined));
        const byId = new Map(gardens.map(row => [row.diagramId, row]));
        const communities = page.communities.map(group => ({
            ...group, gardens: group.gardens.map(row => byId.get(row.diagramId)).filter(Boolean)
        }));
        cache.pagedDirectory = { ...page, gardens, communities };
        rememberGardenCounts(cache, page.counts);
        cache.communities = communities;
        cache.libraryProjects = gardens.filter(row => !row.catalogOnly);
    }

    function directoryDisplayRow(row) {
        if (row.catalogOnly) return row;
        // Directory metadata can lag the local document and does not include a personal suffix.
        const name = row.displayName && (row.suffix || row.canRename) ? row.displayName : row.name;
        const projectImages = row.available && row.canEditImages && !row.metadataError && row.summary?.projectImages;
        return { ...row, name, ...(projectImages ? { projectImages } : {}) };
    }

    /** Update the visible page and its grouped copies from a confirmed write. Browse owns sorting, filters and pagination. */
    async function refreshManagedProject(ui, state, diagramId, change = {}) {
        const cache = state.projectSnapshot;
        if (!pagedDirectoryEnabled() || !state.session) {
            const only = change.trash ? ['trash', 'library'] : change.images ? ['library', 'communities'] : ['library'];
            return refreshProjects(ui, state, { only, diagramId });
        }
        resetDirectoryPaging(state);
        const page = cache.pagedDirectory;
        const row = page?.status === 'ready' && page.gardens.find(item => item.diagramId === diagramId && !item.catalogOnly);
        if (row && change.remove) {
            const counts = { ...page.counts };
            const category = row.communityId ? 'communities' : row.shared || row.classification === 'shared' ? 'shared' : 'private';
            for (const kind of ['all', category]) if (counts[kind]) counts[kind]--;
            publishDirectoryPage(cache, { ...page, counts, total: Math.max(0, page.total - 1), gardens: page.gardens.filter(item => item !== row) });
        } else if (row && change.fields) {
            const next = { ...row, ...change.fields };
            if (change.images && row.summary) next.summary = { ...row.summary, projectImages: next.projectImages };
            publishDirectoryPage(cache, { ...page, gardens: page.gardens.map(item => item === row ? next : item) });
        }
        if (change.restore) cache.trashedProjects = cache.trashedProjects.filter(row => row.diagramId !== diagramId);
        state.projectPreviews?.dispose(); state.projectPreviews = null;
        persistProjectSnapshot(state);
        if (!state.projectsRoot?.isConnected) return;
        if (row && change.fields?.departing) {
            // A read started before the leave request must not undo its pending state.
            state.directorySequence++;
            for (const kind of directorySections) cache.sectionLoads[kind].loading = false;
            drawProjects(ui, state); updateLoadHeaders(state); return;
        }
        const tasks = [refreshPagedProjects(ui, state, { reconcile: true })];
        if (change.trash) tasks.push(refreshProjects(ui, state, { only: ['trash'] }));
        await Promise.all(tasks);
    }

    function markDirectoryRows(cache, status) {
        for (const [key, refresh] of cache.rowRefresh || []) {
            if (refresh.request?.source !== 'directory') continue;
            if (status) refresh.state = status;
            else cache.rowRefresh.delete(key);
        }
    }

    // Only accepted, displayed results own refresh indicators or enter the saved snapshot.
    function acceptDirectoryPage(state, page) {
        const cache = state.projectSnapshot;
        mergeAccessNotices(cache, page.accessNotices);
        publishDirectoryPage(cache, { ...page, gardens: page.gardens.map(directoryDisplayRow) });

        const request = { source: 'directory', phase: 'complete', sequence: cache.refreshSequence = (cache.refreshSequence || 0) + 1 };
        cache.refreshResults ||= new WeakMap();
        cache.refreshResults.set(page, request);
        markDirectoryRows(cache, null);
        const stale = new Set();
        for (const community of page.communities) {
            if (community.lastKnown) stale.add(community.id);
            acceptRowRefresh(cache, 'community:' + community.id, community, page, community.lastKnown);
        }
        for (const garden of cache.pagedDirectory.gardens) {
            const key = garden.catalogOnly && !garden.joined
                ? 'discovery:' + garden.communityId + ':' + garden.diagramId : projectRefreshKey(garden);
            acceptRowRefresh(cache, key, garden, page, stale.has(garden.communityId) || (garden.catalogOnly && garden.joined));
        }
        while (state.projectRowNodes.size > 120) state.projectRowNodes.delete(state.projectRowNodes.keys().next().value);
        persistProjectSnapshot(state);
    }

    /** Rebuild an obsolete cursor once, stopping at the last surviving page. Only foreground reads advance indexing. */
    async function readDirectoryPage(scope, search, stack, active, progress, prepared, choices) {
        let depth = stack.length;
        let rebuilding = false;
        while (active()) {
            const cursor = stack.at(-1);
            let result;
            try {
                if (prepared) {
                    const response = await prepared;
                    prepared = null;
                    if (response.error) throw response.error;
                    if (response.result.status === 'deferred') continue;
                    result = response.result;
                } else {
                    result = await root.trellisGardenCommunities.browse({ view: scope, search, cursor, ...choices });
                }
            } catch (error) {
                if (error.code !== 'PROOF_ROOT_CHANGED' || !cursor || rebuilding) throw error;
                // Signed directory cursors bind the entire role and search order. A
                // changed root can move the first match across every page.
                if (cursor.queryHash) depth = 1;
                stack = [null];
                rebuilding = true;
                continue;
            }
            if (!active()) return;
            if (result.status === 'indexing') {
                progress?.(result.progress);
                await new Promise(resolve => root.setTimeout(resolve, 0));
                continue;
            }
            if (result.errors?.length) throw new Error(result.errors.join(' · '));
            if (result.status === 'ready' && rebuilding && stack.length < depth && result.next) {
                stack = [...stack, result.next];
                continue;
            }
            return { page: { ...result, scope, search, stack, choices }, rebuilding };
        }
    }

    // Adjacent pages belong to a single visit, query and displayed page. Never chain reads from an unseen result.
    function resetDirectoryPaging(state) {
        const paging = state.directoryPaging;
        if (!paging) return;
        state.directoryPaging = null;
        paging.cancel?.();
        if (paging.pending || paging.failed) updateDirectoryControls(state);
    }

    function prepareDirectoryPaging(state, previous = null, next = null) {
        resetDirectoryPaging(state);
        const page = state.projectSnapshot.pagedDirectory;
        const paging = state.directoryPaging = { previous, next };
        if (next || !page.next || state.projectScope !== page.scope) return;
        const start = async () => {
            // Let an obsolete request finish before scheduling more speculative work.
            if (state.directoryPrefetch) await state.directoryPrefetch;
            if (paging !== state.directoryPaging || paging.pending || paging.failed || !state.projectsRoot?.isConnected) return;
            const request = Promise.resolve().then(() => root.trellisGardenCommunities.browse({
                view: page.scope, search: page.search, cursor: page.next, prefetch: true, ...page.choices
            })).then(result => ({ result }), error => ({ error }));
            state.directoryPrefetch = paging.request = request;
            const { result, error } = await request;
            if (state.directoryPrefetch === request) state.directoryPrefetch = null;
            paging.request = null;
            if (state.directoryPaging !== paging || paging.pending) return;
            if (error?.code === 'PROOF_ROOT_CHANGED') paging.previous = null;
            if (result?.status === 'ready' && !result.errors?.length) {
                paging.next = { ...result, choices: page.choices, scope: page.scope, search: page.search, stack: [...page.stack, page.next].slice(-64) };
            }
        };
        if (root.requestIdleCallback) {
            const id = root.requestIdleCallback(start);
            paging.cancel = () => root.cancelIdleCallback(id);
        } else {
            const id = root.setTimeout(start, 0);
            paging.cancel = () => root.clearTimeout(id);
        }
    }

    function updateDirectoryControls(state) {
        const controls = state[state.projectTab + 'Rows']?.querySelector('.trellis-directory-pages');
        if (!controls) return;
        const page = state.projectSnapshot.pagedDirectory, paging = state.directoryPaging;
        if (page?.status !== 'ready') return;
        const pending = paging?.pending, failed = paging?.failed;
        const busy = !!pending || !!state.sectionLoads.all?.loading;
        controls.querySelector('[data-direction="previous"]').disabled = busy || page.stack.length < 2;
        controls.querySelector('[data-direction="next"]').disabled = busy || !page.next;
        controls.querySelector('[data-direction="retry"]').hidden = !failed;
        showFeedback(controls.querySelector('[role="status"]'), pending ? 'Loading ' + pending + ' page…'
            : failed ? 'Couldn’t load the ' + failed + ' page.' : '', failed ? 'error' : undefined);
    }

    async function turnDirectoryPage(ui, state, direction) {
        const cache = state.projectSnapshot, current = cache.pagedDirectory;
        const paging = state.directoryPaging ||= {};
        if (paging.pending || state.sectionLoads.all?.loading || current?.status !== 'ready' ||
            current.scope !== state.projectScope || current.search !== state.search) return;
        const forward = direction === 'next';
        if (forward ? !current.next : current.stack.length < 2) return;
        const active = () => paging === state.directoryPaging && cache === state.projectSnapshot &&
            current === cache.pagedDirectory && state.projectsRoot?.isConnected && state.projectScope === current.scope && state.search === current.search;
        const focus = document.activeElement?.closest('.trellis-directory-pages');
        paging.cancel?.();
        paging.failed = null;
        let destination = paging[direction], rebuilding = false;
        if (!destination) {
            paging.pending = direction;
            updateDirectoryControls(state);
            const stack = forward ? [...current.stack, current.next].slice(-64) : current.stack.slice(0, -1);
            const loading = root.TrellisLoading?.begin('library-load');
            const prepared = forward && paging.request;
            try {
                if (loading) await loading.ready;
                const read = await readDirectoryPage(current.scope, current.search, stack, active, null, prepared, current.choices);
                if (!active()) return;
                if (read.page.status !== 'ready') throw new Error('The directory is not ready.');
                ({ page: destination, rebuilding } = read);
            } catch (error) {
                if (!active()) return;
                paging.pending = null;
                paging.failed = direction;
                updateDirectoryControls(state);
                if (focus && document.activeElement === document.body) focus.querySelector('[data-direction="retry"]')?.focus({ preventScroll: true });
                return;
            } finally {
                if (loading) void loading.finish().catch(() => {});
            }
        }
        if (!active()) return;
        const restoreFocus = focus && (focus.contains(document.activeElement) || document.activeElement === document.body);
        paging.pending = null;
        acceptDirectoryPage(state, destination);
        const neighbor = rebuilding || current.root !== destination.root ? null : current;
        prepareDirectoryPaging(state, forward ? neighbor : null, forward ? null : neighbor);
        drawProjects(ui, state);
        if (restoreFocus) {
            const host = state[state.projectTab + 'Rows'];
            const target = host.querySelector('[data-direction="' + direction + '"]:enabled') ||
                host.querySelector('.trellis-directory-pages button:enabled:not([hidden])') || state.searchControl;
            target.focus({ preventScroll: true });
        }
    }

    function directoryControls(ui, state) {
        const controls = element('div', null, 'trellis-directory-pages');
        const control = (label, direction) => {
            const node = button(label, () => {
                const target = direction === 'retry' ? state.directoryPaging?.failed : direction;
                if (target) requestProjectImageNavigation(ui, state, () => turnDirectoryPage(ui, state, target));
            });
            node.dataset.direction = direction;
            return node;
        };
        const status = element('span', '', 'trellis-home-muted');
        status.setAttribute('role', 'status');
        controls.append(control('Previous page', 'previous'), status, control('Retry', 'retry'), control('Next page', 'next'));
        return controls;
    }

    /** Initial visits, explicit reloads and edits refresh the directory. Paging keeps its own progress and errors. */
    async function refreshPagedProjects(ui, state, options = {}) {
        const cache = state.projectSnapshot, previous = cache.pagedDirectory, origin = state.projectScope, panel = state.projectsRoot;
        // A restore runs in Trash. Refresh the last garden page and counts without navigating away.
        const scope = isDirectoryScope(origin) ? origin : previous?.scope || 'all';
        const search = libraryNavigation(state).tabs[scope]?.query || '', login = projectLoginKey(state.session);
        const choices = directoryChoices(state);
        const sameChoices = JSON.stringify(choices) === JSON.stringify(previous?.choices);
        // Session restoration and the account panel can both announce the same visit.
        const visit = cache.sectionLoads.all;
        if (sameChoices && options.reopen && visit?.visit === state.projectVisit && visit.login === login &&
            previous?.scope === scope && previous.search === search) return;
        resetDirectoryPaging(state);
        const loadingScope = root.TrellisLoading?.begin('library-load');
        const sequence = state.directorySequence = (state.directorySequence || 0) + 1;
        const active = () => !!root.document && panel.isConnected && panel === state.projectsRoot && cache === state.projectSnapshot &&
            origin === state.projectScope && search === (libraryNavigation(state).tabs[scope]?.query || '') &&
            login === projectLoginKey(state.session) && sequence === state.directorySequence;
        const retain = sameChoices && options.reconcile && previous?.scope === scope && previous.search === search && previous.status === 'ready';
        const stack = retain ? previous.stack : [null];
        try {
            if (!retain) cache.pagedDirectory = { scope, search, status: 'loading', stack, choices };
            else markDirectoryRows(cache, 'checking');
            for (const kind of directorySections) cache.sectionLoads[kind] = { ...cache.sectionLoads[kind], attempted: true, loading: true, error: '', login, visit: state.projectVisit };
            drawProjects(ui, state);
            updateLoadHeaders(state);
            if (loadingScope) await loadingScope.ready;
            const read = await readDirectoryPage(scope, search, stack, active, progress => {
                if (!retain) { cache.pagedDirectory.progress = progress; drawProjects(ui, state); }
            }, null, choices);
            if (!active()) return;
            const { page } = read;
            if (page.status === 'ready') {
                acceptDirectoryPage(state, page);
                prepareDirectoryPaging(state);
                // Pending access belongs to the account, independently of the directory page or its cursor.
                if ((scope.startsWith('community:') || page.gardens.some(row => row.joined === false)) && root.trellisGardenCommunities?.listRequests && cache.sectionLoads.requests?.visit !== state.projectVisit) {
                    void refreshProjects(ui, state, { only: ['requests'], reopen: true });
                }
            } else if (retain) throw new Error('Waiting for directory evidence. Reload to retry.');
            else cache.pagedDirectory = page;
        } catch (error) {
            if (active()) {
                if (!retain) cache.pagedDirectory = { ...cache.pagedDirectory, status: 'failed', reason: error.message };
                else markDirectoryRows(cache, 'last-known');
                for (const kind of directorySections) cache.sectionLoads[kind].error = error.message;
            }
        } finally {
            if (sequence === state.directorySequence && cache === state.projectSnapshot) {
                for (const kind of directorySections) {
                    const load = cache.sectionLoads[kind];
                    load.loading = false;
                    if (active() && !load.error && cache.pagedDirectory.status === 'ready') load.updatedAt = Date.now();
                    load.lastKnown = !!cache.pagedDirectory.lastKnown || !!(retain && load.error);
                }
                if (active()) { drawProjects(ui, state); updateLoadHeaders(state); focusProjectRows(state); }
            }
            if (loadingScope) await loadingScope.finish().catch(() => {});
        }
    }
    /** Only the selected page is rendered; roots and query-bound cursors control both directions. */ // NEW
    function drawPagedProjects(ui, state) { // NEW
        const page = state.projectSnapshot.pagedDirectory, scope = state.projectScope, query = libraryNavigation(state).tabs[scope]?.query || '', host = state[state.projectTab + 'Rows'];
        if (!page || page.scope !== scope || page.search !== query || page.status !== 'ready') { host.replaceChildren(); const progress = page?.progress?.reduce((result, source) => ({ indexed: result.indexed + source.indexed, total: result.total + source.total }), { indexed: 0, total: 0 }), message = page?.status === 'failed' ? page.reason : page?.status === 'pending' ? 'Waiting for directory evidence. Reload to retry.' : progress ? 'Indexing garden metadata… ' + progress.indexed + ' of ' + progress.total : 'Loading gardens…'; host.append(element('p', message, 'trellis-home-muted')); return; } // NEW
        updateBrowseChoices(state, page.otherMatches);
        if (state.projectTab === 'communities') { host.replaceChildren(); const communities = page.communities.filter(community => !state.selectedCommunityId || community.id === state.selectedCommunityId); drawCommunityGroups(ui, state, page.gardens, communities, true); } // NEW
        else {
            // Detaching even a cached row closes its native popover. Keep unchanged results mounted
            // while a background status update refreshes counts, indicators or paging controls.
            const entries = page.gardens.map(project => project.catalogOnly
                ? communityListingRow(ui, state, page.communities.find(group => group.id === project.communityId), project, state.projectTab)
                : projectRow(ui, state, project, state.projectTab));
            const mounted = host.querySelectorAll(':scope > .trellis-library-entries > .trellis-home-garden');
            if (!entries.length || mounted.length !== entries.length || entries.some((row, index) => row !== mounted[index])) {
                const columns = element('div', null, 'trellis-library-column-headings');
                columns.setAttribute('aria-hidden', 'true');
                for (const label of ['Garden', 'Access', 'Location', 'Actions']) columns.append(element('span', label));
                const rows = element('div', null, 'trellis-library-entries');
                rows.append(...entries);
                host.replaceChildren(columns, rows);
            }
            if (!page.gardens.length) host.append(page.total === 0
                ? gardenEmptyMessage(ui, state, state.projectTab, query.trim())
                : element('p', 'No gardens on this page.', 'trellis-home-muted'));
        }
        sectionCount(state, state.projectTab, page.gardens.length, page.total, 'projects'); // NEW
        const controls = host.querySelector('.trellis-directory-pages');
        if (page.next || page.stack.length > 1) {
            if (!controls) host.append(directoryControls(ui, state));
            updateDirectoryControls(state);
        } else controls?.remove();
        updateRowRefreshIndicators(state);
    } // NEW
    /** Each visit refreshes once; pending reads and duplicate identity renders share the same work. */ // CHANGE
    async function refreshProjects(ui, state, options = {}) {
        const loadingScope = root.TrellisLoading?.begin('library-load'); // NEW: explicit work owns temporary background scheduling.
        try { // NEW
            // CHANGE: publish loading state synchronously; each data read still waits for native activation.
 // CHANGE
        if (!state.projectsRoot?.isConnected) return; // CHANGE
        state.creationButtons.forEach(control => { control.disabled = !state.session; });
        if (pagedDirectoryEnabled() && state.session && isDirectoryScope(state.projectScope) && !options.diagramId && (!options.only || options.only.some(source => ['library', 'communities'].includes(source)))) return await refreshPagedProjects(ui, state, options);
        if (options.section || options.only) { state.projectPreviews?.dispose(); state.projectPreviews = null; } // NEW: explicit reloads and mutations refresh saved previews, while view switches reuse them.
        const cache = state.projectSnapshot, login = projectLoginKey(state.session), identityId = state.session?.identityId; // CHANGE
        const valid = () => !!root.document && cache === state.projectSnapshot && login === projectLoginKey(state.session); // CHANGE: a disposed renderer cannot publish a late background result. // CHANGE
        const render = () => { if (!valid()) return; persistProjectSnapshot(state); if (state.projectsRoot?.isConnected) { drawProjects(ui, state); updateLoadHeaders(state); focusProjectRows(state); } }; // CHANGE
        if (options.only?.includes('local')) cache.reads.delete('local'); if (options.only?.includes('trash')) cache.reads.delete('trash'); // CHANGE: post-mutation reads cannot reuse observations from before that mutation.
        if (!options.reopen && (['shared', 'communities'].includes(options.section) || options.only?.includes('library')) && !cache.referenceData) cache.referenceTask = null;
        if (!state.referenceKey) renderReferenceCity(ui, state);
        function read(key, action, source, scope = options) { // CHANGE: coalesced data reads also own one runtime freshness generation.
            if (!cache.reads.has(key)) { // CHANGE
                const started = root.performance.now(), request = source ? { source, options: scope, sequence: cache.refreshSequence = (cache.refreshSequence || 0) + 1, phase: 'pending' } : null; // NEW
                const task = Promise.resolve(loadingScope?.ready).then(() => { if (!valid()) throw OPEN_CANCELED; return action(); }).then(result => { // CHANGE: an obsolete identity cannot begin a newly activated read. // NEW
                    if (request) { request.phase = result.errors?.length ? 'failed' : 'complete'; cache.refreshResults ||= new WeakMap(); cache.refreshResults.set(result, request); } return result; // NEW
                }, error => { if (request) request.phase = 'failed'; throw error; }).finally(() => { // CHANGE
                    root.TrellisGardenHomeTiming?.({ phase: 'read:' + key, milliseconds: root.performance.now() - started }); if (cache.reads.get(key) === task) cache.reads.delete(key); if (valid()) updateRowRefreshIndicators(state); // CHANGE
                }); // NEW
                task.rowRefreshRequest = request; cache.reads.set(key, task); // NEW
            } // NEW
            const task = cache.reads.get(key); if (valid() && task.rowRefreshRequest?.phase === 'pending') { beginRowRefresh(cache, task.rowRefreshRequest.source, scope, task.rowRefreshRequest); updateRowRefreshIndicators(state); } return task; // NEW
        } // CHANGE
        const library = () => read('library:' + (options.diagramId || ''), async () => { // CHANGE
            const revision = cache.revision || 0, result = identityId ? await root.trellisGardenLibrary.list(options.diagramId ? { diagramId: options.diagramId } : undefined) : { gardens: [] }; // NEW
            if (valid()) { mergeAccessNotices(cache, result.accessNotices); for (const diagramId of result.accessRemovedDiagramIds || []) if (!staleAccessRemoval(cache, result, diagramId)) removeProjectAccess(ui, state, diagramId, revision); } return result; // CHANGE
        }, 'library'); // CHANGE
        const trash = () => read('trash', () => root.trellisGardenLibrary.listTrash?.() || { gardens: [] }); // CHANGE
        async function trashTransfers() { // CHANGE: distinguish restored managed gardens from purged records with targeted reads.
            const result = await trash(); if (!valid()) return result; const key = garden => garden.trashId || garden.diagramId || projectPathKey(garden.originalPath || garden.path), retained = new Set(result.gardens.map(key)), removed = cache.trashedProjects.filter(garden => !retained.has(key(garden))); // CHANGE
            const managed = removed.filter(garden => garden.source !== 'local' && garden.diagramId), local = removed.filter(garden => garden.source === 'local'); // CHANGE
            const restored = await Promise.all(managed.map(garden => read('restored:' + garden.diagramId, () => root.trellisGardenLibrary.list({ diagramId: garden.diagramId }), 'library', { diagramId: garden.diagramId }))); const standalone = local.length ? await read('local', () => root.trellisGardenLibrary.listLocal(), 'local') : null; // CHANGE: the Trash read has completed recovery before this standalone scan.
            return { ...result, restored, standalone, removedLocal: local, errors: [...(result.errors || []), ...restored.flatMap(value => value.errors || []), ...(standalone?.errors || [])] }; // CHANGE: retain each accepted response's freshness generation through the transfer.
        } // CHANGE
        async function editProject() { // CHANGE: publish a targeted local edit independently of an older section read.
            cache.revision = (cache.revision || 0) + 1; cache.rowVersions ||= new Map(); cache.rowVersions.set(options.diagramId, cache.revision); cache.edits ||= new Map(); // CHANGE
            const row = cache.libraryProjects.find(garden => garden.diagramId === options.diagramId), section = cache.communities.some(community => community.gardens.some(garden => garden.diagramId === options.diagramId)) ? 'communities' : row?.classification === 'shared' || row?.shared ? 'shared' : 'private', edit = { section, revision: cache.revision }; cache.edits.set(options.diagramId, edit); if (state.projectsRoot?.isConnected) updateLoadHeaders(state); // CHANGE
            try { const result = await read('edit:' + options.diagramId + ':' + edit.revision, () => root.trellisGardenLibrary.list({ diagramId: options.diagramId }), 'library'); if (!valid() || cache.edits.get(options.diagramId) !== edit) return; mergeAccessNotices(cache, result.accessNotices); for (const diagramId of result.accessRemovedDiagramIds || []) if (!staleAccessRemoval(cache, result, diagramId)) removeProjectAccess(ui, state, diagramId, edit.revision); if (result.errors?.length) throw new Error(result.errors.join(' · ')); publishProjectRows(cache, result.gardens, section, options.diagramId, edit.revision, result); } // CHANGE
            catch (error) { if (valid()) { cache.sectionLoads[section] ||= {}; cache.sectionLoads[section].error = error.message; } } // CHANGE
            finally { if (valid() && cache.edits.get(options.diagramId) === edit) { cache.edits.delete(options.diagramId); render(); } } // CHANGE
        } // CHANGE
        async function load(kind) { // CHANGE
            const previous = cache.sectionLoads[kind] || {}, visit = state.projectVisit; if (previous.loading && !options.only) { previous.visit = visit; return previous.task; } if (options.reopen && previous.attempted && previous.visit === visit && previous.login === login) return; // CHANGE
            const load = cache.sectionLoads[kind] = { ...previous, visit, login, attempted: true, loading: true, error: '', lastKnown: ['communities', 'shared', 'private', 'local'].includes(kind) && (previous.updatedAt != null || previous.lastKnown === true) }, started = root.performance.now(), revision = cache.revision || 0; if (state.projectsRoot?.isConnected) { updateLoadHeaders(state); drawProjects(ui, state); } // CHANGE: retire empty-state creation actions as soon as their source starts loading.
            const task = (async () => { // CHANGE
                try { // CHANGE
                    let result, communityProjects; // CHANGE
                    if (kind === 'shared' || kind === 'private') result = await library(); // CHANGE: managed refreshes no longer own standalone scanning or its errors.
                    else if (kind === 'local') result = await read('local', async () => { await trash(); return root.trellisGardenLibrary.listLocal(); }, 'local'); // CHANGE: recover standalone Trash moves before scanning the folder.
                    else if (kind === 'communities') { const reads = await Promise.all([identityId && root.trellisGardenCommunities ? read('communities', () => root.trellisGardenCommunities.list(), 'communities') : { communities: [] }, !options.reopen && identityId ? library() : null]); result = reads[0]; communityProjects = reads[1]; } // CHANGE: visit refreshes publish communities independently; explicit reloads resolve grouping transfers together.
                    else if (kind === 'requests') result = identityId && root.trellisGardenCommunities ? await root.trellisGardenCommunities.listRequests() : { requests: [] }; // CHANGE
                    else result = await trashTransfers(); // CHANGE
                    if (!valid() || cache.sectionLoads[kind] !== load) return; // CHANGE
                    if (result.errors?.length || communityProjects?.errors?.length) throw new Error([...(result.errors || []), ...(communityProjects?.errors || [])].join(' · ')); // CHANGE
                    if (kind === 'shared' || kind === 'private') publishProjectRows(cache, result.gardens, options.reopen ? 'all' : kind, options.diagramId, revision, result); // CHANGE
                    else if (kind === 'local') { // NEW: standalone results and load status are independent of managed projects.
                        cache.localProjects = result.gardens; cache.localFolder = result.folder || ''; // NEW
                        for (const diagram of cache.localProjects) acceptRowRefresh(cache, projectRefreshKey(diagram), diagram, result); settleRowRefresh(cache, result); // NEW
                        const paths = new Set(result.gardens.map(diagram => projectPathKey(diagram.path))); cache.trashedProjects = cache.trashedProjects.filter(diagram => diagram.source !== 'local' || !paths.has(projectPathKey(diagram.originalPath || diagram.restorePath))); // NEW
                    } // NEW
                    else if (kind === 'communities') { // CHANGE
                        mergeAccessNotices(cache, result.accessNotices); // NEW
                        for (const notice of result.accessNotices || []) if (notice.entityType === 'garden' && !notice.restored && !notice.inactive && cache.accessNotices.some(n => n.lossId === notice.lossId && !n.restored && !n.inactive)) removeProjectAccess(ui, state, notice.entityId, revision); // NEW: verified directory loss also fences an opening before the garden replica catches up.
                        const retainedGroups = cache.communities.filter(community => staleAccessRemoval(cache, result, community.id, 'community') && !result.communities.some(row => row.id === community.id)); // NEW
                        const before = new Set(cache.communities.flatMap(community => community.gardens.map(garden => garden.diagramId))); cache.communities = result.communities.map(community => ({ ...community, gardens: community.gardens.map(garden => staleAccessRemoval(cache, result, garden.diagramId) ? { ...garden, joined: cache.libraryProjects.some(row => row.diagramId === garden.diagramId) } : cache.accessRemoved?.has(garden.diagramId) ? { ...garden, joined: false, canAdminister: false } : garden) })); // CHANGE: stale community proofs cannot reinstate revoked access.
                        cache.communities.push(...retainedGroups); // NEW
                        for (const community of cache.communities) { acceptRowRefresh(cache, 'community:' + community.id, community, result); for (const garden of community.gardens) if (!garden.joined) acceptRowRefresh(cache, 'discovery:' + community.id + ':' + garden.diagramId, garden, result); } settleRowRefresh(cache, result); // NEW
                        const after = new Set(cache.communities.flatMap(community => community.gardens.map(garden => garden.diagramId))); // CHANGE
                        if (communityProjects) { const affected = new Set([...before, ...after].filter(id => (cache.rowVersions?.get(id) || 0) <= revision && !staleAccessRemoval(cache, communityProjects, id))); cache.libraryProjects = [...cache.libraryProjects.filter(row => !affected.has(row.diagramId)), ...communityProjects.gardens.filter(row => affected.has(row.diagramId))]; for (const garden of communityProjects.gardens.filter(row => affected.has(row.diagramId))) acceptRowRefresh(cache, projectRefreshKey(garden), garden, communityProjects); settleRowRefresh(cache, communityProjects); } // CHANGE: publish transfers without refreshing unrelated metadata or overwriting newer local edits.
                        for (const community of cache.communities) for (const garden of community.gardens) if (garden.joined && (cache.rowVersions?.get(garden.diagramId) || 0) <= revision) { const { name, people, distanceKm, moduleCities, gardenModuleCount, locationsComplete } = garden; cache.libraryProjects = cache.libraryProjects.map(row => row.diagramId === garden.diagramId ? { ...row, name, people, distanceKm, moduleCities, gardenModuleCount, locationsComplete } : row); } // CHANGE: community proof fields do not become project membership or action state.
                    } else if (kind === 'requests') { cache.communityRequests = result.requests; for (const notice of cache.accessNotices) { const request = result.requests.find(r => r.id === notice.request?.id); if (request) mergeAccessNotices(cache, [{ ...notice, request: { id: request.id, status: request.status } }]); } } else { // CHANGE
                        cache.trashedProjects = result.gardens; const ids = new Set(result.gardens.map(garden => garden.diagramId).filter(Boolean)), paths = new Set(result.gardens.map(garden => projectPathKey(garden.originalPath || garden.restorePath || garden.path)).filter(Boolean)); // CHANGE
                        cache.libraryProjects = cache.libraryProjects.filter(garden => !ids.has(garden.diagramId)); cache.localProjects = cache.localProjects.filter(garden => !ids.has(garden.diagramId) && !paths.has(projectPathKey(garden.path)));
                        // Empty community headers still own navigation in the paginated directory.
                        if (!pagedDirectoryEnabled()) cache.communities = cache.communities.map(community => ({ ...community, gardens: community.gardens.filter(garden => !ids.has(garden.diagramId)) })).filter(community => community.gardens.length);
                        for (const response of result.restored) for (const garden of response.gardens) publishProjectRows(cache, [garden], 'trash', garden.diagramId, revision, response); // CHANGE
                        if (result.standalone) { const known = new Set(cache.localProjects.map(garden => projectPathKey(garden.path))), affected = new Set(result.removedLocal.map(garden => projectPathKey(garden.originalPath || garden.restorePath))), incoming = result.standalone.gardens.filter(garden => affected.has(projectPathKey(garden.path)) || !known.has(projectPathKey(garden.path))); cache.localProjects = [...cache.localProjects.filter(garden => !affected.has(projectPathKey(garden.path))), ...incoming]; for (const garden of incoming) acceptRowRefresh(cache, projectRefreshKey(garden), garden, result.standalone); } // CHANGE
                    } // CHANGE
                    load.updatedAt = Date.now(); load.lastKnown = false; // CHANGE
                } catch (error) { if (valid() && cache.sectionLoads[kind] === load) load.error = error.message; } // CHANGE
                finally { if (valid() && cache.sectionLoads[kind] === load) { load.loading = false; load.task = null; root.TrellisGardenHomeTiming?.({ phase: kind, milliseconds: root.performance.now() - started }); render(); } } // CHANGE
            })(); load.task = task; return task; // CHANGE
        } // CHANGE
        const targeted = options.diagramId && options.only?.includes('library'), sources = targeted ? options.only.filter(source => source !== 'library') : options.only; // CHANGE
        const sections = options.section ? [options.section] : sources ? [...new Set(sources.flatMap(source => ({ library: ['shared', 'private'], local: ['local'], trash: ['trash'], requests: ['requests'], accessible: ['communities'], discovery: ['communities'] })[source] || []))] : ['communities', 'shared', 'private', 'local', 'requests', 'trash']; // CHANGE
        await Promise.allSettled([...sections.map(load), ...(targeted ? [editProject()] : [])]); render(); // CHANGE
        } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
    } // CHANGE
    function distanceBand(distance) { return !Number.isFinite(distance) ? 4 : distance < 25 ? 0 : distance < 100 ? 1 : distance < 500 ? 2 : 3; } // CHANGE: retain the existing exported utility for compatibility.
    /** Render only changed sections, preserving row identity during unrelated source completions. */ // CHANGE
    /** Compose retained public rows without adding them to the accessible arrays or discovery results. */ // NEW
    function projectPresentation(state) { // NEW
        const notices = state.accessNotices.filter(n => !n.restored && !n.inactive), identityLosses = new Set(notices.filter(n => n.entityType === 'garden' && !n.deviceOnly).map(n => n.entityId)); // CHANGE
        const gardens = notices.filter(n => n.entityType === 'garden' && (!n.deviceOnly || !identityLosses.has(n.entityId))), ids = new Set(gardens.map(n => n.entityId)); // NEW: a later identity-wide attestation supersedes a provisional device-only display.
        const communities = state.communities.map(community => ({ ...community, gardens: community.gardens.filter(garden => !ids.has(garden.diagramId)) })); // NEW
        const projects = state.libraryProjects.filter(project => !ids.has(project.diagramId)); // NEW
        const retired = new Set(state.trashedProjects.map(project => project.diagramId)); // NEW
        for (const notice of state.accessNotices.filter(n => n.entityType === 'garden' && n.restored && !n.inactive).sort((a, b) => Number(a.deviceOnly) - Number(b.deviceOnly) || b.cycle - a.cycle)) { // NEW
            if (ids.has(notice.entityId) || retired.has(notice.entityId) || projects.some(project => project.diagramId === notice.entityId)) continue; // NEW
            const classification = notice.display.classification || 'shared'; // NEW
            projects.push({ ...notice.display, diagramId: notice.entityId, classification, shared: classification === 'shared', source: 'library', available: false, metadataStale: true, reason: 'Access restored. Download the current garden before opening.' }); // NEW: presentation only; the opening bridge still verifies the current garden before reading it.
        } // NEW
        for (const notice of gardens.filter(n => !n.dismissed)) { // NEW
            const original = state.communities.find(c => c.gardens.some(g => g.diagramId === notice.entityId)), communityId = notice.display.communityId || original?.id; // NEW
            const project = { ...notice.display, diagramId: notice.entityId, source: 'library', accessNotice: notice, joined: true }; projects.push(project); // NEW
            if (communityId) { // NEW
                let community = communities.find(c => c.id === communityId); // NEW
                if (!community) { community = { id: communityId, name: notice.display.communityName || original?.name || 'Garden community', description: '', gardens: [] }; communities.push(community); } // NEW
                community.gardens.push(project); // NEW
            } // NEW
        } // NEW
        for (const notice of notices.filter(n => n.entityType === 'community')) { // NEW
            const index = communities.findIndex(c => c.id === notice.entityId), previous = index >= 0 ? communities[index] : null; // NEW
            if (notice.dismissed) { if (index >= 0) communities.splice(index, 1); continue; } // NEW
            const community = { ...notice.display, id: notice.entityId, accessNotice: notice, gardens: (previous?.gardens || []).filter(g => g.accessNotice) }; // NEW
            if (index >= 0) communities[index] = community; else communities.push(community); // NEW
        } // NEW
        return { projects, communities }; // NEW
    } // NEW
    /** Rendering is snapshot-only: selecting a tab never starts another library read. */
    /** Current projects may be discoverable before the user joins. */ // NEW
    function libraryPresentation(state) { // NEW
        const presentation = projectPresentation(state), knownPaths = new Set(state.libraryProjects.map(project => projectPathKey(project.path)).filter(Boolean)), projects = new Map(); // NEW
        for (const project of presentation.projects) { if (project.source === 'local' && knownPaths.has(projectPathKey(project.path))) continue; const key = project.diagramId || projectPathKey(project.path); if (!projects.has(key)) projects.set(key, project); } // NEW
        const assigned = new Set(); // NEW
        for (const community of presentation.communities) for (const garden of community.gardens) { // NEW
            assigned.add(garden.diagramId); const project = projects.get(garden.diagramId); // NEW
            if (garden.projectOwnership === 1 && garden.joined === false) projects.set(garden.diagramId, { ...garden, communityId: community.id, communityName: community.name, catalogOnly: true });
            else if (project) projects.set(garden.diagramId, { ...project, communityId: community.id, communityName: community.name, gardenDescription: garden.description }); // NEW
            else if (garden.joined || garden.accessNotice || garden.projectOwnership === 1) projects.set(garden.diagramId, { ...garden, communityId: community.id, communityName: community.name, catalogOnly: !garden.accessNotice }); // NEW
        } // NEW
        const all = [...projects.values()], unassigned = all.filter(project => !assigned.has(project.diagramId)); // NEW
        const local = state.localProjects.filter(project => !knownPaths.has(projectPathKey(project.path))); // NEW: a managed path is never presented as an independent file, but a separate copy retains its own path identity.
        return { communities: presentation.communities, all, local, private: unassigned.filter(project => !(project.classification === 'shared' || project.shared)), shared: unassigned.filter(project => project.classification === 'shared' || project.shared) }; // NEW
    } // NEW
    /** Geographic order is presentation-only; missing coordinates never hide a garden. */ // NEW
    function orderedLibraryProjects(state, projects) { // NEW
        const { sort } = directoryChoices(state);
        return [...projects].sort((a, b) => {
            if (Number.isInteger(a.directoryOrder) && Number.isInteger(b.directoryOrder)) return a.directoryOrder - b.directoryOrder;
            const difference = sort === 'access' && projectAccess ? projectAccess.rank(a) - projectAccess.rank(b) : 0;
            if (difference) return difference;
            const da = cityDistance(state.referenceCity, projectCity(a)) ?? a.distanceKm ?? Infinity, db = cityDistance(state.referenceCity, projectCity(b)) ?? b.distanceKm ?? Infinity; return (sort === 'name' ? 0 : da - db || 0) || a.name.localeCompare(b.name) || String(a.diagramId || a.path).localeCompare(String(b.diagramId || b.path)); }); // NEW
    } // NEW
    /** Only completed, successful sources establish that a library section is empty. */ // NEW
    function libraryEmptyLoad(state, kind) { // NEW
        const sources = kind === 'all' ? ['private', 'shared', ...(root.trellisGardenCommunities ? ['communities'] : [])] : [kind], loads = sources.map(source => state.sectionLoads[source]); // NEW
        return { loading: loads.some(load => !load?.attempted || load.loading), error: loads.some(load => !!load?.error), ready: loads.every(load => load?.attempted && !load.loading && !load.error && load.updatedAt != null) }; // NEW
    } // NEW
    function gardenEmptyMessage(ui, state, kind, query) {
        if (!query && directoryChoices(state).accessFilter !== 'all') return element('p', 'No projects match this access filter.', 'trellis-home-muted');
        const text = query ? 'No matching gardens.' : kind === 'all' ? 'No gardens yet.' : 'No ' + kind + ' gardens yet.';
        return libraryEmptyMessage(ui, state, { kind, text, query });
    }
    function libraryEmptyMessage(ui, state, { kind, text, query = '', community = null, focusKey = kind }) { // NEW
        const load = libraryEmptyLoad(state, kind), message = element('div', null, 'trellis-home-muted trellis-library-empty'); message.dataset.libraryEmpty = focusKey; // NEW
        const subject = kind === 'communities' ? 'communities' : 'garden projects'; // NEW
        message.append(document.createTextNode(query ? text : load.loading ? kind === 'communities' ? 'Loading communities…' : 'Loading garden projects…' : load.error ? 'Could not load ' + subject + '. Use Reload to try again.' : text)); // NEW
        if (!query && (!load.ready || !state.session || community?.accessNotice)) return message; // NEW
        if (!query && kind !== 'communities') message.classList.add('trellis-library-empty-gardens');
        if (!query && ['all', 'private', 'shared'].includes(kind)) {
            const label = 'Create Garden Project';
            const create = button('＋ ' + label, () => {
                if (message.isConnected && state.projectTab === kind) showCreationForm(ui, state);
            }, 'add');
            create.classList.add('trellis-library-empty-action');
            create.setAttribute('aria-label', label);
            create.setAttribute('data-project-focus', 'empty:' + focusKey + ':create');
            create.dataset.emptyAction = 'create';
            message.append(create);
            return message;
        }
        const label = query ? 'Clear search' : community ? 'Click to add a garden' : 'Click to create', action = element('button', label, 'trellis-library-empty-action'); action.type = 'button'; root.Trellis?.ui?.applyButtonStyle?.(action, query ? 'open' : 'add'); // CHANGE
        action.setAttribute('aria-label', query ? 'Clear search in ' + (community?.name || state.projectSectionLabels[kind]) : community ? 'Add a garden to ' + community.name : 'Create a community');
        action.setAttribute('data-project-focus', 'empty:' + focusKey + (query ? ':search' : ':create')); action.dataset.emptyAction = query ? 'search' : 'create'; // NEW
        action.addEventListener('click', () => { // NEW
            if (!message.isConnected) return; // NEW
            if (query) { state.searchControl.value = ''; state.searchControl.dispatchEvent(new root.Event('input')); state.searchControl.focus({ preventScroll: true }); } // NEW
            else if (state.session) { if (community) addCommunityGarden(ui, state, community); else state.creationButtons.find(control => control.dataset.quickstartProjectKind === kind)?.click(); } // NEW
        }); // NEW
        message.append(document.createTextNode(' '), action); return message; // NEW
    } // NEW
    /** Update stable sidebar controls so refreshes retain keyboard focus and current selection. */ // NEW
    function drawLibraryNavigation(ui, state, presentation) { // NEW
        const communities = [...presentation.communities].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)), keys = new Set(); // NEW
        if (state.communityNavigation) { // NEW
            for (const community of communities) { // NEW
                const key = 'community:' + community.id; keys.add(key); let control = state.projectTabs[key]; // NEW
                if (!control) { control = button('', () => state.setProjectView(key), 'neutral'); control.classList.add('trellis-library-nav-item'); control.dataset.libraryTab = key; control.setAttribute('data-project-focus', 'navigation:' + key); state.projectTabs[key] = control; } // NEW
                const pending = outstandingRequests(state.communityRequests.filter(request => request.communityId === community.id)) + (community.admissions?.length || 0), token = JSON.stringify([community.name, pending, !!community.accessNotice]); // NEW
                if (control.dataset.content !== token) { control.replaceChildren(element('span', community.name)); if (community.accessNotice) control.append(accessRemovedIndicator()); else if (pending) control.append(element('span', pending + ' pending', 'trellis-community-pending')); control.dataset.content = token; } // NEW
                const host = community.accessNotice ? state.removedCommunityNavigation : state.communityNavigation; if (control.parentElement !== host || control !== host.lastElementChild) host.append(control); // NEW
            } // NEW
            for (const [key, control] of Object.entries(state.projectTabs)) if (key.startsWith('community:') && !keys.has(key)) { control.remove(); delete state.projectTabs[key]; } // NEW
            state.removedCommunityNavigation.hidden = !state.removedCommunityNavigation.children.length; state.removedCommunityNavigation.setAttribute('aria-label', 'Community access removed'); // NEW
            const empty = state.communityNavigation.querySelector('[data-library-empty]'), emptyToken = JSON.stringify([libraryEmptyLoad(state, 'communities'), projectLoginKey(state.session)]); // NEW
            if (!communities.length) { if (!empty || empty.dataset.content !== emptyToken) { const message = libraryEmptyMessage(ui, state, { kind: 'communities', text: 'No communities yet.', focusKey: 'navigation:communities' }); message.dataset.content = emptyToken; if (empty) empty.replaceWith(message); else state.communityNavigation.append(message); } } else empty?.remove(); // CHANGE
        } // NEW
        const paged = state.session && pagedDirectoryEnabled();
        for (const [key, label] of [['all', 'All gardens'], ['private', 'Private'], ['shared', 'Shared'], ['local', 'Standalone diagrams'], ['requests', 'Requests']]) { // NEW
            const control = state.projectTabs[key];
            if (!control) continue;
            let count;
            if (key === 'requests') count = outstandingRequests(state.communityRequests);
            else if (paged && gardenCategories.includes(key)) count = state.projectSnapshot.gardenCounts?.[key] ?? '…';
            else count = presentation[key].filter(project => !project.accessNotice && (key === 'local' || !projectAccess ||
                projectAccess.matches(project, directoryChoices(state).accessFilter))).length;
            const token = label + ':' + count;
            if (control.dataset.content !== token) { control.replaceChildren(element('span', label), element('span', String(count), 'trellis-library-nav-count')); control.dataset.content = token; } // NEW
        } // NEW
        for (const [key, control] of Object.entries(state.projectTabs)) { const active = key === state.projectScope; control.classList.toggle('is-active', active); if (active) control.setAttribute('aria-current', 'page'); else control.removeAttribute('aria-current'); } // NEW
    } // NEW
    /** Standalone files are a path-keyed, alphabetical file list, independent of garden membership and layout. */ // NEW
    function drawStandaloneDiagrams(ui, state, diagrams) { // NEW
        const query = libraryNavigation(state).tabs.local.query.toLowerCase().trim(), token = JSON.stringify([query, projectLoginKey(state.session), diagrams, libraryEmptyLoad(state, 'local')]); // NEW
        if (state.renderedRows.local === token) return; state.renderedRows.local = token; // NEW
        const visible = diagrams.filter(diagram => (diagram.path?.split(/[\\/]/).pop() || diagram.name).toLowerCase().includes(query)).sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path)), columns = element('div', null, 'trellis-library-diagram-headings'), rows = element('div', null, 'trellis-library-entries'); // NEW
        columns.setAttribute('aria-hidden', 'true'); columns.append(element('span', 'Diagram'), element('span', 'Actions')); rows.setAttribute('role', 'list'); // NEW
        for (const diagram of visible) rows.append(projectRow(ui, state, diagram, 'local')); state.localRows.replaceChildren(columns, rows); // NEW
        if (!visible.length) { const load = libraryEmptyLoad(state, 'local'); state.localRows.append(element('p', query ? 'No matching diagrams.' : load.loading ? 'Loading standalone diagrams…' : load.error ? 'Could not load standalone diagrams. Use Reload to try again.' : 'No standalone diagrams in this folder. Choose another folder or browse files.', 'trellis-home-muted')); } // NEW
        sectionCount(state, 'local', visible.length, diagrams.length, 'diagrams'); // NEW
    } // NEW
    /** Snapshot-only rendering updates results while all management and creation drafts stay mounted. */ // CHANGE
    function drawProjects(ui, state) { // CHANGE
        const panel = state.projectsRoot; if (!panel?.isConnected) return; const started = root.performance.now(), scroll = state.projectsBody.scrollTop, focused = document.activeElement?.getAttribute('data-project-focus'); // CHANGE
        const presentation = libraryPresentation(state), saved = libraryNavigation(state); // NEW
        if (state.selectedCommunityId && !presentation.communities.some(community => community.id === state.selectedCommunityId) && state.sectionLoads.communities?.attempted && !state.sectionLoads.communities.loading) { state.projectScope = state.projectTab = saved.active = 'all'; state.selectedCommunityId = null; state.activeLibraryDetail = null; state.communitiesRows?.replaceChildren(); delete state.renderedRows.communities; } // NEW
        saved.tabs[state.projectScope] ||= { query: '', scroll: 0 }; state.search = saved.tabs[state.projectScope].query; state.searchControl.value = state.search; state.searchField.hidden = false; updateProjectSections(state); // CHANGE
        drawLibraryNavigation(ui, state, presentation); // NEW
        for (const [kind, section] of Object.entries(state.projectSections)) section.hidden = kind !== state.projectTab; // CHANGE
        panel.dataset.libraryScope = state.projectScope; // NEW: scope-specific presentation does not overwrite the user's saved Cards/List preference.
        const kind = state.projectTab, host = state[kind + 'Rows'], selectedCommunity = presentation.communities.find(community => community.id === state.selectedCommunityId), query = state.search.toLowerCase().trim(); // NEW
        state.searchControl.setAttribute('aria-label', kind === 'local' ? 'Search standalone diagrams' : 'Search garden projects'); // CHANGE
        state.searchControl.placeholder = kind === 'communities' && selectedCommunity ? 'Search this community' : kind === 'requests' ? 'Search requests' : kind === 'trash' ? 'Search Trash' : kind === 'local' ? 'Search standalone diagrams' : 'Search garden projects'; const title = state.projectSections[kind].querySelector('.trellis-projects-title'); title.textContent = selectedCommunity?.name || state.projectSectionLabels[kind]; // NEW
        const header = state.projectSections[kind].querySelector('.trellis-library-browse-header');
        updateBrowseChoices(state);
        if (state.libraryToolbar.parentNode !== header) header.append(state.libraryToolbar); // Keep focus in search during background updates.
        if (pagedDirectoryEnabled() && state.session && isDirectoryScope(state.projectScope)) {
            updateLibraryDetailVisibility(state); // CHANGE: apply saved layout and pane visibility before paginated loading, errors or ready rows can return early.
            drawPagedProjects(ui, state);
            if (focused && !state.confirmation && document.activeElement === document.body) {
                const replacement = [...host.querySelectorAll('[data-project-focus]')].find(node => node.getAttribute('data-project-focus') === focused && !node.closest('[hidden]'));
                (replacement || state.searchControl).focus({ preventScroll: true });
            }
            state.projectsBody.scrollTop = scroll;
            root.TrellisGardenHomeTiming?.({ phase: 'draw', milliseconds: root.performance.now() - started }); return;
        } // CHANGE
        const communityPermissions = presentation.communities.map(community => [community.id, community.canAdminister, community.gardens.map(garden => [garden.diagramId, garden.canAdminister])]); // NEW: community action changes also invalidate otherwise unchanged garden rows.
        for (const category of gardenCategories) {
            const projects = presentation[category], categoryQuery = saved.tabs[category].query.toLowerCase().trim(), emptyLoad = !projects.length ? libraryEmptyLoad(state, category) : null, categoryToken = JSON.stringify([directoryChoices(state), category === kind, categoryQuery, projectLoginKey(state.session), state.referenceCity, projects, emptyLoad, communityPermissions]); if (state.renderedRows[category] === categoryToken) {
                if (category === kind) filteredProjects(state, projects, categoryQuery, true);
                continue;
            } state.renderedRows[category] = categoryToken; // CHANGE
            const visible = filteredProjects(state, projects, categoryQuery, category === kind), rows = element('div', null, 'trellis-library-entries'), target = state[category + 'Rows']; target.replaceChildren(); const columns = element('div', null, 'trellis-library-column-headings'); columns.setAttribute('aria-hidden', 'true'); for (const label of ['Garden', 'Access', 'Location', 'Actions']) columns.append(element('span', label)); target.append(columns); // CHANGE
            for (const project of orderedLibraryProjects(state, visible)) rows.append(project.catalogOnly ? communityListingRow(ui, state, presentation.communities.find(community => community.id === project.communityId), project, category) : projectRow(ui, state, project, category)); target.append(rows); // NEW
            if (!visible.length) target.append(gardenEmptyMessage(ui, state, category, categoryQuery));
            sectionCount(state, category, visible.filter(project => !project.accessNotice).length, projects.filter(project => !project.accessNotice).length, 'projects', category === 'shared' || visible.some(project => project.accessNotice) ? visible : undefined); // CHANGE
        } // NEW
        drawStandaloneDiagrams(ui, state, presentation.local); // NEW
        const value = kind === 'communities' ? [selectedCommunity || presentation.communities, presentation.all, state.communityRequests] : kind === 'trash' ? state.trashedProjects : kind === 'requests' ? state.communityRequests : presentation[kind]; // NEW
        const emptyLoading = kind === 'trash' && !state.trashedProjects.length ? !!state.sectionLoads[kind]?.loading : kind === 'communities' ? libraryEmptyLoad(state, kind) : false; const token = JSON.stringify([directoryChoices(state), state.projectScope, state.search, projectLoginKey(state.session), state.referenceCity, value, emptyLoading]); // CHANGE
        if (['communities', 'requests', 'trash'].includes(kind) && state.renderedRows[kind] !== token) { // NEW
            state.renderedRows[kind] = token; host.replaceChildren(); // CHANGE
            if (kind === 'communities') drawCommunityGroups(ui, state, presentation.all, selectedCommunity ? [selectedCommunity] : presentation.communities); // CHANGE
            else if (kind === 'requests') { const requests = state.communityRequests.filter(request => [request.gardenName, request.requesterName, request.note, request.status].join(' ').toLowerCase().includes(query)); drawCommunityRequests(ui, state, host, requests); state.projectSectionCounts.requests.textContent = outstandingRequests(state.communityRequests) + ' pending'; } // NEW
            else if (kind === 'trash') { for (const project of state.trashedProjects.filter(project => project.name.toLowerCase().includes(query))) host.append(trashRow(ui, state, project)); if (!host.children.length) host.append(element('p', query ? 'No matching projects in Trash.' : state.sectionLoads.trash?.loading ? 'Loading Trash…' : 'Trash is empty.', 'trellis-home-muted')); } // CHANGE
        } // NEW
        for (const [key, detail] of state.libraryDetails) { // CHANGE
            detail.updateRequests?.();
            const entity = detail.dataset.libraryEntity; if (!entity) continue; const project = presentation.all.find(project => (project.diagramId || project.path) === entity), community = presentation.communities.find(community => community.id === entity); // CHANGE
            const garden = community?.gardens.find(garden => garden.diagramId === detail.dataset.libraryGarden), lostGardenAction = detail.dataset.libraryGarden && (!garden || (detail.dataset.libraryGardenAction === 'describe' ? !garden.canAdminister : !garden.canAdminister && !community.canAdminister)); // NEW: direct forms retain the authority boundary previously supplied by project Manage.
            if (project?.accessNotice || community?.accessNotice || detail.dataset.libraryEntityType === 'community' && (!community || detail.dataset.libraryAdmin === 'true' && !community.canAdminister) || detail.dataset.libraryEntityType === 'project' && (!project || detail.dataset.libraryCapability && !project[detail.dataset.libraryCapability]) || lostGardenAction) { // CHANGE: retire direct forms when their entity or required authority disappears.
                detail.remove(); state.libraryDetails.delete(key); for (const [scope, value] of state.scopeDetails) if (value === detail) state.scopeDetails.delete(scope); for (const [name, value] of state.managementPanels) if (value === detail) state.managementPanels.delete(name); if (state.activeLibraryDetail === detail) state.activeLibraryDetail = null; // CHANGE
            } // CHANGE
        } // CHANGE
        for (const detail of state.managementPanels.values()) { // NEW
            if (!detail.isConnected) continue; const entity = detail.dataset.libraryEntity; // NEW
            if (detail.dataset.libraryEntityType === 'community') { const community = presentation.communities.find(community => community.id === entity); if (community && detail.dataset.libraryCommunityVersion !== JSON.stringify([community, state.communityRequests.filter(request => request.communityId === entity)])) drawCommunityManagementContents(ui, state, detail, community); } // NEW
        } // NEW
        updateLibraryDetailVisibility(state); // CHANGE: the right-pane footer remains available in every view.
        if (state.confirmation?.imageControl && !state.confirmation.imageControl.isConnected) state.confirmation.invalidate(); // CHANGE
        if (focused && !state.confirmation) ([...panel.querySelectorAll('[data-project-focus]')].find(node => node.getAttribute('data-project-focus') === focused && !node.closest('[hidden]')) || state.projectTabs[state.projectScope] || state.projectTabs[kind])?.focus({ preventScroll: true }); // CHANGE
        state.projectsBody.scrollTop = scroll; applyProjectHighlight(state); updateRowRefreshIndicators(state); root.TrellisGardenHomeTiming?.({ phase: 'render', milliseconds: root.performance.now() - started }); // CHANGE
    } // CHANGE

    /** Forms remain outside refreshed rows so synchronization cannot erase typing. */ // NEW
    /** Own creation feedback across the first garden's dialog handoff, without canceling saved work. */ // NEW
    function communityCreationProgress(ui, state, panel, form, status, valid) { // NEW
        const spinner = element('span', '', 'trellis-projects-loading'), row = element('div', null, 'trellis-home-row'), slow = element('p', '', 'trellis-home-muted'); // NEW
        spinner.setAttribute('aria-hidden', 'true'); spinner.hidden = true; status.before(row); row.append(spinner, status); row.after(slow); slow.hidden = true; slow.setAttribute('aria-live', 'polite'); // NEW
        let timer, controls = null, preview = null, hidden = null; // CHANGE: retain the editable form beneath the submitted preview.
        const visible = () => valid() && panel.isConnected; // NEW
        function stop() { root.clearTimeout(timer); timer = null; spinner.hidden = true; spinner.classList.remove('is-loading'); slow.hidden = true; slow.textContent = ''; } // NEW
        const observer = new root.MutationObserver(() => { if (!visible()) { stop(); observer.disconnect(); } }); // NEW
        function start() { // NEW
            stop(); if (!visible()) return; // NEW
            spinner.hidden = false; spinner.classList.add('is-loading'); showFeedback(status, form.dataset.quickstartForm === 'community-admit' ? 'Preparing garden admission…' : 'Creating your community…'); // NEW
            observer.observe(document.body, { childList: true, subtree: true }); // NEW
            timer = root.setTimeout(() => { if (visible()) { slow.textContent = 'This is taking longer than usual. Trellis is still waiting for creation to finish.'; slow.hidden = false; } }, 10000); // NEW
        } // NEW
        return { // NEW
            visible, valid, // NEW
            begin(card) { // CHANGE: only community creation supplies a read-only preview.
                controls = new Map([...form.querySelectorAll('input,select,textarea,button')].map(control => [control, control.disabled])); for (const control of controls.keys()) control.disabled = true; // NEW
                if (card) { preview = card; hidden = new Map([...form.children].filter(node => node !== row && node !== slow).map(node => [node, node.hidden])); for (const node of hidden.keys()) node.hidden = true; row.before(preview); } // NEW
                start(); if (preview) { panel.querySelector('h3')?.focus({ preventScroll: true }); state.projectsBody.scrollTop = 0; } // CHANGE: move focus out of the hidden form while the live region announces progress.
            }, // CHANGE
            /** Reattach this submitted form only after its own starter setup replaced the library. */ // NEW
            resume() { // NEW
                if (!valid() || state.actionPanel?.isConnected && state.actionPanel !== panel) return false; // NEW
                if (!state.projectsRoot?.isConnected) showProjects(ui); // NEW
                state.setProjectView('communities'); state.libraryDetailHost.append(panel); state.libraryDetails.set('resumed-creation', panel); state.activeLibraryDetail = state.actionPanel = panel; state.scopeDetails.set(state.projectScope, panel); state.tabActionPanels.communities = panel; updateLibraryDetailVisibility(state); start(); panel.querySelector('h3')?.focus(); return true; // NEW
            }, // NEW
            finish() { stop(); observer.disconnect(); }, // NEW
            restore() { for (const [control, disabled] of controls || []) control.disabled = disabled; controls = null; for (const [node, value] of hidden || []) node.hidden = value; hidden = null; preview?.remove(); preview = null; }, // CHANGE
            success: result => result?.status === 'waiting' || result?.status === 'queued' ? 'Waiting for your garden’s coordinating device to finish linking it.' : 'Community created.' // NEW
        }; // NEW
    } // NEW
    function communityForm(ui, state, title, fields, submitLabel, action, variant = 'add', reloadSection = 'communities', presentation = {}) { // CHANGE: creation opts into feedback without changing other community actions.
        const cache = state.projectSnapshot, login = projectLoginKey(state.session), valid = () => cache === state.projectSnapshot && login === projectLoginKey(state.session); // CHANGE
        const { panel, close } = projectActionPanel(state, title), form = element('form', null, 'trellis-home-form'), status = element('p', '', 'trellis-home-muted'), submit = button(submitLabel, null, variant); // CHANGE
        status.setAttribute('aria-live', 'polite'); status.setAttribute('data-trellis-quickstart', 'community-status'); submit.type = 'submit'; const actions = element('div', null, 'trellis-home-row trellis-library-form-actions'); actions.append(submit, button('Cancel', close, 'close')); form.append(...fields, status, actions); panel.append(form); // CHANGE
        const progress = presentation.creation ? communityCreationProgress(ui, state, panel, form, status, valid) : null; // CHANGE // NEW
        root.TrellisQuickstartCatalog?.bindSurface(panel, 'community'); // NEW
        form.addEventListener('submit', async event => { // CHANGE
            event.preventDefault(); if (submit.disabled || !valid() || !panel.isConnected) return; // CHANGE
            const started = progress ? root.performance.now() : null; let outcome = 'failed', displayed = false; // NEW: measure submission through the immediate list refresh.
            try { // CHANGE
                if (presentation.prepare && !form.reportValidity()) return; const preview = presentation.prepare?.(); // NEW: invalid fields and unfinished crops stay editable.
                progress?.begin(preview); submit.disabled = true; // CHANGE
                const result = await action(progress); // CHANGE
                outcome = result?.status || 'completed'; // CHANGE
                if (outcome === 'interrupted') { progress?.restore(); if (presentation.prepare) showFeedback(status, ''); return; } // CHANGE: interrupted setup restores the draft without a stale creation announcement.
                if (progress) { try { root.TrellisGardenHomeTiming?.({ phase: 'community-create:response', milliseconds: root.performance.now() - started, outcome }); } catch (_) {} } // NEW
                if (!valid() || progress && !progress.visible()) return; // CHANGE
                progress?.finish(); close(); // CHANGE
                const pendingAccess = reloadSection === 'requests' && outcome === 'pending';
                if (progress) state.communityNotice = presentation.success ? presentation.success(result) : progress.success(result);
                else if (outcome === 'waiting' || outcome === 'queued') state.communityNotice = result.reason || 'Queued. Waiting for peers to connect.';
                else if (pendingAccess) state.communityNotice = 'Access request pending.';
                else state.communityNotice = outcome === 'pending' ? 'Garden admission is waiting for community approval.' : '';
                if (progress) showFeedback(state.projectsStatus, state.communityNotice); // NEW: the outcome does not wait for the list refresh.
                await refreshProjects(ui, state, pendingAccess ? { only: ['requests'] } : { section: reloadSection, reconcile: reloadSection === 'communities' });
                displayed = valid() && !!state.projectsRoot?.isConnected; // NEW
            } catch (error) { // CHANGE
                if (valid() && (!progress || progress.visible())) { showFeedback(status, error.message, 'error'); if (progress) progress.restore(); else submit.disabled = false; presentation.onFailure?.(); if (presentation.prepare) { status.tabIndex = -1; status.focus(); } } // CHANGE: announce failures after restoring the original draft.
            } finally { // CHANGE
                progress?.finish(); // CHANGE
                if (progress) { try { root.TrellisGardenHomeTiming?.({ phase: 'community-create:total', milliseconds: root.performance.now() - started, outcome, displayed }); } catch (_) {} } // NEW: diagnostic failures cannot change the creation result.
            } // CHANGE
        }); // CHANGE
        applyProjectHighlight(state); // NEW: disable submission while its explicit current-project choice is unavailable.
        form.querySelector('input,select,textarea')?.focus(); return form; // NEW
    } // NEW
    function descriptionField(label, value = '') { const field = input(label, /description$/i.test(label) ? 'textarea' : 'text'); field.control.value = value; field.control.maxLength = 1000; return field; } // NEW
    /** Keep edits to unseen administrators intact while loading one authenticated roster page. */ // NEW
    function pagedAdministratorField(state, community, field) { // NEW
        const changes = new Map(), rows = element('div'), status = element('p'), more = button('More members', () => void load(next), 'neutral'); let next = null, proof = null, pending = true; // NEW
        field.replaceChildren(element('legend', 'Community administrators'), rows, status, more); field.administratorChanges = () => { if (pending) throw new Error('Wait for the member page to load.'); return [...changes].map(([identityId, enabled]) => ({ identityId, enabled })); }; // NEW
        async function load(cursor = null) { // NEW
            pending = true; more.disabled = true; status.textContent = 'Loading members…'; // NEW
            try { const result = await root.trellisGardenCommunities.list({ communityId: community.id, collection: 'members', cursor, proof }); if (!field.isConnected) return; proof = result.proof; next = result.next; rows.replaceChildren(); // NEW
                for (const member of result.rows) { const label = element('label'), control = element('input'); control.type = 'checkbox'; control.checked = changes.get(member.identityId) ?? member.administrator; control.addEventListener('change', () => { if (control.checked === member.administrator) changes.delete(member.identityId); else changes.set(member.identityId, control.checked); }); label.append(control, document.createTextNode(member.identityId === state.session.identityId ? 'You' : member.identityId)); rows.append(label); } // NEW
                status.textContent = ''; more.hidden = !next; pending = false; // NEW
            } catch (error) { status.textContent = root.TrellisUIMessages?.errorMessage(error, "Could not complete this project action.") || error.message; } finally { more.disabled = false; } // NEW // CHANGE: plain-language UI.
        } root.setTimeout(() => void load(), 0); // NEW
    } // NEW
    function roleField(value = 'gardener') { const select = element('select'); select.setAttribute('aria-label', 'Access role'); for (const role of ['visitor', 'gardener', 'coordinator']) { const option = element('option', role[0].toUpperCase() + role.slice(1)); option.value = role; select.append(option); } select.value = value; return select; } // NEW
    function gardenSelector(state, omit = new Set()) { // NEW
        const select = element('select'); select.setAttribute('aria-label', 'Garden project'); // NEW
        for (const project of state.libraryProjects.filter(p => p.available && p.canRename && !omit.has(p.diagramId))) { const option = element('option', project.name); option.value = project.diagramId; select.append(option); } // NEW
        if (pagedDirectoryEnabled() && state.session) root.setTimeout(() => { // NEW
            if (!select.isConnected) return; const controls = element('div', null, 'trellis-home-row'), search = element('input'), more = button('More projects', () => void load(next), 'neutral'), status = element('span'); let next = null, generation = 0; // NEW
            search.type = 'search'; search.placeholder = 'Find a project'; search.setAttribute('aria-label', 'Find a garden project'); controls.append(search, more, status); select.before(controls); // NEW
            async function load(cursor = null) { // NEW
                const request = ++generation, selectedId = select.value; select.disabled = more.disabled = true; status.textContent = 'Loading projects…'; // NEW
                try { let result; do { result = await root.trellisGardenCommunities.browse({ view: 'all', scope: 'accessible', ownedOnly: true, search: search.value, cursor }); if (request !== generation || !select.isConnected) return; if (result.status === 'indexing') await new Promise(resolve => root.setTimeout(resolve, 0)); } while (result.status === 'indexing'); // NEW
                    if (result.status !== 'ready') throw new Error('Project metadata is still arriving.'); const special = [...select.options].filter(option => option.value.startsWith('__') || option.value === selectedId), rows = result.gardens.filter(row => row.available && row.canRename && !omit.has(row.diagramId)); // NEW
                    state.sourceProjects = new Map(rows.map(row => [row.diagramId, row])); select.replaceChildren(...rows.map(row => { const option = element('option', row.name); option.value = row.diagramId; return option; })); for (const option of special) if (![...select.options].some(row => row.value === option.value)) select.append(option); if ([...select.options].some(option => option.value === selectedId)) select.value = selectedId; next = result.next; more.hidden = !next; status.textContent = result.total + ' projects'; // NEW
                } catch (error) { status.textContent = root.TrellisUIMessages?.errorMessage(error, "Could not complete this project action.") || error.message; next = null; more.hidden = true; } finally { if (request === generation) select.disabled = more.disabled = false; } // NEW // CHANGE: plain-language UI.
            } // NEW
            let timer; search.addEventListener('input', () => { root.clearTimeout(timer); timer = root.setTimeout(() => void load(), 200); }); void load(); // NEW
        }, 0); // NEW
        return select; // NEW
    } // NEW
    /** A guide never silently substitutes a new garden for its still-loading current project. */ // NEW
    function preselectQuickstartProject(state, select) {
        const diagramId = state.quickstartHighlight?.diagramId;
        if (!diagramId) return;
        if (![...select.options].some(option => option.value === diagramId)) { const option = element('option', 'Current project — waiting for project access'); option.value = diagramId; option.disabled = true; option.dataset.quickstartPending = ''; select.append(option); }
        select.value = diagramId; select.dataset.quickstartProject = diagramId;
    }
    /** Reuse the shared geographic picker while preserving the community's descriptive payload. */ // CHANGE
    function communityLocationField(state, current = null) { // CHANGE
        let selected = current; // CHANGE: catalog refreshes never replace the form's selection.
        const field = homeCityField(state, current, { // CHANGE
            label: 'Home city', placeholder: 'Choose a home city', // CHANGE
            async loadCities() { // CHANGE
                const result = await (state.referenceData?.[0] || root.trellisGardenLibrary.cities()); // CHANGE
                const cities = result.cities.filter(city => city.country).map(city => ({ ...city, cityId: String(city.cityId) })); // CHANGE
                if (current && !cities.some(city => city.cityId === String(current.cityId))) cities.push(current); // CHANGE: retain saved locations missing from a refreshed catalog.
                return { cities }; // CHANGE
            }, // CHANGE
            onChange(city) { selected = { kind: 'city', cityId: String(city.cityId), name: city.name, region: city.region || '', country: city.country }; } // CHANGE
        }); // CHANGE
        return { wrap: field.wrap, control: field.control, value: () => root.TrellisProjectLocation.homeLocation(selected) }; // CHANGE
    } // CHANGE

    /** A submitted summary uses display data only; its first garden owns the project image. */ // NEW
    function communityCreationPreview(submitted, garden) { // NEW
        const card = element('section', null, 'trellis-community-creation-preview'), first = element('section', null, 'trellis-community-first-garden'), frame = element('div', null, 'trellis-project-image-frame'); // NEW
        card.setAttribute('aria-label', 'Community preview'); card.append(element('h4', submitted.name)); // NEW
        if (submitted.description) card.append(element('p', submitted.description)); card.append(element('p', root.TrellisProjectLocation.homeLabel(submitted.homeLocation), 'trellis-home-muted')); // NEW
        first.append(element('h5', 'First garden'), element('strong', garden.name)); if (submitted.gardenDescription) first.append(element('p', submitted.gardenDescription)); // NEW
        if (garden.image) { const image = element('img'); image.alt = 'Image for ' + garden.name; image.src = garden.image.dataUrl; image.addEventListener('error', () => { image.remove(); frame.append(element('span', 'Image unavailable')); }); frame.append(image); } else frame.append(element('span', 'No project image')); // NEW
        first.append(frame); card.append(first); return card; // NEW
    } // NEW
    function showCommunityCreation(ui, state) { // NEW
        const retained = [...state.libraryDetails.values()].find(panel => panel.isConnected && panel.querySelector('form[data-quickstart-form=community-create]')); if (retained) { state.activeLibraryDetail = retained; state.scopeDetails.set(state.projectScope, retained); updateLibraryDetailVisibility(state); retained.querySelector(retained.querySelector('.trellis-community-creation-preview') ? 'h3' : 'input')?.focus(); return; } // CHANGE: pending drafts never focus a hidden field.
        const name = input('Community name'), description = descriptionField('Community description'), gardenDescription = descriptionField('Garden description'), assigned = new Set((state.communities || []).flatMap(c => c.gardens.map(g => g.diagramId))), garden = gardenSelector(state, assigned), fresh = element('option', 'Create a new first garden'), newName = input('New garden name'); // NEW
        preselectQuickstartProject(state, garden); // NEW
        const quickstartToken = ui.editor?.graph?.__trellisQuickstart?.capture(); // NEW
        const draft = state.communityDraft || {}, imageField = projectImageField(draft.fullImage), home = communityLocationField(state, state.communityDraft?.homeLocation); // CHANGE
        name.control.value = draft.name || ''; description.control.value = draft.description || ''; gardenDescription.control.value = draft.gardenDescription || ''; newName.control.value = draft.newGardenName || ''; // CHANGE: retain submitted values when restoring a creation draft.
        name.control.required = true; name.control.maxLength = 120; fresh.value = '__new'; garden.append(fresh); newName.wrap.hidden = imageField.host.hidden = garden.value !== '__new'; garden.addEventListener('change', () => { newName.wrap.hidden = imageField.host.hidden = garden.value !== '__new'; }); // NEW
        if (draft.created || draft.request) { garden.value = '__new'; newName.wrap.hidden = imageField.host.hidden = false; } // CHANGE: resume the exact retained first garden or its pending creation request.
        for (const [key, control] of Object.entries({ name: name.control, description: description.control, location: home.wrap, garden, newName: newName.control, gardenDescription: gardenDescription.control })) control.setAttribute('data-trellis-quickstart', 'community-' + key); // CHANGE
        let submission; // NEW: preview and asynchronous creation share one validated snapshot.
        function prepare() { // NEW
            const submitted = { hostingEnabled: hostingEnabled.checked, homeLocation: home.value(), name: name.control.value, description: description.control.value, gardenDescription: gardenDescription.control.value, newGardenName: newName.control.value }, diagramId = garden.value; // NEW
            let firstGarden; // NEW
            if (diagramId === '__new') { // NEW
                if (!submitted.newGardenName.trim()) throw new Error('Enter a name for the first garden.'); if (state.creating) throw new Error(EDITOR_BUSY); // NEW
                const image = draft.created ? draft.fullImage : imageField.value(); firstGarden = { name: draft.created?.entry.name || submitted.newGardenName.trim(), image }; draft.fullImage = image; // NEW
            } else { // NEW
                const selected = [...state.libraryProjects, ...(state.sourceProjects?.values() || [])].find(project => project.diagramId === diagramId && project.available && project.canRename); if (!selected) throw new Error('Choose a downloaded garden you administer or create a new garden.'); // NEW
                firstGarden = { name: selected.name, image: (selected.projectImages || selected.summary?.projectImages)?.full }; // NEW
            } // NEW
            Object.assign(draft, submitted); state.communityDraft = draft; submission = { submitted, diagramId }; return communityCreationPreview(submitted, firstGarden); // NEW
        } // NEW
        const hostingChoice = element('label'), hostingEnabled = element('input'); hostingEnabled.type = 'checkbox'; hostingEnabled.checked = draft.hostingEnabled !== false; hostingChoice.append(hostingEnabled, document.createTextNode(' Use free community hosting. This shares community directory information with the hosting service. Project contents and public listing need separate approval.')); // NEW // CHANGE: plain-language UI.
        const form = communityForm(ui, state, 'Create Garden Community', [hostingChoice, name.wrap, description.wrap, home.wrap, garden, newName.wrap, imageField.host, gardenDescription.wrap], 'Create community', async progress => { // CHANGE
            const { submitted } = submission; let { diagramId } = submission; // CHANGE
            if (diagramId === '__new') { // NEW
                if (state.creating) throw new Error(EDITOR_BUSY); state.creating = true; // NEW
                try { if (!await createStarterProject(ui, draft, { name: submitted.newGardenName.trim(), initialCityId: submitted.homeLocation.cityId, isActive: () => garden.isConnected })) return { status: 'interrupted' }; } catch (error) { progress.resume(); throw error; } finally { state.creating = false; } // CHANGE
                if (!progress.resume()) return { status: 'interrupted' }; // NEW: restore visible feedback after required Garden Settings.
                diagramId = draft.created.entry.diagramId; // CHANGE
            } // NEW
            const result = await root.trellisGardenCommunities.create({ hostingEnabled: submitted.hostingEnabled, name: submitted.name, description: submitted.description, gardenDescription: submitted.gardenDescription, homeLocation: submitted.homeLocation, diagramId }); // CHANGE: capture the current form's location alongside its other values.
            if (progress.valid()) { // NEW: a late result cannot clear another identity's draft or guide state.
                if (diagramId === quickstartToken?.diagramId) ui.editor?.graph?.__trellisQuickstart?.record('community', quickstartToken); // CHANGE
                if (state.communityDraft === draft) state.communityDraft = null; // CHANGE
            } // NEW
            return result; // CHANGE
        }, 'add', 'communities', { creation: true, prepare }); // CHANGE
        form.dataset.quickstartForm = 'community-create'; // NEW
        form.querySelector('button[type="submit"]').setAttribute('data-trellis-quickstart', 'community-submit'); // NEW
    } // NEW
    function requestCommunityGarden(ui, state, community, garden) { // NEW
        const role = roleField(), note = descriptionField('Optional note'), cache = state.projectSnapshot, login = projectLoginKey(state.session); note.control.maxLength = 4000; // CHANGE // NEW
        communityForm(ui, state, 'Request access to ' + garden.name, [element('p', garden.description), role, note.wrap], 'Send request', async () => { const projectProfile = root.TrellisProfileUI ? await root.TrellisProfileUI.current() : undefined; if (projectProfile === null) return { status: 'interrupted' }; const result = await root.trellisGardenCommunities.requestAccess({ ...(projectProfile === undefined ? {} : { projectProfile }), communityId: community.id, diagramId: garden.diagramId, preset: role.value, note: note.control.value, ...(garden.accessNotice ? { lossId: garden.accessNotice.lossId } : {}) }); if (garden.accessNotice && cache === state.projectSnapshot && login === projectLoginKey(state.session)) { mergeAccessNotices(cache, [{ ...garden.accessNotice, request: { id: result.id, status: result.status }, canRequest: false }]); persistProjectSnapshot(state); drawProjects(ui, state); } return result; }, 'add', 'requests'); // CHANGE
    } // NEW
    /** Existing community membership grants discovery, not project-administrator authority. */ // NEW
    function openCommunityManagement(ui, state, community) { // NEW
        const key = state.projectScope + ':community:' + community.id, retained = state.managementPanels.get(key); // NEW
        if (retained?.isConnected) { if (!state.activeLibraryDetail) libraryNavigation(state).tabs[state.projectScope].scroll = state.projectsBody.scrollTop; state.activeLibraryDetail = retained; state.scopeDetails.set(state.projectScope, retained); updateLibraryDetailVisibility(state); retained.querySelector('h3')?.focus(); return; } // NEW
        let panel; // NEW
        if (community.canAdminister) { const form = manageCommunity(ui, state, community); panel = form.closest('.trellis-project-action'); form.prepend(element('h4', 'Community details')); panel.dataset.libraryAdmin = 'true'; } // NEW
        else { panel = projectActionPanel(state, 'Manage ' + community.name).panel; if (community.description) panel.append(element('p', community.description)); panel.append(element('p', 'Home: ' + (community.homeLocation ? root.TrellisProjectLocation.homeLabel(community.homeLocation) : 'Location unavailable'), 'trellis-home-muted')); } // NEW
        if (!community.canAdminister && root.TrellisCommunityMembership) panel.append(root.TrellisCommunityMembership.create(community.id)); // NEW
        panel.dataset.libraryEntity = community.id; panel.dataset.libraryEntityType = 'community'; state.managementPanels.set(key, panel); // NEW
        drawCommunityManagementContents(ui, state, panel, community); // NEW
    } // NEW
    /** Refresh operational lists independently from community name, city and administrator drafts. */ // NEW
    function drawCommunityManagementContents(ui, state, panel, community) { // NEW
        for (const node of panel.querySelectorAll(':scope > .trellis-library-management-section,:scope > .trellis-library-management-toolbar,:scope > [data-library-successor]')) node.remove(); // NEW
        panel.dataset.libraryCommunityVersion = JSON.stringify([community, state.communityRequests.filter(request => request.communityId === community.id)]); // NEW
        const toolbar = element('div', null, 'trellis-home-row trellis-library-management-toolbar'); if (community.canAdminister) toolbar.append(button('Review changes', () => showDirectoryReviews(ui, state, community), 'neutral')); const add = button('Add garden', () => addCommunityGarden(ui, state, community), 'add'); add.dataset.quickstartCommunityAdd = ''; toolbar.append(add); panel.insertBefore(toolbar, panel.querySelector('form')); // NEW
        if (community.automaticSuccessor) { const notice = element('p', 'An administrator was selected automatically because no previous administrator remains eligible.', 'trellis-home-muted'); notice.dataset.librarySuccessor = ''; panel.append(notice); } // NEW
        const gardens = element('section', null, 'trellis-library-management-section'); gardens.append(element('h4', 'Gardens (' + community.gardens.filter(garden => !garden.accessNotice).length + ')')); // NEW
        for (const garden of orderedLibraryProjects(state, community.gardens)) { const row = element('div', null, 'trellis-library-management-garden'); row.append(element('strong', garden.name), element('span', garden.accessNotice ? 'Access removed' : garden.joined ? 'Joined' : 'Available to join', 'trellis-home-muted')); if (!garden.accessNotice) appendCommunityGardenActions(ui, state, community, garden, row); gardens.append(row); } panel.append(gardens); // NEW
        const requests = element('section', null, 'trellis-library-management-section'); requests.append(element('h4', 'Requests & backups')); const matching = state.communityRequests.filter(request => request.communityId === community.id), admissions = community.admissions || []; // NEW
        requests.append(element('p', outstandingRequests(matching) + ' pending access requests', 'trellis-home-muted')); const requestRows = element('div'); drawCommunityRequests(ui, state, requestRows, matching); requests.append(requestRows); // NEW
        for (const admission of admissions) { const row = element('div', null, 'trellis-library-management-garden'); row.append(element('strong', 'Garden admission: ' + admission.name)); for (const approved of [true, false]) row.append(button(approved ? 'Admit garden' : 'Decline garden', () => communityForm(ui, state, (approved ? 'Admit ' : 'Decline ') + admission.name, [element('p', admission.description || '')], approved ? 'Admit' : 'Decline', () => root.trellisGardenCommunities.decideAdmission({ communityId: community.id, admissionId: admission.id, approved }), approved ? 'add' : 'danger'), approved ? 'add' : 'danger', { title: (approved ? 'Admit ' : 'Decline ') + admission.name + ' for ' + community.name + '.' })); requests.append(row); } // NEW // CHANGE: P2 tooltip scope and prerequisites.
        if (community.administratorsPending && community.canAdminister) { // NEW
            const pageRows = element('div'), status = element('p'), more = button('More admissions', () => void loadAdmissions(next), 'neutral'); let next = null, proof = null; requests.append(pageRows, status, more); // NEW
            async function loadAdmissions(cursor = null) {
                const loadingScope = root.TrellisLoading?.begin('library-load'); // NEW: explicit work owns temporary background scheduling.
                try { // NEW
                    if (loadingScope) await loadingScope.ready; // NEW
 more.disabled = true; try { const result = await root.trellisGardenCommunities.list({ communityId: community.id, collection: 'admissions', proof, cursor }); if (!pageRows.isConnected) return; proof = result.proof; next = result.next; pageRows.replaceChildren(); for (const admission of result.rows) { const row = element('div'); row.append(element('strong', admission.name)); for (const approved of [true, false]) row.append(button(approved ? 'Admit garden' : 'Decline garden', () => communityForm(ui, state, (approved ? 'Admit ' : 'Decline ') + admission.name, [element('p', admission.description || '')], approved ? 'Admit' : 'Decline', () => root.trellisGardenCommunities.decideAdmission({ communityId: community.id, admissionId: admission.id, approved })), approved ? 'add' : 'danger', { title: (approved ? 'Admit ' : 'Decline ') + admission.name + ' for ' + community.name + '.' })); pageRows.append(row); } status.textContent = result.rows.length || next ? '' : 'No pending admissions on this page.'; more.hidden = !next; } catch (error) { status.textContent = root.TrellisUIMessages?.errorMessage(error, "Could not complete this project action.") || error.message; } finally { more.disabled = false; }                 } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
            } root.setTimeout(() => void loadAdmissions(), 0); // NEW
        } // NEW
        if (root.TrellisSyncContract?.capabilities.backup) requests.append(button('Community backups', () => showCommunityBackups(ui, state, community), 'neutral')); panel.append(requests); // NEW
    } // NEW
    /** Reuse the existing description and detach commands only for their authorized actors. */ // NEW
    function appendCommunityGardenActions(ui, state, community, garden, host, flat = false) { // CHANGE
        if (garden.canAdminister) host.append(button('Edit description', () => { // CHANGE
            const field = descriptionField('Garden description', garden.description), form = communityForm(ui, state, 'Edit description: ' + garden.name, [field.wrap], 'Save description', () => root.trellisGardenCommunities.describeGarden({ communityId: community.id, diagramId: garden.diagramId, description: field.control.value })); // CHANGE
            Object.assign(form.closest('.trellis-project-action').dataset, { libraryEntity: community.id, libraryEntityType: 'community', libraryGarden: garden.diagramId, libraryGardenAction: 'describe' }); // NEW
        }, 'neutral')); // CHANGE
        if (garden.canAdminister || community.canAdminister) { // CHANGE
            const detach = button('Detach garden', () => { // CHANGE
                const form = communityForm(ui, state, 'Detach ' + garden.name, [element('p', 'Remove ' + garden.name + ' from this community? Existing garden access is preserved.')], 'Detach garden', () => root.trellisGardenCommunities.detachGarden({ communityId: community.id, diagramId: garden.diagramId }), 'danger'); // CHANGE
                Object.assign(form.closest('.trellis-project-action').dataset, { libraryEntity: community.id, libraryEntityType: 'community', libraryGarden: garden.diagramId, libraryGardenAction: 'detach' }); // NEW
            }, 'danger', { title: 'Detach ' + garden.name + ' from ' + community.name + '; existing garden access is preserved.' }); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            if (flat) host.append(detach); else groupSecondaryActions(host, garden.name, [detach]); // CHANGE
        } // CHANGE
    } // CHANGE
    /** Backup consent retains its current coordinator checks and accepted-data operations. */ // NEW
    async function showCommunityBackups(ui, state, community) { // CHANGE
        const login = projectLoginKey(state.session), owner = state.projectsRoot, scope = state.projectScope, rows = element('div'), status = element('p'), more = button('More backups', () => void load(next), 'neutral'); let next = null, proof = null, pending = false; // NEW
        const active = () => rows.isConnected && owner === state.projectsRoot && owner.isConnected && login === projectLoginKey(state.session) && scope === state.projectScope && rows.closest('.trellis-project-action') === state.activeLibraryDetail; // NEW
        async function load(cursor = null) { // NEW
            if (pending || !active()) return; pending = true; more.disabled = true; status.textContent = 'Loading backups…'; // NEW
            try { // CHANGE
                const result = await root.trellisGardenCommunities.listBackups({ communityId: community.id, proof, cursor }); if (!active()) return; proof = result.proof; next = result.next; rows.replaceChildren(); // NEW
            for (const backup of result.backups) { const row = element('div', backup.name + (backup.enabled ? backup.ready ? ' · backup ready' : ' · downloading backup' : ' · awaiting consent')); if (backup.canDecide) row.append(button(backup.enabled ? 'Withdraw backup consent' : 'Accept backup', () => communityForm(ui, state, backup.enabled ? 'Withdraw backup consent' : 'Accept community backup', [element('p', backup.enabled ? 'Sharing switches to another approved device when ready. Existing copies remain.' : 'This computer receives the whole project and can support sharing. It gains no editing permissions.')], backup.enabled ? 'Withdraw consent' : 'Accept backup', () => root.trellisGardenCommunities.decideBackup({ communityId: community.id, shareId: backup.shareId, enabled: !backup.enabled })), 'neutral', { title: backup.enabled ? 'Withdraw this computer’s backup consent for ' + backup.name + '; existing copies are retained.' : 'Accept a complete backup of ' + backup.name + ' on this computer to support sharing. Editing permissions stay the same.' })); rows.append(row); } // NEW // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
                status.textContent = result.backups.length || next ? '' : 'No backups on this page.'; more.hidden = !next; more.textContent = 'More backups'; // NEW
            } catch (error) { if (!active()) return; status.textContent = root.TrellisUIMessages?.errorMessage(error, "Could not complete this project action.") || error.message; if (error.code === 'PROOF_ROOT_CHANGED') { proof = null; next = null; more.hidden = false; more.textContent = 'Reload backups'; } } // NEW: restart pagination with fresh authorization after directory or membership changes. // CHANGE: plain-language UI.
            finally { pending = false; more.disabled = false; } // NEW
        } // NEW
        communityForm(ui, state, 'Community backups', [rows, status, more], 'Close', async () => {}); root.setTimeout(() => void load(), 0); // CHANGE
    } // CHANGE
    /** Community hosting stays separate from project contents and optional future public listing. */ // NEW
    function communityCoordinationField(state, community) { // NEW
        const host = element('fieldset'), legend = element('legend', 'Community sharing'); host.append(legend); // CHANGE: plain-language UI.
        const login = projectLoginKey(state.session), identityId = state.session?.identityId, owner = state.projectsRoot, scope = state.projectScope; // NEW
        const active = () => host.isConnected && login === projectLoginKey(state.session) && owner === state.projectsRoot && scope === state.projectScope; // NEW // NEW
        const summary = element('p', 'Loading community hosting…'), coverage = element('p'), computers = element('div'); host.append(summary, coverage, computers); // NEW
        const preference = element('select'); for (const [value, title] of [['availability', 'Highest availability'], ['project-first', 'Administrator computers first']]) { const option = element('option', title); option.value = value; preference.append(option); } // NEW
        const label = element('label', 'Handoff preference '); label.append(preference); host.append(label); // NEW
        host.append(element('p', 'Free hosting keeps the community directory and discovery available. Project contents require separate project coverage. Human approvals still require an authorized person.')); // NEW
        const setup = element('details'), setupTitle = element('summary', 'Free hosting enrollment'); setup.append(setupTitle); // NEW
        setup.append(element('p', 'The pilot administrator issues a signed offer. Approve readable community directory processing to enroll. Public website listing remains a separate future opt-in.')); // NEW
        const offer = element('textarea'); offer.rows = 6; offer.style.width = '100%'; offer.maxLength = 262144; offer.setAttribute('aria-label', 'Operator-signed community hosting offer'); // NEW
        const consentLabel = element('label'), consent = element('input'); consent.type = 'checkbox'; consentLabel.append(consent, document.createTextNode(' I approve the service processing readable community directory data.')); // NEW
        let current = null, operationId = null; // NEW
        const feedback = element('p'); // NEW
        const act = async fields => { if (!active() || !current) throw new Error('Community or identity changed. Reopen its settings.'); const result = await root.trellisGardenCommunities.coordination({ communityId: community.id, expectedIdentityId: identityId, ...fields }); if (!active()) throw new Error('Community or identity changed during hosting preparation.'); await refresh(); return result; }; // NEW
        function showEnrollment(value) { const output = element('textarea'); output.rows = 8; output.style.width = '100%'; output.readOnly = true; output.value = JSON.stringify(value, null, 2); output.setAttribute('aria-label', 'Signed hosting control file'); setup.append(output, button('Copy control file', async () => { await root.navigator.clipboard.writeText(output.value); }, 'neutral')); } // NEW
        const request = button('Prepare hosting request', async () => { const result = await act({ operation: 'request' }); showEnrollment(result.enrollment); }, 'neutral', { title: "Prepare a hosting request for this community." }); // NEW // CHANGE: P2 tooltip scope and prerequisites.
        const approve = button('Approve free hosting', async () => { // NEW
            if (!consent.checked) throw new Error('Approve directory data processing first.'); operationId ||= root.crypto.randomUUID(); // NEW
            await act({ operation: 'hosting', hosting: JSON.parse(offer.value), revision: current.revision, operationId }); operationId = null; feedback.textContent = 'Hosting approval submitted. Export enrollment after it is accepted.'; // NEW
        }, 'add', { title: "Approve the displayed free-hosting offer for this community." }); // NEW // CHANGE: P2 tooltip scope and prerequisites.
        offer.addEventListener('input', () => { operationId = null; }); // NEW
        const enrollment = button('Export accepted enrollment', async () => { const result = await act({ operation: 'enrollment' }); if (!result.enrollment.hosting) throw new Error('Hosting approval is not accepted yet.'); showEnrollment(result.enrollment); }, 'neutral', { title: "Export the accepted hosting enrollment for this community." }); // NEW // CHANGE: P2 tooltip scope and prerequisites.
        setup.append(request, offer, consentLabel, approve, enrollment); host.append(setup); // NEW
        const save = button('Save backup preference', () => act({ operation: 'policy', preset: preference.value, revision: current.revision, operationId: root.crypto.randomUUID() }), 'add', { title: "Save this community’s preferred sharing computers." }); // NEW // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
        const handoff = button('Prefer administrator computers', () => act({ operation: 'policy', preset: 'project-first', revision: current.revision, operationId: root.crypto.randomUUID() }), 'neutral', { title: "Use administrator computers for sharing when ready." }); // CHANGE: remote administrators change accepted preference; the hosted incumbent performs the verified handback. // NEW // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
        const disable = button('Disable hosting…', async () => { if (!root.confirm('Turn off community hosting? The hosted copy is kept for 30 days.')) return; return act({ operation: 'disable', revision: current.revision, operationId: root.crypto.randomUUID() }); }, 'danger', { title: "Review turning off hosting for this community." }); // NEW // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
        host.append(save, handoff, disable, element('p', 'Choose Prefer administrator computers before turning off hosting. The backup must stay ready for 60 seconds.'), feedback); // NEW // CHANGE: plain-language UI.
        async function refresh() { // NEW
            if (!active()) return; // NEW
            try { // NEW
                const value = await root.trellisGardenCommunities.coordination({ communityId: community.id, operation: 'status' }); if (!active()) return; current = value; preference.value = value.policy.preset; // NEW
                const hosted = value.computers.find(computer => computer.source === 'hosted'); summary.textContent = value.hosting.state === 'active' ? 'Free community hosting enabled' : value.hosting.state === 'retained' ? 'Hosting disabled · copy retained for 30 days' : value.requested ? 'Free hosting requested · awaiting pilot enrollment' : 'Community hosting disabled'; // NEW // CHANGE: plain-language UI.
                coverage.textContent = hosted?.deviceId === value.currentDeviceId ? 'Sharing supported by: Trellis hosting' : 'Sharing supported by: administrator computer'; // NEW // CHANGE: plain-language UI.
                computers.replaceChildren(); for (const computer of value.computers) computers.append(element('p', (computer.source === 'hosted' ? 'Trellis hosted service' : 'Administrator computer ' + computer.deviceId.slice(0, 8)) + ' · ' + (computer.ready ? 'Ready' : 'Readiness not confirmed') + ' · ' + (computer.uptime?.percent == null ? 'No uptime history' : computer.uptime.percent.toFixed(1) + '% reported uptime'))); // NEW
                for (const control of [save, request, approve, enrollment, preference]) control.disabled = !value.canManage; disable.disabled = !value.canManage || !value.hosting.enabled; handoff.disabled = !value.canManage || hosted?.deviceId !== value.currentDeviceId; // NEW
            } catch (error) { summary.textContent = 'Community hosting status unavailable'; feedback.textContent = root.TrellisUIMessages?.errorMessage(error, "Could not complete this project action.") || error.message; } // NEW // CHANGE: plain-language UI.
        } // NEW
        root.setTimeout(() => void refresh(), 0); return host; // NEW
    } // NEW
    function manageCommunity(ui, state, community) { // NEW
        const name = input('Community name'), description = descriptionField('Community description', community.description); name.control.value = community.name; name.control.required = true; name.control.maxLength = 120; // NEW
        const home = communityLocationField(state, community.homeLocation); // NEW
        const identities = element('fieldset'); identities.append(element('legend', 'Community administrators')); // NEW
        for (const identityId of community.memberIds || community.administrators || []) { const label = element('label'), control = element('input'); control.type = 'checkbox'; control.value = identityId; control.checked = community.administrators.includes(identityId); label.append(control, document.createTextNode(identityId === state.session.identityId ? 'You' : identityId)); identities.append(label); } // NEW
        if (community.administratorsPending) pagedAdministratorField(state, community, identities); // NEW
        const form = communityForm(ui, state, 'Manage ' + community.name, [name.wrap, description.wrap, home.wrap, identities, ...(root.TrellisCommunityMembership ? [root.TrellisCommunityMembership.create(community.id)] : []), communityCoordinationField(state, community)], 'Save changes', async () => { await root.trellisGardenCommunities.update({ communityId: community.id, name: name.control.value, description: description.control.value, homeLocation: home.value() }); await root.trellisGardenCommunities.setAdministrators({ communityId: community.id, ...(identities.administratorChanges ? { changes: identities.administratorChanges() } : { identityIds: [...identities.querySelectorAll('input:checked')].map(c => c.value) }) }); }); // CHANGE
        root.TrellisQuickstartCatalog?.bindSurface(form.closest('[data-quickstart-section]') || form, 'manage-community', { communityId: community.id }); // NEW
        root.TrellisQuickstartCatalog?.bindControls({ 'community-details': [name.control, description.control], 'community-admins': Array.from(identities.querySelectorAll('input')) }); return form; // CHANGE: the contextual host adds the existing community operations.
    } // NEW
    /** Starter setup and admission retain separate success states so retries reuse the created project. */
    function addCommunityGarden(ui, state, community) { // CHANGE
        state.communityGardenDrafts ||= new Map(); const draft = state.communityGardenDrafts.get(community.id) || {}; state.communityGardenDrafts.set(community.id, draft); // CHANGE
        const assigned = new Set((state.communities || []).flatMap(group => group.gardens.map(garden => garden.diagramId))), garden = gardenSelector(state, assigned), description = descriptionField('Garden description', draft.description || ''), name = input('New garden name'), fresh = element('option', 'Create a new garden…'); // CHANGE
        fresh.value = '__new'; garden.append(fresh); preselectQuickstartProject(state, garden); // CHANGE
        if (draft.garden && [...garden.options].some(option => option.value === draft.garden)) garden.value = draft.garden; // CHANGE
        if (draft.created || draft.request) garden.value = '__new'; name.control.value = draft.name || ''; garden.disabled = !!draft.created; name.control.readOnly = !!draft.created; name.wrap.hidden = garden.value !== '__new'; // CHANGE
        garden.addEventListener('change', () => { name.wrap.hidden = garden.value !== '__new'; draft.garden = garden.value; }); // CHANGE
        const imageField = projectImageField(draft.fullImage); imageField.host.hidden = garden.value !== '__new'; garden.addEventListener('change', () => { imageField.host.hidden = garden.value !== '__new'; }); // NEW
        const quickstartToken = ui.editor?.graph?.__trellisQuickstart?.capture(); garden.setAttribute('data-trellis-quickstart', 'community-garden'); description.control.setAttribute('data-trellis-quickstart', 'community-gardenDescription'); name.control.setAttribute('data-trellis-quickstart', 'community-newName'); // CHANGE
        const form = communityForm(ui, state, 'Add garden to ' + community.name, [garden, name.wrap, imageField.host, description.wrap], 'Request admission', async progress => { // CHANGE
            Object.assign(draft, { garden: garden.value, name: draft.created ? draft.name : name.control.value.trim(), description: description.control.value }); // CHANGE
            let diagramId = draft.created?.entry.diagramId || garden.value; // CHANGE
            if (garden.value === '__new' && !draft.setupComplete) { // CHANGE
                if (!draft.created) draft.fullImage = imageField.value(); // NEW
                if (!draft.name) throw new Error('Enter a name for the new garden.'); // CHANGE
                if (state.creating) throw new Error(EDITOR_BUSY); state.creating = true; // CHANGE
                try { if (!await createStarterProject(ui, draft, { name: draft.name, initialCityId: community.homeLocation?.cityId, isActive: () => garden.isConnected })) { progress.resume(); return { status: 'interrupted' }; } } // CHANGE
                catch (error) { progress.resume(); throw error; } finally { state.creating = false; } // CHANGE
                if (!progress.resume()) return { status: 'interrupted' }; diagramId = draft.created.entry.diagramId; draft.setupComplete = true; // CHANGE: a retry after admission failure does not reopen completed Garden Settings. // CHANGE
            } // CHANGE
            if (!diagramId) throw new Error('Choose a downloaded garden you administer or create a new garden.'); // CHANGE
            const result = await root.trellisGardenCommunities.addGarden({ communityId: community.id, diagramId, description: draft.description }); // CHANGE
            if (diagramId === quickstartToken?.diagramId) ui.editor?.graph?.__trellisQuickstart?.record('community', quickstartToken); // CHANGE
            state.communityGardenDrafts.delete(community.id); // CHANGE
            const folds = state.projectFoldPreferences.get(state.projectFoldScope); if (folds) folds.details['community:' + community.id] = true; // CHANGE
            return result; // CHANGE
        }, 'add', 'communities', { creation: true, onFailure() { garden.disabled = !!draft.created; name.control.readOnly = !!draft.created; }, success: result => result?.status === 'pending' ? 'Garden admission is waiting for community approval.' : ['waiting', 'queued'].includes(result?.status) ? result.reason || 'Garden admission queued. Waiting for peers to connect.' : 'Garden added to ' + community.name + '.' }); // CHANGE
        form.dataset.quickstartForm = 'community-admit'; form.querySelector('button[type="submit"]').setAttribute('data-trellis-quickstart', 'community-submit'); // CHANGE
    } // CHANGE

    /** Reuse the community form lifecycle for a fresh command signed by the reviewing administrator. */ // CHANGE
    function redoDirectoryReview(ui, state, community, review) { // CHANGE
        const fields = [], requestId = root.crypto.randomUUID(); let data = () => ({}); // CHANGE
        if (review.kind === 'details') { // CHANGE
            const name = input('Community name'), description = descriptionField('Community description', community.description); name.control.value = community.name; name.control.required = true; name.control.maxLength = 120; // CHANGE
            const home = communityLocationField(state, community.homeLocation); // NEW
            fields.push(name.wrap, description.wrap, home.wrap); data = () => ({ name: name.control.value, description: description.control.value, homeLocation: home.value() }); // CHANGE
        } else if (review.kind === 'administrators') { // CHANGE
            const identities = element('fieldset'); identities.append(element('legend', 'Community administrators')); // CHANGE
            for (const identityId of community.memberIds || community.administrators || []) { const label = element('label'), control = element('input'); control.type = 'checkbox'; control.value = identityId; control.checked = community.administrators.includes(identityId); label.append(control, document.createTextNode(identityId === state.session.identityId ? 'You' : identityId)); identities.append(label); } // CHANGE
            fields.push(identities); data = () => ({ identityIds: [...identities.querySelectorAll('input:checked')].map(control => control.value) }); // CHANGE
        } else if (['garden-description', 'admission'].includes(review.kind)) { // CHANGE
            const garden = community.gardens.find(garden => garden.diagramId === review.data.diagramId), description = descriptionField('Garden description', garden?.description || ''); // CHANGE
            fields.push(description.wrap); data = () => ({ description: description.control.value }); // CHANGE
        } else fields.push(element('p', review.kind === 'detach' ? 'Confirm detaching the garden from its current community.' : review.kind === 'admit' ? 'Confirm admitting the currently pending garden.' : 'Confirm declining the currently pending garden.')); // CHANGE
        communityForm(ui, state, 'Redo community change', fields, 'Submit change', () => root.trellisGardenCommunities.resolveDirectoryReview({ communityId: community.id, reviewId: review.id, action: 'redo', requestId, data: data() })); // CHANGE
    } // CHANGE
    /** Read review pages explicitly and render peer-authored text through textContent. */ // CHANGE
    function showDirectoryReviews(ui, state, community) { // CHANGE
        const helpCommunity = community.id; // NEW: bind the review to its named community.
        const { panel, close } = projectActionPanel(state, 'Community changes to review'), rows = element('div'), status = element('p', '', 'trellis-home-muted'), more = button('More changes', () => load()); // CHANGE
        root.TrellisQuickstartCatalog?.bindSurface(panel, 'manage-community', { communityId: helpCommunity }); // NEW
        root.TrellisQuickstartCatalog?.bindControls({ 'community-reviews': [rows, more] }); // NEW: semantic guide targets retain native behavior.
        const cache = state.projectSnapshot, login = projectLoginKey(state.session), valid = () => panel.isConnected && state.projectSnapshot === cache && projectLoginKey(state.session) === login; // CHANGE
        let after = null, busy = false; status.setAttribute('aria-live', 'polite'); panel.append(rows, status, more, button('Close', close, 'close')); // CHANGE
        async function load() { // CHANGE
            if (busy || !valid()) return; busy = true; more.disabled = true; // CHANGE
            try { // CHANGE
                const page = await root.trellisGardenCommunities.listDirectoryReviews({ communityId: community.id, after }); if (!valid()) return; // CHANGE
                for (const review of page.entries) { // CHANGE
                    const row = element('div', null, 'trellis-project-row'); row.append(element('strong', review.kind.replaceAll('-', ' ')), element('p', 'Submitted by ' + review.actorIdentityId), element('pre', JSON.stringify(review.data, null, 2))); // CHANGE
                    const requestId = root.crypto.randomUUID(); // CHANGE
                    row.append(button('Keep current', () => communityForm(ui, state, 'Keep current community state', [element('p', 'Dismiss this proposed change?')], 'Keep current', () => root.trellisGardenCommunities.resolveDirectoryReview({ communityId: community.id, reviewId: review.id, action: 'keep', requestId })), 'neutral')); // CHANGE
                    if (review.canRedo) row.append(button('Redo', () => redoDirectoryReview(ui, state, community, review), 'neutral')); else row.append(element('p', review.reason, 'trellis-home-muted')); // CHANGE
                    rows.append(row); // CHANGE
                } // CHANGE
                after = page.next; more.hidden = !after; if (!rows.children.length) showFeedback(status, 'No community changes need review.'); // CHANGE
            } catch (error) { if (valid()) showFeedback(status, error.message, 'error'); } // CHANGE
            finally { busy = false; if (valid()) more.disabled = false; } // CHANGE
        } // CHANGE
        void load(); // CHANGE
    } // CHANGE
    /** Move only secondary controls into a native disclosure with the existing popover lifecycle. */
    function groupSecondaryActions(host, label, controls) { // CHANGE
        if (!controls.length) return; // CHANGE
        const menu = element('details', null, 'trellis-project-menu trellis-community-actions'), summary = element('summary', 'Actions'), items = element('div', null, 'trellis-project-menu-items'); // CHANGE
        menu.setAttribute('data-project-popover', 'actions'); const key = 'actions:' + (controls[0].getAttribute('data-project-focus') || label); menu.setAttribute('data-project-details', key); summary.setAttribute('data-project-focus', key); summary.setAttribute('aria-label', 'Actions for ' + label); root.Trellis?.ui?.applyButtonStyle?.(summary, 'neutral', { compact: true }); // CHANGE
        items.append(...controls); menu.append(summary, items); host.append(menu); // CHANGE
        items.addEventListener('click', event => { if (event.target.closest('button')) menu.open = false; }); return menu; // CHANGE
    } // CHANGE

    /** A discovery row never opens or reads an unjoined garden canvas. */ // NEW
    function communityListingRow(ui, state, community, garden, context = '') { // NEW
        if (garden.accessNotice) return projectRow(ui, state, garden); // NEW
        const key = 'discovery:' + community.id + ':' + garden.diagramId, nodeKey = (context || state.projectScope) + ':' + key, token = JSON.stringify([garden, state.communityRequests]), cached = state.projectRowNodes.get(nodeKey); if (cached?.token === token) return cached.row; // NEW
        const row = element('div', null, 'trellis-home-garden'), info = element('div', null, 'trellis-project-info'), controls = element('div', null, 'trellis-project-controls'); // NEW
        info.append(element('strong', garden.name), rowRefreshIndicator(garden.joined ? projectRefreshKey(garden) : key)); if (garden.description) info.append(element('span', garden.description, 'trellis-home-muted')); info.append(element('span', peopleText([garden], false, !!garden.joined), 'trellis-home-muted')); // NEW
        if (garden.joined) controls.append(element('span', 'Project details unavailable. Reload to try again.', 'trellis-home-muted')); // NEW
        else { const pending = state.communityRequests.find(request => request.diagramId === garden.diagramId && request.requesterIdentityId === state.session?.identityId && ['queued', 'waiting', 'pending'].includes(request.status)); if (pending) controls.append(element('span', 'Access request ' + pending.status, 'trellis-home-muted')); else controls.append(button('Request access', () => requestCommunityGarden(ui, state, community, garden), 'add')); } // NEW
        const location = projectLocation(state, garden); row.append(info, accessCell(garden, garden.joined ? 'Joined' : 'Available to join'), location, controls); decorateProjectRow(row, { ...garden, communityId: community.id }, false, ui, state); state.projectRowNodes.set(nodeKey, { token, row }); return row; // NEW
    } // NEW
    // The overview edits a thumbnail (initially inherited from the cover).
    // The selected community edits its full cover, independent of its garden layout.
    function communityPhoto(ui, state, community) {
        const owner = { kind: 'community', id: community.id }, login = projectLoginKey(state.session);
        const expectedIdentityId = state.session.identityId, expectedGeneration = state.session.generation;
        const target = state.selectedCommunityId ? 'full' : 'thumbnail';
        const key = 'community:' + owner.id + ':journal:' + target;
        const previous = state.projectRowNodes.get(key);
        if (previous?.row.querySelector('.trellis-avatar-editor') || previous?.row.dataset.pending) {
            previous.checkAccess();
            return previous.row;
        }
        const panel = element('div', null, 'trellis-community-journal-cover trellis-project-image-host');
        const journal = journalButton(state, owner, community.name, key, () => openJournal(ui, state, community,
            () => state.projectRowNodes.get(key)?.refresh()));
        panel.append(journal);
        const active = () => panel.isConnected && login === projectLoginKey(state.session);
        async function call(method, data = {}) {
            try { return await root.trellisJournal[method]({ owner, expectedIdentityId, expectedGeneration, ...data }); }
            catch (error) {
                if (active() && ['JOURNAL_ACCESS_REMOVED', 'JOURNAL_IDENTITY_CHANGED'].includes(error.code)) {
                    // Let the shared editor report the error before detaching its controls.
                    root.setTimeout(() => { if (active()) retire(); }, 0);
                }
                throw error;
            }
        }
        function retire() {
            delete panel.dataset.pending;
            const control = panel.querySelector('.trellis-avatar-control');
            if (control) root.TrellisSplashEnhancements.finishAvatarEditing(control, false);
            if (control && state.confirmation?.imageControl === control) state.confirmation.invalidate();
            panel.replaceChildren(journal);
        }
        async function checkAccess() {
            try {
                const value = await call('read');
                if (active() && !value.canManage) { retire(); void refresh(); }
            } catch { /* A transient read failure must not discard an active crop. */ }
        }
        // An offline submission is durable but not yet published. Leave the journal
        // navigable and wait for the original receipt before allowing another crop.
        async function confirmSave(result) {
            if (!result.ok || result.state === 'rejected') throw Error(result.reason || 'Could not save this community image.');
            if (result.state === 'accepted') return true;
            if (!active()) return false;
            const message = element('p', result.reason || 'Saved on this device · confirmation pending.');
            message.setAttribute('role', 'status'); panel.append(message);
            panel.dataset.pending = result.operationId;
            panel.querySelector('.trellis-avatar-wrap').inert = true;
            async function check() {
                if (!active() || !message.isConnected) { delete panel.dataset.pending; return; }
                try {
                    const receipt = await call('operationStatus', { operationId: result.operationId });
                    if (!active() || !message.isConnected) { delete panel.dataset.pending; return; }
                    if (receipt.state === 'accepted' || receipt.state === 'rejected') {
                        delete panel.dataset.pending;
                        if (receipt.state === 'accepted') { message.remove(); void refresh(); }
                        else {
                            message.textContent = receipt.reason || 'The community image was rejected. Please try again.';
                            panel.querySelector('.trellis-avatar-wrap').inert = false;
                        }
                        return;
                    }
                } catch (error) { message.textContent = error.message; }
                root.setTimeout(check, 2500);
            }
            root.setTimeout(check, 1500);
            return false;
        }
        let version = 0;
        async function refresh() {
            const request = ++version;
            const valid = () => active() && request === version;
            try {
                const value = await call('read');
                if (!valid()) return;
                const photos = value.cover?.content.photos;
                if (!photos?.length) { retire(); return; }
                const index = target === 'thumbnail' && photos.length > 1 ? 1 : 0;
                const image = await call('media', { entryId: 'cover', index, photoAsset: photos[index].asset });
                if (!valid()) return;
                retire();
                const shape = index ? photos[index].shape || 'landscape' : 'landscape';
                if (value.canManage && root.TrellisSplashEnhancements && root.TrellisJournal.communityImageControls) {
                    await root.TrellisJournal.communityImageControls(panel, {
                        call, valid, name: community.name, confirmSave,
                        inline: { target, slot: index ? 'thumbnail' : 'full', record: { version: '1', dataUrl: image.dataUrl, shape },
                            beginEdit() {
                                const id = state.projectImageRequest = (state.projectImageRequest || 0) + 1;
                                return () => state.projectImageRequest === id && !panel.closest('[hidden]') && !state.activeLibraryDetail;
                            }
                        }
                    });
                } else {
                    const frame = element('div', null, 'trellis-project-image-frame'), img = element('img');
                    frame.dataset.shape = shape; img.alt = 'Image for ' + community.name;
                    img.addEventListener('error', () => frame.remove());
                    img.src = image.dataUrl; frame.append(img); panel.prepend(frame);
                }
            } catch (error) {
                if (valid()) retire(); // Missing media must never hide the journal button.
            }
        }
        state.projectRowNodes.set(key, { row: panel, refresh, checkAccess });
        void refresh();
        return panel;
    }
    /** Community browsing exposes membership groups; administration has its own contextual view. */ // CHANGE
    function drawCommunityGroups(ui, state, projects, communities = state.communities, paged = false) { // CHANGE
        const query = paged ? '' : state.search.toLowerCase().trim(), visibleGardens = []; let shown = 0; // CHANGE
        for (const community of communities || []) { // CHANGE
            if (community.unsupported) { const notice = element('section'); notice.append(element('h3', community.name), element('p', community.reason)); state[state.projectTab + 'Rows'].append(notice); shown++; continue; } // NEW
            const communityMatches = [community.name, community.description, community.homeLocation ? root.TrellisProjectLocation.homeLabel(community.homeLocation) : ''].join(' ').toLowerCase().includes(query), gardens = community.gardens.filter(garden => communityMatches || [garden.name, garden.description, cityLabel(projectCity(garden))].join(' ').toLowerCase().includes(query)); // NEW
            const byId = new Map(projects.map(row => [row.diagramId, row]));
            const currentModel = community.gardens.some(row => row.projectOwnership === 1 || byId.get(row.diagramId)?.projectOwnership === 1);
            if (state.selectedCommunityId && !paged && (currentModel || directoryChoices(state).accessFilter !== 'all')) {
                const entries = community.gardens.map(garden => ({ ...garden, ...(garden.joined ? byId.get(garden.diagramId) : {}), communityName: community.name }));
                gardens.splice(0, gardens.length, ...filteredProjects(state, entries, query, true));
            }
            if (!communityMatches && !gardens.length) continue; shown++; visibleGardens.push(...gardens); // NEW
            const group = element('section', null, 'trellis-community-card'), toolbar = element('div', null, 'trellis-home-row trellis-community-toolbar'); group.dataset.communityId = community.id; // CHANGE
            if (!state.selectedCommunityId) { const title = button(community.name, () => state.setProjectView('community:' + community.id), 'open'); title.classList.add('trellis-community-title'); group.append(title); } // NEW
            if (!community.accessNotice && root.trellisJournal && root.TrellisJournal) {
                group.prepend(communityPhoto(ui, state, community));
            }
            toolbar.append(community.accessNotice ? accessRemovedIndicator() : rowRefreshIndicator('community:' + community.id)); group.append(toolbar); // CHANGE
            if (community.homeLocation) group.append(element('p', root.TrellisProjectLocation.homeLabel(community.homeLocation), 'trellis-home-muted')); if (community.description) group.append(element('p', community.description, 'trellis-community-description')); // CHANGE
            if (community.accessNotice) group.append(element('p', 'New invitation required', 'trellis-home-muted'), removeAccessNoticeButton(ui, state, community.accessNotice)); // CHANGE
            else { const manage = button('Manage community', () => openCommunityManagement(ui, state, community), 'neutral'), add = button('Add garden', () => addCommunityGarden(ui, state, community), 'add'); add.dataset.quickstartCommunityAdd = ''; add.setAttribute('data-project-focus', 'community:' + community.id + ':Add garden'); toolbar.append(manage, add); if (root.trellisMemberHub?.directory && root.TrellisMemberHub) toolbar.append(button('Members', event => void root.TrellisMemberHub.open(ui, { view: 'directory', group: { kind: 'community', id: community.id }, anchor: event.currentTarget }), 'open')); } // CHANGE
            if (!state.selectedCommunityId) { state.communitiesRows.append(group); continue; } // NEW
            if (currentModel || directoryChoices(state).accessFilter !== 'all' || directoryChoices(state).sort !== 'access') {
                const rows = element('div', null, 'trellis-library-entries');
                for (const garden of orderedLibraryProjects(state, gardens)) {
                    const own = byId.get(garden.diagramId);
                    rows.append(garden.joined && own && !own.catalogOnly ? projectRow(ui, state, own) : communityListingRow(ui, state, community, garden));
                }
                if (!gardens.length) rows.append(gardenEmptyMessage(ui, state, 'communities', state.search.trim()));
                group.append(rows);
            } else for (const joined of [true, false]) { // CHANGE
                const members = gardens.filter(garden => garden.joined === joined), total = community.gardens.filter(garden => garden.joined === joined && !garden.accessNotice).length; if (!members.length && query) continue; // NEW
                const membership = foldedGroup(state, 'community:' + community.id + (joined ? ':joined' : ':not-joined'), (joined ? 'Joined gardens' : 'Available to join') + ' · ' + entityCount(members.filter(garden => !garden.accessNotice).length, total, 'projects') + removedCount(members), joined), rows = element('div', null, 'trellis-library-entries'); membership.classList.add('trellis-community-inset'); // CHANGE
                for (const garden of orderedLibraryProjects(state, members)) { const project = projects.find(project => project.diagramId === garden.diagramId); rows.append(garden.accessNotice ? projectRow(ui, state, garden) : garden.joined && project && !project.catalogOnly ? projectRow(ui, state, project) : communityListingRow(ui, state, community, garden)); } // CHANGE
                if (!members.length) rows.append(libraryEmptyMessage(ui, state, { kind: 'communities', text: paged && community.gardenCount ? 'No gardens on this page.' : joined ? 'No joined gardens.' : 'No gardens available to join.', community, focusKey: 'community:' + community.id + (joined ? ':joined' : ':not-joined') })); membership.append(rows); group.append(membership); // CHANGE
            } // CHANGE
            state.communitiesRows.append(group); // CHANGE
        } // CHANGE
        const gardens = communities.flatMap(community => community.gardens); if (state.selectedCommunityId) sectionCount(state, 'communities', visibleGardens.filter(garden => !garden.accessNotice).length, gardens.filter(garden => !garden.accessNotice).length, 'projects', visibleGardens); else sectionCount(state, 'communities', shown, communities.length, 'communities', gardens); // CHANGE
        if (!shown) state.communitiesRows.append(libraryEmptyMessage(ui, state, { kind: 'communities', text: query ? 'No matching gardens or communities. Clear search to see all.' : 'No communities yet. Create a community or join an invited garden.', query })); // CHANGE
    } // CHANGE
    function reviewAccessRequests(ui, state, initialId) {
        const login = projectLoginKey(state.session), snapshot = state.projectSnapshot;
        const owner = state.activeLibraryDetail?.dataset.libraryEntity;
        const query = owner ? '' : String(state.search || '').trim().toLowerCase();
        const {panel, close} = projectActionPanel(state, 'Review access request');
        const workspace = element('div', null, 'trellis-request-review'), list = element('div', null, 'trellis-request-list');
        const detail = element('div'), status = element('p', '', 'trellis-home-muted');
        const back = button('← Pending requests', () => {
            workspace.classList.remove('show-request');
            list.querySelector('[aria-pressed=true]')?.focus();
        }, 'open');
        back.classList.add('trellis-request-back');
        status.setAttribute('aria-live', 'polite');
        workspace.append(list, detail);
        panel.append(status, workspace);
        root.TrellisQuickstartCatalog?.bindSurface(panel, 'community');
        let activeId = initialId, version, queueVersion, busy = false;
        const completed = new Set();
        const valid = () => panel.isConnected && snapshot === state.projectSnapshot && login === projectLoginKey(state.session);
        function pending() {
            return state.communityRequests.filter(item => item.canDecide && !completed.has(item.id) &&
                (!owner || owner === item.communityId) &&
                [item.gardenName, item.requesterName, item.note, item.status].join(' ').toLowerCase().includes(query));
        }
        function review(request) {
            const form = element('form', null, 'trellis-home-form');
            const role = roleField(''), placeholder = element('option', 'Choose a role');
            placeholder.value = '';
            role.prepend(placeholder);
            role.value = '';
            role.required = true;
            const scopes = element('fieldset'), note = descriptionField('Optional response');
            const guidance = element('p', '', 'trellis-home-muted');
            guidance.setAttribute('aria-live', 'polite');
            note.control.maxLength = 4000;
            scopes.append(element('legend', 'Editing scopes'));
            for (const scope of request.scopes) {
                const label = element('label'), control = element('input');
                control.type = 'checkbox';
                control.dataset.scopeId = scope.id;
                control.dataset.pageId = scope.pageId || '';
                if (scope.canGrantCoordinator === false) control.dataset.restrictCoordinator = 'true';
                label.append(control, document.createTextNode(scope.label));
                scopes.append(label);
            }
            const actions = element('div', null, 'trellis-home-row trellis-library-form-actions');
            const approve = button('Approve access', null, 'add');
            approve.type = 'submit';
            const deny = button('Deny access', () => decide(false), 'danger', {title:'Deny this garden access request.'});
            const checked = () => [...scopes.querySelectorAll('input:checked')].map(c => ({id:c.dataset.scopeId, pageId:c.dataset.pageId}));
            function update() {
                const restricted = role.value === 'coordinator' && scopes.querySelector('[data-restrict-coordinator]:checked');
                guidance.textContent = restricted ? 'You cannot grant Coordinator for every selected area. Choose a different role or change the areas.' :
                    !role.value || !checked().length ? 'Choose a role and at least one area to approve access.' : '';
                guidance.hidden = !guidance.textContent;
                approve.disabled = busy || !!guidance.textContent;
                deny.disabled = busy;
            }
            async function decide(approved) {
                if (busy || !valid() || state.activeLibraryDetail !== panel || !form.isConnected) return;
                update();
                if (approved && approve.disabled) return;
                if (JSON.stringify(pending().find(item => item.id === request.id)) !== version) {
                    draw();
                    showFeedback(status, 'The request changed. Review the current details before deciding.', 'error');
                    return;
                }
                busy = true;
                update();
                for (const control of workspace.querySelectorAll('input,textarea,select,button')) control.disabled = true;
                try {
                    const result = await root.trellisGardenCommunities.decideAccess({
                        requestId: request.id, approved, note: note.control.value,
                        ...(approved ? {preset:role.value, scopes:checked()} : {})
                    });
                    if (!valid()) return;
                    completed.add(request.id);
                    status.textContent = result?.reason || (approved ? 'Approved access for ' : 'Denied access for ') + request.requesterName + '.';
                    await refreshProjects(ui, state, {section:'requests'});
                } catch (error) {
                    if (valid()) showFeedback(status, error.message, 'error');
                } finally {
                    busy = false;
                    if (valid()) {
                        for (const control of workspace.querySelectorAll('input,textarea,select,button')) control.disabled = false;
                        update();
                        draw();
                    }
                }
            }
            actions.append(approve, deny, button('Cancel', close, 'close'));
            form.append(element('h4', request.requesterName + ' · ' + request.gardenName), element('p', request.note || 'No note.'));
            if (request.preset) form.append(element('p', 'Requested role · ' + request.preset, 'trellis-home-muted'));
            form.append(role, scopes, guidance, note.wrap, actions);
            form.addEventListener('change', update);
            form.addEventListener('submit', event => { event.preventDefault(); void decide(true); });
            update();
            detail.replaceChildren(back, form);
        }
        function draw() {
            if (busy || !valid()) return;
            const requests = pending();
            if (!requests.length) { close(); return; }
            const request = requests.find(item => item.id === activeId) || requests[0];
            const nextVersion = JSON.stringify(request), nextQueue = JSON.stringify(requests);
            if (queueVersion !== nextQueue) {
                queueVersion = nextQueue;
                const previous = list.scrollTop;
                list.replaceChildren(element('h4', 'Pending requests · ' + requests.length));
                for (const item of requests) {
                    const select = button(item.requesterName + ' · ' + item.gardenName, () => {
                        if (busy) return;
                        activeId = item.id;
                        status.textContent = '';
                        draw();
                        workspace.classList.add('show-request');
                        detail.querySelector('select')?.focus({preventScroll:true});
                    }, 'open');
                    select.dataset.requestId = item.id;
                    list.append(select);
                }
                list.scrollTop = previous;
            }
            activeId = request.id;
            for (const entry of list.querySelectorAll('button')) entry.setAttribute('aria-pressed', String(entry.dataset.requestId === activeId));
            if (version !== nextVersion) {
                version = nextVersion;
                review(request);
                workspace.classList.add('show-request');
                if (state.activeLibraryDetail === panel) detail.querySelector('select')?.focus({preventScroll:true});
            }
        }
        panel.updateRequests = draw;
        draw();
    }
    function drawCommunityRequests(ui, state, host, requests) { // CHANGE
        if (!host) return; host.replaceChildren(); // CHANGE
        for (const request of requests) { // NEW
            const nodeKey = 'request:' + request.id, token = JSON.stringify(request), cached = state.projectRowNodes.get(nodeKey); if (cached?.token === token) { host.append(cached.row); continue; } // CHANGE: preserve unchanged request rows within a reloaded section.
            const row = element('div', null, 'trellis-project-row'); row.append(element('strong', request.gardenName), element('p', request.requesterName + ' — ' + request.status), element('p', request.note || 'No note.')); if (request.decisionNote) row.append(element('p', request.decisionNote)); // NEW
            if (request.canDecide) row.append(button('Review request', () => reviewAccessRequests(ui, state, request.id), 'open'));
            for (const action of row.querySelectorAll('button')) action.setAttribute('data-project-focus', 'request:' + request.id + ':' + action.textContent); state.projectRowNodes.set(nodeKey, { token, row }); host.append(row); // CHANGE
        } // NEW
        if (!host.children.length) host.append(element('p', state.session ? 'No access requests.' : 'Log in to review access requests.', 'trellis-home-muted')); // NEW
    } // NEW
    /** Use the application name dialog so desktop Rename does not depend on browser prompt. */ // NEW
    function renameProject(ui, state, project) { // NEW
        const login = projectLoginKey(state.session); // CHANGE
        const dialog = new root.FilenameDialog(ui, project.projectName || project.name, 'Rename', async name => { // CHANGE
            try { // CHANGE
                if (login !== projectLoginKey(state.session)) return; // CHANGE: a stale editor cannot act under another login.
                if (ui.getCurrentFile()?.fileObject?.path === project.path) await root.Trellis?.sharing?.settleObjectEdits?.({ release: true }); // NEW
                if (login !== projectLoginKey(state.session)) return;
                const fields = await root.trellisGardenLibrary.rename({ diagramId: project.diagramId, name });
                if (login !== projectLoginKey(state.session)) return;
                await Promise.all([refreshManagedProject(ui, state, project.diagramId, { fields }), root.Trellis?.sharing?.adoptOwnProjectName?.(project.diagramId)]);
            } // NEW
            catch (error) { ui.handleError(error); } // NEW
        }, 'Project name', name => !!name.trim()); // NEW
        const control = dialog.container.querySelector('input'), preview = element('p', '', 'trellis-home-muted'); // NEW
        if (control && root.TrellisProjectNaming) { control.maxLength = 240; const update = () => { preview.textContent = 'Filename: ' + root.TrellisProjectNaming.filename(control.value, project.suffix || ''); }; control.addEventListener('input', update); update(); dialog.container.append(preview); } // CHANGE
        state.editPrompt = () => { if (ui.dialog?.container?.firstChild === dialog.container || ui.dialog?.container === dialog.container) ui.hideDialog(); }; // CHANGE
        dialog.container.classList.add('trellis-surfaces'); // NEW: theme Trellis-owned project dialogs.
        dialog.container.dataset.trellisSurfaceTheme = 'parchment'; // NEW
        ui.showDialog(dialog.container, Math.min(420, (root.innerWidth || 1000) - 40), 180, true, true); // CHANGE: show the converted filename before applying a shared-name change.
        ui.dialog?.container?.setAttribute('data-trellis-surface-theme', 'parchment'); // NEW
        for (const control of dialog.container.querySelectorAll('button')) root.Trellis?.ui?.applyButtonStyle?.(control, control.textContent === 'Rename' ? 'add' : 'close'); // CHANGE: style the host dialog's submit and cancel buttons too.
        dialog.init(); // NEW
    } // NEW
    /** Keep the shared prefix read-only while editing only this identity's suffix. */ // NEW
    function editSuffix(ui, state, project) { // NEW
        const login = projectLoginKey(state.session); // CHANGE
        const { panel, close } = projectActionPanel(state, 'Edit my suffix'), field = input('My suffix'); field.control.value = project.suffix || ''; field.control.maxLength = 160; // NEW
        Object.assign(panel.dataset, { libraryEntity: project.diagramId, libraryEntityType: 'project', libraryCapability: 'canEditSuffix' }); // NEW: the direct action no longer inherits a project management parent.
        const prefix = element('p', 'Project: ' + project.projectName), preview = element('p', '', 'trellis-home-muted'), error = element('p', '', 'trellis-home-muted'); error.setAttribute('aria-live', 'polite'); // NEW
        const update = () => { preview.textContent = 'Filename: ' + (root.TrellisProjectNaming?.filename(project.projectName, field.control.value) || project.projectName + (field.control.value ? ' - ' + field.control.value : '') + '.drawio'); }; // CHANGE
        field.control.addEventListener('input', update); update(); // NEW
        const save = button('Save suffix', async () => { // NEW
            if (!panel.isConnected || login !== projectLoginKey(state.session)) return; save.disabled = true; // CHANGE
            try {
                const fields = await root.trellisGardenLibrary.setSuffix({ diagramId: project.diagramId, suffix: field.control.value });
                if (login !== projectLoginKey(state.session)) return;
                close(); await refreshManagedProject(ui, state, project.diagramId, { fields });
            }
            catch (failure) { showFeedback(error, failure.message, 'error'); save.disabled = false; } // NEW
        }, 'add'); // CHANGE
        panel.append(prefix, field.wrap, preview, error, save, button('Cancel', close, 'close')); field.control.focus(); // CHANGE
    } // NEW
    /** Non-lifecycle forms stay outside refreshed rows so typing survives availability updates. */ // CHANGE
    /** Contextual forms form a mounted stack; Back suspends drafts and Cancel/Save close them. */ // CHANGE
    function projectActionPanel(state, title) { // CHANGE
        state.projectImageRequest = (state.projectImageRequest || 0) + 1; // CHANGE: late image reads cannot reopen an editor beneath another view.
        const previousFocus = document.activeElement, parent = state.activeLibraryDetail, panel = element('section', null, 'trellis-project-action'), key = 'detail:' + (state.libraryDetailSequence = (state.libraryDetailSequence || 0) + 1); // CHANGE
        if (!parent) libraryNavigation(state).tabs[state.projectScope].scroll = state.projectsBody.scrollTop; panel.setAttribute('role', 'group'); panel.setAttribute('aria-label', title); panel.dataset.libraryScope = state.projectScope; // CHANGE
        for (const name of ['libraryEntity', 'libraryEntityType', 'libraryAdmin']) if (parent?.dataset[name]) panel.dataset[name] = parent.dataset[name]; // CHANGE
        const heading = element('h3', title); heading.tabIndex = -1; const back = button(parent ? '← Back' : state.projectTab === 'trash' ? '← Back to Trash' : state.projectTab === 'requests' ? '← Back to requests' : '← Back to gardens', () => leave(false), 'open'); back.classList.add('trellis-library-back'); panel.append(back, heading); // CHANGE
        state.libraryDetails.set(key, panel); state.libraryDetailHost.append(panel); state.activeLibraryDetail = state.actionPanel = panel; state.scopeDetails.set(state.projectScope, panel); state.tabActionPanels[state.projectScope] = panel; // CHANGE
        function leave(remove) { // NEW
            if (remove) { panel.remove(); state.libraryDetails.delete(key); for (const [name, value] of state.managementPanels) if (value === panel) state.managementPanels.delete(name); if (state.tabActionPanels[panel.dataset.libraryScope] === panel) delete state.tabActionPanels[panel.dataset.libraryScope]; } // NEW
            if (state.activeLibraryDetail === panel) { state.activeLibraryDetail = parent?.isConnected ? parent : null; state.scopeDetails.set(state.projectScope, state.activeLibraryDetail); updateLibraryDetailVisibility(state); state.projectsBody.scrollTop = state.activeLibraryDetail ? 0 : libraryNavigation(state).tabs[state.projectScope]?.scroll || 0; if (previousFocus?.isConnected && !previousFocus.closest('[hidden]')) previousFocus.focus({ preventScroll: true }); else state.projectSections[state.projectTab]?.querySelector('h3')?.focus({ preventScroll: true }); } // NEW
        } // NEW
        const close = () => leave(true); panel.libraryClose = close; updateLibraryDetailVisibility(state); state.projectsBody.scrollTop = 0; heading.focus(); return { panel, close }; // CHANGE
    } // CHANGE
    function lifecycleInput(project) { return { source: project.source, diagramId: project.diagramId, path: project.path, trashId: project.trashId }; } // NEW
    /** Use the project that initiated the operation even if a page refreshed while the prompt was open. */
    async function refreshProjectMutation(ui, state, affected, result, membership) {
        if (pagedDirectoryEnabled() && state.session && affected?.diagramId && affected.source !== 'local') {
            if (membership && result?.complete === false) return refreshManagedProject(ui, state, affected.diagramId, { fields: { departing: true, reason: result.reason } });
            if (membership && result?.complete !== true) return;
            return refreshManagedProject(ui, state, affected.diagramId, { remove: !affected.trashId, trash: !membership });
        }
        if (membership) { // NEW
            if (affected && result?.complete === false) { affected.departing = true; affected.reason = result.reason; drawProjects(ui, state); } // NEW: show the pending local action without changing confirmed membership.
            else if (affected && result?.complete === true) { state.libraryProjects = state.libraryProjects.filter(project => project.diagramId !== affected.diagramId); state.localProjects = state.localProjects.filter(project => project.diagramId !== affected.diagramId && projectPathKey(project.path) !== projectPathKey(affected.path)); state.communities = state.communities.map(community => ({ ...community, gardens: community.gardens.map(garden => garden.diagramId === affected.diagramId ? { ...garden, joined: false, canAdminister: false } : garden) })); drawProjects(ui, state); } // CHANGE: confirmed local departures take effect immediately.
            return; // NEW
        } // NEW
        await refreshProjects(ui, state, { only: affected?.source === 'local' ? ['trash', 'local'] : ['trash', 'library'], diagramId: affected?.diagramId }); // NEW
    } // NEW
    function projectConfirmation(ui, state, title, focusKey, project) {
        state.confirmation?.invalidate(); // CHANGE
        const library = state.projectsRoot, login = projectLoginKey(state.session), previousFocus = document.activeElement;
        const origin = focusKey || previousFocus?.getAttribute('data-project-focus'); // CHANGE
        const panel = element('section', null, 'trellis-project-confirmation'), heading = element('h3', title); // CHANGE
        const id = 'trellis-project-confirmation-' + (state.confirmationSequence = (state.confirmationSequence || 0) + 1); // CHANGE
        const description = element('p', '', 'trellis-home-muted'), error = element('p', '', 'trellis-home-muted'), controls = element('div', null, 'trellis-home-row'); // CHANGE
        heading.id = id; description.id = id + '-description'; panel.tabIndex = -1; // CHANGE
        panel.setAttribute('role', 'alertdialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-labelledby', heading.id); panel.setAttribute('aria-describedby', description.id); // CHANGE
        error.setAttribute('aria-live', 'polite'); description.setAttribute('aria-live', 'polite'); // CHANGE
        let closed = false, invalidated = false, disabled = new Map(); // CHANGE
        const prompt = { panel, heading, description, error, controls, busy: false, isActive, close, invalidate, run, setBusy }; // CHANGE: image confirmation reuses focus and pending-operation handling.
        const cancel = button('Cancel', close, 'close'); controls.append(cancel); panel.append(heading, description, error, controls); // CHANGE
        function isActive() { return !closed && !invalidated && panel.isConnected && library.isConnected && state.projectsRoot === library && login === projectLoginKey(state.session); }
        function close() { if (!prompt.busy && ui.dialog?.container?.firstChild === panel) ui.hideDialog(true, false, panel); } // CHANGE
        function invalidate() { invalidated = true; prompt.busy = false; close(); } // CHANGE
        function restoreFocus() { // CHANGE
            if (!library.isConnected || state.confirmation || ui.dialog?.container?.firstChild !== library) return; // CHANGE
            const target = origin && [...library.querySelectorAll('[data-project-focus]')].find(node => node.getAttribute('data-project-focus') === origin && !node.closest('[hidden]')); // CHANGE: All gardens and category rows can share a focus key; only the visible origin is eligible.
            (target || (!origin && previousFocus?.isConnected && previousFocus) || state.searchControl)?.focus({ preventScroll: true }); // CHANGE: a removed originating row returns focus to search.
        } // CHANGE
        function setBusy(busy) { // CHANGE
            prompt.busy = busy; panel.setAttribute('aria-busy', String(busy)); // CHANGE
            if (busy) { disabled = new Map([...panel.querySelectorAll('button,input,select')].map(node => [node, node.disabled])); disabled.forEach((_value, node) => { node.disabled = true; }); panel.focus({ preventScroll: true }); } // CHANGE
            else { disabled.forEach((value, node) => { node.disabled = value; }); disabled.clear(); cancel.focus({ preventScroll: true }); } // CHANGE
        } // CHANGE
        /** Save failures and bridge errors stay in the same prompt; stale completions never navigate. */ // CHANGE
        async function run(action, membership = false) {
            if (!isActive() || prompt.busy) return; // CHANGE
            error.textContent = ''; setBusy(true); // CHANGE
            try { // CHANGE
                const result = await action(); // CHANGE
                if (!isActive()) return; // CHANGE
                setBusy(false); close(); await refreshProjectMutation(ui, state, project, result, membership);
                if (result?.complete === false && login === projectLoginKey(state.session)) state.projectsStatus.textContent = result.reason;
            } catch (failure) { if (isActive()) { showFeedback(error, failure.message, 'error'); setBusy(false); } } // CHANGE
        } // CHANGE
        function keydown(event) { // CHANGE
            if (ui.dialog?.container?.firstChild !== panel) return; // CHANGE
            if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); close(); } // CHANGE
            else if (event.key === 'Tab') { // CHANGE
                const companion = ui.editor?.graph?.__trellisQuickstart?.getCompanion?.(ui.dialog.container); // CHANGE: include the body-level companion without opening focus to the underlying project library.
                const focusable = [panel, ...(companion ? [companion] : [])].flatMap(host => [...host.querySelectorAll('button,input,select,textarea,[tabindex="0"]')]).filter(node => !node.disabled && !node.hidden && !node.closest('[hidden]')); // CHANGE
                const index = focusable.indexOf(document.activeElement), next = event.shiftKey ? index <= 0 ? focusable.length - 1 : index - 1 : (index + 1) % focusable.length; // CHANGE
                event.preventDefault(); event.stopImmediatePropagation(); (focusable[next] || panel).focus(); // CHANGE
            } // CHANGE
        } // CHANGE
        function containFocus(event) { if (isActive() && ui.dialog?.container?.firstChild === panel && !panel.contains(event.target) && !ui.editor?.graph?.__trellisQuickstart?.getCompanion?.(ui.dialog.container)?.contains(event.target)) (prompt.busy ? panel : cancel).focus({ preventScroll: true }); } // CHANGE
        state.confirmation = prompt; // CHANGE
        panel.classList.add('trellis-surfaces'); // NEW: theme Trellis-owned project dialogs.
        panel.dataset.trellisSurfaceTheme = 'parchment'; // NEW
        ui.showDialog(panel, Math.max(180, Math.min(520, (root.innerWidth || 1000) - 100)), Math.max(120, Math.min(360, (root.innerHeight || 900) - 100)), true, true, () => { // CHANGE
            if (prompt.busy && !invalidated) return false; // CHANGE
            closed = true; if (state.confirmation === prompt) state.confirmation = null; // CHANGE
            document.removeEventListener('keydown', keydown, true); document.removeEventListener('focusin', containFocus, true); // CHANGE
            library.inert = wasInert; root.setTimeout(restoreFocus, 0); // CHANGE
        }, true, false, null, true); // CHANGE: ignore backdrop clicks while retaining the host's close control.
        const wasInert = !!library.inert; library.inert = true; // CHANGE
        ui.dialog?.container?.classList.add('trellis-project-confirmation-dialog'); // CHANGE
        ui.dialog?.container?.setAttribute('data-trellis-surface-theme', 'parchment'); // NEW
        document.addEventListener('keydown', keydown, true); document.addEventListener('focusin', containFocus, true); cancel.focus({ preventScroll: true }); // CHANGE
        return prompt; // CHANGE
    } // CHANGE
    async function showProjectRemoval(ui, state, project) { // NEW
        const key = project.source === 'local' ? project.path : project.diagramId || project.path; // CHANGE
        const prompt = projectConfirmation(ui, state, 'Project actions: ' + project.name, key + ':menu', project), { panel, heading, description: status, error, controls } = prompt;
        status.textContent = 'Checking project membership…'; // CHANGE
        try { // NEW
            const eligibility = project.source === 'local' ? { canDelete: true } : project.departing ? { canLeave: true, successors: [] } : await root.trellisGardenLibrary.actions({ diagramId: project.diagramId }); // NEW
            if (!prompt.isActive()) return; // CHANGE
            const deleting = eligibility.canDelete, label = deleting ? 'Move to Trash' : project.departing ? 'Check departure' : 'Leave project'; // CHANGE
            heading.textContent = label + ': ' + project.name; // CHANGE
            status.textContent = deleting ? project.source === 'local' ? 'Move this local file to Trellis Trash on this device? Neighboring files and assets will stay in place.' : 'Move this project to Trash across your paired devices? You can restore it until you delete it permanently. Pending invitations will be cancelled when a project copy is reachable; restoring will require fresh invitations.' : project.departing ? 'Departure is waiting for a connected member to acknowledge. Keep Trellis running to finish.' : 'Leave this project across your paired devices? Other members keep the project. Your access and managed downloads will be removed after acknowledgement. Rejoining requires a new invitation.'; // NEW
            let successor; // NEW
            if (eligibility.requiresSuccessor || eligibility.requiresCoordinator) { // NEW
                const field = input(eligibility.requiresSuccessor ? 'New administrator' : 'New coordinator'), select = element('select'); select.setAttribute('aria-label', eligibility.requiresSuccessor ? 'New administrator' : 'New coordinator'); // NEW
                const empty = element('option', 'Choose a connected member'); empty.value = ''; select.append(empty); // NEW
                for (const user of eligibility.successors || []) { const option = element('option', user.name); option.value = user.id; select.append(option); } // NEW
                field.control.replaceWith(select); controls.before(field.wrap); successor = select; // CHANGE
            } // NEW
            const allowed = deleting || eligibility.canLeave; // NEW
            if (!allowed) showFeedback(error, eligibility.reason || 'Project membership could not be verified. Download the project and try again.', 'error'); // CHANGE
            const current = ui.getCurrentFile(), sameFile = current?.fileObject?.path && current.fileObject.path === project.path, dirty = sameFile && current.isModified(); // NEW
            async function perform(save) { // NEW
                if (!prompt.isActive() || prompt.busy) return; // CHANGE
                if (successor && !successor.value) { showFeedback(error, 'Choose a currently connected member.', 'error'); successor.focus(); return; } // NEW
                await prompt.run(async () => { // CHANGE
                    if (save && ui.getCurrentFile() === current && current.isModified()) await new Promise((resolve, reject) => current.save(false, resolve, reject)); // NEW
                    if (!prompt.isActive()) return; // CHANGE: a save may resolve after the prompt's authority was invalidated.
                    if (ui.getCurrentFile() !== current) { prompt.invalidate(); return; } // CHANGE: saving cannot authorize retirement after another document opens.
                    const payload = { ...lifecycleInput(project), confirm: true, successorUserId: successor?.value }; // NEW
                    const result = deleting ? await root.trellisGardenLibrary.trash(payload) : await root.trellisGardenLibrary.leave(payload); // NEW
                    if (!prompt.isActive()) return result; // CHANGE: an old identity's completion must not close the current editor.
                    if (result.complete !== false && sameFile && ui.getCurrentFile() === current) await ui.fileLoaded(null, true); // CHANGE: retain the mounted library when this prompt closes its editor.
                    return result; // CHANGE
                }, !deleting);
            } // NEW
            if (allowed) { // NEW
                if (dirty) controls.prepend(button('Save and ' + (deleting ? 'move to Trash' : 'leave'), () => perform(true), 'danger', { title: 'Save the open project’s changes, then ' + (deleting ? 'move ' : 'leave ') + project.name + (deleting ? ' to Trash.' : '.') }), button('Discard changes and ' + (deleting ? 'move to Trash' : 'leave'), () => perform(false), 'danger', { title: 'Discard the open project’s unsaved changes, then ' + (deleting ? 'move ' : 'leave ') + project.name + (deleting ? ' to Trash.' : '.') })); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                else controls.prepend(button(label, () => perform(false), project.departing ? 'neutral' : 'danger', { title: project.departing ? 'Check the previously requested departure from ' + project.name + '.' : (deleting ? 'Move ' + project.name + ' to Trash.' : 'Leave the shared project ' + project.name + '.') })); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            } // NEW
        } catch (failure) { if (prompt.isActive()) showFeedback(error, failure.message, 'error'); } // CHANGE
    } // NEW
    function trashRow(ui, state, project) { // NEW
        const nodeKey = 'trash:' + (project.trashId || project.diagramId || project.path), token = JSON.stringify(project), cached = state.projectRowNodes.get(nodeKey); if (cached?.token === token) return cached.row; // CHANGE: keep unchanged Trash controls throughout section reloads.
        const row = element('div', null, 'trellis-home-garden'), info = element('div'), controls = element('div', null, 'trellis-project-controls'); // NEW
        info.append(element('strong', project.name), element('span', project.source === 'local' ? 'Local file · Trash on this device' : 'Trash · Your paired devices', 'trellis-home-muted')); // NEW
        if (project.reason) info.append(element('span', project.reason, 'trellis-home-muted')); // NEW
        const restore = button(project.restoring ? 'Retry restore' : 'Restore', async () => { // CHANGE
            async function run(filename) { // NEW
                const login = projectLoginKey(state.session);
                try {
                    await root.trellisGardenLibrary.restore({ ...lifecycleInput(project), filename });
                    if (login === projectLoginKey(state.session)) await refreshManagedProject(ui, state, project.diagramId, { trash: true, restore: true });
                }
                catch (error) { state.projectsStatus.textContent = error.message; } // NEW
            } // NEW
            if (project.source === 'local') { // NEW
                const { panel, close } = projectActionPanel(state, 'Restore ' + project.name), filename = input('Filename'); filename.control.value = (project.restorePath || project.originalPath || project.name + '.drawio').replace(/^.*[\\/]/, ''); // CHANGE
                panel.append(filename.wrap, button('Restore', async () => { const value = filename.control.value; try { await root.trellisGardenLibrary.restore({ ...lifecycleInput(project), filename: value }); close(); await refreshProjects(ui, state, { only: ['trash', 'local'] }); } catch (error) { state.projectsStatus.textContent = error.message; } }, 'add', { title: 'Restore ' + project.name + ' from Trash using the entered filename.' }), button('Cancel', close, 'close')); filename.control.focus(); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            } else await run(); // NEW
        }, 'add', { title: project.purging ? 'Wait for permanent deletion to finish.' : (project.restoring ? 'Retry restoring ' : 'Restore ') + project.name + ' from Trash.' }); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
        restore.disabled = !!project.purging; // NEW
        restore.setAttribute('data-project-focus', project.trashId + ':restore'); // NEW
        const purge = button(project.purging ? 'Retry permanent deletion…' : 'Delete permanently…', () => { // CHANGE
            const prompt = projectConfirmation(ui, state, 'Delete permanently: ' + project.name, project.trashId + ':purge', project);
            prompt.description.textContent = project.source === 'local' ? 'Permanently delete this retained local file? It cannot be restored from Trellis Trash.' : 'Permanently delete retained copies across your paired devices as they reconnect? This cannot be restored from Trellis Trash. Disconnected and exported copies cannot be guaranteed erased.'; // CHANGE
            prompt.controls.prepend(button('Delete permanently', () => prompt.run(() => root.trellisGardenLibrary.purge({ ...lifecycleInput(project), confirm: true })), 'danger', { title: 'Permanently delete ' + project.name + ' from Trellis Trash; it cannot be restored from Trash.' })); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
        }, 'danger', { title: project.restoring ? 'Wait for restoration to finish.' : /Membership changed/.test(project.reason || '') ? 'Restore this project and review its changed membership before leaving.' : 'Review permanent deletion of ' + project.name + ' from Trellis Trash.' }); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
        purge.disabled = !!project.restoring || /Membership changed/.test(project.reason || ''); // NEW
        purge.setAttribute('data-project-focus', project.trashId + ':purge'); controls.append(restore, purge); // CHANGE
        if (project.source === 'library' && /Membership changed/.test(project.reason || '')) controls.append(button('Restore and leave…', async () => { // NEW
            try { // NEW
                const login = projectLoginKey(state.session);
                await root.trellisGardenLibrary.restore(lifecycleInput(project));
                if (login !== projectLoginKey(state.session)) return;
                await refreshManagedProject(ui, state, project.diagramId, { trash: true, restore: true });
                if (login !== projectLoginKey(state.session)) return;
                await state.setProjectView('active');
                const restored = (await root.trellisGardenLibrary.list({ diagramId: project.diagramId })).gardens.find(p => p.diagramId === project.diagramId);
                if (restored && login === projectLoginKey(state.session)) await showProjectRemoval(ui, state, restored);
            } catch (error) { state.projectsStatus.textContent = error.message; } // NEW
        }, 'add', { title: 'Restore ' + project.name + ' to review its changed membership before leaving.' })); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
        row.append(info, controls); state.projectRowNodes.set(nodeKey, { token, row }); return row; // CHANGE
    } // NEW
    function accessRemovedIndicator() { // NEW
        const indicator = rowRefreshIndicator('access-removed'); indicator.dataset.projectRefreshState = 'access-removed'; indicator.querySelector('.trellis-project-refresh-label').textContent = 'Access removed'; return indicator; // NEW
    } // NEW
    /** Dismiss only presentation records; this action never deletes files or changes request history. */ // NEW
    function removeAccessNoticeButton(ui, state, notice) { // NEW
        const control = button('Remove from library', async () => { // NEW
            const cache = state.projectSnapshot, login = projectLoginKey(state.session); control.disabled = true; // NEW
            try { // NEW
                const result = await root.trellisGardenLibrary.dismissAccessNotice({ entityType: notice.entityType, entityId: notice.entityId, lossId: notice.lossId }); // NEW
                if (cache !== state.projectSnapshot || login !== projectLoginKey(state.session)) return; // NEW
                const ids = new Set(result.dismissedLossIds || [notice.lossId]); mergeAccessNotices(cache, cache.accessNotices.filter(n => ids.has(n.lossId)).map(n => ({ ...n, dismissed: true }))); persistProjectSnapshot(state); drawProjects(ui, state); // NEW
            } catch (error) { if (cache === state.projectSnapshot) showFeedback(state.projectsStatus, error.message, 'error'); } finally { if (control.isConnected) control.disabled = false; } // NEW
        }, 'neutral', { title: 'Remove this access-removed item from your library list.' }); // NEW // CHANGE: P2 tooltip scope and prerequisites.
        control.setAttribute('data-project-focus', 'access:' + notice.lossId + ':remove'); return control; // NEW
    } // NEW
    function accessRemovedRow(ui, state, project) { // NEW
        const notice = project.accessNotice, row = element('div', null, 'trellis-home-garden'), info = element('div'), controls = element('div', null, 'trellis-project-controls'); // NEW
        row.dataset.accessLoss = notice.lossId; info.append(element('strong', project.name), accessRemovedIndicator()); // NEW
        if (project.description) info.append(element('span', project.description, 'trellis-home-muted')); // NEW
        if (Number.isFinite(project.distanceKm)) info.append(element('span', Math.round(project.distanceKm) + ' km', 'trellis-home-muted')); // NEW
        if (notice.request) info.append(element('span', 'Access request ' + notice.request.status, 'trellis-home-muted')); // NEW
        else if (notice.canRequest && notice.requestCommunityId && !notice.deviceOnly) { const request = button('Request access', () => requestCommunityGarden(ui, state, { id: notice.requestCommunityId }, project), 'add'); request.setAttribute('data-project-focus', 'access:' + notice.lossId + ':request'); controls.append(request); } // NEW
        else info.append(element('span', 'New invitation required', 'trellis-home-muted')); // NEW
        controls.append(removeAccessNoticeButton(ui, state, notice)); row.append(info, controls); return decorateProjectRow(row, project, false, ui, state); // CHANGE
    } // NEW
    /** Build direct actions from current project/community authority, reusing all existing command workflows. */ // NEW
    function projectActionsMenu(ui, state, project, key, community, garden, previous) { // NEW
        const more = element('details', null, 'trellis-project-menu'); more.setAttribute('data-project-details', key + ':more'); more.setAttribute('data-project-popover', 'actions'); more.dataset.libraryActions = ''; // CHANGE
        more.open = !!previous?.open; previous?.__trellisActionsDispose?.(); // CHANGE: preserve open intent while retiring the old row's presentation.
        const summary = element('summary', 'Actions ▾'); summary.setAttribute('aria-label', 'Actions for ' + project.name); summary.setAttribute('data-project-focus', key + ':menu'); more.append(summary); // CHANGE
        root.Trellis?.ui?.applyButtonStyle?.(summary, 'neutral', { compact: true, padding: '5px 12px' }); // CHANGE: retain native disclosure semantics with the shared neutral treatment.
        const menu = element('div', null, 'trellis-project-menu-items'); more.append(menu); // NEW
        if (root.TrellisPopup) { menu.hidden = true; menu.style.display = 'none'; state.projectsRoot?.__trellisProjectActionPopups?.prepare(more); } // NEW: the first native disclosure frame must not expose the ordinary CSS position.
        if (project.source !== 'local' && root.trellisMemberHub?.directory && root.TrellisMemberHub) menu.append(button('Members', event => void root.TrellisMemberHub.open(ui, { view: 'directory', group: { kind: 'project', id: project.diagramId }, anchor: event.currentTarget }), 'open')); // NEW
        if (project.source !== 'local') { // CHANGE
            if (project.canRename) menu.append(button('Rename', () => renameProject(ui, state, project), 'neutral')); // CHANGE
            if (project.canEditSuffix) menu.append(button('Edit my suffix', () => editSuffix(ui, state, project), 'neutral')); // CHANGE
            const duplicate = button('Duplicate', async () => { // CHANGE
                if (!project.available || duplicate.disabled) return; duplicate.disabled = true; // CHANGE
                const login = projectLoginKey(state.session);
                try {
                    const projectProfile = root.TrellisProfileUI ? await root.TrellisProfileUI.current() : undefined;
                    if (projectProfile === null || login !== projectLoginKey(state.session)) return;
                    const result = await root.trellisGardenLibrary.duplicate({ diagramId: project.diagramId, ...(projectProfile === undefined ? {} : { projectProfile }) });
                    if (login === projectLoginKey(state.session)) await refreshManagedProject(ui, state, result?.entry?.diagramId);
                } catch (error) { if (login === projectLoginKey(state.session)) state.projectsStatus.textContent = error.message; }
                finally { duplicate.disabled = !project.available; }
            }, 'add'); menu.append(duplicate); duplicate.disabled = !project.available; // CHANGE
            if (!project.available) { const reason = element('span', 'Download this project first.', 'trellis-home-muted'); duplicate.title = reason.textContent; duplicate.setAttribute('aria-description', reason.textContent); menu.append(reason); } // CHANGE
        } // CHANGE
        if (community && garden) appendCommunityGardenActions(ui, state, community, garden, menu, true); // NEW: preserve community-specific actions without an intermediate project screen.
        const remove = button(project.departing ? 'Check departure…' : project.source === 'local' || project.userCount === 1 ? 'Move to Trash…' : 'Leave project…', () => showProjectRemoval(ui, state, project), project.departing ? 'neutral' : 'danger', { title: project.departing ? 'Check the previously requested departure from ' + project.name + '.' : (project.source === 'local' || project.userCount === 1 ? 'Move ' + project.name + ' to Trash.' : 'Leave the shared project ' + project.name + '.') }); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
        remove.setAttribute('data-project-focus', key + ':remove'); menu.append(remove); // CHANGE
        menu.querySelectorAll('button').forEach(control => { if (project.departing && control !== remove) control.disabled = true; }); // NEW
        return more; // NEW
    } // NEW
    function projectRow(ui, state, project, context = '') { // CHANGE
        const standalone = project.source === 'local', community = (state.communities || []).find(item => item.id === project.communityId), garden = community?.gardens.find(item => item.diagramId === project.diagramId); // NEW
        const token = JSON.stringify([projectLoginKey(state.session), project, context, garden?.canAdminister, community?.canAdminister]), nodeKey = (context || state.projectScope) + ':' + (standalone ? projectPathKey(project.path) : project.diagramId || projectPathKey(project.path)), cached = state.projectRowNodes.get(nodeKey); if (cached?.token === token) return cached.row; // CHANGE
        if (cached?.row.querySelector('.trellis-avatar-editor') && project.available && !project.accessNotice && !project.departing && (project.canEditImages ?? project.canRename)) { // CHANGE
            const previous = cached.row.querySelector('details[data-library-actions]'); if (previous) previous.replaceWith(projectActionsMenu(ui, state, project, project.diagramId || project.path, community, garden, previous)); return cached.row; // NEW: refresh authority-dependent commands without retiring an eligible image draft.
        } // CHANGE
        if (project.accessNotice) { const row = accessRemovedRow(ui, state, project); state.projectRowNodes.set(nodeKey, { token, row }); return row; } // NEW
        const row = element('div', null, 'trellis-home-garden'), info = element('div'), controls = element('div', null, 'trellis-project-controls'); // CHANGE
        const key = standalone ? project.path : project.diagramId || project.path; // CHANGE
        info.classList.add('trellis-project-info'); // CHANGE
        if (standalone) { row.classList.add('trellis-standalone-diagram'); row.setAttribute('role', 'listitem'); info.append(element('strong', project.path?.split(/[\\/]/).pop() || project.name)); } // NEW
        else { decorateProjectRow(row, project, true, ui, state, true); // CHANGE: library images continue to own their crop and journal controls.
            info.append(element('strong', project.name), rowRefreshIndicator(projectRefreshKey(project)), element('span', project.communityName || (project.classification === 'shared' || project.shared ? 'Shared garden' : 'Private garden'), 'trellis-project-membership trellis-home-muted')); // CHANGE
            if (!project.available && project.reason) info.append(element('span', project.reason, 'trellis-home-muted')); // NEW
            if (!project.localOnly && (project.shared || project.classification === 'shared')) info.append(element('span', peopleText([project]) + ' · ' + (project.seeds == null ? 'Seeds: Unknown' : project.seeds + ' seeds'), 'trellis-home-muted')); // CHANGE
            if (project.metadataStale) info.append(element('span', 'Last-known project details' + (project.summaryUpdatedAt ? ' · ' + new Date(project.summaryUpdatedAt).toLocaleString() : ''), 'trellis-home-muted')); // NEW
            if (project.metadataError) info.append(element('span', project.metadataError, 'trellis-home-muted')); // NEW
            if (project.filenamePending || project.namingError) info.append(element('span', project.namingError || 'Filename update pending.', 'trellis-home-muted')); // NEW
            if (project.summary?.pendingInvitationCount) info.append(element('span', 'Invitation pending', 'trellis-home-muted')); // NEW
        } // NEW
        if (standalone && project.reason) info.append(element('span', project.reason, 'trellis-home-muted')); // NEW
        const availability = standalone ? null : accessCell(project, project.departing ? 'Leaving… Waiting for acknowledgement' : project.available ? 'Downloaded' : 'Not downloaded'), location = standalone ? null : projectLocation(state, project); // CHANGE
        const open = button(standalone || project.available ? 'Open' : 'Download & open', async () => { // CHANGE
            const browser = state.projectsRoot, identityId = state.session?.identityId; // NEW
            open.disabled = true; // NEW: repeated activation shares the selected garden's operation.
            try { // NEW
                if (project.available) { // CHANGE
                    if (await openPath(ui, project.path, { ...(project.source === 'library' ? { diagramId: project.diagramId } : {}), starterPending: project.starterPending, isActive: () => browser.isConnected && identityId === state.session?.identityId })) { // CHANGE
                        // Starter settings complete inside the opening operation. // CHANGE
                    } // NEW
                } // NEW
                else await downloadAndOpen(ui, project.diagramId, state); // NEW
            } catch (error) { open.textContent = 'Retry opening'; if (state.projectsStatus?.isConnected) state.projectsStatus.textContent = error.message; else ui.handleError(error); } finally { if (open.isConnected) open.disabled = false; } // CHANGE: failed verification keeps the library and a concrete retry control available.
        }, 'open'); // CHANGE
        open.setAttribute('data-project-focus', key + ':open'); open.disabled = !!project.departing || !project.available && project.source === 'local'; controls.append(open); // CHANGE
        open.classList.add('trellis-library-open'); // NEW: emphasize opening without changing shared button semantics.
        if (project.localOnly) { row.append(info, ...(standalone ? [] : [availability, location]), controls); state.projectRowNodes.set(nodeKey, { token, row }); return row; } // CHANGE
        controls.append(projectActionsMenu(ui, state, project, key, community, garden, cached?.row.querySelector('details[data-library-actions]'))); // CHANGE
        row.append(info, ...(standalone ? [] : [availability, location]), controls); state.projectRowNodes.set(nodeKey, { token, row }); return row; // CHANGE
    } // NEW
    /** Reuse account workflows on Home and the library; each host owns its listeners and pending results. */ // CHANGE
    function renderAccount(state, { host = state.accountHost, surface = state.projectsRoot, splash = false } = {}) { // CHANGE
        const slot = splash ? 'splashAccountPopover' : 'accountPopover', owner = projectLoginKey(state.session); // CHANGE
        if (state[slot]?.host === host && state[slot].owner === owner) { state[slot].update(); return; } // CHANGE: background refreshes retain the live form and its focus.
        state[slot]?.dispose(); host.replaceChildren(); // CHANGE
        const account = element('details', null, 'trellis-account-menu'), summary = element('summary'), username = element('span', state.session.username, 'trellis-account-name'), chevron = element('span', '▾'); // CHANGE
        const icon = root.TrellisMemberHub?.createActionIcon?.('Member hub') || document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); // CHANGE
        icon.setAttribute('viewBox', '0 0 24 24'); icon.setAttribute('aria-hidden', 'true'); icon.setAttribute('focusable', 'false'); path.setAttribute('d', 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-2a8 8 0 0 1 16 0v2'); if (!icon.firstChild) icon.append(path); chevron.setAttribute('aria-hidden', 'true'); summary.append(icon, element('span', 'Member hub ·', 'trellis-member-label'), username, chevron); // CHANGE
        const menu = element('section', null, 'trellis-project-menu-items trellis-account-panel'), content = element('div'), status = element('p', null, 'trellis-home-muted'), notices = element('div', null, 'trellis-account-notices'); // NEW
        root.TrellisQuickstartCatalog?.bindSurface(menu, 'accounts'); // NEW
        account.setAttribute('data-project-popover', 'account'); summary.setAttribute('aria-label', 'Member hub: ' + state.session.username); // CHANGE
        menu.setAttribute('aria-label', 'Member hub'); menu.setAttribute('role', 'region'); menu.dataset.trellisSurfaceTheme = 'parchment'; menu.tabIndex = -1; status.setAttribute('aria-live', 'polite'); // CHANGE
        root.Trellis?.ui?.applyButtonStyle?.(summary, 'neutral'); // NEW
        menu.append(element('h3', 'Member hub'), content, status); account.append(summary, menu); host.append(account, notices); // CHANGE
        root.TrellisQuickstartCatalog?.bindControls({ 'account-identity': menu.firstElementChild }); // NEW: semantic guide targets retain native behavior.
        let view = 'overview', pending = null, message = '', messageIsError = false, devices = null, disposed = false, wasConnected = host.isConnected, hubSummary = null, messagesButton, manageButton, unsubscribeSummary, unsubscribeSources, profileCleanup, hubSourceStatus = 'idle'; // CHANGE
        const hubController = root.TrellisMemberHub?.install?.(state.ui), sourceView = root.TrellisMemberHub?.createSourceStatus?.(() => hubController?.retrySources()); // CHANGE: combined menus share the renderer's single foreground refresh.
        const controller = state[slot] = { host, owner, update, dispose, open(options = {}) { if (active()) { account.open = true; position(); controller.focusPhoto = !!options.focusPhoto; controller.focusField = options.focusField; navigate(options.view === 'profile' ? 'profile' : 'overview', true); } } }; // CHANGE
        function active() { return !disposed && state[slot] === controller && (host.isConnected || !wasConnected) && projectLoginKey(state.session) === owner; } // CHANGE: splash construction may precede DOM attachment.
        const removeDismissal = splash ? installProjectPopovers(surface) : () => {}; // CHANGE: the library already installs dismissal for its other popovers.
        // Dialog layout can settle after the window's resize event, especially at non-default zoom.
        const panelBounds = root.ResizeObserver ? new root.ResizeObserver(position) : null;
        panelBounds?.observe(surface);
        panelBounds?.observe(summary);
        const observer = new root.MutationObserver(() => { if (host.isConnected) wasConnected = true; else if (wasConnected) dispose(); }); // CHANGE
        observer.observe(document.documentElement, { childList: true, subtree: true }); // CHANGE: a detached host cannot retain password fields or listeners.
        /** Clear even detached form references held by a submitted action. */ // NEW
        function clearPasswords() { for (const field of content.querySelectorAll('input[type=password]')) field.value = ''; } // NEW
        function navigate(next, focus = true) { clearPasswords(); profileCleanup?.(); profileCleanup = null; view = next; render(focus); } // CHANGE // NEW
        function dismiss() { if (active()) navigate('overview', false); } // NEW
        function dispose() { // NEW
            if (disposed) return; clearPasswords(); profileCleanup?.(); profileCleanup = null; if (view === 'profile') content.replaceChildren(); disposed = true; account.open = false; // CHANGE // NEW
            panelBounds?.disconnect();
            unsubscribeSummary?.(); unsubscribeSources?.(); observer.disconnect(); removeDismissal(); root.removeEventListener('resize', position); surface.removeEventListener('toggle', position, true); surface.removeEventListener('scroll', position, true); // CHANGE
            if (state[slot] === controller) state[slot] = null; // CHANGE
        } // NEW
        /** Fixed positioning escapes Home's scroll clipping; viewport and surface bounds constrain the panel. */ // CHANGE
        function position() { // NEW
            if (!active() || !account.open) return; // NEW
            const bounds = surface.getBoundingClientRect(), trigger = summary.getBoundingClientRect(), left = Math.max(8, bounds.left + 12), right = Math.min(root.innerWidth - 8, bounds.right - 12), top = Math.max(8, bounds.top + 8), bottom = Math.min(root.innerHeight - 8, bounds.bottom - 8); // CHANGE
            const width = Math.max(0, Math.min(360, right - left)), below = bottom - trigger.bottom - 6, above = trigger.top - top - 6; menu.style.width = width + 'px'; // CHANGE
            const upward = below < menu.scrollHeight + 2 && above > below, available = Math.max(0, upward ? above : below); // CHANGE: use the roomier side when the full set of controls will not fit below.
            menu.style.maxHeight = available + 'px'; menu.style.left = '0px'; menu.style.top = '0px'; menu.style.right = 'auto'; // CHANGE
            const origin = menu.getBoundingClientRect(); // CHANGE: draw.io's translated dialog establishes a fixed-position origin inside the viewport.
            menu.style.left = Math.max(left, Math.min(trigger.left, right - width)) - origin.left + 'px'; // CHANGE
            menu.style.top = (upward ? Math.max(top, trigger.top - 6 - Math.min(menu.scrollHeight, available)) : Math.max(top, trigger.bottom + 6)) - origin.top + 'px'; // CHANGE
            summary.setAttribute('aria-expanded', 'true'); // CHANGE
        } // NEW
        /** Refresh attention and permission controls in place; account forms keep their subtree and focus. */ // CHANGE
        function updateHub() { // CHANGE
            const label = hubSummary ? root.TrellisMemberHub.attentionLabel(hubSummary) : '', attention = label !== '' ? ', ' + label + ' known items need attention' : ''; // CHANGE
            summary.setAttribute('aria-label', 'Member hub: ' + state.session.username + attention); summary.title = 'Open Member hub'; // CHANGE
            for (const control of [summary, view === 'overview' ? messagesButton : null]) { // CHANGE
                if (!control) continue; control.querySelector('.trellis-member-badge')?.remove(); // CHANGE
                if (label !== '') control.insertBefore(element('span', String(label), 'trellis-member-badge'), control === summary ? chevron : null); // CHANGE
            } // CHANGE
            if (view === 'overview' && manageButton) { // CHANGE
                if (hubSummary?.canManageAccess) { if (!manageButton.parentElement) (sourceView?.element || messagesButton).after(manageButton); manageButton.disabled = !!pending; } // CHANGE: source status remains immediately below Messages.
                else { if (document.activeElement === manageButton) messagesButton.focus({ preventScroll: true }); manageButton.remove(); } // CHANGE
            } // CHANGE
            if (view === 'overview' && messagesButton) { messagesButton.setAttribute('aria-label', 'Messages' + attention); messagesButton.title = 'Open messages and requests'; } // CHANGE
            sourceView?.update(hubSourceStatus, account.open && view === 'overview', messagesButton); // CHANGE: closed menus and account forms do not announce global source health.
            position(); // CHANGE
        } // CHANGE
        /** Handoff to existing destinations while retaining a session-owned return to this menu. */ // CHANGE
        async function openHub(nextView) { // CHANGE
            if (!active() || pending) return; account.open = false; dismiss(); // CHANGE
            try { await root.TrellisMemberHub.open(state.ui, { view: nextView, anchor: summary, onBack: controller.open, openAccount: controller.open }); } // CHANGE
            catch (error) { if (active()) { message = error.message; messageIsError = true; controller.open(); } } // CHANGE
        } // CHANGE
        /** Refresh progress and account notices without replacing an active form. */ // NEW
        function update() { // NEW
            if (!active()) return; // NEW
            username.textContent = state.session.username; summary.setAttribute('aria-expanded', String(account.open)); updateHub(); // CHANGE: the combined trigger owns disclosure state independently of messaging.
            showFeedback(status, pending?.label || message, !pending && messageIsError ? 'error' : undefined); menu.setAttribute('aria-busy', String(!!pending)); // NEW
            for (const control of content.querySelectorAll('button,input')) if (!control.closest('.trellis-profile-editor') && !control.hasAttribute('data-account-navigation')) control.disabled = !!pending || control.hasAttribute('data-account-unavailable') || control.classList.contains('trellis-member-source-retry') && hubSourceStatus === 'checking'; // CHANGE
            const submit = view === 'password' ? content.querySelector('button[type=submit]') : null; if (submit) submit.textContent = state.session.passwordConflict ? 'Resolve password conflict' : 'Change password'; // NEW
            notices.replaceChildren(); // NEW
            const warning = [state.persistenceWarning, state.session.passwordConflict ? 'Password changes conflict. Open Account & devices and change your password to resolve them before pairing or changing the library.' : null].filter(Boolean).join(' '); // NEW
            if (warning) { // NEW
                const notice = element('p', null, 'trellis-home-muted'); showFeedback(notice, warning, 'warning'); notice.setAttribute('role', 'status'); notices.append(notice); // NEW
                notices.append(button('Account & devices', () => { account.open = true; position(); content.querySelector('button')?.focus(); }, 'open')); // NEW
            } // NEW
            if (state.reminder) { // NEW
                notices.append(element('span', 'Keep a record of your password. ', 'trellis-home-muted'), button('Copy login reminder', () => run('Copying login reminder…', async () => { // NEW
                    const password = state.reminder, session = await root.trellisIdentity.getSession(); // NEW
                    if (!active() || projectLoginKey(session) !== owner) return; // NEW
                    await request({ action: 'clipboardAction', method: 'writeText', data: 'Username: ' + session.username + '\nPassword: ' + password + '\nDate: ' + new Date().toISOString() }); // NEW
                    if (active()) state.reminder = null; // NEW
                    return { message: 'Login reminder copied. Paste it into your own secure record.' }; // NEW
                }), 'neutral')); // NEW
                notices.lastChild.disabled = !!pending; // NEW
            } // NEW
            position(); // NEW
        } // NEW
        /** Serialize bridge workflows without holding the popover open or repopulating a dismissed form. */ // NEW
        async function run(label, action) { // NEW
            if (!active() || pending) return; // NEW
            const origin = view, hadFocus = menu.contains(document.activeElement); pending = { label }; message = ''; update(); // NEW
            if (account.open && hadFocus) (content.querySelector('[data-account-navigation]') || menu).focus({ preventScroll: true }); // NEW: disabled fields must not drop Escape handling onto the underlying library.
            let result, failure; // NEW
            try { result = await action(); } catch (error) { failure = error; } // NEW
            if (!active()) return; // NEW
            pending = null; message = failure ? failure.message : result?.message || ''; messageIsError = !!failure; // NEW
            const focus = account.open && menu.contains(document.activeElement); // NEW
            if (!failure && result?.overview && view === origin) navigate('overview', focus); // NEW
            else if (!failure && (view === 'devices' || view === 'overview')) render(focus); // NEW
            else update(); // NEW: failed password attempts keep an undismissed form usable.
        } // NEW
        /** Submit through the native form so Enter and the button share one guarded operation. */ // NEW
        function passwordView() { // NEW
            const current = input('Current password', 'password'), next = input('New password', 'password'), form = element('form', null, 'trellis-home-form'); // NEW
            current.control.autocomplete = 'current-password'; next.control.autocomplete = 'new-password'; // NEW
            const submit = button(state.session.passwordConflict ? 'Resolve password conflict' : 'Change password', null, 'add', { title: state.session.passwordConflict ? 'Save the new password to resolve this identity’s password conflict.' : 'Save the new password for the current Trellis identity.' }); submit.type = 'submit'; // NEW // CHANGE: P2 tooltip scope and prerequisites.
            form.append(current.wrap, next.wrap, submit); // NEW
            root.TrellisQuickstartCatalog?.bindControls({ 'account-security': [current.control, next.control, submit] }); // NEW: semantic guide targets retain native behavior.
            const cancel = button('Cancel', () => navigate('overview'), 'close'); cancel.setAttribute('data-account-navigation', ''); form.append(cancel); // NEW
            form.addEventListener('submit', event => { // NEW
                event.preventDefault(); if (pending || !active()) return; // NEW
                const payload = { currentPassword: current.control.value, password: next.control.value, resolveConflict: !!state.session.passwordConflict }; // NEW
                run('Changing password…', async () => { // NEW
                    const result = await root.trellisIdentity.changePassword(payload); // NEW
                    if (!active()) return; // NEW
                    state.persistenceWarning = result?.persistenceWarning || null; state.reminder = payload.password; // NEW
                    if (result?.session && projectLoginKey(result.session) === owner) state.session = result.session; // NEW
                    return { message: 'Password changed.', overview: true }; // NEW
                }); // NEW
            }); // NEW
            content.append(element('h4', 'Change password'), form); // NEW
        } // NEW
        /** Save geographic preferences without remounting a picker on background status updates. */
        function settingsView() { // CHANGE
            const form = element('form', null, 'trellis-home-form'), save = button('Save settings', null, 'add', { title: "Save this identity’s reference-city settings." }); save.type = 'submit'; save.setAttribute('data-account-unavailable', ''); let home; // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            const cancel = button('Cancel', () => navigate('overview'), 'close'); cancel.setAttribute('data-account-navigation', ''); form.append(save, cancel); content.append(element('h4', 'User settings'), form); // CHANGE
            function mountCity() { home = homeCityField(state, state.referenceCity); form.prepend(home.wrap); save.removeAttribute('data-account-unavailable'); } // CHANGE
            const retry = button('Retry user settings', loadCity, 'neutral'); // CHANGE: mount retry only on failure; shared button display styles override the native hidden attribute.
            function loadCity() { // CHANGE: Home does not depend on a prior visit to the project library.
                run('Loading user settings…', async () => { // CHANGE
                    try { const result = await root.trellisGardenLibrary.getReferenceCity(); if (!active() || !form.isConnected) return; state.referenceCity = result.city; state.referenceKey = owner; retry.remove(); mountCity(); } // CHANGE
                    catch (error) { if (active() && form.isConnected) form.append(retry); throw error; } // CHANGE
                }); // CHANGE
            } // CHANGE
            if (state.referenceKey === owner) mountCity(); else loadCity(); // CHANGE
            form.addEventListener('submit', event => { event.preventDefault(); if (pending || !active() || !home) return; let cityId; try { cityId = home.value(); } catch (error) { message = error.message; messageIsError = true; update(); return; } // CHANGE
                run('Saving settings…', async () => { const result = await root.trellisGardenLibrary.setReferenceCity({ cityId }); if (!active()) return; state.homeCityRevision = (state.homeCityRevision || 0) + 1; state.referenceCity = result.city; state.referenceKey = owner; state.homeCityError = ''; drawProjects(state.ui, state); return { message: 'Settings saved.', overview: true }; }); // CHANGE
            }); // CHANGE
        } // CHANGE

        /** Render a complete device snapshot; removal updates this snapshot rather than appending rows. */ // NEW
        function devicesView() { // NEW
            content.append(element('h4', 'Manage devices')); // NEW
            root.TrellisQuickstartCatalog?.bindControls({ 'account-devices': content }); // NEW: semantic guide targets retain native behavior.
            const back = button('Back', () => navigate('overview'), 'close'); back.setAttribute('data-account-navigation', ''); content.append(back); // NEW
            if (!devices) return; // NEW
            if (!devices.length) content.append(element('p', 'No paired devices.', 'trellis-home-muted')); // NEW
            for (const device of devices) { // NEW
                const row = element('div', null, 'trellis-account-device'); // NEW
                row.append(element('span', device.name + ' · ' + device.kind), button('Remove device', () => { // NEW
                    if (pending || !active() || !confirm('Remove this device from future identity synchronization? Downloaded files cannot be erased remotely.')) return; // NEW
                    run('Removing device…', async () => { // NEW
                        await root.trellisIdentity.removeDevice({ deviceId: device.id }); // NEW
                        if (active()) devices = devices.filter(item => item.id !== device.id); // NEW
                        return { message: 'Device removed.' }; // NEW
                    }); // NEW
                }, 'danger', { title: 'Remove ' + (device.name || device.deviceId || 'this device') + ' from this identity’s devices.' })); content.append(row); // NEW // CHANGE: P2 tooltip scope and prerequisites.
            } // NEW
        } // NEW
        /** Each navigation owns exactly one content subtree; only explicit navigation moves focus. */ // NEW
        function render(focus = false) { // NEW
            if (!active()) return; clearPasswords(); content.replaceChildren(); menu.classList.toggle('trellis-account-profile', view === 'profile'); // CHANGE
            if (view === 'profile') { content.append(element('h4', 'My profile')); const back = button('Back', () => navigate('overview'), 'close'); back.setAttribute('data-account-navigation', ''); content.append(back); const profileHost = element('div'); content.append(profileHost); profileCleanup = root.TrellisProfileUI.mountSettings(profileHost, { ui: state.ui, layout: 'panel', focusPhoto: controller.focusPhoto, focusField: controller.focusField }); } // CHANGE
            else if (view === 'settings') settingsView(); // CHANGE
            else if (view === 'password') passwordView(); // NEW
            else if (view === 'devices') devicesView(); // NEW
            else if (view === 'connect') { // NEW
                content.append(element('h4', 'Connect a device'), button('Back', () => navigate('overview'), 'close')); // NEW
                const host = element('section'), label = element('label', 'Or paste a connection link from another computer'), input = element('input'); input.type = 'url'; label.append(input); content.append(label, button('Open connection link', () => { disposeConnection?.(); host.replaceChildren(); disposeConnection = root.TrellisConnections.mount(host, { link: input.value }); }), host); // NEW
                let disposeConnection = root.TrellisConnections.mount(host, { role: 'author' }); // NEW
            } // NEW
            else { // NEW
                if (root.TrellisMemberHub && root.trellisMemberHub) { // CHANGE: account tools remain usable when messaging is unavailable.
                    messagesButton = button('Messages', () => void openHub('inbox'), 'open'); manageButton = button('Manage access', () => void openHub('manage'), 'open'); root.TrellisMemberHub.decorateAction?.(manageButton); content.append(messagesButton); if (sourceView) content.append(sourceView.element); if (root.trellisMemberHub.directory) content.append(button('Members', () => void openHub('directory'), 'open')); // CHANGE
                } // CHANGE
                if (root.TrellisProfileUI && root.trellisIdentity?.getProfile) content.append(button('My profile', () => navigate('profile'), 'open')); // NEW
                content.append(button('User settings', () => { if (root.TrellisSettings) { dismiss(); void root.TrellisSettings.open(state.ui, { tab: 'preferences' }).catch(error => state.ui.handleError?.(error)); } else navigate('settings'); }, 'open')); // CHANGE
                if (root.trellisContributions && root.TrellisInventories?.openExchange) content.append(button('Contributions', () => {
                    account.open = false; dismiss(); void root.TrellisInventories.openExchange({ contributions: true, returnLabel: 'Back' });
                }, 'open'));
                content.append(button('Change password', () => navigate('password'), 'neutral')); // NEW
                root.TrellisQuickstartCatalog?.bindControls({ 'account-security': content.lastElementChild }); // NEW
                content.append(button('Connect a device', () => navigate('connect'), 'add'), button('Invitations', () => void root.TrellisInvitations.inbox(state.ui), 'open')); // CHANGE
                content.append(button('Manage devices', () => { // NEW
                    navigate('devices'); run('Loading devices…', async () => { const result = await root.trellisIdentity.getDevices(); if (active()) devices = result; }); // NEW
                }, 'open')); // NEW
                root.TrellisQuickstartCatalog?.bindControls({ 'account-devices': content.lastElementChild }); // NEW
                const logout = element('div', null, 'trellis-account-logout'); logout.append(button('Log out', () => run('Logging out…', () => root.trellisIdentity.lock()), 'close', { title: "Log out of the current Trellis identity on this device." })); content.append(logout); // NEW // CHANGE: P2 tooltip scope and prerequisites.
                for (const control of content.querySelectorAll('button')) root.TrellisMemberHub?.decorateAction?.(control); // CHANGE: recognized actions share icons without changing their handlers or permissions.
            } // NEW
            update(); if (focus && account.open) (content.querySelector('input') || content.querySelector('button'))?.focus({ preventScroll: true }); // NEW
            menu.dataset.quickstartTab = view === 'password' ? 'security' : view === 'devices' ? 'pairing' : 'identity'; // CHANGE
        } // NEW
        account.__trellisDismiss = dismiss; // NEW
        summary.addEventListener('click', async event => { event.preventDefault(); if (account.open) { account.open = false; dismiss(); return; } const hub = root.TrellisMemberHub?.install(state.ui); if (hub?.getState().visible && !await hub.hide()) return; if (!active()) return; account.open = true; update(); position(); }); // CHANGE: a canceled hub exit cannot open the account menu over unfinished work.
        account.addEventListener('toggle', () => { summary.setAttribute('aria-expanded', String(account.open)); if (account.open) updateHub(); else dismiss(); }); // CHANGE
        root.addEventListener('resize', position); surface.addEventListener('toggle', position, true); surface.addEventListener('scroll', position, true); render(); // CHANGE
        unsubscribeSummary = root.TrellisMemberHub?.subscribeSummary(state.ui, value => { if (!active()) return; hubSummary = value?.identityId === state.session.identityId ? value : null; updateHub(); }); // CHANGE: reset events clear badges; obsolete hosts cannot receive another member's attention.
        unsubscribeSources = hubController?.subscribeSourceStatus(value => { if (!active()) return; hubSourceStatus = value; updateHub(); }); // CHANGE
        if (!splash && state.memberAccountRequested) { const requested = state.memberProfileRequested || {}, sequence = state.memberProfileRequestSequence; state.memberAccountRequested = false; state.memberProfileRequested = null; root.setTimeout(() => { if (active() && sequence === state.memberProfileRequestSequence) controller.open(requested); }, 0); } // CHANGE: initial library disclosure events finish before opening the requested profile view.
    } // NEW
    /** Retain native checkbox and label behavior in every identity form. */ // NEW
    function keepLoggedInField() { // CHANGE
        const field = input('Keep me logged in on this device', 'checkbox'); field.control.checked = true; // NEW
        field.wrap.prepend(field.control);
        field.wrap.append(element('small', 'Clear this on a shared computer.', 'trellis-home-muted'));
        return field;
    } // NEW

    /** Mount the same identity unlock form in Garden Projects and invitation delivery. */ // NEW
    function mountIdentityLogin(host, identities, { onSuccess, onCancel, onBusy = () => {}, status = element('div', null, 'trellis-home-muted') }) { // CHANGE
        const form = element('form', null, 'trellis-home-form'); // NEW
        const choice = { wrap: element('label', null, 'trellis-home-field'), control: element('select') }; // NEW
        choice.wrap.append(element('span', 'Identity'), choice.control); // NEW
        for (const identity of identities) { // NEW
            const option = element('option', identity.username + ' · ' + identity.id.slice(0, 8)); // NEW
            option.value = identity.id; option.disabled = !!identity.error || identity.revoked; choice.control.append(option); // NEW
        } // NEW
        choice.control.value = identities.find(identity => !identity.error && !identity.revoked)?.id || ''; // NEW
        const password = input('Password', 'password'), keep = keepLoggedInField(); // NEW
        const submit = button('Log in', null, 'open'); submit.type = 'submit'; // NEW
        const cancel = button('Cancel', () => { password.control.value = ''; onCancel(); }, 'close'); // NEW
        const available = !!choice.control.value; // NEW
        status.setAttribute('aria-live', 'polite'); // NEW
        form.append(choice.wrap, password.wrap, keep.wrap, submit, cancel); // NEW
        submit.disabled = !available; // CHANGE
        if (!available) showFeedback(status, 'Create or connect a Trellis identity in Garden Projects first.', 'error'); // CHANGE
        host.append(form); if (!status.parentNode) form.append(status); // NEW
        if (available) choice.control.focus(); else cancel.focus(); // NEW
        form.addEventListener('submit', async event => { // NEW
            event.preventDefault(); // NEW
            if (submit.disabled) return; // NEW
            submit.disabled = cancel.disabled = true; showFeedback(status, ''); // NEW
            onBusy(true); // NEW: startup navigation cannot race an in-flight authentication.
            const loadingScope = root.TrellisLoading?.begin('identity-login', { owner: form }); // NEW
            try { // NEW
                if (loadingScope) await loadingScope.ready; // NEW
                const result = await root.trellisIdentity.unlock({ identityId: choice.control.value, password: password.control.value, keepLoggedIn: keep.control.checked }); // CHANGE
                password.control.value = ''; if (host.isConnected) await onSuccess(result); // CHANGE
            } catch (error) { if (form.isConnected) { showFeedback(status, error.message, 'error'); root.TrellisLoading?.requireInput(form, 'identity-login'); } } // CHANGE
            finally { if (loadingScope) await loadingScope.finish().catch(() => {}); submit.disabled = cancel.disabled = false; onBusy(false); } // CHANGE
        }); // NEW
    } // NEW

    async function renderIdentity(ui, state) {
        const panel = state.panel; if (!panel) return;
        const version = ++state.renderVersion, mode = state.mode; // NEW: guard responses that arrive after another render or form navigation.
        const data = await root.trellisIdentity.list();
        if (!panel.isConnected || panel !== state.panel || version !== state.renderVersion || mode !== state.mode) return; // CHANGE: do not erase fields while a user types or update a detached Home panel.
        if (projectLoginKey(state.session) !== projectLoginKey(data.session) || state.projectSnapshotKey !== (data.session?.identityId || 'signed-out')) { activateProjectSnapshot(state, data.session); state.referenceKey = null; } // CHANGE
        state.session = data.session; updateSplashStatuses(state); panel.replaceChildren(); // CHANGE
        updateProjectSections(state); // NEW: login forms can change identities without a separate status event.
        const status = element('div', null, 'trellis-home-muted'); status.setAttribute('aria-live', 'polite');
        const row = element('div', null, 'trellis-home-row'); panel.append(row, status);
        function perform(action) { return async () => { try { await action(); } catch (error) { showFeedback(status, error.message, 'error'); } }; } // CHANGE: show the current feedback tone.
        function back() { state.mode = 'idle'; state.showIdentity = false; state.reminder = null; renderIdentity(ui, state).catch(error => { showFeedback(status, error.message, 'error'); }); } // CHANGE
        function form(title, fields, submit, label) {
            state.mode = title; row.replaceChildren(element('strong', title));
            const body = element('form', null, 'trellis-home-form'); panel.append(body);
            for (const field of fields) body.append(field.wrap);
            let busy = false; const run = perform(async () => { if (busy || !body.reportValidity()) return; busy = true; go.disabled = true; try { await submit(); } finally { busy = false; go.disabled = false; } }), go = button(label, event => { event.preventDefault(); run(); }, label === 'Log in' ? 'open' : 'add'); // CHANGE: use the shared semantic button contract.
            body.append(go, button('Cancel', back, 'close')); body.addEventListener('submit', event => { event.preventDefault(); run(); }); fields[0]?.control.focus(); // CHANGE: use the shared semantic button contract.
        }
        if (state.session) { renderAccount(state); } else { // CHANGE: signed-in settings live entirely in the username popover.
            row.append(button('Log in', () => {
                if (!data.identities.length) { showFeedback(status, 'Create an identity or connect an existing one first.', 'error'); return; } // CHANGE: show the current feedback tone.
                state.mode = 'Log in'; row.replaceChildren(element('strong', 'Log in')); // CHANGE
                mountIdentityLogin(panel, data.identities, { status, onCancel: back, onSuccess: result => { state.persistenceWarning = result?.persistenceWarning || null; back(); } }); // CHANGE
            }, 'open')); // CHANGE: use the shared semantic button contract.
            row.append(button('Create identity', () => {
                const username = input('Username'), password = input('Password', 'password');
                const keep = keepLoggedInField(), home = homeCityField(state); // CHANGE
                form('Create identity', [username, password, home, keep], async () => { const value = password.control.value; const result = await root.trellisIdentity.create({ username: username.control.value, password: value, homeCityId: home.value(), keepLoggedIn: keep.control.checked }); state.persistenceWarning = result?.persistenceWarning || null; password.control.value = ''; state.mode = 'idle'; state.reminder = value; await renderIdentity(ui, state); }, 'Create identity'); // CHANGE
            }, 'add')); // CHANGE: use the shared semantic button contract.
            row.append(button('Connect existing identity', () => {
                state.mode = 'connect'; row.replaceChildren(element('strong', 'Connect existing identity'), button('Back', back, 'close')); // CHANGE: use the shared semantic button contract.
                root.TrellisConnections.mount(panel, { role: 'requester', onComplete: back }); // CHANGE
            }, 'open')); // CHANGE: use the shared semantic button contract.
            row.append(element('span', 'Local projects are available below.', 'trellis-home-muted')); // CHANGE
        }
        if (!state.session && state.accountHost) { // CHANGE: preserve the signed-out forms and their existing entry point.
            state.accountPopover?.dispose(); state.accountHost.replaceChildren(); // CHANGE
            state.accountHost.append(button('Login', () => { state.showIdentity = true; panel.hidden = false; if (data.identities.length) [...row.querySelectorAll('button')].find(control => control.textContent === 'Log in')?.click(); else row.querySelector('button')?.focus(); }, 'open')); // CHANGE
        } // CHANGE
        panel.hidden = !!state.session || (!state.showIdentity && state.mode === 'idle'); // CHANGE: account actions never reveal an inline settings section.
        state.updateJoinIdentity?.(); refreshPendingJoins(ui, state); // NEW
        state.libraryIdentityId = state.session?.identityId; // CHANGE
        refreshProjects(ui, state, { reopen: true }); // CHANGE
    }
    /** Own one Exchange launcher per splash, including detached construction and late plugin loading. */ // NEW
    function mountSplashExchange(ui, state, status) { // NEW
        if (state.splashExchange?.status === status) { state.splashExchange.bind(); return; } // NEW
        state.splashExchange?.dispose(); // NEW
        state.splashStatuses.add(status); // NEW: a remounted splash resumes identity-status updates.
        const existing = status.parentElement?.classList.contains('trellis-splash-account-row'), row = existing ? status.parentElement : element('div', null, 'trellis-splash-account-row'), exchange = row.querySelector('.trellis-splash-exchange') || button('', null, 'neutral'); // NEW
        row.dataset.trellisSurfaceTheme = 'parchment'; if (!existing) status.before(row); row.append(status, exchange); // NEW
        if (!row.querySelector('.trellis-splash-account-host')) row.prepend(element('div', null, 'trellis-splash-account-host')); // CHANGE: identity controls and invitation feedback own separate DOM subtrees.
        if (!exchange.querySelector('[data-exchange-label]')) { const label = element('span', 'Exchange'); label.dataset.exchangeLabel = 'Exchange'; exchange.append(label); } // NEW: badge refreshes update only the text, preserving the decorative icon.
        exchange.classList.add('trellis-splash-exchange'); exchange.title = 'Open community seed trading and CSA'; exchange.disabled = true; // NEW
        const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); // NEW
        icon.setAttribute('viewBox', '0 0 24 24'); icon.setAttribute('aria-hidden', 'true'); icon.setAttribute('focusable', 'false'); path.setAttribute('d', 'M4 7h16m-4-4 4 4-4 4M20 17H4m4-4-4 4 4 4'); icon.append(path); if (!exchange.querySelector('svg')) exchange.prepend(icon); // NEW
        let control, disposed = false, wasConnected = row.isConnected, loginIntent = null, resumeTimer; // NEW
        const active = () => !disposed && row.isConnected && state.splashExchange === owner; // NEW
        /** Only the originating splash may resume after the existing login/license gate completes. */ // NEW
        async function requestLogin() { // NEW
            if (!active() || loginIntent) return; // NEW
            if (!root.TrellisIdentityGate?.enabled()) throw new Error('The login screen is unavailable in this build.'); // NEW
            const intent = loginIntent = {}, dialog = ui.dialog; // NEW
            try { // NEW
                await root.TrellisIdentityGate.ensure(ui); // NEW
                if (!active() || loginIntent !== intent || ui.dialog !== dialog || ui.getCurrentFile()) return; // NEW
                const version = state.sessionVersion || 0, session = await root.trellisIdentity.getSession(); // NEW
                if (!session || !active() || loginIntent !== intent || version !== (state.sessionVersion || 0)) return; // NEW
                state.session = session; updateSplashStatuses(state); // NEW
                resumeTimer = root.setTimeout(() => { // NEW: release the login action's busy guard before activating again.
                    if (active() && ui.dialog === dialog && !ui.getCurrentFile() && version === (state.sessionVersion || 0)) exchange.click(); // NEW
                }, 0); // NEW
            } finally { if (loginIntent === intent) loginIntent = null; } // NEW
        } // NEW
        function bind() { // NEW
            if (!disposed && !control && root.TrellisInventories?.bindExchangeButton) control = root.TrellisInventories.bindExchangeButton(exchange, () => ({ ui, surfaceTheme: 'parchment', returnLabel: 'Back to splash', onLoginRequired: requestLogin })); // NEW
        } // NEW
        const observer = new root.MutationObserver(() => { // NEW
            if (row.isConnected) wasConnected = true; else if (wasConnected) owner.dispose(); // NEW
        }); // NEW
        const owner = state.splashExchange = { status, bind, dispose() { // NEW
            if (disposed) return; disposed = true; loginIntent = null; root.clearTimeout(resumeTimer); control?.dispose(); observer.disconnect(); // NEW
            root.removeEventListener('trellisInventoriesReady', bind); state.splashStatuses.delete(status); // NEW
            if (state.splashAccountPopover?.host.parentElement === row) state.splashAccountPopover.dispose(); // CHANGE
            if (state.splashExchange === owner) state.splashExchange = null; // NEW
        } }; // NEW
        observer.observe(document.documentElement, { childList: true, subtree: true }); root.addEventListener('trellisInventoriesReady', bind); bind(); // NEW
    } // NEW
    /** Combine library entry points only when the desktop bridge is available; retain base splash fallbacks. */ // CHANGE
    function attachSplash(splash, ui) { // NEW
        if (splash.container.dataset.identityOnboarding) return; // NEW: a license wizard cannot attach project launchers.
        if (!root.trellisIdentity || !root.trellisGardenLibrary || !splash.isTrellisLicenseWizardComplete?.()) return; // CHANGE
        const state = install(ui), center = splash.container.querySelector('.trellis-splash-center'); // NEW
        if (!center) return; // NEW
        let status = center.querySelector('.trellis-splash-login-status'); // NEW
        if (!status) { // NEW
            status = element('div', null, 'trellis-splash-login-status'); status.setAttribute('aria-live', 'polite'); // NEW
            const license = center.querySelector('.trellis-license-contact-panel') || center.querySelector('.trellis-saved-license-card'); // NEW
            if (license) license.after(status); else center.append(status); // NEW
            state.splashStatuses.add(status); // NEW
            const version = state.sessionVersion || 0; // CHANGE
            root.trellisIdentity.getSession().then(session => { if (version !== (state.sessionVersion || 0) || !status.isConnected) return; state.session = session; updateSplashStatuses(state); refreshPendingJoins(ui, state); }).catch(() => { status.textContent = 'Login status unavailable'; }); // CHANGE
        } // NEW
        mountSplashExchange(ui, state, status); updateSplashStatuses(state); // CHANGE: status text updates cannot replace the adjacent launcher.
        splash.container.classList.add('trellis-splash-project-launcher'); // NEW
        const actions = splash.container.querySelector('.trellis-splash-actions'); // NEW
        const launcher = actions?.querySelector('[data-project-launcher="open"]') || [...(actions?.querySelectorAll('button') || [])].find(node => node.textContent.includes('Create New Garden')); // CHANGE: reuse the decorated green button and its icon.
        if (launcher && !launcher.hasAttribute('data-project-launcher')) { // CHANGE
            launcher.setAttribute('data-project-launcher', 'open'); // CHANGE: normal library focus supports both creation and browsing.
            const text = [...launcher.childNodes].find(node => node.nodeType === 3); // CHANGE
            if (text) text.textContent = 'Create or Open a Garden Project'; // CHANGE: preserve the existing decorative icon.
            launcher.addEventListener('click', event => { event.preventDefault(); event.stopImmediatePropagation(); showProjects(ui); }, true); // CHANGE: suppress the base New handler; bind only once.
        } // CHANGE
        if (launcher) [...actions.querySelectorAll('button')].find(node => node !== launcher && node.textContent.includes('Open Existing Garden'))?.remove(); // CHANGE
        if (root.trellisGardenJoin && actions && !actions.querySelector('[data-join-project]')) { // NEW
            const join = button('Join a Garden Project', () => showProjects(ui, { focus: 'join' }), 'add'); join.classList.add('geBigButton', 'trellis-button-join'); join.dataset.joinProject = ''; join.style.cssText = 'width:340px;max-width:100%;padding:10px;margin-bottom:8px;font-size:18px;'; // CHANGE: retain shared semantic classes and the Home action's existing title and layout.
            if (launcher) launcher.after(join); else actions.prepend(join); // CHANGE
        } // NEW
    } // NEW
    function showAccount(ui, options = {}) { const state = install(ui), sequence = state.memberProfileRequestSequence = (state.memberProfileRequestSequence || 0) + 1; state.memberAccountRequested = true; state.memberProfileRequested = options; showProjects(ui); if (state.memberAccountRequested && state.accountPopover?.open) { state.memberAccountRequested = false; const controller = state.accountPopover; state.memberProfileRequested = null; root.setTimeout(() => { if (sequence === state.memberProfileRequestSequence) controller.open(options); }, 0); } } // CHANGE
    async function finishInvitationRequest(ui, state, request, valid, displayName) { // CHANGE
        const auth = () => ({ identityId: state.session.identityId, generation: state.session.generation }); // NEW
        const login = projectLoginKey(state.session), sameLogin = () => login === projectLoginKey(state.session); // NEW
        const samePath = String(ui.getCurrentFile()?.fileObject?.path || '').replace(/\\/g, '/').toLowerCase() === String(request.path).replace(/\\/g, '/').toLowerCase(); // NEW
        const quickstart = ui.editor?.graph?.__trellisQuickstart, handoff = quickstart?.beginProjectJoin?.(request.path, request.id, request.state !== 'complete'); // CHANGE: only a fresh native join introduces first-visit management access.
        try { // CHANGE
            if (!samePath && !await openPath(ui, request.path, { isActive: valid, joinRequest: { ...auth(), id: request.id } })) { quickstart?.endProjectJoin?.(handoff, false, request.id); return; } // CHANGE
        } catch (error) { quickstart?.endProjectJoin?.(handoff, false, request.id); throw error; } // NEW
        const opened = ui.getCurrentFile(); if (!sameLogin()) return; // NEW
        showProjects(ui, { focus: 'join' }); const nextOwner = state.projectsRoot; // NEW
        const active = () => nextOwner?.isConnected && state.projectsRoot === nextOwner && sameLogin() && ui.getCurrentFile() === opened; // NEW
        const ready = await root.trellisGardenJoin.prepare({ ...auth(), id: request.id }); if (!active()) return; // NEW
        for (let attempt = 0; attempt < 60 && active() && !root.Trellis?.users?.finishIdentityJoin; attempt++) await new Promise(resolve => root.setTimeout(resolve, 100)); // NEW
        if (!active()) return; // NEW
        if (!root.Trellis?.users?.finishIdentityJoin) throw new Error('Project access controls are still loading. Resume this invitation to retry.'); // NEW
        const completion = { ...ready, ...(displayName ? { displayName } : {}) }, sharing = root.Trellis.sharing; // NEW
        const result = await (sharing?.finishIdentityJoin ? sharing.finishIdentityJoin(completion) : root.Trellis.users.finishIdentityJoin(completion)); if (!active()) return; // CHANGE
        if (!result.ok) { state.showJoinCompletion?.(request, result); return; } // NEW
        if (!sharing?.finishIdentityJoin) { await sharing?.refresh?.(); if (!active()) return; await new Promise((resolve, reject) => opened.save(false, resolve, reject, null, null, () => reject(new Error('Saving was cancelled. Resume this invitation to finish.')))); if (!active()) return; } // CHANGE: older sharing builds retain the existing save fallback.
        await root.trellisGardenJoin.complete({ ...auth(), id: request.id }); if (!active()) return; // NEW
        ui.hideDialog(); // NEW: a successful explicit Open enters the linked project.
        (ui.editor?.graph?.__trellisQuickstart || quickstart)?.endProjectJoin?.(handoff, true, request.id); // NEW
    } // NEW
    async function finishInvitation(ui, id) { // NEW
        const state = install(ui), session = await root.trellisIdentity.getSession(); if (!session) throw Error('Log in before opening the invited project.'); // NEW
        showProjects(ui, { focus: 'join' }); const owner = state.projectsRoot, login = projectLoginKey(session); // NEW
        const valid = () => owner?.isConnected && state.projectsRoot === owner && login === projectLoginKey(state.session); // NEW
        const request = await root.trellisGardenJoin.resume({ id, identityId: session.identityId, generation: session.generation }); if (!valid()) return; // NEW
        if (!['ready', 'complete'].includes(request.state)) throw Error('Wait for approval and project download.'); // NEW
        return finishInvitationRequest(ui, state, request, valid); // NEW
    } // NEW
    /** Directory access requests reopen the existing reviewed request form without granting membership. */ // NEW
    async function requestCommunityAccess(ui, communityId, diagramId) { // NEW
        const state = install(ui); showProjects(ui); await refreshProjects(ui, state, { only: ['communities'] }); // NEW
        const community = state.communities.find(item => item.id === communityId), garden = community?.gardens.find(item => item.diagramId === diagramId); // NEW
        if (!garden) throw Error('This garden is no longer available in the community.'); state.setProjectView('community:' + communityId); requestCommunityGarden(ui, state, community, garden); // NEW
    } // NEW
    async function showCommunities(ui) {
        showProjects(ui);
        const state = ui.__trellisGardenHome;
        if (!state?.projectsRoot?.isConnected || !state.projectTabs.communities) return;
        state.setProjectView('communities');
        await refreshProjects(ui, state, { section: 'communities', reconcile: true });
    }
    root.TrellisGardenHome = { finishInvitation, beginSaving, showEditorBusy, homeCityField, keepLoggedInField, showAccount, attachSplash, install, openPath, openRequested, importCurrent, saveJson, chooseJson, showProjects, showCommunities, distanceBand, mountIdentityLogin, requestCommunityAccess }; // CHANGE
})(window);
