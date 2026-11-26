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
        if (action) node.addEventListener('click', action); return node; // CHANGE: submit buttons use their form's handler.
    }
    function input(label, type = 'text') {
        const wrap = element('label', null, 'trellis-home-field'), control = element('input');
        control.type = type; control.setAttribute('aria-label', label);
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
            const modal = document.querySelector('.trellis-users-auth-overlay, .trellis-users-access-dialog'); // NEW
            if (editorBusy(ui) || ui.editor?.graph?.isEditing?.() || modal || container && !container.querySelector('.trellis-splash-root') && !projectsIdle) { // NEW
                state.nativeInvitationTimer = root.setTimeout(drain, 200); // NEW
                return; // NEW
            } // NEW
            const next = state.nativeInvitations.shift(); // NEW
            showProjects(ui, { focus: 'join' }); state.reviewInvitation?.(next); // NEW
            if (state.nativeInvitations.length) state.nativeInvitationTimer = root.setTimeout(drain, 200); // NEW
        } // NEW
    } // NEW
    const OPEN_CANCELED = Symbol('garden opening canceled'); // NEW
    let openSequence = 0; // NEW
    /** Own one navigation's presentation and cancellation, independently of shared verification. */ // NEW
    function openingOperation(ui, options) { // NEW
        const previousFocus = document.activeElement, baseDialog = ui.dialog, blocked = new Map(), frames = new Set(), promptLayers = new Map(); // CHANGE
        const overlay = element('div', null, 'trellis-garden-loading'), card = element('section', null, 'trellis-home-panel'); // NEW
        const title = element('h2', 'Opening garden'), stages = element('ol'), status = element('p', '', 'trellis-home-muted'), bar = element('progress'), slow = element('p', '', 'trellis-home-muted'); // NEW
        const labels = { create: 'Creating project…', download: 'Download garden', check: 'Check garden', read: 'Read project', validate: 'Validate project', open: 'Open editor', prepare: 'Prepare garden', settings: 'Loading Garden Settings…' }; // CHANGE: starter preparation shares the opening lifecycle.
        const rows = new Map(Object.entries(labels).map(([key, label]) => { const row = element('li', label); row.dataset.openStage = key; row.hidden = key === 'create' || key === 'settings'; stages.append(row); return [key, row]; })); // CHANGE
        let closed = false, canceled = false, switching = false, suspended = false, paused = false, currentStage, timer, deadline, cancelWait, paintedStage, lastPaint = 0, yieldTimer, failure = OPEN_CANCELED, recovering = false, handedOff = false, starter = false; // CHANGE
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
            if (starter) deadline = root.setTimeout(() => operation.invalidate(new Error('Garden preparation stopped responding. Retry or return to Garden Projects.')), 30000); // NEW
        } // NEW
        function syncPrompts() { // NEW
            if (closed || handedOff || !root.document) return; // CHANGE
            const next = paused || (!starter && !!(ui.dialog && ui.dialog !== baseDialog)) || !!document.querySelector('.trellis-users-auth-overlay'); // CHANGE: Settings mounting must not prematurely expose the canvas.
            overlay.hidden = !starter && next; card.hidden = starter && next; // CHANGE: retain an opaque screen behind starter prompts.
            releasePromptLayers(); // NEW
            if (starter && next) for (const node of [ui.dialog?.bg, ui.dialog?.container, document.querySelector('.trellis-users-auth-overlay')].filter(Boolean)) { promptLayers.set(node, node.style.zIndex); node.style.zIndex = '2000000002'; } // CHANGE: raise only the explicit prompt, keeping the opaque cover above editor overlays.
            if (next) releaseControls(); // NEW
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
        const operation = { // NEW
            requestId, // NEW
            get starter() { return starter; }, get handedOff() { return handedOff; }, // NEW
            useStarter(creating = false) { // NEW: promotion also covers pending projects discovered during verification.
                starter = true; overlay.classList.add('trellis-garden-loading-starter'); title.textContent = creating ? 'Creating garden project…' : 'Preparing garden project…'; stages.hidden = true; cancel.hidden = true; armTimers(); syncPrompts(); // NEW
            }, // NEW
            assertOwner() { // NEW
                if (starter && (login !== projectLoginKey(ui.__trellisGardenHome?.session) || this.file && this.file !== ui.getCurrentFile())) throw new Error('The project or signed-in user changed during garden setup. Reopen the project to continue.'); // NEW
            }, // NEW
            active: () => !closed && !canceled && (switching || !options.isActive || options.isActive()), // CHANGE: hiding the source dialog is part of a committed switch.
            assertActive() { if (!this.active()) throw failure; this.assertOwner(); }, // CHANGE
            cancel() { if (!starter && !switching) this.invalidate(); }, // CHANGE: starter preparation cannot be dismissed through the opening control.
            invalidate(error = OPEN_CANCELED) { if (!closed) { canceled = true; failure = error; cancelWait(error); } }, // CHANGE
            async wait(task) { try { const result = await Promise.race([task, cancellation]); this.assertActive(); return result; } catch (error) { this.assertActive(); throw error; } }, // CHANGE: obsolete reads cannot publish late failures.
            async paint() { // NEW: a double animation frame gives Chromium a paint before synchronous work.
                this.assertActive(); // NEW
                if (!document.hidden && paintedStage === currentStage && root.performance.now() - lastPaint < 16) { // NEW: fast pages yield without forcing two display frames per page.
                    await this.wait(root.scheduler?.yield ? root.scheduler.yield() : new Promise(resolve => { yieldTimer = root.setTimeout(resolve, 0); })); return; // NEW
                } // NEW
                if (root.requestAnimationFrame && !document.hidden) await this.wait(new Promise(resolve => { // CHANGE
                    const schedule = callback => { const id = root.requestAnimationFrame(() => { frames.delete(id); callback(); }); frames.add(id); }; schedule(() => schedule(resolve)); // NEW
                })); // NEW
                paintedStage = currentStage; lastPaint = root.performance.now(); // NEW
                this.assertActive(); // NEW
            }, // NEW
            async prompt(action) { paused = true; armTimers(); syncPrompts(); try { return await this.wait(action()); } finally { paused = false; syncPrompts(); armTimers(); } }, // CHANGE
            skip(key) { rows.get(key).textContent = labels[key] + ' — Skipped'; rows.get(key).dataset.state = 'skipped'; }, // NEW
            stage(key, progress = {}) { // NEW
                if (!this.active() || handedOff) return; // CHANGE
                if (currentStage !== key) { // NEW
                    if (currentStage) { const previous = rows.get(currentStage); if (previous.dataset.state !== 'skipped') { previous.dataset.state = 'complete'; previous.textContent = labels[currentStage] + ' — Done'; } previous.removeAttribute('aria-current'); } // CHANGE
                    currentStage = key; slow.textContent = ''; armTimers(); // CHANGE
                } // NEW
                const row = rows.get(key); row.dataset.state = 'active'; row.setAttribute('aria-current', 'step'); // NEW
                const measured = Number.isFinite(progress.total) && progress.total > 0 && Number.isFinite(progress.completed); // NEW
                const detail = starter ? key === 'create' || key === 'settings' ? labels[key] : 'Preparing garden…' : progress.message || labels[key] + '…'; // CHANGE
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
                if (closed) return; closed = true; root.clearTimeout(timer); root.clearTimeout(deadline); root.clearTimeout(yieldTimer); observer.disconnect(); unsubscribe?.(); root.trellisGardenLibrary?.detachOpenProgress?.(requestId); this.cleanupRecovery?.(); // CHANGE
                root.removeEventListener('unload', unload); document.removeEventListener('keydown', keydown, true); this.cleanupTools?.(); this.cleanupOrdinaryDraft?.(); this.cleanupSettings?.(); for (const id of frames) root.cancelAnimationFrame(id); frames.clear(); releaseControls(); releasePromptLayers(); overlay.remove(); // CHANGE
                if (ui.__trellisOpenOperation === this) { ui.__trellisOpenOperation = null; ui.__trellisGardenOpening = false; } // NEW
                const target = switching ? ui.diagramContainer : previousFocus; // NEW
                if (!ui.dialog && !document.querySelector('.trellis-users-auth-overlay') && target?.isConnected) target.focus({ preventScroll: true }); // NEW
                else if (!switching && previousFocus?.isConnected && (!ui.dialog || ui.dialog === baseDialog)) previousFocus.focus({ preventScroll: true }); // NEW
            } // NEW
        }; // NEW
        ui.__trellisOpenOperation = operation; ui.__trellisGardenOpening = true; // NEW
        if (options.starter) operation.useStarter(options.creating); // NEW
        if (!options.download) operation.skip('download'); operation.stage(options.creating ? 'create' : options.download ? 'download' : 'check'); syncPrompts(); // CHANGE
        return operation; // NEW
    } // NEW
    /** Own retries and cleanup across storage, loading and required setup; timeouts never cancel disk work. */ // NEW
    async function runOpening(ui, options, action) { // NEW
        let starter = !!options.starter, retrying = false, file; // CHANGE
        for (;;) { // NEW
            const operation = openingOperation(ui, { ...options, starter, isActive: retrying ? undefined : options.isActive }); // CHANGE
            operation.file = file; // NEW: retries retain the exact loaded file even when opening began as a download.
            try { return await action(operation); } catch (error) { // NEW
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
            return initializeProject(ui, !!options.shared, operation); // NEW
        } // NEW
        let resumeStarter = false; // CHANGE: keep this opening operation through required starter setup.
        try { // CHANGE
            if (options.approval) validateReplacement(ui, options.approval); // CHANGE
            else if (!await operation.prompt(() => mayReplace(ui))) return false; // CHANGE
            operation.assertActive(); // CHANGE
            const snapshot = options.approval || replacementSnapshot(ui); // CHANGE
            let starterPending = !!options.starterPending; // CHANGE
            let garden = options.garden ?? true; // CHANGE: Browse also accepts ordinary draw.io diagrams.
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
                if (prepared?.path) filename = prepared.path; // CHANGE
                if (prepared?.managed || prepared?.shareId || options.joinRequest) garden = true; // CHANGE
                if ((options.resumeStarter || options.starterPending !== undefined || options.download) && typeof prepared?.starterPending === 'boolean') starterPending = prepared.starterPending; // CHANGE
            } else operation.skip('check'); // CHANGE
            if (starterPending && !operation.starter) operation.useStarter(false); // NEW
            operation.stage('read'); await operation.paint(); // CHANGE
            const input = await operation.wait(new Promise((resolve, reject) => { // CHANGE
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
            file.fileObject = input.entry; file.stat = input.stat; // CHANGE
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
                resumeStarter = starterPending; // CHANGE
            } // CHANGE
            if (ui.getCurrentFile() !== file) throw new Error('The garden changed during opening.'); // CHANGE
            await operation.paint(); // CHANGE
            if (!garden && input.draftPath) await operation.wait(request({ action: 'deleteFile', file: input.draftPath })); // CHANGE: ordinary draw.io recovery retains its existing consume-on-open behavior.
            if (resumeStarter || options.creating) return await initializeProject(ui, !!options.shared, operation); // NEW: the same cover survives until Settings explicitly hands off focus.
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
        const add = ui.actions.addAction('trellisAddToGardenLibrary', () => importCurrent(ui).catch(error => ui.handleError(error))); add.label = 'Add current project to Garden Projects'; // CHANGE
        if (ui.menus?.get('file')) {
            const menu = ui.menus.get('file'), original = menu.funct;
            menu.funct = function(menuRoot, parent) { original.apply(this, arguments); ui.menus.addMenuItems(menuRoot, ['-', 'trellisHome', 'trellisAddToGardenLibrary'], parent); };
        }
        root.trellisIdentity.onStatus(async value => { // CHANGE: identity invalidation switches snapshots without refreshing cached metadata.
            if (root.TrellisIdentityGate?.enabled()) { await root.TrellisIdentityGate.statusChanged(ui, value); if (!value.session) return; } // NEW: forced loss retires the editor before any library refresh.
            const previousIdentity = state.session?.identityId; // CHANGE: preserve the old owner before activating the new tab preferences.
            const changed = JSON.stringify(value.session) !== JSON.stringify(state.session); // NEW
            if (changed) ui.__trellisOpenOperation?.invalidate(); // CHANGE: obsolete identity work must release the card and never navigate.
            if (!value.session) state.persistenceWarning = null; // NEW: a new session must not inherit an old persistence notice.
            if (state.session && !value.session && root.Trellis?.users?.getCurrentUser()?.portableIdentityId === state.session.identityId) root.Trellis.users.clearSession(); // CHANGE: revoked access bypasses the voluntary author-change prompt.
            if (changed && !value.session) { state.mode = 'idle'; state.reminder = null; } // CHANGE
            if (projectLoginKey(state.session) !== projectLoginKey(value.session)) { activateProjectSnapshot(state, value.session); // CHANGE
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
        root.addEventListener('trellisReferenceCityChanged', () => { state.homeCityReadVisit = null; void renderReferenceCity(ui, state); }); // NEW: User Preferences refreshes the library's personal distance origin.
        root.trellisShare?.onStatus?.(() => { if (state.projectsRoot?.isConnected || [...state.splashStatuses].some(node => node.isConnected)) refreshPendingJoins(ui, state); }); // NEW: transport progress updates invitations without refreshing project snapshots.
        root.trellisIdentity.onLocked(() => {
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
                const held = state.namingMove = { file }; file.__trellisNamingMove = new Promise(resolve => { held.resolve = resolve; }); // NEW
                return {}; // NEW
            } // NEW
            if (message.phase !== 'commit' || state.namingMove?.file !== file) throw new Error('The filename update was not prepared.'); // NEW
            try { // NEW
                const oldPath = file.fileObject.path, recent = ui.getRecent?.(); // NEW
                file.fileObject.path = message.path; file.fileObject.name = message.filename; file.title = message.filename; file.__trellisDisplayName = message.displayName; // NEW
                if (Array.isArray(recent)) root.localStorage.setItem('.recent', JSON.stringify(recent.filter(entry => entry.id !== oldPath || entry.mode != null))); // NEW
                file.stat = await request({ action: 'fileStat', file: message.path }); // NEW
                await ui.watchFile?.(file); file.addToRecent?.(); file.descriptorChanged?.(); // NEW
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
        const projectProfile = !member && root.TrellisProfileUI ? await root.TrellisProfileUI.review(ui) : undefined; if (projectProfile === null) return; // NEW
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
        function close(popover) { popover.open = false; popover.__trellisDismiss?.(); } // CHANGE: clear account drafts synchronously, before the native toggle event.
        function outside(event) { for (const popover of panel.querySelectorAll(selector)) if (!popover.contains(event.target) && !root.Trellis?.quickstart?.getCompanion?.(popover)?.contains(event.target)) close(popover); } // CHANGE: a private account form stays mounted while its companion is used.
        function escape(event) { // NEW
            if (event.key !== 'Escape' || !panel.contains(eventDocument.activeElement)) return; // CHANGE
            const opened = [...panel.querySelectorAll(selector)].at(-1); // NEW
            if (opened) { event.preventDefault(); event.stopImmediatePropagation(); close(opened); opened.querySelector('summary').focus({ preventScroll: true }); } // CHANGE
        } // NEW
        function toggled(event) { if (event.target.matches?.(selector)) for (const other of panel.querySelectorAll(selector)) if (other !== event.target && !other.contains(event.target) && !event.target.contains(other)) close(other); } // CHANGE: nested city pickers retain their account owner.
        eventDocument.addEventListener('pointerdown', outside, true); eventDocument.addEventListener('click', outside, true); eventDocument.addEventListener('focusin', outside, true); eventDocument.addEventListener('keydown', escape, true); panel.addEventListener('toggle', toggled, true); // CHANGE
        return () => { eventDocument.removeEventListener('pointerdown', outside, true); eventDocument.removeEventListener('click', outside, true); eventDocument.removeEventListener('focusin', outside, true); eventDocument.removeEventListener('keydown', escape, true); panel.removeEventListener('toggle', toggled, true); }; // CHANGE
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
    function entityCount(shown, total, noun) { return (shown === total ? shown : shown + ' of ' + total) + ' ' + (shown === total && total === 1 ? { projects: 'project', communities: 'community' }[noun] || noun : noun); } // CHANGE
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
    /** Group once by catalog identity; city labels and coordinates never establish garden identity. */
    function appendCityGroups(state, host, entries, cityFor, rowFor) { // CHANGE
        const groups = new Map(); // CHANGE
        for (const entry of entries) { // CHANGE
            const city = cityFor(entry), key = city?.cityId || '', group = groups.get(key) || { key, city, distance: cityDistance(state.referenceCity, city), entries: [] }; // CHANGE
            group.entries.push(entry); groups.set(key, group); // CHANGE
        } // CHANGE
        const ordered = [...groups.values()].sort((a, b) => Number(!a.city) - Number(!b.city) || ((a.distance ?? Infinity) - (b.distance ?? Infinity) || 0) || cityLabel(a.city).localeCompare(cityLabel(b.city)) || a.key.localeCompare(b.key)); // CHANGE
        for (const group of ordered) { // CHANGE
            const section = element('section', null, 'trellis-city-group'), heading = element('h4', cityLabel(group.city)); // CHANGE
            section.dataset.cityId = group.key; heading.append(element('span', group.distance == null ? ' · Distance unavailable' : ' · ~' + Math.round(group.distance) + ' km', 'trellis-home-muted')); section.append(heading); // CHANGE
            const entries = element('div', null, 'trellis-city-entries'); section.append(entries); // NEW: one layout container keeps city and community headings outside the card grid.
            for (const entry of group.entries.sort((a, b) => a.name.localeCompare(b.name) || String(a.id || a.diagramId || a.path).localeCompare(String(b.id || b.diagramId || b.path)))) entries.append(rowFor(entry)); // CHANGE
            host.append(section); // CHANGE
        } // CHANGE
    } // CHANGE
    /** One in-memory query and scroll position per tab, scoped to the portable identity. */
    function libraryNavigation(state, session = state.session) { // CHANGE
        state.libraryNavigation ||= new Map(); const scope = session?.identityId || 'signed-out'; // CHANGE
        if (!state.libraryNavigation.has(scope)) { // CHANGE
            let active; try { active = root.localStorage.getItem('trellis.gardenProjects.tab.v1.' + scope); } catch (_) {} // CHANGE
            const allowed = root.trellisGardenCommunities ? ['communities', 'shared', 'private'] : ['shared', 'private']; // CHANGE
            state.libraryNavigation.set(scope, { active: !session ? 'private' : allowed.includes(active) ? active : allowed[0], tabs: Object.fromEntries([...allowed, 'trash'].map(key => [key, { query: '', scroll: 0 }])) }); // CHANGE
        } // CHANGE
        return state.libraryNavigation.get(scope); // CHANGE
    } // CHANGE
    /** Switch presentation on the mounted nodes; forms, focus, popovers and backend reads stay intact. */ // NEW
    function updateProjectLayout(state, requested) { // NEW
        const scope = state.session?.identityId || 'signed-out'; state.projectLayouts ||= new Map(); let layout = requested || state.projectLayouts.get(scope); // CHANGE: blocked storage still retains the chosen view for this session.
        if (!layout) { try { layout = root.localStorage.getItem(PROJECT_LAYOUT_STORAGE_PREFIX + scope); } catch (_) {} } // NEW
        layout = layout === 'list' ? 'list' : 'cards'; state.projectsRoot.dataset.projectLayout = layout; // NEW
        state.projectLayouts.set(scope, layout); if (state.layoutControls?.length) state.layoutControls[0].parentElement.hidden = state.projectTab === 'trash'; // NEW: Trash retains its existing compact lifecycle presentation.
        if (requested) { try { root.localStorage.setItem(PROJECT_LAYOUT_STORAGE_PREFIX + scope, layout); } catch (_) {} } // NEW
        for (const control of state.layoutControls || []) { const active = control.dataset.projectLayout === layout; control.setAttribute('aria-pressed', String(active)); root.Trellis?.ui?.applyButtonStyle?.(control, 'open', { active }); } // NEW
    } // NEW
    /** Both layouts share the existing row and its controls, with an inert preview slot. */ // NEW
    function decorateProjectRow(row, project, readable = true) { // NEW
        row.classList.add('trellis-library-project'); // NEW
        const preview = element('div', null, 'trellis-project-preview'), label = element('span', project.accessNotice ? 'Access removed' : 'Preview unavailable'); // NEW
        preview.setAttribute('role', 'img'); preview.setAttribute('aria-label', project.accessNotice ? 'Access removed' : 'Garden preview unavailable'); preview.append(label); // NEW
        if (readable && project.available && !project.accessNotice && !project.departing) preview.__trellisProject = project; // NEW: undiscovered, unavailable and revoked gardens never request diagram data.
        row.prepend(preview); return row; // NEW
    } // NEW
    /** Release image data and restore the accessible fallback when a preview expires or fails. */ // NEW
    function clearProjectPreview(node) { // NEW
        delete node.dataset.previewQueued; node.querySelector('img')?.remove(); node.classList.remove('has-preview'); // NEW
        if (node.__trellisProject) node.setAttribute('aria-label', 'Garden preview unavailable'); // NEW
    } // NEW
    /** Render a bounded, visual-only model through the editor's existing offscreen graph. */ // NEW
    function renderProjectPreview(ui, model) { // NEW
        if (!model || model.length > 1000000 || !ui.createTemporaryGraph || !root.mxCodec) return null; // NEW
        const graph = ui.createTemporaryGraph(ui.editor.graph.getStylesheet()), container = graph.container; // CHANGE
        try { // NEW
            document.body.append(graph.container); graph.setEnabled(false); // NEW
            const node = mxUtils.parseXml(model).documentElement; new root.mxCodec(node.ownerDocument).decode(node, graph.getModel()); graph.getView().validate(); // NEW
            const bounds = graph.getGraphBounds(); if (!bounds.width || !bounds.height) return null; // NEW
            const svg = mxUtils.getXml(graph.getSvg('#fffdfa', Math.min(480 / bounds.width, 240 / bounds.height, 1), 10)); // NEW
            return svg.length <= 1000000 ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) : null; // NEW
        } finally { graph.destroy(); container.remove(); } // CHANGE
    } // NEW
    /** Observe visible previews only, coalesce duplicate rows and bound concurrent reads and cached images. */ // NEW
    function observeProjectPreviews(ui, state) { // NEW
        const panel = state.projectsRoot, scope = projectLoginKey(state.session); // NEW
        if (state.projectPreviews?.scope !== scope) { state.projectPreviews?.dispose(); state.projectPreviews = null; } // NEW
        if (!root.trellisGardenLibrary.preview || !root.IntersectionObserver || !ui.createTemporaryGraph) return; // NEW
        if (!state.projectPreviews) { // NEW
            const cache = new Map(), cachedNodes = new Map(), queue = []; let active = 0, disposed = false; // CHANGE
            const valid = () => !disposed && panel.isConnected && state.projectsRoot === panel && projectLoginKey(state.session) === scope; // NEW
            const paint = (node, url) => { if (!valid() || !node.isConnected || !url) return; const img = element('img'); img.alt = ''; img.src = url; img.addEventListener('error', () => clearProjectPreview(node)); node.append(img); node.classList.add('has-preview'); node.setAttribute('aria-label', 'Saved garden plan preview'); }; // CHANGE
            async function drain() { // NEW
                while (valid() && active < 2 && queue.length) { // NEW
                    const node = queue.shift(), project = node.__trellisProject; if (!node.isConnected || !project) continue; // NEW
                    const key = (project.source === 'local' ? project.path : project.diagramId) + ':' + (project.summaryUpdatedAt || ''); // NEW
                    if (!cache.has(key) && cache.size >= 48) { const oldest = cache.keys().next().value; cache.delete(oldest); for (const old of cachedNodes.get(oldest) || []) { clearProjectPreview(old); if (old.isConnected) { old.dataset.previewQueued = 'queued'; observer.observe(old); } } cachedNodes.delete(oldest); } // CHANGE: evict older image data so every garden can acquire a preview as the user scrolls.
                    active++; // NEW
                    let task = cache.get(key); // NEW
                    if (!task) { task = root.trellisGardenLibrary.preview(project.source === 'local' ? { path: project.path } : { diagramId: project.diagramId }).then(result => valid() ? renderProjectPreview(ui, result.model) : null).catch(() => null); cache.set(key, task); } // NEW
                    cache.delete(key); cache.set(key, task); if (!cachedNodes.has(key)) cachedNodes.set(key, new Set()); cachedNodes.get(key).add(node); // NEW: maintain a bounded least-recently-used image set.
                    task.then(url => { if (cache.get(key) === task) paint(node, url); }).finally(() => { active--; drain(); }); // CHANGE
                } // NEW
            } // NEW
            const observer = new root.IntersectionObserver(entries => { for (const entry of entries) if (entry.isIntersecting && valid()) { observer.unobserve(entry.target); queue.push(entry.target); } drain(); }, { root: state.projectsBody, rootMargin: '80px' }); // NEW
            state.projectPreviews = { scope, observe() { for (const node of panel.querySelectorAll('.trellis-project-preview')) if (node.__trellisProject && !node.dataset.previewQueued) { node.dataset.previewQueued = 'queued'; observer.observe(node); } }, dispose() { disposed = true; observer.disconnect(); queue.length = 0; cache.clear(); cachedNodes.clear(); for (const node of panel.querySelectorAll('.trellis-project-preview')) clearProjectPreview(node); } }; // CHANGE
        } // NEW
        state.projectPreviews.observe(); // NEW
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
        } else if (request.target === 'create-project') node = state.creationButtons.find(control => control.dataset.quickstartProjectKind === 'private');
        if (node) { node.setAttribute('data-trellis-quickstart', request.target); node.scrollIntoView?.({ block: 'nearest' }); }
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
        guide.dataset.trellisSurface = 'section'; pending.dataset.trellisSurface = 'inset'; // NEW: shared surface hierarchy.
        const heading = element('h3', 'Join a garden project'), message = element('p'), details = element('div'), list = element('div'); // NEW
        message.setAttribute('role', 'status'); message.setAttribute('aria-live', 'polite'); state.joinDetails = details; // NEW
        const label = element('label', 'Paste your invitation email'), text = element('textarea'); text.rows = 6; text.maxLength = 65536; text.setAttribute('aria-label', 'Paste your invitation email'); label.append(text); // NEW
        text.style.cssText = 'display:block;width:100%;box-sizing:border-box;resize:vertical;'; // NEW
        const previewHost = element('div'), identityHint = element('p'), name = input('Display name'), sender = input('Sender email (optional)', 'email'); // NEW
        name.control.setAttribute('data-trellis-quickstart', 'join-name'); sender.control.setAttribute('data-trellis-quickstart', 'join-sender'); // NEW
        name.control.maxLength = 160; let preview = null, selected = null, busy = false; // NEW
        const alive = () => owner.isConnected && state.projectsRoot === owner; // NEW
        const auth = () => ({ identityId: state.session?.identityId, generation: state.session?.generation }); // NEW
        const joinTargets = { Continue: 'join-continue', 'Request to join': 'join-request', 'Open invitation file': 'join-open-file', 'Copy approval reply': 'join-reply', 'Open project': 'join-open', 'Check progress': 'join-progress', 'Retry finishing join': 'join-retry', 'Open reply email': 'join-email' }; // NEW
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
        const submit = action('Request to join', async valid => { // CHANGE
            if (!state.session || !preview) return; // NEW
            const projectProfile = !preview.deviceSetup && root.TrellisProfileUI ? await root.TrellisProfileUI.review(ui) : undefined; if (projectProfile === null || !valid()) return; // NEW
            const request = await root.trellisGardenJoin.start({ ...auth(), text: text.value, displayName: projectProfile?.displayName || name.control.value, senderEmail: sender.control.value, ...(projectProfile === undefined ? {} : { projectProfile }) }); // CHANGE // NEW
            if (!valid()) return; text.value = ''; preview = null; previewHost.replaceChildren(); selected = request; drawRequest(); await refreshPendingJoins(ui, state); // NEW
        }, 'add'); // NEW
        state.updateJoinIdentity = () => { // NEW
            if (!alive()) return; // NEW
            identityHint.textContent = state.session ? 'Join using ' + state.session.username + '. This project will be added to your Garden Projects library.' : 'Log in, create an identity, or connect your existing identity using the account controls above to keep this project in your library.'; // NEW
            if (preview) guidance(state.session ? 'request' : 'identity'); // NEW
            submit.disabled = busy || !preview || !state.session; if (!name.control.value && state.session) name.control.value = state.session.username; // NEW
        }; // NEW
        async function review(valid) { // NEW
            const reviewedText = text.value; // NEW
            const result = await root.trellisGardenJoin.preview({ text: reviewedText }); // CHANGE
            if (!valid() || text.value !== reviewedText) return; // NEW
            preview = result; // NEW
            showFeedback(message, ''); message.setAttribute('role', 'status'); // NEW
            const invitationDetails = element('div'); invitationDetails.setAttribute('data-trellis-quickstart', 'join-details'); // NEW
            invitationDetails.append(element('strong', result.label), element('p', 'Invited email: ' + result.email), element('p', 'Expires: ' + new Date(result.expiresAt).toLocaleString()), element('p', result.deviceSetup ? 'Add this computer to your existing project account.' : 'Join as a new collaborator. Your Trellis identity provides project login.')); // CHANGE
            previewHost.replaceChildren(invitationDetails); // CHANGE
            sender.control.value = result.senderEmail || ''; name.wrap.hidden = result.deviceSetup; previewHost.append(identityHint, name.wrap, sender.wrap, submit); // NEW
            state.updateJoinIdentity(); if (!state.session) { state.showIdentity = true; state.panel.hidden = false; } // NEW
        } // NEW
        const inspect = action('Continue', review); // CHANGE
        text.addEventListener('input', () => { preview = null; previewHost.replaceChildren(); inspect.disabled = !text.value.trim(); guidance(inspect.disabled ? 'invitation' : 'review'); }); inspect.disabled = true; // NEW
        function setInvitation(value) { // NEW
            text.value = value; preview = null; previewHost.replaceChildren(); inspect.disabled = false; guidance('review'); // CHANGE
        } // NEW
        const openFile = root.trellisGardenJoin.openFile && action('Open invitation file', async valid => { // NEW
            const picked = await root.trellisGardenJoin.openFile(); if (!picked || !valid()) return; // NEW
            setInvitation(picked.text); await review(valid); // NEW
        }); // NEW
        const progressLabel = request => ({ waiting: 'Waiting for approval', downloading: 'Downloading', ready: 'Ready to open', expired: 'Invitation expired', revoked: 'Access removed', complete: 'Joined' })[request.state] || 'Checking invitation'; // NEW
        async function selectRequest(request, valid = alive) { // NEW
            selected = request; editor.hidden = false; details.replaceChildren(element('p', 'Checking invitation…')); // NEW
            const resumed = await root.trellisGardenJoin.resume({ ...auth(), id: request.id }); if (!valid()) return; selected = resumed; drawRequest(); // NEW
        } // NEW
        /** Open through the validated native lifecycle; closing the old guide is expected during this navigation. */ // NEW
        async function finishRequest(request, valid, displayName) { // CHANGE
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
        function drawRequest() { // NEW
            if (!alive() || !selected) return; const request = selected; details.replaceChildren(element('h4', request.label), element('p', progressLabel(request)), element('p', 'Invited email: ' + request.email)); // NEW
            guidance(request.state === 'complete' ? 'ready' : request.state); // NEW
            showFeedback(message, ''); if (request.reason) details.append(element('p', request.reason)); if (request.warning) { const warning = element('p'); showFeedback(warning, request.warning, 'warning'); details.append(warning); } // NEW
            if (request.reply && request.state === 'waiting') { // NEW
                details.append(element('p', 'Send this approval reply to the sender. Keep Trellis running to receive approval and download; you can close this guide and resume from Pending invitations.')); // NEW
                const replyLabel = element('label', 'Approval reply'), reply = element('textarea'); reply.setAttribute('data-trellis-quickstart', 'join-reply-text'); // CHANGE
                reply.rows = 4; reply.readOnly = true; reply.value = request.reply; reply.style.width = '100%'; replyLabel.append(reply); details.append(replyLabel); // NEW
                details.append(action('Copy approval reply', async () => { try { await root.navigator.clipboard.writeText(request.reply); showFeedback(message, 'Copied. Paste the reply into a message to the sender.'); } catch (_) { reply.focus(); reply.select(); throw new Error('Copy was unavailable. The reply is selected; use your copy shortcut.'); } })); // NEW
                const address = input('Sender email', 'email'); address.control.setAttribute('data-trellis-quickstart', 'join-reply-sender'); address.control.value = request.senderEmail || ''; details.append(address.wrap); // NEW
                details.append(action('Open reply email', async valid => { if (!address.control.value || !address.control.checkValidity()) throw new Error('Enter the sender’s email, or use Copy approval reply.'); const result = await root.trellisShare.openEmailDraft({ to: address.control.value, subject: 'Trellis garden project approval', body: 'Please approve this computer for the garden project.\n\n' + request.reply }); if (!valid()) return; if (!result.ok) throw new Error(result.reason); message.textContent = 'Email draft requested. Review and send it in your email app. If it did not open, copy the reply instead.'; })); // NEW
            } // NEW
            if (request.state === 'ready' || request.state === 'complete') details.append(action('Open project', async valid => { try { await finishRequest(request, valid); } catch (error) { if (state.projectsRoot?.isConnected) state.showJoinCompletion?.(request, { reason: error.message }); } })); // NEW
            if (!['expired', 'revoked', 'complete'].includes(request.state)) details.append(action('Check progress', valid => selectRequest(request, valid), 'neutral')); // NEW
            if (['expired', 'revoked'].includes(request.state)) details.append(element('p', 'Ask the sender for a fresh invitation, then paste it above.')); // NEW
        } // NEW
        state.showJoinCompletion = (request, result) => { // NEW
            if (!alive()) return; editor.hidden = false; selected = request; drawRequest(); guidance('retry'); showFeedback(message, result.reason || 'Resume the invitation to finish.', 'error'); message.setAttribute('role', 'alert'); // NEW
            const display = input('Display name'); display.control.value = request.displayName || state.session?.username || ''; // NEW
            if (/name/i.test(result.reason || '')) details.append(display.wrap); // CHANGE: identity membership has no project credential.
            details.append(action('Retry finishing join', async valid => { // NEW
                await finishRequest(request, valid, display.wrap.isConnected ? display.control.value : undefined); // CHANGE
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
        editor.append(heading, element('p', 'Open an invitation file or paste the full invitation email. The sender must approve this computer before the project downloads.')); // CHANGE
        if (openFile) editor.append(openFile); // NEW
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
    function showProjects(ui, options = {}) { // NEW
        if (root.TrellisIdentityGate?.enabled() && !root.TrellisIdentityGate.isReady(ui)) { root.TrellisIdentityGate.ensure(ui).then(() => showProjects(ui, options)).catch(error => ui.handleError(error)); return; } // NEW
        const state = install(ui); if (!state) return; state.quickstartUi = ui; // NEW
        if (state.projectsRoot?.isConnected) { if (options.focus === 'join') state.openJoinGuide?.(); if (options.focus === 'create') { state.focus = 'create'; state.setProjectView('private'); state.projectsRoot.__focused = false; focusProjectRows(state); } applyProjectHighlight(state, options); return; } // CHANGE: New reuses and focuses the mounted creation controls.
        state.projectVisit = (state.projectVisit || 0) + 1; // NEW: account rerenders and duplicate show calls do not create extra visits.
        for (const refresh of state.projectSnapshot.rowRefresh?.values() || []) { refresh.state = 'checking'; refresh.request = null; } // NEW: a new visit never presents a previous visit's green status as current.
        const splashVisible = !!document.querySelector('.trellis-splash-root'), fromSplash = splashVisible || !ui.getCurrentFile(); // CHANGE
        if (splashVisible) ui.hideDialog(); // CHANGE
        state.focus = options.focus || 'open'; state.mode = 'idle'; state.opening = true; // NEW
        const panel = element('section', null, 'trellis-projects-root'); panel.setAttribute('aria-label', 'Garden Projects'); state.projectTab = options.focus === 'create' || !state.session ? 'private' : libraryNavigation(state).active; state.view = 'active'; // CHANGE
        panel.classList.add('trellis-surfaces'); panel.dataset.trellisSurfaceTheme = 'parchment'; // CHANGE: the library has a fixed Parchment scope.
        const header = element('header', null, 'trellis-projects-header'), top = element('div', null, 'trellis-projects-top'), heading = element('h2', 'Garden Projects'), account = element('div', null, 'trellis-projects-account'), body = element('div', null, 'trellis-projects-body'); // CHANGE
        body.dataset.trellisSurface = 'canvas'; // NEW: shared surface hierarchy.
        const inventoryButton = button('Inventories ▾', event => root.TrellisInventories?.showMenu(event.currentTarget, { ui, surfaceTheme: 'parchment' }), 'open'); // CHANGE: retain the launcher for owner-scoped dismissal.
        inventoryButton.setAttribute('aria-haspopup', 'menu'); inventoryButton.setAttribute('aria-expanded', 'false'); top.append(heading, inventoryButton, account); // CHANGE: Exchange belongs to the splash account row.
         header.append(top); panel.append(header, body); state.projectsBody = body; state.accountHost = account; // CHANGE
        const identity = element('section', null, 'trellis-home-panel'); identity.setAttribute('aria-label', 'Identity'); identity.hidden = true; identity.addEventListener('click', () => { identity.hidden = false; }, true); // CHANGE
        const search = input('Search garden projects'), status = element('div', null, 'trellis-home-muted'); status.setAttribute('aria-live', 'polite'); // CHANGE
        body.append(identity, search.wrap, status); // CHANGE
        const navigation = element('div', null, 'trellis-dialog-tabs'); navigation.setAttribute('role', 'tablist'); navigation.setAttribute('aria-label', 'Project library'); // CHANGE: use the shared dialog-tab appearance with the existing tablist behavior.
        state.projectTabs = {}; state.projectSections = {}; state.tabActionPanels = {}; state.tabCreationForms = {}; state.searchField = search.wrap; // CHANGE
        function switchProjectView(requested) { // CHANGE
            const saved = libraryNavigation(state), tab = requested === 'active' ? saved.active : requested; // CHANGE
            if (!state.projectTabs[tab] || state.projectTab === tab) return; // CHANGE
            saved.tabs[state.projectTab] = { query: state.search || '', scroll: body.scrollTop }; // CHANGE
            for (const popover of panel.querySelectorAll('[data-project-popover][open]')) { popover.open = false; popover.__trellisDismiss?.(); } // CHANGE
            state.projectTab = tab; state.view = tab === 'trash' ? 'trash' : 'active'; state.search = saved.tabs[tab].query; search.control.value = state.search; // CHANGE
            state.actionPanel = state.tabActionPanels[tab]; state.creationForm = state.tabCreationForms[tab]; // CHANGE
            if (tab !== 'trash') { saved.active = tab; try { root.localStorage.setItem('trellis.gardenProjects.tab.v1.' + (state.session?.identityId || 'signed-out'), tab); } catch (_) {} } // CHANGE
            drawProjects(ui, state); body.scrollTop = saved.tabs[tab].scroll; if (document.activeElement?.closest('[hidden]')) state.projectTabs[tab].focus({ preventScroll: true }); // CHANGE
        } // CHANGE
        state.setProjectView = switchProjectView; // CHANGE
        for (const [key, label] of [...(root.trellisGardenCommunities ? [['communities', 'Communities']] : []), ['shared', 'Shared gardens'], ['private', 'Private gardens'], ['trash', 'Trash']]) { // CHANGE
            const tab = button(label, () => switchProjectView(key), 'open'); tab.classList.add('trellis-dialog-tab'); tab.id = 'trellis-library-tab-' + key; tab.dataset.libraryTab = key; tab.dataset.label = label; tab.setAttribute('role', 'tab'); tab.setAttribute('aria-controls', 'trellis-library-panel-' + key); // CHANGE: the shared contract owns tab paint and geometry.
            tab.addEventListener('keydown', event => { // CHANGE
                const keys = Object.keys(state.projectTabs), index = keys.indexOf(key); let next; // CHANGE
                if (event.key === 'ArrowRight') next = keys[(index + 1) % keys.length]; else if (event.key === 'ArrowLeft') next = keys[(index + keys.length - 1) % keys.length]; else if (event.key === 'Home') next = keys[0]; else if (event.key === 'End') next = keys.at(-1); else return; // CHANGE
                event.preventDefault(); event.stopPropagation(); switchProjectView(next); state.projectTabs[next].focus(); // CHANGE
            }); // CHANGE
            navigation.append(tab); state.projectTabs[key] = tab; // CHANGE
        } // CHANGE
        const layoutControls = element('div', null, 'trellis-library-view'); layoutControls.setAttribute('role', 'group'); layoutControls.setAttribute('aria-label', 'Project display'); state.layoutControls = []; // NEW
        for (const layout of ['cards', 'list']) { const control = button(layout === 'cards' ? 'Cards' : 'List', () => { const scroll = body.scrollTop; updateProjectLayout(state, layout); body.scrollTop = scroll; }, 'open'); control.dataset.projectLayout = layout; layoutControls.append(control); state.layoutControls.push(control); } // NEW
        const navigationTools = element('div', null, 'trellis-library-navigation'); navigationTools.append(navigation, layoutControls); header.append(navigationTools); state.trashTab = state.projectTabs.trash; state.searchControl = search.control; state.search = libraryNavigation(state).tabs[state.projectTab].query; search.control.value = state.search; // CHANGE: tabs and display controls share one desktop toolbar.
        state.projectsRoot = panel; state.panel = identity; state.projectsStatus = status; // CHANGE
        root.TrellisQuickstartCatalog?.bindControls({ 'projects-list': search.control, 'projects-status': status, 'projects-actions': navigation }); // CHANGE
        state.referenceKey = null; // CHANGE
        mountJoinGuide(ui, state, body, options); // CHANGE
        const join = body.querySelector('.trellis-join-guide > button'); if (join) top.insertBefore(join, account); // CHANGE

        state.libraryProjects ||= []; state.localProjects ||= []; state.creationButtons = []; state.renderedRows = {}; state.projectRowNodes = new Map(); state.sectionLoads ||= {}; state.projectLoadHeaders = {}; // CHANGE
        state.projectSectionLabels = {}; state.projectSectionCounts = {}; // CHANGE
        for (const kind of root.trellisGardenCommunities ? ['communities', 'shared', 'private'] : ['shared', 'private']) { // CHANGE
            const label = kind === 'communities' ? 'Garden communities' : kind === 'shared' ? 'Shared garden projects' : 'Private garden projects'; // CHANGE
            const section = element('section', null, 'trellis-projects-section'), title = element('h3', null, 'trellis-projects-heading'); // CHANGE
            section.dataset.trellisSurface = 'section'; title.dataset.trellisSurface = 'header'; // NEW: shared surface hierarchy.
            const counts = element('span', '', 'trellis-projects-count'); title.append(element('span', label, 'trellis-projects-title'), counts); state.projectSectionCounts[kind] = counts; installLoadHeader(ui, state, kind, title); // CHANGE
            state.projectSectionLabels[kind] = label; state.projectSections[kind] = section; // CHANGE
            section.id = 'trellis-library-panel-' + kind; section.setAttribute('role', 'tabpanel'); section.setAttribute('aria-labelledby', state.projectTabs[kind].id); // CHANGE
            title.tabIndex = -1; // NEW
            const create = button(kind === 'communities' ? 'Create Garden Community' : kind === 'shared' ? 'Create New Shared Garden Project' : 'Create New Private Garden Project', () => kind === 'communities' ? showCommunityCreation(ui, state) : showCreationForm(ui, state, section, kind), 'add'); // CHANGE
            create.dataset.quickstartProjectKind = kind; if (kind === 'communities') state.communityQuickstartTitle = title; // NEW
            create.disabled = true; state.creationButtons.push(create); // NEW
            const rows = element('div', null, 'trellis-projects-rows'); section.append(title, element('p', kind === 'communities' ? 'Gardens organized by community. Community gardens appear here only.' : kind === 'shared' ? 'Shared gardens outside communities.' : 'Your private gardens and local files outside communities.', 'trellis-home-muted'), create, rows); body.append(section); // CHANGE
            rows.id = 'trellis-projects-' + kind + '-rows'; // NEW
            state[kind + 'Rows'] = rows; // NEW
        } // NEW
        updateProjectSections(state); // NEW: apply saved folds before the dialog becomes visible.
        if (root.trellisGardenCommunities) { const requests = element('section', null, 'trellis-projects-section'); requests.dataset.trellisSurface = 'section'; const title = element('h3', 'Other access requests'); title.dataset.trellisSurface = 'header'; const requestHeader = element('div', 'Access requests', 'trellis-projects-heading'); state.projectSections.communities.insertBefore(requestHeader, state.communitiesRows); installLoadHeader(ui, state, 'requests', requestHeader); requests.append(title); state.communityRequestRows = element('div'); requests.append(state.communityRequestRows); body.append(requests); } // CHANGE: the shared surface roles include community access requests.
        const trashSection = element('section', null, 'trellis-projects-section'); trashSection.hidden = true; trashSection.append(element('h3', 'Trash'), element('p', 'Projects stay here until you delete them permanently. Paired devices apply changes when they reconnect.', 'trellis-home-muted')); // NEW
        trashSection.dataset.trellisSurface = 'section'; // NEW: shared surface hierarchy.
        installLoadHeader(ui, state, 'trash', trashSection.querySelector('h3')); state.trashRows = element('div'); trashSection.append(state.trashRows); body.append(trashSection); state.trashSection = trashSection; state.projectSections.trash = trashSection; trashSection.id = 'trellis-library-panel-trash'; trashSection.setAttribute('role', 'tabpanel'); trashSection.setAttribute('aria-labelledby', state.projectTabs.trash.id); // CHANGE
        const folder = element('div', null, 'trellis-home-muted'); state.folderLabel = folder; // NEW
        const footer = element('div', null, 'trellis-home-row'); // NEW
        footer.append(button('Change folder…', async () => { try { const result = await root.trellisGardenLibrary.selectLocalFolder(); if (result.ok) await refreshProjects(ui, state, { only: ['local'] }); } catch (error) { showFeedback(status, error.message, 'error'); } }, 'neutral'), button('Browse files…', event => browseLocalFiles(ui, state, event.currentTarget), 'open'), button('Close', () => ui.hideDialog(true), 'close')); // CHANGE: retain the Browse control for focus restoration after an opening error.
        panel.dataset.quickstartSurface = 'projects'; // NEW
        footer.lastElementChild.setAttribute('data-trellis-quickstart', 'mode-close'); // NEW
        body.append(folder, footer); const removePopoverListeners = installProjectPopovers(panel); // CHANGE
        panel.classList.add('trellis-surfaces'); // NEW: theme Trellis-owned project dialogs.
        ui.showDialog(panel, Math.max(240, Math.min(1180, (root.innerWidth || 1000) - 40)), Math.max(180, Math.min(800, (root.innerHeight || 900) - 70)), true, true, cancel => { // CHANGE: cards use the available desktop width and still fit narrow windows.
            state.projectPreviews?.dispose(); state.projectPreviews = null; // NEW: late previews cannot update a closed dialog.
            root.TrellisInventories?.closeMenu?.(inventoryButton); // NEW: body-mounted navigation must not outlive this library.
            state.accountPopover?.dispose(); // CHANGE: pending account results cannot update a closed or reopened library.
            state.confirmation?.invalidate(); // CHANGE: late membership callbacks cannot outlive the library.
            state.quickstartHighlight = null; // NEW: highlight intent cannot leak to a later dialog.
            libraryNavigation(state).tabs[state.projectTab] = { query: state.search, scroll: body.scrollTop }; removePopoverListeners(); state.opening = false; state.projectsVersion++; // CHANGE: pending reads own cache state, never detached UI.
            if (state.panel === identity) state.panel = null; // NEW
            if (cancel && fromSplash) root.setTimeout(() => { if (!ui.getCurrentFile()) ui.showSplash(true); }, 0); // CHANGE: library cancellation must not close a document opened before the deferred return.
        }, true); // NEW
        applyProjectHighlight(state, options); // NEW
        ui.dialog?.container?.classList.add('trellis-projects-dialog'); // NEW
        ui.dialog?.container?.setAttribute('data-trellis-surface-theme', 'parchment'); // NEW
        search.control.addEventListener('input', () => { state.search = search.control.value; libraryNavigation(state).tabs[state.projectTab].query = state.search; drawProjects(ui, state); }); // NEW
        drawProjects(ui, state); updateLoadHeaders(state); // NEW: cached rows appear before any asynchronous read.
        const sessionVersion = state.sessionVersion || 0; // NEW
        root.trellisIdentity.getSession().then(session => { // NEW: cached rows must not wait for the expensive identity registry listing.
            if (!panel.isConnected || state.projectsRoot !== panel || sessionVersion !== (state.sessionVersion || 0)) return; // NEW
            activateProjectSnapshot(state, session); state.session = session; drawProjects(ui, state); updateLoadHeaders(state); refreshProjects(ui, state, { reopen: true }); // NEW
        }).catch(() => {}); // NEW: full identity rendering retains its normal error/retry flow.
        renderIdentity(ui, state).catch(error => { showFeedback(status, error.message, 'error'); refreshProjects(ui, state); }); // NEW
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
    function initializeProject(ui, shared, presentation) { // CHANGE
        const file = ui.getCurrentFile(); if (!file) return Promise.reject(new Error('Open the created project before initializing its garden.')); // NEW
        if (starterInitializations.has(file)) return starterInitializations.get(file); // NEW
        const operation = initializeStarter(ui, shared, presentation).catch(error => { if (starterInitializations.get(file) === operation) starterInitializations.delete(file); throw error; }); // CHANGE
        starterInitializations.set(file, operation); return operation; // NEW
    } // NEW
    async function initializeStarter(ui, shared, presentation) { // CHANGE
        const graph = ui.editor.graph, file = ui.getCurrentFile(); // CHANGE
        presentation.stage('prepare'); presentation.assertActive(); // CHANGE
        const ready = () => graph.__trellisStarterSettings && graph.__trellisModules && graph.__trellisTaskManager && graph.__trellisRoadmapManager && root.Trellis?.users && (!root.trellisShare || root.Trellis?.sharing) && (!shared || ui.actions.get('trellisShareGardenProject')); // CHANGE
        if (!ready()) await presentation.wait(new Promise((resolve, reject) => { // CHANGE: react to real plugin installation instead of polling startup timing.
            const finish = error => { root.clearTimeout(timer); root.removeEventListener('trellisGardenToolsReady', check); ui.editor.removeListener?.(check); error ? reject(error) : resolve(); }; // NEW
            const check = () => { if (file !== ui.getCurrentFile()) finish(new Error('The document changed during garden initialization.')); else if (ready()) finish(); }; // NEW
            const timer = root.setTimeout(() => finish(new Error('The garden tools did not finish loading. Retry opening this project.')), 10000); // NEW
            presentation.cleanupTools = () => finish(new Error('Garden preparation was interrupted.')); // CHANGE
            root.addEventListener('trellisGardenToolsReady', check); ui.editor.addListener?.('fileLoaded', check); check(); // NEW
        })); // CHANGE
        const users = root.Trellis?.users, portableLogin = await presentation.wait(users?.restorePortableLogin()); // CHANGE: retain proof of the account that will seed the role card.
        if (file !== ui.getCurrentFile()) return false; // NEW
        if (root.Trellis?.sharing?.whenDocumentReady) await presentation.wait(root.Trellis.sharing.whenDocumentReady()); else await presentation.wait(root.Trellis?.sharing?.refresh?.()); // CHANGE: share policy and remembered-view setup with history and watching.
        if (file !== ui.getCurrentFile()) return false; // NEW
        const sharing = root.Trellis?.sharing, coordinationDeadline = root.performance.now() + 10000; // NEW
        while (sharing?.getInfo?.()?.editingAvailability?.available === false || sharing?.getStatus?.()?.editingAvailability?.available === false) { // NEW
            if (root.performance.now() >= coordinationDeadline) throw new Error(sharing.getStatus?.()?.editingAvailability?.reason || sharing.getInfo?.()?.editingAvailability?.reason || 'Saving is not ready. Retry opening this project.'); // NEW
            await presentation.wait(new Promise(resolve => root.setTimeout(resolve, 100))); if (file !== ui.getCurrentFile()) return false; // CHANGE
            await presentation.wait(sharing.refresh?.()); if (file !== ui.getCurrentFile()) return false; // CHANGE
        } // NEW: starter factories use the same verified editing boundary as ordinary user commands.
        if (!ready() || !users?.isLoggedIn()) throw new Error('The project was created. Retry after the garden tools finish loading.'); // CHANGE
        const setup = file.__trellisStarterSetup = { ...file.__trellisStarterSetup }; // CHANGE: late preparations retain their original attempt's guards.
        const actor = users.getCurrentUser?.()?.id, login = projectLoginKey(ui.__trellisGardenHome?.session); // CHANGE
        setup.isCurrent = () => file === ui.getCurrentFile() && users.isLoggedIn() && actor === users.getCurrentUser?.()?.id && login === projectLoginKey(ui.__trellisGardenHome?.session); // CHANGE
        setup.assertCurrent = () => { presentation.assertActive(); if (!setup.isCurrent() || root.__trellisClosing) throw new Error('The project or signed-in user changed during garden setup. Reopen the project to continue.'); }; // CHANGE
        setup.onSettingsReady = () => { setup.assertCurrent(); presentation.handoff(); }; // CHANGE
        setup.registerPreparationCleanup = cleanup => { presentation.cleanupSettings = cleanup; }; // NEW: the cover releases reference resources if preparation times out or unloads.
        setup.assertCurrent(); // NEW
        file.clearAutosave?.(); // CHANGE
        const parent = graph.getDefaultParent(), children = graph.model.getChildren(parent) || []; // NEW
        const existingGarden = children.find(cell => cell.value?.getAttribute?.('garden_module') === '1'); // NEW
        const settings = graph.__trellisStarterSettings; // CHANGE
        let saved = !!existingGarden && settings.isConfigured(existingGarden); // CHANGE
        if (!existingGarden && !children.length && (!actor || !portableLogin?.ok || !portableLogin.user?.admin || portableLogin.user.id !== actor)) { // NEW
            throw new Error('Sign in as the project admin and retry garden setup.'); // NEW
        } // NEW
        const garden = existingGarden || (!children.length ? graph.__trellisModules.createModuleAtPoint({ x: 30, y: 40 }, 'garden', { starterAdminId: actor }) : null); // CHANGE
        if (!garden) throw new Error('The project was created, but its starter garden could not be initialized.'); // NEW
        const modules = graph.__trellisModules; // NEW
        if (!saved && existingGarden && modules.ensureGardenTeamModule && modules.ensureGardenTaskModule && modules.ensureGardenRoadmapModule) { // CHANGE
            const command = graph.__trellisRoadmapManager.runModelCommand; // NEW
            const ensure = () => { modules.ensureGardenTeamModule(garden, { insideUpdate: true }); modules.ensureGardenTaskModule(garden, { insideUpdate: true, createMainBoard: true }); modules.ensureGardenRoadmapModule(garden); }; // NEW
            if (command) command(ensure, { throwOnRejection: true }); else ensure(); // NEW
        } // NEW
        graph.setSelectionCell(garden); // NEW
        setup.finish = async () => { // CHANGE: retry the library update independently of diagram persistence.
            setup.assertCurrent(); // CHANGE
            if (!saved) { // CHANGE
                await new Promise((resolve, reject) => file.save(false, resolve, reject, undefined, undefined, undefined, undefined, setup)); // CHANGE: the active setup authorizes this save.
                saved = true; // CHANGE
                setup.assertCurrent(); // CHANGE
            } // CHANGE
            await root.trellisGardenLibrary.completeStarter({ path: file.fileObject.path }); // CHANGE
            setup.assertCurrent(); // CHANGE
            delete file.__trellisStarterSetup; // CHANGE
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
        if (shared) { // NEW
            const action = ui.actions.get('trellisShareGardenProject'); // NEW
            if (!action) throw new Error('The project was created. Use the garden Share button to invite collaborators.'); // NEW
            await action.funct(); // NEW
        } // NEW
        return true; // NEW
    } // NEW
    /** Retain one storage request independently of its foreground timeout and publish its late library result. */ // NEW
    async function createStarterProject(ui, draft, options) { // NEW
        if (!await mayReplace(ui) || options.isActive && !options.isActive()) return false; // NEW
        if (!draft.created && draft.projectProfile === undefined && root.TrellisProfileUI) { const profile = await root.TrellisProfileUI.review(ui); if (profile === null || options.isActive && !options.isActive()) return false; draft.projectProfile = profile; } // NEW: creation retries reuse the approved snapshot.
        const approval = replacementSnapshot(ui), state = ui.__trellisGardenHome, cache = state.projectSnapshot, login = projectLoginKey(state.session); // NEW
        return runOpening(ui, { starter: true, creating: true, isActive: options.isActive }, async operation => { // NEW
            await operation.paint(); // CHANGE: paint the creation dialog before starting storage work.
            if (!draft.created) { // NEW
                draft.request ||= root.trellisGardenLibrary.create({ name: options.name, ...(draft.projectProfile === undefined ? {} : { projectProfile: draft.projectProfile }) }).then(created => { // NEW
                    draft.created = created; // NEW
                    if (cache === state.projectSnapshot && login === projectLoginKey(state.session) && created.entry) { // NEW
                        cache.revision = (cache.revision || 0) + 1; cache.rowVersions ||= new Map(); cache.rowVersions.set(created.entry.diagramId, cache.revision); // NEW
                        cache.libraryProjects = [...cache.libraryProjects.filter(project => project.diagramId !== created.entry.diagramId), { ...created.entry, path: created.path, source: 'library', available: true, classification: options.shared ? 'shared' : 'private' }]; // NEW
                        persistProjectSnapshot(state); // NEW
                    } // NEW
                    return created; // NEW
                }).catch(error => { draft.request = null; throw error; }); // NEW
                await operation.wait(draft.request); // NEW
            } // NEW
            return openPath(ui, draft.created.path, { approval, creating: true, shared: options.shared, initialCityId: options.initialCityId, operation }); // CHANGE
        }); // NEW
    } // NEW
    /** Cancellation precedes creation; retries reuse the exact project already created. */ // NEW
    function showCreationForm(ui, state, section, kind) { // NEW
        if (!state.session || state.creating) return; // NEW
        state.tabCreationForms[state.projectTab]?.remove(); // CHANGE
        const form = element('form', null, 'trellis-home-form'), name = input('Project name'), status = element('div', null, 'trellis-home-muted'); // NEW
        name.control.required = true; name.control.maxLength = 240; // CHANGE: the shared validator counts up to 120 Unicode code points rather than UTF-16 units.
        const submit = button('Create project', null, 'add'); submit.type = 'submit'; // CHANGE: retain native form submission and the shared add style.
        form.append(name.wrap, submit, button('Cancel', () => form.remove(), 'close'), status); section.insertBefore(form, state[kind + 'Rows']); state.creationForm = form; state.tabCreationForms[kind] = form; // CHANGE
        const draft = {}; // CHANGE: retain pending creation as well as its eventual project.
        form.addEventListener('submit', async event => { // NEW
            event.preventDefault(); if (state.creating || !name.control.value.trim()) return; // NEW
            state.creating = true; submit.disabled = true; // NEW
            try { // NEW
                await createStarterProject(ui, draft, { name: name.control.value, shared: kind === 'shared', isActive: () => form.isConnected }); // CHANGE
            } catch (error) { // NEW
                showFeedback(status, error.message, 'error'); // NEW
                if (!form.isConnected) ui.handleError(error); // CHANGE: preparation failures are handled by their covered recovery screen.
            } finally { state.creating = false; submit.disabled = false; } // NEW
        }); // NEW
        name.control.focus(); // NEW
    } // NEW
    /** Share the existing country/region/city picker without coupling form drafts to refreshes. */
    function homeCityField(state, initial = null, options = {}) { // CHANGE: settings reuse the account picker with their captured catalog.
        const wrap = element('div', null, 'trellis-home-field'), picker = element('details', null, 'trellis-city-picker'), control = element('summary', cityLabel(initial)), popup = element('div', null, 'trellis-city-popup'), search = input('Search cities'), tree = element('div', null, 'trellis-city-tree'), status = element('p', '', 'trellis-home-muted'); // CHANGE
        let selected = initial, cities = [], loading = false; const owner = projectLoginKey(state.session); // CHANGE
        picker.setAttribute('data-project-popover', 'city'); control.setAttribute('aria-label', 'Home city'); root.Trellis?.ui?.applyButtonStyle?.(control, 'neutral'); // CHANGE
        const placeholder = options.placeholder || 'Choose a home city'; // CHANGE
        control.setAttribute('aria-label', options.label || 'Home city'); // CHANGE
        control.textContent = selected ? cityLabel(selected) : placeholder; status.setAttribute('aria-live', 'polite'); popup.append(search.wrap, tree, status); picker.append(control, popup); wrap.append(element('span', options.label || 'Home city (required)'), picker); // CHANGE
        function choose(city) { selected = city; control.textContent = cityLabel(city); control.dataset.cityId = city.cityId; picker.open = false; control.focus({ preventScroll: true }); options.onChange?.(city); } // CHANGE
        function drawCities() { // CHANGE
            const opened = new Set([...tree.querySelectorAll('details[open]')].map(node => node.dataset.cityGroup)), query = search.control.value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(), countries = new Map(); tree.replaceChildren(); // CHANGE
            for (const city of cities.filter(city => [city.name, city.region, city.country].join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(query)).sort((a, b) => cityLabel(a).localeCompare(cityLabel(b)))) { // CHANGE
                const country = city.country || 'Unknown country', region = city.region || 'Other regions'; if (!countries.has(country)) countries.set(country, new Map()); const regions = countries.get(country); if (!regions.has(region)) regions.set(region, []); regions.get(region).push(city); // CHANGE
            } // CHANGE
            function lazyGroup(label, key, open, populate) { // CHANGE
                const group = element('details'); group.dataset.cityGroup = key; group.open = open; group.append(element('summary', label)); let built = false; // CHANGE
                function build() { if (group.open && !built) { built = true; populate(group); } } // CHANGE
                group.addEventListener('toggle', build); build(); return group; // CHANGE
            } // CHANGE
            for (const [country, regions] of countries) tree.append(lazyGroup(country, country, !!query || opened.has(country) || selected?.country === country, group => { // CHANGE
                for (const [region, matches] of regions) { const key = JSON.stringify([country, region]); group.append(lazyGroup(region, key, !!query || opened.has(key) || selected?.country === country && selected?.region === region, children => { // CHANGE
                    for (const city of matches) { const buttonNode = button(city.name, () => choose(city), 'neutral'); buttonNode.setAttribute('aria-label', cityLabel(city)); buttonNode.setAttribute('aria-pressed', String(city.cityId === selected?.cityId)); children.append(buttonNode); } // CHANGE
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
        search.control.addEventListener('input', drawCities); picker.addEventListener('toggle', () => { if (picker.open) { if (!cities.length) void load(); if (!popup.contains(document.activeElement)) search.control.focus({ preventScroll: true }); } }); // CHANGE: a delayed disclosure event must not steal focus back from a keyboard-selected result.
        popup.addEventListener('keydown', event => { if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return; const controls = [...tree.querySelectorAll('button')].filter(node => !node.closest('details:not([open])')); if (!controls.length) return; event.preventDefault(); const index = controls.indexOf(document.activeElement); controls[(index + (event.key === 'ArrowDown' ? 1 : -1) + controls.length) % controls.length].focus(); }); // CHANGE
        root.queueMicrotask(() => { if (wrap.isConnected) void load(); }); // CHANGE: catalog readiness does not depend on a delayed native toggle event.
        return { wrap, control, value() { if (!selected) throw new Error('Choose a home city.'); return selected.cityId; }, // CHANGE
            setCities(rows, id) { cities = rows; selected = rows.find(city => String(city.cityId) === String(id)) || null; control.textContent = selected ? cityLabel(selected) : placeholder; drawCities(); }, // CHANGE
            installDismissal() { return installProjectPopovers(wrap); } // CHANGE: editor hosts need the same capture-phase dismissal as account forms.
        }; // CHANGE
    } // CHANGE
    /** Read the signed origin once per visit, independently of live garden listings. */
    async function renderReferenceCity(ui, state) { // CHANGE
        const cache = state.projectSnapshot, login = projectLoginKey(state.session), visit = state.projectVisit, revision = state.homeCityRevision || 0; // CHANGE
        if (!state.session) { state.referenceCity = null; state.referenceKey = 'signed-out'; return; } // CHANGE
        if (state.homeCityReadVisit === visit && state.homeCityReadLogin === login) return; // CHANGE
        state.homeCityReadVisit = visit; state.homeCityReadLogin = login; // CHANGE
        try { // CHANGE
            const reference = await root.trellisGardenLibrary.getReferenceCity(); if (cache !== state.projectSnapshot || login !== projectLoginKey(state.session)) return; // CHANGE
            state.referenceCity = reference.city; state.referenceKey = login; state.homeCityError = ''; drawProjects(ui, state); // CHANGE
        } catch (error) { if (cache === state.projectSnapshot && login === projectLoginKey(state.session) && revision === (state.homeCityRevision || 0)) { state.referenceKey = null; state.homeCityReadVisit = null; state.homeCityError = 'Home city unavailable: ' + error.message; showFeedback(state.projectsStatus, state.homeCityError, 'error'); } } // CHANGE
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
    function acceptRowRefresh(cache, key, row, response) { // NEW
        cache.rowRefresh ||= new Map(); const request = cache.refreshResults?.get(response), previous = cache.rowRefresh.get(key); // NEW
        if (!request || previous?.request?.sequence > request.sequence) return; // NEW: retained rows used by another source's reload are not a fresh response.
        cache.rowRefresh.set(key, { request, state: row.metadataError || row.source === 'local' && row.available === false ? 'last-known' : 'updated' }); // NEW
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
            indicator.dataset.projectRefreshState = status; indicator.querySelector('.trellis-project-refresh-label').textContent = { checking: 'Checking…', 'last-known': 'Last-known', updated: 'Updated' }[status]; // NEW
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
        for (const key of ['diagramId', 'path', 'name', 'description', 'source', 'classification', 'projectName', 'displayName', 'suffix', 'reason']) if (typeof value[key] === 'string') result[key] = value[key]; // NEW
        for (const key of ['available', 'shared', 'starterPending', 'localOnly', 'departing', 'canRename', 'canEditSuffix', 'joined', 'locationsComplete']) if (typeof value[key] === 'boolean') result[key] = value[key]; // NEW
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
        cache.accessRemoved ||= new Set(); // NEW
        if (!cache.accessRemoved.has(diagramId)) { // NEW
            cache.accessRemoved.add(diagramId); cache.revision = (cache.revision || 0) + 1; cache.rowVersions ||= new Map(); cache.rowVersions.set(diagramId, cache.revision); // NEW
        } // NEW
        cache.libraryProjects = cache.libraryProjects.filter(project => project.diagramId !== diagramId); cache.localProjects = cache.localProjects.filter(project => project.diagramId !== diagramId); // NEW
        cache.communities = cache.communities.map(community => ({ ...community, gardens: community.gardens.map(garden => garden.diagramId === diagramId ? { ...garden, joined: false, canAdminister: false } : garden) })); // NEW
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
        if (state.quickstartHighlight?.identityId && state.quickstartHighlight.identityId !== session?.identityId) state.quickstartHighlight = null; // NEW
        else if (state.quickstartHighlight && session?.identityId) state.quickstartHighlight.identityId = session.identityId; // NEW: initial asynchronous identity restoration retains the caller's request.
        state.editPrompt?.(); state.editPrompt = null; Object.values(state.tabCreationForms || {}).forEach(form => form?.remove()); Object.values(state.tabActionPanels || {}).forEach(panel => panel?.remove()); state.tabCreationForms = {}; state.tabActionPanels = {}; state.creationForm = null; state.actionPanel = null; state.communityDraft = null; state.communityGardenDrafts = new Map(); state.homeCityError = ''; state.referenceVersion++; // CHANGE: identity changes retire drafts and pending reference UI work.
        for (const load of Object.values(state.projectSnapshot.sectionLoads)) if (load.loading) { load.loading = false; load.attempted = load.updatedAt != null; load.task = null; } state.projectSnapshot.edits?.clear(); // CHANGE: obsolete generations may not publish; successful snapshots remain reusable.
        const key = session?.identityId || 'signed-out'; // CHANGE
        if (!state.projectSnapshots.has(key)) state.projectSnapshots.set(key, restoreProjectSnapshot(key)); // CHANGE
        state.projectSnapshotKey = key; state.projectSnapshot = state.projectSnapshots.get(key); state.projectSnapshot.reads.clear(); if (!state.referenceData) state.projectSnapshot.referenceTask = null; state.renderedRows = {}; state.projectRowNodes = new Map(); state.referenceKey = null; state.projectsVersion++; // CHANGE
        const navigation = libraryNavigation(state, session); state.projectTab = state.focus === 'create' || !session ? 'private' : navigation.active; state.view = 'active'; state.search = navigation.tabs[state.projectTab].query; if (state.searchControl) state.searchControl.value = state.search; // CHANGE
        state.projectSnapshot.rowRefresh?.clear(); // NEW: restored identities must not inherit a previous login generation's green indicators.
    } // CHANGE
    /** Header controls and static timestamps are independent of folds and row rendering. */ // CHANGE
    function installLoadHeader(ui, state, kind, title) { // CHANGE
        const status = element('span', '', 'trellis-projects-loading'), updated = element('time', '', 'trellis-projects-updated'), reload = button('Reload', () => refreshProjects(ui, state, { section: kind }), 'neutral'); // CHANGE
        status.setAttribute('aria-live', 'polite'); status.setAttribute('data-project-loading', kind); reload.setAttribute('aria-label', 'Reload ' + ({ communities: 'garden communities', shared: 'shared projects', private: 'private projects', requests: 'access requests', trash: 'Trash' })[kind]); // CHANGE
        for (const node of [status, updated, reload]) title.insertBefore(node, title.querySelector('.trellis-projects-toggle')); state.projectLoadHeaders[kind] = { title, status, updated, reload }; // CHANGE
    } // CHANGE
    function updateLoadHeaders(state) { // CHANGE
        for (const [kind, header] of Object.entries(state.projectLoadHeaders || {})) { // CHANGE
            const load = state.sectionLoads[kind] || {}, busy = !!load.loading || [...(state.projectSnapshot.edits?.values() || [])].some(edit => edit.section === kind); // CHANGE
            header.title.setAttribute('aria-busy', String(busy)); header.reload.disabled = busy; showFeedback(header.status, busy ? load.lastKnown ? 'Last-known list · Updating…' : 'Loading…' : load.error ? (load.lastKnown ? 'Last-known list · ' : '') + 'Reload failed: ' + load.error : load.lastKnown ? 'Last-known list' : '', !busy && load.error ? 'error' : undefined); header.status.classList.toggle('is-loading', busy); // CHANGE
            const date = load.updatedAt == null ? null : new Date(load.updatedAt), fullTime = date ? date.toLocaleString() : ''; header.updated.textContent = date ? 'Updated at ' + date.toLocaleTimeString() : ''; header.updated.setAttribute('aria-label', date ? 'Updated at ' + fullTime : 'Not loaded'); header.updated.setAttribute('aria-description', fullTime); header.updated.title = fullTime; if (date) header.updated.dateTime = date.toISOString(); else header.updated.removeAttribute('datetime'); // CHANGE
        } // CHANGE
        if (state.folderLabel) state.folderLabel.textContent = 'Local projects folder: ' + state.localFolder; // CHANGE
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
        const create = state.focus === 'create' && state.session ? state.creationButtons.find(control => control.dataset.quickstartProjectKind === 'private' && !control.disabled) : null; // NEW: New creates a garden rather than a community.
        if (state.focus === 'create' && state.session && !create) return; // NEW: wait for the creation controls to become ready.
        if (create?.closest('[hidden]')) state.setProjectView('private'); // NEW: make the requested creation control visible before focusing.
        const visible = [state.communitiesRows, state.sharedRows, state.privateRows].filter(Boolean).flatMap(rows => [...rows.querySelectorAll('button:not(:disabled)')]).find(control => !control.closest('[hidden]') && !control.closest('details:not([open])')); // NEW
        if (!visible && state.focus !== 'create' && Object.values(state.sectionLoads).some(load => load.loading)) return; panel.__focused = true; // CHANGE
        (create || visible || state.projectTabs[state.projectTab])?.focus({ preventScroll: true }); // CHANGE
    } // NEW
    /** Each visit refreshes once; pending reads and duplicate identity renders share the same work. */ // CHANGE
    async function refreshProjects(ui, state, options = {}) { // CHANGE
        if (!state.projectsRoot?.isConnected) return; // CHANGE
        if (options.section || options.only) { state.projectPreviews?.dispose(); state.projectPreviews = null; } // NEW: explicit reloads and mutations refresh saved previews, while view switches reuse them.
        const cache = state.projectSnapshot, login = projectLoginKey(state.session), identityId = state.session?.identityId; // CHANGE
        const valid = () => cache === state.projectSnapshot && login === projectLoginKey(state.session); // CHANGE
        const render = () => { if (!valid()) return; persistProjectSnapshot(state); if (state.projectsRoot?.isConnected) { drawProjects(ui, state); updateLoadHeaders(state); focusProjectRows(state); } }; // CHANGE
        if (options.only?.includes('local')) cache.reads.delete('local'); if (options.only?.includes('trash')) cache.reads.delete('trash'); // CHANGE: post-mutation reads cannot reuse observations from before that mutation.
        if (state.projectsRoot?.isConnected) { state.creationButtons.forEach(control => { control.disabled = !state.session; }); if (!options.reopen && (['shared', 'communities'].includes(options.section) || options.only?.includes('library')) && !cache.referenceData) cache.referenceTask = null; if (!state.referenceKey) renderReferenceCity(ui, state); } // CHANGE: a failed city read retries only with a relevant explicit reload.
        function read(key, action, source, scope = options) { // CHANGE: coalesced data reads also own one runtime freshness generation.
            if (!cache.reads.has(key)) { // CHANGE
                const started = root.performance.now(), request = source ? { source, options: scope, sequence: cache.refreshSequence = (cache.refreshSequence || 0) + 1, phase: 'pending' } : null; // NEW
                const task = Promise.resolve().then(action).then(result => { // NEW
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
            const load = cache.sectionLoads[kind] = { ...previous, visit, login, attempted: true, loading: true, error: '', lastKnown: ['communities', 'shared', 'private'].includes(kind) && (previous.updatedAt != null || previous.lastKnown === true) }, started = root.performance.now(), revision = cache.revision || 0; if (state.projectsRoot?.isConnected) updateLoadHeaders(state); // CHANGE
            const task = (async () => { // CHANGE
                try { // CHANGE
                    let result, local, communityProjects; // CHANGE
                    if (kind === 'shared' || kind === 'private') { // CHANGE
                        const localRead = kind === 'private' && (!options.only || options.only.includes('local')) ? read('local', async () => { await trash(); return root.trellisGardenLibrary.listLocal(); }, 'local') : null; // CHANGE: recover Trash before scanning standalone paths, including files with embedded garden identities.
                        const managedRead = options.only && !options.only.includes('library') ? Promise.resolve({ gardens: cache.libraryProjects }) : library(); if (kind === 'private') managedRead.then(value => { if (valid() && cache.sectionLoads[kind] === load && !value.errors?.length) { publishProjectRows(cache, value.gardens, options.reopen ? 'all' : kind, options.diagramId, revision, value); render(); } }, () => {}); // CHANGE: visit refreshes update cached community paths and availability without waiting for local recovery.
                        const [managed, standalone] = await Promise.allSettled([managedRead, localRead]); // CHANGE: a failed identity listing must not hide initial standalone browsing.
                        if (!valid() || cache.sectionLoads[kind] !== load) return; // CHANGE
                        if (standalone.status === 'fulfilled' && standalone.value && !standalone.value.errors?.length) { cache.localProjects = standalone.value.gardens; cache.localFolder = standalone.value.folder || ''; for (const garden of cache.localProjects) acceptRowRefresh(cache, projectRefreshKey(garden), garden, standalone.value); settleRowRefresh(cache, standalone.value); render(); } // CHANGE: a failed managed read must not suppress a successful standalone refresh.
                        if (managed.status === 'rejected') throw managed.reason; if (standalone.status === 'rejected') throw standalone.reason; result = managed.value; local = standalone.value; // CHANGE
                    } else if (kind === 'communities') { const reads = await Promise.all([identityId && root.trellisGardenCommunities ? read('communities', () => root.trellisGardenCommunities.list(), 'communities') : { communities: [] }, !options.reopen && identityId ? library() : null]); result = reads[0]; communityProjects = reads[1]; } // CHANGE: visit refreshes publish communities independently; explicit reloads resolve grouping transfers together.
                    else if (kind === 'requests') result = identityId && root.trellisGardenCommunities ? await root.trellisGardenCommunities.listRequests() : { requests: [] }; // CHANGE
                    else result = await trashTransfers(); // CHANGE
                    if (!valid() || cache.sectionLoads[kind] !== load) return; // CHANGE
                    if (result.errors?.length || local?.errors?.length || communityProjects?.errors?.length) throw new Error([...(result.errors || []), ...(local?.errors || []), ...(communityProjects?.errors || [])].join(' · ')); // CHANGE
                    if (kind === 'shared' || kind === 'private') { publishProjectRows(cache, result.gardens, options.reopen ? 'all' : kind, options.diagramId, revision, result); if (local) { cache.localProjects = local.gardens; cache.localFolder = local.folder || ''; const paths = new Set(local.gardens.map(garden => projectPathKey(garden.path))); cache.trashedProjects = cache.trashedProjects.filter(garden => garden.source !== 'local' || !paths.has(projectPathKey(garden.originalPath || garden.restorePath))); } } // CHANGE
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
                        cache.libraryProjects = cache.libraryProjects.filter(garden => !ids.has(garden.diagramId)); cache.localProjects = cache.localProjects.filter(garden => !ids.has(garden.diagramId) && !paths.has(projectPathKey(garden.path))); cache.communities = cache.communities.map(community => ({ ...community, gardens: community.gardens.filter(garden => !ids.has(garden.diagramId)) })).filter(community => community.gardens.length); // CHANGE
                        for (const response of result.restored) for (const garden of response.gardens) publishProjectRows(cache, [garden], 'trash', garden.diagramId, revision, response); // CHANGE
                        if (result.standalone) { const known = new Set(cache.localProjects.map(garden => projectPathKey(garden.path))), affected = new Set(result.removedLocal.map(garden => projectPathKey(garden.originalPath || garden.restorePath))), incoming = result.standalone.gardens.filter(garden => affected.has(projectPathKey(garden.path)) || !known.has(projectPathKey(garden.path))); cache.localProjects = [...cache.localProjects.filter(garden => !affected.has(projectPathKey(garden.path))), ...incoming]; for (const garden of incoming) acceptRowRefresh(cache, projectRefreshKey(garden), garden, result.standalone); } // CHANGE
                    } // CHANGE
                    load.updatedAt = Date.now(); load.lastKnown = false; // CHANGE
                } catch (error) { if (valid() && cache.sectionLoads[kind] === load) load.error = error.message; } // CHANGE
                finally { if (valid() && cache.sectionLoads[kind] === load) { load.loading = false; load.task = null; root.TrellisGardenHomeTiming?.({ phase: kind, milliseconds: root.performance.now() - started }); render(); } } // CHANGE
            })(); load.task = task; return task; // CHANGE
        } // CHANGE
        const targeted = options.diagramId && options.only?.includes('library'), sources = targeted ? options.only.filter(source => source !== 'library') : options.only; // CHANGE
        const sections = options.section ? [options.section] : sources ? [...new Set(sources.flatMap(source => ({ library: ['shared', 'private'], local: ['private'], trash: ['trash'], requests: ['requests'], accessible: ['communities'], discovery: ['communities'] })[source] || []))] : ['communities', 'shared', 'private', 'requests', 'trash']; // CHANGE
        await Promise.allSettled([...sections.map(load), ...(targeted ? [editProject()] : [])]); render(); // CHANGE
    } // CHANGE
    function distanceBand(distance) { return !Number.isFinite(distance) ? 4 : distance < 25 ? 0 : distance < 100 ? 1 : distance < 500 ? 2 : 3; } // CHANGE: retain the existing exported utility for compatibility.
    /** Render only changed sections, preserving row identity during unrelated source completions. */ // CHANGE
    /** Compose retained public rows without adding them to the accessible arrays or discovery results. */ // NEW
    function projectPresentation(state) { // NEW
        const notices = state.accessNotices.filter(n => !n.restored && !n.inactive), identityLosses = new Set(notices.filter(n => n.entityType === 'garden' && !n.deviceOnly).map(n => n.entityId)); // CHANGE
        const gardens = notices.filter(n => n.entityType === 'garden' && (!n.deviceOnly || !identityLosses.has(n.entityId))), ids = new Set(gardens.map(n => n.entityId)); // NEW: a later identity-wide attestation supersedes a provisional device-only display.
        const communities = state.communities.map(community => ({ ...community, gardens: community.gardens.filter(garden => !ids.has(garden.diagramId)) })); // NEW
        const projects = [...state.libraryProjects, ...state.localProjects].filter(project => !ids.has(project.diagramId)); // NEW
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
    function drawProjects(ui, state) { // CHANGE
        const panel = state.projectsRoot; if (!panel?.isConnected) return; // CHANGE
        updateProjectLayout(state); // NEW: identity changes restore that identity's own view preference.
        const started = root.performance.now(), scroller = state.projectsBody, scroll = scroller.scrollTop, focused = document.activeElement?.getAttribute('data-project-focus'); // CHANGE
        updateProjectSections(state); // CHANGE
        const expanded = new Set([...panel.querySelectorAll('details[data-project-details][open]')].map(node => node.getAttribute('data-project-details'))), knownPaths = new Set(state.libraryProjects.map(project => projectPathKey(project.path)).filter(Boolean)), knownIds = new Set(state.libraryProjects.map(project => project.diagramId).filter(Boolean)); // CHANGE
        const presentation = projectPresentation(state), communities = presentation.communities, allProjects = presentation.projects.filter(project => project.source !== 'local' || !knownPaths.has(projectPathKey(project.path)) && !(project.diagramId && knownIds.has(project.diagramId))); // CHANGE
        const assigned = new Set(communities.flatMap(community => community.gardens.map(garden => garden.diagramId))), unassigned = allProjects.filter(project => !assigned.has(project.diagramId)); // CHANGE
        const allShared = unassigned.filter(project => project.classification === 'shared' || project.shared), allPrivate = unassigned.filter(project => !(project.classification === 'shared' || project.shared)), saved = libraryNavigation(state); // CHANGE
        const counts = { communities: Math.max(communities.length, new Set(communities.flatMap(community => community.gardens.map(garden => garden.diagramId))).size), shared: allShared.length, private: allPrivate.length, trash: state.trashedProjects.length }; // CHANGE
        for (const [kind, entry] of Object.entries(saved.tabs)) if (counts[kind] <= 5) entry.query = ''; // CHANGE
        state.search = saved.tabs[state.projectTab].query; state.searchControl.value = state.search; state.searchField.hidden = counts[state.projectTab] <= 5; // CHANGE
        for (const [kind, section] of Object.entries(state.projectSections)) section.hidden = kind !== state.projectTab; // CHANGE
        if (state.projectTab !== 'trash' && saved.active !== state.projectTab) { saved.active = state.projectTab; try { root.localStorage.setItem('trellis.gardenProjects.tab.v1.' + (state.session?.identityId || 'signed-out'), state.projectTab); } catch (_) {} } // CHANGE
        const pending = outstandingRequests(state.communityRequests) + communities.reduce((count, community) => count + (community.admissions?.length || 0), 0); // CHANGE
        for (const [kind, tab] of Object.entries(state.projectTabs)) { const selected = kind === state.projectTab; tab.setAttribute('aria-selected', String(selected)); tab.tabIndex = selected ? 0 : -1; root.Trellis?.ui?.applyButtonStyle?.(tab, 'open', { active: selected }); tab.textContent = tab.dataset.label + (kind === 'communities' && pending ? ' (' + pending + ' pending)' : ''); } // CHANGE
        function changed(kind, value) { // CHANGE
            const token = JSON.stringify([saved.tabs[kind]?.query || '', projectLoginKey(state.session), state.referenceCity, value]); // CHANGE
            if (state.renderedRows[kind] === token) return false; state.renderedRows[kind] = token; return true; // CHANGE
        } // CHANGE
        function matches(project, query) { return [project.name, project.description, cityLabel(projectCity(project))].filter(Boolean).join(' ').toLowerCase().includes(query); } // CHANGE
        for (const [kind, projects] of [['shared', allShared], ['private', allPrivate]]) if (changed(kind, projects)) { // CHANGE
            const query = saved.tabs[kind].query.toLowerCase(), visible = projects.filter(project => matches(project, query)), host = state[kind + 'Rows']; host.replaceChildren(); // CHANGE
            appendCityGroups(state, host, visible, projectCity, project => projectRow(ui, state, project)); // CHANGE
            if (!visible.length) host.append(element('p', query ? 'No matching ' + kind + ' gardens. Clear search to see all gardens.' : state.sectionLoads[kind]?.loading ? 'Loading ' + kind + ' gardens…' : kind === 'shared' && !state.session ? 'Log in to see shared gardens.' : 'No ' + kind + ' gardens yet. Create a garden to get started.', 'trellis-home-muted')); // CHANGE
            sectionCount(state, kind, visible.length, projects.length, 'projects', kind === 'shared' || visible.some(project => project.accessNotice) ? visible : undefined); // CHANGE
        } // CHANGE
        if (changed('trash', state.trashedProjects)) { // CHANGE
            const query = saved.tabs.trash.query.toLowerCase(); state.trashRows.replaceChildren(); // CHANGE
            for (const project of state.trashedProjects.filter(project => project.name.toLowerCase().includes(query))) state.trashRows.append(trashRow(ui, state, project)); // CHANGE
            if (!state.trashRows.children.length) state.trashRows.append(element('p', query ? 'No matching projects in Trash.' : state.sectionLoads.trash?.loading ? 'Loading Trash…' : 'Trash is empty.', 'trellis-home-muted')); // CHANGE
        } // CHANGE
        if (state.communitiesRows && changed('communities', [communities, allProjects.filter(project => assigned.has(project.diagramId)), state.communityRequests])) { // CHANGE
            state.communitiesRows.replaceChildren(); const activeSearch = state.search; state.search = saved.tabs.communities.query; updateProjectSections(state); drawCommunityGroups(ui, state, allProjects, communities); state.search = activeSearch; updateProjectSections(state); // CHANGE
        } // CHANGE
        if (state.communityRequestRows) drawCommunityRequests(ui, state, state.communityRequestRows, state.communityRequests.filter(request => !communities.some(community => community.id === request.communityId))); // CHANGE
        for (const node of panel.querySelectorAll('details[data-project-details]:not(.trellis-project-group)')) node.open = expanded.has(node.getAttribute('data-project-details')); // CHANGE
        if (focused) ([...panel.querySelectorAll('[data-project-focus]')].find(node => node.getAttribute('data-project-focus') === focused && !node.closest('[hidden]') && !(node.parentElement?.closest('details:not([open])') && node.tagName !== 'SUMMARY')) || state.projectTabs[state.projectTab])?.focus({ preventScroll: true }); // CHANGE
        scroller.scrollTop = scroll; applyProjectHighlight(state); updateRowRefreshIndicators(state); // CHANGE
        observeProjectPreviews(ui, state); // NEW: snapshot rendering never waits for preview reads.
        root.TrellisGardenHomeTiming?.({ phase: 'render', milliseconds: root.performance.now() - started }); // CHANGE
    } // CHANGE

    /** Forms remain outside refreshed rows so synchronization cannot erase typing. */ // NEW
    /** Own creation feedback across the first garden's dialog handoff, without canceling saved work. */ // NEW
    function communityCreationProgress(ui, state, panel, form, status, valid) { // NEW
        const spinner = element('span', '', 'trellis-projects-loading'), row = element('div', null, 'trellis-home-row'), slow = element('p', '', 'trellis-home-muted'); // NEW
        spinner.setAttribute('aria-hidden', 'true'); spinner.hidden = true; status.before(row); row.append(spinner, status); row.after(slow); slow.hidden = true; slow.setAttribute('aria-live', 'polite'); // NEW
        let timer, controls = null; // NEW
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
            begin() { controls = new Map([...form.querySelectorAll('input,select,textarea,button')].map(control => [control, control.disabled])); for (const control of controls.keys()) control.disabled = true; start(); }, // NEW
            /** Reattach this submitted form only after its own starter setup replaced the library. */ // NEW
            resume() { // NEW
                if (!valid() || state.actionPanel?.isConnected && state.actionPanel !== panel) return false; // NEW
                if (!state.projectsRoot?.isConnected) showProjects(ui); // NEW
                state.setProjectView('communities'); state.projectSections.communities.insertBefore(panel, state.communitiesRows); state.actionPanel = panel; state.tabActionPanels.communities = panel; start(); panel.querySelector('h3')?.focus(); return true; // NEW
            }, // NEW
            finish() { stop(); observer.disconnect(); }, // NEW
            restore() { for (const [control, disabled] of controls || []) control.disabled = disabled; controls = null; }, // NEW
            success: result => result?.status === 'waiting' || result?.status === 'queued' ? 'Waiting for your garden’s coordinating device to finish linking it.' : 'Community created.' // NEW
        }; // NEW
    } // NEW
    function communityForm(ui, state, title, fields, submitLabel, action, variant = 'add', reloadSection = 'communities', presentation = {}) { // CHANGE: creation opts into feedback without changing other community actions.
        const cache = state.projectSnapshot, login = projectLoginKey(state.session), valid = () => cache === state.projectSnapshot && login === projectLoginKey(state.session); // CHANGE
        const { panel, close } = projectActionPanel(state, title), form = element('form', null, 'trellis-home-form'), status = element('p', '', 'trellis-home-muted'), submit = button(submitLabel, null, variant); // CHANGE
        status.setAttribute('aria-live', 'polite'); status.setAttribute('data-trellis-quickstart', 'community-status'); submit.type = 'submit'; form.append(...fields, status, submit, button('Cancel', close, 'close')); panel.append(form); // CHANGE
        const progress = presentation.creation ? communityCreationProgress(ui, state, panel, form, status, valid) : null; // CHANGE // NEW
        root.TrellisQuickstartCatalog?.bindSurface(panel, 'community'); // NEW
        form.addEventListener('submit', async event => { // CHANGE
            event.preventDefault(); if (submit.disabled || !valid() || !panel.isConnected) return; // CHANGE
            progress?.begin(); submit.disabled = true; // CHANGE
            const started = progress ? root.performance.now() : null; let outcome = 'failed', displayed = false; // NEW: measure submission through the immediate list refresh.
            try { // CHANGE
                const result = await action(progress); // CHANGE
                outcome = result?.status || 'completed'; // CHANGE
                if (outcome === 'interrupted') { progress?.restore(); return; } // CHANGE: canceling setup keeps the admission draft available. // NEW
                if (progress) { try { root.TrellisGardenHomeTiming?.({ phase: 'community-create:response', milliseconds: root.performance.now() - started, outcome }); } catch (_) {} } // NEW
                if (!valid() || progress && !progress.visible()) return; // CHANGE
                progress?.finish(); close(); // CHANGE
                state.communityNotice = result?.status === 'interrupted' ? '' : progress ? (presentation.success ? presentation.success(result) : progress.success(result)) : result?.status === 'waiting' || result?.status === 'queued' ? result.reason || 'Queued. Waiting for peers to connect.' : result?.status === 'pending' ? 'Garden admission is waiting for community approval.' : ''; // CHANGE
                if (progress) showFeedback(state.projectsStatus, state.communityNotice); // NEW: the outcome does not wait for the list refresh.
                await refreshProjects(ui, state, { section: reloadSection }); // CHANGE
                displayed = valid() && !!state.projectsRoot?.isConnected; // NEW
            } catch (error) { // CHANGE
                if (valid() && (!progress || progress.visible())) { showFeedback(status, error.message, 'error'); if (progress) progress.restore(); else submit.disabled = false; presentation.onFailure?.(); } // CHANGE
            } finally { // CHANGE
                progress?.finish(); // CHANGE
                if (progress) { try { root.TrellisGardenHomeTiming?.({ phase: 'community-create:total', milliseconds: root.performance.now() - started, outcome, displayed }); } catch (_) {} } // NEW: diagnostic failures cannot change the creation result.
            } // CHANGE
        }); // CHANGE
        applyProjectHighlight(state); // NEW: disable submission while its explicit current-project choice is unavailable.
        form.querySelector('input,select,textarea')?.focus(); return form; // NEW
    } // NEW
    function descriptionField(label, value = '') { const field = input(label); field.control.value = value; field.control.maxLength = 1000; return field; } // NEW
    function roleField(value = 'gardener') { const select = element('select'); select.setAttribute('aria-label', 'Access role'); for (const role of ['visitor', 'gardener', 'coordinator']) { const option = element('option', role[0].toUpperCase() + role.slice(1)); option.value = role; select.append(option); } select.value = value; return select; } // NEW
    function gardenSelector(state, omit = new Set()) { // NEW
        const select = element('select'); select.setAttribute('aria-label', 'Garden project'); // NEW
        for (const project of state.libraryProjects.filter(p => p.available && p.canRename && !omit.has(p.diagramId))) { const option = element('option', project.name); option.value = project.diagramId; select.append(option); } // NEW
        return select; // NEW
    } // NEW
    /** A guide never silently substitutes a new garden for its still-loading current project. */ // NEW
    function preselectQuickstartProject(state, select) {
        const diagramId = state.quickstartHighlight?.diagramId;
        if (!diagramId) return;
        if (![...select.options].some(option => option.value === diagramId)) { const option = element('option', 'Current project — waiting for project access'); option.value = diagramId; option.disabled = true; option.dataset.quickstartPending = ''; select.append(option); }
        select.value = diagramId; select.dataset.quickstartProject = diagramId;
    }
    /** Catalog geography is descriptive; membership still follows the existing admission approval. */ // NEW
    function communityLocationField(state, current = null) { // NEW
        const wrap = element('label', 'Home city'), control = element('select'), message = element('span', '', 'trellis-home-muted'); // NEW
        control.required = true; control.setAttribute('aria-label', 'Home city'); wrap.append(control, message); // NEW
        const empty = element('option', 'Choose a home city'); empty.value = ''; control.append(empty); // NEW
        if (current) { const option = element('option', root.TrellisProjectLocation.homeLabel(current)); option.value = JSON.stringify(current); control.append(option); control.value = option.value; } // NEW
        const login = projectLoginKey(state.session); // NEW
        Promise.resolve(state.referenceData?.[0] || root.trellisGardenLibrary.cities()).then(result => { // NEW
            if (login !== projectLoginKey(state.session)) return; const selected = control.value, seen = new Set(); // NEW
            const add = location => { const value = JSON.stringify(location); if (seen.has(value)) return; seen.add(value); const option = element('option', root.TrellisProjectLocation.homeLabel(location)); option.value = value; control.append(option); }; // NEW
            control.replaceChildren(empty); // NEW
            for (const city of [...result.cities].sort((a, b) => [a.country, a.region, a.name].join().localeCompare([b.country, b.region, b.name].join()))) { // NEW
                if (!city.country) continue; // NEW
                add({ kind: 'city', cityId: String(city.cityId), name: city.name, region: city.region || '', country: city.country }); // NEW
            } // NEW
            if (current) add(current); control.value = selected; message.textContent = ''; // NEW
        }).catch(error => { message.textContent = 'Location catalog unavailable: ' + error.message; }); // NEW
        return { wrap, control, value: () => root.TrellisProjectLocation.homeLocation(control.value ? JSON.parse(control.value) : null) }; // NEW
    } // NEW

    function showCommunityCreation(ui, state) { // NEW
        const name = input('Community name'), description = descriptionField('Community description'), gardenDescription = descriptionField('Garden description'), assigned = new Set((state.communities || []).flatMap(c => c.gardens.map(g => g.diagramId))), garden = gardenSelector(state, assigned), fresh = element('option', 'Create a new first garden'), newName = input('New garden name'); // NEW
        preselectQuickstartProject(state, garden); // NEW
        const quickstartToken = ui.editor?.graph?.__trellisQuickstart?.capture(); // NEW
        const draft = state.communityDraft || {}, home = communityLocationField(state, state.communityDraft?.homeLocation); // CHANGE
        name.control.value = draft.name || ''; description.control.value = draft.description || ''; gardenDescription.control.value = draft.gardenDescription || ''; newName.control.value = draft.newGardenName || ''; // CHANGE: retain submitted values when restoring a creation draft.
        name.control.required = true; name.control.maxLength = 120; fresh.value = '__new'; garden.append(fresh); newName.wrap.hidden = garden.value !== '__new'; garden.addEventListener('change', () => { newName.wrap.hidden = garden.value !== '__new'; }); // NEW
        if (draft.created || draft.request) { garden.value = '__new'; newName.wrap.hidden = false; } // CHANGE: resume the exact retained first garden or its pending creation request.
        for (const [key, control] of Object.entries({ name: name.control, description: description.control, garden, newName: newName.control, gardenDescription: gardenDescription.control })) control.setAttribute('data-trellis-quickstart', 'community-' + key); // NEW
        const form = communityForm(ui, state, 'Create Garden Community', [name.wrap, description.wrap, home.wrap, garden, newName.wrap, gardenDescription.wrap], 'Create community', async progress => { // CHANGE
            Object.assign(draft, { homeLocation: home.value(), name: name.control.value, description: description.control.value, gardenDescription: gardenDescription.control.value, newGardenName: newName.control.value }); state.communityDraft = draft; // NEW
            const submitted = { ...draft }; // NEW: async setup cannot change this submission's values.
            let diagramId = garden.value; // NEW
            if (diagramId === '__new') { // NEW
                if (!submitted.newGardenName.trim()) throw new Error('Enter a name for the first garden.'); // CHANGE
                if (state.creating) throw new Error(EDITOR_BUSY); state.creating = true; // NEW
                try { if (!await createStarterProject(ui, draft, { name: submitted.newGardenName.trim(), shared: false, initialCityId: submitted.homeLocation.cityId, isActive: () => garden.isConnected })) return { status: 'interrupted' }; } catch (error) { progress.resume(); throw error; } finally { state.creating = false; } // CHANGE
                if (!progress.resume()) return { status: 'interrupted' }; // NEW: restore visible feedback after required Garden Settings.
                diagramId = draft.created.entry.diagramId; // CHANGE
            } // NEW
            const result = await root.trellisGardenCommunities.create({ name: submitted.name, description: submitted.description, gardenDescription: submitted.gardenDescription, homeLocation: submitted.homeLocation, diagramId }); // CHANGE: capture the current form's location alongside its other values.
            if (progress.valid()) { // NEW: a late result cannot clear another identity's draft or guide state.
                if (diagramId === quickstartToken?.diagramId) ui.editor?.graph?.__trellisQuickstart?.record('community', quickstartToken); // CHANGE
                if (state.communityDraft === draft) state.communityDraft = null; // CHANGE
            } // NEW
            return result; // CHANGE
        }, 'add', 'communities', { creation: true }); // CHANGE
        form.dataset.quickstartForm = 'community-create'; // NEW
        form.querySelector('button[type="submit"]').setAttribute('data-trellis-quickstart', 'community-submit'); // NEW
    } // NEW
    function requestCommunityGarden(ui, state, community, garden) { // NEW
        const role = roleField(), note = descriptionField('Optional note'), cache = state.projectSnapshot, login = projectLoginKey(state.session); note.control.maxLength = 4000; // CHANGE // NEW
        communityForm(ui, state, 'Request access to ' + garden.name, [element('p', garden.description), role, note.wrap], 'Send request', async () => { const projectProfile = root.TrellisProfileUI ? await root.TrellisProfileUI.review(ui) : undefined; if (projectProfile === null) return { status: 'interrupted' }; const result = await root.trellisGardenCommunities.requestAccess({ ...(projectProfile === undefined ? {} : { projectProfile }), communityId: community.id, diagramId: garden.diagramId, preset: role.value, note: note.control.value, ...(garden.accessNotice ? { lossId: garden.accessNotice.lossId } : {}) }); if (garden.accessNotice && cache === state.projectSnapshot && login === projectLoginKey(state.session)) { mergeAccessNotices(cache, [{ ...garden.accessNotice, request: { id: result.id, status: result.status }, canRequest: false }]); persistProjectSnapshot(state); drawProjects(ui, state); } return result; }, 'add', 'requests'); // CHANGE
    } // NEW
    function manageCommunity(ui, state, community) { // NEW
        const name = input('Community name'), description = descriptionField('Community description', community.description); name.control.value = community.name; name.control.required = true; name.control.maxLength = 120; // NEW
        const home = communityLocationField(state, community.homeLocation); // NEW
        const identities = element('fieldset'); identities.append(element('legend', 'Community administrators')); // NEW
        for (const identityId of community.memberIds || []) { const label = element('label'), control = element('input'); control.type = 'checkbox'; control.value = identityId; control.checked = community.administrators.includes(identityId); label.append(control, document.createTextNode(identityId === state.session.identityId ? 'You' : identityId)); identities.append(label); } // NEW
        const form = communityForm(ui, state, 'Manage ' + community.name, [name.wrap, description.wrap, home.wrap, identities], 'Save community', async () => { await root.trellisGardenCommunities.update({ communityId: community.id, name: name.control.value, description: description.control.value, homeLocation: home.value() }); await root.trellisGardenCommunities.setAdministrators({ communityId: community.id, identityIds: [...identities.querySelectorAll('input:checked')].map(c => c.value) }); }); // NEW
        root.TrellisQuickstartCatalog?.bindSurface(form.closest('[data-quickstart-section]') || form, 'manage-community', { communityId: community.id }); // NEW
        root.TrellisQuickstartCatalog?.bindControls({ 'community-details': [name.control, description.control], 'community-admins': Array.from(identities.querySelectorAll('input')) }); // NEW: semantic guide targets retain native behavior.
    } // NEW
    /** Starter setup and admission retain separate success states so retries reuse the created project. */
    function addCommunityGarden(ui, state, community) { // CHANGE
        state.communityGardenDrafts ||= new Map(); const draft = state.communityGardenDrafts.get(community.id) || {}; state.communityGardenDrafts.set(community.id, draft); // CHANGE
        const assigned = new Set((state.communities || []).flatMap(group => group.gardens.map(garden => garden.diagramId))), garden = gardenSelector(state, assigned), description = descriptionField('Garden description', draft.description || ''), name = input('New garden name'), fresh = element('option', 'Create a new garden…'); // CHANGE
        fresh.value = '__new'; garden.append(fresh); preselectQuickstartProject(state, garden); // CHANGE
        if (draft.garden && [...garden.options].some(option => option.value === draft.garden)) garden.value = draft.garden; // CHANGE
        if (draft.created || draft.request) garden.value = '__new'; name.control.value = draft.name || ''; garden.disabled = !!draft.created; name.control.readOnly = !!draft.created; name.wrap.hidden = garden.value !== '__new'; // CHANGE
        garden.addEventListener('change', () => { name.wrap.hidden = garden.value !== '__new'; draft.garden = garden.value; }); // CHANGE
        const quickstartToken = ui.editor?.graph?.__trellisQuickstart?.capture(); garden.setAttribute('data-trellis-quickstart', 'community-garden'); description.control.setAttribute('data-trellis-quickstart', 'community-gardenDescription'); // CHANGE
        const form = communityForm(ui, state, 'Add garden to ' + community.name, [garden, name.wrap, description.wrap], 'Request admission', async progress => { // CHANGE
            Object.assign(draft, { garden: garden.value, name: draft.created ? draft.name : name.control.value.trim(), description: description.control.value }); // CHANGE
            let diagramId = draft.created?.entry.diagramId || garden.value; // CHANGE
            if (garden.value === '__new' && !draft.setupComplete) { // CHANGE
                if (!draft.name) throw new Error('Enter a name for the new garden.'); // CHANGE
                if (state.creating) throw new Error(EDITOR_BUSY); state.creating = true; // CHANGE
                try { if (!await createStarterProject(ui, draft, { name: draft.name, shared: false, initialCityId: community.homeLocation?.cityId, isActive: () => garden.isConnected })) { progress.resume(); return { status: 'interrupted' }; } } // CHANGE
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
            for (const identityId of community.memberIds || []) { const label = element('label'), control = element('input'); control.type = 'checkbox'; control.value = identityId; control.checked = community.administrators.includes(identityId); label.append(control, document.createTextNode(identityId === state.session.identityId ? 'You' : identityId)); identities.append(label); } // CHANGE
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

    function drawCommunityGroups(ui, state, projects, communities = state.communities) { // CHANGE
        const search = state.search.toLowerCase(), visibleGardens = [], cards = []; let shown = 0; // CHANGE // NEW
        for (const community of communities || []) { // CHANGE
            const matchesCommunity = (community.name + ' ' + community.description + ' ' + (community.homeLocation ? root.TrellisProjectLocation.homeLabel(community.homeLocation) : '')).toLowerCase().includes(search); // CHANGE
            const gardens = community.gardens.map(g => ({ ...g, project: projects.find(p => p.diagramId === g.diagramId) })).filter(g => (matchesCommunity || (g.name + ' ' + g.description + ' ' + (g.project?.name || '')).toLowerCase().includes(search)) ); // CHANGE // NEW
            if (!gardens.length && search && !matchesCommunity) continue; shown++; visibleGardens.push(...gardens); // NEW
            const group = foldedGroup(state, 'community:' + community.id, community.name); group.classList.add('trellis-community-card'); group.dataset.trellisSurface = 'section'; group.querySelector('summary').dataset.trellisSurface = 'header'; // CHANGE
            const requests = state.communityRequests.filter(request => request.communityId === community.id), pending = outstandingRequests(requests) + (community.admissions?.length || 0); if (pending) group.querySelector('summary').append(element('span', pending + ' pending', 'trellis-community-pending')); // CHANGE // CHANGE
            group.querySelector('summary').append(community.accessNotice ? accessRemovedIndicator() : rowRefreshIndicator('community:' + community.id), document.createTextNode(' · ' + entityCount(gardens.length, community.gardens.length, 'projects') + ' · ' + communityPeopleText(gardens) + removedCount(gardens))); // CHANGE
            if (community.homeLocation) group.append(element('p', 'Home: ' + root.TrellisProjectLocation.homeLabel(community.homeLocation), 'trellis-home-muted')); // NEW
            if (community.description) group.append(element('p', community.description)); // NEW
            if (community.administrators?.length) group.append(element('p', 'Community administrators: ' + community.administrators.map(id => id === state.session?.identityId ? 'You' : id).join(', '), 'trellis-home-muted')); // NEW
            if (community.automaticSuccessor) group.append(element('p', 'An administrator was selected automatically because no previous administrator remains eligible.', 'trellis-home-muted')); // NEW
            if (community.accessNotice) group.append(element('span', 'New invitation required', 'trellis-home-muted'), removeAccessNoticeButton(ui, state, community.accessNotice)); // NEW
            else { const addGarden = button('Add garden', () => addCommunityGarden(ui, state, community), 'add'); addGarden.dataset.quickstartCommunityAdd = ''; group.append(addGarden); } // CHANGE
            group.addEventListener('toggle', () => applyProjectHighlight(state)); // CHANGE
            if (community.canAdminister) group.append(button('Manage community', () => manageCommunity(ui, state, community), 'neutral')); // CHANGE
            if (community.canAdminister) group.append(button('Review community changes', () => showDirectoryReviews(ui, state, community), 'neutral')); // CHANGE
            if (!community.accessNotice && root.TrellisSyncContract?.capabilities.backup) group.append(button('Community backups', async () => { const result = await root.trellisGardenCommunities.listBackups({ communityId: community.id }), rows = element('div'); for (const backup of result.backups) { const row = element('div', backup.name + (backup.enabled ? ' · backup enabled' : ' · awaiting consent')); if (backup.canDecide) row.append(button(backup.enabled ? 'Withdraw backup consent' : 'Accept backup', () => communityForm(ui, state, backup.enabled ? 'Withdraw backup consent' : 'Accept community backup', [element('p', backup.enabled ? 'Coordination will hand off when another eligible device is available. Existing copies are retained.' : 'This computer will receive the complete project and may coordinate it in the background. This grants no personal editing permissions.')], backup.enabled ? 'Withdraw consent' : 'Accept backup', () => root.trellisGardenCommunities.decideBackup({ communityId: community.id, shareId: backup.shareId, enabled: !backup.enabled })), 'neutral')); rows.append(row); } communityForm(ui, state, 'Community backups', [rows], 'Close', async () => {}); }, 'neutral')); // CHANGE
            const admissions = element('section', null, 'trellis-community-inset'); admissions.dataset.trellisSurface = 'inset'; admissions.append(element('h4', 'Pending admissions (' + (community.admissions?.length || 0) + ')')); // CHANGE
            for (const admission of community.admissions || []) { // NEW
                const row = element('div', 'Garden admission: ' + admission.name); // NEW
                for (const approved of [true, false]) row.append(button(approved ? 'Admit garden' : 'Decline garden', () => communityForm(ui, state, approved ? 'Admit garden' : 'Decline garden', [element('p', admission.name + ' — ' + (admission.description || ''))], approved ? 'Admit' : 'Decline', () => root.trellisGardenCommunities.decideAdmission({ communityId: community.id, admissionId: admission.id, approved }), approved ? 'add' : 'danger'), approved ? 'add' : 'danger')); admissions.append(row); // CHANGE
            } // NEW
            if (community.admissions?.length) group.append(admissions); // CHANGE
            if (requests.length) { const host = element('section', null, 'trellis-community-inset'); host.dataset.trellisSurface = 'inset'; host.append(element('h4', 'Access requests (' + requests.length + ')')); const rows = element('div'); host.append(rows); drawCommunityRequests(ui, state, rows, requests); group.append(host); } // CHANGE
            for (const joined of [true, false]) { // CHANGE
                const members = gardens.filter(g => g.joined === joined), total = community.gardens.filter(g => g.joined === joined).length; // CHANGE
                if (!members.length && search) continue; // CHANGE
                const membershipGroup = foldedGroup(state, 'community:' + community.id + (joined ? ':joined' : ':not-joined'), (joined ? 'Joined gardens' : 'Not joined gardens') + ' · ' + entityCount(members.length, total, 'projects') + ' · ' + peopleText(members.map(g => g.project || g), true, joined && members.length > 0) + removedCount(members), joined); // CHANGE
                membershipGroup.classList.add('trellis-community-inset'); membershipGroup.dataset.trellisSurface = 'inset'; membershipGroup.querySelector('summary').dataset.trellisSurface = 'header'; const gardenRows = new Map(); // CHANGE
                for (const garden of members) { // NEW
                    if (garden.accessNotice) { gardenRows.set(garden.diagramId, projectRow(ui, state, garden)); continue; } // NEW
                    const nodeKey = 'community:' + community.id + ':' + garden.diagramId, token = JSON.stringify([garden, community.canAdminister, state.communityRequests.filter(request => request.diagramId === garden.diagramId)]), cached = state.projectRowNodes.get(nodeKey); if (cached?.token === token) { gardenRows.set(garden.diagramId, cached.row); continue; } // CHANGE: unrelated community updates preserve garden controls.
                    const project = projects.find(p => p.diagramId === garden.diagramId), row = garden.joined && project ? projectRow(ui, state, project, token) : element('div', null, 'trellis-project-row'); // CHANGE
                    if (!garden.joined || !project) { row.append(element('strong', garden.name), rowRefreshIndicator(garden.joined ? projectRefreshKey(garden) : 'discovery:' + community.id + ':' + garden.diagramId), element('span', peopleText([garden], false, garden.joined) + (Number.isFinite(garden.distanceKm) ? ' · ' + Math.round(garden.distanceKm) + ' km' : ''), 'trellis-home-muted')); decorateProjectRow(row, garden, false); } // CHANGE: discovery cards retain request-only controls and never read the garden.
                    if (garden.description) row.append(element('p', garden.description)); // NEW
                    if (!garden.joined) { const request = (state.communityRequests || []).find(r => r.diagramId === garden.diagramId && r.requesterIdentityId === state.session?.identityId && ['queued', 'waiting', 'pending'].includes(r.status)); if (request) row.append(element('span', 'Access request ' + request.status, 'trellis-home-muted')); else row.append(button('Request access', () => requestCommunityGarden(ui, state, community, garden), 'add')); } // CHANGE: a completed earlier request does not prevent requesting fresh access after revocation.
                    if (garden.canAdminister) row.append(button('Edit description', () => { const field = descriptionField('Garden description', garden.description); communityForm(ui, state, 'Edit garden description', [field.wrap], 'Save description', () => root.trellisGardenCommunities.describeGarden({ communityId: community.id, diagramId: garden.diagramId, description: field.control.value })); }, 'neutral')); // CHANGE
                    if (garden.canAdminister && root.TrellisSyncContract?.capabilities.backup) row.append(element('span', 'Community backup is automatic. Exchange becomes available when the backup is ready.')); // CHANGE
                    if (garden.canAdminister || community.canAdminister) row.append(button('Detach garden', () => communityForm(ui, state, 'Detach garden', [element('p', 'Remove ' + garden.name + ' from this community? Existing garden access is preserved.')], 'Detach garden', () => root.trellisGardenCommunities.detachGarden({ communityId: community.id, diagramId: garden.diagramId }), 'danger'), 'danger')); // CHANGE
                    for (const action of row.querySelectorAll('button')) if (!action.hasAttribute('data-project-focus')) action.setAttribute('data-project-focus', 'community:' + community.id + ':' + garden.diagramId + ':' + action.textContent); // NEW
                    groupSecondaryActions(row, garden.name, [...row.querySelectorAll(':scope > button')].filter(control => !['Request access', 'Open', 'Download & open'].includes(control.textContent))); // CHANGE
                    state.projectRowNodes.set(nodeKey, { token, row }); gardenRows.set(garden.diagramId, row); // CHANGE
                } // NEW
                appendCityGroups(state, membershipGroup, members, projectCity, garden => gardenRows.get(garden.diagramId)); // CHANGE
                if (!members.length) membershipGroup.append(element('p', joined ? 'No joined gardens.' : 'No gardens available to join.', 'trellis-home-muted')); // CHANGE
                group.append(membershipGroup); // CHANGE
            } // CHANGE
            group.querySelector('summary').setAttribute('data-project-focus', 'community:' + community.id); // NEW
            for (const action of group.querySelectorAll(':scope > button')) action.setAttribute('data-project-focus', 'community:' + community.id + ':' + action.textContent); // NEW
            const secondary = groupSecondaryActions(group, community.name, [...group.querySelectorAll(':scope > button')].filter(control => !['Add garden', 'Remove from library'].includes(control.textContent))), addGarden = group.querySelector('[data-quickstart-community-add]'); // CHANGE
            if (secondary && addGarden) { const toolbar = element('div', null, 'trellis-home-row trellis-community-toolbar'); addGarden.before(toolbar); toolbar.append(addGarden, secondary); } // CHANGE
            cards.push({ ...community, node: group }); // NEW
        } // NEW
        appendCityGroups(state, state.communitiesRows, cards, community => community.homeCity || community.homeLocation, community => community.node); // CHANGE
        sectionCount(state, 'communities', shown, (communities || []).length, 'communities', visibleGardens); // CHANGE
        const removedCommunities = [...state.communitiesRows.querySelectorAll('.trellis-community-card')].filter(group => group.querySelector(':scope > summary [data-project-refresh-state="access-removed"]')).length; if (removedCommunities) state.projectSectionCounts.communities.textContent += ' · ' + removedCommunities + ' community access removed'; // NEW
        if (!shown) state.communitiesRows.append(element('p', state.session ? search ? 'No matching garden communities. Clear search to see all communities.' : state.sectionLoads.communities?.loading ? 'Loading garden communities…' : 'No garden communities yet. Create a community to get started.' : 'Log in to see garden communities.', 'trellis-home-muted')); // CHANGE
    } // NEW
    function drawCommunityRequests(ui, state, host, requests) { // CHANGE
        if (!host) return; if (host === state.communityRequestRows) host.parentNode.hidden = state.projectTab !== 'communities' || !requests.length; host.replaceChildren(); // CHANGE
        for (const request of requests) { // NEW
            const nodeKey = 'request:' + request.id, token = JSON.stringify(request), cached = state.projectRowNodes.get(nodeKey); if (cached?.token === token) { host.append(cached.row); continue; } // CHANGE: preserve unchanged request rows within a reloaded section.
            const row = element('div', null, 'trellis-project-row'); row.append(element('strong', request.gardenName), element('p', request.requesterName + ' — ' + request.status), element('p', request.note || 'No note.')); if (request.decisionNote) row.append(element('p', request.decisionNote)); // NEW
            if (request.canDecide) row.append(button('Review request', () => { // NEW
                const role = roleField(request.preset), note = descriptionField('Optional response'), scopes = element('fieldset'); scopes.append(element('legend', 'Editing scopes')); // NEW
                for (const scope of request.scopes) { const label = element('label'), control = element('input'); control.type = 'checkbox'; control.dataset.scopeId = scope.id; control.dataset.pageId = scope.pageId; label.append(control, document.createTextNode(scope.label)); scopes.append(label); } // NEW
                const form = communityForm(ui, state, 'Review access request', [element('p', request.requesterName + ': ' + request.note), role, scopes, note.wrap], 'Approve access', () => root.trellisGardenCommunities.decideAccess({ requestId: request.id, approved: true, preset: role.value, scopes: [...scopes.querySelectorAll('input:checked')].map(c => ({ id: c.dataset.scopeId, pageId: c.dataset.pageId })), note: note.control.value }), 'add', 'requests'); // CHANGE
                form.append(button('Deny access', async event => { event.currentTarget.disabled = true; try { await root.trellisGardenCommunities.decideAccess({ requestId: request.id, approved: false, note: note.control.value }); state.actionPanel?.remove(); await refreshProjects(ui, state, { section: 'requests' }); } catch (error) { form.querySelector('[aria-live]').textContent = error.message; event.currentTarget.disabled = false; } }, 'danger')); // CHANGE
            }, 'open')); for (const action of row.querySelectorAll('button')) action.setAttribute('data-project-focus', 'request:' + request.id + ':' + action.textContent); state.projectRowNodes.set(nodeKey, { token, row }); host.append(row); // CHANGE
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
                if (login !== projectLoginKey(state.session)) return; await root.trellisGardenLibrary.rename({ diagramId: project.diagramId, name }); if (login === projectLoginKey(state.session)) { await root.Trellis?.sharing?.adoptOwnProjectName?.(project.diagramId); await refreshProjects(ui, state, { only: ['library'], diagramId: project.diagramId }); } // CHANGE: only the originating window adopts its already accepted rename immediately.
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
        const prefix = element('p', 'Project: ' + project.projectName), preview = element('p', '', 'trellis-home-muted'), error = element('p', '', 'trellis-home-muted'); error.setAttribute('aria-live', 'polite'); // NEW
        const update = () => { preview.textContent = 'Filename: ' + (root.TrellisProjectNaming?.filename(project.projectName, field.control.value) || project.projectName + (field.control.value ? ' - ' + field.control.value : '') + '.drawio'); }; // CHANGE
        field.control.addEventListener('input', update); update(); // NEW
        const save = button('Save suffix', async () => { // NEW
            if (!panel.isConnected || login !== projectLoginKey(state.session)) return; save.disabled = true; // CHANGE
            try { await root.trellisGardenLibrary.setSuffix({ diagramId: project.diagramId, suffix: field.control.value }); if (login !== projectLoginKey(state.session)) return; close(); await refreshProjects(ui, state, { only: ['library'], diagramId: project.diagramId }); } // CHANGE
            catch (failure) { showFeedback(error, failure.message, 'error'); save.disabled = false; } // NEW
        }, 'add'); // CHANGE
        panel.append(prefix, field.wrap, preview, error, save, button('Cancel', close, 'close')); field.control.focus(); // CHANGE
    } // NEW
    /** Non-lifecycle forms stay outside refreshed rows so typing survives availability updates. */ // CHANGE
    function projectActionPanel(state, title) { // NEW
        state.actionPanel?.remove(); const previousFocus = document.activeElement; // NEW
        const panel = element('section', null, 'trellis-project-action'); panel.setAttribute('role', 'group'); panel.setAttribute('aria-label', title); // NEW
        const heading = element('h3', title); heading.tabIndex = -1; panel.append(heading); const tab = state.projectTab; state.projectSections[tab].insertBefore(panel, state[tab + 'Rows'] || null); state.actionPanel = panel; state.tabActionPanels[tab] = panel; heading.focus(); // NEW
        const close = () => { panel.remove(); if (state.tabActionPanels[tab] === panel) delete state.tabActionPanels[tab]; if (state.actionPanel === panel) state.actionPanel = null; if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true }); }; // NEW
        return { panel, close }; // NEW
    } // NEW
    function lifecycleInput(project) { return { source: project.source, diagramId: project.diagramId, path: project.path, trashId: project.trashId }; } // NEW
    /** Stack lifecycle prompts above the live library, owning focus, cancellation, and one pending mutation. */ // CHANGE
    /** Apply local edit results without making unrelated sources reload before an explicit reload. */ // NEW
    async function refreshProjectMutation(ui, state, focusKey, result, membership) { // NEW
        const affected = [...state.libraryProjects, ...state.localProjects, ...(state.trashedProjects || [])].find(project => [project.diagramId, project.trashId, project.path].some(key => key && focusKey.startsWith(key + ':'))); // NEW
        if (membership) { // NEW
            if (affected && result?.complete === false) { affected.departing = true; affected.reason = result.reason; drawProjects(ui, state); } // NEW: show the pending local action without changing confirmed membership.
            else if (affected && result?.complete === true) { state.libraryProjects = state.libraryProjects.filter(project => project.diagramId !== affected.diagramId); state.localProjects = state.localProjects.filter(project => project.diagramId !== affected.diagramId && projectPathKey(project.path) !== projectPathKey(affected.path)); state.communities = state.communities.map(community => ({ ...community, gardens: community.gardens.map(garden => garden.diagramId === affected.diagramId ? { ...garden, joined: false, canAdminister: false } : garden) })); drawProjects(ui, state); } // CHANGE: confirmed local departures take effect immediately.
            return; // NEW
        } // NEW
        await refreshProjects(ui, state, { only: affected?.source === 'local' ? ['trash', 'local'] : ['trash', 'library'], diagramId: affected?.diagramId }); // NEW
    } // NEW
    function projectConfirmation(ui, state, title, focusKey) { // CHANGE
        state.confirmation?.invalidate(); // CHANGE
        const library = state.projectsRoot, identityId = state.session?.identityId, previousFocus = document.activeElement; // CHANGE
        const origin = focusKey || previousFocus?.getAttribute('data-project-focus'); // CHANGE
        const panel = element('section', null, 'trellis-project-confirmation'), heading = element('h3', title); // CHANGE
        const id = 'trellis-project-confirmation-' + (state.confirmationSequence = (state.confirmationSequence || 0) + 1); // CHANGE
        const description = element('p', '', 'trellis-home-muted'), error = element('p', '', 'trellis-home-muted'), controls = element('div', null, 'trellis-home-row'); // CHANGE
        heading.id = id; description.id = id + '-description'; panel.tabIndex = -1; // CHANGE
        panel.setAttribute('role', 'alertdialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-labelledby', heading.id); panel.setAttribute('aria-describedby', description.id); // CHANGE
        error.setAttribute('aria-live', 'polite'); description.setAttribute('aria-live', 'polite'); // CHANGE
        let closed = false, invalidated = false, disabled = new Map(); // CHANGE
        const prompt = { panel, heading, description, error, controls, busy: false, isActive, close, invalidate, run }; // CHANGE
        const cancel = button('Cancel', close, 'close'); controls.append(cancel); panel.append(heading, description, error, controls); // CHANGE
        function isActive() { return !closed && !invalidated && panel.isConnected && library.isConnected && state.projectsRoot === library && identityId === state.session?.identityId; } // CHANGE
        function close() { if (!prompt.busy && ui.dialog?.container?.firstChild === panel) ui.hideDialog(true, false, panel); } // CHANGE
        function invalidate() { invalidated = true; prompt.busy = false; close(); } // CHANGE
        function restoreFocus() { // CHANGE
            if (!library.isConnected || state.confirmation || ui.dialog?.container?.firstChild !== library) return; // CHANGE
            const target = origin && [...library.querySelectorAll('[data-project-focus]')].find(node => node.getAttribute('data-project-focus') === origin); // CHANGE
            (target || (!origin && previousFocus?.isConnected && previousFocus) || state.searchControl)?.focus({ preventScroll: true }); // CHANGE: a removed originating row returns focus to search.
        } // CHANGE
        function setBusy(busy) { // CHANGE
            prompt.busy = busy; panel.setAttribute('aria-busy', String(busy)); // CHANGE
            if (busy) { disabled = new Map([...panel.querySelectorAll('button,input,select')].map(node => [node, node.disabled])); disabled.forEach((_value, node) => { node.disabled = true; }); panel.focus({ preventScroll: true }); } // CHANGE
            else { disabled.forEach((value, node) => { node.disabled = value; }); disabled.clear(); cancel.focus({ preventScroll: true }); } // CHANGE
        } // CHANGE
        /** Save failures and bridge errors stay in the same prompt; stale completions never navigate. */ // CHANGE
        async function run(action) { // CHANGE
            if (!isActive() || prompt.busy) return; // CHANGE
            error.textContent = ''; setBusy(true); // CHANGE
            try { // CHANGE
                const result = await action(); // CHANGE
                if (!isActive()) return; // CHANGE
                setBusy(false); close(); await refreshProjectMutation(ui, state, focusKey, result, /^(Leave project|Check departure)/.test(heading.textContent)); // CHANGE
                if (result?.complete === false) state.projectsStatus.textContent = result.reason; // CHANGE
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
        const key = project.diagramId || project.path; // CHANGE
        const prompt = projectConfirmation(ui, state, 'Project actions: ' + project.name, key + ':menu'), { panel, heading, description: status, error, controls } = prompt; // CHANGE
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
                }); // CHANGE
            } // NEW
            if (allowed) { // NEW
                if (dirty) controls.prepend(button('Save and ' + (deleting ? 'move to Trash' : 'leave'), () => perform(true), 'danger'), button('Discard changes and ' + (deleting ? 'move to Trash' : 'leave'), () => perform(false), 'danger')); // CHANGE
                else controls.prepend(button(label, () => perform(false), project.departing ? 'neutral' : 'danger')); // CHANGE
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
                try { await root.trellisGardenLibrary.restore({ ...lifecycleInput(project), filename }); await refreshProjects(ui, state, { only: ['trash', 'library'], diagramId: project.diagramId }); } // NEW
                catch (error) { state.projectsStatus.textContent = error.message; } // NEW
            } // NEW
            if (project.source === 'local') { // NEW
                const { panel, close } = projectActionPanel(state, 'Restore ' + project.name), filename = input('Filename'); filename.control.value = (project.restorePath || project.originalPath || project.name + '.drawio').replace(/^.*[\\/]/, ''); // CHANGE
                panel.append(filename.wrap, button('Restore', async () => { const value = filename.control.value; try { await root.trellisGardenLibrary.restore({ ...lifecycleInput(project), filename: value }); close(); await refreshProjects(ui, state, { only: ['trash', 'local'] }); } catch (error) { state.projectsStatus.textContent = error.message; } }, 'add'), button('Cancel', close, 'close')); filename.control.focus(); // CHANGE
            } else await run(); // NEW
        }, 'add'); // CHANGE
        restore.disabled = !!project.purging; // NEW
        restore.setAttribute('data-project-focus', project.trashId + ':restore'); // NEW
        const purge = button(project.purging ? 'Retry permanent deletion…' : 'Delete permanently…', () => { // CHANGE
            const prompt = projectConfirmation(ui, state, 'Delete permanently: ' + project.name, project.trashId + ':purge'); // CHANGE
            prompt.description.textContent = project.source === 'local' ? 'Permanently delete this retained local file? It cannot be restored from Trellis Trash.' : 'Permanently delete retained copies across your paired devices as they reconnect? This cannot be restored from Trellis Trash. Disconnected and exported copies cannot be guaranteed erased.'; // CHANGE
            prompt.controls.prepend(button('Delete permanently', () => prompt.run(() => root.trellisGardenLibrary.purge({ ...lifecycleInput(project), confirm: true })), 'danger')); // CHANGE
        }, 'danger'); // CHANGE
        purge.disabled = !!project.restoring || /Membership changed/.test(project.reason || ''); // NEW
        purge.setAttribute('data-project-focus', project.trashId + ':purge'); controls.append(restore, purge); // CHANGE
        if (project.source === 'library' && /Membership changed/.test(project.reason || '')) controls.append(button('Restore and leave…', async () => { // NEW
            try { // NEW
                await root.trellisGardenLibrary.restore(lifecycleInput(project)); await refreshProjects(ui, state, { only: project.source === 'local' ? ['trash', 'local'] : ['trash', 'library'], diagramId: project.diagramId }); await state.setProjectView('active'); // NEW
                const restored = (await root.trellisGardenLibrary.list()).gardens.find(p => p.diagramId === project.diagramId); // NEW
                if (restored) await showProjectRemoval(ui, state, restored); // NEW
            } catch (error) { state.projectsStatus.textContent = error.message; } // NEW
        }, 'add')); // CHANGE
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
        }, 'neutral'); // NEW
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
        controls.append(removeAccessNoticeButton(ui, state, notice)); row.append(info, controls); return decorateProjectRow(row, project, false); // CHANGE
    } // NEW
    function projectRow(ui, state, project, context = '') { // CHANGE
        const token = JSON.stringify([projectLoginKey(state.session), project, context]), nodeKey = project.diagramId || projectPathKey(project.path), cached = state.projectRowNodes.get(nodeKey); if (cached?.token === token) return cached.row; // CHANGE: contextual controls rebuild only when their garden data changes.
        if (project.accessNotice) { const row = accessRemovedRow(ui, state, project); state.projectRowNodes.set(nodeKey, { token, row }); return row; } // NEW
        const row = element('div', null, 'trellis-home-garden'), info = element('div'), controls = element('div', null, 'trellis-project-controls'); // CHANGE
        const key = project.diagramId || project.path; // NEW
        info.classList.add('trellis-project-info'); decorateProjectRow(row, project); // NEW: the preview does not wrap or replace existing action handlers.
        info.append(element('strong', project.name), rowRefreshIndicator(projectRefreshKey(project)), element('span', project.localOnly ? 'Local only · Sharing off' : project.departing ? 'Leaving… Waiting for acknowledgement' : project.source === 'local' ? 'Local file' : project.available ? 'Downloaded' : 'Not downloaded', 'trellis-home-muted')); // CHANGE
        if (!project.available && project.reason) info.append(element('span', project.reason, 'trellis-home-muted')); // NEW
        if (!project.localOnly && (project.shared || project.classification === 'shared')) info.append(element('span', peopleText([project]) + ' · ' + (project.seeds == null ? 'Seeds: Unknown' : project.seeds + ' seeds') + (Number.isFinite(project.distanceKm) ? ' · ' + Math.round(project.distanceKm) + ' km' : ''), 'trellis-home-muted')); // CHANGE
        if (project.metadataStale) info.append(element('span', 'Last-known project details' + (project.summaryUpdatedAt ? ' · ' + new Date(project.summaryUpdatedAt).toLocaleString() : ''), 'trellis-home-muted')); // NEW
        if (project.metadataError) info.append(element('span', project.metadataError, 'trellis-home-muted')); // NEW
        if (project.filenamePending || project.namingError) info.append(element('span', project.namingError || 'Filename update pending.', 'trellis-home-muted')); // NEW
        if (project.summary?.pendingInvitationCount) info.append(element('span', 'Invitation pending', 'trellis-home-muted')); // NEW
        info.append(element('span', 'City: ' + cityLabel(projectCity(project)), 'trellis-home-muted')); // CHANGE: every module inherits this single project city.
        const open = button(project.available ? 'Open' : 'Download & open', async () => { // CHANGE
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
        if (project.localOnly) { row.append(info, controls); state.projectRowNodes.set(nodeKey, { token, row }); return row; } // CHANGE
        const more = element('details', null, 'trellis-project-menu'); more.setAttribute('data-project-details', key + ':more'); more.setAttribute('data-project-popover', 'actions'); // CHANGE
        const summary = element('summary', '⋯'); summary.setAttribute('aria-label', 'Actions for ' + project.name); summary.setAttribute('data-project-focus', key + ':menu'); more.append(summary); // CHANGE
        root.Trellis?.ui?.applyButtonStyle?.(summary, 'neutral', { compact: true, padding: '5px 12px' }); // CHANGE: retain native disclosure semantics with the shared neutral treatment.
        const menu = element('div', null, 'trellis-project-menu-items'); more.append(menu); // NEW
        more.addEventListener('toggle', () => { if (more.open && more.isConnected) { for (const other of state.projectsRoot.querySelectorAll('.trellis-project-menu[open]')) if (other !== more) other.open = false; menu.scrollIntoView?.({ block: 'nearest' }); } }); // NEW
        more.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); more.open = false; summary.focus({ preventScroll: true }); } }); // NEW
        menu.addEventListener('click', event => { if (event.target.closest('button')) more.open = false; }); // NEW
        if (project.source !== 'local') { // CHANGE
            if (project.canRename) menu.append(button('Rename', () => renameProject(ui, state, project), 'neutral')); // CHANGE
            if (project.canEditSuffix) menu.append(button('Edit my suffix', () => editSuffix(ui, state, project), 'neutral')); // CHANGE
            const duplicate = button('Duplicate', async () => { // CHANGE
                if (!project.available || duplicate.disabled) return; duplicate.disabled = true; // CHANGE
                try { const projectProfile = root.TrellisProfileUI ? await root.TrellisProfileUI.review(ui) : undefined; if (projectProfile === null) return; const result = await root.trellisGardenLibrary.duplicate({ diagramId: project.diagramId, ...(projectProfile === undefined ? {} : { projectProfile }) }); await refreshProjects(ui, state, { only: ['library'], diagramId: result?.entry?.diagramId }); } catch (error) { state.projectsStatus.textContent = error.message; } finally { duplicate.disabled = !project.available; } // CHANGE
            }, 'add'); menu.append(duplicate); duplicate.disabled = !project.available; // CHANGE
            if (!project.available) { const reason = element('span', 'Download this project first.', 'trellis-home-muted'); duplicate.title = reason.textContent; duplicate.setAttribute('aria-description', reason.textContent); menu.append(reason); } // CHANGE
        } // CHANGE
        const remove = button(project.departing ? 'Check departure…' : project.source === 'local' || project.userCount === 1 ? 'Move to Trash…' : 'Leave project…', () => showProjectRemoval(ui, state, project), project.departing ? 'neutral' : 'danger'); // CHANGE
        remove.setAttribute('data-project-focus', key + ':remove'); menu.append(remove); controls.append(more); // CHANGE
        menu.querySelectorAll('button').forEach(control => { if (project.departing && control !== remove) control.disabled = true; }); // NEW
        row.append(info, controls); state.projectRowNodes.set(nodeKey, { token, row }); return row; // CHANGE
    } // NEW
    /** Reuse account workflows on Home and the library; each host owns its listeners and pending results. */ // CHANGE
    function renderAccount(state, { host = state.accountHost, surface = state.projectsRoot, splash = false } = {}) { // CHANGE
        const slot = splash ? 'splashAccountPopover' : 'accountPopover', owner = projectLoginKey(state.session); // CHANGE
        if (state[slot]?.host === host && state[slot].owner === owner) { state[slot].update(); return; } // CHANGE: background refreshes retain the live form and its focus.
        state[slot]?.dispose(); host.replaceChildren(); // CHANGE
        const account = element('details', null, 'trellis-account-menu'), summary = element('summary'), username = element('span', state.session.username, 'trellis-account-name'), chevron = element('span', '▾'); // CHANGE
        const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); // CHANGE
        icon.setAttribute('viewBox', '0 0 24 24'); icon.setAttribute('aria-hidden', 'true'); icon.setAttribute('focusable', 'false'); path.setAttribute('d', 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-2a8 8 0 0 1 16 0v2'); icon.append(path); chevron.setAttribute('aria-hidden', 'true'); summary.append(icon, element('span', 'Member hub ·', 'trellis-member-label'), username, chevron); // CHANGE
        const menu = element('section', null, 'trellis-project-menu-items trellis-account-panel'), content = element('div'), status = element('p', null, 'trellis-home-muted'), notices = element('div', null, 'trellis-account-notices'); // NEW
        root.TrellisQuickstartCatalog?.bindSurface(menu, 'accounts'); // NEW
        account.setAttribute('data-project-popover', 'account'); summary.setAttribute('aria-label', 'Member hub: ' + state.session.username); // CHANGE
        menu.setAttribute('aria-label', 'Member hub'); menu.setAttribute('role', 'region'); menu.dataset.trellisSurfaceTheme = 'parchment'; menu.tabIndex = -1; status.setAttribute('aria-live', 'polite'); // CHANGE
        root.Trellis?.ui?.applyButtonStyle?.(summary, 'neutral'); // NEW
        menu.append(element('h3', 'Member hub'), content, status); account.append(summary, menu); host.append(account, notices); // CHANGE
        root.TrellisQuickstartCatalog?.bindControls({ 'account-identity': menu.firstElementChild }); // NEW: semantic guide targets retain native behavior.
        let view = 'overview', pending = null, message = '', messageIsError = false, devices = null, disposed = false, wasConnected = host.isConnected, hubSummary = null, messagesButton, manageButton, unsubscribeSummary; // CHANGE
        const controller = state[slot] = { host, owner, update, dispose, open() { if (active()) { account.open = true; position(); navigate('overview', true); } } }; // CHANGE
        function active() { return !disposed && state[slot] === controller && (host.isConnected || !wasConnected) && projectLoginKey(state.session) === owner; } // CHANGE: splash construction may precede DOM attachment.
        const removeDismissal = splash ? installProjectPopovers(surface) : () => {}; // CHANGE: the library already installs dismissal for its other popovers.
        const observer = new root.MutationObserver(() => { if (host.isConnected) wasConnected = true; else if (wasConnected) dispose(); }); // CHANGE
        observer.observe(document.documentElement, { childList: true, subtree: true }); // CHANGE: a detached host cannot retain password fields or listeners.
        /** Clear even detached form references held by a submitted action. */ // NEW
        function clearPasswords() { for (const field of content.querySelectorAll('input[type=password]')) field.value = ''; } // NEW
        function navigate(next, focus = true) { clearPasswords(); view = next; render(focus); } // NEW
        function dismiss() { if (active()) navigate('overview', false); } // NEW
        function dispose() { // NEW
            if (disposed) return; clearPasswords(); disposed = true; account.open = false; // NEW
            unsubscribeSummary?.(); observer.disconnect(); removeDismissal(); root.removeEventListener('resize', position); surface.removeEventListener('toggle', position, true); surface.removeEventListener('scroll', position, true); // CHANGE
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
            const label = hubSummary ? root.TrellisMemberHub.attentionLabel(hubSummary) : '', attention = hubSummary ? (hubSummary.count ? ', ' + hubSummary.count + ' items need attention' : '') + (!hubSummary.complete ? ', attention count may be incomplete' : '') : ''; // CHANGE
            summary.setAttribute('aria-label', 'Member hub: ' + state.session.username + attention); summary.title = 'Open Member hub' + (hubSummary && !hubSummary.complete ? ' — attention count may be incomplete' : ''); // CHANGE
            for (const control of [summary, view === 'overview' ? messagesButton : null]) { // CHANGE
                if (!control) continue; control.querySelector('.trellis-member-badge')?.remove(); // CHANGE
                if (label !== '') control.insertBefore(element('span', String(label), 'trellis-member-badge'), control === summary ? chevron : null); // CHANGE
            } // CHANGE
            if (view === 'overview' && manageButton) { // CHANGE
                if (hubSummary?.canManageAccess) { if (!manageButton.parentElement) messagesButton.after(manageButton); manageButton.disabled = !!pending; } // CHANGE
                else { if (document.activeElement === manageButton) messagesButton.focus({ preventScroll: true }); manageButton.remove(); } // CHANGE
            } // CHANGE
            if (view === 'overview' && messagesButton) { messagesButton.setAttribute('aria-label', 'Messages' + attention); messagesButton.title = 'Open messages and requests' + (hubSummary && !hubSummary.complete ? ' — attention count may be incomplete' : ''); } // CHANGE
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
            for (const control of content.querySelectorAll('button,input')) if (!control.hasAttribute('data-account-navigation')) control.disabled = !!pending || control.hasAttribute('data-account-unavailable'); // CHANGE: settings cannot save until their existing city is known.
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
            const submit = button(state.session.passwordConflict ? 'Resolve password conflict' : 'Change password', null, 'add'); submit.type = 'submit'; // NEW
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
            const form = element('form', null, 'trellis-home-form'), save = button('Save settings', null, 'add'); save.type = 'submit'; save.setAttribute('data-account-unavailable', ''); let home; // CHANGE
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
                }, 'danger')); content.append(row); // NEW
            } // NEW
        } // NEW
        /** Each navigation owns exactly one content subtree; only explicit navigation moves focus. */ // NEW
        function render(focus = false) { // NEW
            if (!active()) return; clearPasswords(); content.replaceChildren(); // NEW
            if (view === 'settings') settingsView(); // CHANGE
            else if (view === 'password') passwordView(); // NEW
            else if (view === 'devices') devicesView(); // NEW
            else { // NEW
                if (root.TrellisMemberHub && root.trellisMemberHub) { // CHANGE: account tools remain usable when messaging is unavailable.
                    messagesButton = button('Messages', () => void openHub('inbox'), 'open'); manageButton = button('Manage access', () => void openHub('manage'), 'open'); content.append(messagesButton); // CHANGE
                } // CHANGE
                content.append(button('User settings', () => { if (root.TrellisSettings) { dismiss(); void root.TrellisSettings.open(ui, { tab: 'preferences' }).catch(error => ui.handleError?.(error)); } else navigate('settings'); }, 'open')); // CHANGE
                content.append(button('Change password', () => navigate('password'), 'neutral')); // NEW
                root.TrellisQuickstartCatalog?.bindControls({ 'account-security': content.lastElementChild }); // NEW
                content.append(button('Approve a device request', () => run('Approving device request…', async () => { // NEW
                    const file = await chooseJson(active); if (!file || !active()) return; // NEW
                    const result = await root.trellisIdentity.approvePairRequest({ request: file }); if (!active()) return; // NEW
                    const saved = await saveJson(result.setup, 'trellis-device-setup.json', active); // NEW
                    return { message: saved ? 'Send the setup package to the requesting device.' : 'Setup package was not saved. Approve the request again to export it.' }; // NEW
                }), 'add')); // NEW
                content.append(button('Manage devices', () => { // NEW
                    navigate('devices'); run('Loading devices…', async () => { const result = await root.trellisIdentity.getDevices(); if (active()) devices = result; }); // NEW
                }, 'open')); // NEW
                root.TrellisQuickstartCatalog?.bindControls({ 'account-devices': content.lastElementChild }); // NEW
                const logout = element('div', null, 'trellis-account-logout'); logout.append(button('Log out', () => run('Logging out…', () => root.trellisIdentity.lock()), 'close')); content.append(logout); // NEW
            } // NEW
            update(); if (focus && account.open) (content.querySelector('input') || content.querySelector('button'))?.focus({ preventScroll: true }); // NEW
            menu.dataset.quickstartTab = view === 'password' ? 'security' : view === 'devices' ? 'pairing' : 'identity'; // CHANGE
        } // NEW
        account.__trellisDismiss = dismiss; // NEW
        summary.addEventListener('click', event => { event.preventDefault(); account.open = !account.open; if (account.open) { const hub = root.TrellisMemberHub?.install(state.ui); if (hub?.getState().visible) hub.hide(); update(); position(); } else dismiss(); }); // CHANGE: one surface is visible while the combined menu retains native keyboard activation.
        account.addEventListener('toggle', () => { summary.setAttribute('aria-expanded', String(account.open)); if (account.open) position(); else dismiss(); }); // CHANGE
        root.addEventListener('resize', position); surface.addEventListener('toggle', position, true); surface.addEventListener('scroll', position, true); render(); // CHANGE
        unsubscribeSummary = root.TrellisMemberHub?.subscribeSummary(state.ui, value => { if (!active()) return; hubSummary = value?.identityId === state.session.identityId ? value : null; updateHub(); }); // CHANGE: reset events clear badges; obsolete hosts cannot receive another member's attention.
        if (!splash && state.memberAccountRequested) { state.memberAccountRequested = false; controller.open(); } // CHANGE
    } // NEW
    /** Retain native checkbox and label behavior in every identity form. */ // NEW
    function keepLoggedInField() { // CHANGE
        const field = input('Keep me logged in on this device', 'checkbox'); field.control.checked = true; // NEW
        field.wrap.prepend(field.control); return field; // NEW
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
            try { // NEW
                const result = await root.trellisIdentity.unlock({ identityId: choice.control.value, password: password.control.value, keepLoggedIn: keep.control.checked }); // CHANGE
                password.control.value = ''; if (host.isConnected) await onSuccess(result); // CHANGE
            } catch (error) { if (form.isConnected) showFeedback(status, error.message, 'error'); } // NEW
            finally { submit.disabled = cancel.disabled = false; onBusy(false); } // CHANGE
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
                panel.append(element('p', 'Export a request, approve it on an existing device, then import the returned setup package with the identity password.'));
                panel.append(button('Export device request', perform(async () => { const result = await root.trellisIdentity.createPairRequest({ deviceName: 'Desktop' }); await saveJson(result.request, 'trellis-device-request.json'); showFeedback(status, 'Send the request to an existing device for approval.'); }), 'neutral')); // CHANGE: use the shared semantic button contract.
                const password = input('Identity password', 'password'); // CHANGE: fields belong directly to the setup-import form.
                const keep = keepLoggedInField(); // NEW
                const connect = element('form', null, 'trellis-home-form'); panel.append(connect); connect.append(password.wrap, keep.wrap); // NEW: Enter uses the same import flow as the button.
                const importApproved = perform(async () => { const setup = await chooseJson(); if (!setup) return; const result = await root.trellisIdentity.importSetup({ setup, password: password.control.value }); const unlocked = await root.trellisIdentity.unlock({ identityId: result.identityId, password: password.control.value, keepLoggedIn: keep.control.checked }); state.persistenceWarning = unlocked?.persistenceWarning || null; password.control.value = ''; back(); }); // CHANGE
                connect.append(button('Import approved setup', event => { event.preventDefault(); importApproved(); }, 'add')); connect.addEventListener('submit', event => { event.preventDefault(); importApproved(); }); // CHANGE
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
    function showAccount(ui) { const state = install(ui); state.memberAccountRequested = true; showProjects(ui); if (state.accountPopover?.open) { state.memberAccountRequested = false; state.accountPopover.open(); } } // NEW
    root.TrellisGardenHome = { showEditorBusy, homeCityField, keepLoggedInField, showAccount, attachSplash, install, openPath, openRequested, importCurrent, saveJson, chooseJson, showProjects, distanceBand, mountIdentityLogin }; // CHANGE: startup reuses existing identity controls and catalog selection.
})(window);
