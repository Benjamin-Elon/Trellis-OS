/** NEW: Project-based Events & courses. Existing Exchange, journal media and chat remain the hosts. */
(function (root) {
    'use strict';
    const C = root.TrellisEventsCore, id = () => root.crypto.randomUUID(), scriptUrl = document.currentScript?.src || new URL('plugins/garden_planner_plugins/Trellis_Events.js', document.baseURI).href; // CHANGE
    const n = (tag, text, className) => { const value = document.createElement(tag); if (text != null) value.textContent = text; if (className) value.className = className; return value; }; // NEW
    function button(label, action, variant = 'neutral', tooltip) { const value = n('button', label); value.type = 'button'; if (tooltip) value.title = tooltip; root.Trellis?.ui?.applyButtonStyle?.(value, variant); value.addEventListener('click', action); return value; } // NEW // CHANGE: P2 tooltip scope and prerequisites.
    function field(label, control) { const value = n('label', null, 'events-field'); value.append(n('span', label), control); return value; } // NEW
    function input(value = '', type = 'text') { const node = n('input'); node.type = type; node.value = value ?? ''; return node; } // NEW
    function select(options, value) { const node = n('select'); for (const option of options) { const entry = n('option', typeof option === 'string' ? option : option.name); entry.value = typeof option === 'string' ? option : option.id; node.append(entry); } if (value !== undefined) node.value = value; return node; } // NEW
    function rich(html) { const node = n('div', null, 'events-rich'); if (root.TrellisContentPolicy && root.DOMPurify) node.innerHTML = root.TrellisContentPolicy.richText(root.DOMPurify.sanitize(html || '')); else node.textContent = String(html || '').replace(/<[^>]*>/g, ''); return node; } // NEW
    const categoryName = value => ({ course: 'Course', workshop: 'Workshop', talk: 'Talk', tour: 'Garden tour', 'open-day': 'Open day', 'working-bee': 'Working bee', other: 'Other' }[value] || value); // NEW
    const price = value => value.price ? root.TrellisExchangeCore.formatMoney(value.price, value.currency) + (value.kind === 'offering' ? ' for the whole course' : ' per occurrence') : 'Free'; // NEW
    const scheduleText = (row, zone) => row.date + (row.endDate !== row.date ? ' – ' + row.endDate : '') + ' · ' + row.start + '–' + row.end + (zone ? ' · ' + zone : ''); // NEW
    function styles() { if (document.getElementById('trellis-events-styles')) return; const link = n('link'); link.id = 'trellis-events-styles'; link.rel = 'stylesheet'; link.href = new URL('../../styles/trellis-events.css', scriptUrl).href; document.head.append(link); } // CHANGE

    /** Resource navigation always passes through the native current-access check. */ // NEW
    async function openResource(ui, reference, close) {
        const target = await root.trellisEvents.resolveLink({ reference });
        if (target.kind === 'event') return root.TrellisInventories.openExchange({ ui, events: { projectId: target.projectId, id: target.eventId } });
        if (!ui || !root.TrellisGardenHome) throw Error('Open this resource from the main Trellis window.');
        if (close && close() === false) return;
        const pathKey = value => String(value || '').replace(/\\/g, '/'), current = ui.getCurrentFile?.()?.fileObject?.path;
        if (pathKey(current) !== pathKey(target.path) && !await root.TrellisGardenHome.openPath(ui, target.path, { diagramId: target.projectId })) return;
        if (target.pageId) { const page = ui.pages?.find(page => page.getId() === target.pageId); if (!page) throw Error('The linked page is not in your current view. Refresh project changes and try again.'); ui.selectPage(page); }
        if (target.objectId) { const graph = ui.editor.graph, cell = graph.getModel().getCell(target.objectId); if (!cell) throw Error('The linked object is not in your current view. Refresh project changes and try again.'); graph.setSelectionCell(cell); graph.scrollCellToVisible(cell); }
    }

    /** One mounted controller retains filters and drafts while other Exchange tabs are selected. */ // NEW
    async function mount({ view, panel, options = {}, preferredCurrency = () => null }) {
        styles(); panel.classList.add('trellis-events');
        const service = root.trellisEvents, nav = n('nav', null, 'events-nav'), contextBar = n('div'), body = n('div'), notice = n('p', null, 'events-muted'); panel.append(nav, contextBar, notice, body);
        let alive = true, ticket = 0, busy = false, recoveryTimer, searchTimer, editor = null, activeDialog, projectId, mode = 'browse', manageTab = 'courses', manageRows = [], metadata, credentials, selectedBrowseId, selectedBrowseProject, filters = {}, pendingOperation = null;
        const previews = new Map(), detailRequests = new WeakMap(), browseButton = button('Browse', () => void navigate(() => browse())), manageButton = button('Manage', () => void navigate(() => manage())); // CHANGE
        nav.setAttribute('aria-label', 'Events & courses'); nav.append(browseButton, manageButton);
        function valid(version) { return alive && !view.isClosed() && (version === undefined || version === ticket); }
        function report(error) { if (valid()) { view.status.textContent = error.message || String(error); view.status.style.color = 'var(--trellis-red,#b91c1c)'; view.status.setAttribute('role', 'alert'); } }
        function dirty() { return !!editor && !pendingOperation && JSON.stringify(editor.record) !== editor.saved; }
        async function call(method, payload = {}) { // CHANGE: discard private DOM immediately when current authorization is lost.
            try { return await service[method]({ ...payload, ...credentials }); }
            catch (error) { if (['EVENTS_ACCESS_REMOVED', 'JOURNAL_ACCESS_REMOVED', 'EVENTS_IDENTITY_CHANGED', 'JOURNAL_IDENTITY_CHANGED'].includes(error.code)) { activeDialog?.close(); editor = null; pendingOperation = null; ticket++; body.replaceChildren(note('Your access changed. Reopen Events & courses to check current permissions.')); contextBar.replaceChildren(); previews.clear(); } throw error; }
        }
        async function perform(action) { if (busy || !valid()) return; busy = true; panel.setAttribute('aria-busy', 'true'); view.status.textContent = ''; try { await action(); } catch (error) { report(error); } finally { busy = false; panel.removeAttribute('aria-busy'); } }
        function act(action) { return () => void perform(action); }
        function changed() {
            if (!editor || pendingOperation) return; clearTimeout(recoveryTimer); const current = editor, ownerId = projectId;
            recoveryTimer = root.setTimeout(() => { if (valid() && editor === current && dirty()) void call('recovery', { projectId: ownerId, id: current.record.id, draft: { record: current.record }, expectedRevision: current.revision }).catch(report); }, 700);
            const label = body.querySelector('[data-events-save-state]'); if (label) label.textContent = dirty() ? 'Unsaved changes' : 'Saved';
            body.querySelectorAll('[data-events-saved-only]').forEach(control => { control.disabled = !editor.revision || dirty() || !!pendingOperation || control.dataset.eventsArchived === 'true'; }); // NEW
        }
        async function clearRecovery(ownerId, recordId) { clearTimeout(recoveryTimer); await call('recovery', { projectId: ownerId, id: recordId, clear: true }); }
        async function navigate(action) {
            if (busy) return false; // NEW: a slow read or submitted command cannot race a second navigation.
            if (dirty()) { if (!root.confirm('Discard unsaved changes to this course or event?')) return false; await clearRecovery(projectId, editor.record.id); }
            editor = null; pendingOperation = null; ticket++; await perform(action); return true;
        }
        function reset(nextMode) { ticket++; mode = nextMode; editor = null; pendingOperation = null; contextBar.replaceChildren(); body.replaceChildren(); notice.textContent = ''; browseButton.setAttribute('aria-selected', String(mode === 'browse')); manageButton.setAttribute('aria-selected', String(mode === 'manage')); }
        function heading(title, actions = []) { const row = n('div', null, 'events-heading'), tools = n('div', null, 'events-actions'); row.append(n('h3', title), tools); tools.append(...actions); return row; }
        function note(text) { return n('p', text, 'events-notice'); }
        function bind(control, read, write) { control.addEventListener('input', () => { write(read(control)); changed(); }); control.addEventListener('change', () => { write(read(control)); changed(); }); return control; }
        const textControl = (value, write, type = 'text') => bind(input(value, type), node => node.value, write);
        const numberControl = (value, write) => bind(input(value, 'number'), node => Number(node.value), write);
        function chooseControl(values, value, write) { const control = select(values, value); control.addEventListener('change', () => { write(control.value); changed(); }); return control; }

        /** Pending native work is never replayed with a fresh operation ID. */ // NEW
        async function mutate(payload, accepted) {
            if (pendingOperation) throw Error('Check the original change outcome before submitting another change.'); // NEW
            const ownerId = projectId, recordId = payload.record?.id || payload.newId || payload.id, version = ticket;
            payload = C.clone({ ...payload, projectId: ownerId, operationId: payload.operationId || id() }); // CHANGE: an uncertain submission retains its exact original values.
            let result;
            panel.inert = true; // NEW: edits during submission must not be mistaken for saved content.
            try {
                if (editor && editor.record.id === recordId) { await call('recovery', { projectId: ownerId, id: recordId, expectedRevision: editor.revision, draft: { ...(payload.record ? {} : { record: editor.record }), pendingOperation: payload.operationId, pendingCommand: payload } }); } // CHANGE: retain large outlines only once in protected recovery.
                pendingOperation = payload.operationId;
                try { result = await call('command', payload); } catch (error) {
                try { const known = await call('operationStatus', { projectId: ownerId, operationId: payload.operationId }); if (known.state !== 'unknown') result = known; } catch (_) {} // CHANGE
                if (!result && ['EVENTS_VALIDATION', 'EVENTS_INVALID_RECORD', 'EVENTS_ACCESS_REMOVED', 'EVENTS_NOT_FOUND', 'EVENTS_IDENTITY_CHANGED', 'JOURNAL_ACCESS_REMOVED', 'JOURNAL_IDENTITY_CHANGED', 'JOURNAL_REJECTED', 'INVALID_SCHEMA', 'INPUT_LIMIT'].includes(error.code)) { pendingOperation = null; throw error; } // CHANGE
                if (!result) result = { state: 'pending', reason: error.message }; // NEW
                }
            } finally { panel.inert = false; } // NEW
            async function finish(outcome) {
                if (outcome.state === 'accepted') {
                    await clearRecovery(ownerId, recordId); if (!valid(version)) return;
                    pendingOperation = null; if (editor) editor.saved = JSON.stringify(editor.record);
                    await accepted({ ...result, ...outcome, recordId: result.recordId || recordId });
                    return true;
                }
                if (outcome.state === 'rejected') { if (valid(version)) { pendingOperation = null; if (editor && editor.record.id === recordId) offerConflictReview(); } throw Error(outcome.reason || 'This record changed. Your work is preserved; review the latest saved version.'); } // CHANGE
                return false;
            }
            if (await finish(result) || !valid(version)) return;
            const pendingPanel = note('Saved on this device · waiting to send.'); // CHANGE: plain-language UI.
            pendingPanel.dataset.eventsDelivery = ''; // NEW
            const check = button('Check outcome', act(async () => { const result = await call('operationStatus', { projectId: ownerId, operationId: payload.operationId }); if (await finish(result)) pendingPanel.remove(); })); pendingPanel.append(n('br'), check); body.prepend(pendingPanel); // CHANGE
            pendingPanel.append(button('Retry original change', act(async () => { const result = await call('command', payload); if (await finish(result)) pendingPanel.remove(); }))); // NEW
            body.querySelectorAll('button,input,textarea,select,[contenteditable=true]').forEach(node => { if (node.closest('[data-events-delivery]')) return; if (node.hasAttribute('contenteditable')) node.contentEditable = 'false'; else node.disabled = true; }); // CHANGE: only outcome controls remain active on a submitted editor.
        }

        async function browse(route = {}) {
            const loadingScope = root.TrellisLoading?.begin('events-load', { owner: panel }); // NEW: explicit work owns temporary background scheduling.
            try { // NEW
                if (loadingScope) await loadingScope.ready; // NEW

            reset('browse'); const version = ticket, row = n('div', null, 'events-row events-filters');
            const communities = metadata.communities;
            const selectedCommunity = route.communityId || filters.communityId || communities[0]?.id;
            if (!selectedCommunity) { body.append(note('Join a community to browse published events and courses. Project owners and administrators can prepare activities in Manage.')); return; }
            filters.communityId = selectedCommunity;
            const community = select(communities, selectedCommunity), search = input(filters.search || ''), from = input(filters.from || '', 'date'), to = input(filters.to || '', 'date'), type = select([{ id: '', name: 'All activities' }, ...C.categories.map(id => ({ id, name: categoryName(id) }))], filters.category || ''), location = input(filters.location || ''), cost = select([{ id: '', name: 'Any' }, { id: 'free', name: 'Free' }, { id: 'paid', name: 'Paid' }], filters.cost || ''), format = select([{ id: '', name: 'Any location' }, { id: 'in-person', name: 'In-person' }, { id: 'online', name: 'Online' }], filters.mode || '');
            search.placeholder = 'Search events or courses'; location.placeholder = 'City or venue';
            row.append(field('Community', community), field('Search', search));
            const advanced = n('details'), extra = n('div', null, 'events-row');
            advanced.append(n('summary', 'More filters'), extra);
            for (const [label, control] of [['From', from], ['To', to], ['Type', type], ['Location', location], ['Format', format], ['Cost', cost]]) {
                extra.append(field(label, control)); if (control.value) advanced.open = true;
            }
            contextBar.append(row, advanced);
            const split = n('div', null, 'events-split'), list = n('section', null, 'events-panel events-list'), detail = n('section', null, 'events-panel'); split.append(list, detail); body.append(split);
            let query = 0;
            async function load() {
                if (!valid(version)) return;
                const request = ++query;
                detailRequests.set(detail, (detailRequests.get(detail) || 0) + 1);
                list.replaceChildren(n('p', 'Checking upcoming activities…')); detail.replaceChildren();
                const loadingScope = root.TrellisLoading?.begin('events-load', { owner: panel }); // NEW: explicit work owns temporary background scheduling.
                try { // NEW
                    if (loadingScope) await loadingScope.ready; // NEW

                if (!valid(version) || request !== query) return;
                filters = { communityId: community.value, search: search.value, from: from.value, to: to.value, category: type.value, location: location.value, cost: cost.value, mode: format.value };
                const result = await call('list', { scope: 'community', communityId: community.value, filters }); if (!valid(version) || request !== query) return;
                list.replaceChildren(n('h4', 'Upcoming activities · ' + result.rows.length + ' results')); detail.replaceChildren(n('p', 'Select an activity to see its full details.'));
                notice.textContent = result.complete ? '' : 'Some activity information is still arriving. Refresh to check for more results.';
                async function choose(item) { if (request !== query || !valid(version)) return; selectedBrowseId = item.id; selectedBrowseProject = item.projectId; list.querySelectorAll('[data-event-id]').forEach(node => node.setAttribute('aria-pressed', String(node.dataset.eventId === item.id))); await showPublished(detail, item, version, community.value); }
                for (const item of result.rows) {
                    const card = button('', act(() => choose(item))); card.classList.add('events-card'); // CHANGE: retain the factory's semantic button classes.
                    card.dataset.eventId = item.id; // CHANGE
                    card.append(n('strong', item.title), n('span', categoryName(item.category) + (item.repeating ? ' · Repeating event' : '')), n('span', scheduleText(item.matchingOccurrence)), n('span', (item.location.mode === 'online' ? 'Online' : item.location.city || item.location.venue) + ' · ' + price(item)), n('span', item.registration === 'drop-in' ? 'Drop-in' : item.remaining + ' places shown · Contact organiser to confirm', 'events-muted')); list.append(card);
                }
                if (!result.rows.length) list.append(n('p', 'No published activities match these filters.'));
                const linked = request === 1 && route.id && route.projectId;
                const chosen = result.rows.find(item => linked ? item.id === route.id && item.projectId === route.projectId :
                    item.id === selectedBrowseId && item.projectId === selectedBrowseProject) || (!linked && result.rows[0]);
                if (chosen) await choose(chosen);
                else if (linked) await showPublished(detail, { id: route.id, projectId: route.projectId }, version, community.value);
                } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
            }
            for (const control of [community, from, to, type, cost, format]) control.addEventListener('change', () => { clearTimeout(searchTimer); void load().catch(report); });
            for (const control of [search, location]) control.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = root.setTimeout(() => void load().catch(report), 250); });
            row.append(button('Refresh', act(load)), button('Clear filters', act(async () => {
                clearTimeout(searchTimer);
                for (const control of [search, from, to, type, location, format, cost]) control.value = '';
                advanced.open = false;
                await load();
            }))); await load();
            } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
        }
        async function showPublished(target, item, version) {
            const request = (detailRequests.get(target) || 0) + 1; detailRequests.set(target, request); // NEW
            const result = await call('read', { projectId: item.projectId, id: item.id }); if (!valid(version) || detailRequests.get(target) !== request) return; // CHANGE
            const record = result.record; target.replaceChildren(heading(record.title, [button('Contact organiser', act(async () => { const conversation = await call('contact', { projectId: item.projectId, id: item.id }); await root.TrellisMemberHub.open(options.ui, { ...conversation, view: 'conversation' }); }), 'open')]));
            target.append(n('p', record.registration === 'drop-in' ? 'Drop in without registering.' : 'Message the organiser to request a place. Wait for their confirmation before attending.'), n('p', 'Organiser: ' + (item.projectName || 'Project team')), n('p', record.description), n('p', price(record) + ' · ' + record.location.venue), n('p', record.instructors || ''), n('p', 'Times shown in ' + record.timeZone, 'events-muted'));
            if (record.state !== 'scheduled') target.append(note(record.state === 'cancelled' ? 'This activity has been cancelled.' : 'This activity is archived.'));
            const renderContext = { projectId: item.projectId, id: item.id, manage: false };
            if (record.kind === 'offering') record.outline.sessions.forEach((session, index) => {
                const occurrence = record.occurrences.find(row => row.sessionId === session.id), section = n('details'); section.open = index === 0;
                section.append(n('summary', (index + 1) + '. ' + session.title), n('p', scheduleText(occurrence) + (occurrence.cancelled ? ' · Cancelled' : '')));
                let loaded = false; const show = () => { if (!loaded && section.open) { loaded = true; renderOutline(section, session, renderContext); } }; section.addEventListener('toggle', show); target.append(section); show();
            });
            else { renderOutline(target, record, renderContext); const schedule = n('details'); schedule.append(n('summary', record.occurrences.length > 1 ? 'All dates (' + record.occurrences.length + ')' : 'Event date')); record.occurrences.forEach(row => schedule.append(n('p', scheduleText(row) + (row.venue ? ' · ' + row.venue : '') + (row.cancelled ? ' · Cancelled' : '')))); target.append(schedule); }
        }
        function renderOutline(host, outline, source) {
            host.append(rich(outline.notes)); const gallery = n('div', null, 'events-gallery'); host.append(gallery);
            for (const photo of outline.photos) {
                const figure = n('figure', null, 'events-photo'), image = n('img'); image.alt = photo.alt || photo.caption || 'Teaching image'; image.loading = 'lazy'; figure.append(image, n('figcaption', photo.caption)); gallery.append(figure);
                void call('media', { ...source, asset: photo.asset }).then(value => { if (valid() && image.isConnected) image.src = value.dataUrl; }).catch(() => { image.replaceWith(n('p', 'Image unavailable; it may still be arriving.', 'events-muted')); });
            }
            const resources = n('div', null, 'events-resources'); host.append(resources);
            for (const link of outline.links) {
                const row = n('div', null, 'events-resource');
                if (link.kind === 'trellis') row.append(button(link.label, () => void openResource(options.ui, link.reference, view.close).catch(report), 'open'), n('span', 'Trellis resource', 'events-badge')); // CHANGE: internal routing owns its navigation guard.
                else { const a = n('a', link.label); a.href = link.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; row.append(a, n('span', 'Website / email', 'events-badge')); }
                resources.append(row);
            }
        }
        async function manage(route = {}) {
            const loadingScope = root.TrellisLoading?.begin('events-load', { owner: panel }); // NEW: explicit work owns temporary background scheduling.
            try { // NEW
                if (loadingScope) await loadingScope.ready; // NEW

            reset('manage'); const version = ticket; projectId = route.projectId || projectId || metadata.projects[0]?.id; // CHANGE
            if (!projectId || !metadata.projects.some(row => row.id === projectId)) { body.append(note('Project owners and administrators can manage courses and events. Open or create a project in the project library to begin.')); return; }
            const projects = select(metadata.projects, projectId), row = n('div', null, 'events-row'); row.append(field('Project', projects)); projects.addEventListener('change', () => { const next = projects.value; void navigate(() => { projectId = next; return manage(); }); }); contextBar.append(row);
            const tabs = n('div', null, 'events-nav');
            for (const [key, name] of [['courses', 'Courses'], ['offerings', 'Offerings'], ['events', 'Events']]) { const control = button(name, () => void navigate(() => { manageTab = key; return manage(); })); control.setAttribute('aria-selected', String(manageTab === key)); tabs.append(control); }
            contextBar.append(tabs); const result = await call('list', { scope: 'manage', projectId }); if (!valid(version)) return; manageRows = result.rows; // CHANGE
            for (const queued of result.pending || []) { const banner = note('A saved change is waiting for delivery.'); banner.append(button('Check delivery', act(async () => { const outcome = await call('operationStatus', { projectId, operationId: queued.operationId }); if (outcome.state === 'accepted') await manage({ projectId, id: queued.recordId }); else if (outcome.state === 'rejected') { banner.textContent = outcome.reason || 'The change was rejected. Reopen the draft to review your saved work.'; } else notice.textContent = outcome.reason || 'Delivery is still pending. The original change remains queued.'; }))); body.append(banner); } // NEW
            if (!result.complete) notice.textContent = 'Some project information is still arriving. Refresh before making changes to unavailable records.';
            if (route.id) { const value = await call('read', { projectId, id: route.id, manage: true }); if (value.record.kind === 'course') return await courseEditor(value); return await activityView(value); }
            const matching = manageRows.filter(row => row.kind === ({ courses: 'course', offerings: 'offering', events: 'event' }[manageTab]));
            const actions = [button('Refresh', act(() => manage()))];
            if (manageTab === 'courses') actions.push(button('New course', act(() => courseEditor({ record: { kind: 'course', id: id(), title: '', description: '', sessions: [{ id: id(), title: '', notes: '', photos: [], links: [] }], archived: false }, revision: 0 })), 'add'));
            else if (manageTab === 'events') actions.push(button('New event', act(() => activityEditor({ record: newEvent(), revision: 0 })), 'add'));
            else actions.push(button('Schedule offering', act(() => chooseCourse()), 'add'));
            body.append(heading(manageTab === 'courses' ? 'Reusable courses' : manageTab === 'offerings' ? 'Scheduled offerings' : 'Community events', actions));
            const table = n('table', null, 'events-table'), head = n('tr'); for (const name of ['Title', 'Details', 'State', 'Actions']) head.append(n('th', name)); table.append(head);
            for (const item of matching) {
                const row = n('tr'), actions = n('td'); row.append(n('td', item.title), n('td', item.kind === 'course' ? item.sessionCount + ' sessions · Revision ' + item.revision : item.occurrences.length + ' date(s) · ' + price(item)), n('td', item.archived || item.state === 'archived' ? 'Archived' : item.state === 'cancelled' ? 'Cancelled' : item.published ? item.hasDraft ? 'Published · Draft changes' : 'Published' : 'Draft'), actions);
                actions.append(button('Open', act(async () => { const value = await call('read', { projectId, id: item.id, manage: true }); if (value.record.kind === 'course') await courseEditor(value); else await activityView(value); }), 'open')); table.append(row);
            }
            body.append(table); if (!matching.length) body.append(n('p', 'No ' + manageTab + ' yet.'));
            } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
        }

        /** Modal forms use the same controls and keep their draft until the operation is resolved. */ // NEW
        function dialog(title) {
            if (activeDialog) activeDialog.close();
            const previous = document.activeElement, overlay = n('div', null, 'events-dialog-overlay'), box = n('section', null, 'events-dialog'), content = n('div'), feedback = n('p'), footer = n('div', null, 'events-dialog-footer');
            box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', title);
            const close = () => { overlay.remove(); if (activeDialog?.overlay === overlay) activeDialog = null; previous?.focus?.(); };
            box.append(heading(title, [button('×', close, 'close')]), content, feedback, footer); footer.append(button('Cancel', close, 'close')); overlay.append(box); panel.append(overlay);
            overlay.addEventListener('keydown', event => {
                if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
                if (event.key === 'Tab') { const controls = [...box.querySelectorAll('button,input,textarea,select,[tabindex]')].filter(node => !node.disabled && !node.hidden); const first = controls[0], last = controls.at(-1); if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); } }
            });
            const instance = { overlay, box, content, feedback, footer, close, run: action => async () => { feedback.textContent = ''; try { await action(); } catch (error) { feedback.textContent = error.message; feedback.setAttribute('role', 'alert'); } } }; activeDialog = instance; box.querySelector('button').focus(); return instance;
        }
        /** Conflicting edits stay local until the manager explicitly reviews both versions. */ // NEW
        function offerConflictReview() {
            if (body.querySelector('[data-events-conflict]')) return;
            const banner = note('This draft has changed elsewhere. Review the latest version before saving.'); banner.dataset.eventsConflict = ''; // CHANGE: plain-language UI.
            banner.append(button('Review latest version', act(async () => {
                const local = editor, latest = await call('read', { projectId, id: local.record.id, manage: true });
                const modal = dialog('Review conflicting changes'), columns = n('div', null, 'events-form-grid');
                for (const [title, record] of [['Latest saved version', latest.record], ['Your local draft', local.record]]) { const section = n('section', null, 'events-panel'); section.append(n('h4', title)); reviewRecord(section, record); columns.append(section); }
                modal.content.append(note('Review both versions. Keeping your draft will replace the saved content on your next Save; participant lists remain separate.'), columns);
                modal.footer.append(button('Keep my draft after review', modal.run(async () => { if (editor !== local) return; local.revision = latest.revision; local.saved = JSON.stringify(latest.record); banner.remove(); modal.close(); local.redraw(); changed(); }), 'edit')); // CHANGE: rebuild controls from current permissions while retaining the dirty local draft.
            }))); body.prepend(banner);
        }
        function reviewRecord(host, record) { // NEW
            host.append(n('h4', record.title), n('p', record.description));
            if (record.occurrences) record.occurrences.forEach(row => host.append(n('p', scheduleText(row) + (row.cancelled ? ' · Cancelled' : ''))));
            for (const outline of record.kind === 'course' ? record.sessions : record.kind === 'offering' ? record.outline.sessions : [record]) { host.append(n('h4', outline.title)); renderOutline(host, outline, { projectId, id: record.id, manage: true }); }
        }
        async function startEditor(value, draw) {
            const version = ++ticket; editor = { record: C.clone(value.record), revision: value.revision, saved: JSON.stringify(value.record), metadata: value, generatedFor: JSON.stringify(value.record.recurrence || null), needsGenerate: false, redraw: () => draw(host) }; pendingOperation = null; // CHANGE: reuse each editor's rendering rules after a pending operation is resolved.
            body.replaceChildren(); const host = n('div'); body.append(host); draw(host);
            const recovery = await call('recovery', { projectId, id: value.record.id }); if (!valid(version) || !recovery.recovery) return;
            const saved = recovery.recovery, recovered = saved.draft.record || saved.draft.pendingCommand?.record || saved.draft; // CHANGE
            if (!recovered || recovered.id !== editor.record.id) return;
            const banner = note(saved.draft.pendingOperation ? 'A previously submitted change needs its delivery outcome checked.' : 'An unfinished draft is available on this computer.');
            banner.append(button('Restore draft', act(async () => {
                editor.record = C.clone(recovered); editor.revision = saved.expectedRevision; pendingOperation = saved.draft.pendingOperation || null; draw(host); banner.remove();
                if (pendingOperation) {
                    const outcome = await call('operationStatus', { operationId: pendingOperation, projectId, id: editor.record.id });
                    if (outcome.state === 'accepted') { await clearRecovery(projectId, editor.record.id); pendingOperation = null; const latest = await call('read', { projectId, id: editor.record.id, manage: true }); if (latest.record.kind === 'course') await courseEditor(latest); else await activityView(latest); }
                    else if (outcome.state === 'rejected') { pendingOperation = null; notice.textContent = outcome.reason || 'The change was rejected. Review the restored draft before saving.'; offerConflictReview(); } // CHANGE
                    else { // CHANGE: an unknown outcome never creates a new operation for the same submission.
                        notice.textContent = 'The original change still needs delivery confirmation.';
                        const retry = button('Check original change', act(async () => { pendingOperation = null; if (saved.draft.pendingCommand) await mutate(saved.draft.pendingCommand, async () => { const latest = await call('read', { projectId, id: editor.record.id, manage: true }); if (latest.record.kind === 'course') await courseEditor(latest); else await activityView(latest); }); else { pendingOperation = saved.draft.pendingOperation; notice.textContent = (await call('operationStatus', { projectId, operationId: pendingOperation })).state; } })); host.prepend(retry);
                        host.querySelectorAll('input,textarea,select').forEach(node => { node.disabled = true; });
                    }
                }
                if (!pendingOperation && saved.expectedRevision !== value.revision) offerConflictReview(); // NEW
            })), button('Discard recovery', act(async () => { await clearRecovery(projectId, value.record.id); banner.remove(); }), undefined, "Discard the recovered unsaved event or course draft.")); // CHANGE: P2 tooltip scope and prerequisites.
            body.prepend(banner);
        }
        function editorFooter(host, saveAction) {
            const footer = n('div', null, 'events-sticky-actions'), state = n('span', dirty() ? 'Unsaved changes' : 'Saved'); state.dataset.eventsSaveState = '';
            const actions = n('div', null, 'events-actions'); actions.append(button('Cancel', () => void navigate(() => manage()), 'close'), button('Save draft', act(saveAction), 'add', "Save this course or activity draft without publishing it.")); // CHANGE: P2 tooltip scope and prerequisites.
            footer.append(state, actions); host.append(footer);
        }
        function outlineEditor(host, outline, source) {
            const notesField = n('div', null, 'events-field'), notes = n('div', null, 'events-notes'), bar = n('div', null, 'events-formatting');
            notes.contentEditable = 'true'; notes.setAttribute('role', 'textbox'); notes.setAttribute('aria-label', 'Brief notes'); notes.setAttribute('aria-multiline', 'true'); notes.innerHTML = rich(outline.notes).innerHTML;
            const edit = () => { outline.notes = rich(notes.innerHTML).innerHTML; changed(); };
            notes.addEventListener('input', edit); notes.addEventListener('blur', edit);
            for (const [label, command, argument] of [['Bold', 'bold'], ['Italic', 'italic'], ['Heading', 'formatBlock', 'h3'], ['List', 'insertUnorderedList']]) { const control = button(label, () => { notes.focus(); document.execCommand(command, false, argument); edit(); }); control.addEventListener('mousedown', event => event.preventDefault()); bar.append(control); }
            notesField.append(n('span', 'Brief notes'), bar, notes); host.append(notesField);
            const gallery = n('div', null, 'events-gallery'), picker = input('', 'file'); picker.accept = 'image/png,image/jpeg,image/webp'; picker.multiple = true; picker.hidden = true;
            host.append(n('h4', 'Images'), button('+ Add images', () => picker.click(), 'add'), picker, gallery);
            function drawPhotos() {
                gallery.replaceChildren();
                outline.photos.forEach((photo, index) => {
                    const tile = n('figure', null, 'events-photo'), image = n('img'); image.alt = photo.alt || 'Teaching image';
                    if (previews.has(photo.asset)) image.src = previews.get(photo.asset);
                    else void call('media', { ...source, asset: photo.asset, thumbnail: true }).then(value => { if (valid() && image.isConnected) { image.src = value.dataUrl; previews.set(photo.asset, value.dataUrl); } }).catch(() => { image.replaceWith(n('p', 'Image is still arriving.', 'events-muted')); });
                    const caption = textControl(photo.caption, value => { photo.caption = value; }), alt = textControl(photo.alt, value => { photo.alt = value; });
                    const tools = n('div', null, 'events-actions'); tools.append(button('↑', () => { if (index > 0) { outline.photos.splice(index - 1, 0, outline.photos.splice(index, 1)[0]); drawPhotos(); changed(); } }), button('↓', () => { if (index + 1 < outline.photos.length) { outline.photos.splice(index + 1, 0, outline.photos.splice(index, 1)[0]); drawPhotos(); changed(); } }), button('Remove', () => { outline.photos.splice(index, 1); drawPhotos(); changed(); }, 'close'));
                    tile.append(image, field('Caption', caption), field('Image description', alt), tools); gallery.append(tile);
                });
            }
            picker.addEventListener('change', () => void perform(async () => {
                if (outline.photos.length + picker.files.length > 10) throw Error('Choose at most ten images per session.');
                for (const file of picker.files) { const normalized = await root.TrellisJournal.normalizePhoto(file), photo = await call('upload', { projectId, ...normalized }); outline.photos.push({ asset: photo.asset, thumbnail: photo.thumbnail, caption: '', alt: '' }); previews.set(photo.asset, normalized.thumbnail); }
                picker.value = ''; drawPhotos(); changed();
            })); drawPhotos();
            const resources = n('div', null, 'events-resources'); host.append(n('h4', 'Links'), button('+ Add link', () => addLink(outline, drawLinks), 'add'), resources);
            function drawLinks() { resources.replaceChildren(); outline.links.forEach((link, index) => { const row = n('div', null, 'events-resource'); row.append(n('span', link.label), n('span', link.kind === 'trellis' ? 'Trellis' : 'Website / email', 'events-badge'), button('Remove', () => { outline.links.splice(index, 1); drawLinks(); changed(); }, 'close')); resources.append(row); }); }
            drawLinks();
        }
        function addLink(outline, redraw) {
            const modal = dialog('Add a resource link'), label = input(), kind = select([{ id: 'web', name: 'Website or email' }, { id: 'trellis', name: 'Trellis project, page or object' }]), destination = n('div');
            modal.content.append(field('Label', label), field('Link type', kind), destination); let selectedReference, currentUrl;
            function web() { destination.replaceChildren(); const url = input(); url.placeholder = 'https://example.org or name@example.org'; destination.append(field('Address', url)); currentUrl = url; }
            async function internal() {
                destination.replaceChildren(); const projects = select(metadata.resourceProjects || metadata.projects), page = select([{ id: '', name: 'Whole project' }]), search = input(), objects = select([{ id: '', name: 'Project / selected page' }]); search.placeholder = 'Find an object by name';
                destination.append(field('Project', projects), field('Page', page), field('Search objects', search), field('Object', objects)); let request = 0;
                async function load() {
                    const loadingScope = root.TrellisLoading?.begin('events-load', { owner: panel }); // NEW: explicit work owns temporary background scheduling.
                    try { // NEW
                        if (loadingScope) await loadingScope.ready; // NEW
 if (!projects.value) return; const sequence = ++request, result = await call('resources', { projectId: projects.value, pageId: page.value, search: search.value }); if (activeDialog !== modal || sequence !== request) return; const selectedPage = page.value; page.replaceChildren(...select([{ id: '', name: 'Whole project' }, ...result.pages]).childNodes); page.value = selectedPage; objects.replaceChildren(...select([{ id: '', name: 'Project / selected page' }, ...result.objects.map(row => ({ id: JSON.stringify({ id: row.id, pageId: row.pageId }), name: row.name }))]).childNodes); update();                     } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
                }
                function update() { if (objects.value) { const selected = JSON.parse(objects.value); selectedReference = { kind: 'object', projectId: projects.value, pageId: selected.pageId, objectId: selected.id }; } else selectedReference = { kind: 'project', projectId: projects.value, ...(page.value ? { pageId: page.value } : {}) }; }
                projects.addEventListener('change', () => { page.value = ''; void load().catch(error => { modal.feedback.textContent = error.message; }); }); page.addEventListener('change', () => void load().catch(error => { modal.feedback.textContent = error.message; })); objects.addEventListener('change', update); search.addEventListener('input', () => void load().catch(error => { modal.feedback.textContent = error.message; })); await load();
            }
            kind.addEventListener('change', () => { if (kind.value === 'web') web(); else void internal().catch(error => { modal.feedback.textContent = error.message; }); }); web();
            modal.footer.append(button('Add link', modal.run(async () => {
                const value = kind.value === 'web' ? { label: label.value, kind: 'web', url: root.TrellisJournal.normalizeLink(currentUrl.value) || currentUrl.value } : { label: label.value, kind: 'trellis', reference: selectedReference };
                outline.links.push(C.links([value])[0]); redraw(); changed(); modal.close();
            }), 'add')); label.focus();
        }
        async function courseEditor(value) {
            let selected = 0;
            await startEditor(value, draw);
            function draw(host) {
                const course = editor.record; selected = Math.min(selected, course.sessions.length - 1); host.replaceChildren();
                const duplicate = button('Duplicate course', act(() => duplicateRecord(course, value.revision)), 'open'), schedule = button('Schedule offering', act(() => offeringFromCourse({ record: course, revision: editor.revision })), 'add'); duplicate.disabled = schedule.disabled = !editor.revision || dirty() || pendingOperation; schedule.disabled ||= course.archived;
                duplicate.dataset.eventsSavedOnly = schedule.dataset.eventsSavedOnly = ''; schedule.dataset.eventsArchived = String(course.archived); // NEW
                host.append(heading(course.title || 'New course', [duplicate, schedule]), note('Shared course draft · Project owners and administrators'));
                host.append(field('Course title', textControl(course.title, value => { course.title = value; })), field('Description', textControl(course.description, value => { course.description = value; })));
                const grid = n('div', null, 'events-editor-grid'), sessions = n('section', null, 'events-panel'), main = n('section', null, 'events-panel'), side = n('aside', null, 'events-panel'); grid.append(sessions, main, side); host.append(grid);
                sessions.append(n('h4', 'Sessions')); const list = n('ol', null, 'events-session-list'); sessions.append(list);
                course.sessions.forEach((session, index) => { const row = n('li'), choose = button((index + 1) + '. ' + (session.title || 'Untitled session'), () => { selected = index; draw(host); }); choose.setAttribute('aria-pressed', String(index === selected)); row.append(choose); list.append(row); });
                sessions.append(button('+ Add session', () => { course.sessions.push({ id: id(), title: '', notes: '', photos: [], links: [] }); selected = course.sessions.length - 1; changed(); draw(host); }, 'add'));
                const session = course.sessions[selected]; main.append(field('Session title', textControl(session.title, value => { session.title = value; }))); outlineEditor(main, session, { projectId, id: course.id, manage: true });
                const tools = n('div', null, 'events-actions'); tools.append(button('Move earlier', () => { if (selected) { course.sessions.splice(selected - 1, 0, course.sessions.splice(selected, 1)[0]); selected--; changed(); draw(host); } }), button('Move later', () => { if (selected + 1 < course.sessions.length) { course.sessions.splice(selected + 1, 0, course.sessions.splice(selected, 1)[0]); selected++; changed(); draw(host); } }), button('Remove session', () => { if (course.sessions.length > 1 && root.confirm('Remove this session from the course draft?')) { course.sessions.splice(selected, 1); changed(); draw(host); } }, 'close', "Remove this session from the course draft.")); main.append(tools); // CHANGE: P2 tooltip scope and prerequisites.
                side.append(n('h4', 'Course details'), n('p', metadata.projects.find(row => row.id === projectId)?.name), n('p', 'Saved revision ' + editor.revision), n('p', 'Existing offerings keep their published outline until you explicitly apply an update.'));
                const used = manageRows.filter(row => row.courseId === course.id); side.append(n('h4', 'Used by ' + used.length + ' offering(s)'));
                used.forEach(row => side.append(button(row.title + ' · Revision ' + row.courseRevision, () => void navigate(async () => activityView(await call('read', { projectId, id: row.id, manage: true }))), 'open')));
                if (course.archived) side.append(note('Archived course. Duplicate it to create a new teaching variant.'));
                if (editor.revision) side.append(button('Archive course', act(async () => { if (dirty()) throw Error('Save or discard your edits before archiving.'); await mutate({ kind: 'archive', id: course.id, expectedRevision: editor.revision }, async () => manage()); }), 'close', "Archive this course; save or discard its edits first.")); // CHANGE: P2 tooltip scope and prerequisites.
                editorFooter(host, async () => {
                    C.course(course);
                    await mutate({ kind: 'course.save', record: course, expectedRevision: editor.revision }, async () => { const latest = await call('read', { projectId, id: course.id, manage: true }); await courseEditor(latest); });
                });
            }
        }
        async function duplicateRecord(record, revision) {
            const nextId = id(); await mutate({ kind: record.kind === 'course' ? 'course.duplicate' : 'event.duplicate', id: record.id, newId: nextId, expectedRevision: revision }, async () => { const next = await call('read', { projectId, id: nextId, manage: true }); if (record.kind === 'course') await courseEditor(next); else await activityEditor(next); });
        }
        function commonActivity(kind) { return { kind, id: id(), title: '', description: '', category: kind === 'offering' ? 'course' : 'other', registration: kind === 'offering' ? 'required' : 'drop-in', capacity: kind === 'offering' ? 12 : null, price: 0, currency: preferredCurrency() || '', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, location: { mode: 'in-person', city: '', venue: '' }, instructors: '', state: 'scheduled' }; }
        function newEvent() { const record = commonActivity('event'), today = root.TrellisAllocationCore.dayAt(Date.now(), record.timeZone); return { ...record, notes: '', photos: [], links: [], recurrence: null, occurrences: [{ id: id(), date: today, endDate: today, start: '10:00', end: '12:00', venue: '', cancelled: false }] }; }
        async function chooseCourse() {
            const courses = manageRows.filter(row => row.kind === 'course' && !row.archived); if (!courses.length) throw Error('Create and save a reusable course first.');
            const modal = dialog('Schedule a course offering'), source = select(courses.map(row => ({ id: row.id, name: row.title }))); modal.content.append(field('Reusable course', source));
            modal.footer.append(button('Continue', modal.run(async () => { const course = await call('read', { projectId, id: source.value, manage: true }); modal.close(); await offeringFromCourse(course); }), 'add'));
        }
        async function offeringFromCourse(source) {
            const course = source.record, record = { ...commonActivity('offering'), title: course.title, description: course.description, category: course.sessions.length === 1 ? 'workshop' : 'course', courseId: course.id, courseRevision: source.revision, outline: C.clone(course), occurrences: course.sessions.map(session => ({ id: id(), sessionId: session.id, date: '', endDate: '', start: '10:00', end: '12:00', venue: '', cancelled: false })) };
            await activityEditor({ record, revision: 0 });
        }
        function dateFields(host, row, changedDate) {
            const grid = n('div', null, 'events-form-grid'), controls = {}; // CHANGE
            for (const [label, key, type] of [['Start date', 'date', 'date'], ['End date', 'endDate', 'date'], ['Starts', 'start', 'time'], ['Ends', 'end', 'time'], ['Venue override', 'venue', 'text']]) {
                const control = textControl(row[key] || '', value => { const previous = row.date; row[key] = value; if (key === 'date' && (!row.endDate || row.endDate === previous)) { row.endDate = value; if (controls.endDate) controls.endDate.value = value; } changedDate?.(); }, type); controls[key] = control; grid.append(field(label, control)); // CHANGE
            }
            host.append(grid);
        }
        function activityFields(host, record) {
            const grid = n('div', null, 'events-form-grid'); host.append(grid);
            grid.append(field('Title', textControl(record.title, value => { record.title = value; })), field('Activity type', chooseControl(C.categories.filter(key => record.kind === 'offering' ? ['course', 'workshop'].includes(key) : key !== 'course').map(key => ({ id: key, name: categoryName(key) })), record.category, value => { record.category = value; })), field('Instructors / hosts', textControl(record.instructors || '', value => { record.instructors = value; })));
            const description = n('textarea'); description.value = record.description; description.addEventListener('input', () => { record.description = description.value; changed(); }); host.append(field('Public description', description));
            const priceInput = numberControl(record.price, value => { record.price = value; });
            priceInput.min = '0';
            const currencyInput = textControl(record.currency, value => { record.currency = value.trim().toUpperCase(); });
            currencyInput.maxLength = 3;
            currencyInput.placeholder = 'Currency code';
            function updateStep() {
                priceInput.step = /^[A-Z]{3}$/.test(record.currency) ? String(1 / 10 ** root.TrellisExchangeCore.currencyDigits(record.currency)) : 'any';
            }
            currencyInput.addEventListener('input', updateStep);
            updateStep();
            grid.append(field('Timezone', textControl(record.timeZone, value => { record.timeZone = value; })), field('Format', chooseControl([{ id: 'in-person', name: 'In-person' }, { id: 'online', name: 'Online' }], record.location.mode, value => { record.location.mode = value; })), field('City', textControl(record.location.city, value => { record.location.city = value; })), field('Public venue / joining information', textControl(record.location.venue, value => { record.location.venue = value; })), field(record.kind === 'offering' ? 'Price for the whole course' : 'Price per occurrence', priceInput), field('Currency', currencyInput));
            const capacity = numberControl(record.capacity ?? 12, value => { record.capacity = value; }); grid.append(field('Capacity when registration is required', capacity)); capacity.disabled = record.registration === 'drop-in';
            if (record.kind === 'event') grid.append(field('Attendance', chooseControl([{ id: 'drop-in', name: 'Drop-in' }, { id: 'required', name: 'Registration required' }], record.registration, value => { record.registration = value; record.capacity = value === 'required' ? Number(capacity.value) || 12 : null; capacity.disabled = value === 'drop-in'; })));
            else host.append(n('p', 'One participant list and price cover the complete course.', 'events-muted'));
        }
        function shiftDay(date, offset) { const value = new Date(date + 'T12:00:00Z'); value.setUTCDate(value.getUTCDate() + offset); return value.toISOString().slice(0, 10); }
        function repeatFields(host, record, published) {
            const box = n('section', null, 'events-panel'), controls = n('div', null, 'events-row'), dates = n('div'); host.append(box); box.append(n('h4', 'Schedule'), controls, dates);
            const repeating = select([{ id: '', name: 'Does not repeat' }, { id: 'weekly', name: 'Every week' }, { id: 'biweekly', name: 'Every two weeks' }, { id: 'monthly', name: 'Monthly weekday' }], record.recurrence?.frequency || ''); repeating.disabled = published;
            controls.append(field('Repeats', repeating)); const ruleHost = n('div'); box.append(ruleHost);
            function drawRules() {
                ruleHost.replaceChildren();
                if (!record.recurrence) return;
                const row = n('div', null, 'events-row'); ruleHost.append(row);
                const rule = record.recurrence;
                for (const [label, key] of [['First date', 'start'], ['Last date', 'end']]) { const control = textControl(rule[key], value => { rule[key] = value; editor.needsGenerate = true; }, 'date'); control.disabled = published; row.append(field(label, control)); }
                const weekday = chooseControl(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((name, index) => ({ id: String(index), name })), String(rule.weekday), value => { rule.weekday = Number(value); editor.needsGenerate = true; }); weekday.disabled = published; row.append(field('Weekday', weekday));
                if (rule.frequency === 'monthly') { const ordinal = chooseControl([1, 2, 3, 4, 'last'].map(value => ({ id: String(value), name: value === 'last' ? 'Last' : String(value) })), String(rule.ordinal || 1), value => { rule.ordinal = value === 'last' ? value : Number(value); editor.needsGenerate = true; }); ordinal.disabled = published; row.append(field('Week of month', ordinal)); }
                const generate = button('Preview / generate dates', act(async () => {
                    const first = record.occurrences[0], old = new Map(record.occurrences.map(row => [row.date, row])), duration = Math.max(0, Math.round((Date.parse(first.endDate) - Date.parse(first.date)) / 86400000) || 0);
                    record.occurrences = C.generateOccurrences(rule, first.start, first.end, id).map(row => old.get(row.date) || { ...row, endDate: shiftDay(row.date, duration) }); editor.needsGenerate = false; editor.generatedFor = JSON.stringify(rule); changed(); drawDates();
                }), 'add'); generate.disabled = published; row.append(generate);
                if (published) ruleHost.append(note('The published repeating pattern is fixed. Create a new series for a different pattern. Individual dates can be rescheduled or cancelled.'));
            }
            function drawDates() {
                dates.replaceChildren();
                record.occurrences.forEach((row, index) => { const section = n('details'); section.open = record.occurrences.length === 1; section.append(n('summary', 'Occurrence ' + (index + 1) + ' · ' + scheduleText(row) + (row.cancelled ? ' · Cancelled' : ''))); dateFields(section, row); dates.append(section); });
            }
            repeating.addEventListener('change', () => { try { const first = record.occurrences[0]; C.assert(/^\d{4}-\d{2}-\d{2}$/.test(first.date), 'Choose a first date before setting a repeat pattern.'); record.recurrence = repeating.value ? { start: first.date, end: shiftDay(first.date, 28), frequency: repeating.value, weekday: new Date(first.date + 'T12:00:00Z').getUTCDay(), ...(repeating.value === 'monthly' ? { ordinal: 1 } : {}) } : null; if (!record.recurrence) record.occurrences = [first]; editor.needsGenerate = !!record.recurrence; changed(); drawRules(); drawDates(); } catch (error) { repeating.value = record.recurrence?.frequency || ''; report(error); } }); drawRules(); drawDates(); // CHANGE
        }
        async function activityEditor(value) {
            await startEditor(value, host => {
                const record = editor.record; host.replaceChildren(heading(value.revision ? 'Edit ' + record.title : record.kind === 'offering' ? 'Schedule a course offering' : 'Create an event'), note('Draft changes stay within the project until you publish them. Published outlines, images and links are visible to community browsers.'));
                activityFields(host, record);
                if (record.kind === 'offering') {
                    host.append(n('h4', 'Session dates'));
                    record.outline.sessions.forEach(session => { const section = n('section', null, 'events-panel'), row = record.occurrences.find(row => row.sessionId === session.id); section.append(n('h4', session.title)); dateFields(section, row); host.append(section); });
                    host.append(note('Teaching content comes from reusable course revision ' + record.courseRevision + '. Edit the course to change its outline.'));
                } else { repeatFields(host, record, value.hasPublished); outlineEditor(host, record, { projectId, id: record.id, manage: true }); }
                editorFooter(host, async () => {
                    const digits = root.TrellisExchangeCore.currencyDigits(record.currency);
                    if (Number(record.price.toFixed(digits)) !== record.price) throw Error('Enter the price in increments of ' + (1 / 10 ** digits) + ' ' + record.currency + '.');
                    if (editor.needsGenerate) throw Error('Preview the dates after changing the repeating schedule.');
                    C.normalize(record);
                    await mutate({ kind: record.kind === 'offering' ? 'offering.save' : 'event.save', record, expectedRevision: editor.revision }, async () => activityView(await call('read', { projectId, id: record.id, manage: true })));
                });
            });
        }
        async function activityView(value, selectedTab = 'schedule', selectedOccurrence) {
            const loadingScope = root.TrellisLoading?.begin('events-load', { owner: panel }); // NEW: explicit work owns temporary background scheduling.
            try { // NEW
                if (loadingScope) await loadingScope.ready; // NEW

            ticket++; editor = null; pendingOperation = null; const version = ticket, record = value.record; body.replaceChildren();
            const actions = [button('Edit details', act(() => activityEditor(value)), 'edit')];
            if (value.published) actions.push(button('Preview listing', act(async () => { const modal = dialog('Published listing'); await showPublished(modal.content, { id: record.id, projectId }, version); }), 'open'), button('Announce in chat', act(() => announcement(record.id)), 'open'));
            if ((!value.published || value.hasDraft) && record.state === 'scheduled') actions.push(button(value.published ? 'Publish changes' : 'Publish offering', act(async () => { await mutate({ kind: 'publish', id: record.id, expectedRevision: value.revision }, async outcome => { await activityView(await call('read', { projectId, id: record.id, manage: true })); if (outcome.announcementSuggested) await announcement(record.id); }); }), 'add', value.published ? 'Publish the current draft changes to this activity’s listing.' : 'Publish this offering.')); // CHANGE: P2 tooltip scope and prerequisites.
            if (record.kind === 'event') actions.push(button('Duplicate event', act(() => duplicateRecord(record, value.revision)), 'open'));
            body.append(heading(record.title, actions), n('span', value.published ? value.hasDraft ? 'Published · Draft changes' : 'Published' : 'Draft', 'events-badge ' + (value.published ? 'events-published' : '')));
            if (record.state !== 'scheduled') body.append(note(record.state === 'cancelled' ? 'This activity is cancelled.' : 'This activity is archived.'));
            if (record.kind === 'offering' && value.availableCourseRevision > record.courseRevision) {
                const banner = note('Course revision ' + value.availableCourseRevision + ' is available. This offering uses revision ' + record.courseRevision + '.'); banner.append(button('Review update', act(() => reviewUpdate(value)), 'open')); body.append(banner);
            }
            const tabs = n('div', null, 'events-nav'), content = n('div'); body.append(tabs, content);
            async function tab(key) {
                tabs.querySelectorAll('button').forEach(button => button.setAttribute('aria-selected', String(button.dataset.tab === key))); content.replaceChildren();
                if (key === 'settings') {
                    content.append(button('Edit details', act(() => activityEditor(value)), 'edit'));
                    for (const [kind, label] of [['cancel', 'Cancel activity'], ['archive', 'Archive activity'], ...(value.published ? [['withdraw', 'Withdraw listing']] : []), ...(!value.hasPublished ? [['remove', 'Delete unpublished draft']] : [])]) content.append(button(label, act(async () => { if (!root.confirm(label + '? Participant records and previously published history are retained.')) return; await mutate({ kind, id: record.id, expectedRevision: value.revision }, async outcome => { if (kind === 'remove') await manage(); else { await activityView(await call('read', { projectId, id: record.id, manage: true })); if (outcome.announcementSuggested) await announcement(record.id); } }); }), 'close', ({ cancel: 'Cancel this activity; participant records and previously published history are retained.', archive: 'Archive this activity; participant records and previously published history are retained.', withdraw: 'Withdraw this activity’s published listing; its history is retained.', remove: 'Delete this unpublished activity draft.' })[kind])); // CHANGE: P2 tooltip scope and prerequisites.
                } else if (key === 'participants') await participantView(content, value, selectedOccurrence);
                else if (key === 'outline') { content.append(note('Reusable course revision ' + record.courseRevision + '. Update it explicitly through the course library.')); for (const session of record.outline.sessions) { const section = n('details'); section.append(n('summary', session.title)); let shown = false; section.addEventListener('toggle', () => { if (section.open && !shown) { shown = true; renderOutline(section, session, { projectId, id: record.id, manage: true }); } }); content.append(section); } }
                else if (key === 'details') renderOutline(content, record, { projectId, id: record.id, manage: true });
                else {
                    content.append(n('p', record.description), n('p', price(record) + ' · ' + record.location.venue), n('p', record.instructors || ''), n('p', 'Times shown in ' + record.timeZone, 'events-muted'));
                    const table = n('table', null, 'events-table'), head = n('tr'); for (const name of ['Session / occurrence', 'Date and time', 'Venue', 'Actions']) head.append(n('th', name)); table.append(head);
                    record.occurrences.forEach((row, index) => { const tr = n('tr'), controls = n('td'), session = record.kind === 'offering' ? record.outline.sessions.find(session => session.id === row.sessionId) : null; tr.append(n('td', session?.title || 'Occurrence ' + (index + 1)), n('td', scheduleText(row) + (row.cancelled ? ' · Cancelled' : '')), n('td', row.venue || record.location.venue), controls); const edit = button('Edit occurrence', act(() => editOccurrence(value, row)), 'edit', "Edit this occurrence’s draft details."); edit.disabled = root.TrellisAllocationCore.calendarWindow(row.date, row.endDate, record.timeZone, row.start, row.end).closesAt <= Date.now(); edit.title = edit.disabled ? 'This occurrence’s editing window has closed.' : 'Edit this occurrence’s draft details.'; controls.append(edit); table.append(tr); }); content.append(table); // CHANGE: P2 tooltip scope and prerequisites.
                }
            }
            for (const [key, label] of [['schedule', 'Schedule'], ...(record.registration === 'required' ? [['participants', 'Participants']] : []), [record.kind === 'offering' ? 'outline' : 'details', record.kind === 'offering' ? 'Course outline' : 'Details'], ['settings', 'Settings']]) { const control = button(label, act(() => tab(key))); control.dataset.tab = key; tabs.append(control); }
            await tab(selectedTab);
            } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
        }
        async function editOccurrence(value, row) {
            const modal = dialog('Edit occurrence'), patch = { date: row.date, endDate: row.endDate, start: row.start, end: row.end, venue: row.venue || '', cancelled: row.cancelled }, scope = select([{ id: 'one', name: 'This occurrence' }, { id: 'future', name: 'This and remaining future occurrences' }], 'one');
            modal.content.append(field('Apply to', scope)); dateFields(modal.content, patch); const cancelled = input('', 'checkbox'); cancelled.checked = patch.cancelled; modal.content.append(field('Cancelled', cancelled));
            scope.addEventListener('change', () => modal.content.querySelectorAll('input[type=date]').forEach(node => { node.disabled = scope.value === 'future'; }));
            modal.footer.append(button('Save draft change', modal.run(async () => { patch.cancelled = cancelled.checked; const data = { ...patch }; if (scope.value === 'future') { delete data.date; delete data.endDate; } await mutate({ kind: 'occurrence.update', id: value.record.id, occurrenceId: row.id, scope: scope.value, patch: data, expectedRevision: value.revision }, async () => { modal.close(); await activityView(await call('read', { projectId, id: value.record.id, manage: true })); }); }), 'add', 'Save this occurrence change using the selected occurrence or future-occurrence scope.')); // CHANGE: P2 tooltip scope and prerequisites.
        }
        async function participantView(host, value, occurrenceId) {
            const loadingScope = root.TrellisLoading?.begin('events-load', { owner: panel }); // NEW: explicit work owns temporary background scheduling.
            try { // NEW
                if (loadingScope) await loadingScope.ready; // NEW

            const record = value.record;
            if (record.kind === 'event') {
                const occurrences = select(record.occurrences.map(row => ({ id: row.id, name: scheduleText(row) + (row.cancelled ? ' · Cancelled' : '') })), occurrenceId || record.occurrences[0].id); host.append(field('Occurrence', occurrences)); occurrenceId = occurrences.value;
                occurrences.addEventListener('change', act(() => { host.replaceChildren(); return participantView(host, value, occurrences.value); }));
            }
            const result = await call('roster', { projectId, id: record.id, occurrenceId }), list = result.record;
            if (!valid() || !host.isConnected) return;
            const add = button('+ Add participant', () => editParticipant(), 'add'); add.disabled = record.state !== 'scheduled'; host.append(heading('Participants · ' + list.participants.length + ' / ' + result.capacity, [add]), note('This participant list is private to project owners and administrators. Registration is managed by the organiser.'));
            const table = n('table', null, 'events-table'), head = n('tr'); for (const name of ['Name', 'Contact', 'Actions']) head.append(n('th', name)); table.append(head);
            for (const person of list.participants) { const tr = n('tr'), actions = n('td'); tr.append(n('td', person.name), n('td', person.contact), actions); actions.append(button('Edit', () => editParticipant(person), 'edit'), button('Remove', act(async () => { if (!root.confirm('Remove ' + person.name + ' from this participant list?')) return; await saveRoster(list.participants.filter(row => row.id !== person.id)); }), 'close', 'Remove ' + person.name + ' from this activity’s participant list.')); table.append(tr); } host.append(table); // CHANGE: P2 tooltip scope and prerequisites.
            async function saveRoster(participants, close) { await mutate({ kind: 'roster.save', record: { ...list, participants }, expectedRevision: result.revision }, async () => { close?.(); await activityView(await call('read', { projectId, id: record.id, manage: true }), 'participants', occurrenceId); }); }
            function editParticipant(person) {
                const modal = dialog(person ? 'Edit participant' : 'Add participant'), name = input(person?.name || ''), contact = input(person?.contact || ''); modal.content.append(field('Name', name), field('Contact (optional)', contact));
                modal.footer.append(button('Save participant', modal.run(async () => { const changed = { id: person?.id || id(), name: name.value, contact: contact.value }, participants = person ? list.participants.map(row => row.id === person.id ? changed : row) : [...list.participants, changed]; await saveRoster(participants, modal.close); }), 'add', "Save this participant in the activity’s roster.")); name.focus(); // CHANGE: P2 tooltip scope and prerequisites.
            }
            } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
        }
        async function reviewUpdate(value) {
            const source = await call('read', { projectId, id: value.record.courseId, manage: true }), modal = dialog('Review course revision ' + source.revision), old = value.record, schedule = source.record.sessions.map(session => C.clone(old.occurrences.find(row => row.sessionId === session.id) || { id: id(), sessionId: session.id, date: '', endDate: '', start: '10:00', end: '12:00', venue: '', cancelled: false }));
            modal.content.append(note('Review the revised outline and session dates. The participant list is retained. Applying creates a draft; publish it when ready.'));
            const removed = old.outline.sessions.filter(session => !source.record.sessions.some(row => row.id === session.id)); if (removed.length) modal.content.append(note('Removed sessions: ' + removed.map(row => row.title).join(', ')));
            source.record.sessions.forEach((session, index) => { const section = n('details'), previous = old.outline.sessions.find(row => row.id === session.id); section.open = !previous; section.append(n('summary', session.title + (previous ? '' : ' · Added session')), n('h4', 'Current outline')); if (previous) renderOutline(section, previous, { projectId, id: old.id, manage: true }); else section.append(n('p', 'New session')); section.append(n('h4', 'Revised outline')); renderOutline(section, session, { projectId, id: source.record.id, manage: true }); dateFields(section, schedule[index]); modal.content.append(section); }); // CHANGE
            modal.footer.append(button('Apply revision to draft', modal.run(async () => { await mutate({ kind: 'offering.applyRevision', id: old.id, courseRevision: source.revision, occurrences: schedule, expectedRevision: value.revision }, async () => { modal.close(); await activityView(await call('read', { projectId, id: old.id, manage: true })); }); }), 'add', "Apply the reviewed course revision and schedule to this offering draft.")); // CHANGE: P2 tooltip scope and prerequisites.
        }
        async function announcement(recordId) {
            const available = await call('announcementTargets', { projectId, id: recordId }), record = available.record, modal = dialog('Announce in chat'), target = select(available.targets.map(row => ({ id: row.id, name: row.label }))), message = n('textarea');
            const dates = record.occurrences.filter(row => !row.cancelled).slice(0, 4).map(row => scheduleText(row)).join('\n');
            message.value = (record.state === 'cancelled' ? 'Cancelled: ' : 'Upcoming: ') + record.title + '\n' + dates + (record.occurrences.length > 4 ? '\nMore dates in the listing.' : '') + '\n' + record.location.venue + '\n' + price(record) + '\n' + (record.registration === 'required' ? 'Contact the organiser to register.' : 'Drop-in attendance welcome.');
            modal.content.append(n('p', record.title), field('Post to', target), field('Message', message), note('View event — ' + record.title), n('p', 'The listing is already published. This message posts only when you choose Send.'));
            const operationId = id(); let attempted = false;
            const send = button('Send announcement', modal.run(async () => {
                const payload = { projectId, id: recordId, destination: target.value, text: message.value, operationId }; attempted = true;
                message.readOnly = true; target.disabled = true;
                try { const result = await call('announce', payload); modal.feedback.textContent = result.state === 'accepted' ? 'Announcement sent.' : 'Announcement queued. You can check delivery in Messages.'; send.disabled = true; }
                catch (error) { send.textContent = 'Retry original announcement'; throw error; }
            }), 'add', "Send this announcement to the selected conversation."); modal.footer.append(send); // CHANGE: P2 tooltip scope and prerequisites.
            message.addEventListener('input', () => { if (attempted) message.readOnly = true; });
        }
        async function open(route = {}) {
            if (!metadata) return;
            if (route.view === 'manage') return navigate(() => manage(route));
            if (route.id && route.projectId && !metadata.communities.length && metadata.projects.some(row => row.id === route.projectId)) return navigate(() => manage(route));
            return navigate(() => browse(route));
        }
        function dispose() { alive = false; ticket++; clearTimeout(recoveryTimer); clearTimeout(searchTimer); activeDialog?.close(); editor = null; pendingOperation = null; previews.clear(); body.replaceChildren(); }
        view.onClose(dispose); view.addDirty?.(dirty); view.onDiscard?.(() => { if (editor && dirty()) void clearRecovery(projectId, editor.record.id).catch(() => {}); });
        metadata = await service.status(); credentials = { expectedIdentityId: metadata.identityId, expectedGeneration: metadata.expectedGeneration }; if (!valid()) return { dirty: () => false, open: async () => {} };
        if (options.events?.view === 'manage') await manage(options.events); else await browse(options.events || {});
        return { dirty, open, dispose };
    }
    root.TrellisEvents = Object.freeze({ mount, openResource }); // NEW
})(typeof window !== 'undefined' ? window : globalThis);
