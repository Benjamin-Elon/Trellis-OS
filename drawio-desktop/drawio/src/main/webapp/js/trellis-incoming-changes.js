/** Incoming changes are view reconciliation, never diagram edits or journal submissions. */ // NEW
(function (root) {
    'use strict';
    function create(ui, options) {
        const graph = ui.editor.graph, document = root.document;
        const badges = new Map(); // NEW: stationary badges retain their DOM, focus, and hover state.
        let groups = [], layer = null, toolbar = null, panel = null, review = null, selection = null, pinned = false, hideTimer = null, busy = false, generation = 0, panelMessage = '', continuation = null, decision = null, decisionRequest = 0, automaticTask = null; // CHANGE: moderation and automatic refresh share the existing transactional patcher.
        const pageId = () => ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || '';
        const mark = node => graph.__trellisOverlayVisibility?.mark(node);
        const note = (parent, text) => { const element = document.createElement('div'); element.textContent = text; element.style.overflowWrap = 'anywhere'; parent.appendChild(element); return element; }; // CHANGE: preview names and rejection reasons cannot force horizontal overflow.
        /** Recompute usable width when the native window or its scrollbars change. */ // NEW
        function positionPanel() { // NEW
            if (!panel) return; // NEW
            const viewportWidth = document.documentElement.clientWidth || root.innerWidth, anchor = panel.__anchor?.isConnected ? panel.__anchor : graph.container, bounds = anchor.getBoundingClientRect(); // NEW
            const width = panel.dataset.groupQueue ? 850 : 400;
            panel.style.width = width + 'px';
            panel.style.maxWidth = Math.max(0, viewportWidth - 16) + 'px';
            panel.style.left = Math.max(8, Math.min(bounds.left, viewportWidth - width - 8)) + 'px';
            panel.style.top = Math.max(8, Math.min(bounds.bottom + 4, root.innerHeight * .3)) + 'px';
        } // NEW
        /** Preserve literal labels; extract formatted captions only through the inert display policy. */ // NEW
        function caption(object) { // NEW
            const fallback = object.presentation?.fallback || 'Unnamed object (' + JSON.parse(object.key)[1] + ')'; // NEW
            const label = object.presentation?.label ?? object.label ?? ''; // NEW
            let text = String(label); // NEW
            if (object.presentation?.html !== false) { // NEW: older summaries without presentation metadata are treated as potentially formatted.
                if (!root.TrellisContentPolicy?.plainText) return fallback; // NEW
                text = root.TrellisContentPolicy.plainText(text.replace(/(<br\b[^>]*>|<\/(?:div|p|li|tr|h[1-6]|section|article|header|footer|blockquote|pre|ul|ol|table)\s*>)/gi, '$1 ')); // NEW: separate adjacent blocks without rendering their markup.
            } // NEW
            return text.replace(/\s+/g, ' ').trim() || fallback; // NEW
        } // NEW
        function button(parent, label, action, variant = 'neutral', tooltip) { // CHANGE: P2 tooltip scope and prerequisites.
            const element = document.createElement('button'); element.type = 'button'; element.textContent = label; if (tooltip) element.title = tooltip; // CHANGE: P2 tooltip scope and prerequisites.
            root.Trellis?.ui?.applyButtonStyle?.(element, variant);
            element.style.cssText += 'max-width:100%;white-space:normal;overflow-wrap:anywhere;'; // NEW: long author names and action labels remain inside narrow panels.
            element.addEventListener('click', event => { event.stopPropagation(); Promise.resolve(action(event)).catch(error => { if (panel) renderReview(error.message); else options.status(error.message); }); }); // CHANGE
            parent.appendChild(element); return element;
        }
        function close(force = false) { if (busy && !force) return; panel?.remove(); panel = null; review = null; selection = null; pinned = false; panelMessage = ''; continuation = null; decision = null; generation++; decisionRequest++; root.clearTimeout(hideTimer); Promise.resolve().then(updateAutomatically).catch(error => options.status(error.message)); } // CHANGE: deferred automatic changes resume after a review closes.
        /** Notification navigation opens details consistently; only canvas badge clicks toggle previews. */ // NEW
        async function showNotification(id, anchor) { // NEW
            if (busy) throw new Error('Finish the current refresh or review action before opening a notification.'); // NEW
            close(true); const captured = generation; await show(anchor || graph.container, null, true); // NEW
            if (!panel || generation !== captured + 1) return; // NEW
            const result = await options.coordinate({ kind: 'review-notifications' }); // NEW
            if (!panel || generation !== captured + 1) return; // NEW
            const notification = result.notifications.find(item => item.id === id); if (!notification) throw new Error('This notification is unavailable.'); // NEW
            decision = { notification }; renderReview(''); await options.coordinate({ kind: 'review-notification-read', notificationId: id }); // NEW
        } // NEW
        /** A preview fixes the transaction selection; commit still rechecks it at the coordinator. */ // NEW
        async function beginDecision(action, selection = {}) { // NEW
            const captured = generation, request = ++decisionRequest, result = await options.coordinate({ kind: 'review-preview', ...selection }); // CHANGE
            if (!panel || captured !== generation || request !== decisionRequest) return; // CHANGE: an earlier preview response cannot replace a newer chosen action.
            if (!result?.ok) throw new Error(result?.reason || 'Review preview is unavailable.'); // NEW
            decision = { action, preview: result.preview, selection, reason: decision?.reason || '', operationId: root.crypto?.randomUUID?.() || 'review-' + Date.now() + '-' + Math.random().toString(36).slice(2), stale: false }; pinned = true; renderReview(''); // NEW
        } // NEW
        /** Keep exact reason text through retries; only successful inverse decisions notify editors. */ // NEW
        async function commitDecision() { // NEW
            if (busy || !decision || decision.stale) return; // NEW
            const captured = generation, selected = decision; busy = true; renderReview(''); // NEW
            try { // NEW
                const result = await options.coordinate({ kind: 'review-commit', action: selected.action, reviewIds: selected.preview.groups.flatMap(group => group.reviewIds), token: selected.preview.token, reason: selected.reason, operationId: selected.operationId }); // NEW
                if (captured !== generation || !panel) return; // NEW
                if (!result?.ok) { selected.uncertain = result?.submissionStatus === 'awaiting' || ['PEER_PENDING', 'PEER_DEPENDENCY_PENDING'].includes(result?.code); selected.stale = !selected.uncertain; renderReview(result?.reason || 'Review the latest preview before continuing.'); return; } // CHANGE: an uncertain outcome retains the exact original operation ID.
                setGroups(result.groups || []); // NEW
                const count = result.committed.length, message = count + (count === 1 ? ' group' : ' groups') + (selected.action === 'keep' ? ' kept.' : ' rejected and reverted.') + (result.skipped.length ? ' ' + result.skipped.length + (result.skipped.length === 1 ? ' group skipped.' : ' groups skipped.') : ''); // CHANGE
                if (result.skipped.length) { selected.result = result; renderReview(message); } else { close(true); options.status(message); } // NEW
            } catch (error) { if (panel && captured === generation) { selected.uncertain = true; renderReview(error.message + ' Retry to check the original decision.'); } else throw error; } // NEW
            finally { busy = false; if (panel) renderReview(); else await updateAutomatically(); } // CHANGE
        } // NEW
        /** Render outcomes and notification reasons as text, never message-supplied markup. */ // NEW
        function renderDecision() { // NEW
            if (decision.notification) { // NEW
                const notice = decision.notification; note(panel, 'Changes rejected').style.fontWeight = '700'; note(panel, 'Rejected by ' + notice.reviewerName); note(panel, new Date(notice.at).toLocaleString()); note(panel, notice.reason || 'No reason provided'); // NEW
                note(panel, 'Project: ' + (options.projectTitle?.() || 'Current project')); if (notice.scopeItems?.length) note(panel, 'Scope: ' + notice.scopeItems.map(caption).join(', ')); // NEW
                for (const item of notice.items) button(panel, caption(item), () => navigate(item.key), 'open'); // NEW
                button(panel, 'Close', () => close(), 'close'); return; // NEW
            } // NEW
            const selected = decision, eligible = selected.preview.groups.filter(group => selected.action === 'keep' ? group.canKeep : group.eligible); // NEW
            note(panel, selected.action === 'keep' ? 'Keep shared changes' : 'Reject and revert').style.fontWeight = '700'; // NEW
            note(panel, eligible.length + (eligible.length === 1 ? ' eligible group; ' : ' eligible groups; ') + (selected.preview.groups.length - eligible.length) + ' skipped.'); // CHANGE
            for (const group of selected.preview.groups) { const section = document.createElement('div'); section.dataset.trellisSurface = 'section'; note(section, group.items.map(caption).join(', ')); note(section, (selected.action === 'keep' ? group.canKeep : group.eligible) ? 'Eligible' : group.reason || 'This group cannot be finalized.'); panel.append(section); } // NEW
            if (selected.result) { for (const item of selected.result.skipped) note(panel, item.reason); button(panel, 'Close', () => close(), 'close'); return; } // NEW
            if (selected.action === 'reject') { const label = document.createElement('label'), input = document.createElement('textarea'); label.textContent = 'Reason (optional)'; input.value = selected.reason; input.maxLength = 4096; input.disabled = busy || selected.uncertain; input.setAttribute('aria-label', 'Reason (optional)'); input.style.cssText = 'display:block;box-sizing:border-box;width:100%;max-width:100%;min-height:54px;'; input.addEventListener('input', () => { selected.reason = input.value; }); label.append(input); panel.append(label); } // CHANGE: uncertain retries retain the exact original reason.
            const commit = button(panel, selected.uncertain ? 'Check original decision' : selected.action === 'keep' ? 'Keep changes' : 'Reject and revert eligible changes', commitDecision, selected.action === 'keep' ? 'open' : 'danger', busy ? 'Wait for the current review operation to finish.' : selected.stale ? 'Refresh the preview before deciding.' : !eligible.length ? 'No eligible changes remain in this preview.' : selected.uncertain ? 'Check the outcome of the original decision.' : selected.action === 'keep' ? 'Keep the eligible previewed shared changes.' : 'Reject and revert only the eligible previewed shared changes.'); commit.disabled = busy || selected.stale || !eligible.length; // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            button(panel, 'Refresh preview', () => beginDecision(selected.action, selected.selection), 'open', busy ? 'Wait for the current review operation to finish.' : selected.uncertain ? 'Check the original decision before requesting another preview.' : 'Refresh the decision preview for the current selection.').disabled = busy || selected.uncertain; button(panel, 'Back', () => { decision = null; renderReview(''); }, 'neutral').disabled = busy || selected.uncertain; // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
        } // NEW
        function navigate(key) {
            const [page, id] = JSON.parse(key), targetPage = ui.pages?.find(item => item.getId() === page);
            if (targetPage && page !== pageId()) ui.selectPage(targetPage);
            const cell = graph.getModel().getCell(id);
            if (cell) { graph.__trellisModules?.clusters?.revealCell(cell); graph.setSelectionCell(cell); graph.scrollCellToVisible(cell); }
            else options.status('This object is not in the displayed view. Refresh its related group to display it.');
        }
        // A group change selects a comparison, never an object on the canvas.
        function groupQueue(visible) {
            const selected = visible.find(group => group.id === panel.__groupId) || visible[0];
            panel.__groupId = selected.id;
            const split = document.createElement('div'), list = document.createElement('div'), detail = document.createElement('div');
            const choices = document.createElement('select');
            list.className = 'incoming-group-list';
            list.setAttribute('role', 'group');
            list.setAttribute('aria-label', 'Related groups');
            choices.setAttribute('aria-label', 'Related groups');
            choices.className = 'incoming-group-choice';
            detail.className = 'incoming-group-fields';
            split.className = 'incoming-groups';
            if (!document.getElementById('trellis-incoming-queue-styles')) {
                const style = document.createElement('style');
                style.id = 'trellis-incoming-queue-styles';
                style.textContent = `
                    .trellis-incoming-review[data-group-queue]{container-type:inline-size}
                    .incoming-groups{display:grid;grid-template-columns:minmax(0,34%) minmax(0,1fr);gap:12px;margin:9px 0}
                    .incoming-group-list,.incoming-group-fields{overflow:auto;max-height:50vh;scrollbar-width:thin;overscroll-behavior:contain}
                    .incoming-group-list button{width:100%;text-align:left;margin-bottom:4px;white-space:normal;overflow-wrap:anywhere}
                    .incoming-group-list button[aria-pressed=true]{box-shadow:inset 3px 0 var(--trellis-blue,#2563eb);font-weight:bold}
                    .incoming-group-list small{display:block;font-size:12px;margin-top:3px}
                    .incoming-group-choice{display:none}
                    .incoming-group-fields table{table-layout:fixed;width:100%;font:inherit;text-align:left;border-collapse:collapse}
                    .incoming-group-fields td,.incoming-group-fields th{padding:6px 4px;white-space:pre-wrap;vertical-align:top;overflow-wrap:anywhere;border-bottom:1px solid var(--trellis-surface-border,#ccc)}
                    .incoming-group-fields>details{padding:6px 8px}
                    .incoming-group-fields>details>button{margin:4px 5px 4px 0}
                    .trellis-incoming-review[data-group-queue]>button{margin-right:6px}
                    .incoming-group-fields details{margin-bottom:8px}
                    @container(max-width:620px){
                        .incoming-groups{display:block}
                        .incoming-group-list{display:none}
                        .incoming-group-choice{display:block;width:100%;margin-bottom:8px}
                    }`;
                document.head.append(style);
            }
            function choose(group) {
                if (busy || !panel || decision) return;
                decisionRequest++;
                panel.__groupId = group.id;
                renderReview();
                const target = panel.querySelector('.incoming-group-list [aria-pressed=true]');
                (target?.offsetWidth ? target : panel.querySelector('.incoming-group-choice'))?.focus();
            }
            for (const [index, group] of visible.entries()) {
                const label = group.structural ? 'Page / project structure' : group.objects.slice(0, 2).map(caption).join(', ') +
                    (group.objects.length > 2 ? ' and ' + (group.objects.length - 2) + ' more' : '');
                const meta = [...group.authors, group.objects.length + (group.objects.length === 1 ? ' object' : ' objects')].join(' · ');
                const entry = button(list, label, () => choose(group), 'open');
                const info = document.createElement('small');
                info.textContent = meta + (group.rejectionReason && !group.canReject ? ' · Revert unavailable' : '');
                entry.append(info);
                entry.disabled = busy;
                entry.setAttribute('aria-pressed', String(group === selected));
                const option = document.createElement('option');
                option.textContent = (index + 1) + ' of ' + visible.length + ' · ' + label + ' · ' + meta;
                option.selected = group === selected;
                choices.append(option);
            }
            choices.disabled = busy;
            choices.addEventListener('change', () => choose(visible[choices.selectedIndex]));
            split.append(list, choices, detail);
            panel.append(split);
            list.scrollTop = panel.__listScroll || 0;
            return {selected, detail};
        }
        function appendDetails(section, detail) {
            if (!detail?.fields.length) return;
            const expanded = document.createElement('details'), title = document.createElement('summary'); title.textContent = 'Before / after'; expanded.appendChild(title);
            expanded.dataset.trellisSurface = 'inset'; title.dataset.trellisSurface = 'header'; // NEW: shared surface hierarchy.
            const table = panel.dataset.groupQueue && document.createElement('table');
            if (table) {
                expanded.open = true;
                const head = table.createTHead().insertRow();
                for (const label of ['Field', 'Before', 'After']) {
                    const column = document.createElement('th');
                    column.scope = 'col';
                    column.textContent = label;
                    head.append(column);
                }
                table.createTBody();
                expanded.append(table);
            }
            for (const field of detail.fields) {
                const name = ({ label: 'Name', geometry: 'Position and size', style: 'Appearance', trellis_comments_json: 'Comments and alerts', trellis_details_html: 'Details', trellis_users_json: 'People and permissions' })[field.name] || field.name.replace(/_/g, ' ');
                const label = name.charAt(0).toUpperCase() + name.slice(1);
                if (table) {
                    const row = table.tBodies[0].insertRow();
                    for (const v of [label, field.before, field.after]) row.insertCell().textContent = String(v ?? '');
                    continue;
                }
                note(expanded, label).style.fontWeight = '600';
                const values = document.createElement('pre'); values.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;font:11px monospace;';
                values.textContent = 'Before: ' + field.before + '\nAfter: ' + field.after; expanded.appendChild(values);
            }
            section.appendChild(expanded);
        }
        function renderReview(message) {
            if (!panel) return;
            if (message !== undefined) panelMessage = message; // NEW
            const list = panel.querySelector('.incoming-group-list');
            if (list) panel.__listScroll = list.scrollTop;
            panel.replaceChildren();
            const visible = (review?.groups || groups.filter(group => !selection || selection.includes(group.id))).filter(group => group.manual !== false);
            if (!selection && !decision && visible.length > 1) panel.dataset.groupQueue = 'true';
            else delete panel.dataset.groupQueue;
            positionPanel();
            if (decision) { if (panelMessage) note(panel, panelMessage).setAttribute('role', 'status'); renderDecision(); return; } // NEW
            note(panel, selection ? 'Incoming changes' : 'All incoming changes').style.fontWeight = '700';
            if (panelMessage) note(panel, panelMessage).setAttribute('role', 'status'); // CHANGE
            const queue = panel.dataset.groupQueue && groupQueue(visible);
            for (const group of queue ? [queue.selected] : visible) {
                const section = document.createElement('details'); section.open = true;
                section.dataset.trellisSurface = 'section'; // NEW: shared surface hierarchy.
                const heading = document.createElement('summary'); heading.textContent = (group.structural ? 'Page / project structure' : 'Related changes') + ' · ' + group.objects.length + (group.objects.length === 1 ? ' object' : ' objects'); section.appendChild(heading); // CHANGE
                heading.dataset.trellisSurface = 'header'; // NEW: shared surface hierarchy.
                if (group.authors.length) note(section, 'Changed by ' + group.authors.join(', '));
                if (group.structural) { note(section, 'Refresh affects the entire project, including all pages.'); appendDetails(section, review?.details.find(item => item.key === '*')); } // NEW
                for (const object of group.objects) {
                    const name = caption(object), label = name + ' · ' + object.operation; // NEW
                    const entry = button(section, '', () => navigate(object.key), 'open'); // CHANGE: keep the native button action and shared styling.
                    entry.dataset.incomingReviewObject = object.key; entry.title = label; entry.setAttribute('aria-label', label); // NEW
                    entry.style.cssText += 'display:flex;align-items:center;gap:12px;box-sizing:border-box;width:100%;max-width:100%;min-width:0;text-align:left;'; // NEW
                    const nameSpan = document.createElement('span'); nameSpan.textContent = name; nameSpan.style.cssText = 'flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'; // NEW
                    const statusSpan = document.createElement('span'); statusSpan.textContent = ' · ' + object.operation; statusSpan.style.cssText = 'flex:0 0 auto;white-space:nowrap;'; // NEW
                    entry.append(nameSpan, statusSpan); // NEW
                    const detail = review?.details.find(item => item.key === object.key);
                    appendDetails(section, detail); // CHANGE
                }
                (queue ? queue.detail : panel).appendChild(section);
                if (queue && (group.canKeep || group.canReject)) note(section, 'Decision covers ' + group.objects.length + (group.objects.length === 1 ? ' object' : ' objects') + ' in this group.').style.fontWeight = '600';
                if (group.canKeep) button(section, 'Keep changes', () => beginDecision('keep', { reviewIds: group.reviewIds }), 'open', busy ? 'Wait for the current review operation to finish.' : 'Preview keeping this group’s shared changes.').disabled = busy; // NEW // CHANGE: P2 tooltip scope and prerequisites.
                if (group.canKeep || group.canReject) { const reject = button(section, 'Reject and revert', () => beginDecision('reject', { reviewIds: group.reviewIds }), 'danger', busy ? 'Wait for the current review operation to finish.' : !group.canReject ? group.rejectionReason || 'This group cannot be rejected.' : 'Preview rejecting and reverting this group’s eligible changes.'); reject.disabled = busy || !group.canReject; if (group.rejectionReason) note(section, group.rejectionReason); for (const id of group.authorUserIds || []) { const name = group.authorNames?.[id] || id, duplicate = (group.authorUserIds || []).some(other => other !== id && group.authorNames?.[other] === name); button(section, 'Reject unreviewed changes from ' + name + (duplicate ? ' (' + id + ')' : ''), () => beginDecision('reject', { authorUserId: id }), 'danger', busy ? 'Wait for the current review operation to finish.' : 'Preview rejection of unreviewed changes from ' + name + '.').disabled = busy; } } // CHANGE: button labels and selected author IDs stay aligned even when names repeat or attribution order differs. // CHANGE: P2 tooltip scope and prerequisites.
                else if (group.rejectionReason) note(section, group.rejectionReason); // NEW
            }
            if (!visible.length) note(panel, 'No incoming differences.');
            const apply = button(panel, selection ? 'Refresh related changes' : 'Refresh All', refresh, 'open', busy ? 'Wait for the current review operation to finish.' : !review ? 'Load the incoming-change review first.' : !visible.some(group => group.pendingView !== false) ? 'No incoming view changes need refreshing.' : selection ? 'Refresh incoming changes for the selected objects in your local view.' : 'Refresh incoming changes for all objects in your local view.'); // CHANGE: explicit action semantics. // CHANGE: P2 tooltip scope and prerequisites.
            apply.disabled = busy || !review || !visible.some(group => group.pendingView !== false); // CHANGE: refresh is local; shared decisions have separate controls.
            if (continuation) { const next = button(panel, continuation.label || 'Open fresh editor', async () => { const action = continuation; if (!action.isCurrent()) throw new Error('The editor or author changed.'); await action.run(); close(true); }, 'open', busy ? 'Wait for the current review operation to finish.' : !review || visible.length ? 'Resolve the remaining incoming changes before opening a fresh editor.' : !continuation.isCurrent() ? 'The editor or author changed; reopen the editor.' : 'Open a fresh editor using the resolved incoming changes.'); next.disabled = busy || !review || !!visible.length || !continuation.isCurrent(); } // CHANGE // CHANGE: explicit action semantics. // CHANGE: P2 tooltip scope and prerequisites.
            button(panel, 'Close', () => close(), 'close'); // CHANGE // CHANGE: explicit action semantics.
        }
        async function show(anchor, ids = null, pin = false, next = null) { // CHANGE
            if (busy) return; // NEW: keep the submitted review stable until acknowledgement or rollback.
            if (panel && pinned && pin && panel.__anchor === anchor) { close(); return; } // NEW
            close(); selection = ids; pinned = pin; continuation = next; // CHANGE
            panel = document.createElement('div'); panel.className = 'trellis-incoming-review'; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Incoming changes');
            panel.classList.add('trellis-surfaces'); // NEW: shared surface hierarchy.
            panel.__anchor = anchor; // NEW
            panel.style.cssText = 'position:fixed;z-index:10020;box-sizing:border-box;width:400px;max-width:calc(100vw - 16px);max-height:65vh;overflow:auto;background:var(--trellis-surface-base,#fff);color:var(--trellis-surface-ink,#111827);border:1px solid #b56a00;border-radius:7px;padding:10px;box-shadow:0 6px 18px #0003;font:12px Arial;line-height:1.5;'; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            if (continuation) panel.style.zIndex = '2147483150'; // CHANGE: recovery reviews must sit above the frozen domain dialog.
            positionPanel(); // CHANGE: use the same placement rule at opening and native resize.
            document.body.appendChild(panel); mark(panel); renderReview('Loading review…');
            panel.addEventListener('mouseenter', () => root.clearTimeout(hideTimer)); panel.addEventListener('mouseleave', scheduleHide);
            for (const event of ['pointerdown', 'mousedown', 'keydown', 'keypress', 'keyup']) panel.addEventListener(event, value => { value.stopPropagation(); if (value.key === 'Escape') close(); });
            const captured = generation, result = await options.coordinate({ kind: 'review', groups: ids || undefined });
            if (!panel || captured !== generation) return;
            review = result; renderReview(''); // CHANGE
            if (pin) {
                const choice = panel.querySelector('.incoming-group-choice');
                (choice?.offsetWidth ? choice : panel.querySelector('button'))?.focus();
            }
        }
        function scheduleHide(event) {
            if (panel?.contains(event?.relatedTarget)) return;
            root.clearTimeout(hideTimer); hideTimer = root.setTimeout(() => { if (!pinned && !busy) close(); }, 90);
        }
        function bindBadge(element, ids) {
            element.__incomingGroups = ids; // NEW
            element.addEventListener('mouseenter', () => { if (!pinned) show(element, element.__incomingGroups).catch(error => options.status(error.message)); }); // CHANGE
            element.addEventListener('focus', () => { if (!pinned) show(element, element.__incomingGroups).catch(error => options.status(error.message)); }); // CHANGE
            element.addEventListener('mouseleave', scheduleHide);
            for (const type of ['pointerdown', 'mousedown', 'mouseup', 'keydown', 'keypress', 'keyup']) element.addEventListener(type, event => event.stopPropagation());
        }
        function render() {
            if (!graph.container) return;
            if (!toolbar) {
                toolbar = document.createElement('div'); toolbar.style.cssText = 'position:absolute;right:12px;top:8px;z-index:25;'; toolbar.dataset.incomingToolbar = ''; graph.container.appendChild(toolbar);
            }
            const visibleGroups = groups.filter(group => group.manual !== false); // NEW
            toolbar.hidden = !visibleGroups.length; // CHANGE
            const total = new Set(visibleGroups.flatMap(group => group.objects.map(object => object.key))).size; // CHANGE
            const all = toolbar.firstElementChild || button(toolbar, '', event => show(event.currentTarget, null, true), 'open'); // CHANGE // CHANGE: explicit action semantics.
            const label = total + (total === 1 ? ' changed object' : ' changed objects') + (groups.some(group => group.structural) ? ' · structural changes' : ''); // CHANGE
            if (all.textContent !== label) all.textContent = label; all.setAttribute('aria-label', 'Review all incoming changes: ' + label); // CHANGE
            if (!layer) { layer = document.createElement('div'); layer.dataset.incomingBadges = ''; layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:21;'; graph.container.appendChild(layer); mark(layer); }
            const wanted = new Set(); // CHANGE
            function badgeFor(key, text, ids, left, top, label) { // NEW
                wanted.add(key); let badge = badges.get(key);
                if (!badge) { badge = button(layer, text, event => show(event.currentTarget, event.currentTarget.__incomingGroups, true), 'open'); badge.style.cssText += 'position:absolute;pointer-events:auto;border:1px solid #b56a00;background:var(--trellis-surface-inset,#fff4df);color:#8a5000;border-radius:7px;padding:3px 7px;font:12px Arial;'; bindBadge(badge, ids); badges.set(key, badge); } // CHANGE // CHANGE: explicit action semantics.
                badge.__incomingGroups = ids; if (badge.textContent !== text) badge.textContent = text;
                badge.setAttribute('aria-label', label);
                if (badge.style.left !== left + 'px') badge.style.left = left + 'px'; if (badge.style.top !== top + 'px') badge.style.top = top + 'px';
                return badge;
            }
            const clusters = new Map(), controller = graph.__trellisModules?.clusters, pendingObjects = new Map(groups.flatMap(group => group.objects.map(object => [object.key, object]))); // CHANGE
            for (const group of visibleGroups) for (const object of group.objects) { // CHANGE
                const [page, id] = JSON.parse(object.key); if (page !== pageId() && !(page === '' && (ui.pages?.length || 1) === 1)) continue; // CHANGE
                const cell = graph.getModel?.().getCell(id), state = cell && graph.view?.getState(cell); // CHANGE
                let owner = cell, ancestor = object; const visited = new Set(); // NEW: added descendants have no native cell until refreshed.
                while (!owner && ancestor?.parent && !visited.has(ancestor.parent)) { visited.add(ancestor.parent); owner = graph.getModel?.().getCell(ancestor.parent); ancestor = pendingObjects.get(JSON.stringify([page, ancestor.parent])); }
                const cluster = owner && controller?.getCluster(owner); // CHANGE
                if (cluster) { const entry = clusters.get(cluster.id) || { cluster, groups: new Set(), objects: new Set() }; entry.groups.add(group.id); entry.objects.add(object.key); clusters.set(cluster.id, entry); }
                if (!state) continue;
                const badge = badgeFor('object:' + object.key, object.operation === 'deleted' ? '−' : '↻', [group.id], state.x + state.width - 10, state.y - 10, caption(object) + ': incoming ' + object.operation + '; review related changes'); // CHANGE: badges and review entries share readable names.
                badge.style.borderRadius = '50%'; badge.style.width = badge.style.height = '20px'; badge.style.padding = '0'; // NEW
                badge.dataset.incomingObject = object.key; // CHANGE
                graph.__trellisOverlayViewport?.pin(badge, state.x + state.width, state.y);
            }
            for (const entry of clusters.values()) {
                const visible = entry.cluster.modules.map(cell => ({ cell, state: graph.view?.getState(cell) })).filter(item => item.state);
                const anchor = visible.find(item => item.cell.getAttribute?.('garden_module') === '1') || visible[0]; if (!anchor) continue;
                const ids = [...entry.groups], badge = badgeFor('cluster:' + entry.cluster.id, entry.objects.size + (entry.objects.size === 1 ? ' change' : ' changes'), ids, anchor.state.x, anchor.state.y - 26, 'Review cluster changes: ' + entry.objects.size + ' changed objects'); // CHANGE
                badge.dataset.incomingCluster = entry.cluster.id; // CHANGE
                graph.__trellisOverlayViewport?.pin(badge, anchor.state.x, anchor.state.y);
            }
            for (const [key, badge] of badges) if (!wanted.has(key)) { badge.remove(); badges.delete(key); } // NEW
        }
        /** Convert only requested object XML into the native patch format; preserve the existing page/cell instances. */ // NEW
        function patchFor(changes) {
            for (const change of changes) if (change.xml) root.TrellisContentPolicy?.validateNode(root.mxUtils.parseXml(change.xml).documentElement); // NEW: validate the complete batch before any native decoder runs.
            const pages = Object.create(null); // CHANGE
            for (const change of changes) {
                const [page, id] = JSON.parse(change.key), target = ui.pages?.find(item => item.getId() === page) || (!page ? ui.currentPage : null);
                if (!target) throw new Error('The refreshed object page is unavailable.');
                const model = target === ui.currentPage ? graph.getModel() : new root.mxGraphModel(target.root), existing = model.getCell(id);
                const cells = (pages[target.getId()] ||= { cells: {} }).cells;
                if (!change.xml) { (cells.r ||= []).push(id); continue; }
                const node = root.mxUtils.parseXml(change.xml).documentElement, raw = node.nodeName === 'mxCell' ? node : node.getElementsByTagName('mxCell')[0]; // CHANGE
                if (!raw) throw new Error('The incoming object has no native cell.'); // NEW
                const links = Object.fromEntries(['parent', 'source', 'target'].map(attribute => [attribute, raw.getAttribute(attribute)])); // NEW: decodeCell removes mxCell from an XML wrapper.
                for (const attribute of Object.keys(links)) raw.removeAttribute(attribute); // NEW: references are restored below, including cells inserted in this same patch.
                const decoder = new root.mxCodec(node.ownerDocument), cell = decoder.decodeCell(node, false); // CHANGE
                for (const [attribute, value] of Object.entries(links)) cell[attribute] = value ? model.getCell(value) || { getId: () => value } : null; // CHANGE
                if (existing) {
                    const diff = ui.diffCell(existing, cell);
                    if (diff.parent != null) diff.previous = change.previous || '';
                    (cells.u ||= Object.create(null))[id] = diff; // CHANGE
                } else (cells.i ||= []).push(ui.getJsonForCell(cell, change.previous ? { getId: () => change.previous } : { getId: () => '' }));
            }
            return { u: pages };
        }
        async function refresh({ automatic = false, ids = null } = {}) { // CHANGE
            if (busy || !review && !automatic) return; // CHANGE
            const capturedGeneration = generation;
            const selectedGroups = ids || selection, currentReview = automatic ? await options.coordinate({ kind: 'review', groups: ids }) : review; // NEW
            if (automatic && (panel || busy || capturedGeneration !== generation || currentReview.groups.some(group => group.manual !== false))) return; // NEW: role/policy changes may have moved a group back into manual review.
            busy = true; renderReview(''); // CHANGE
            const saveBarrier = options.beginRefresh?.(); // NEW
            let rollback = null, thaw = () => {}, appliedFile = null, beforeApplyModified = false, waitingForAck = false; // CHANGE
            try {
                await (saveBarrier ? saveBarrier.settle() : options.settle()); // CHANGE
                if (capturedGeneration !== generation) return;
                const result = await options.coordinate({ kind: 'prepare-refresh', groups: selectedGroups || undefined, token: currentReview.token, blockedTargets: options.blockedTargets(), automatic }); // CHANGE: the server rechecks automatic eligibility after the preview.
                if (result.ok === false) { if (!automatic) { review = result.review; renderReview(result.reason); } return; } // CHANGE
                if (!result.changes.length) { renderReview('These groups are blocked by an active edit. Finish that edit before refreshing them.'); return; }
                thaw = options.freeze(currentReview.groups.flatMap(group => [...group.targets, ...group.keys])); // CHANGE
                const current = ui.getCurrentFile(), wasModified = current.isModified(), start = root.performance.now();
                appliedFile = current; // NEW
                beforeApplyModified = wasModified; // NEW
                const apply = () => {
                    if (result.structural) {
                        const previous = ui.getFileData(); rollback = () => options.applyXml(previous);
                        options.applyXml(result.xml);
                    } else {
                        const patch = patchFor(result.changes), originals = [];
                        const encoder = new root.mxCodec();
                        for (const change of result.changes) {
                            const [page, id] = JSON.parse(change.key), target = ui.pages.find(item => item.getId() === page) || ui.currentPage;
                            const model = target === ui.currentPage ? graph.getModel() : new root.mxGraphModel(target.root), cell = model.getCell(id);
                            const parent = cell && model.getParent(cell), index = parent && model.getIndex ? model.getIndex(cell) : parent?.getIndex?.(cell); // NEW
                            const previous = parent && index > 0 ? model.getChildAt(parent, index - 1)?.id : ''; // NEW
                            originals.push({ key: change.key, previous, xml: cell ? root.mxUtils.getXml(encodeObject(encoder, cell)) : null }); // CHANGE
                        }
                        rollback = () => current.patch([patchFor(originals)], null, false, false);
                        current.patch([patch], null, false, false);
                    }
                };
                options.applying(() => graph.__trellisLocalView ? graph.__trellisLocalView.apply(apply) : apply());
                current.setModified(wasModified); // NEW: remove refresh dirtiness synchronously; later unrelated edits must stay dirty while acknowledgement waits.
                options.observe?.(); // NEW: local claims compare against the actual display, including this provisional patch.
                waitingForAck = true; // NEW
                options.timing?.({ phase: 'canvas-refresh', durationMs: root.performance.now() - start, objects: result.changes.length });
                let acknowledged; // CHANGE: retry once to resolve an acknowledgement committed before a lost bridge reply.
                try { acknowledged = await options.coordinate({ kind: 'ack-refresh', receipt: result.receipt }); }
                catch (_) { acknowledged = await options.coordinate({ kind: 'ack-refresh', receipt: result.receipt }); } // NEW
                if (capturedGeneration !== generation || ui.getCurrentFile() !== current) { rollback = null; return; } // NEW: a delayed acknowledgement cannot mutate the next document.
                if (acknowledged.ok === false) throw new Error(acknowledged.reason);
                rollback = null; options.adopt(acknowledged.xml); setGroups(acknowledged.groups || []); // CHANGE
                if (!automatic) { if (result.skipped.length || continuation) { review = await options.coordinate({ kind: 'review', groups: selection || undefined }); renderReview(result.skipped.length ? result.skipped.length + ' groups remain blocked by active edits.' : 'Current changes reviewed. Open a fresh editor to continue.'); } else close(true); } // CHANGE
            } catch (error) {
                if (rollback && capturedGeneration === generation && ui.getCurrentFile() === appliedFile) { const modified = waitingForAck ? appliedFile.isModified() : beforeApplyModified; options.applying(() => graph.__trellisLocalView ? graph.__trellisLocalView.apply(rollback) : rollback()); appliedFile.setModified(modified); options.observe?.(); } // CHANGE: rollback preserves unrelated work entered during acknowledgement.
                renderReview('Refresh failed; changes remain pending. ' + error.message); // NEW
                options.status('Refresh failed; changes remain pending. ' + error.message);
            } finally { thaw(); saveBarrier?.finish(); busy = false; if (panel) renderReview(); } // CHANGE
        }
        /** Reuse scoped native patches, rollback and acknowledgement for unobtrusive updates. */ // NEW
        function updateAutomatically() { // NEW
            if (automaticTask) return automaticTask; // NEW
            if (panel || busy || options.blockedTargets?.().includes('*')) return Promise.resolve(); // NEW
            const ids = groups.filter(group => group.manual === false && group.pendingView !== false).map(group => group.id); // NEW
            if (!ids.length) return Promise.resolve(); // NEW
            const task = refresh({ automatic: true, ids }); automaticTask = task; task.finally(() => { if (automaticTask === task) automaticTask = null; }).catch(() => {}); return task; // NEW
        } // NEW
        function encodeObject(codec, cell) {
            const container = codec.document.createElement('root'); codec.encodeCell(cell, container, false); return container.firstChild;
        }
        function setGroups(next) {
            if (selection) { const keys = new Set(groups.filter(group => selection.includes(group.id)).flatMap(group => group.keys)); selection = next.filter(group => group.keys.some(key => keys.has(key))).map(group => group.id); } // NEW: follow a reviewed dependency group when its membership changes.
            const changed = JSON.stringify(groups) !== JSON.stringify(next); groups = next; render();
            if (changed && decision && !busy && !decision.notification) { decision.stale = true; renderReview('Changes updated. Refresh the preview before continuing.'); return; } // NEW
            if (changed && panel && !busy) {
                const captured = generation;
                review = null; renderReview('Changes updated. Review the latest details before refreshing.');
                options.coordinate({ kind: 'review', groups: selection || undefined }).then(result => { if (panel && captured === generation) { review = result; renderReview('Changes updated. Review the latest details before refreshing.'); } }).catch(error => options.status(error.message));
            }
            void updateAutomatically().catch(error => options.status(error.message)); // NEW
        }
        document.addEventListener('pointerdown', event => { if (panel && !panel.contains(event.target) && !event.target.closest?.('[data-incoming-object],[data-incoming-cluster],[data-incoming-toolbar]')) close(); }, true);
        graph.view?.addListener && ['scale', 'translate', 'scaleAndTranslate'].forEach(event => graph.view.addListener(event, render));
        ui.editor.addListener?.('pageSelected', render);
        root.addEventListener?.('resize', positionPanel); ui.destroyFunctions?.push(() => root.removeEventListener?.('resize', positionPanel)); // NEW
        graph.getModel?.().addListener?.('change', render);
        return { setGroups, render, updateAutomatically, showNotification, reviewAll(anchor) { // CHANGE: notification details reuse the same trusted, accessible surface.
            if (panel && pinned && selection === null) { panel.querySelector('button')?.focus(); return Promise.resolve(); }
            return show(anchor || toolbar?.firstElementChild || graph.container, null, true);
        }, reviewTargets(targets, next, anchor) { // CHANGE
            const ids = groups.filter(group => targets.includes('*') || group.structural || [...group.targets, ...group.keys].some(key => targets.includes(key))).map(group => group.id); // CHANGE
            return show(anchor || toolbar?.firstElementChild || graph.container, ids, true, next); // CHANGE
        }, reset() { close(true); groups = []; badges.clear(); layer?.remove(); toolbar?.remove(); layer = toolbar = null; }, getGroups: () => groups, patchFor }; // CHANGE
    }
    root.TrellisIncomingChanges = Object.freeze({ create });
})(typeof window !== 'undefined' ? window : globalThis);
