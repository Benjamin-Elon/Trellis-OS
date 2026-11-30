/** One session-scoped messaging controller owns the compact panel, expanded view, and drafts. */ // NEW
(function (root) { // NEW
    'use strict';
    const instances = new WeakMap();
    /** Share the existing incomplete-count convention with combined account menus. */ // CHANGE
    function attentionLabel(summary) { return !summary?.complete ? summary?.count ? summary.count + '+' : '…' : summary.count || ''; } // CHANGE
    function node(tag, text, className) { const value = document.createElement(tag); if (text != null) value.textContent = text; if (className) value.className = className; return value; }
    /** Action owners choose semantics; class names retain only component layout. */ // CHANGE
    function button(label, action, className, variant = 'neutral', options = {}) { const value = node('button', label, className); value.type = 'button'; root.Trellis?.ui?.applyButtonStyle?.(value, variant, { active: value.classList.contains('selected'), ...options }); value.addEventListener('click', action); return value; } // CHANGE
    function install(ui) {
        if (!root.trellisMemberHub || !root.trellisIdentity) return null;
        if (instances.has(ui)) return instances.get(ui);
        const service = root.trellisMemberHub, anchors = new Map(), drafts = new Map(), keptDrafts = new Map(), submissions = new Map(), editStarts = new Map(), summaryListeners = new Set(); // CHANGE
        let identity, generation = 0, identitySequence = 0, request = 0, panel, body, header, status, selected, view = 'account', expanded = false, visible = false, archiveView = false, summary, inbox, page, editing, timer, editTimer, busy = false, listScroll = 0, historyScroll = null, options = {}, disposed = false, composing = false, leaseTimer, pendingEdit, editSequence = 0, profileCleanup; // CHANGE // CHANGE
        let profileController, exitPrompt, lastEditingFocus, pointerInside = false, suppressPointerClick = false; // CHANGE
        function credentials(extra = {}) { if (!identity) throw Error('Log in to open Member hub.'); return { ...extra, expectedIdentityId: identity.identityId }; }
        function report(error) { if (status) { status.textContent = error.message || String(error); status.setAttribute('role', 'alert'); } }
        async function perform(action) { if (busy) return; const scope = generation; busy = true; if (panel) panel.setAttribute('aria-busy', 'true'); try { await action(); } catch (error) { if (scope === generation) report(error); } finally { if (scope === generation) { busy = false; if (panel) panel.setAttribute('aria-busy', 'false'); } } } // CHANGE
        function disposeProfile() { if (profileCleanup) { profileCleanup(); profileCleanup = null; profileController = null; body?.replaceChildren(); } } // CHANGE
        /** Only lifecycle teardown bypasses the user-exit guard. */ // CHANGE
        function hideNow() { disposeProfile(); releaseEdit(); visible = false; lastEditingFocus = null; request++; // CHANGE
            if (panel) panel.hidden = true; clearTimeout(timer); clearTimeout(editTimer); updateAnchors(); } // CHANGE
        function hide() { return leave(hideNow); } // CHANGE
        /** User dismissal restores focus; workflow handoffs use hide without moving it. */ // CHANGE
        function close() { return leave(() => { const anchor = options.anchor; hideNow(); anchor?.focus({ preventScroll: true }); }); } // CHANGE
        function reset() { disposeProfile(); releaseEdit(); clearTimeout(editTimer); // CHANGE
            generation++; identitySequence++; request++; exitPrompt?.finish(false, false); drafts.clear(); keptDrafts.clear(); submissions.clear(); editStarts.clear(); identity = null; selected = null; page = null; summary = null; options = {}; editing = null; busy = false; view = 'account'; expanded = false; lastEditingFocus = null; body?.replaceChildren(); header?.replaceChildren(); if (status) status.textContent = ''; panel?.remove(); panel = body = header = status = null; visible = false; updateAnchors(); publishSummary(); } // CHANGE
        /** A conversation can contain both an unsent message and an inline correction. */ // CHANGE
        function activeDraftKeys() { return view === 'conversation' ? [selected?.id, editing?.draftKey].filter(Boolean) : []; } // CHANGE
        function draftChanged(key) { return drafts.has(key) && drafts.get(key) !== (keptDrafts.get(key) ?? ''); } // CHANGE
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
            const description = node('p', profileDirty ? 'Save your profile changes before leaving?' : 'Keep your unfinished message text before leaving?'); // CHANGE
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
                    } else for (const key of keys) if (drafts.has(key)) keptDrafts.set(key, drafts.get(key)); // CHANGE
                    prompt.finish(true); // CHANGE
                }, undefined, 'add'); // CHANGE
                const resume = button('Continue editing', () => { if (!saving) prompt.finish(false); }, undefined, 'close'); // CHANGE
                const discard = button('Discard', () => { // CHANGE
                    if (saving || submitted) return; for (const key of keys) { drafts.delete(key); keptDrafts.delete(key); } prompt.finish(true); // CHANGE
                }, undefined, 'danger'); discard.disabled = submitted; controls.append(keep, resume, discard); // CHANGE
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
        async function identityChanged() { if (disposed) return; const sequence = ++identitySequence, next = await root.trellisIdentity.getSession(); if (sequence !== identitySequence || disposed) return; const different = next?.identityId !== identity?.identityId || next?.generation !== identity?.generation; if (different) { if (identity) reset(); identity = next; } await refreshSummary(); if (different && visible) await render(); } // CHANGE: a session read started before locking cannot restore the old member's badges.
        /** Subscribers observe cached attention without owning click handling or another poller. */ // CHANGE
        function subscribeSummary(listener) { summaryListeners.add(listener); listener(summary || null); return () => summaryListeners.delete(listener); } // CHANGE
        /** A failed presentation subscriber must not interrupt other consumers or messaging. */ // CHANGE
        function publishSummary() { for (const listener of summaryListeners) { try { listener(summary || null); } catch (error) { root.console?.error(error); } } } // CHANGE
        function updateAnchors() {
            for (const [anchor, config] of anchors) {
                if (!anchor.isConnected) { anchors.delete(anchor); continue; }
                anchor.querySelector('.trellis-member-badge')?.remove();
                if (config.label) { const text = [...anchor.childNodes].find(child => child.nodeType === 3); if (text) text.textContent = config.label; else anchor.prepend(document.createTextNode(config.label)); } // CHANGE: account panels retain their action label while receiving attention badges.
                if (anchor.classList.contains('trellis-users-login-button')) { const text = [...anchor.childNodes].find(child => child.nodeType === 3); if (text) text.textContent = identity?.username || 'Login'; else anchor.prepend(document.createTextNode(identity?.username || 'Login')); } // NEW
                anchor.title = identity ? 'Open Member hub' : 'Log in to your Trellis identity'; // NEW
                if (identity && summary) { const label = attentionLabel(summary); if (label) anchor.append(node('span', label, 'trellis-member-badge')); } // CHANGE
                anchor.setAttribute('aria-label', identity ? (config.label || 'Member hub') + ': ' + identity.username + (summary?.count ? ', ' + summary.count + ' items need attention' : '') : 'Log in'); // CHANGE
                anchor.setAttribute('aria-expanded', String(visible && options.anchor === (config.anchor || anchor))); // CHANGE
            }
        }
        async function refreshSummary(refresh = false) {
            if (disposed) return; // CHANGE
            const currentGeneration = generation;
            try {
                if (!identity) { const next = await root.trellisIdentity.getSession(); if (currentGeneration !== generation) return; identity = next; } if (!identity) { updateAnchors(); return; } // CHANGE
                const result = await service.summary(credentials({ refresh })); if (currentGeneration !== generation || result.identityId !== identity?.identityId) return;
                summary = result; updateAnchors(); publishSummary(); // CHANGE
            } catch (error) { if (currentGeneration !== generation) return; if (identity) { summary = { ...summary, identityId: identity.identityId, count: summary?.count || 0, canManageAccess: !!summary?.canManageAccess, complete: false }; updateAnchors(); publishSummary(); } if (visible) report(error); } // CHANGE: a failed source cannot leave a confirmed zero badge behind.
        }
        function create() {
            if (panel) return;
            panel = node('section', null, 'trellis-member-hub trellis-surfaces'); panel.dataset.trellisSurface = 'canvas'; panel.setAttribute('aria-label', 'Member hub'); panel.setAttribute('role', 'region'); panel.tabIndex = -1;
            header = node('header', null, 'trellis-member-header'); body = node('div', null, 'trellis-member-body'); status = node('div', null, 'trellis-member-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
            panel.append(header, status, body); panel.addEventListener('mousedown', event => event.stopPropagation());
            root.TrellisQuickstartCatalog?.bindControls({ 'message-list': body, 'message-status': status }); // NEW
            document.body.append(panel); position();
        }
        function position() {
            if (!panel) return;
            panel.classList.toggle('trellis-member-expanded', expanded); panel.setAttribute('role', expanded ? 'dialog' : 'region'); if (expanded) panel.setAttribute('aria-modal', 'true'); else panel.removeAttribute('aria-modal'); panel.setAttribute('aria-label', expanded ? 'Messages workspace' : 'Member hub');
            if (expanded) { panel.style.top = ''; panel.style.right = ''; return; }
            const rect = options.anchor?.getBoundingClientRect?.(), top = Math.min(Math.max(12, rect?.bottom + 6 || 40), Math.max(12, root.innerHeight - 250));
            panel.style.top = top + 'px'; panel.style.right = Math.max(12, root.innerWidth - (rect?.right || root.innerWidth - 12)) + 'px';
            panel.style.setProperty('--member-available-height', Math.max(180, root.innerHeight - top - 12) + 'px');
        }
        function renderHeader() {
            header.replaceChildren();
            if (view !== 'account') header.append(button('← ' + (view === 'conversation' ? 'Messages' : 'Member hub'), () => void leave(() => { releaseEdit(); if (view !== 'conversation' && options.onBack) { hideNow(); options.onBack(); return; } view = view === 'conversation' ? 'inbox' : 'account'; return render(); }), 'trellis-member-back', 'open')); // CHANGE: resolve unfinished work before following the caller's return navigation.
            if (expanded) { const chooser = node('select', null, 'trellis-member-group-picker'); chooser.setAttribute('aria-label', 'Project or community'); for (const group of summary?.groups || []) if (!!group.archived === archiveView) { const option = node('option', group.name); option.value = group.key; option.selected = group.key === options.groupKey; chooser.append(option); } chooser.addEventListener('change', () => { const groupKey = chooser.value; chooser.value = options.groupKey || ''; void leave(() => { releaseEdit(); options.groupKey = groupKey; selected = null; view = 'inbox'; return render(); }); }); header.append(chooser); } // CHANGE
            header.append(node('strong', view === 'account' ? 'Member hub' : view === 'manage' ? 'Manage access' : view === 'profile' ? 'My profile' : 'Messages'));
            if (view === 'conversation' || view === 'inbox') header.append(button(expanded ? '↙ Compact' : '↗ Expand', () => { saveReadingPosition(); expanded = !expanded; position(); void render().then(() => { if (!body.querySelector('textarea:focus')) panel?.focus({ preventScroll: true }); }); }, 'trellis-member-expand', 'open')); // CHANGE: shared button contract.
            const closeButton = button('×', close, 'trellis-member-close', "close"); closeButton.setAttribute('aria-label', 'Close Member hub'); header.append(closeButton); // CHANGE
            root.TrellisQuickstartCatalog?.bindSurface(panel, view === 'account' ? 'accounts' : view === 'manage' ? 'management' : view === 'profile' ? 'profile' : 'messages', {}, header); // CHANGE
        }
        function saveReadingPosition() { const history = body?.querySelector('.trellis-member-history'); if (history && history.dataset.conversationId === selected?.id) { const bounds = history.getBoundingClientRect(), first = [...history.querySelectorAll('[data-message-id]')].find(row => row.getBoundingClientRect().bottom > bounds.top); historyScroll = { id: selected?.id, top: history.scrollTop, anchor: first?.dataset.messageId, offset: first ? first.getBoundingClientRect().top - bounds.top : 0, bottom: history.scrollHeight - history.scrollTop - history.clientHeight < 24 }; } } // CHANGE
        async function render() {
            if (!visible || exitPrompt) return; if (view !== 'profile') disposeProfile(); if (view === 'account' || view === 'manage' || view === 'profile') expanded = false; create(); renderHeader(); position(); panel.hidden = false; status.textContent = ''; body.classList.remove('trellis-member-columns'); // CHANGE: confirmation preserves the mounted form and its controls.
            if (!identity) { body.replaceChildren(node('p', 'Log in to see your messages.'), button('Log in', login, undefined, "open")); return; } // CHANGE: shared button contract.
            if (view === 'profile') { if (!profileCleanup) { body.replaceChildren(); profileCleanup = root.TrellisProfileUI.mountSettings(body, { ui, layout: 'panel', focusPhoto: !!options.focusPhoto, focusField: options.focusField, onController: controller => { profileController = controller; } }); } } // CHANGE
            else if (view === 'account') renderAccount(); else if (view === 'manage') renderManage(); else if (view === 'conversation') await loadConversation(); else await loadInbox();
        }
        function login() { void leave(() => { hideNow(); root.TrellisGardenHome?.showProjects(ui); const home = ui.__trellisGardenHome; if (home) { home.showIdentity = true; if (home.panel) home.panel.hidden = false; } }); } // CHANGE
        function renderAccount() {
            body.replaceChildren();
            const info = node('div', null, 'trellis-member-account'); info.append(node('strong', identity.username));
            info.append(button('Account & devices', () => void leave(() => { hideNow(); if (options.openAccount) options.openAccount(); else { root.TrellisGardenHome?.showAccount?.(ui); } }), 'trellis-member-link', "open")); // CHANGE
            root.TrellisQuickstartCatalog?.bindControls({ 'account-identity': info.firstElementChild, 'account-devices': info.lastElementChild, 'account-security': info.lastElementChild }); // NEW
            if (root.TrellisProfileUI && root.trellisIdentity?.getProfile) info.append(button('My profile', () => { view = 'profile'; void render(); }, 'trellis-member-link', 'open')); // NEW
            const messages = button('Messages', () => { view = 'inbox'; void render(); }, 'trellis-member-primary', "open"); if (attentionLabel(summary)) messages.append(node('span', attentionLabel(summary), 'trellis-member-badge')); // CHANGE
            body.append(info, messages);
            if (summary?.canManageAccess) body.append(button('Manage access', () => { view = 'manage'; void render(); }, 'trellis-member-primary', "open")); // CHANGE: shared button contract.
            body.append(button('Sign out', () => void perform(async () => { await root.trellisIdentity.lock(); reset(); }), 'trellis-member-link', "close")); // CHANGE: shared button contract.
            if (summary && !summary.complete) status.textContent = 'Some sources are unavailable. The attention count may be incomplete.';
        }
        function renderManage() {
            body.replaceChildren(node('p', 'Choose a project where you manage access.'));
            for (const group of summary?.groups || []) if (group.canManageAccess) { // CHANGE
                body.append(node('h3', group.name));
                const scopes = group.manageableScopes?.length ? group.manageableScopes : [{ label: 'Project members' }];
                for (const scope of scopes) body.append(button(scope.label, () => void leave(() => perform(async () => { await openProject(group.id); if (scope.id) selectScope(scope); hideNow(); root.Trellis?.users?.openManageAccess?.(); })), 'trellis-member-item', 'open')); // CHANGE
            }
        }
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
                    const item = button(row.label, () => { if (row.kind === 'conversation' && view === 'conversation' && selected?.id === row.id) return; void leave(() => { if (row.kind !== 'conversation') return perform(() => openWorkflow(row)); releaseEdit(); selected = row; options.groupKey = row.groupKey; historyScroll = null; editing = null; view = 'conversation'; return render(); }); }, 'trellis-member-item' + (selected?.id === row.id ? ' selected' : ''), 'open'); // CHANGE
                    if (row.kind === 'conversation') item.append(node('small', row.participants ? 'Private · ' + row.participants.length + ' participants' : 'Shared with project/community members'));
                    else item.append(node('small', row.detail));
                    if (row.needsAction || row.unread) item.append(node('span', row.needsAction ? 'Action needed' : row.muted ? 'Unread · muted' : 'Unread', 'trellis-member-unread'));
                    host.append(item);
                }
            }
            if (!rows.length) host.append(node('p', 'No messages in this view.'));
        }
        function renderLayout(rows, detail) {
            body.replaceChildren(); body.classList.toggle('trellis-member-columns', expanded);
            if (expanded) { const groups = node('nav', null, 'trellis-member-groups'), list = node('nav', null, 'trellis-member-list'); groups.setAttribute('aria-label', 'Projects and communities'); groupNavigation(groups); listItems(list, rows); body.append(groups, list, detail || node('p', 'Choose a conversation or workflow item.')); }
            else if (detail) body.append(detail);
            else {
                const groups = node('div', null, 'trellis-member-groups'); groupNavigation(groups); body.append(groups);
                const list = node('div', null, 'trellis-member-list'); if (options.groupKey) listItems(list, rows); else list.append(node('p', 'Choose a project or community.')); list.scrollTop = listScroll; list.addEventListener('scroll', () => { listScroll = list.scrollTop; }); body.append(list); // CHANGE
            }
        }
        async function loadInbox(after) {
            const token = ++request, scope = generation;
            try {
                const result = await service.inbox(credentials({ groupKey: options.groupKey, archived: archiveView, ...(after ? { after } : {}) }));
                if (token !== request || scope !== generation || !visible) return;
                inbox = after ? { ...result, rows: [...inbox.rows, ...result.rows] } : result; summary = result; updateAnchors();
                renderLayout(inbox.rows); const controls = node('div', null, 'trellis-member-controls');
                controls.append(button('Refresh', () => void perform(async () => { await service.refresh(credentials()); await refreshSummary(); await loadInbox(); })));
                const group = result.groups.find(group => group.key === options.groupKey);
                if (group?.canSend && !archiveView) controls.append(button('New private conversation', () => void perform(chooseMembers), undefined, "open")); // CHANGE: shared button contract.
                if (result.next) controls.append(button('More', () => void loadInbox(result.next), undefined, "open")); // CHANGE: shared button contract.
                const alert = node('label'), checkbox = node('input'); checkbox.type = 'checkbox'; alert.append(checkbox, document.createTextNode(' Desktop message alerts on this computer')); controls.append(alert);
                void service.notificationPreferences(credentials()).then(value => { if (token === request) checkbox.checked = value.desktop; }).catch(report);
                checkbox.addEventListener('change', () => void perform(() => service.notificationPreferences(credentials({ desktop: checkbox.checked })))); body.append(controls);
                if (!result.complete) status.textContent = 'Some activity is unavailable. Counts may be incomplete.';
            } catch (error) { if (token === request) report(error); }
        }
        async function chooseMembers() {
            const scope = generation, members = await service.members(credentials({ groupKey: options.groupKey })); if (scope !== generation || !visible) return; // CHANGE
            const form = node('form', null, 'trellis-member-picker'), title = node('h3', 'Choose private participants'); form.append(title, node('p', 'The participant list stays fixed. Rejoining members regain the full conversation.'));
            const boxes = [];
            for (const person of members.filter(person => person.id !== identity.identityId)) { const label = node('label'), input = node('input'); input.type = 'checkbox'; input.value = person.id; boxes.push(input); label.append(input, document.createTextNode(' ' + person.name)); form.append(label); }
            const submit = button('Open conversation', () => form.requestSubmit(), undefined, "add"); form.append(submit, button('Cancel', () => void render(), undefined, "close")); // CHANGE: shared button contract.
            form.addEventListener('submit', event => { event.preventDefault(); void perform(async () => { const result = await service.startConversation(credentials({ groupKey: options.groupKey, participants: boxes.filter(input => input.checked).map(input => input.value) })); if (scope !== generation) return; selected = { id: result.id, groupKey: options.groupKey, participants: result.participants, label: members.filter(person => result.participants.includes(person.id) && person.id !== identity.identityId).map(person => person.name).join(', ') }; view = 'conversation'; await render(); }); });
            body.replaceChildren(form); title.tabIndex = -1; title.focus();
        }
        async function loadConversation(older) {
            const token = ++request, scope = generation; if (!selected) { view = 'inbox'; return render(); }
            try {
                const previous = page?.conversationId === selected.id ? page : null, result = await service.conversation(credentials({ groupKey: selected.groupKey, conversationId: selected.id, participants: selected.participants, ...(previous ? { sinceVersion: previous.version } : {}), ...(older ? { after: older } : {}) })); // CHANGE
                if (token !== request || scope !== generation || !visible) return;
                if (previous && !result.historyReset) { const merged = new Map(previous.messages.map(message => [message.id, message])); for (const message of [...result.messages, ...(result.updates || [])]) merged.set(message.id, message); result.messages = [...merged.values()].sort((a, b) => (a.ordinal || a.acceptedAt) - (b.ordinal || b.acceptedAt)); if (!older) result.next = previous.next; } // CHANGE
                page = result; page.acknowledged = result.readThrough || 0; selected = { ...selected, kind: 'conversation', participants: result.participants, label: result.label || selected.label }; renderConversation(); if (result.historyReset) status.textContent = 'Conversation updated. Reload older messages as needed.'; // CHANGE
            } catch (error) { if (token === request) report(error); }
        }
        function renderText(host, text) {
            const expression = /https?:\/\/[^\s<>]+/g; let offset = 0;
            for (const match of text.matchAll(expression)) { host.append(document.createTextNode(text.slice(offset, match.index))); const link = node('a', match[0]); link.href = match[0]; link.rel = 'noopener noreferrer'; link.target = '_blank'; link.addEventListener('click', event => { if (ui.openLink) { event.preventDefault(); ui.openLink(link.href); } }); host.append(link); offset = match.index + match[0].length; }
            host.append(document.createTextNode(text.slice(offset)));
        }
        function conversationInput(extra = {}) { return credentials({ groupKey: selected.groupKey, conversationId: selected.id, participants: selected.participants, ...extra }); }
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
            const save = button(edit.saving ? 'Saving…' : edit.uncertain ? 'Confirm edit' : 'Save edit', () => form.requestSubmit(), undefined, 'add'); save.disabled = !!(edit.saving || edit.invalid); // CHANGE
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
                    if (message.author === identity.identityId && !message.deleted && !message.pendingHistory && !page.archived) {
                        const actions = node('div', null, 'trellis-member-message-actions');
                        if (Date.now() < message.editUntil) { const edit = button(pendingEdit?.id === message.id ? 'Connecting…' : 'Edit', () => void startEdit(message), 'trellis-member-edit-button'); edit.disabled = !!(pendingEdit || editing?.saving || editing?.uncertain); actions.append(edit); }
                        const remove = button('Delete', () => { if (!root.confirm('Delete this message? Previously received archives and copies can retain its text.')) return; void perform(async () => { await service.remove(conversationInput({ messageId: message.id })); await loadConversation(); }); }, undefined, 'danger'); remove.disabled = !!(editing?.saving || editing?.uncertain); actions.append(remove); row.append(actions);
                    }
                } // CHANGE
                history.append(row);
            }
            if (!page.messages.length) history.append(node('p', 'Start the conversation.'));
            for (const job of page.outbox || []) {
                const row = node('article', null, 'trellis-member-message own pending'); row.append(node('strong', identity.username), node('p', job.text), node('small', job.state === 'queued' ? 'Waiting to send' : job.state === 'sending' ? 'Sending · waiting for confirmation' : job.state === 'accepted-pending' ? 'Sent · waiting for history' : 'Not sent: ' + job.reason)); // CHANGE
                if (job.state === 'queued') { row.append(button('Edit queued message', () => void perform(async () => { await service.cancelQueued(credentials({ operationId: job.id })); drafts.set(selected.id, job.text); await loadConversation(); body.querySelector('.trellis-member-composer textarea')?.focus(); })), button('Cancel queued message', () => void perform(async () => { await service.cancelQueued(credentials({ operationId: job.id })); await loadConversation(); }), undefined, "danger")); } // CHANGE // CHANGE: shared button contract.
                if (job.state === 'rejected') row.append(button('Use text in composer', () => { drafts.set(selected.id, job.text); renderConversation(); body.querySelector('.trellis-member-composer textarea')?.focus(); }), button('Dismiss', () => void perform(async () => { await service.cancelQueued(credentials({ operationId: job.id })); await loadConversation(); }), undefined, "close")); // NEW // CHANGE: shared button contract.
                history.append(row);
            }
            detail.append(title, history);
            if (page.canSend) {
                const form = node('form', null, 'trellis-member-composer'), input = node('textarea'); input.rows = 2; input.setAttribute('aria-label', 'Write a message'); // CHANGE
                root.TrellisQuickstartCatalog?.bindControls({ 'message-composer': input }); // NEW
                 input.placeholder = 'Write a message…';
                const draftKey = selected.id; input.readOnly = submissions.has(draftKey); input.value = drafts.get(draftKey) || ''; // CHANGE
                input.addEventListener('input', () => drafts.set(draftKey, input.value));
                input.addEventListener('compositionstart', () => { composing = true; }); input.addEventListener('compositionend', () => { composing = false; schedule(); }); // NEW
                const send = button(submissions.has(draftKey) ? 'Confirm send' : 'Send', () => form.requestSubmit(), 'trellis-member-send', 'add'); form.append(input, send); // CHANGE: shared button contract.
                form.addEventListener('submit', event => { event.preventDefault(); const text = input.value; if (!text.trim() || scope !== generation || selected?.id !== conversationId) return; const original = selected.id; // CHANGE
                     void perform(async () => { const attempt = submissions.get(draftKey) || { text, operationId: root.crypto.randomUUID() }; submissions.set(draftKey, attempt); input.readOnly = true; const args = conversationInput(attempt); try { await service.send(args); } catch (error) { if (scope === generation && ['MEMBER_MESSAGE_REJECTED', 'MEMBER_IDENTITY_CHANGED'].includes(error.code)) { submissions.delete(draftKey); input.readOnly = false; } else send.textContent = 'Confirm send'; throw error; } if (scope !== generation) return; submissions.delete(draftKey); drafts.delete(draftKey); keptDrafts.delete(draftKey); if (selected?.id === original) { await loadConversation(); } }); }); // CHANGE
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
            options = { ...options, ...next, anchor: next.anchor, onBack: next.onBack, openAccount: next.openAccount }; root.Trellis?.users?.hideManageAccess?.(); create(); visible = true; // CHANGE: return callbacks and anchors belong to this opening, never the previous surface.
            if (next.onBack) { selected = null; options.groupKey = null; options.restore = null; expanded = false; archiveView = false; } // CHANGE: combined menu destinations start at the active inbox or management root without discarding drafts.
            if (next.view) view = next.view;
            else if (options.restore) { ({ view, selected, expanded } = options.restore); options.restore = null; }
            else view = 'account';
            if (next.groupKey) options.groupKey = next.groupKey;
            if (next.conversationId) { selected = { id: next.conversationId, groupKey: next.groupKey, participants: next.participants ?? null, label: next.label || 'Conversation' }; view = 'conversation'; }
            await refreshSummary(); if (scope !== generation || disposed || !visible) return false; await render(); if (scope !== generation || disposed || !visible) return false; updateAnchors(); panel?.focus({ preventScroll: true }); // CHANGE
            return visible; // CHANGE
        }
        /** Optional label preserves action text; anchor keeps placement stable after an enclosing disclosure closes. */ // CHANGE
        function bind(anchor, config = {}) {
            if (!anchors.has(anchor)) anchor.addEventListener('click', event => { event.preventDefault(); event.stopImmediatePropagation(); const current = anchors.get(anchor) || {}, positionAnchor = current.anchor || anchor; if (visible && options.anchor === positionAnchor) hide(); else void open({ ...current, anchor: positionAnchor }); }, true); // CHANGE: callers may position the hub at a persistent trigger outside a dismissed account form.
            anchors.set(anchor, config); updateAnchors();
        }
        function schedule() { clearTimeout(timer); timer = root.setTimeout(async () => { if (disposed) return; await refreshSummary(); if (exitPrompt) return; if (visible && view === 'inbox') await loadInbox(); else if (visible && view === 'conversation' && !composing) { saveReadingPosition(); await loadConversation(); } else if (visible && view === 'account') renderAccount(); }, 150); } // CHANGE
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
        service.onStatus(schedule); root.trellisIdentity.onLocked(reset); root.trellisIdentity.onStatus(() => void identityChanged()); root.addEventListener('resize', position); root.addEventListener('focus', schedule);
        service.onOpen?.(target => { if (identity?.identityId === target.identityId) { if (target.workflow?.kind === 'change-rejection') void perform(() => openWorkflow(target.workflow)); else void open({ ...target, view: 'conversation' }); } }); // CHANGE
        const controller = { open, bind, hide, subscribeSummary, refresh: refreshSummary, getState: () => ({ view, expanded, visible, conversationId: selected?.id }) }; instances.set(ui, controller); // CHANGE
        void identityChanged(); return controller;
    }
    root.TrellisMemberHub = Object.freeze({ install, attentionLabel, open: (ui, options) => install(ui)?.open(options), bindAccount: (ui, anchor, options) => install(ui)?.bind(anchor, options), subscribeSummary: (ui, listener) => install(ui)?.subscribeSummary(listener) || (() => {}) }); // CHANGE: subscription teardown is safe when a desktop bridge is unavailable.
})(window); // NEW
