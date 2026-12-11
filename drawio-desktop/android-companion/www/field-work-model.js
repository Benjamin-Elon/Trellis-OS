/** Calendar and list policy for My work. Pure functions keep offline refreshes and UI navigation consistent. */ // NEW

/** Calendar-only arithmetic uses UTC noon so phone timezone and DST cannot shift a selected workday. */ // NEW
export function parseDay(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const date = new Date(value + 'T12:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
} // NEW

export function shiftDay(value, amount) {
    const date = parseDay(value);
    if (!date) throw Error('Select a valid workday.');
    date.setUTCDate(date.getUTCDate() + amount);
    return date.toISOString().slice(0, 10);
} // NEW

export function weekDays(value) {
    const start = shiftDay(value, -parseDay(value).getUTCDay());
    return Array.from({ length: 7 }, (_, index) => shiftDay(start, index));
} // NEW

export function formatDay(value, options = { day: 'numeric', month: 'short' }) {
    const date = parseDay(value);
    return date ? new Intl.DateTimeFormat(globalThis.document?.documentElement.lang || 'en', { ...options, timeZone: 'UTC' }).format(date) : 'Not specified'; // CHANGE: calendar text follows the app language, not an unrelated device locale.
} // NEW

/** Overflow remains explicit instead of wrapping a long agenda back to an apparently earlier time. */ // NEW
export function timeRange(schedule) {
    if (!schedule || schedule.closed || schedule.startMinute == null || schedule.durationMinutes == null) return 'Time not set';
    const clock = minute => String(Math.floor(minute / 60) % 24).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0') + (minute >= 1440 ? ' (+' + Math.floor(minute / 1440) + 'd)' : '');
    return clock(schedule.startMinute) + '–' + clock(schedule.startMinute + schedule.durationMinutes);
} // NEW

/** A single supplied boundary is a one-day window; malformed or reversed ranges stay discoverable as undated. */ // NEW
export function planningWindow(task, legacy = false) {
    const start = legacy ? task.plannedDay || '' : task.planningStartDay || '';
    const end = legacy ? task.plannedEnd || '' : task.planningEndDay || '';
    if ((!start && !end) || (start && !parseDay(start)) || (end && !parseDay(end))) return null;
    const first = start || end, last = end || start;
    return first <= last ? { start: first, end: last } : null;
} // NEW

export function planningLabel(task, legacy = false) {
    const window = planningWindow(task, legacy);
    if (!window) return 'Planning dates unavailable';
    return formatDay(window.start) + (window.end === window.start ? '' : ' – ' + formatDay(window.end));
} // NEW

/** Only exported, accessible planting groups supply labels and filter choices. */ // NEW
export function plantingGroups(work) {
    return new Map((work.gardens || []).flatMap(garden => garden.regions || []).filter(region => region.kind === 'planting-group').map(region => [region.id, { id: region.id, label: region.label || 'Unnamed planting group' }]));
} // NEW

export function taskLocations(task, groups) {
    return [...new Set(task.locations || [])].map(id => groups.get(id)).filter(Boolean);
} // NEW

function compareTitle(a, b) {
    return String(a.title || '').localeCompare(String(b.title || '')) || a.id.localeCompare(b.id);
} // NEW

export function compareAgenda(a, b) {
    return (a.schedule?.startMinute ?? a.startMinute ?? Infinity) - (b.schedule?.startMinute ?? b.startMinute ?? Infinity) ||
        String(a.schedule?.boardLabel || a.boardLabel || '').localeCompare(String(b.schedule?.boardLabel || b.boardLabel || '')) ||
        (a.schedule?.order ?? a.order ?? Infinity) - (b.schedule?.order ?? b.order ?? Infinity) || compareTitle(a, b);
} // NEW

/** Filtering never changes membership, schedule dates, or progress; completed rows keep their normal sort positions. */ // NEW
export function workGroups(work, state, today) {
    const locations = plantingGroups(work), legacy = work.agendaVersion !== 1, query = state.query.trim().toLocaleLowerCase();
    const tasks = work.tasks.filter(task => {
        if (task.assignedToMe === false || (state.hideCompleted && task.progress.state === 'DONE')) return false;
        const links = taskLocations(task, locations);
        if (state.location === 'none' ? links.length : state.location && !links.some(link => link.id === state.location)) return false;
        return !query || [task.title, task.instructions, task.annotation, ...links.map(link => link.label)].join(' ').toLocaleLowerCase().includes(query);
    });
    const result = { legacy, locations, scheduled: [], catchup: [], within: [], past: [], undated: [], upcoming: [], all: tasks };
    if (legacy) return result;
    for (const task of tasks) {
        if (task.assignedDay) {
            if (task.assignedDay === state.date) result.scheduled.push(task);
            if (task.assignedDay < today && task.progress.state !== 'DONE') result.catchup.push(task);
            continue;
        }
        const window = planningWindow(task);
        result[!window ? 'undated' : window.end < state.date ? 'past' : window.start > state.date ? 'upcoming' : 'within'].push(task);
    }
    const byWindow = (a, b) => {
        const left = planningWindow(a), right = planningWindow(b);
        return (left?.end || '').localeCompare(right?.end || '') || (left?.start || '').localeCompare(right?.start || '') || compareTitle(a, b);
    };
    result.scheduled.sort(compareAgenda);
    result.catchup.sort((a, b) => a.assignedDay.localeCompare(b.assignedDay) || compareAgenda(a, b));
    for (const key of ['within', 'past', 'upcoming']) result[key].sort(byWindow);
    result.undated.sort(compareTitle);
    return result;
} // NEW

/** Older receipts cannot describe a newer pending change to the same field. */ // NEW
export function taskOutcomes(record, taskId) {
    const pending = record.pending.operations.filter(operation => operation.taskId === taskId), results = [];
    for (const field of ['progress', 'annotation']) {
        if (pending.some(operation => operation.field === field)) continue;
        const latest = record.work.acknowledgments.filter(item => item.taskId === taskId && item.field === field).sort((a, b) => globalThis.TrellisFieldProtocol.compareVersions(b.version, a.version))[0];
        if (latest) results.push(latest);
    }
    return { pending, results };
} // NEW
