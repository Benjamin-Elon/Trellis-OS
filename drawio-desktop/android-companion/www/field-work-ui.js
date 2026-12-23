/** Touch-first work lists and task details. Domain edits remain owned by field-app and its offline queue. */ // NEW
import { compareAgenda, formatDay, planningLabel, planningWindow, plantingGroups, shiftDay, taskLocations, taskOutcomes, timeRange, weekDays, workGroups } from './field-work-model.js';

export function createWorkUI({ main, node, button, field, context, render, alerts }) { // NEW
    const states = new Map(), saving = new Set();
    let displayed = null, displayedPage = '', paint = 0;
    const outcomeText = { applied: 'Saved on desktop.', superseded: 'A newer change won this field conflict.', 'missing-object': 'Rejected: the original task no longer exists.', 'permission-rejected': 'Rejected: your current permissions do not allow this change.' };

    function stateFor(value = context()) { // NEW
        if (!value.record) return null;
        const key = value.identityId + ':' + value.record.work.diagramId + ':' + value.record.work.workerId;
        if (!states.has(key)) states.set(key, { key, date: value.day(), view: 'scheduled', query: '', location: '', hideCompleted: false, expanded: new Set(), detail: null, scroll: {} });
        return states.get(key);
    }

    /** Remember the actual displayed page, including when its next navigation state has already been selected. */ // NEW
    function remember() {
        if (displayed && context().visible) displayed.scroll[displayedPage] = window.scrollY;
    }

    function openTask(task) { // NEW
        remember();
        const state = stateFor(); state.detail = task.id; state.scroll[task.id] = 0;
        render();
    }

    function changeDate(state, date) { // NEW
        remember(); state.date = date; state.scroll.scheduled = state.scroll.unscheduled = 0;
        displayed = null; render();
    }

    /** Capture the record at gesture time; a late save must never apply to a different garden. */ // NEW
    async function progress(task, next, control) {
        const value = context(), key = stateFor(value).key + ':' + task.id;
        if (saving.has(key) || document.querySelector('dialog[open]')) return;
        saving.add(key); control.disabled = true;
        try {
            const save = () => value.editTask(task.id, 'progress', { state: next, completedDay: next === 'DONE' ? value.day() : null }, value.record);
            await (next === 'DONE' ? alerts.completeTask(task, save) : save());
        } finally {
            saving.delete(key);
            if (control.isConnected) control.disabled = task.canProgress === false || task.progress.state === next;
        }
    }

    function appendOutcomes(parent, record, taskId, compact = false) { // NEW
        const { pending, results } = taskOutcomes(record, taskId);
        if (pending.length) {
            const text = compact ? 'Saved locally · pending' : pending.every(item => (record.queued || []).includes(item.id)) ? 'Saved to sync outbox; awaiting desktop acknowledgment.' : 'Saved locally; awaiting transfer.';
            const notice = node('small', text); notice.className = 'work-pending'; parent.append(notice);
        }
        for (const result of results) {
            if (compact && result.status === 'applied') continue;
            const notice = node('small', compact ? 'Change needs attention · open details' : result.field + ': ' + (outcomeText[result.status] || 'Awaiting a recognized result.'));
            notice.className = result.status === 'applied' ? 'muted' : 'error'; parent.append(notice);
        }
    }

    function taskRow(task, groups, kind = 'scheduled') { // NEW
        const record = context().record, done = task.progress.state === 'DONE', row = node('div');
        row.className = 'work-task' + (done ? ' work-done' : ''); row.dataset.taskId = task.id;
        if (kind !== 'unscheduled' && kind !== 'legacy') {
            row.classList.add('work-timed'); // NEW
            const time = node('div', timeRange(task.schedule)); time.className = 'work-time';
            if (kind === 'catchup') time.prepend(node('small', formatDay(task.assignedDay)));
            row.append(time);
        }
        const open = button('', () => openTask(task)); open.className = 'work-task-open';
        const title = node('strong', task.title || 'Task'); open.append(title);
        const links = taskLocations(task, groups);
        open.append(node('span', links.map(link => link.label).join(', ') || 'No available location'));
        if (kind === 'unscheduled' || kind === 'legacy') open.append(node('small', 'Planning: ' + planningLabel(task, kind === 'legacy')));
        if (task.progress.state === 'DOING') { const doing = node('small', 'Doing'); doing.className = 'work-doing'; open.append(doing); }
        const count = alerts.taskAlertCount(task.id); // CHANGE
        if (count) { const badge = node('span', count + ' open alert' + (count === 1 ? '' : 's')); badge.className = 'work-alert-count'; open.append(badge); }
        appendOutcomes(open, record, task.id, true);
        const complete = button(done ? '✓' : '○', () => progress(task, 'DONE', complete)); complete.className = 'work-complete';
        complete.setAttribute('aria-label', done ? task.title + ' completed' : 'Mark ' + task.title + ' done');
        complete.disabled = done || task.canProgress === false || saving.has(stateFor().key + ':' + task.id);
        row.append(open, complete); return row;
    }

    function breakRow(item) { // NEW
        const row = node('div'); row.className = 'work-break'; row.dataset.breakId = item.id;
        row.append(node('span', timeRange(item)), node('strong', item.title || 'Break'));
        row.setAttribute('aria-label', 'Break · ' + timeRange(item)); return row;
    }

    function taskSection(parent, state, key, title, tasks, groups, kind, collapsed = false) { // NEW
        const section = node(collapsed ? 'details' : 'section'); section.className = 'work-section';
        const heading = node(collapsed ? 'summary' : 'h3', title + ' · ' + tasks.length); section.append(heading);
        if (collapsed) {
            section.open = state.expanded.has(key);
            section.addEventListener('toggle', () => { if (section.open) state.expanded.add(key); else state.expanded.delete(key); });
        }
        if (!tasks.length) section.append(node('p', 'No matching tasks.'));
        for (const task of tasks) section.append(taskRow(task, groups, kind));
        parent.append(section);
    }

    /** Important failures remain reachable even when a filter hides their task or the task has disappeared. */ // NEW
    function renderNotices(parent, record) {
        const taskIds = new Set(record.work.tasks.map(task => task.id)), notices = [];
        for (const operation of record.pending.operations) if (!taskIds.has(operation.taskId) && operation.field !== 'alert') notices.push('An edit to an unavailable task is saved locally and awaiting desktop validation: ' + operation.field + '.');
        for (const ack of record.work.acknowledgments) if (!taskIds.has(ack.taskId) && ['missing-object', 'permission-rejected', 'superseded'].includes(ack.status) && ack.field !== 'alert') notices.push(outcomeText[ack.status]);
        for (const task of record.work.tasks) {
            const failures = taskOutcomes(record, task.id).results.filter(result => result.status !== 'applied');
            if (failures.length) notices.push({ task, text: task.title + ': ' + failures.map(item => outcomeText[item.status] || 'Unrecognized save result.').join(' ') });
        }
        if (!notices.length) return;
        const section = node('details'); section.className = 'work-notices'; section.append(node('summary', 'Changes needing attention · ' + notices.length));
        for (const notice of notices) section.append(typeof notice === 'string' ? node('p', notice) : button(notice.text, () => openTask(notice.task)));
        parent.append(section);
    }

    function renderList(value, state) { // NEW
        const work = value.record.display || value.record.work;
        const gardenLine = node('div'); gardenLine.className = 'work-garden-line';
        const garden = node('select'); garden.setAttribute('aria-label', 'Garden');
        for (const record of value.works) garden.add(new Option(record.work.name || record.work.gardens[0]?.name || record.work.diagramId, record.work.diagramId));
        garden.value = work.diagramId; garden.onchange = () => { remember(); value.selectWork(garden.value); displayed = null; render(); };
        const freshness = node('details'); freshness.className = 'work-freshness';
        freshness.append(node('summary', value.record.pending.operations.length ? 'Saved locally · ' + value.record.pending.operations.length + ' pending' : 'No pending edits'));
        freshness.append(node('p', 'Package age: ' + Math.max(0, Math.floor((Date.now() - work.exportedAt) / 3600000)) + ' hours. Desktop acknowledgment confirms acceptance.'));
        const title = node('h2', 'My work'); title.className = 'work-list-title'; // NEW
        gardenLine.append(garden, freshness); main.append(gardenLine, title); // CHANGE
        const week = weekDays(state.date), calendar = node('div'); calendar.className = 'work-calendar';
        const heading = node('div'); heading.className = 'work-week-heading';
        const previous = button('‹', () => changeDate(state, shiftDay(state.date, -7))), next = button('›', () => changeDate(state, shiftDay(state.date, 7)));
        previous.setAttribute('aria-label', 'Previous week'); next.setAttribute('aria-label', 'Next week');
        heading.append(previous, node('strong', formatDay(week[0]) + ' – ' + formatDay(week[6])), button('Today', () => changeDate(state, value.day())), next);
        const days = node('div'); days.className = 'work-week-days';
        for (const date of week) {
            const control = button('', () => changeDate(state, date)); control.append(node('span', formatDay(date, { weekday: 'short' })), node('strong', String(Number(date.slice(-2)))));
            control.setAttribute('aria-label', formatDay(date, { weekday: 'long', day: 'numeric', month: 'long' })); control.setAttribute('aria-pressed', String(date === state.date));
            if (date === state.date) control.className = 'active'; days.append(control);
        }
        calendar.append(heading, days); main.append(calendar);
        const tabs = node('div'); tabs.className = 'work-tabs'; tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Work schedule');
        const controls = {};
        for (const choice of ['scheduled', 'unscheduled']) {
            const control = button('', () => { remember(); state.view = choice; displayed = null; render(); });
            control.id = 'work-' + choice; control.setAttribute('role', 'tab'); control.setAttribute('aria-selected', String(state.view === choice)); control.setAttribute('aria-controls', 'work-list');
            if (state.view === choice) control.className = 'active'; tabs.append(control); controls[choice] = control;
            control.tabIndex = state.view === choice ? 0 : -1; // NEW
            control.onkeydown = event => { // NEW: follow the standard two-tab keyboard interaction.
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                event.preventDefault(); const next = event.key === 'Home' ? 'scheduled' : event.key === 'End' ? 'unscheduled' : choice === 'scheduled' ? 'unscheduled' : 'scheduled';
                remember(); state.view = next; displayed = null; render(); document.getElementById('work-' + next)?.focus({ preventScroll: true });
            };
        }
        main.append(tabs);
        const tools = node('div'); tools.className = 'work-tools';
        const query = field('Search tasks', 'search'); query.input.placeholder = 'Search tasks'; query.input.value = state.query; query.input.className = 'search';
        const location = node('select'); location.setAttribute('aria-label', 'Planting group'); location.add(new Option('All planting groups', ''));
        const groups = plantingGroups(work);
        for (const group of [...groups.values()].sort((a, b) => a.label.localeCompare(b.label))) location.add(new Option(group.label, group.id));
        location.add(new Option('No available location', 'none'));
        if (state.location && state.location !== 'none' && !groups.has(state.location)) state.location = '';
        location.value = state.location;
        tools.append(query.wrap, location);
        const completed = field('Hide completed', 'checkbox'); completed.wrap.className = 'work-hide-completed'; completed.input.checked = state.hideCompleted;
        main.append(tools, completed.wrap); renderNotices(main, value.record);
        const list = node('section'); list.id = 'work-list'; list.setAttribute('role', 'tabpanel'); list.setAttribute('aria-labelledby', 'work-' + state.view); main.append(list);
        function draw() {
            const latest = context().record.display || context().record.work, model = workGroups(latest, state, value.day()); list.replaceChildren();
            const remaining = tasks => tasks.filter(task => task.progress.state !== 'DONE').length;
            controls.scheduled.textContent = 'Scheduled ' + remaining(model.scheduled);
            controls.unscheduled.textContent = 'Unscheduled ' + remaining([...model.within, ...model.past, ...model.undated, ...model.upcoming]);
            if (model.legacy) {
                controls.scheduled.textContent = 'Scheduled —'; controls.unscheduled.textContent = 'Unscheduled —'; // NEW: unavailable scheduling data must not look like a known zero count.
                list.append(node('p', 'Refresh field work from desktop to see assigned workdays and schedule times. This package only contains planning dates.'));
                taskSection(list, state, 'legacy', 'Tasks · scheduling unavailable', model.all, model.locations, 'legacy'); return;
            }
            if (state.view === 'scheduled') {
                // Catch-up is anchored to actual today, not to a future day selected for browsing. // NEW
                const catchup = model.catchup.filter(task => task.assignedDay !== state.date); // NEW: past-day browsing must not duplicate its agenda inside catch-up.
                if (catchup.length) taskSection(list, state, 'catchup', 'Earlier unfinished', catchup, model.locations, 'catchup', true); // CHANGE
                list.append(node('h3', formatDay(state.date, { weekday: 'long', day: 'numeric', month: 'long' })));
                const boards = new Set(model.scheduled.map(task => task.schedule?.boardId).filter(Boolean));
                const entries = [...model.scheduled.map(task => ({ ...task, kind: 'task' })), ...(latest.breaks || []).filter(item => item.assignedDay === state.date && boards.has(item.boardId)).map(item => ({ ...item, kind: 'break' }))].sort(compareAgenda);
                if (!model.scheduled.length) list.append(node('p', state.query || state.location ? 'No scheduled tasks match your filters.' : 'No tasks scheduled for this day. Check Unscheduled for available work.'));
                for (const entry of entries) list.append(entry.kind === 'break' ? breakRow(entry) : taskRow(entry, model.locations));
            } else {
                taskSection(list, state, 'within', 'Within planning window', model.within, model.locations, 'unscheduled');
                const hint = node('p', 'For ' + formatDay(state.date, { weekday: 'long', day: 'numeric', month: 'long' }) + ' · Ending soonest'); hint.className = 'muted work-window-hint'; list.prepend(hint);
                for (const [key, label] of [['past', 'Past planning window'], ['undated', 'Undated'], ['upcoming', 'Upcoming']]) taskSection(list, state, key, label, model[key], model.locations, 'unscheduled', true);
                const help = node('p', 'Planning dates help you find work. Schedule tasks on desktop.'); help.className = 'muted'; list.append(help);
            }
        }
        query.input.oninput = () => { state.query = query.input.value; draw(); };
        location.onchange = () => { state.location = location.value; draw(); };
        completed.input.onchange = () => { state.hideCompleted = completed.input.checked; draw(); };
        draw();
    }

    function renderDetail(value, state) { // NEW
        const record = value.record, work = record.display || record.work, task = work.tasks.find(item => item.id === state.detail);
        main.append(button('‹ Back to work', back)); // CHANGE
        if (!task || task.assignedToMe === false) { main.append(node('p', 'This task is no longer available in your work.')); return; }
        main.append(node('p', work.name || work.gardens[0]?.name || work.diagramId), node('h2', task.title));
        const alertCount = alerts.taskAlertCount(task.id); // NEW
        if (alertCount) { const badge = node('p', alertCount + ' open alert' + (alertCount === 1 ? '' : 's')); badge.className = 'work-alert-count'; main.append(badge); } // NEW
        const links = taskLocations(task, plantingGroups(work)); main.append(node('p', links.map(link => link.label).join(', ') || 'No available location'));
        const schedule = node('dl'); schedule.className = 'work-schedule-info';
        schedule.append(node('dt', 'Scheduled'), node('dd', work.agendaVersion === 1 ? task.assignedDay ? formatDay(task.assignedDay, { weekday: 'short', day: 'numeric', month: 'short' }) + ' · ' + timeRange(task.schedule) : 'Not assigned a workday' : 'Unavailable · refresh field work'));
        schedule.append(node('dt', 'Planning window'), node('dd', planningLabel(task, work.agendaVersion !== 1)));
        if (!planningWindow(task, work.agendaVersion !== 1)) schedule.append(node('dd', 'Planning dates are missing or invalid. Find this task under Undated.'));
        if (task.progress.completedDay) schedule.append(node('dt', 'Completed'), node('dd', formatDay(task.progress.completedDay)));
        main.append(schedule, node('h3', 'Progress'));
        const progressControls = node('div'); progressControls.className = 'work-progress';
        for (const [next, label] of [['TODO', 'To do'], ['DOING', 'Doing'], ['DONE', 'Done']]) {
            const control = button(label, () => progress(task, next, control)); control.setAttribute('aria-pressed', String(task.progress.state === next));
            if (task.progress.state === next) control.className = 'active'; control.disabled = task.canProgress === false || task.progress.state === next;
            progressControls.append(control);
        }
        main.append(progressControls);
        if (task.materials?.length) {
            for (const line of task.materials) {
                const used = task.progress.usage?.find(r => r.id === line.id);
                main.append(node('p', line.name + ' · ' + (used?.amount ?? line.amount) + ' ' + line.unit + (used ? ' used' : ' planned')));
            }
            if (task.progress.state === 'DONE' && task.canProgress !== false)
                main.append(button('Correct amount used',() => alerts.completeTask(task, () => {})));
        }
        if (task.progress.state !== 'DONE') { const done = button('Mark done', () => progress(task, 'DONE', done)); done.className = 'primary wide work-detail-done'; done.disabled = task.canProgress === false; main.append(done); }
        main.append(node('h3', 'Instructions'));
        const instructions = node('p', task.instructions || 'No instructions supplied.'); instructions.className = 'work-instructions'; main.append(instructions);
        if (task.responsibilities?.length) main.append(node('p', 'Responsibility · ' + task.responsibilities.join(', ')));
        const note = field('Short note · 40 characters maximum'); note.input.value = task.annotation || ''; note.input.disabled = task.canAnnotate === false;
        note.input.onchange = async () => {
            const text = globalThis.TrellisFieldProtocol.normalizeAnnotation(note.input.value); note.input.value = text;
            try { await value.editTask(task.id, 'annotation', text, record); } catch (error) { value.reportError(error); }
        };
        main.append(note.wrap);
        const actions = node('div'); actions.className = 'work-detail-actions';
        if (links.length) actions.append(button('Show planting groups', () => { remember(); value.showGarden(task.id); }));
        alerts.taskControls(task.id, actions); main.append(actions); // CHANGE
        appendOutcomes(main, record, task.id);
    }

    function renderWork() { // NEW
        remember(); const value = context(), state = stateFor(value), token = ++paint; // CHANGE
        const focused = main.contains(document.activeElement) ? document.activeElement : null, focusedTask = focused?.closest('[data-task-id]')?.dataset.taskId; // NEW
        const focusedClass = focused?.classList.contains('work-complete') ? 'work-complete' : 'work-task-open'; // NEW
        main.replaceChildren(); main.classList.add('work-screen');
        if (!state) { main.append(node('p', 'No work downloaded yet. Assigned work downloads when connected.')); displayed = null; return; } // CHANGE // CHANGE: plain-language UI. // CHANGE: plain-language UI.
        displayed = state; displayedPage = state.detail || state.view;
        if (state.detail) renderDetail(value, state); else renderList(value, state);
        const scroll = state.scroll[displayedPage] || 0;
        requestAnimationFrame(() => { // CHANGE: a background refresh preserves the user's keyboard position as well as scroll.
            if (paint !== token || !context().visible || stateFor() !== state) return;
            if (focusedTask) [...main.querySelectorAll('[data-task-id]')].find(row => row.dataset.taskId === focusedTask)?.querySelector('.' + focusedClass)?.focus({ preventScroll: true });
            window.scrollTo(0, scroll);
        });
    }

    function back() { // NEW: use the same list position for hardware and visible Back.
        const state = stateFor();
        if (!state?.detail) return false;
        remember(); state.detail = null; displayed = null; render(); return true;
    }
    return { render: renderWork, back, remember, reset() { states.clear(); saving.clear(); displayed = null; ++paint; } }; // CHANGE
} // NEW
