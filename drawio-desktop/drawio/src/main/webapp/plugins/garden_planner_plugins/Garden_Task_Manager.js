/**
 * Trellis plugin: Task Manager (Kanban Template Style + Auto Placement + Auto Archive + Badges)
 */

// -------------------- Scheduler event contract --------------------
function normalizeTaskReplacementDetail(detail) { // FIX: centralize the scheduler event contract
    const source = detail && typeof detail === 'object' ? detail : {};
    return {
        mode: String(source.mode || 'replace').trim().toLowerCase(),
        targetGroupId: source.targetGroupId,
        tasks: Array.isArray(source.tasks) ? source.tasks : []
    };
}

function applyImmediateTaskReplacement({ targetGroupId, tasks, removeTasks, createTasks }) {
    removeTasks(targetGroupId, { reflow: tasks.length === 0 });
    if (tasks.length) createTasks(tasks, targetGroupId, { reflow: true });
}

// -------------------- Constants and task attributes --------------------
const CARD_NOTE_ATTR = 'card_note'; // NEW: user annotation kept separate from scheduler task notes
const TASK_INSTRUCTION_OVERRIDE_ATTR = 'task_instruction_override'; // CHANGE: an empty local override is distinct from inheritance.
const CARD_NOTE_MAX_LENGTH = 40;
const TASK_VIEW_MODE_ATTR = 'task_view_mode';
const TASK_SELECTED_DAY_ATTR = 'task_selected_day';
const TASK_SELECTED_WEEK_START_ATTR = 'task_selected_week_start';
const TASK_WORKFLOW_STATE_ATTR = 'workflow_state';
const TASK_ASSIGNED_DAY_ATTR = 'assigned_day';
const TASK_INCOMPLETE_DAY_ATTR = 'incomplete_day';
const TASK_SCHEDULER_MISSING_ATTR = 'scheduler_missing';
const TASK_SCHEDULER_DATES_LOCKED_ATTR = 'scheduler_dates_locked';
const TASK_MANUAL_STAGED_ATTR = 'manual_staged';
const TASK_BACKLOG_SOURCE_LANE_ATTR = 'task_backlog_source_lane'; // NEW: derived placement provenance, never user backlog membership.
const TASK_SCHEDULE_START_MINUTE_ATTR = 'schedule_start_minute'; // NEW: derived from stacked day-lane order
const TASK_SCHEDULE_DURATION_MINUTES_ATTR = 'schedule_duration_minutes';
const TASK_DURATION_BASELINE_ATTR = 'schedule_duration_baseline_json';
const TASK_FULL_CARD_HEIGHT_ATTR = 'task_full_card_height'; // NEW: full-view visual card height, separate from week schedule duration
const TASK_SCHEDULE_BREAK_ATTR = 'schedule_break'; // NEW: real stacked card that reserves schedule time
const TASK_SCHEDULE_ORDER_ATTR = 'schedule_order'; // NEW: preserves day stack order across week navigation
const TASK_SCHEDULE_ORDER_DAY_ATTR = 'schedule_order_day'; // NEW: prevents stale order from applying to another date
const TASK_WORK_HOURS_DEFAULTS_ATTR = 'task_work_hours_defaults_json';
const TASK_WORK_HOURS_WEEK_OVERRIDES_ATTR = 'task_work_hours_week_overrides_json';
const TASK_DAY_LANE_WIDTHS_ATTR = 'task_day_lane_widths_json'; // NEW: user-resized per-weekday lane widths
const TASK_NON_DAY_LANE_WIDTHS_ATTR = 'task_non_day_lane_widths_json'; // NEW: user-resized per-lane widths for non-day lanes
const TASK_FULL_LANE_HEIGHT_ATTR = 'task_full_lane_height'; // NEW: user-resized full-mode lane height
const TASK_WEEK_BOARD_HEIGHTS_ATTR = 'task_week_board_heights_json'; // NEW: user-resized week-mode board heights keyed by week start
const TASK_VISIBLE_LANE_KEYS_ATTR = 'task_visible_lane_keys_json'; // NEW: per-board lane visibility, scoped by task view mode
const TASK_ASSIGNEE_TEAM_IDS_ATTR = 'task_assignee_team_ids_json';
const TASK_ASSIGNEE_ROLE_IDS_ATTR = 'task_assignee_role_ids_json'; // NEW: canonical role-card ids assigned to a task
const TASK_PAGE_ANCHOR_ATTR = 'task_page_anchor_card_id'; // NEW: authoritative persisted page position for non-day lanes
const TASK_VIEW_MODES = ['FULL', 'WEEK']; // CHANGE: Day mode now normalizes to Week
const TASK_WORKFLOW_STATES = ['STAGED', 'TODO', 'DOING', 'DONE'];
const WEEK_DAY_LANE_KEYS = ['WEEK_SUN', 'WEEK_MON', 'WEEK_TUE', 'WEEK_WED', 'WEEK_THU', 'WEEK_FRI', 'WEEK_SAT'];
const GRAPH_OVERLAY_Z = Object.freeze({ ANNOTATION: 10000, CONNECTION: 10010, CONTROL: 10020, CONTROL_TOP: 10030 });

function applyTaskButtonStyle(button, variant, options) {
    const semanticVariant = variant || 'neutral';
    if (!button) return button;
    if (window.Trellis && window.Trellis.ui && typeof window.Trellis.ui.applyButtonStyle === 'function') {
        window.Trellis.ui.applyButtonStyle(button, semanticVariant, options || {});
    } else if (button.setAttribute) {
        if (semanticVariant === 'mode') { const active = options?.active === true; button.style.cssText += ';border:0;border-radius:0;padding:3px 6px;font:12px Arial,sans-serif;white-space:nowrap;outline-offset:-2px;background:' + (active ? 'var(--trellis-teal-soft,#ecfeff)' : 'var(--trellis-surface-base,#fff)') + ';color:' + (active ? 'var(--trellis-teal,#155e75)' : 'var(--trellis-surface-ink,#374151)') + ';font-weight:' + (active ? '700' : '400'); button.setAttribute('data-trellis-button-variant', 'mode'); return button; } // CHANGE: isolated hosts retain the shared segment appearance.
        const activeOpen = semanticVariant === 'open' && options && options.active === true; // NEW
        const style = { open: ['#2563eb', activeOpen ? '#1e3a8a' : '#1d4ed8', activeOpen ? '#eff6ff' : '#fff'], add: ['#188038', '#166534', '#fff'], close: ['#b91c1c', '#b91c1c', '#fff'], danger: ['#b91c1c', '#fff', '#b91c1c'], neutral: ['#6b7280', '#111827', '#fff'] }[semanticVariant] || ['#6b7280', '#111827', '#fff']; // NEW
        button.setAttribute('data-trellis-button-variant', semanticVariant);
        button.style.border = '1px solid ' + style[0]; // NEW
        button.style.color = style[1]; // NEW
        button.style.background = style[2]; // NEW
        if (activeOpen) button.style.fontWeight = '700'; // NEW
    }
    return button;
}

const SCHEDULE_PX_PER_HOUR = 80;
const SCHEDULE_MINUTE_SNAP = 15;
const SCHEDULE_MIN_CARD_HEIGHT = 20;
const WEEK_TIME_RULER_WIDTH = 56; // NEW: non-cell gutter used by the week-mode hour guide
const DEFAULT_TASK_CARD_HEIGHT = 80;
const DEFAULT_DAY_LANE_WIDTH = 220;
const MIN_DAY_LANE_WIDTH = 140;
const DEFAULT_WORK_START_MINUTE = 8 * 60;
const DEFAULT_WORK_END_MINUTE = 17 * 60;
const DEFAULT_WEEKDAY_WORK_START_MINUTE = 8 * 60; // CHANGE: new boards default to standard weekday work hours
const DEFAULT_WEEKDAY_WORK_END_MINUTE = 17 * 60; // CHANGE: new boards default to standard weekday work hours
const DEFAULT_WEEKEND_WORK_START_MINUTE = 8 * 60; // CHANGE: closed weekends still keep editable time defaults
const DEFAULT_WEEKEND_WORK_END_MINUTE = 17 * 60; // CHANGE: closed weekends still keep editable time defaults
const DEFAULT_WEEK_WORK_HOUR_WINDOWS = Object.freeze([ // NEW: explicit new-board defaults; existing saved defaults are not migrated
    { closed: true, startMinute: DEFAULT_WEEKEND_WORK_START_MINUTE, endMinute: DEFAULT_WEEKEND_WORK_END_MINUTE },
    { startMinute: DEFAULT_WEEKDAY_WORK_START_MINUTE, endMinute: DEFAULT_WEEKDAY_WORK_END_MINUTE },
    { startMinute: DEFAULT_WEEKDAY_WORK_START_MINUTE, endMinute: DEFAULT_WEEKDAY_WORK_END_MINUTE },
    { startMinute: DEFAULT_WEEKDAY_WORK_START_MINUTE, endMinute: DEFAULT_WEEKDAY_WORK_END_MINUTE },
    { startMinute: DEFAULT_WEEKDAY_WORK_START_MINUTE, endMinute: DEFAULT_WEEKDAY_WORK_END_MINUTE },
    { startMinute: DEFAULT_WEEKDAY_WORK_START_MINUTE, endMinute: DEFAULT_WEEKDAY_WORK_END_MINUTE },
    { closed: true, startMinute: DEFAULT_WEEKEND_WORK_START_MINUTE, endMinute: DEFAULT_WEEKEND_WORK_END_MINUTE }
]);

const KANBAN_BOARD_KEY = 'KANBAN_BOARD'; // NEW: shared by runtime guards and pure policy tests
const LEGACY_KANBAN_BOARD_KEY = 'MAIN_KANBAN_BOARD'; // NEW: preserve recognition of older board cells
const KANBAN_LANE_DEFS = [ // NEW: canonical lane types used by template creation and parenting policy
    { key: 'UPCOMING_FUTURE', label: 'UPCOMING (future)' },
    { key: 'UPCOMING_YEAR', label: 'UPCOMING (year)' },
    { key: 'UPCOMING_MONTH', label: 'UPCOMING (month)' },
    { key: 'UPCOMING_WEEK', label: 'UPCOMING (week)' },
    { key: 'TODO_STAGED', label: 'TODO (staged)' },
    { key: 'WEEK_SUN', label: 'Sunday' },
    { key: 'WEEK_MON', label: 'Monday' },
    { key: 'WEEK_TUE', label: 'Tuesday' },
    { key: 'WEEK_WED', label: 'Wednesday' },
    { key: 'WEEK_THU', label: 'Thursday' },
    { key: 'WEEK_FRI', label: 'Friday' },
    { key: 'WEEK_SAT', label: 'Saturday' },
    { key: 'TODO', label: 'TODO' },
    { key: 'DOING', label: 'DOING' },
    { key: 'DONE', label: 'DONE' },
    { key: 'DONE_WEEK', label: 'DONE (week)' },
    { key: 'DONE_MONTH', label: 'DONE (month)' },
    { key: 'DONE_YEAR', label: 'DONE (year)' },
    { key: 'ARCHIVED', label: 'ARCHIVED' }
];
const KANBAN_LANE_KEYS = KANBAN_LANE_DEFS.map(lane => lane.key);
const FULL_VIEW_LANE_KEYS = [
    'UPCOMING_FUTURE',
    'UPCOMING_YEAR',
    'UPCOMING_MONTH',
    'UPCOMING_WEEK',
    'TODO_STAGED',
    'TODO',
    'DOING',
    'DONE',
    'DONE_WEEK',
    'DONE_MONTH',
    'DONE_YEAR',
    'ARCHIVED'
];
const WEEK_VIEW_LANE_KEYS = ['TODO_STAGED', ...WEEK_DAY_LANE_KEYS]; // CHANGE: DONE is a card state on day lanes

const EDITABLE_CARD_DATE_LANES = new Set([ // NEW: completed lanes intentionally remain immutable in version one
    'UPCOMING_FUTURE',
    'UPCOMING_YEAR',
    'UPCOMING_MONTH',
    'UPCOMING_WEEK',
    'TODO_STAGED',
    'WEEK_SUN',
    'WEEK_MON',
    'WEEK_TUE',
    'WEEK_WED',
    'WEEK_THU',
    'WEEK_FRI',
    'WEEK_SAT',
    'TODO',
    'DOING'
]);

// -------------------- Pure task policy: calendar, workflow, and visible lanes --------------------
function parseTaskCalendarISO(iso) { // NEW: strict calendar parsing shared by runtime code and tests
    const match = String(iso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const utcDate = new Date(Date.UTC(year, month - 1, day));

    if (
        utcDate.getUTCFullYear() !== year ||
        utcDate.getUTCMonth() !== month - 1 ||
        utcDate.getUTCDate() !== day
    ) {
        return null;
    }

    return {
        year,
        month,
        day,
        dayNumber: Math.floor(utcDate.getTime() / 86400000)
    };
}

function shiftTaskCalendarISO(iso, dayDelta) { // NEW: UTC calendar arithmetic avoids DST-length assumptions
    const parsed = parseTaskCalendarISO(iso);
    const delta = Number(dayDelta);
    if (!parsed || !Number.isInteger(delta)) return null;

    const shifted = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + delta));
    const year = shifted.getUTCFullYear();
    const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
    const day = String(shifted.getUTCDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function normalizeTaskViewMode(value) {
    const mode = String(value || '').trim().toUpperCase();
    if (mode === 'DAY') return 'WEEK'; // CHANGE: preserve legacy files while removing user-facing Day mode
    return TASK_VIEW_MODES.includes(mode) ? mode : 'FULL';
}

function normalizeWorkflowState(value) {
    const state = String(value || '').trim().toUpperCase();
    return TASK_WORKFLOW_STATES.includes(state) ? state : null;
}

function getTaskWeekStartISO(iso) {
    const parsed = parseTaskCalendarISO(iso);
    if (!parsed) return null;
    const date = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day));
    const dayOfWeek = date.getUTCDay();
    return shiftTaskCalendarISO(iso, -dayOfWeek);
}

function getTaskWeekEndISO(weekStartISO) {
    return shiftTaskCalendarISO(weekStartISO, 6);
}

function isTaskDateInWeek(iso, weekStartISO) {
    const date = parseTaskCalendarISO(iso);
    const start = parseTaskCalendarISO(weekStartISO);
    if (!date || !start) return false;
    return date.dayNumber >= start.dayNumber && date.dayNumber <= start.dayNumber + 6;
}

function getWeekLaneKeyForDate(iso, weekStartISO) {
    const date = parseTaskCalendarISO(iso);
    const start = parseTaskCalendarISO(weekStartISO);
    if (!date || !start) return null;
    const offset = date.dayNumber - start.dayNumber;
    return offset >= 0 && offset < WEEK_DAY_LANE_KEYS.length ? WEEK_DAY_LANE_KEYS[offset] : null;
}

function getDateForWeekLaneKey(laneKey, weekStartISO) {
    const index = WEEK_DAY_LANE_KEYS.indexOf(String(laneKey || ''));
    if (index < 0 || !parseTaskCalendarISO(weekStartISO)) return null;
    return shiftTaskCalendarISO(weekStartISO, index);
}

function clampTaskDayToWeek(iso, weekStartISO) {
    const date = parseTaskCalendarISO(iso);
    const start = parseTaskCalendarISO(weekStartISO);
    if (!date || !start) return weekStartISO;
    if (date.dayNumber < start.dayNumber) return weekStartISO;
    if (date.dayNumber > start.dayNumber + 6) return getTaskWeekEndISO(weekStartISO);
    return iso;
}

function clampTaskStartToVisibleWeek(source, weekStartISO) {
    const weekStart = getTaskWeekStartISO(weekStartISO);
    const start = readAttributeValue(source, 'start');
    if (!parseTaskCalendarISO(start) || !parseTaskCalendarISO(weekStart)) return null;
    return clampTaskDayToWeek(start, weekStart);
}

function shiftTaskDayWithinWeek(iso, weekStartISO, delta) {
    const shifted = shiftTaskCalendarISO(iso, delta);
    return isTaskDateInWeek(shifted, weekStartISO) ? shifted : iso;
}

function getTaskViewLaneKeys(mode) {
    const normalized = normalizeTaskViewMode(mode);
    if (normalized === 'WEEK') return WEEK_VIEW_LANE_KEYS.slice();
    return FULL_VIEW_LANE_KEYS.slice();
}

function normalizeTaskVisibleLaneKeyList(keys, allowedKeys) {
    const allowed = Array.isArray(allowedKeys) ? allowedKeys.map(key => String(key || '')) : [];
    const allowedSet = new Set(allowed);
    const out = [];
    (Array.isArray(keys) ? keys : []).forEach(key => {
        const normalized = String(key || '');
        if (allowedSet.has(normalized) && out.indexOf(normalized) < 0) out.push(normalized);
    });
    return out.length ? out : allowed.slice();
}

function normalizeTaskVisibleLaneKeys(value) {
    const parsed = typeof value === 'string' ? parseJsonObject(value) : value;
    const source = parsed && typeof parsed === 'object' ? parsed : {};
    const out = {};
    TASK_VIEW_MODES.forEach(mode => {
        const raw = Array.isArray(source[mode]) ? source[mode] : [];
        out[mode] = normalizeTaskVisibleLaneKeyList(raw, getTaskViewLaneKeys(mode));
    });
    return out;
}

function serializeTaskVisibleLaneKeys(value) {
    const normalized = normalizeTaskVisibleLaneKeys(value);
    return JSON.stringify({ schemaVersion: 1, FULL: normalized.FULL, WEEK: normalized.WEEK });
}

function getTaskVisibleLaneKeysForMode(value, mode) {
    return normalizeTaskVisibleLaneKeys(value)[normalizeTaskViewMode(mode)] || getTaskViewLaneKeys(mode);
}

function deriveWorkflowStateFromLaneKey(laneKey) {
    const key = String(laneKey || '');
    if (key === 'TODO') return 'TODO';
    if (key === 'DOING') return 'DOING';
    if (key === 'DONE' || key === 'DONE_WEEK' || key === 'DONE_MONTH' || key === 'DONE_YEAR' || key === 'ARCHIVED') return 'DONE';
    return 'STAGED';
}

function getEffectiveWorkflowState(source, laneKey) {
    return normalizeWorkflowState(readAttributeValue(source, TASK_WORKFLOW_STATE_ATTR)) || deriveWorkflowStateFromLaneKey(laneKey);
}

function isOpenWorkflowState(state) {
    return state === 'TODO' || state === 'DOING';
}

function isSchedulerDateLocked(source) {
    return String(readAttributeValue(source, TASK_SCHEDULER_DATES_LOCKED_ATTR) || '') === '1';
}

function isManualStagedSource(source) {
    return String(readAttributeValue(source, TASK_MANUAL_STAGED_ATTR) || '') === '1';
}

function isPhysicallyOrManuallyStaged(source, laneKey) {
    return String(laneKey || '') === 'TODO_STAGED' || isManualStagedSource(source);
}

function isUserTouchedSchedulerCard(source) {
    const state = getEffectiveWorkflowState(source, null);
    return !!String(readAttributeValue(source, TASK_ASSIGNED_DAY_ATTR) || '').trim() ||
        state !== 'STAGED' ||
        !!String(readAttributeValue(source, 'completed') || '').trim() ||
        !!String(readAttributeValue(source, TASK_INCOMPLETE_DAY_ATTR) || '').trim() ||
        isManualStagedSource(source) ||
        !!String(readAttributeValue(source, 'date_override') || '').trim() ||
        !!String(readAttributeValue(source, CARD_NOTE_ATTR) || '').trim() ||
        readAttributeValue(source, TASK_INSTRUCTION_OVERRIDE_ATTR) != null || // CHANGE: retain instruction edits when a scheduler rule disappears.
        isSchedulerDateLocked(source) ||
        hasTaskAssignees(source) || Object.keys(readTaskPlanningOverride(source)).length > 0 || readAttributeValue(source, 'task_equipment_ids') != null; // CHANGE
}

function isUserTouchedSchedulerRecord(record) {
    const source = record && (record.source || record);
    const state = getEffectiveWorkflowState(source, record && record.laneKey);
    return !!String(readAttributeValue(source, TASK_ASSIGNED_DAY_ATTR) || '').trim() ||
        state !== 'STAGED' ||
        !!String(readAttributeValue(source, 'completed') || '').trim() ||
        !!String(readAttributeValue(source, TASK_INCOMPLETE_DAY_ATTR) || '').trim() ||
        isManualStagedSource(source) ||
        !!String(readAttributeValue(source, 'date_override') || '').trim() ||
        !!String(readAttributeValue(source, CARD_NOTE_ATTR) || '').trim() ||
        readAttributeValue(source, TASK_INSTRUCTION_OVERRIDE_ATTR) != null || // CHANGE: includes explicitly cleared instructions.
        isSchedulerDateLocked(source) ||
        hasTaskAssignees(source) || Object.keys(readTaskPlanningOverride(source)).length > 0 || readAttributeValue(source, 'task_equipment_ids') != null; // CHANGE
}

function buildWorkflowPatch(source, action, context) {
    const ctx = context || {};
    const mode = normalizeTaskViewMode(ctx.mode);
    const selectedDay = parseTaskCalendarISO(ctx.selectedDay) ? ctx.selectedDay : null;
    const selectedWeekStart = parseTaskCalendarISO(ctx.selectedWeekStart) ? ctx.selectedWeekStart : null;
    const today = parseTaskCalendarISO(ctx.today) ? ctx.today : null;
    const currentAssigned = String(readAttributeValue(source, TASK_ASSIGNED_DAY_ATTR) || '').trim();
    const attrs = {};
    let assignDay = null;

    if (action === 'TODO' || action === 'DOING') {
        assignDay = mode === 'WEEK' ? (ctx.dropDay || selectedDay || selectedWeekStart) : today;
        if (!parseTaskCalendarISO(assignDay)) return null;
        attrs[TASK_WORKFLOW_STATE_ATTR] = action;
        attrs[TASK_ASSIGNED_DAY_ATTR] = assignDay;
        attrs[TASK_SCHEDULER_DATES_LOCKED_ATTR] = '1';
        attrs[TASK_INCOMPLETE_DAY_ATTR] = null;
        attrs[TASK_MANUAL_STAGED_ATTR] = null;
        attrs.completed = null;
        return { attributes: attrs };
    }

    if (action === 'DONE') {
        assignDay = currentAssigned || (mode === 'WEEK' ? (ctx.dropDay || selectedDay || selectedWeekStart) : today);
        if (!parseTaskCalendarISO(assignDay)) return null;
        attrs[TASK_WORKFLOW_STATE_ATTR] = 'DONE';
        attrs[TASK_ASSIGNED_DAY_ATTR] = assignDay;
        attrs[TASK_SCHEDULER_DATES_LOCKED_ATTR] = '1';
        attrs[TASK_INCOMPLETE_DAY_ATTR] = null;
        attrs[TASK_MANUAL_STAGED_ATTR] = null;
        attrs.completed = mode === 'WEEK' ? assignDay : today;
        return { attributes: attrs };
    }

    if (action === 'STAGED') {
        attrs[TASK_WORKFLOW_STATE_ATTR] = 'STAGED';
        attrs[TASK_ASSIGNED_DAY_ATTR] = null;
        attrs[TASK_SCHEDULER_DATES_LOCKED_ATTR] = null;
        attrs[TASK_MANUAL_STAGED_ATTR] = ctx.manualStaged ? '1' : null;
        attrs.completed = null;
        return { attributes: attrs };
    }

    return null;
}

function buildIncompletePatch(source, incompleteDay) {
    const parsed = parseTaskCalendarISO(incompleteDay);
    if (!parsed) return null;
    return {
        attributes: {
            [TASK_WORKFLOW_STATE_ATTR]: 'STAGED',
            [TASK_ASSIGNED_DAY_ATTR]: null,
            [TASK_SCHEDULER_DATES_LOCKED_ATTR]: null,
            [TASK_INCOMPLETE_DAY_ATTR]: incompleteDay,
            [TASK_MANUAL_STAGED_ATTR]: '1',
            completed: null
        }
    };
}

function decideTaskViewLaneKey(source, context) {
    const ctx = context || {};
    const mode = normalizeTaskViewMode(ctx.mode);
    const fallbackLaneKey = String(ctx.laneKey || '');
    const state = getEffectiveWorkflowState(source, fallbackLaneKey);
    const assignedDay = String(readAttributeValue(source, TASK_ASSIGNED_DAY_ATTR) || '').trim();
    const completedDay = String(readAttributeValue(source, 'completed') || '').trim();

    if (mode === 'WEEK') {
        const weekStart = ctx.selectedWeekStart;
        if (state === 'STAGED') return 'TODO_STAGED';
        if (state === 'DONE') return getWeekLaneKeyForDate(completedDay || assignedDay, weekStart) || 'DONE_WEEK';
        const weekLane = getWeekLaneKeyForDate(assignedDay, weekStart);
        return weekLane || state;
    }

    if (state === 'TODO' || state === 'DOING') return state;
    if (state === 'DONE') return 'DONE';
    if (isPhysicallyOrManuallyStaged(source, fallbackLaneKey)) return 'TODO_STAGED';
    return ''; // NEW: Full staged cards keep scheduler horizon classification
}

function selectedPeriodStagedSortEnabled(laneKey, context) {
    const mode = normalizeTaskViewMode(context && (context.viewMode || context.mode));
    return String(laneKey || '') === 'TODO_STAGED' && mode === 'WEEK';
}

function selectedPeriodStagedTitle(source) {
    return String(readAttributeValue(source, 'title') || '').trim().toLowerCase();
}

function buildSelectedPeriodStagedSortKey(source, context) {
    const ctx = context || {};
    const mode = normalizeTaskViewMode(ctx.viewMode || ctx.mode);
    const start = parseTaskCalendarISO(readAttributeValue(source, 'start'));
    const title = selectedPeriodStagedTitle(source);
    if (!start) return { missing: true, group: 2, distance: Number.POSITIVE_INFINITY, direction: 1, startDay: Number.POSITIVE_INFINITY, title };

    if (mode === 'WEEK') {
        const weekStartISO = getTaskWeekStartISO(ctx.selectedWeekStart);
        const weekStart = parseTaskCalendarISO(weekStartISO);
        const weekEnd = parseTaskCalendarISO(getTaskWeekEndISO(weekStartISO));
        if (!weekStart || !weekEnd) return { missing: false, group: 1, distance: 0, direction: 0, startDay: start.dayNumber, title };
        const selectedDayISO = parseTaskCalendarISO(ctx.selectedDay) ? clampTaskDayToWeek(ctx.selectedDay, weekStartISO) : weekStartISO;
        const selectedDay = parseTaskCalendarISO(selectedDayISO) || weekStart;
        if (start.dayNumber >= weekStart.dayNumber && start.dayNumber <= weekEnd.dayNumber) {
            return { missing: false, group: 0, distance: Math.abs(start.dayNumber - selectedDay.dayNumber), direction: start.dayNumber <= selectedDay.dayNumber ? 0 : 1, startDay: start.dayNumber, title };
        }
        const beforeWeek = start.dayNumber < weekStart.dayNumber;
        return { missing: false, group: 1, distance: beforeWeek ? weekStart.dayNumber - start.dayNumber : start.dayNumber - weekEnd.dayNumber, direction: beforeWeek ? 0 : 1, startDay: start.dayNumber, title };
    }

    const selectedDay = parseTaskCalendarISO(ctx.selectedDay);
    if (!selectedDay) return { missing: false, group: 1, distance: 0, direction: 0, startDay: start.dayNumber, title };
    return { missing: false, group: 0, distance: Math.abs(start.dayNumber - selectedDay.dayNumber), direction: start.dayNumber <= selectedDay.dayNumber ? 0 : 1, startDay: start.dayNumber, title };
}

function compareSelectedPeriodStagedSortKeys(left, right) {
    return (Number(left.missing) - Number(right.missing)) ||
        (left.group - right.group) ||
        (left.distance - right.distance) ||
        (left.direction - right.direction) ||
        (left.startDay - right.startDay) ||
        left.title.localeCompare(right.title);
}

function compareSelectedPeriodStagedRecords(left, right, context) {
    return compareSelectedPeriodStagedSortKeys(buildSelectedPeriodStagedSortKey(left, context), buildSelectedPeriodStagedSortKey(right, context));
}

function formatTaskWeekdayShort(dayNumber) {
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const index = (((Number(dayNumber) + 4) % 7) + 7) % 7;
    return names[index] || '';
}

function formatSelectedPeriodStagedStartText(start, weekStart, weekEnd, today) {
    if (!start || !weekStart || !weekEnd) return '';
    if (start.dayNumber < weekStart.dayNumber) return (weekStart.dayNumber - start.dayNumber) + 'd late';
    if (start.dayNumber > weekEnd.dayNumber) return 'Starts in ' + (start.dayNumber - weekEnd.dayNumber) + 'd';
    if (today && start.dayNumber === today.dayNumber) return 'Start today';
    if (today && start.dayNumber === today.dayNumber + 1) return 'Start tomorrow';
    return 'Start ' + formatTaskWeekdayShort(start.dayNumber);
}

function buildSelectedPeriodStagedStartText(source, context) {
    const ctx = context || {};
    const mode = normalizeTaskViewMode(ctx.viewMode || ctx.mode);
    const start = parseTaskCalendarISO(readAttributeValue(source, 'start'));
    if (!start || mode !== 'WEEK') return '';

    const weekStartISO = getTaskWeekStartISO(ctx.selectedWeekStart);
    const weekStart = parseTaskCalendarISO(weekStartISO);
    const weekEnd = parseTaskCalendarISO(getTaskWeekEndISO(weekStartISO));
    const today = parseTaskCalendarISO(ctx.today);
    return formatSelectedPeriodStagedStartText(start, weekStart, weekEnd, today);
}

function buildSelectedPeriodStagedDueText(source, context) {
    return buildSelectedPeriodStagedStartText(source, context); // CHANGE: compatibility alias for older tests/extensions
}

function buildStagedStartDateAllocationPatch(source, context) {
    const ctx = context || {};
    const weekStart = getTaskWeekStartISO(ctx.selectedWeekStart);
    const assignedDay = clampTaskStartToVisibleWeek(source, weekStart);
    if (!assignedDay) return null;
    return {
        attributes: {
            [TASK_WORKFLOW_STATE_ATTR]: 'TODO',
            [TASK_ASSIGNED_DAY_ATTR]: assignedDay,
            [TASK_SCHEDULER_DATES_LOCKED_ATTR]: '1',
            [TASK_INCOMPLETE_DAY_ATTR]: null,
            [TASK_MANUAL_STAGED_ATTR]: null,
            completed: null
        }
    };
}

// -------------------- Pure task policy: schedule geometry and work hours --------------------
function snapScheduleMinutes(value, fallback) {
    const numeric = Number(value);
    const base = Number.isFinite(numeric) ? numeric : fallback;
    if (!Number.isFinite(base)) return null;
    return Math.max(0, Math.round(base / SCHEDULE_MINUTE_SNAP) * SCHEDULE_MINUTE_SNAP);
}

function scheduleMinutesToPx(minutes) {
    const snapped = snapScheduleMinutes(minutes, SCHEDULE_MINUTE_SNAP);
    return Math.max(SCHEDULE_MIN_CARD_HEIGHT, Math.round((snapped / 60) * SCHEDULE_PX_PER_HOUR));
}

function schedulePxToMinutes(px) {
    const numeric = Number(px);
    const minutes = Number.isFinite(numeric) ? (numeric / SCHEDULE_PX_PER_HOUR) * 60 : SCHEDULE_MINUTE_SNAP;
    return Math.max(SCHEDULE_MINUTE_SNAP, snapScheduleMinutes(minutes, SCHEDULE_MINUTE_SNAP));
}

    function scheduleMinuteOffsetToPx(minutes) {
        const numeric = Number(minutes);
        return Math.max(0, Math.round(((Number.isFinite(numeric) ? numeric : 0) / 60) * SCHEDULE_PX_PER_HOUR));
    }

    function schedulePxDeltaToMinutes(px) {
        const numeric = Number(px);
        if (!Number.isFinite(numeric) || numeric === 0) return 0;
        return Math.round((numeric / SCHEDULE_PX_PER_HOUR) * (60 / SCHEDULE_MINUTE_SNAP)) * SCHEDULE_MINUTE_SNAP;
    }

function getDateScopedScheduleOrder(source, visibleDay) {
    if (!parseTaskCalendarISO(visibleDay)) return null;
    const orderDay = String(readAttributeValue(source, TASK_SCHEDULE_ORDER_DAY_ATTR) || '').trim();
    if (orderDay !== visibleDay) return null;
    const order = Number(readAttributeValue(source, TASK_SCHEDULE_ORDER_ATTR));
    return Number.isFinite(order) && order >= 0 ? order : null;
}

function compareDateScopedScheduleOrderRecords(left, right, visibleDay) {
    const leftOrder = getDateScopedScheduleOrder(left && left.source, visibleDay);
    const rightOrder = getDateScopedScheduleOrder(right && right.source, visibleDay);
    const leftFallback = Number(left && left.fallbackIndex);
    const rightFallback = Number(right && right.fallbackIndex);
    const leftResolved = leftOrder != null ? leftOrder : (Number.isFinite(leftFallback) ? leftFallback : 0);
    const rightResolved = rightOrder != null ? rightOrder : (Number.isFinite(rightFallback) ? rightFallback : 0);
    if (leftResolved !== rightResolved) return leftResolved - rightResolved;
    const fallbackDiff = (Number.isFinite(leftFallback) ? leftFallback : 0) - (Number.isFinite(rightFallback) ? rightFallback : 0);
    if (fallbackDiff) return fallbackDiff;
    return String(left && left.id || '').localeCompare(String(right && right.id || ''));
}

function normalizeWeekDayLaneWidth(value, fallback) {
    const numeric = Number(value);
    const base = Number.isFinite(numeric) ? numeric : fallback;
    return Math.max(MIN_DAY_LANE_WIDTH, Math.round(Number.isFinite(base) ? base : DEFAULT_DAY_LANE_WIDTH));
}

function normalizeWeekDayLaneWidths(value, fallbackWidth) {
    const parsed = typeof value === 'string' ? parseJsonObject(value) : value;
    const source = parsed && typeof parsed === 'object' ? parsed : {};
    const rawWidths = source.widths && typeof source.widths === 'object' ? source.widths : source;
    const fallback = normalizeWeekDayLaneWidth(fallbackWidth, DEFAULT_DAY_LANE_WIDTH);
    const out = {};
    WEEK_DAY_LANE_KEYS.forEach(laneKey => {
        out[laneKey] = normalizeWeekDayLaneWidth(rawWidths[laneKey], fallback);
    });
    return out;
}

function serializeWeekDayLaneWidths(widths) {
    return JSON.stringify({ schemaVersion: 1, widths: normalizeWeekDayLaneWidths(widths, DEFAULT_DAY_LANE_WIDTH) });
}

function normalizeNonDayLaneWidth(value, fallback) {
    return normalizeWeekDayLaneWidth(value, fallback); // NEW: non-day lanes share the board lane width floor
}

function normalizeNonDayLaneWidths(value, fallbackWidth) {
    const parsed = typeof value === 'string' ? parseJsonObject(value) : value;
    const source = parsed && typeof parsed === 'object' ? parsed : {};
    const rawWidths = source.widths && typeof source.widths === 'object' ? source.widths : source;
    const fallback = normalizeNonDayLaneWidth(fallbackWidth, DEFAULT_DAY_LANE_WIDTH);
    const out = {};
    KANBAN_LANE_DEFS.forEach(lane => {
        if (!lane || WEEK_DAY_LANE_KEYS.indexOf(String(lane.key || '')) >= 0) return;
        out[lane.key] = normalizeNonDayLaneWidth(rawWidths[lane.key], fallback);
    });
    return out;
}

function serializeNonDayLaneWidths(widths) {
    return JSON.stringify({ schemaVersion: 1, widths: normalizeNonDayLaneWidths(widths, DEFAULT_DAY_LANE_WIDTH) });
}

function normalizeWeekBoardHeight(value, fallback) {
    const numeric = Number(value);
    const base = Number.isFinite(numeric) ? numeric : fallback;
    return Math.max(SCHEDULE_MIN_CARD_HEIGHT, Math.round(Number.isFinite(base) ? base : SCHEDULE_MIN_CARD_HEIGHT));
}

function normalizeWeekBoardHeights(value) {
    const parsed = typeof value === 'string' ? parseJsonObject(value) : value;
    const source = parsed && typeof parsed === 'object' ? parsed : {};
    const rawWeeks = source.weeks && typeof source.weeks === 'object' ? source.weeks : source;
    const out = {};
    Object.keys(rawWeeks || {}).forEach(weekStart => {
        if (!parseTaskCalendarISO(weekStart)) return;
        out[weekStart] = normalizeWeekBoardHeight(rawWeeks[weekStart], SCHEDULE_MIN_CARD_HEIGHT);
    });
    return out;
}

function serializeWeekBoardHeights(heights) {
    return JSON.stringify({ schemaVersion: 1, weeks: normalizeWeekBoardHeights(heights) });
}

function formatScheduleClockMinute(totalMinutes) {
    const total = Math.max(0, Math.round(Number(totalMinutes) || 0));
    const dayOffset = Math.floor(total / 1440);
    const minuteOfDay = total % 1440;
    const hour24 = Math.floor(minuteOfDay / 60);
    const minute = minuteOfDay % 60;
    const suffix = hour24 >= 12 ? 'PM' : 'AM';
    const hour12 = hour24 % 12 || 12;
    return hour12 + ':' + String(minute).padStart(2, '0') + ' ' + suffix + (dayOffset > 0 ? '+' + dayOffset + 'd' : '');
}

function formatScheduleTimeRange(startMinute, durationMinutes) {
    if (startMinute == null || startMinute === '' || durationMinutes == null || durationMinutes === '') return '';
    const start = snapScheduleMinutes(startMinute, null);
    const duration = snapScheduleMinutes(durationMinutes, null);
    if (start == null || duration == null || duration <= 0) return '';
    return formatScheduleClockMinute(start) + '-' + formatScheduleClockMinute(start + duration);
}

function normalizeWorkHourWindow(day) {
    const source = day && typeof day === 'object' ? day : {};
    const closed = source.closed === true || source.closed === '1' || source.mode === 'closed';
    const startMinute = Math.min(1440, snapScheduleMinutes(source.startMinute ?? source.start, DEFAULT_WORK_START_MINUTE));
    const rawEnd = Math.min(1440, snapScheduleMinutes(source.endMinute ?? source.end, DEFAULT_WORK_END_MINUTE));
    const endMinute = rawEnd > startMinute ? rawEnd : Math.min(1440, startMinute + 60);
    return { closed, startMinute, endMinute };
}

function normalizeWeekWorkHours(value, fallback) {
    const source = value && typeof value === 'object' ? value : {};
    const fallbackDays = Array.isArray(fallback) ? fallback : null;
    const rawDays = Array.isArray(source.days) ? source.days : (Array.isArray(value) ? value : []);
    const days = [];
    for (let i = 0; i < WEEK_DAY_LANE_KEYS.length; i += 1) {
        const fallbackDay = fallbackDays && fallbackDays[i] ? fallbackDays[i] : null;
        const rawDay = rawDays[i] && typeof rawDays[i] === 'object' ? rawDays[i] : null;
        days.push(normalizeWorkHourWindow(rawDay && fallbackDay ? Object.assign({}, fallbackDay, rawDay) : (rawDay || fallbackDay || null)));
    }
    return days;
}

function defaultWeekWorkHours() {
    return normalizeWeekWorkHours({ days: DEFAULT_WEEK_WORK_HOUR_WINDOWS }); // CHANGE: new boards use realistic home-gardener availability
}

function parseJsonObject(value) {
    if (!value) return null;
    try {
        const parsed = JSON.parse(String(value));
        return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (_) {
        return null;
    }
}

function serializeWeekWorkHours(days) {
    return JSON.stringify({ schemaVersion: 1, days: normalizeWeekWorkHours(days) });
}

function resolveWeekWorkHours(defaultsValue, overridesValue, weekStartISO) {
    const defaults = normalizeWeekWorkHours(parseJsonObject(defaultsValue));
    const overridesRoot = parseJsonObject(overridesValue) || {};
    const byWeek = overridesRoot.weeks && typeof overridesRoot.weeks === 'object' ? overridesRoot.weeks : overridesRoot;
    const weekOverride = parseTaskCalendarISO(weekStartISO) ? byWeek[weekStartISO] : null;
    return normalizeWeekWorkHours(weekOverride, defaults);
}

function workWindowDurationMinutes(dayWindow) {
    const window = normalizeWorkHourWindow(dayWindow);
    return window.closed ? 0 : Math.max(0, window.endMinute - window.startMinute);
}

function buildWeekTimeScale(days) {
    const sourceDays = Array.isArray(days) ? days : [];
    const week = WEEK_DAY_LANE_KEYS.map((_laneKey, index) => sourceDays[index] ? normalizeWorkHourWindow(sourceDays[index]) : { closed: true, startMinute: DEFAULT_WORK_START_MINUTE, endMinute: DEFAULT_WORK_START_MINUTE });
    const openDays = week.filter(day => day && !day.closed);
    if (!openDays.length) return { active: false, startMinute: null, endMinute: null, durationMinutes: 0, hourMarks: [] };
    const earliest = openDays.reduce((min, day) => Math.min(min, day.startMinute), 1440);
    const latest = openDays.reduce((max, day) => Math.max(max, day.endMinute), 0);
    const startMinute = Math.max(0, Math.floor(earliest / 60) * 60);
    const endMinute = Math.min(1440, Math.ceil(latest / 60) * 60);
    const marks = [];
    for (let minute = startMinute; minute <= endMinute; minute += 60) marks.push(minute);
    return { active: true, startMinute, endMinute, durationMinutes: Math.max(0, endMinute - startMinute), hourMarks: marks };
}

function getWeekTimeScaleOffsetPx(dayWindow, timeScale) {
    const window = normalizeWorkHourWindow(dayWindow);
    if (!timeScale || !timeScale.active || window.closed) return 0;
    return scheduleMinuteOffsetToPx(Math.max(0, window.startMinute - timeScale.startMinute));
}

function defaultScheduleDurationFromHours(value) {
    const hours = Number(value);
    if (value == null || String(value).trim() === '' || !Number.isFinite(hours) || hours < 0) return 60;
    return Math.max(SCHEDULE_MINUTE_SNAP, snapScheduleMinutes(hours * 60, 60));
}

function isScheduleBreakSource(source) {
    return String(readAttributeValue(source, TASK_SCHEDULE_BREAK_ATTR) || '') === '1';
}

// Always scale from the user's original booking, never from the rounded display height.
function manualScheduleMinutes(baseline, inputs) {
    if (!baseline || !inputs || baseline.task !== inputs.task || baseline.signature !== inputs.signature ||
        baseline.unit !== inputs.unit || !Number.isFinite(baseline.minutes) || baseline.minutes <= 0) return null;
    if (baseline.quantity === inputs.quantity) return baseline.minutes;
    if (!(baseline.quantity > 0) || !Number.isFinite(inputs.quantity) || !Number.isFinite(baseline.fixed)) return null;
    const work = Math.max(0, baseline.minutes - baseline.fixed);
    return Math.max(SCHEDULE_MINUTE_SNAP, snapScheduleMinutes(baseline.fixed + work * inputs.quantity / baseline.quantity, null));
}

function resolveStackScheduleDuration({ source, inputs, changed = false }) {
    const booked = snapScheduleMinutes(readAttributeValue(source, TASK_SCHEDULE_DURATION_MINUTES_ATTR), null);
    if (isScheduleBreakSource(source)) return booked || 30;
    if (isCompletedPlanningTask(source)) return booked || defaultScheduleDurationFromHours(readAttributeValue(source, 'task_estimated_hours'));
    const baseline = parseJsonObject(readAttributeValue(source, TASK_DURATION_BASELINE_ATTR));
    const manual = manualScheduleMinutes(baseline, inputs);
    if (manual != null) return manual;
    if (booked && !changed && (!baseline || !inputs)) return booked;
    const hours = inputs ? inputs.hours : readAttributeValue(source, 'task_estimated_hours');
    return defaultScheduleDurationFromHours(hours);
}

function buildStackSchedulePlan(records, dayWindow) {
    const window = normalizeWorkHourWindow(dayWindow);
    const startMinute = window.startMinute;
    let cursor = startMinute;
    const items = [];
    for (const record of (Array.isArray(records) ? records : [])) {
        const duration = resolveStackScheduleDuration(record);
        const item = {
            id: record && record.id,
            startMinute: cursor,
            durationMinutes: duration,
            endMinute: cursor + duration,
            height: scheduleMinutesToPx(duration),
            overflow: !window.closed && cursor + duration > window.endMinute
        };
        items.push(item);
        cursor += duration;
    }
    return {
        closed: window.closed,
        startMinute,
        endMinute: window.endMinute,
        items,
        overflowMinutes: window.closed ? 0 : Math.max(0, cursor - window.endMinute),
        contentEndMinute: cursor
    };
}

// -------------------- Pure task policy: attribute access and kanban parenting --------------------
function readAttributeValue(source, key) { // CHANGE: supports XML cells and plain objects in reliability tests
    if (source && typeof source.getAttribute === 'function') return source.getAttribute(key);
    return source && Object.prototype.hasOwnProperty.call(source, key) ? source[key] : null;
}

function isKnownKanbanLaneKey(laneKey, laneKeys) { // NEW: policy accepts only canonical lane types
    const keys = Array.isArray(laneKeys) ? laneKeys : KANBAN_LANE_KEYS;
    return keys.includes(String(laneKey || ''));
}

function getKanbanCellType(source, laneKeys) { // NEW: pure classifier for board/lane/card parenting policy
    const boardKey = String(readAttributeValue(source, 'board_key') || '');
    if (boardKey === KANBAN_BOARD_KEY || boardKey === LEGACY_KANBAN_BOARD_KEY) return 'board';
    if (isKnownKanbanLaneKey(readAttributeValue(source, 'lane_key'), laneKeys)) return 'lane';
    if (String(readAttributeValue(source, 'kanban_card') || '') === '1') return 'card';
    return 'other';
}

function isScheduleBreakPolicySource(source) { // NEW: pure policy check keeps break cards out of non-schedule lanes
    return String(readAttributeValue(source, TASK_SCHEDULE_BREAK_ATTR) || '') === '1';
}

function isSameKanbanPolicyCell(left, right) { // NEW: ignore the moved lane itself when checking duplicates
    if (left === right) return true;
    const leftId = left && left.id != null ? String(left.id) : '';
    const rightId = right && right.id != null ? String(right.id) : '';
    return !!leftId && leftId === rightId;
}

function hasDuplicateKanbanLaneSibling(parent, child, siblings, laneKeys) { // NEW: boards may contain one lane per type
    const childLaneKey = String(readAttributeValue(child, 'lane_key') || '');
    if (!childLaneKey || !isKnownKanbanLaneKey(childLaneKey, laneKeys)) return false;
    return (Array.isArray(siblings) ? siblings : []).some(sibling =>
        !isSameKanbanPolicyCell(sibling, child) &&
        getKanbanCellType(sibling, laneKeys) === 'lane' &&
        String(readAttributeValue(sibling, 'lane_key') || '') === childLaneKey
    );
}

function canParentKanbanCell(parent, child, opts) { // NEW: single source of truth for kanban parent-child legality
    const laneKeys = opts && opts.laneKeys;
    const siblings = opts && opts.siblings;
    const parentType = getKanbanCellType(parent, laneKeys);
    const childType = getKanbanCellType(child, laneKeys);

    if (parentType === 'board') {
        return childType === 'lane' && !hasDuplicateKanbanLaneSibling(parent, child, siblings, laneKeys);
    }
    if (parentType === 'lane') {
        if (String(readAttributeValue(parent, 'lane_key') || '') === 'TODO_STAGED' && isScheduleBreakPolicySource(child)) return false;
        return childType === 'card';
    }
    if (childType === 'lane' || childType === 'card') return false;
    return true;
}

// -------------------- Pure task policy: card metadata and scheduler sync --------------------
function normalizeCardNote(value) { // NEW: normalize badge text and truncate by Unicode code point
    if (typeof globalThis !== 'undefined' && globalThis.TrellisFieldProtocol) return globalThis.TrellisFieldProtocol.normalizeAnnotation(value); // NEW: Android shares the existing normalization policy.
    const collapsed = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    return Array.from(collapsed).slice(0, CARD_NOTE_MAX_LENGTH).join('');
}

function normalizeTaskAssigneeRoleIds(value) { // NEW: tolerate malformed external data without mutating it
    let source = value;
    if (typeof source === 'string') {
        if (!source.trim()) return [];
        try { source = JSON.parse(source); } catch (_) { return []; }
    }
    if (!Array.isArray(source)) return [];
    return Array.from(new Set(source.map(id => String(id == null ? '' : id).trim()).filter(Boolean))).sort();
}

function serializeTaskAssigneeRoleIds(value) { // NEW: one stable persisted representation
    const ids = normalizeTaskAssigneeRoleIds(value);
    return ids.length ? JSON.stringify(ids) : null;
}

function hasTaskAssignees(source) {
    return [TASK_ASSIGNEE_ROLE_IDS_ATTR, TASK_ASSIGNEE_TEAM_IDS_ATTR].some(key => normalizeTaskAssigneeRoleIds(readAttributeValue(source, key)).length > 0);
}

function buildCardNotePatch(source, note) { // NEW: empty notes remove only the user annotation attribute
    const currentRaw = String(readAttributeValue(source, CARD_NOTE_ATTR) || '');
    const normalized = normalizeCardNote(note);
    if (currentRaw === normalized) return { changed: false, normalized }; // CHANGE: saving also cleans legacy raw values

    return {
        changed: true,
        normalized,
        attributes: {
            [CARD_NOTE_ATTR]: normalized || null
        }
    };
}

function getTaskDateRange(source, startKey = 'start', endKey = 'end') {
    const startISO = String(readAttributeValue(source, startKey) || '').trim();
    const endISO = String(readAttributeValue(source, endKey) || '').trim();
    const start = parseTaskCalendarISO(startISO);
    const end = parseTaskCalendarISO(endISO);
    if (!start || !end || end.dayNumber < start.dayNumber) return null;

    return {
        startISO,
        endISO,
        durationDays: end.dayNumber - start.dayNumber
    };
}

function buildInitialCardDateAttributes(startISO, endISO) { // NEW: scheduler output becomes the reset baseline
    const range = getTaskDateRange({ start: startISO, end: endISO });
    if (!range) return null;

    return {
        base_start: range.startISO,
        base_end: range.endISO,
        start: range.startISO,
        end: range.endISO
    };
}

/** Parse occurrence planning choices without treating an explicit empty tool list as inheritance. */ // NEW
function readTaskPlanningOverride(source) { // CHANGE
    try { // CHANGE
        const value = JSON.parse(readAttributeValue(source, 'task_planning_override_json') || '{}'); // CHANGE
        return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; // CHANGE
    } catch (_) { return {}; } // CHANGE
} // CHANGE

/** Completed planning choices are historical facts even when their source rule changes. */ // NEW
function isCompletedPlanningTask(source) { // CHANGE
    return getEffectiveWorkflowState(source, null) === 'DONE' || !!readAttributeValue(source, 'completed') || /ARCHIV/i.test(readAttributeValue(source, 'status') || ''); // CHANGE
} // CHANGE

/** Preserve only explicit local planning state; series projections are regenerated from the rule. */ // NEW
function preservedPlanningAttributes(source) { // CHANGE
    const result = {}; // CHANGE
    for (const key of ['task_planning_override_json', 'task_quantity_basis', 'task_quantity_value', 'task_estimated_hours', 'task_equipment_estimate_note']) { // CHANGE
        const value = readAttributeValue(source, key); // CHANGE
        if (value != null) result[key] = value; // CHANGE
    } // CHANGE
    const overrides = readTaskPlanningOverride(source); // CHANGE
    if (overrides.taskTypeId) result.task_type_id = overrides.taskTypeId; // CHANGE
    if (Object.prototype.hasOwnProperty.call(overrides, 'equipmentIds')) result.task_equipment_ids = overrides.equipmentIds == null ? null : JSON.stringify(overrides.equipmentIds); // CHANGE
    else if (readAttributeValue(source, 'task_planning_override_json') == null && readAttributeValue(source, 'task_equipment_ids') != null) { // CHANGE
        const raw = readAttributeValue(source, 'task_equipment_ids'); // CHANGE
        let ids; try { ids = JSON.parse(raw); } catch (_) { ids = String(raw).split(',').map(id => id.trim()).filter(Boolean); } // CHANGE
        if (Array.isArray(ids)) { result.task_equipment_ids = JSON.stringify(ids); result.task_planning_override_json = JSON.stringify({ equipmentIds: ids }); } // CHANGE
    } // CHANGE
    return result; // CHANGE
} // CHANGE

function buildSchedulerTaskMetadataAttributes(task) {
    const source = task && typeof task === 'object' ? task : {};
    const attrs = {};
    const taskTypeId = String(source.task_type_id || source.taskTypeId || '').trim();
    if (taskTypeId) attrs.task_type_id = taskTypeId;
    const schedulerRuleId = String(source.scheduler_rule_id || source.schedulerRuleId || source.rule_id || '').trim();
    if (schedulerRuleId) attrs.scheduler_rule_id = schedulerRuleId;
    const schedulerAnchorStage = String(source.scheduler_anchor_stage || source.schedulerAnchorStage || source.startAnchorStage || '').trim();
    if (schedulerAnchorStage) attrs.scheduler_anchor_stage = schedulerAnchorStage;
    const schedulerMethodCategoryId = String(source.scheduler_method_category_id || source.schedulerMethodCategoryId || source.methodCategoryId || '').trim();
    if (schedulerMethodCategoryId) attrs.scheduler_method_category_id = schedulerMethodCategoryId;
    const schedulerMethodId = String(source.scheduler_method_id || source.schedulerMethodId || source.methodId || '').trim();
    if (schedulerMethodId) attrs.scheduler_method_id = schedulerMethodId;
    const schedulerTaskKey = String(source.scheduler_task_key || source.schedulerTaskKey || '').trim();
    if (schedulerTaskKey) attrs.scheduler_task_key = schedulerTaskKey;
    const schedulerOccurrenceIndex = source.scheduler_occurrence_index ?? source.schedulerOccurrenceIndex;
    if (schedulerOccurrenceIndex !== undefined && schedulerOccurrenceIndex !== null && schedulerOccurrenceIndex !== '') attrs.scheduler_occurrence_index = String(schedulerOccurrenceIndex);
    return attrs;
}

function getSchedulerTaskKey(source) {
    return String(readAttributeValue(source, 'scheduler_task_key') || '').trim();
}

function buildGeneratedTaskSyncAttributes(task) {
    const source = task && typeof task === 'object' ? task : {};
    const attrs = {
        title: String(source.title || 'Task'),
        notes: source.notes ? String(source.notes) : null,
        task_instructions: typeof source.instructions === 'string' ? source.instructions : null, // CHANGE: inherited guidance refreshes without touching the local override.
        task_instruction_provenance_json: source.instructionProvenance ? JSON.stringify(source.instructionProvenance) : null, // CHANGE
        method: source.method ? String(source.method) : null,
        plant_name: source.plant_name ? String(source.plant_name) : null,
        variety_name: source.variety_name ? String(source.variety_name) : null,
        date_override: null
    };
    const dates = buildInitialCardDateAttributes(source.startISO, source.endISO);
    if (dates) Object.assign(attrs, dates);
    Object.assign(attrs, buildSchedulerTaskMetadataAttributes(source));
    attrs.task_equipment_ids = Array.isArray(source.equipmentIds) ? JSON.stringify(source.equipmentIds) : null; // NEW
    attrs.task_planning_override_json = '{}'; // NEW
    return attrs;
}

function buildGeneratedTaskSyncAttributesForExisting(existingSource, task) {
    const attrs = buildGeneratedTaskSyncAttributes(task);
    Object.assign(attrs, preservedPlanningAttributes(existingSource)); // NEW
    if (readAttributeValue(existingSource, 'task_planning_override_json') == null && !Object.prototype.hasOwnProperty.call(preservedPlanningAttributes(existingSource), 'task_planning_override_json')) delete attrs.task_planning_override_json; // NEW: leave unchanged legacy cards untouched.
    if (isCompletedPlanningTask(existingSource)) { // NEW
        for (const name of ['task_type_id', 'task_equipment_ids']) attrs[name] = readAttributeValue(existingSource, name); // CHANGE
    } // CHANGE
    attrs[TASK_SCHEDULER_MISSING_ATTR] = null;
    if (isSchedulerDateLocked(existingSource)) {
        delete attrs.start;
        delete attrs.end;
        delete attrs.base_start;
        delete attrs.base_end;
        delete attrs.date_override;
    }
    return attrs;
}

function generatedTaskAttributesDiffer(existingSource, task) {
    const attrs = buildGeneratedTaskSyncAttributesForExisting(existingSource, task);
    return Object.keys(attrs).some(key => {
        const nextValue = attrs[key] == null ? null : String(attrs[key]);
        const current = readAttributeValue(existingSource, key);
        const currentValue = current == null ? null : String(current);
        return currentValue !== nextValue;
    });
}

function hasDuplicateSchedulerKeys(items, readKey) {
    const seen = new Set();
    for (const item of items || []) {
        const key = readKey(item);
        if (!key) continue;
        if (seen.has(key)) return true;
        seen.add(key);
    }
    return false;
}

function planDifferentialTaskSync(existingRecords, tasks) {
    const existing = Array.isArray(existingRecords) ? existingRecords : [];
    const incoming = Array.isArray(tasks) ? tasks : [];
    const taskKey = task => String(task?.scheduler_task_key || task?.schedulerTaskKey || '').trim();
    const existingKey = record => String(record?.schedulerTaskKey || getSchedulerTaskKey(record?.source || record) || '').trim();
    if (incoming.some(task => !taskKey(task))) return { legacyReplace: true, creates: [], updates: [], removes: [], missing: [], unchanged: [] };
    if (existing.some(record => !existingKey(record))) return { legacyReplace: true, creates: [], updates: [], removes: [], missing: [], unchanged: [] };
    if (hasDuplicateSchedulerKeys(incoming, taskKey) || hasDuplicateSchedulerKeys(existing, existingKey)) return { legacyReplace: true, creates: [], updates: [], removes: [], missing: [], unchanged: [] };
    const existingByKey = new Map(existing.map(record => [existingKey(record), record]));
    const incomingKeys = new Set(incoming.map(taskKey));
    const creates = [];
    const updates = [];
    const unchanged = [];
    const missing = [];
    for (const task of incoming) {
        const key = taskKey(task);
        const record = existingByKey.get(key);
        if (!record) {
            creates.push({ key, task });
            continue;
        }
        const source = record.source || record;
        if (generatedTaskAttributesDiffer(source, task)) updates.push({ key, record, task });
        else unchanged.push({ key, record, task });
    }
    const removes = existing
        .filter(record => !incomingKeys.has(existingKey(record)))
        .filter(record => {
            if (!isUserTouchedSchedulerRecord(record)) return true;
            missing.push({ key: existingKey(record), record });
            return false;
        })
        .map(record => ({ key: existingKey(record), record }));
    return { legacyReplace: false, creates, updates, removes, missing, unchanged };
}

function planTaskAssignmentReplacement(existingRecords, tasks) { // NEW: full regeneration maps assignments only across unambiguous stable occurrence identities
    const existing = Array.isArray(existingRecords) ? existingRecords : [];
    const incoming = Array.isArray(tasks) ? tasks : [];
    const existingKey = record => String(record && (record.schedulerTaskKey || getSchedulerTaskKey(record.source || record)) || '').trim();
    const incomingKey = task => String(task && (task.scheduler_task_key || task.schedulerTaskKey) || '').trim();
    const countKeys = (items, readKey) => {
        const counts = new Map();
        items.forEach(item => { const key = readKey(item); if (key) counts.set(key, (counts.get(key) || 0) + 1); });
        return counts;
    };
    const existingCounts = countKeys(existing, existingKey);
    const incomingCounts = countKeys(incoming, incomingKey);
    const preserved = [];
    const retainMissing = [];
    existing.forEach(record => {
        const source = record && (record.source || record);
        const roleIds = normalizeTaskAssigneeRoleIds(readAttributeValue(source, TASK_ASSIGNEE_ROLE_IDS_ATTR));
        const teamIds = normalizeTaskAssigneeRoleIds(readAttributeValue(source, TASK_ASSIGNEE_TEAM_IDS_ATTR));
        const instructionOverride = readAttributeValue(source, TASK_INSTRUCTION_OVERRIDE_ATTR); // CHANGE
        if (isCompletedPlanningTask(source)) { retainMissing.push(record); return; } // NEW
        const planningAttributes = preservedPlanningAttributes(source); // NEW
        const hasPlanning = Object.keys(readTaskPlanningOverride(source)).length > 0 || readAttributeValue(source, 'task_equipment_ids') != null || readAttributeValue(source, 'task_quantity_value') != null; // NEW
        if (!roleIds.length && !teamIds.length && instructionOverride == null && !hasPlanning) return; // CHANGE: full replacement also preserves local instruction edits.
        const key = existingKey(record);
        if (key && existingCounts.get(key) === 1 && incomingCounts.get(key) === 1) preserved.push({ key, roleIds, ...(teamIds.length ? { teamIds } : {}), ...(Object.keys(planningAttributes).length ? { planningAttributes } : {}), ...(instructionOverride != null ? { instructionOverride } : {}) }); // CHANGE
        else retainMissing.push(record); // NEW: unsafe mappings remain explicit instead of silently losing user assignments
    });
    return { preserved, retainMissing };
}

function buildCardDateOverridePatch(source, newStartISO) { // NEW: pure patch builder keeps mutation orchestration small
    const current = getTaskDateRange(source);
    const nextStart = parseTaskCalendarISO(newStartISO);
    if (!current || !nextStart) return null;
    if (current.startISO === String(newStartISO).trim()) return { changed: false };

    const nextEndISO = shiftTaskCalendarISO(String(newStartISO).trim(), current.durationDays);
    if (!nextEndISO) return null;

    // Legacy cards capture their current valid dates as the baseline on first edit.
    const storedBaseline = getTaskDateRange(source, 'base_start', 'base_end');
    const baseline = storedBaseline || current;

    return {
        changed: true,
        attributes: {
            base_start: baseline.startISO,
            base_end: baseline.endISO,
            start: String(newStartISO).trim(),
            end: nextEndISO,
            date_override: '1'
        }
    };
}

function buildCardDateResetPatch(source) {
    const baseline = getTaskDateRange(source, 'base_start', 'base_end');
    if (!baseline) return null;

    return {
        start: baseline.startISO,
        end: baseline.endISO,
        date_override: null,
        [TASK_MANUAL_STAGED_ATTR]: null
    };
}

// -------------------- Pure task policy: repeat visibility --------------------
function normalizeRepeatIdentityText(value) { // NEW: repeat identity uses stable case-insensitive text fields
    return String(value == null ? '' : value).trim().toLowerCase();
}

function normalizeRepeatLinkedIds(value) { // NEW: link order must not split otherwise identical repeat series
    return Array.from(new Set(String(value == null ? '' : value)
        .split(',')
        .map(id => id.trim())
        .filter(Boolean)))
        .sort();
}

function buildRepeatSeriesKey(source) { // NEW: dates intentionally do not participate in repeat identity
    const linkedIds = normalizeRepeatLinkedIds(readAttributeValue(source, 'linkedTo'));
    if (linkedIds.length === 0) return null; // NEW: unlinked cards cannot form a reliable series

    return JSON.stringify([ // NEW: structured encoding prevents delimiter collisions
        linkedIds,
        normalizeRepeatIdentityText(readAttributeValue(source, 'plant_name')),
        normalizeRepeatIdentityText(readAttributeValue(source, 'method')),
        normalizeRepeatIdentityText(readAttributeValue(source, 'title'))
    ]);
}

function compareRepeatCalendarValues(left, right, latestFirst = false) { // CHANGE: reverse valid dates only; malformed dates always sort last
    const leftDate = parseTaskCalendarISO(left);
    const rightDate = parseTaskCalendarISO(right);
    if (leftDate && rightDate) return (leftDate.dayNumber - rightDate.dayNumber) * (latestFirst ? -1 : 1); // CHANGE
    if (leftDate) return -1;
    if (rightDate) return 1;
    return 0;
}

function compareRepeatOccurrenceRecords(left, right, latestFirst = false) { // CHANGE: shared deterministic ordering for board representatives and connectors
    return compareRepeatCalendarValues(left && left.startISO, right && right.startISO, latestFirst) || // CHANGE
        compareRepeatCalendarValues(left && left.endISO, right && right.endISO, latestFirst) || // CHANGE
        String(left && left.id || '').localeCompare(String(right && right.id || ''));
}

/** Selects one connector per board/series without changing card or relationship state. */ // NEW
function planRepeatSeriesLinkVisibility(records) { // NEW
    const groups = new Map(); // NEW
    const visibility = new Map(); // NEW: absent ids retain the ordinary non-repeating link policy
    (Array.isArray(records) ? records : []).forEach(record => { // NEW
        if (!record || !record.seriesKey) return; // NEW
        const key = JSON.stringify([String(record.boardId || ''), record.seriesKey]); // NEW
        if (!groups.has(key)) groups.set(key, []); // NEW
        groups.get(key).push(record); // NEW
    }); // NEW
    groups.forEach(group => { // NEW
        if (group.length < 2) return; // NEW
        group.forEach(record => visibility.set(String(record.id), false)); // NEW
        const eligible = group.filter(record => !record.yearHidden); // NEW
        const unfinished = eligible.filter(record => record.workflowState !== 'DONE'); // NEW: staged work is unfinished too
        const ordered = (unfinished.length ? unfinished : eligible).slice() // NEW
            .sort((left, right) => compareRepeatOccurrenceRecords(left, right, unfinished.length === 0)); // NEW
        if (ordered.length) visibility.set(String(ordered[0].id), true); // NEW
    }); // NEW
    return visibility; // NEW
} // NEW

function isCardVisibilityEligible(source) { // NEW: paging and lane counts share the same derived visibility rule
    return readAttributeValue(source, 'repeat_hidden') !== '1'; // CHANGE: year visibility is supplied by the local controller.
}

const TASK_LANE_HEADER_HEIGHT = 40; // NEW: stable two-line title band for every non-day lane
const TASK_LANE_STACK_BORDER = 20; // CHANGE: matches the canonical editor stack layout inset
const TASK_LANE_PAGER_MARGIN_TOP = 20; // NEW: reserves a 28px pager row without narrowing cards
const TASK_LANE_STACK_SPACING = 20; // NEW: matches LANE_STYLE_BASE stackSpacing
const TASK_LANE_MIN_CARD_HEIGHT = DEFAULT_TASK_CARD_HEIGHT; // CHANGE: full task cards must never be clamped below the standard 80px height
const TASK_LANE_MIN_HEIGHT = 126; // NEW: shared full and week non-day lane minimum

/**
 * Builds deterministic contiguous pages from authored card heights.
 * The returned heights are the only values that may be persisted as clamps.
 */
function buildTaskLanePagePlan(cardHeights, laneHeight) {
    const normalizedLaneHeight = Math.max(TASK_LANE_MIN_HEIGHT, Math.round(Number(laneHeight) || TASK_LANE_MIN_HEIGHT));
    const inputHeights = Array.isArray(cardHeights) ? cardHeights : [];
    const normalizedHeights = inputHeights.map(height => Math.max(TASK_LANE_MIN_CARD_HEIGHT, Math.round(Number(height) || DEFAULT_TASK_CARD_HEIGHT)));
    const unpagedUsableHeight = Math.max(TASK_LANE_MIN_CARD_HEIGHT, normalizedLaneHeight - TASK_LANE_HEADER_HEIGHT - (TASK_LANE_STACK_BORDER * 2));
    const unpagedHeights = normalizedHeights.map(height => Math.min(height, unpagedUsableHeight));
    const stackHeight = heights => heights.reduce((total, height) => total + height, 0) + Math.max(0, heights.length - 1) * TASK_LANE_STACK_SPACING;

    if (stackHeight(unpagedHeights) <= unpagedUsableHeight) {
        return Object.freeze({
            paged: false,
            heights: Object.freeze(unpagedHeights),
            pages: Object.freeze([{ start: 0, end: unpagedHeights.length }]),
            usableHeight: unpagedUsableHeight,
            pagerMarginTop: 0
        });
    }

    const pagedUsableHeight = Math.max(TASK_LANE_MIN_CARD_HEIGHT, unpagedUsableHeight - TASK_LANE_PAGER_MARGIN_TOP);
    const pagedHeights = normalizedHeights.map(height => Math.min(height, pagedUsableHeight));
    const pages = [];
    let pageStart = 0;
    let pageHeight = 0;
    pagedHeights.forEach((height, index) => {
        const nextHeight = pageHeight === 0 ? height : pageHeight + TASK_LANE_STACK_SPACING + height;
        if (pageHeight > 0 && nextHeight > pagedUsableHeight) {
            pages.push(Object.freeze({ start: pageStart, end: index }));
            pageStart = index;
            pageHeight = height;
        } else {
            pageHeight = nextHeight;
        }
    });
    pages.push(Object.freeze({ start: pageStart, end: pagedHeights.length }));

    return Object.freeze({
        paged: true,
        heights: Object.freeze(pagedHeights),
        pages: Object.freeze(pages),
        usableHeight: pagedUsableHeight,
        pagerMarginTop: TASK_LANE_PAGER_MARGIN_TOP
    });
}

function planRepeatSeriesVisibility(records) { // NEW: pure planner keeps board mutation orchestration small
    const input = Array.isArray(records) ? records : [];
    const plannedById = new Map();
    const groupsByKey = new Map();

    input.forEach(record => {
        const id = String(record && record.id || '');
        plannedById.set(id, { // NEW: defaults also clear stale derived repeat state
            id,
            repeating: false,
            repeatHidden: false,
            repeatBadge: ''
        });

        const key = record && record.seriesKey;
        if (!key) return;
        if (!groupsByKey.has(key)) groupsByKey.set(key, []);
        groupsByKey.get(key).push(record);
    });

    groupsByKey.forEach(group => {
        const eligible = group
            .filter(record => !(record && record.yearHidden))
            .slice()
            .sort(compareRepeatOccurrenceRecords);
        if (eligible.length < 2) return; // NEW: one eligible occurrence is not rendered as a repeat series

        const expanded = group.some(record => !!(record && record.expanded));
        const indexById = new Map();
        eligible.forEach((record, index) => indexById.set(String(record.id || ''), index));

        if (expanded) {
            eligible.forEach(record => {
                const id = String(record.id || '');
                plannedById.set(id, {
                    id,
                    repeating: true,
                    repeatHidden: false,
                    repeatBadge: `${indexById.get(id) + 1}/${eligible.length}`
                });
            });
            return;
        }

        const recordsByLane = new Map();
        eligible.forEach(record => {
            const laneKey = String(record.laneKey || '');
            if (!recordsByLane.has(laneKey)) recordsByLane.set(laneKey, []);
            recordsByLane.get(laneKey).push(record);
        });

        recordsByLane.forEach(laneRecords => {
            const orderedLaneRecords = laneRecords.slice().sort(compareRepeatOccurrenceRecords);
            orderedLaneRecords.forEach((record, laneIndex) => {
                const id = String(record.id || '');
                const hiddenInLane = orderedLaneRecords.length - 1;
                plannedById.set(id, {
                    id,
                    repeating: true,
                    repeatHidden: laneIndex > 0,
                    repeatBadge: laneIndex === 0
                        ? `${indexById.get(id) + 1}/${eligible.length}${hiddenInLane > 0 ? ` +${hiddenInLane}` : ''}`
                        : ''
                });
            });
        });
    });

    return input.map(record => plannedById.get(String(record && record.id || '')));
}

function isEditableCardDateLane(laneKey) {
    return EDITABLE_CARD_DATE_LANES.has(String(laneKey || ''));
}

const TASK_REFLOW_SCOPE_NAMES = Object.freeze(['full', 'classification', 'layout', 'lanes', 'badges']); // NEW: public scope names for board reflow callers
const TASK_REFLOW_COMMAND_SCOPES = Object.freeze({ // NEW: pure command-to-scope policy for tests and command routing
    boardNavigation: 'full',
    workflow: 'classification',
    drop: 'classification',
    dateEdit: 'classification',
    editHours: 'layout',
    dayLaneResize: 'layout',
    boardResize: 'layout',
    selection: 'badges',
    selectedPeriodStagedPaging: 'lanes',
    stagedBadgeRefresh: 'badges',
    noteEdit: 'badges'
});

function normalizeTaskReflowScopePlan(scope) { // NEW: folds requested scopes into pass flags while preserving conservative behavior
    const raw = scope == null || scope === ''
        ? ['full']
        : (Array.isArray(scope) ? scope : String(scope).split(/[,\s+]+/));
    const requested = raw.map(item => String(item || '').trim()).filter(Boolean);
    const valid = requested.filter(item => TASK_REFLOW_SCOPE_NAMES.indexOf(item) >= 0);
    const wantsFull = valid.length === 0 || valid.indexOf('full') >= 0;
    const wantsClassification = wantsFull || valid.indexOf('classification') >= 0;
    const wantsLayout = wantsFull || wantsClassification || valid.indexOf('layout') >= 0;
    const wantsLanes = wantsFull || wantsClassification || wantsLayout || valid.indexOf('lanes') >= 0;
    const wantsBadges = wantsFull || wantsClassification || wantsLayout || valid.indexOf('badges') >= 0;
    return Object.freeze({
        requested: wantsFull ? ['full'] : valid.slice(),
        full: wantsFull,
        classification: wantsClassification,
        lanes: wantsLanes,
        layout: wantsLayout,
        badges: wantsBadges
    });
}

function getTaskReflowScopeForCommand(commandName) { // NEW: single pure map for command categories that intentionally narrow reflow work
    return TASK_REFLOW_COMMAND_SCOPES[commandName] || 'full';
}

// -------------------- Pure core seams -------------------- // CHANGE: explicit internal policy boundaries without splitting this plugin file
const TaskPolicyCore = Object.freeze({
    parseTaskCalendarISO,
    shiftTaskCalendarISO,
    normalizeTaskViewMode,
    normalizeWorkflowState,
    getTaskWeekStartISO,
    getTaskWeekEndISO,
    isTaskDateInWeek,
    getWeekLaneKeyForDate,
    getDateForWeekLaneKey,
    clampTaskDayToWeek,
    clampTaskStartToVisibleWeek,
    shiftTaskDayWithinWeek,
    getTaskViewLaneKeys,
    normalizeTaskVisibleLaneKeys,
    serializeTaskVisibleLaneKeys,
    getTaskVisibleLaneKeysForMode,
    deriveWorkflowStateFromLaneKey,
    getEffectiveWorkflowState,
    isManualStagedSource,
    isPhysicallyOrManuallyStaged,
    isUserTouchedSchedulerCard,
    isUserTouchedSchedulerRecord,
    buildWorkflowPatch,
    buildIncompletePatch,
    decideTaskViewLaneKey,
    selectedPeriodStagedSortEnabled,
    buildSelectedPeriodStagedSortKey,
    compareSelectedPeriodStagedRecords,
    buildSelectedPeriodStagedStartText,
    buildSelectedPeriodStagedDueText,
    buildStagedStartDateAllocationPatch,
    normalizeTaskReflowScopePlan,
    getTaskReflowScopeForCommand
});

const SchedulePolicyCore = Object.freeze({
    snapScheduleMinutes,
    scheduleMinutesToPx,
    schedulePxToMinutes,
    scheduleMinuteOffsetToPx,
    schedulePxDeltaToMinutes,
    getDateScopedScheduleOrder,
    compareDateScopedScheduleOrderRecords,
    normalizeWeekDayLaneWidth,
    normalizeWeekDayLaneWidths,
    serializeWeekDayLaneWidths,
    normalizeNonDayLaneWidth,
    normalizeNonDayLaneWidths,
    serializeNonDayLaneWidths,
    normalizeWeekBoardHeight,
    normalizeWeekBoardHeights,
    serializeWeekBoardHeights,
    formatScheduleTimeRange,
    normalizeWorkHourWindow,
    normalizeWeekWorkHours,
    defaultWeekWorkHours,
    serializeWeekWorkHours,
    resolveWeekWorkHours,
    workWindowDurationMinutes,
    buildWeekTimeScale,
    getWeekTimeScaleOffsetPx,
    defaultScheduleDurationFromHours,
    buildStackSchedulePlan
});

const TASK_REFLOW_TEST_COUNTER_KEYS = Object.freeze(['classification', 'layout', 'lanes', 'badges', 'boardLayout', 'schedulePack', 'labelWriteSkip', // CHANGE
    'presentation', 'scan', 'reflow', 'paging', 'boardRefresh', 'laneRefresh', 'geometryWrite', 'visibilityWrite', 'derivedWrite', 'derivedSkip']);

function getTaskReflowTestCounters() { // NEW: test-only runtime instrumentation, never persisted on graph cells
    if (typeof globalThis === 'undefined' || !globalThis.__TRELLIS_TASK_MANAGER_TEST__) return null;
    const existing = globalThis.__TRELLIS_TASK_REFLOW_COUNTERS__;
    if (existing && typeof existing === 'object') return existing;
    const counters = {};
    TASK_REFLOW_TEST_COUNTER_KEYS.forEach(key => { counters[key] = 0; });
    globalThis.__TRELLIS_TASK_REFLOW_COUNTERS__ = counters;
    return counters;
}

function bumpTaskReflowTestCounter(key) {
    const counters = getTaskReflowTestCounters();
    if (!counters || TASK_REFLOW_TEST_COUNTER_KEYS.indexOf(key) < 0) return;
    counters[key] = (Number(counters[key]) || 0) + 1;
}

function snapshotTaskReflowTestCounters() {
    const counters = getTaskReflowTestCounters();
    const out = {};
    TASK_REFLOW_TEST_COUNTER_KEYS.forEach(key => { out[key] = counters ? Number(counters[key]) || 0 : 0; });
    return out;
}

function resetTaskReflowTestCounters() {
    const counters = getTaskReflowTestCounters();
    if (!counters) return snapshotTaskReflowTestCounters();
    TASK_REFLOW_TEST_COUNTER_KEYS.forEach(key => { counters[key] = 0; });
    return snapshotTaskReflowTestCounters();
}

// -------------------- Test hook surface --------------------
if (typeof globalThis !== 'undefined' && globalThis.__TRELLIS_TASK_MANAGER_TEST__) { // FIX: no runtime exposure unless tests opt in
    globalThis.__TRELLIS_TASK_MANAGER_TEST_HOOKS__ = {
        TaskPolicyCore, // CHANGE: grouped core seam exposed only to opt-in tests
        SchedulePolicyCore, // CHANGE: grouped core seam exposed only to opt-in tests
        normalizeTaskReplacementDetail,
        applyImmediateTaskReplacement,
        parseTaskCalendarISO: TaskPolicyCore.parseTaskCalendarISO,
        shiftTaskCalendarISO: TaskPolicyCore.shiftTaskCalendarISO,
        normalizeTaskViewMode: TaskPolicyCore.normalizeTaskViewMode,
        getTaskWeekStartISO: TaskPolicyCore.getTaskWeekStartISO,
        getTaskWeekEndISO: TaskPolicyCore.getTaskWeekEndISO,
        isTaskDateInWeek: TaskPolicyCore.isTaskDateInWeek,
        getWeekLaneKeyForDate: TaskPolicyCore.getWeekLaneKeyForDate,
        getDateForWeekLaneKey: TaskPolicyCore.getDateForWeekLaneKey,
        clampTaskDayToWeek: TaskPolicyCore.clampTaskDayToWeek,
        clampTaskStartToVisibleWeek: TaskPolicyCore.clampTaskStartToVisibleWeek,
        shiftTaskDayWithinWeek: TaskPolicyCore.shiftTaskDayWithinWeek,
        getTaskViewLaneKeys: TaskPolicyCore.getTaskViewLaneKeys,
        normalizeTaskVisibleLaneKeys: TaskPolicyCore.normalizeTaskVisibleLaneKeys,
        serializeTaskVisibleLaneKeys: TaskPolicyCore.serializeTaskVisibleLaneKeys,
        getTaskVisibleLaneKeysForMode: TaskPolicyCore.getTaskVisibleLaneKeysForMode,
        deriveWorkflowStateFromLaneKey: TaskPolicyCore.deriveWorkflowStateFromLaneKey,
        getEffectiveWorkflowState: TaskPolicyCore.getEffectiveWorkflowState,
        isManualStagedSource: TaskPolicyCore.isManualStagedSource,
        isPhysicallyOrManuallyStaged: TaskPolicyCore.isPhysicallyOrManuallyStaged,
        isUserTouchedSchedulerCard: TaskPolicyCore.isUserTouchedSchedulerCard,
        isUserTouchedSchedulerRecord: TaskPolicyCore.isUserTouchedSchedulerRecord,
        buildWorkflowPatch: TaskPolicyCore.buildWorkflowPatch,
        buildStagedStartDateAllocationPatch: TaskPolicyCore.buildStagedStartDateAllocationPatch,
        buildIncompletePatch: TaskPolicyCore.buildIncompletePatch,
        decideTaskViewLaneKey: TaskPolicyCore.decideTaskViewLaneKey,
        selectedPeriodStagedSortEnabled: TaskPolicyCore.selectedPeriodStagedSortEnabled,
        buildSelectedPeriodStagedSortKey: TaskPolicyCore.buildSelectedPeriodStagedSortKey,
        compareSelectedPeriodStagedRecords: TaskPolicyCore.compareSelectedPeriodStagedRecords,
        buildSelectedPeriodStagedStartText: TaskPolicyCore.buildSelectedPeriodStagedStartText,
        buildSelectedPeriodStagedDueText: TaskPolicyCore.buildSelectedPeriodStagedDueText,
        normalizeTaskReflowScopePlan: TaskPolicyCore.normalizeTaskReflowScopePlan,
        getTaskReflowScopeForCommand: TaskPolicyCore.getTaskReflowScopeForCommand,
        snapshotTaskReflowTestCounters,
        resetTaskReflowTestCounters,
        snapScheduleMinutes: SchedulePolicyCore.snapScheduleMinutes,
        scheduleMinutesToPx: SchedulePolicyCore.scheduleMinutesToPx,
        schedulePxToMinutes: SchedulePolicyCore.schedulePxToMinutes,
        scheduleMinuteOffsetToPx: SchedulePolicyCore.scheduleMinuteOffsetToPx,
        getDateScopedScheduleOrder: SchedulePolicyCore.getDateScopedScheduleOrder,
        compareDateScopedScheduleOrderRecords: SchedulePolicyCore.compareDateScopedScheduleOrderRecords,
        normalizeWeekDayLaneWidth: SchedulePolicyCore.normalizeWeekDayLaneWidth,
        normalizeWeekDayLaneWidths: SchedulePolicyCore.normalizeWeekDayLaneWidths,
        serializeWeekDayLaneWidths: SchedulePolicyCore.serializeWeekDayLaneWidths,
        normalizeWeekBoardHeight: SchedulePolicyCore.normalizeWeekBoardHeight,
        normalizeWeekBoardHeights: SchedulePolicyCore.normalizeWeekBoardHeights,
        serializeWeekBoardHeights: SchedulePolicyCore.serializeWeekBoardHeights,
        formatScheduleTimeRange: SchedulePolicyCore.formatScheduleTimeRange,
        normalizeWorkHourWindow: SchedulePolicyCore.normalizeWorkHourWindow,
        normalizeWeekWorkHours: SchedulePolicyCore.normalizeWeekWorkHours,
        defaultWeekWorkHours: SchedulePolicyCore.defaultWeekWorkHours,
        serializeWeekWorkHours: SchedulePolicyCore.serializeWeekWorkHours,
        resolveWeekWorkHours: SchedulePolicyCore.resolveWeekWorkHours,
        workWindowDurationMinutes: SchedulePolicyCore.workWindowDurationMinutes,
        buildWeekTimeScale: SchedulePolicyCore.buildWeekTimeScale,
        getWeekTimeScaleOffsetPx: SchedulePolicyCore.getWeekTimeScaleOffsetPx,
        defaultScheduleDurationFromHours: SchedulePolicyCore.defaultScheduleDurationFromHours,
        buildStackSchedulePlan: SchedulePolicyCore.buildStackSchedulePlan,
        getTaskDateRange,
        buildInitialCardDateAttributes,
        readTaskPlanningOverride, preservedPlanningAttributes, isCompletedPlanningTask, // NEW
        buildSchedulerTaskMetadataAttributes,
        getSchedulerTaskKey,
        buildGeneratedTaskSyncAttributes,
        buildGeneratedTaskSyncAttributesForExisting,
        planDifferentialTaskSync,
        planTaskAssignmentReplacement,
        buildCardDateOverridePatch,
        buildCardDateResetPatch,
        isEditableCardDateLane,
        normalizeCardNote,
        buildCardNotePatch,
        normalizeTaskAssigneeRoleIds,
        serializeTaskAssigneeRoleIds,
        hasTaskAssignees,
        normalizeRepeatIdentityText,
        normalizeRepeatLinkedIds,
        buildRepeatSeriesKey,
        compareRepeatOccurrenceRecords,
        planRepeatSeriesLinkVisibility, // NEW: opt-in behavioral test seam for connector selection
        isCardVisibilityEligible,
        buildTaskLanePagePlan,
        planRepeatSeriesVisibility,
        getKanbanCellType,
        canParentKanbanCell
    };
}

// -------------------- Runtime facade -------------------- // CHANGE: one plugin entrypoint with explicit internal seams
function createGardenTaskManagerRuntime({ ui, taskPolicy, schedulePolicy }) {
    return Object.freeze({
        install: function () {
            taskPolicy = taskPolicy || TaskPolicyCore;
            schedulePolicy = schedulePolicy || SchedulePolicyCore;
    const graph = ui.editor.graph;
    const model = graph.getModel();
    let taskPresentation = null, renderingTaskView = false, canonicalTaskView = false; // NEW: personal reflow runs only inside the reversible presentation boundary.
    const personalTaskFields = new Set(['task_view_mode', 'task_selected_day', 'task_selected_week_start', 'task_page_anchor_card_id', 'repeat_expanded']);
    const preferences = window.TrellisPreferences?.install(ui); const projectedTaskCells=new Set(), scheduleOrderDirty=new WeakSet(); // NEW
    function taskViewBucket(cell) { // NEW
      const board = isBoardCell(cell) ? cell : findBoardAncestor(cell); // NEW
      return preferences?.bucket('task-view', [String(board?.id || cell.id), ...(board && board !== cell ? [String(cell.id)] : [])], { // NEW
        cell, // NEW
        windowLocal: true // NEW
      }); // NEW
    } // NEW
    function personalTaskValue(cell, key) { // NEW
      const defaults = { // NEW
        task_view_mode: 'FULL', // NEW
        task_selected_week_start: getTaskWeekStartISO(todayISO()), // NEW
        task_selected_day: getTaskWeekStartISO(todayISO()) // NEW
      }; // NEW
      if (canonicalTaskView) return key === 'repeat_expanded' ? '1' : defaults[key] ?? null; // NEW
      const bucket = taskViewBucket(cell); // NEW
      return bucket?.read(key, defaults[key] ?? null) ?? defaults[key] ?? null; // NEW
    } // NEW
    /** Clone presentation data while retaining native cell identities in paging records. */ // CHANGE
    function cloneTaskDisplayData(value) { // CHANGE
      if (value == null || typeof value !== 'object' || value.vertex || value.edge) return value; // CHANGE
      if (value.cloneNode) return value.cloneNode(true); // CHANGE
      if (value.clone) return value.clone(); // CHANGE
      if (Array.isArray(value)) return value.map(cloneTaskDisplayData); // CHANGE
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cloneTaskDisplayData(item)])); // CHANGE
    } // CHANGE
    function taskDisplayEqual(a, b) { // CHANGE
      if (a === b) return true; // CHANGE
      if (a == null || b == null || typeof a !== 'object' || typeof b !== 'object') return false; // CHANGE
      if (a.vertex || a.edge || b.vertex || b.edge) return false; // CHANGE
      if (a.isEqualNode) return !!b.isEqualNode && a.isEqualNode(b); // CHANGE
      const keys = Object.keys(a); // CHANGE
      return keys.length === Object.keys(b).length && keys.every(key => Object.prototype.hasOwnProperty.call(b, key) && taskDisplayEqual(a[key], b[key])); // CHANGE
    } // CHANGE
    /** Full captures are temporary comparison inputs, never a replay target. */ // CHANGE
    function captureTaskDisplay() { // CHANGE
      return { // CHANGE
        root: model.getRoot(), // CHANGE
        paging: new Map(Array.from(lanePagingStates, ([id, state]) => [id, cloneTaskDisplayData(state)])), // CHANGE
        cells: { ...model.cells }, // CHANGE
        states: new Map(Object.values(model.cells || {}).map(cell => [cell, { // CHANGE
          value: cloneTaskDisplayData(cell.value), geometry: cloneTaskDisplayData(cell.geometry), // CHANGE
          style: cell.style, visible: cell.visible, collapsed: cell.collapsed, // CHANGE
          parent: cell.parent, children: cell.children?.slice() || null // CHANGE
        }])) // CHANGE
      }; // CHANGE
    } // CHANGE
    /** Replay only fields changed by this task render. Native folding and other adapters keep their own state. */ // CHANGE
    function taskDisplayChanges(before, after) { // CHANGE
      if (before.root !== after.root) return []; // CHANGE
      const changes = [], root = before.root; // CHANGE
      const structural = new Set([...before.states.keys(), ...after.states.keys()].filter(cell => !before.states.has(cell) || !after.states.has(cell))); // CHANGE
      const current = cell => model.getRoot() === root && (model.getCell(cell.id) === cell || structural.has(cell) && !model.getCell(cell.id)); // CHANGE
      for (const id of new Set([...Object.keys(before.cells), ...Object.keys(after.cells)])) { // CHANGE
        const previous = before.cells[id], next = after.cells[id]; // CHANGE
        if (previous === next) continue; // CHANGE
        let undo = true; // CHANGE
        changes.push({ execute() { // CHANGE
          if (model.getRoot() !== root || model.cells[id] !== (undo ? next : previous)) return; // CHANGE
          const target = undo ? previous : next; // CHANGE
          if (target) model.cells[id] = target; else delete model.cells[id]; // CHANGE
          undo = !undo; // CHANGE
        } }); // CHANGE
      } // CHANGE
      for (const cell of new Set([...before.states.keys(), ...after.states.keys()])) { // CHANGE
        const existing = before.states.get(cell) || after.states.get(cell); // CHANGE
        const detached = { ...existing, parent: null, children: null }; // CHANGE
        const a = before.states.get(cell) || detached, b = after.states.get(cell) || detached; // CHANGE
        const fields = ['style', 'visible', 'collapsed', 'parent'].filter(key => a[key] !== b[key]); // CHANGE
        const sameXmlShape = a.value?.nodeType === 1 && b.value?.nodeType === 1 && a.value.nodeName === b.value.nodeName && a.value.namespaceURI === b.value.namespaceURI && Array.from(a.value.childNodes).length === Array.from(b.value.childNodes).length && Array.from(a.value.childNodes).every((node, index) => node.isEqualNode(b.value.childNodes[index])); // CHANGE
        const attributes = sameXmlShape ? [...new Set([...Array.from(a.value.attributes, attr => attr.name), ...Array.from(b.value.attributes, attr => attr.name)])].filter(key => a.value.getAttribute(key) !== b.value.getAttribute(key)) : []; // CHANGE
        if (!sameXmlShape && !taskDisplayEqual(a.value, b.value)) fields.push('value'); // CHANGE
        const geometryKeys = a.geometry && b.geometry ? [...new Set([...Object.keys(a.geometry), ...Object.keys(b.geometry)])].filter(key => !taskDisplayEqual(a.geometry[key], b.geometry[key])) : []; // CHANGE
        if ((!a.geometry || !b.geometry) && a.geometry !== b.geometry) fields.push('geometry'); // CHANGE
        const childrenChanged = (a.children || []).length !== (b.children || []).length || (a.children || []).some((child, index) => child !== b.children[index]); // CHANGE
        if (!fields.length && !attributes.length && !geometryKeys.length && !childrenChanged) continue; // CHANGE
        let undo = true; // CHANGE
        changes.push({ cell, execute() { // CHANGE
          if (!current(cell)) return; // CHANGE
          const target = undo ? a : b, source = undo ? b : a; // CHANGE
          if (target.parent && !current(target.parent)) return; // CHANGE: never attach a cell to a deleted or replaced parent.
          const foldedDifferently = !!cell.collapsed !== !!source.collapsed; // CHANGE
          if (geometryKeys.length && cell.geometry) { // CHANGE
            const geometry = cell.geometry.clone(); // CHANGE
            // Position offsets move both bound sets. A later native fold owns its visible and alternate sizes. // CHANGE
            for (const key of ['x', 'y']) if (geometryKeys.includes(key)) { // CHANGE
              const offset = target.geometry[key] - source.geometry[key]; // CHANGE
              geometry[key] += offset; // CHANGE
              if (geometry.alternateBounds) geometry.alternateBounds[key] += offset; // CHANGE
            } // CHANGE
            for (const key of geometryKeys) if (key !== 'x' && key !== 'y' && !(foldedDifferently && ['width', 'height', 'alternateBounds'].includes(key))) geometry[key] = cloneTaskDisplayData(target.geometry[key]); // CHANGE
            cell.geometry = geometry; // CHANGE
          } // CHANGE
          for (const key of fields) cell[key] = key === 'parent' ? target[key] : cloneTaskDisplayData(target[key]); // CHANGE
          if (attributes.length && cell.value?.nodeType === 1) { // CHANGE
            const value = cell.value.cloneNode(true); // CHANGE
            for (const key of attributes) { const text = target.value.getAttribute(key); if (text == null) value.removeAttribute(key); else value.setAttribute(key, text); } // CHANGE
            cell.value = value; // CHANGE
          } // CHANGE
          if (childrenChanged) { // CHANGE
            const managed = new Set([...(a.children || []), ...(b.children || [])]); // CHANGE
            const children = (cell.children || []).filter(child => !managed.has(child)); // CHANGE
            (target.children || []).filter(current).forEach((child, index) => children.splice(Math.min(index, children.length), 0, child)); // CHANGE
            cell.children = children.length ? children : target.children == null ? null : []; // CHANGE
          } // CHANGE
          undo = !undo; // CHANGE
        } }); // CHANGE
      } // CHANGE
      for (const id of new Set([...before.paging.keys(), ...after.paging.keys()])) { // CHANGE
        const a = before.paging.get(id), b = after.paging.get(id); // CHANGE
        if (taskDisplayEqual(a, b)) continue; // CHANGE
        let undo = true; // CHANGE
        changes.push({ execute() { // CHANGE
          if (model.getRoot() !== root || (a?.lane && !current(a.lane)) || (b?.lane && !current(b.lane))) return; // CHANGE
          const target = undo ? a : b; // CHANGE
          if (target === undefined) lanePagingStates.delete(id); else lanePagingStates.set(id, cloneTaskDisplayData(target)); // CHANGE
          undo = !undo; // CHANGE
        } }); // CHANGE
      } // CHANGE
      return changes; // CHANGE
    } // CHANGE
    /** Canonical encoding and error recovery reverse the same owned changes, without emitting model events. */ // CHANGE
    function reverseTaskDisplay(changes) { // CHANGE
      for (const change of changes.slice().reverse()) change.execute(); // CHANGE
    } // CHANGE
    // The live list packs tightly. The saved Full layout instead keeps the slots
    // of existing siblings, including those created since the last file load.
    const savedTaskSlots = new WeakMap();

    function layoutSavedTaskLane(lane, cards) {
        const { states, slots } = canonicalTaskView;
        const laneGeo = model.getGeometry(lane).clone();
        const first = TASK_LANE_HEADER_HEIGHT + TASK_LANE_STACK_BORDER;
        const width = laneGeo.width - 2 * TASK_LANE_STACK_BORDER;
        const existing = [], pending = [];
        for (const card of cards) {
            const base = states.get(card);
            const remembered = savedTaskSlots.get(card);
            const geo = remembered?.positions.get(lane.id) ||
                (!remembered && base?.parent === lane ? base.geometry : null);
            const height = getPersistedFullCardHeight(card) || DEFAULT_TASK_CARD_HEIGHT;
            if (geo && geo.height === height && geo.x >= 0 && geo.width > 0 && geo.x + geo.width <= laneGeo.width &&
                geo.y >= first && geo.height > 0 && Number.isFinite(geo.y + geo.height)) {
                existing.push({ card, geo, resident: remembered?.laneId === lane.id });
            } else pending.push(card);
        }
        // Reserve saved positions before considering new arrivals or overlapping legacy cards.
        existing.sort((a, b) => a.geo.y - b.geo.y);
        const gaps = [];
        let bottom = first;
        function place(card, geometry) {
            slots.set(card, { laneId: lane.id, geometry });
            setCellGeometryNoUndo(card, geometry);
        }
        // A new or returning task can use its old position only if it fits
        // between current occupants. This also restores exact positions on Undo.
        let nextResident = 0;
        for (const { card, geo, resident } of existing) {
            while (nextResident < existing.length && !existing[nextResident].resident) nextResident++;
            const limit = existing[nextResident]?.geo.y ?? Infinity;
            if (resident) nextResident++;
            if (geo.y < bottom || (!resident && geo.y + geo.height + TASK_LANE_STACK_SPACING > limit)) {
                pending.push(card);
                continue;
            }
            if (geo.y > bottom) gaps.push({ y: bottom, end: geo.y });
            place(card, geo.clone());
            bottom = geo.y + geo.height + TASK_LANE_STACK_SPACING;
        }
        for (const card of pending) {
            const geo = model.getGeometry(card).clone();
            geo.x = TASK_LANE_STACK_BORDER;
            geo.width = width;
            const step = geo.height + TASK_LANE_STACK_SPACING;
            const gap = gaps.find(item => item.y + step <= item.end);
            geo.y = gap ? gap.y : bottom;
            if (gap) gap.y += step;
            else bottom += step;
            place(card, geo);
        }
        laneGeo.height = Math.max(LANE_H, states.get(lane)?.geometry?.height || 0, bottom);
        setCellGeometryNoUndo(lane, laneGeo);
    }

    /** Encode a complete Full arrangement without publishing derived schedule calculations or changing the live view. */ // NEW
    function canonicalTaskPresentation() { // NEW
      const snapshot = captureTaskDisplay(), previousCanonical = canonicalTaskView, previousRendering = renderingTaskView, // CHANGE
        refresh = graph.refresh; // NEW
      const slots = new Map();
      canonicalTaskView = { states: snapshot.states, slots };
      renderingTaskView = true;
      graph.refresh = function () {}; // NEW
      try { // NEW
        scanAllBoards({ // NEW
          insideUpdate: false // NEW
        }); // NEW
        projectTaskModuleBounds(); // NEW
        for (const [cell, state] of snapshot.states) { // NEW
          const derived = cell.value, // NEW
            value = state.value?.cloneNode ? state.value.cloneNode(true) : state.value; // NEW
          if (value?.nodeType === 1 && derived?.nodeType === 1 && (isKanbanCard(cell) || getAttr(cell, 'lane_key'))) { // NEW
            for (const field of ['label', 'badges_html', 'repeat_hidden', 'repeat_badge']) { // NEW
              const text = derived.getAttribute(field); // NEW
              if (text == null) value.removeAttribute(field);else value.setAttribute(field, text); // NEW
            } // NEW
          } // NEW
          if (isKanbanCard(cell)) cell.visible = state.visible; // NEW
          cell.value = value; // NEW
        } // NEW
      } catch (error) { // NEW
        reverseTaskDisplay(taskDisplayChanges(snapshot, captureTaskDisplay())); // CHANGE
        throw error; // NEW
      } finally { // NEW
        graph.refresh = refresh; // NEW
        canonicalTaskView = previousCanonical; renderingTaskView = previousRendering; // CHANGE
      } // NEW
      const changes = taskDisplayChanges(snapshot, captureTaskDisplay()); // CHANGE
      for (const [card, { laneId, geometry }] of slots) {
        const positions = savedTaskSlots.get(card)?.positions || new Map();
        positions.set(laneId, geometry.clone());
        savedTaskSlots.set(card, { laneId, positions });
      }
      return () => reverseTaskDisplay(changes); // CHANGE
    } // NEW
    /** Reuse module sizing and peer collision policy, entirely inside the reversible renderer. */ // NEW
    function projectTaskModuleBounds() { // NEW
      const modules = taskModulesApi(); // NEW
      if (!modules) return; // NEW
      const parents = Object.values(model.cells || {}).filter(isTaskModule).sort((a, b) => String(a.id).localeCompare(String(b.id))); // NEW
      for (const parent of parents) { // NEW
        if (graph.isCellCollapsed(parent)) continue; // CHANGE: preserve the native collapsed bounds until expansion.
        modules.applyModuleMargins?.(parent, { // NEW
          allowShrink: true, // NEW
          manageUpdate: false // NEW
        }); // NEW
        const geometry = model.getGeometry(parent), // NEW
          width = Number(getAttr(parent, 'task_module_width')), // NEW
          height = Number(getAttr(parent, 'task_module_height')); // NEW
        if (!geometry || !width && !height) continue; // NEW
        const next = geometry.clone(); // NEW
        next.width = Math.max(next.width, width || 0); // NEW
        next.height = Math.max(next.height, height || 0); // NEW
        model.setGeometry(parent, next); // NEW
        modules.enforceModuleExternalMargins?.([parent]); // NEW
      } // NEW
    } // NEW
    /** One owned journal replaces the native changes from this render, avoiding duplicate replay. */ // CHANGE
    function restoreTaskPresentation() { // CHANGE
      bumpTaskReflowTestCounter('presentation'); // NEW
      const before = captureTaskDisplay(), edit = model.currentEdit, start = edit?.changes.length || 0; // CHANGE
      const previousRendering = renderingTaskView; // CHANGE
      projectedTaskCells.clear(); // CHANGE
      renderingTaskView = true; // CHANGE
      try { // CHANGE
        scanAllBoards({ insideUpdate: false }); // CHANGE
        projectTaskModuleBounds(); // CHANGE
        for (const [cell, state] of before.states) if (state.geometry && !geometryMatchesRounded(state.geometry, model.getGeometry(cell))) projectedTaskCells.add(cell); // CHANGE
      } catch (error) { // CHANGE
        reverseTaskDisplay(taskDisplayChanges(before, captureTaskDisplay())); // CHANGE
        if (edit && model.currentEdit === edit) edit.changes.splice(start); // CHANGE
        throw error; // CHANGE
      } finally { renderingTaskView = previousRendering; } // CHANGE
      if (edit && model.currentEdit === edit) edit.changes.splice(start, edit.changes.length - start, ...taskDisplayChanges(before, captureTaskDisplay())); // CHANGE
    } // CHANGE
    const taskBadgeSignatures = new WeakMap(); // CHANGE: rendering caches never enter native cells; older serialized properties remain untouched.

    // -------------------- Runtime constants and plugin-local attributes --------------------
    const BOARD_KEY = KANBAN_BOARD_KEY;
    const BOARD_ROLE_ATTR = 'board_role';
    const TASK_SEEN_CREATED_ATTR = 'task_seen_created_json';
    const TG_COMPLETED_ATTR = 'tg_completed';


    // -------------------- Template styles --------------------
    const BOARD_STYLE = // CHANGE: task layout owns board-child geometry instead of editor stack fill
        'swimlane;fontStyle=2;horizontal=1;startSize=28;collapsible=1;swimlaneFillColor=#F8FAFC;fontFamily=Permanent Marker;fontSize=16;points=[];verticalAlign=top;resizable=1;strokeWidth=2;disableMultiStroke=1;'; // CHANGE: opaque body remains visible below shorter week lanes
    const LANE_STYLE_BASE =
        'swimlane;strokeWidth=2;fontFamily=Permanent Marker;fontSize=12;html=0;startSize=40;align=center;verticalAlign=middle;whiteSpace=wrap;spacingBottom=5;points=[];childLayout=stackLayout;stackBorder=20;stackSpacing=20;marginTop=0;resizeLast=0;resizeParent=0;horizontalStack=0;collapsible=0;movable=0;connectable=0;fillStyle=solid;swimlaneFillColor=default;'; // CHANGE: lane visibility is controlled by board toggles, not editor collapse handles
    const SCHEDULE_LANE_STYLE_BASE = // CHANGE: plugin-owned schedule geometry prevents editor stack layout from expanding day lanes
        'swimlane;strokeWidth=2;fontFamily=Permanent Marker;html=0;startSize=1;verticalAlign=bottom;spacingBottom=5;points=[];resizeLast=0;resizeParent=0;horizontalStack=0;collapsible=0;movable=0;connectable=0;fillStyle=solid;swimlaneFillColor=default;'; // CHANGE
    const CARD_STYLE =
        'whiteSpace=wrap;html=1;strokeWidth=2;fillColor=swimlane;fontStyle=1;spacingTop=0;rounded=1;arcSize=9;points=[];fontFamily=Permanent Marker;hachureGap=8;fillWeight=1;connectable=0;'; // CHANGE
    const BREAK_CARD_STYLE = CARD_STYLE + 'dashed=1;fillColor=#F3F4F6;strokeColor=#6B7280;';

    // Week cards share the workflow colors of their Full view lanes.
    const WORKFLOW_CARD_FILL = { TODO: '#FCA5A5', DOING: '#FDE68A', DONE: '#86EFAC' };
    const WEEK_DAY_FILL = '#E0F2FE';
    const LANE_FILL = {
        UPCOMING_FUTURE: '#E5E7EB',
        UPCOMING_YEAR: '#DBEAFE',
        UPCOMING_MONTH: '#BFDBFE',
        UPCOMING_WEEK: '#93C5FD',
        TODO_STAGED: '#60A5FA',
        ...WORKFLOW_CARD_FILL,
        DONE_WEEK: '#A7F3C0',
        DONE_MONTH: '#BBF7D0',
        DONE_YEAR: '#DCFCE7',
        ARCHIVED: '#E5E7EB'
    };

    const BOARD_GEOM = { x: 40, y: 40, w: 2200, h: 760 };
    const SECONDARY_BOARD_STACK_GAP = 40; // NEW
    const LANE_W = DEFAULT_DAY_LANE_WIDTH, LANE_H = 680, LANE_GAP = 16;
    const BOARD_LANE_Y = 28, BOARD_BOTTOM_PADDING = 10, FULL_LANE_MIN_H = TASK_LANE_MIN_HEIGHT; // CHANGE: one minimum for every non-day lane
    const WEEK_BOARD_TOP_MARGIN = 20; // NEW: replaces schedule-lane stackBorder so hour origin and resize math match
    const TASK_ACTION_OVERLAY_EXTRA_Y = 3; // CHANGE: nudges selected card/lane action overlays below handles
    const TASK_ACTION_OVERLAY_EXTRA_X = 20; // CHANGE: shifts selected task action overlays 10 px to the right
    const TASK_CURSOR_OVERLAY_GAP = 8;
    const TASK_BOARD_HEADER_OVERLAY_EXTRA_X = 20; // CHANGE: shifts the board-level task controls 10 px right
    const SCHEDULE_CARD_HORIZONTAL_INSET = 10; // CHANGE: day lanes own card x and width with fixed side gutters

    const LINK_ATTR = 'linkedTo';
    const REPEAT_HIDDEN_ATTR = 'repeat_hidden';
    const REPEAT_EXPANDED_ATTR = 'repeat_expanded';
    const REPEAT_BADGE_ATTR = 'repeat_badge';

    const LANES = KANBAN_LANE_DEFS; // CHANGE: template and policy use the same canonical lane list
    const lanePagingStates = new Map(); // NEW: current plans drive DOM rendering without a public API
    const stagedSearchQueries = new Map(); // NEW: runtime-only week staged search state keyed by lane id
    const selectedBacklogsByPage = new Map(); // NEW: document-session memory; each page, user, and board owns its own working set.
    let requestLanePagerOverlayRefresh = function () {}; // NEW: installed after the shared overlay host exists
    let requestStagedSearchOverlayRefresh = function () {}; // NEW: installed with retained staged search controls
    let taskPagingSelectionGuard = false; // NEW: prevents selection repair and reveal loops
    let activeDashboardTaskContext = null;
    let suppressDashboardSeenSelection = false;
    const transientUnseenHighlightOverlays = new Map();
    const taskDisposers = [], taskOverlayTimers = new Set(); // CHANGE
    function listenTaskDom(target, name, handler, capture) { target.addEventListener(name, handler, capture); taskDisposers.push(() => target.removeEventListener(name, handler, capture)); } // CHANGE
    const destroyTaskGraph = graph.destroy; // CHANGE
    graph.destroy = function () { // CHANGE
        taskDisposed = true; clearTimeout(readRetryTimer); cancelPendingKanbanRepairs(); taskDisposers.splice(0).reverse().forEach(dispose => dispose()); // CHANGE
        taskOverlayTimers.forEach(clearTimeout); taskOverlayTimers.clear(); hideTaskOverlayGestureElements(); taskOverlayGestureRefreshers.clear(); // CHANGE
        return destroyTaskGraph.apply(this, arguments); // CHANGE
    }; // CHANGE
    const personalReadCutoffs = new Map(), pendingReadWrites = new Map(); let readingPersonalState = false, readOwner = '', readRetryTimer=null, taskDisposed=false, readAgain=false; // NEW
    function readSubject(board, year) { const c = preferences?.context({ cell: board }); return c?.documentId ? JSON.stringify([c.documentId, c.pageId, String(board.id), String(year)]) : null; } // NEW
    /** Retry captured acknowledgements without using a later user's credentials or a later timestamp. */ // NEW
    async function refreshPersonalReads() { // NEW
        if (taskDisposed || !window.trellisIdentity?.taskReadState) return; if (readingPersonalState) { readAgain=true; return; } readingPersonalState=true; // NEW
        try { // NEW
            const session=await window.trellisIdentity.getSession(); if (!session || preferences?.context().actor!==session.identityId || preferences.context().sessionGeneration!==session.generation) return; // NEW
            if (readOwner !== session.identityId) { readOwner = session.identityId; personalReadCutoffs.clear(); } // NEW
            const state = await window.trellisIdentity.taskReadState({ identityId: session.identityId, generation: session.generation }); // NEW
            if (preferences?.context().actor !== session.identityId || preferences.context().sessionGeneration !== session.generation) return; // NEW
            for (const [key, value] of Object.entries(state.cutoffs)) personalReadCutoffs.set(key, Math.max(personalReadCutoffs.get(key) || 0, value)); // NEW
            for (const [key, job] of [...pendingReadWrites]) if (job.identityId === session.identityId) { // CHANGE: an explicitly retained private intent can retry after this same identity logs in again. // NEW
                const saved=await window.trellisIdentity.taskReadState({...job,generation:session.generation}); if (pendingReadWrites.get(key)===job) pendingReadWrites.delete(key); if (preferences.context().actor!==session.identityId || preferences.context().sessionGeneration!==session.generation) return; for (const [subject,value] of Object.entries(saved.cutoffs)) personalReadCutoffs.set(subject,Math.max(personalReadCutoffs.get(subject)||0,value)); // NEW
            } // NEW
            window.dispatchEvent(new window.CustomEvent('trellisTaskReadStateChanged')); // NEW
        } catch (error) { ui.editor.setStatus?.('Task acknowledgement pending: ' + error.message); } // NEW
        finally { readingPersonalState=false; if (readAgain && !taskDisposed) { readAgain=false; Promise.resolve().then(refreshPersonalReads); } if (!taskDisposed && [...pendingReadWrites.values()].some(job => job.identityId===preferences?.context().actor) && readRetryTimer==null) readRetryTimer=setTimeout(() => { readRetryTimer=null; void refreshPersonalReads(); },15000); } // NEW
    } // NEW

    let missingTaskModuleWarningShown = false;


    // -------------------- Host editor adapter factory: values, cells, and model writes --------------------
    function createTaskRuntimeAdapters({ graph }) {
        function ensureXmlValue(cell) {
            if (!cell.value || typeof cell.value === 'string') {
                const doc = mxUtils.createXmlDocument();
                const obj = doc.createElement('object');
                obj.setAttribute('label', cell.value || '');
                cell.value = obj;
            }
            return cell.value;
        }

        function setAttrNoUndo(cell, key, val, suppressRefresh) {
            if (personalTaskFields.has(key) && !renderingTaskView) { taskViewBucket(cell)?.patch({ [key]: val }); return; }

            ensureXmlValue(cell);
            const v = cell.value;
            if (!v || !v.setAttribute) return;

            if (v.getAttribute(key) === (val == null ? null : String(val))) return; // NEW: unchanged presentation fields do not rewrite labels or invalidate drafts.
            if (val == null) v.removeAttribute(key);
            else v.setAttribute(key, String(val));

            if (!suppressRefresh) {
                graph.refresh(cell);
            }
        }

        function getAttr(cell, k) {
            if (cell && personalTaskFields.has(k)) return personalTaskValue(cell, k); // NEW
            if (k === 'year_hidden') return !canonicalTaskView && preferences && window.TrellisPreferences.gardenView(ui).isYearHidden(cell) ? '1' : null; // NEW
            const v = cell && cell.value;
            if (!(v && v.getAttribute)) return null;
            const exact = v.getAttribute(k);
            if ((exact === null || exact === undefined) && /[A-Z]/.test(k)) return v.getAttribute(String(k).toLowerCase());
            return exact;
        }

        function createVertex(label, x, y, w, h, style) {
            const v = new mxCell(label || '', new mxGeometry(x, y, w, h), style || '');
            v.setVertex(true);
            v.setConnectable(false);
            return v;
        }

        return Object.freeze({
            ensureXmlValue,
            setAttrNoUndo,
            getAttr,
            createVertex
        });
    }

    const taskRuntimeAdapters = createTaskRuntimeAdapters({ graph });
    const { ensureXmlValue, setAttrNoUndo, getAttr, createVertex } = taskRuntimeAdapters;

    // draw.io's original layout manager still listens to BEFORE_UNDO even if another
    // plugin installs a second manager. Mask the legacy stack on this graph only,
    // including while the personal presentation is suspended for a native edit.
    function managedTaskLane(cell) {
        return isKnownKanbanLaneKey(getAttr(cell, 'lane_key')) && isBoardCell(model.getParent(cell));
    }
    const originalTaskCellStyle = graph.getCellStyle;
    if (originalTaskCellStyle) graph.getCellStyle = function (cell) {
        const style = originalTaskCellStyle.apply(this, arguments);
        if (style?.childLayout !== 'stackLayout' || !managedTaskLane(cell)) return style;
        const result = { ...style };
        delete result.childLayout;
        return result;
    };
    // A transient drop coordinate must not expand the shared lane before reflow.
    const originalTaskExtendParent = graph.isExtendParent;
    if (originalTaskExtendParent) graph.isExtendParent = function (cell) {
        if (isKanbanCard(cell) && managedTaskLane(model.getParent(cell))) return false;
        return originalTaskExtendParent.apply(this, arguments);
    };

    function getTaskAssigneeTeamIds(card) {
        return normalizeTaskAssigneeRoleIds(getAttr(card, TASK_ASSIGNEE_TEAM_IDS_ATTR));
    }

    function getTaskAssigneeRoleIds(card) {
        return normalizeTaskAssigneeRoleIds(getAttr(card, TASK_ASSIGNEE_ROLE_IDS_ATTR));
    }

    function getCellStyleText(cell) {
        return String((cell && cell.getStyle && cell.getStyle()) || (cell && cell.style) || '');
    }

    function styleHasFlag(cell, key) {
        return new RegExp('(^|;)' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '=1(?=;|$)').test(getCellStyleText(cell));
    }

    function getCellDisplayText(cell) { // NEW: role fields may use strings or XML labels
        if (!cell) return '';
        const value = cell.value;
        const raw = value && value.getAttribute ? (value.getAttribute('label') || '') : (value == null ? '' : String(value));
        const holder = document && document.createElement ? document.createElement('div') : null;
        if (holder) { const template = document.createElement('template'); template.innerHTML = raw; return String(window.TrellisContentPolicy ? window.TrellisContentPolicy.plainText(raw) : template.content.textContent || '').replace(/\s+/g, ' ').trim(); } // CHANGE: inert extraction.
        return String(raw).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    }

    function getStyleImageSource(cell) { // NEW: preserve data-uri semicolons without persisting the image on tasks
        const match = getCellStyleText(cell).match(/(?:^|;)image=(.*?)(?=;[A-Za-z_][A-Za-z0-9_]*=|;?$)/);
        return match ? String(match[1] || '').trim() : '';
    }

    function isRoleCard(cell) {
        return !!(cell && model.isVertex(cell) && styleHasFlag(cell, 'role_card'));
    }

    function immediateChildren(cell) {
        const out = [];
        const count = cell ? model.getChildCount(cell) : 0;
        for (let i = 0; i < count; i++) { const child = model.getChildAt(cell, i); if (child) out.push(child); }
        return out;
    }

    function findRoleField(roleCard, tag, legacyIndex) { // NEW: tagged fields are stable; ordered geometry supports existing role cards
        const children = immediateChildren(roleCard);
        const tagged = children.find(child => styleHasFlag(child, tag));
        if (tagged) return tagged;
        const legacyFields = children
            .filter(child => !styleHasFlag(child, 'role_imagerow'))
            .sort((left, right) => {
                const a = model.getGeometry(left) || {}; const b = model.getGeometry(right) || {};
                return (Number(a.y) || 0) - (Number(b.y) || 0) || (Number(a.x) || 0) - (Number(b.x) || 0);
            });
        return legacyFields[legacyIndex] || null;
    }

    function findRoleAvatar(roleCard) {
        const imageRow = immediateChildren(roleCard).find(child => styleHasFlag(child, 'role_imagerow'));
        return imageRow ? immediateChildren(imageRow).find(child => styleHasFlag(child, 'role_avatar')) || null : null;
    }

    function roleFieldText(cell, placeholder, fallback) {
        const text = getCellDisplayText(cell);
        return !text || text.toLowerCase() === placeholder.toLowerCase() ? fallback : text;
    }

    /** Resolve the roster source for a Kanban board in a valid garden cluster. */ // NEW
    function boardRoleContext(board) { // NEW
        const taskModule = board && model.getParent(board); // NEW
        const inTaskModule = isTaskModule(taskModule) && findBoardAncestor(board) === board; // NEW
        const gardenId = inTaskModule && getAttr(taskModule, 'trellis_garden_module_id'); // NEW
        const garden = gardenId && model.getCell(gardenId); // NEW
        const team = garden && taskModuleForGarden(garden) === taskModule // NEW
            ? taskModulesApi()?.findExistingCompanionTeam?.(garden) : null; // NEW
        return { boardId: cellId(board), directIds: getLinkSet(board), team }; // NEW
    } // NEW

    /** Accept legacy direct children and cards in active or Unassigned team sections. */ // NEW
    function isInheritedBoardRole(roleCard, team) { // NEW
        if (!team || getAttr(roleCard, 'trellis_role_inactive') === '1') return false; // NEW
        const modules = taskModulesApi(); // NEW
        let parent = model.getParent(roleCard); // NEW
        while (parent && parent !== team && modules.isActiveTeamSection?.(parent)) parent = model.getParent(parent); // NEW
        return parent === team; // NEW
    } // NEW

    function readRoleProfile(roleCard, context) { // CHANGE
        if (!isRoleCard(roleCard)) return null;
        const id = cellId(roleCard); // CHANGE
        const resolvedProfile = graph.__trellisRoleAvatars?.resolve(roleCard); // NEW
        const name = resolvedProfile?.linked && resolvedProfile.profile ? resolvedProfile.profile.displayName || 'Unnamed person' : roleFieldText(findRoleField(roleCard, 'role_name', 0), 'Name', 'Unnamed person'); // CHANGE
        const roleTitle = roleFieldText(findRoleField(roleCard, 'role_title', 1), 'Role/Title', 'Unspecified role');
        const avatar = findRoleAvatar(roleCard);
        const directlyLinked = context.directIds.has(id) && getLinkSet(roleCard).has(context.boardId); // CHANGE
        const eligible = directlyLinked || isInheritedBoardRole(roleCard, context.team); // NEW
        const liveAvatar = graph.__trellisRoleAvatars?.resolve(roleCard); // NEW
        return { id, cell: roleCard, name, roleTitle, cardTitle: getCellDisplayText(roleCard), imageSource: liveAvatar?.linked ? liveAvatar.imageSource : getStyleImageSource(avatar), eligible }; // CHANGE
    }

    function getBoardRoleRoster(board, context = boardRoleContext(board)) {
        const candidateIds = new Set(context.directIds);
        if (context.team) { // NEW
            const sections = taskModulesApi().teamSectionsInModule(context.team); // NEW
            for (const parent of [context.team, ...sections]) { // NEW
                for (const role of immediateChildren(parent).filter(isRoleCard)) candidateIds.add(cellId(role)); // NEW
            } // NEW
        } // NEW
        const profiles = Array.from(candidateIds, id => readRoleProfile(model.getCell(id), context)).filter(profile => profile?.eligible); // CHANGE
        return profiles.sort((left, right) => left.roleTitle.localeCompare(right.roleTitle, undefined, { sensitivity: 'base' })
            || left.name.localeCompare(right.name, undefined, { sensitivity: 'base' }) || left.id.localeCompare(right.id));
    }

    function resolveCardAssigneeProfiles(card, board) {
        const ids = getTaskAssigneeRoleIds(card); // NEW
        if (!ids.length) return []; // NEW: unassigned tasks need no companion lookup.
        const context = boardRoleContext(board); // NEW
        return ids.map(id => { // CHANGE
            const profile = readRoleProfile(model.getCell(id), context); // CHANGE
            return profile || { id, cell: null, name: 'Deleted role', roleTitle: 'Unavailable', cardTitle: '', imageSource: '', eligible: false };
        }).sort((left, right) => (left.eligible === right.eligible ? 0 : (left.eligible ? 1 : -1)) // NEW: warnings remain visible in compact stacks
            || left.roleTitle.localeCompare(right.roleTitle, undefined, { sensitivity: 'base' })
            || left.name.localeCompare(right.name, undefined, { sensitivity: 'base' }) || left.id.localeCompare(right.id));
    }

    // Cache only within one render or query. Membership edits take effect on the next read.
    function assignmentRoster(board, cache) {
        if (cache?.has(board)) return cache.get(board);
        const context = boardRoleContext(board);
        const roster = getBoardRoleRoster(board, context);
        const byId = new Map(roster.map(profile => [profile.id, profile]));
        const users = graph.__trellisUsers || window.Trellis?.users;
        const teams = (users?.assignmentTeams?.(roster, context.team) || []).map(team => {
            const members = team.ids.map(id => byId.get(id)).filter(Boolean);
            return { ...team, team: true, eligible: true, cell: model.getCell(team.cellId), members,
                roleTitle: members.length ? members.length + (members.length === 1 ? ' member' : ' members') : 'No eligible members' };
        });
        const result = { roster, teams, teamsById: new Map(teams.map(team => [team.id, team])) };
        cache?.set(board, result);
        return result;
    }

    function unavailableTeam(id) {
        const cell = (graph.__trellisUsers || window.Trellis?.users)?.teamSectionForId?.(id);
        return { id, cell, name: cell && getCellDisplayText(cell) || 'Unavailable team (' + id + ')',
            team: true, eligible: false, members: [], roleTitle: 'Unavailable' };
    }

    function resolveTaskAssignments(card, board = findBoardAncestor(card), cache) {
        const direct = resolveCardAssigneeProfiles(card, board);
        const teamIds = getTaskAssigneeTeamIds(card);
        const roster = teamIds.length && board ? assignmentRoster(board, cache) : null;
        const teams = teamIds.map(id => roster?.teamsById.get(id) || unavailableTeam(id));
        const inherited = new Map();
        for (const team of teams) for (const member of team.members) inherited.set(member.id, member);
        const effective = new Map(inherited);
        for (const profile of direct) if (profile.eligible) effective.set(profile.id, profile);
        return { direct, teams, inherited: [...inherited.values()], effective: [...effective.values()] };
    }

    function roundedGeometryValue(value) {
        const numberValue = Number(value);
        return Number.isFinite(numberValue) ? Math.round(numberValue) : 0;
    }

    function roundedGeometryWidth(geo) {
        return geo ? roundedGeometryValue(geo.width) : null;
    }

    function roundedGeometryHeight(geo) {
        return geo ? roundedGeometryValue(geo.height) : null;
    }

    function geometryMatchesRounded(left, right) {
        if (!left || !right) return false;
        return roundedGeometryValue(left.x) === roundedGeometryValue(right.x)
            && roundedGeometryValue(left.y) === roundedGeometryValue(right.y)
            && roundedGeometryValue(left.width) === roundedGeometryValue(right.width)
            && roundedGeometryValue(left.height) === roundedGeometryValue(right.height);
    }

    function createTaskTransactionRunner({ model }) { // CHANGE: centralize command transaction boundaries
        function runModelUpdate(opts, fn) {
            const options = typeof opts === 'function' ? {} : (opts || {});
            const body = typeof opts === 'function' ? opts : fn;
            if (typeof body !== 'function') return undefined;
            const insideUpdate = !!options.insideUpdate;
            const context = graph.__trellisEditContext || window.TrellisEditContext?.install(ui); // CHANGE
            if (!insideUpdate && !model.updateLevel && context?.apply && !context.committing()) return context.apply({ kind: options.kind || context.current()?.kind || 'manual', cells: options.cells || [], includeAncestors: false }, () => runModelUpdate({ ...options, insideUpdate: true }, body)); // CHANGE: deferred generation retains its provenance instead of requesting a second manual claim.
            if (!insideUpdate) model.beginUpdate();
            try {
                return body();
            } finally {
                if (!insideUpdate) model.endUpdate();
            }
        }

        return Object.freeze({ runModelUpdate });
    }

    const taskTransactions = createTaskTransactionRunner({ model });

    // Garden-module helpers
    function isGardenModule(cell) { return window.TrellisSpatial.garden(cell); }
    function isTaskModule(cell) { return getAttr(cell, 'task_module') === '1'; }
    function findGardenModuleAncestor(cell) { return window.TrellisSpatial.gardenAncestor(model, cell, isGardenModule); }

    function taskModulesApi() {
        return graph && graph.__trellisModules;
    }

    function ensureTaskModuleForGarden(gardenModule) {
        const modules = taskModulesApi();
        if (!gardenModule || !isGardenModule(gardenModule) || !modules || typeof modules.ensureGardenTaskModule !== 'function') {
            if (gardenModule && isGardenModule(gardenModule) && !missingTaskModuleWarningShown) {
                missingTaskModuleWarningShown = true;
                try { console.warn('[TaskManager] Cannot create a Kanban board for a garden without the Trellis Modules companion Task Module API.'); } catch (_) { }
            }
            return null;
        }
        return modules.ensureGardenTaskModule(gardenModule);
    }

    function taskModuleForGarden(gardenModule) {
        const modules = taskModulesApi();
        if (!gardenModule || !isGardenModule(gardenModule) || !modules) return null;
        if (typeof modules.findExistingCompanionTask === 'function') return modules.findExistingCompanionTask(gardenModule);
        return null;
    }

    function boardContainerForGarden(gardenModule) {
        return taskModuleForGarden(gardenModule); // CHANGE: normal task paths only use existing companion Task Modules
    }

    function defaultBoardNameForRole(role) {
        return String(role || '') === 'secondary' ? 'Secondary Board' : 'Main Board'; // NEW: newly created boards use role-specific names
    }

    function resizeTaskModuleForAddedBoard(taskModule) { // CHANGE
        if (!taskModule || !isTaskModule(taskModule)) return; // CHANGE
        const modules = taskModulesApi(); // CHANGE
        if (!modules || typeof modules.applyModuleMargins !== 'function') return; // CHANGE
        try { modules.applyModuleMargins(taskModule, { allowShrink: false, manageUpdate: false }); } catch (_) { } // CHANGE
    } // CHANGE

    // -------------------- Board and lane template commands --------------------
    function ensureBoardTemplateIn(containerVertex, opts) {
        const parent = isGardenModule(containerVertex) ? boardContainerForGarden(containerVertex) : (containerVertex || graph.getDefaultParent());
        if (!parent) return { parent: null, board: null, lanes: {} };
        let { main } = findBoardsIn(parent);
        if (isGardenModule(containerVertex) && !main && !(opts && opts.createMainBoard)) return { parent, board: null, lanes: {} };

        return taskTransactions.runModelUpdate(opts, function () {
            let board = main; const created=!board; // CHANGE
            if (!board) {
                board = createVertex(defaultBoardNameForRole('main'), BOARD_GEOM.x, BOARD_GEOM.y, BOARD_GEOM.w, BOARD_GEOM.h, BOARD_STYLE); // CHANGE
                model.add(parent, board, model.getChildCount(parent));
                setAttrNoUndo(board, 'board_key', BOARD_KEY);
                setAttrNoUndo(board, BOARD_ROLE_ATTR, 'main');
                main = board;
            }
            ensureBoardPlanningDefaults(main, created); // CHANGE: only explicit board creation authors calculation defaults.
            ensureLanes(main);
            resizeTaskModuleForAddedBoard(parent); // CHANGE
            return { parent, board: main, lanes: lanesMap(main) };
        });
    }

    function secondaryBoardGeometryFor(parent) {
        const boards = findBoardsIn(parent); // NEW: secondary boards stack below recognized task boards only
        const existing = [boards.main].concat(boards.secondary).filter(Boolean); // NEW
        const bottom = existing.reduce(function (max, board) { // NEW
            const geo = model.getGeometry ? model.getGeometry(board) : null; // NEW
            return geo ? Math.max(max, (Number(geo.y) || 0) + (Number(geo.height) || BOARD_GEOM.h)) : max; // NEW
        }, BOARD_GEOM.y - SECONDARY_BOARD_STACK_GAP); // NEW
        return { x: BOARD_GEOM.x, y: bottom + SECONDARY_BOARD_STACK_GAP, w: BOARD_GEOM.w, h: BOARD_GEOM.h }; // NEW
    }

    function createSecondaryBoardIn(parent) {
        parent = isGardenModule(parent) ? boardContainerForGarden(parent) : parent;
        if (!parent) return null;
        const geom = secondaryBoardGeometryFor(parent); // CHANGE
        const board = createVertex(defaultBoardNameForRole('secondary'), geom.x, geom.y, geom.w, geom.h, BOARD_STYLE); // CHANGE
        model.add(parent, board, model.getChildCount(parent));
        setAttrNoUndo(board, 'board_key', BOARD_KEY);
        setAttrNoUndo(board, BOARD_ROLE_ATTR, 'secondary');
        ensureBoardPlanningDefaults(board, true); // CHANGE
        ensureLanes(board);
        resizeTaskModuleForAddedBoard(parent); // CHANGE
        return board;
    }

    function getBoardWeekWorkHours(board) {
        return schedulePolicy.resolveWeekWorkHours(
            getAttr(board, TASK_WORK_HOURS_DEFAULTS_ATTR),
            getAttr(board, TASK_WORK_HOURS_WEEK_OVERRIDES_ATTR),
            getSelectedWeekStart(board)
        );
    }

    function getBoardWeekDayLaneWidths(board) {
        return schedulePolicy.normalizeWeekDayLaneWidths(getAttr(board, TASK_DAY_LANE_WIDTHS_ATTR), LANE_W);
    }

    function getWeekDayLaneWidth(board, laneKey) {
        if (!isWeekDayLane(laneKey)) return LANE_W;
        return getBoardWeekDayLaneWidths(board)[laneKey] || LANE_W;
    }

    function persistWeekDayLaneWidth(board, laneKey, width) {
        if (!board || !isWeekDayLane(laneKey)) return false;
        const widths = getBoardWeekDayLaneWidths(board);
        const nextWidth = schedulePolicy.normalizeWeekDayLaneWidth(width, LANE_W);
        if (widths[laneKey] === nextWidth) return false;
        widths[laneKey] = nextWidth;
        writeLayoutValue(board, TASK_DAY_LANE_WIDTHS_ATTR, schedulePolicy.serializeWeekDayLaneWidths(widths));
        return true;
    }

    function getBoardNonDayLaneWidths(board) {
        return schedulePolicy.normalizeNonDayLaneWidths(getAttr(board, TASK_NON_DAY_LANE_WIDTHS_ATTR), LANE_W);
    }

    function getNonDayLaneWidth(board, laneKey) {
        if (isWeekDayLane(laneKey)) return LANE_W;
        return getBoardNonDayLaneWidths(board)[laneKey] || LANE_W;
    }

    function getBoardLayoutLaneWidth(board, laneKey) {
        return isWeekDayLane(laneKey) ? getWeekDayLaneWidth(board, laneKey) : getNonDayLaneWidth(board, laneKey);
    }

    function persistNonDayLaneWidth(board, laneKey, width) {
        if (!board || !laneKey || isWeekDayLane(laneKey)) return false;
        const widths = getBoardNonDayLaneWidths(board);
        const nextWidth = schedulePolicy.normalizeNonDayLaneWidth(width, LANE_W);
        if (widths[laneKey] === nextWidth) return false;
        widths[laneKey] = nextWidth;
        writeLayoutValue(board, TASK_NON_DAY_LANE_WIDTHS_ATTR, schedulePolicy.serializeNonDayLaneWidths(widths));
        return true;
    }

    function getBoardWeekWorkHourEditState(board) {
        ensureBoardPlanningDefaults(board);
        const weekStart = getSelectedWeekStart(board);
        const defaults = normalizeWeekWorkHours(parseJsonObject(getAttr(board, TASK_WORK_HOURS_DEFAULTS_ATTR)));
        const overridesRoot = parseJsonObject(getAttr(board, TASK_WORK_HOURS_WEEK_OVERRIDES_ATTR)) || { schemaVersion: 1, weeks: {} };
        const weeks = overridesRoot.weeks && typeof overridesRoot.weeks === 'object' ? overridesRoot.weeks : {};
        const week = normalizeWeekWorkHours(weeks[weekStart], defaults);
        return { weekStart, defaults, weeks, week };
    }

    function countVisibleLaneCards(lane) {
        return snapshotLaneCards(lane).filter(card => !model.isVisible || model.isVisible(card) !== false).length;
    }

    function selectedWeekDayHasVisibleCards(lane) {
        return countVisibleLaneCards(lane) > 0;
    }

    function persistSelectedWeekDayWorkWindow(board, dayIndex, dayWindow) {
        if (!board || dayIndex < 0 || dayIndex >= WEEK_DAY_LANE_KEYS.length) return false;
        const editState = getBoardWeekWorkHourEditState(board);
        if (!parseTaskCalendarISO(editState.weekStart)) return false;
        const nextWindow = normalizeWorkHourWindow(dayWindow);
        const currentWindow = normalizeWorkHourWindow(editState.week[dayIndex]);
        if (JSON.stringify(currentWindow) === JSON.stringify(nextWindow)) return false;
        const nextWeek = editState.week.slice();
        nextWeek[dayIndex] = nextWindow;
        const nextWeeks = Object.assign({}, editState.weeks);
        nextWeeks[editState.weekStart] = { schemaVersion: 1, days: normalizeWeekWorkHours(nextWeek) };
        writeLayoutValue(board, TASK_WORK_HOURS_DEFAULTS_ATTR, serializeWeekWorkHours(editState.defaults));
        writeLayoutValue(board, TASK_WORK_HOURS_WEEK_OVERRIDES_ATTR, JSON.stringify({ schemaVersion: 1, weeks: nextWeeks }));
        return true;
    }

    function persistWeekDayLaneHourResize(board, laneKey, previousGeo, currentGeo) {
        if (!board || !isWeekDayLane(laneKey) || !previousGeo || !currentGeo) return false;
        const dayIndex = getWeekDayIndexForLaneKey(laneKey);
        const editState = getBoardWeekWorkHourEditState(board);
        const currentWindow = normalizeWorkHourWindow(editState.week[dayIndex]);
        if (currentWindow.closed) return false;
        const previousTop = roundedGeometryValue(previousGeo.y);
        const currentTop = roundedGeometryValue(currentGeo.y);
        const previousBottom = roundedGeometryValue(previousGeo.y) + roundedGeometryValue(previousGeo.height);
        const currentBottom = roundedGeometryValue(currentGeo.y) + roundedGeometryValue(currentGeo.height);
        const topDeltaMinutes = schedulePolicy.schedulePxDeltaToMinutes(currentTop - previousTop);
        const bottomDeltaMinutes = schedulePolicy.schedulePxDeltaToMinutes(currentBottom - previousBottom);
        if (!topDeltaMinutes && !bottomDeltaMinutes) return false;
        let nextStart = currentWindow.startMinute;
        let nextEnd = currentWindow.endMinute;
        if (topDeltaMinutes) nextStart += topDeltaMinutes;
        if (bottomDeltaMinutes) nextEnd += bottomDeltaMinutes;
        nextStart = Math.max(0, Math.min(1440 - SCHEDULE_MINUTE_SNAP, snapScheduleMinutes(nextStart, currentWindow.startMinute)));
        nextEnd = Math.max(SCHEDULE_MINUTE_SNAP, Math.min(1440, snapScheduleMinutes(nextEnd, currentWindow.endMinute)));
        if (nextEnd <= nextStart) {
            if (bottomDeltaMinutes && !topDeltaMinutes) nextEnd = Math.min(1440, nextStart + SCHEDULE_MINUTE_SNAP);
            else nextStart = Math.max(0, nextEnd - SCHEDULE_MINUTE_SNAP);
        }
        return persistSelectedWeekDayWorkWindow(board, dayIndex, { closed: false, startMinute: nextStart, endMinute: nextEnd });
    }

    function getBoardWeekBoardHeights(board) {
        return schedulePolicy.normalizeWeekBoardHeights(getAttr(board, TASK_WEEK_BOARD_HEIGHTS_ATTR));
    }

    function getPersistedWeekBoardHeight(board) {
        const weekStart = getSelectedWeekStart(board);
        return getBoardWeekBoardHeights(board)[weekStart] || null;
    }

    function deriveWeekBoardHeightFromBoardGeometry(board) {
        const geo = board && model.getGeometry ? model.getGeometry(board) : (board && board.getGeometry ? board.getGeometry() : null);
        return schedulePolicy.normalizeWeekBoardHeight(geo ? geo.height : BOARD_GEOM.h, BOARD_GEOM.h);
    }

    function persistWeekBoardHeight(board, height) {
        if (!board) return false;
        const weekStart = getSelectedWeekStart(board);
        if (!parseTaskCalendarISO(weekStart)) return false;
        const heights = getBoardWeekBoardHeights(board);
        const nextHeight = schedulePolicy.normalizeWeekBoardHeight(height, BOARD_GEOM.h);
        if (heights[weekStart] === nextHeight) return false;
        heights[weekStart] = nextHeight;
        writeLayoutValue(board, TASK_WEEK_BOARD_HEIGHTS_ATTR, schedulePolicy.serializeWeekBoardHeights(heights));
        return true;
    }

    function normalizeFullLaneHeight(value, fallback) {
        const numeric = Number(value);
        const base = Number.isFinite(numeric) ? numeric : fallback;
        return Math.max(FULL_LANE_MIN_H, Math.round(Number.isFinite(base) ? base : LANE_H));
    }

    function getPersistedFullLaneHeight(board) {
        const raw = getAttr(board, TASK_FULL_LANE_HEIGHT_ATTR);
        return raw == null || raw === '' ? null : normalizeFullLaneHeight(raw, LANE_H);
    }

    function getBoardFullLaneHeight(board) {
        return getPersistedFullLaneHeight(board) || LANE_H;
    }

    function deriveFullLaneHeightFromBoardGeometry(board) {
        const geo = board && model.getGeometry ? model.getGeometry(board) : (board && board.getGeometry ? board.getGeometry() : null);
        return normalizeFullLaneHeight((geo ? geo.height : BOARD_GEOM.h) - BOARD_LANE_Y - BOARD_BOTTOM_PADDING, LANE_H);
    }

    function persistFullLaneHeight(board, height) {
        if (!board) return false;
        const nextHeight = normalizeFullLaneHeight(height, LANE_H);
        if (getPersistedFullLaneHeight(board) === nextHeight) return false;
        writeLayoutValue(board, TASK_FULL_LANE_HEIGHT_ATTR, String(nextHeight));
        return true;
    }

    function getWeekDayIndexForLaneKey(laneKey) {
        return WEEK_DAY_LANE_KEYS.indexOf(String(laneKey || ''));
    }

    function getVisibleDateForWeekLane(board, laneKey) {
        return isWeekDayLane(laneKey) ? getDateForWeekLaneKey(laneKey, getSelectedWeekStart(board)) : null;
    }

    function reconcileScheduleBreakOwnership(board, laneKey, card) {
        if (!board || !card || !isWeekDayLane(laneKey) || !isScheduleBreakCard(card)) return false;
        const visibleDate = getVisibleDateForWeekLane(board, laneKey);
        if (!visibleDate) return false;
        let changed = false;
        const ownerDay = getAttr(card, TASK_ASSIGNED_DAY_ATTR);
        if (!parseTaskCalendarISO(ownerDay)) {
            setAttrNoUndo(card, TASK_ASSIGNED_DAY_ATTR, visibleDate, true);
            changed = true;
        }
        const active = getAttr(card, TASK_ASSIGNED_DAY_ATTR) === visibleDate;
        const curVisible = model.isVisible ? model.isVisible(card) : true;
        if (curVisible !== active && model.setVisible) {
            model.setVisible(card, active);
            changed = true;
        }
        if (!active) {
            changed = setDerivedCardAttribute(card, TASK_SCHEDULE_START_MINUTE_ATTR, null) || changed;
        }
        return changed;
    }

    function isActiveScheduleCardForLane(board, laneKey, card) {
        if (!isScheduleBreakCard(card)) return true;
        return getAttr(card, TASK_ASSIGNED_DAY_ATTR) === getVisibleDateForWeekLane(board, laneKey);
    }

    function markScheduleLaneOrderDirty(lane) {
        if (lane && isWeekDayLane(getAttr(lane, 'lane_key'))) scheduleOrderDirty.add(lane);
    }

    function isScheduleLaneOrderDirty(lane) {
        return !!(lane && scheduleOrderDirty.has(lane));
    }

    function clearScheduleLaneOrderDirty(lane) {
        if (lane) scheduleOrderDirty.delete(lane);
    }

    function getOrderedScheduleLaneCards(board, lane, laneKey) {
        const visibleDay = getVisibleDateForWeekLane(board, laneKey);
        const records = snapshotLaneCards(lane).map((card, index) => ({
            id: card.id,
            cell: card,
            source: card.value,
            fallbackIndex: index
        })).filter(record => isActiveScheduleCardForLane(board, laneKey, record.cell));
        if (!isScheduleLaneOrderDirty(lane)) records.sort((left, right) => compareDateScopedScheduleOrderRecords(left, right, visibleDay));
        return records.map(record => record.cell);
    }

    // Read the same saved selection as the planning panel, without ranking every candidate.
    function scheduleInputs(card, planning) {
        const equipment = graph.__trellisEquipment;
        const overrides = readTaskPlanningOverride(card.value);
        const type = overrides.taskTypeId || getAttr(card, 'task_type_id');
        let context = planning?.context, estimate = planning?.estimate;
        if (!context && type && equipment?.resolvePlanningContext) {
            try {
                context = equipment.resolvePlanningContext(card);
                estimate = equipment.estimatePlanningSelection(context, equipment.readEquipmentIds(context.equipmentIds) || []);
            } catch (_) {
                // References may be unavailable while a document is being opened.
                return null;
            }
        }
        const explicit = getAttr(card, 'task_quantity_value');
        const quantity = context?.quantity?.value ?? (explicit != null && explicit !== '' ? Number(explicit) : null);
        const unit = context?.quantity?.unit || getAttr(card, 'task_quantity_basis') || context?.taskType?.defaultQuantityBasis || null;
        const complexity = getAttr(card, 'task_complexity') || 'normal';
        const selection = context ? context.equipmentIds : getAttr(card, 'task_equipment_ids');
        const ids = equipment?.readEquipmentIds?.(selection) || [];
        const effect = estimate?.equipmentEffect;
        const fixed = (estimate?.fixedHours || 0) * 60;
        const signature = JSON.stringify([
            context?.sources?.map(cell => cell.id).sort() || [...getLinkSet(card)].filter(id => isTilerGroup(model.getCell(id))).sort(),
            getAttr(card, 'scheduler_task_key'), type, complexity, context?.taskType?.baseHoursPerUnit?.[unit],
            context?.taskType?.complexityModifiers?.[complexity] ?? 1, ids.slice().sort(),
            estimate?.selectedEquipment?.map(tool => tool.id).sort(), effect?.hoursMultiplier, fixed
        ]);
        return { task: card.id, unit, quantity, signature, fixed,
            hours: estimate ? estimate.estimatedHours : getAttr(card, 'task_estimated_hours') };
    }

    let lastScheduleInputs = new WeakMap();
    function scheduleRecord(card) {
        const inputs = isScheduleBreakCard(card) || isCompletedPlanningTask(card.value) ? null : scheduleInputs(card);
        if (inputs && renderingTaskView) lastScheduleInputs.set(card, inputs);
        return { id: card.id, cell: card, source: card.value, inputs };
    }

    function sameScheduleInputs(a, b) {
        return a && b && a.signature === b.signature && a.unit === b.unit && a.quantity === b.quantity;
    }

    // Only rewrite existing bookings. A new task's automatic duration is derived when scheduled.
    function updatedBooking(card, inputs) {
        const raw = getAttr(card, TASK_DURATION_BASELINE_ATTR);
        if (!inputs || (!raw && !getAttr(card, TASK_SCHEDULE_DURATION_MINUTES_ATTR)) ||
            isScheduleBreakCard(card) || isCompletedPlanningTask(card.value) || !canChangeLayout(card)) return {};
        const board = findBoardAncestor(card);
        if (board && !canChangeLayout(board)) return {};
        const attributes = {
            [TASK_SCHEDULE_DURATION_MINUTES_ATTR]: resolveStackScheduleDuration({ source: card.value, inputs, changed: true })
        };
        if (raw && manualScheduleMinutes(parseJsonObject(raw), inputs) == null) attributes[TASK_DURATION_BASELINE_ATTR] = null;
        return attributes;
    }

    function getLaneScheduleRecords(board, lane, laneKey) {
        return getOrderedScheduleLaneCards(board, lane, laneKey).map((card, fallbackIndex) => ({ ...scheduleRecord(card), fallbackIndex }));
    }

    function computeWeekLaneHeight(board, lanes, laneKey) {
        if (!isWeekDayLane(laneKey)) return LANE_H;
        const dayIndex = getWeekDayIndexForLaneKey(laneKey);
        const workHours = getBoardWeekWorkHours(board);
        const dayWindow = workHours[dayIndex];
        if (dayWindow && dayWindow.closed) return SCHEDULE_MIN_CARD_HEIGHT;
        return Math.max(SCHEDULE_MIN_CARD_HEIGHT, schedulePolicy.scheduleMinutesToPx(schedulePolicy.workWindowDurationMinutes(dayWindow)));
    }

    function getCanonicalLaneStyle(laneKey, emphasized, paged) { // CHANGE: retain card stacking while reserving pager height only
        const weekDay = isWeekDayLane(laneKey);
        const fill = weekDay ? WEEK_DAY_FILL : (LANE_FILL[laneKey] || LANE_FILL.UPCOMING_FUTURE);
        const styleBase = weekDay ? SCHEDULE_LANE_STYLE_BASE : LANE_STYLE_BASE;
        let style = styleBase + 'fillColor=' + fill + ';strokeColor=' + fill + ';';
        if (!weekDay) style = setStyleKey(style, 'marginTop', paged ? String(TASK_LANE_PAGER_MARGIN_TOP) : '0');
        return setStyleKey(style, 'strokeWidth', emphasized ? '3' : '2');
    }

    function ensureCanonicalBoardStyle(board) { // NEW: recognized task boards are managed components
        if (!board || board.getStyle() === BOARD_STYLE) return false;
        board.setStyle(BOARD_STYLE);
        return true;
    }

    function ensureLaneExpanded(lane) {
        if (!lane || !graph.isCellCollapsed || !graph.isCellCollapsed(lane)) return;
        if (lane.setCollapsed) lane.setCollapsed(false);
        else if (graph.foldCells) graph.foldCells(false, false, [lane]);
    }

    function ensureCanonicalLaneStyles(lanes, selectedWeekLaneKey) { // NEW: migrate legacy resizeParent lane styles on every layout
        Object.keys(lanes || {}).forEach(laneKey => {
            const lane = lanes[laneKey];
            if (!lane) return;
            ensureLaneExpanded(lane); // NEW: unfold legacy collapsed lanes before toggle-driven visibility applies
            const style = getCanonicalLaneStyle(laneKey, laneKey === selectedWeekLaneKey, !!getAttr(lane, TASK_PAGE_ANCHOR_ATTR));
            if (lane.getStyle() !== style) lane.setStyle(style);
        });
    }

    function applyBoardViewLayout(board, lanes, deferRefresh = false) { // CHANGE
        bumpTaskReflowTestCounter('boardLayout');
        ensureCanonicalBoardStyle(board);
        ensureBoardPlanningDefaults(board);
        const mode = getBoardViewMode(board);
        const visibleKeys = taskPolicy.getTaskVisibleLaneKeysForMode(getAttr(board, TASK_VISIBLE_LANE_KEYS_ATTR), mode);
        const visibleSet = new Set(visibleKeys);
        const firstVisibleWeekDayKey = mode === 'WEEK' ? visibleKeys.find(laneKey => isWeekDayLane(laneKey) && lanes[laneKey]) : null;
        const selectedWeekLaneKey = mode === 'WEEK' ? taskPolicy.getWeekLaneKeyForDate(getSelectedDay(board), getSelectedWeekStart(board)) : null;
        ensureCanonicalLaneStyles(lanes, selectedWeekLaneKey);
        const laneHeights = {};
        const laneYOffsets = {};
        let maxLaneHeight = mode === 'WEEK' ? 0 : getBoardFullLaneHeight(board);
        let weekTimeScale = null;
        const y = BOARD_LANE_Y + (mode === 'WEEK' ? WEEK_BOARD_TOP_MARGIN : 0);
        if (mode === 'WEEK') {
            const workHours = getBoardWeekWorkHours(board);
            weekTimeScale = schedulePolicy.buildWeekTimeScale(workHours);
            const weekScaleHeight = weekTimeScale.active ? schedulePolicy.scheduleMinuteOffsetToPx(weekTimeScale.durationMinutes) : SCHEDULE_MIN_CARD_HEIGHT;
            WEEK_DAY_LANE_KEYS.forEach(laneKey => {
                const dayIndex = getWeekDayIndexForLaneKey(laneKey);
                laneYOffsets[laneKey] = schedulePolicy.getWeekTimeScaleOffsetPx(workHours[dayIndex], weekTimeScale);
                laneHeights[laneKey] = computeWeekLaneHeight(board, lanes, laneKey);
                maxLaneHeight = Math.max(maxLaneHeight, laneYOffsets[laneKey] + laneHeights[laneKey]);
            });
            const persistedBoardHeight = getPersistedWeekBoardHeight(board);
            const requestedLaneHeight = persistedBoardHeight == null ? 0 : persistedBoardHeight - y - BOARD_BOTTOM_PADDING;
            laneHeights.TODO_STAGED = Math.max(TASK_LANE_MIN_HEIGHT, weekScaleHeight, maxLaneHeight, requestedLaneHeight); // CHANGE: real header remains usable when all days are closed
            maxLaneHeight = Math.max(maxLaneHeight, laneHeights.TODO_STAGED);
        }
        let x = 10;
        let laidOutLaneCount = 0;

        visibleKeys.forEach(laneKey => {
            const lane = lanes[laneKey];
            if (!lane) return;
            if (mode === 'WEEK' && laneKey === firstVisibleWeekDayKey) x += WEEK_TIME_RULER_WIDTH + LANE_GAP;
            const laneWidth = getBoardLayoutLaneWidth(board, laneKey); // CHANGE: non-day lanes persist widths by lane key; day lanes keep existing behavior
            const geo = lane.getGeometry() ? lane.getGeometry().clone() : new mxGeometry(x, y, LANE_W, LANE_H);
            geo.x = x;
            geo.y = y + (mode === 'WEEK' && isWeekDayLane(laneKey) ? (laneYOffsets[laneKey] || 0) : 0);
            geo.width = laneWidth;
            geo.height = laneHeights[laneKey] || maxLaneHeight;
            if (!geometryMatchesRounded(lane.getGeometry && lane.getGeometry(), geo)) model.setGeometry(lane, geo);
            if (mode === 'WEEK' && isWeekDayLane(laneKey)) {
                const dayIndex = getWeekDayIndexForLaneKey(laneKey);
                const dayWindow = getBoardWeekWorkHours(board)[dayIndex];
                const label = (getAttr(lane, 'status') || lane.value || '') + (dayWindow && dayWindow.closed ? ' (closed)' : '');
                if (getAttr(lane,'label')!==label) ensureXmlValue(lane).setAttribute('label', label); // CHANGE: retain unchanged presentation labels.
            }
            if (model.isVisible && model.isVisible(lane) === false) model.setVisible(lane, true);
            x += laneWidth + LANE_GAP;
            laidOutLaneCount += 1;
        });

        Object.keys(lanes).forEach(laneKey => {
            const lane = lanes[laneKey];
            if (!lane) return;
            if (!visibleSet.has(laneKey) && (!model.isVisible || model.isVisible(lane) !== false)) model.setVisible(lane, false);
        });

        const totalW = laidOutLaneCount ? x - LANE_GAP + 10 : 20;
        const geo = board.getGeometry().clone();
        geo.width = totalW;
        const weekContentHeight = mode === 'WEEK' ? Math.max(SCHEDULE_MIN_CARD_HEIGHT, maxLaneHeight, laneHeights.TODO_STAGED || 0) : maxLaneHeight;
        geo.height = mode === 'WEEK' ? y + weekContentHeight + BOARD_BOTTOM_PADDING : (getPersistedFullLaneHeight(board) ? y + maxLaneHeight + BOARD_BOTTOM_PADDING : BOARD_GEOM.h);
        if (!graph.isCellCollapsed(board) && !geometryMatchesRounded(board.getGeometry && board.getGeometry(), geo)) model.setGeometry(board, geo); // CHANGE: folded boards retain native visible and alternate bounds.
        if (!deferRefresh) { bumpTaskReflowTestCounter('boardRefresh'); graph.refresh(board); } // CHANGE
    }

    function ensureLanes(board, layoutPending = false) { // CHANGE
        const existingByKey = {};
        const count = model.getChildCount(board);

        for (let i = 0; i < count; i++) {
            const ch = model.getChildAt(board, i);
            if (!model.isVertex(ch)) continue;

            const k = getAttr(ch, 'lane_key');
            if (k) existingByKey[k] = ch;
        }

        let x = 10;
        const y = 28;

        LANES.forEach((lane, idx) => {
            const style = getCanonicalLaneStyle(lane.key, false);

            let laneCell = existingByKey[lane.key];

            if (!laneCell) {
                laneCell = createVertex(lane.label, x, y, LANE_W, LANE_H, style); // CHANGE
                if (renderingTaskView) { const prefix='trellis-task-lane:'+JSON.stringify([String(board.id),lane.key]); let id=prefix,index=0; while (model.getCell(id)) id=prefix+':'+(++index); laneCell.setId(id); } // NEW: private lanes have stable export identities.
                model.add(board, laneCell, idx); // CHANGE: insert in defined lane order
                setAttrNoUndo(laneCell, 'lane_key', lane.key, true);
                setAttrNoUndo(laneCell, 'status', lane.label, true);
                existingByKey[lane.key] = laneCell;
            } else {
                if (renderingTaskView && laneCell.getStyle() !== style) laneCell.setStyle(style); // CHANGE

                // applyBoardViewLayout below owns final geometry; resetting it first creates false edits on every deferred initialization. // CHANGE

                // Keep child order aligned with LANES order.
                if (renderingTaskView && model.getParent(laneCell) === board && model.getChildAt(board, idx) !== laneCell) { // CHANGE: repeating initialization must not emit no-op structural edits.
                    model.add(board, laneCell, idx);
                }
            }

            if (!layoutPending) { bumpTaskReflowTestCounter('laneRefresh'); graph.refresh(laneCell); } // CHANGE
            x += LANE_W + LANE_GAP;
        });

        if (renderingTaskView && !layoutPending) applyBoardViewLayout(board, existingByKey); // CHANGE: full reflow measures final bounds immediately before paging.
    }

    function lanesMap(board) { // FIX: build lane_key -> lane cell lookup for a board
        const out = {};
        if (!board) return out;

        const n = model.getChildCount(board);
        for (let i = 0; i < n; i++) {
            const ch = model.getChildAt(board, i);
            if (!ch || !model.isVertex(ch)) continue;

            const laneKey = getAttr(ch, 'lane_key');
            if (laneKey) out[laneKey] = ch;
        }

        return out;
    }

    function createBoardLayoutService(api) { // CHANGE: explicit runtime seam for board/lane layout commands
        return Object.freeze({
            ensureBoardTemplateIn: api.ensureBoardTemplateIn,
            createSecondaryBoardIn: api.createSecondaryBoardIn,
            ensureLanes: api.ensureLanes,
            lanesMap: api.lanesMap,
            applyBoardViewLayout: api.applyBoardViewLayout,
            getBoardWeekWorkHours: api.getBoardWeekWorkHours,
            getBoardWeekDayLaneWidths: api.getBoardWeekDayLaneWidths,
            getWeekDayLaneWidth: api.getWeekDayLaneWidth,
            persistWeekDayLaneWidth: api.persistWeekDayLaneWidth,
            getVisibleDateForWeekLane: api.getVisibleDateForWeekLane
        });
    }

    const boardLayoutService = createBoardLayoutService({
        ensureBoardTemplateIn,
        createSecondaryBoardIn,
        ensureLanes,
        lanesMap,
        applyBoardViewLayout,
        getBoardWeekWorkHours,
        getBoardWeekDayLaneWidths,
        getWeekDayLaneWidth,
        persistWeekDayLaneWidth,
        getVisibleDateForWeekLane
    });

    // tiler group completed helpers

    // -------------------- Linked group state adapters --------------------
    function isTilerGroupCompleted(group) {
        return getAttr(group, TG_COMPLETED_ATTR) === '1';
    }

    function setTilerGroupCompleted(group, completed, recordHistory) { // CHANGE: explicit task commands retain the previous completion value for Undo.
        if (!group) return;
        if (recordHistory) model.setValue(group, cloneCardValueWithAttributes(group, { [TG_COMPLETED_ATTR]: completed ? '1' : null })); // CHANGE
        else setAttrNoUndo(group, TG_COMPLETED_ATTR, completed ? '1' : null, true); // CHANGE: background reconciliation remains outside history.
    }

    function setStyleKey(style, key, val) {
        const re = new RegExp("(^|;)" + key + "=[^;]*", "g");
        const cleaned = String(style || "").replace(re, "");
        const suffix = cleaned && !cleaned.endsWith(";") ? ";" : "";
        return cleaned + suffix + key + "=" + val + ";";
    }

    function removeStyleKeyIfValue(style, key, values) {                                  // NEW: staged reset only removes workflow-owned values
        const allowed = new Set((values || []).map(String));
        const parts = String(style || '').split(';').filter(Boolean);
        const kept = parts.filter(part => {
            const idx = part.indexOf('=');
            if (idx < 0) return true;
            return part.slice(0, idx) !== key || !allowed.has(part.slice(idx + 1));
        });
        return kept.join(';') + (kept.length ? ';' : '');
    }

    function applyCompletedStyleToGroup(group, completed, recordHistory) { // CHANGE: native style changes preserve authored styling for Undo.
        if (!group) return;

        const cur = group.getStyle ? (group.getStyle() || '') : (group.style || '');

        let next = cur;

        if (completed) {
            next = setStyleKey(next, 'fillStyle', 'zigzag-line');
            next = setStyleKey(next, 'fillColor', '#FF3333');
            next = setStyleKey(next, 'strokeWidth', '3');
        } else {
            // remove only what we added
            next = next.replace(/(^|;)fillStyle=zigzag-line(;|$)/g, '$1');
            next = next.replace(/(^|;)fillColor=#FF3333(;|$)/g, '$1');
            next = next.replace(/(^|;)strokeWidth=3(;|$)/g, '$1');
        }

        if (next !== cur) {
            if (recordHistory) model.setStyle(group, next); // CHANGE
            else group.setStyle(next); // CHANGE
        }
    }


    // Lane Helpers
    const PROTECTED_WORK_LANES = new Set(['TODO', 'DOING']);

    function isDoneLikeLane(laneKey) {
        return laneKey === 'DONE' || laneKey === 'DONE_WEEK' ||
            laneKey === 'DONE_MONTH' || laneKey === 'DONE_YEAR' ||
            laneKey === 'ARCHIVED';
    }

    function isWeekDayLane(laneKey) {
        return WEEK_DAY_LANE_KEYS.includes(String(laneKey || ''));
    }

    function isUpcomingLane(lk) {
        return lk === 'UPCOMING_FUTURE' ||
            lk === 'UPCOMING_YEAR' ||
            lk === 'UPCOMING_MONTH' ||
            lk === 'UPCOMING_WEEK';
    }

    function isWorkLane(laneKey) {
        return laneKey === 'UPCOMING_FUTURE' ||
            laneKey === 'UPCOMING_YEAR' ||
            laneKey === 'UPCOMING_MONTH' ||
            laneKey === 'UPCOMING_WEEK' ||
            laneKey === 'TODO_STAGED' ||
            isWeekDayLane(laneKey) ||
            laneKey === 'TODO' ||
            laneKey === 'DOING';
    }

    // -------------------- Runtime calendar adapters --------------------
    const MS_DAY = 86400000;

    function parseLocalISO(iso) { // CHANGE: task dates are local calendar days
        const parsed = parseTaskCalendarISO(iso); // CHANGE: share strict validation with manual shifting
        return parsed ? new Date(parsed.year, parsed.month - 1, parsed.day) : null;
    }

    function startOfLocalDay(d) {
        return new Date(d.getFullYear(), d.getMonth(), d.getDate());
    }

    function formatLocalISO(d) {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    }

    function todayISO() {
        return formatLocalISO(startOfLocalDay(new Date()));
    }

    let kanbanViewReflowDepth = 0;

    function getSelectedWeekStart(board) {
        return getTaskWeekStartISO(getAttr(board, TASK_SELECTED_WEEK_START_ATTR)) || getTaskWeekStartISO(todayISO());
    }

    function getSelectedDay(board) {
        const weekStart = getSelectedWeekStart(board);
        const raw = getAttr(board, TASK_SELECTED_DAY_ATTR);
        return clampTaskDayToWeek(parseTaskCalendarISO(raw) ? raw : weekStart, weekStart);
    }

    function getBoardViewMode(board) {
        return normalizeTaskViewMode(getAttr(board, TASK_VIEW_MODE_ATTR));
    }

    function getBoardVisibleLaneKeys(board, mode) {
        return taskPolicy.getTaskVisibleLaneKeysForMode(getAttr(board, TASK_VISIBLE_LANE_KEYS_ATTR), mode || getBoardViewMode(board));
    }

    // Layout edits use the same rollback, permission and history boundary as scheduling.
    function canChangeLayout(cell) {
        const users = graph.__trellisUsers || window.Trellis?.users;
        return !taskDisposed && cell && model.getCell(cell.id) === cell && graph.isEnabled?.() !== false &&
            !graph.isCellLocked?.(cell) && !graph.__trellisSharing?.isPendingCell?.(cell) &&
            users?.canEditCell?.(cell) !== false;
    }

    function writeLayoutValue(cell, key, value) {
        if (getAttr(cell, key) === (value == null ? null : String(value))) return false;
        model.setValue(cell, cloneCardValueWithAttributes(cell, { [key]: value }));
        return true;
    }

    function commitTaskLayout(targets, title, operation) {
        const cells = [...new Set(targets)];
        if (!cells.length || !cells.every(canChangeLayout)) return false;
        const context = graph.__trellisEditContext || window.TrellisEditContext?.install(ui);
        const metadata = { category: 'Tasks', action: 'layout', origin: 'Garden_Task_Manager', title, affectedCellIds: cells.map(cell => cell.id) };
        if (context?.apply) {
            context.apply({ cells, metadata }, operation);
        } else {
            taskTransactions.runModelUpdate({ cells }, operation);
            taskPresentation?.refresh();
        }
        scheduleTaskOverlayGestureRefresh();
        return true;
    }

    // Capture the displayed parent and bounds before beginUpdate removes the personal presentation.
    function isTaskResizeTarget(cell) {
        return isTaskModule(cell) || isKanbanCard(cell) || isBoardCell(cell) || managedTaskLane(cell);
    }

    function captureTaskResize(cell) {
        if (!isTaskResizeTarget(cell)) return null;
        const module = isTaskModule(cell), card = isKanbanCard(cell);
        const board = module ? null : findBoardAncestor(cell);
        const old = model.getGeometry(cell);
        if ((!module && !board) || !old) return null;
        const laneKey = getAttr(card ? model.getParent(cell) : cell, 'lane_key');
        const mode = board && getBoardViewMode(board);
        const owner = preferences.context();
        const scheduled = card && mode === 'WEEK' && isWeekDayLane(laneKey);
        const startMinute = scheduled ? getAttr(cell, TASK_SCHEDULE_START_MINUTE_ATTR) : null;
        const inputs = scheduled && !isScheduleBreakCard(cell) && !isCompletedPlanningTask(cell.value) ? scheduleInputs(cell) : null;
        const signature = JSON.stringify([
            startMinute, inputs, getAttr(cell, TASK_DURATION_BASELINE_ATTR),
            owner.actor, owner.generation, owner.documentId, owner.pageId, mode, laneKey,
            (graph.__trellisUsers || window.Trellis?.users)?.getCurrentUser?.()?.id,
            getAttr(board, TASK_VISIBLE_LANE_KEYS_ATTR), getAttr(cell, TASK_FULL_CARD_HEIGHT_ATTR),
            board && getSelectedWeekStart(board), board && getSelectedDay(board),
            getAttr(cell, TASK_ASSIGNED_DAY_ATTR), getAttr(cell, TASK_SCHEDULE_DURATION_MINUTES_ATTR),
            getAttr(cell, TASK_SCHEDULE_ORDER_ATTR), getAttr(cell, TASK_WORKFLOW_STATE_ATTR),
            getAttr(board, TASK_WORK_HOURS_WEEK_OVERRIDES_ATTR), getAttr(board, TASK_WORK_HOURS_DEFAULTS_ATTR)
        ]);
        return { cell, board, module, card, laneKey, mode, old: old.clone(), root: model.getRoot(), signature, startMinute, inputs };
    }

    function resizeStillCurrent(snapshot) {
        const { cell, board, old, root, signature } = snapshot;
        if (taskDisposed || model.getRoot() !== root || model.getCell(cell.id) !== cell) return false;
        const current = captureTaskResize(cell);
        return current && current.board === board && current.signature === signature && geometryMatchesRounded(old, current.old);
    }

    function applyTaskResize({ cell, board, module, card, old, mode, laneKey, next, inputs }) {
        const widthChanged = roundedGeometryWidth(old) !== roundedGeometryWidth(next);
        const heightChanged = roundedGeometryHeight(old) !== roundedGeometryHeight(next);
        if (module) {
            if (widthChanged) writeLayoutValue(cell, 'task_module_width', Math.max(1, Math.round(next.width)));
            if (heightChanged) writeLayoutValue(cell, 'task_module_height', Math.max(1, Math.round(next.height)));
            return;
        }
        if (cell === board) {
            if (heightChanged && mode === 'WEEK') persistWeekBoardHeight(board, next.height);
            if (heightChanged && mode === 'FULL') persistFullLaneHeight(board, next.height - BOARD_LANE_Y - BOARD_BOTTOM_PADDING);
            return;
        }
        const scheduled = mode === 'WEEK' && isWeekDayLane(laneKey);
        if (widthChanged) {
            const inset = scheduled ? SCHEDULE_CARD_HORIZONTAL_INSET : TASK_LANE_STACK_BORDER;
            const width = next.width + (card ? inset * 2 : 0);
            if (scheduled) persistWeekDayLaneWidth(board, laneKey, width);
            else persistNonDayLaneWidth(board, laneKey, width);
        }
        if (card) {
            if (!heightChanged) return;
            if (scheduled) {
                const minutes = schedulePolicy.schedulePxToMinutes(next.height);
                if (minutes === schedulePolicy.schedulePxToMinutes(old.height)) return;
                const attributes = { [TASK_SCHEDULE_DURATION_MINUTES_ATTR]: minutes };
                if (inputs) attributes[TASK_DURATION_BASELINE_ATTR] = JSON.stringify({ ...inputs, minutes });
                model.setValue(cell, cloneCardValueWithAttributes(cell, attributes));
            }
            else if (!isScheduleBreakCard(cell)) writeLayoutValue(cell, TASK_FULL_CARD_HEIGHT_ATTR,
                Math.max(DEFAULT_TASK_CARD_HEIGHT, normalizeTaskCardHeight(next.height, DEFAULT_TASK_CARD_HEIGHT)));
        } else if (scheduled && (heightChanged || old.y !== next.y)) {
            persistWeekDayLaneHourResize(board, laneKey, old, next);
        } else if (mode === 'FULL' && heightChanged) persistFullLaneHeight(board, next.height);
    }

    function resizeTasks(requests) {
        const edits = requests.filter(({ old, next }) => next && Number.isFinite(next.height) && Number.isFinite(next.width) &&
            (roundedGeometryWidth(old) !== roundedGeometryWidth(next) || roundedGeometryHeight(old) !== roundedGeometryHeight(next) || old.y !== next.y));
        // Generated lanes can disappear while the native transaction is open. Their board owns all lane settings.
        const targets = edits.flatMap(({ board, cell, card }) => card ? [cell, board] : [board || cell]);
        return commitTaskLayout(targets, 'Resize task layout', () => edits.forEach(applyTaskResize));
    }

    function installTaskResizing() {
        const create = graph.createVertexHandler, resize = graph.resizeCells, resizable = graph.isCellResizable;
        if (resizable) graph.isCellResizable = function (cell) {
            if (!resizable.apply(this, arguments)) return false;
            if (!cell || taskDisposed || !isTaskResizeTarget(cell)) return true;
            const board = findBoardAncestor(cell);
            if (isTaskModule(cell)) return canChangeLayout(cell);
            return canChangeLayout(board) && (!isKanbanCard(cell) || canChangeLayout(cell));
        };
        if (create) graph.createVertexHandler = function (state) {
            const handler = create.apply(this, arguments);
            if (!handler || taskDisposed || !isTaskResizeTarget(state.cell)) return handler;
            const start = handler.start, up = handler.mouseUp, resizeCell = handler.resizeCell, updateHint = handler.updateHint;
            let gesture, releasing;
            handler.start = function (x, y, index) {
                gesture = index >= 0 && index <= 7 ? captureTaskResize(this.state.cell) : null;
                return start.apply(this, arguments);
            };
            handler.updateHint = function () {
                updateHint?.apply(this, arguments);
                if (!gesture || !this.hint || !this.unscaledBounds || this.index == null || this.index === 3 || this.index === 4) return;
                const minutes = schedulePolicy.schedulePxToMinutes(this.unscaledBounds.height);
                const range = formatScheduleTimeRange(gesture.startMinute, minutes);
                if (!range) return;
                const hours = Math.floor(minutes / 60), remainder = minutes % 60;
                const duration = [hours && hours + 'h', remainder && remainder + 'm'].filter(Boolean).join(' ');
                const title = this.hint.ownerDocument.createElement('strong');
                title.textContent = range.replace('-', ' – ');
                this.hint.replaceChildren(title, this.hint.ownerDocument.createElement('br'), duration);
                this.hint.style.textAlign = 'center';
                this.hint.style.left = this.bounds.x + Math.round((this.bounds.width - this.hint.clientWidth) / 2) + 'px';
            };
            handler.resizeCell = function (cell) {
                if (!releasing || releasing.cell !== cell) return resizeCell.apply(this, arguments);
                if (this.unscaledBounds) releasing.next = this.unscaledBounds.clone();
            };
            handler.mouseUp = function () {
                const pending = gesture;
                gesture = null;
                if (!pending || this.index == null) return up.apply(this, arguments);
                const valid = resizeStillCurrent(pending);
                releasing = pending;
                let result;
                try { result = up.apply(this, arguments); }
                finally { releasing = null; }
                // Native mouseUp has now closed its transaction and reset the preview.
                if (valid && pending.next && !taskDisposed) resizeTasks([pending]);
                return result;
            };
            return handler;
        };
        if (resize) graph.resizeCells = function (cells, bounds, recurse) {
            if (!bounds || renderingTaskView || taskDisposed) return resize.apply(this, arguments);
            const tasks = [], other = [], otherBounds = [];
            cells.forEach((cell, index) => {
                const snapshot = bounds[index] && captureTaskResize(cell);
                if (snapshot) tasks.push({ ...snapshot, next: bounds[index] });
                else { other.push(cell); otherBounds.push(bounds[index]); }
            });
            if (!tasks.length) return resize.apply(this, arguments);
            resizeTasks(tasks);
            if (other.length) resize.call(this, other, otherBounds, recurse);
            return cells;
        };
    }

    function setBoardLaneVisible(board, laneKey, visible) {
        if (!isBoardCell(board) || !laneKey) return false;
        const mode = getBoardViewMode(board);
        const allowedKeys = taskPolicy.getTaskViewLaneKeys(mode);
        if (allowedKeys.indexOf(laneKey) < 0) return false;
        const state = taskPolicy.normalizeTaskVisibleLaneKeys(getAttr(board, TASK_VISIBLE_LANE_KEYS_ATTR));
        const selected = new Set(state[mode] || allowedKeys);
        if (selected.has(laneKey) === !!visible) return false;
        if (visible) selected.add(laneKey);
        else {
            if (selected.size <= 1) return false;
            selected.delete(laneKey);
        }
        state[mode] = allowedKeys.filter(key => selected.has(key));
        return commitTaskLayout([board], 'Change task lane visibility', () =>
            writeLayoutValue(board, TASK_VISIBLE_LANE_KEYS_ATTR, taskPolicy.serializeTaskVisibleLaneKeys(state)));
    }

    function getBoardSortContext(board) {
        return {
            board,
            viewMode: getBoardViewMode(board),
            selectedDay: getSelectedDay(board),
            selectedWeekStart: getSelectedWeekStart(board),
            today: todayISO()
        };
    }

    function selectedWeekDayLaneForBoard(board) {
        if (!board) return null;
        const selected = getSelectionCellsList();
        for (const cell of selected) {
            let cur = cell;
            while (cur && cur !== board) {
                if (isWeekDayLane(getAttr(cur, 'lane_key')) && findBoardAncestor(cur) === board) return cur;
                cur = model.getParent(cur);
            }
        }
        return null;
    }

    function weekDayLaneAncestorForCell(cell, board) {
        let cur = cell;
        while (cur && cur !== board) {
            if (isWeekDayLane(getAttr(cur, 'lane_key')) && (!board || findBoardAncestor(cur) === board)) return cur;
            cur = model.getParent(cur);
        }
        return null;
    }

    function getBoardBadgeContext(board) {
        const context = getBoardSortContext(board);
        if (context.viewMode !== 'WEEK') return context;
        const selectedLane = selectedWeekDayLaneForBoard(board);
        if (!selectedLane) return Object.assign(context, { weekBadgeAnchor: 'WEEK' });
        const laneDay = getDateForWeekLaneKey(getAttr(selectedLane, 'lane_key'), context.selectedWeekStart);
        return Object.assign(context, { weekBadgeAnchor: 'DAY', selectedDay: laneDay || context.selectedDay });
    }

    function ensureBoardPlanningDefaults(board, authoredCreation) { // CHANGE
        if (!board) return;
        const today = todayISO();
        const weekStart = getTaskWeekStartISO(today);
        if (!getAttr(board, TASK_VIEW_MODE_ATTR)) setAttrNoUndo(board, TASK_VIEW_MODE_ATTR, 'FULL', true);
        if (getAttr(board, TASK_VIEW_MODE_ATTR) === 'DAY') setAttrNoUndo(board, TASK_VIEW_MODE_ATTR, 'WEEK', true);
        if (!parseTaskCalendarISO(getAttr(board, TASK_SELECTED_WEEK_START_ATTR))) setAttrNoUndo(board, TASK_SELECTED_WEEK_START_ATTR, weekStart, true);
        if (!parseTaskCalendarISO(getAttr(board, TASK_SELECTED_DAY_ATTR))) setAttrNoUndo(board, TASK_SELECTED_DAY_ATTR, weekStart, true);
        if (authoredCreation && !parseJsonObject(getAttr(board, TASK_WORK_HOURS_DEFAULTS_ATTR))) setAttrNoUndo(board, TASK_WORK_HOURS_DEFAULTS_ATTR, serializeWeekWorkHours(defaultWeekWorkHours()), true);
    }

    function runKanbanViewNoUndo(fn) {
        if (taskPresentation && !renderingTaskView) { fn(); taskPresentation.refresh(); return; } // CHANGE
        const undoManager = ui && ui.editor && ui.editor.undoManager;
        const beforeLength = undoManager && Array.isArray(undoManager.history) ? undoManager.history.length : null;
        const beforeIndex = undoManager && typeof undoManager.indexOfNextAdd === 'number' ? undoManager.indexOfNextAdd : null;
        kanbanViewReflowDepth += 1;
        try {
            return fn();
        } finally {
            kanbanViewReflowDepth -= 1;

        }
    }

    function isKanbanViewReflowing() {
        return kanbanViewReflowDepth > 0;
    }

    function daysUntil(dateISO) {
        const dt = parseLocalISO(dateISO);
        if (!dt) return null;
        const today = startOfLocalDay(new Date());
        return Math.round((dt - today) / MS_DAY); // CHANGE: local day delta
    }

    function daysSince(dateISO) {
        const dt = parseLocalISO(dateISO);
        if (!dt) return null;
        const today = startOfLocalDay(new Date());
        return Math.round((today - dt) / MS_DAY); // CHANGE: local day delta
    }

    function daysBetween(aISO, bISO) { // CHANGE: returns a - b in local calendar days
        const a = parseLocalISO(aISO);
        const b = parseLocalISO(bISO);
        if (!a || !b) return null;
        return Math.round((a - b) / MS_DAY);
    }

    function hasCardDateOverride(card) {
        return getAttr(card, 'date_override') === '1';
    }

    function canEditCardDates(card) { // NEW: version one excludes every completed or archived lane
        if (!card || !isKanbanCard(card)) return false;
        if (!findBoardAncestor(card)) return false;
        if (!isEditableCardDateLane(laneKeyOfCard(card))) return false;
        return getTaskDateRange(card.value) != null;
    }

    function cloneCardValueWithAttributes(card, attributes) { // NEW: prepare one undoable value replacement
        const current = card && card.value;
        let clone = null;

        if (current && typeof current.cloneNode === 'function') {
            clone = current.cloneNode(true);
        } else {
            const doc = mxUtils.createXmlDocument();
            clone = doc.createElement('object');
            clone.setAttribute('label', typeof current === 'string' ? current : '');
        }

        Object.entries(attributes || {}).forEach(([key, value]) => {
            if (value == null) clone.removeAttribute(key);
            else clone.setAttribute(key, String(value));
        });

        return clone;
    }

    function commitCardPatch(card, attributes, opts) { // CHANGE: note and date edits share one undoable value replacement
        if (!card || !isKanbanCard(card)) return false;
        const shouldReflow = !!(opts && opts.reflow);
        const board = shouldReflow ? findBoardAncestor(card) : null;
        if (shouldReflow && !board) return false;

        const apply = () => { // CHANGE: task data and board reflow share the common rollback owner.
        model.beginUpdate();
        try {
            model.setValue(card, cloneCardValueWithAttributes(card, attributes));
            if (shouldReflow) {
                scanAndReflowBoard(board, { insideUpdate: true, scope: getTaskReflowScopeForCommand('dateEdit') });
            } else {
                updateBadgeForLane(card, laneKeyOfCard(card), true); // CHANGE: note-only edits refresh badges without board classification
            }
            if (shouldReflow && [TASK_WORKFLOW_STATE_ATTR, 'completed'].some(key => Object.prototype.hasOwnProperty.call(attributes || {}, key))) updateRenderForGroupsLinkedTo(card, { insideUpdate: true, recordHistory: true }); // CHANGE: linked completion belongs to this task command, before history captures dependencies.
        } finally {
            model.endUpdate();
        }

        return true;
        }; // CHANGE
        const context = graph.__trellisEditContext || window.TrellisEditContext?.install(ui); // CHANGE
        return context?.apply ? context.apply({ cells: [card, board].filter(Boolean), manualSources: [card], includeAncestors: false, finalize: () => { if (!shouldReflow) graph.refresh(card); } }, apply) : apply(); // CHANGE
    }

    function applyCardDateOverride(card, newStartISO) {
        if (!canEditCardDates(card)) return false;
        const patch = buildCardDateOverridePatch(card.value, newStartISO);
        if (!patch || patch.changed === false) return false;
        return commitCardPatch(card, patch.attributes, { reflow: true });
    }

    function resetCardDates(card) {
        if (!canEditCardDates(card) || !hasCardDateOverride(card)) return false;
        const patch = buildCardDateResetPatch(card.value);
        return patch ? commitCardPatch(card, patch, { reflow: true }) : false;
    }

    function getCardNote(card) {
        return normalizeCardNote(getAttr(card, CARD_NOTE_ATTR));
    }

    function setCardNote(card, note) {
        if (!card || !isKanbanCard(card)) return false;
        const patch = buildCardNotePatch(card.value, note);
        if (!patch || patch.changed === false) return false;
        return commitCardPatch(card, patch.attributes, { reflow: false });
    }

    function clearCardNote(card) {
        return setCardNote(card, '');
    }

    function fmtSigned(n) {
        if (n == null) return '';
        if (n > 0) return '+' + n;
        return String(n);
    }

    // -------------------- Runtime classification policy --------------------
    function decideUpcomingLaneKey(startISO) {
        const du = daysUntil(startISO);
        if (du == null || du <= 0) return 'TODO_STAGED';
        if (du <= 7) return 'UPCOMING_WEEK';
        if (du <= 30) return 'UPCOMING_MONTH';
        if (du <= 365) return 'UPCOMING_YEAR';
        return 'UPCOMING_FUTURE';
    }

    function classifyDoneLane(ageDays) {
        if (ageDays == null || ageDays < 1) return 'DONE';        // safety default
        if (ageDays <= 7) return 'DONE_WEEK';
        if (ageDays <= 30) return 'DONE_MONTH';
        if (ageDays <= 365) return 'DONE_YEAR';
        return 'ARCHIVED';
    }


    // -------------------- Card presentation helpers --------------------
    function computeDaysToStart(startISO) {
        const n = daysUntil(startISO);
        return (n == null) ? null : n;
    }
    function computeDaysLeft(endISO) {
        const n = daysUntil(endISO);
        return (n == null) ? null : n;
    }
    function computeCompletedDelta(endISO, compISO) {
        if (!endISO) return null;
        const comp = compISO || todayISO();
        const delta = daysBetween(endISO, comp);  // end - completed
        if (delta == null) return null;
        if (delta === 0) return { text: 'On Time', numeric: 0 };
        if (delta > 0) return { text: delta + ' Days Early', numeric: delta };
        return { text: Math.abs(delta) + ' Days Late', numeric: delta };
    }
    function renderBadge(label, text) {
        if (text == null || text === '') return '';
        return '<span style="display:inline-block;margin:2px 4px 0 0;border:1px solid var(--trellis-surface-ink,#000);padding:0 6px;border-radius:10px;font-size:11px;line-height:16px;vertical-align:middle;"><b>' +
            mxUtils.htmlEntities(label) + ':</b> ' + mxUtils.htmlEntities(String(text)) + '</span>'; // CHANGE: shared dialog colors retain original fallbacks outside panels.
    }
    function renderScheduleTimeBadge(card, laneKey) {
        if (!isWeekDayLane(laneKey)) return '';
        return renderBadge('Time', formatScheduleTimeRange(getAttr(card, TASK_SCHEDULE_START_MINUTE_ATTR), getAttr(card, TASK_SCHEDULE_DURATION_MINUTES_ATTR)));
    }
    function computeBadgesFor(card, laneKey, opts) {
        const startISO = getAttr(card, 'start');
        const endISO = getAttr(card, 'end');
        const compISO = getAttr(card, 'completed');
        if (selectedPeriodStagedSortEnabled(laneKey, opts)) {
            const startText = buildSelectedPeriodStagedStartText(card && card.value, opts);
            return { primaryText: startText || '', html: renderBadge('Start', startText) };
        }
        if (isUpcomingLane(laneKey)) {
            const dts = computeDaysToStart(startISO);
            return { primaryText: (dts == null ? '' : String(dts)), html: renderBadge('Days to Start', dts) };
        }
        if (isWorkLane(laneKey)) {
            const dl = computeDaysLeft(endISO);
            return { primaryText: (dl == null ? '' : String(dl)), html: renderBadge('Days Left', dl) };
        }
        // DONE-like lanes                                                                                
        const delta = computeCompletedDelta(endISO, compISO);
        const text = delta ? delta.text : '';
        const primary = delta ? (delta.numeric === 0 ? '0' : fmtSigned(delta.numeric)) : '';
        return { primaryText: primary, html: renderBadge('Completed Time', text) };
    }

    function getLinkCount(cell) {
        return getLinkSet(cell).size;
    }


    // -------------------- Lane sorting policy --------------------
    function tsFromISO(iso) {
        const d = parseLocalISO(iso);
        return d ? d.getTime() : null;
    }

    function getLaneSortKey(laneKey, card, opts) {
        if (selectedPeriodStagedSortEnabled(laneKey, opts)) return buildSelectedPeriodStagedSortKey(card && card.value, opts);
        if (isUpcomingLane(laneKey)) {
            const dts = computeDaysToStart(getAttr(card, 'start'));
            return (dts == null) ? Number.POSITIVE_INFINITY : dts;
        }
        if (PROTECTED_WORK_LANES.has(laneKey)) {
            const dl = computeDaysLeft(getAttr(card, 'end'));
            return (dl == null) ? Number.POSITIVE_INFINITY : dl;
        }
        if (isDoneLikeLane(laneKey)) {
            const compISO = getAttr(card, 'completed') || getAttr(card, 'end');
            const t = tsFromISO(compISO);
            // Most recent first -> larger timestamp first                                                  
            return (t == null) ? Number.NEGATIVE_INFINITY : t;
        }
        return Number.POSITIVE_INFINITY;
    }

    function orderedLaneCards(cards, laneKey, opts) { // CHANGE: share the Full comparator with generated insertions.
        // Collect cards                                                                                    
        const items = [];
        for (const cell of cards) { // CHANGE
            const key = getLaneSortKey(laneKey, cell, opts); // CHANGE
            const title = (getAttr(cell, 'title') || '').toLowerCase(); // CHANGE
            items.push({ cell, key, title }); // CHANGE
        }
        if (!items.length) return [];

        // Choose comparator                                                                                
        let cmp;
        if (selectedPeriodStagedSortEnabled(laneKey, opts)) {
            cmp = (a, b) => compareSelectedPeriodStagedSortKeys(a.key, b.key);
        } else if (isDoneLikeLane(laneKey)) {
            // Descending by timestamp (recent first). Nulls already mapped to -INF so they end last.       
            cmp = (a, b) => (b.key - a.key) || a.title.localeCompare(b.title);
        } else {
            // Ascending. Nulls mapped to +INF so they end last.                                            
            cmp = (a, b) => (a.key - b.key) || a.title.localeCompare(b.title);
        }

        return items.sort(cmp).map(entry => entry.cell); // CHANGE
    } // NEW

    function sortLaneCards(lane, laneKey, opts) { // CHANGE
        const sorted = orderedLaneCards(getLaneCardsInOrder(lane), laneKey, opts); // CHANGE
        if (!sorted.length) return sorted; // NEW

        // Reinsert in desired order                                                                        
        const insideUpdate = opts && opts.insideUpdate;
        if (!insideUpdate) model.beginUpdate();
        try {
            for (let i = 0; i < sorted.length; i++) {
                const c = sorted[i]; // CHANGE
                model.add(lane, c, i);
            }
        } finally {
            if (!insideUpdate) model.endUpdate();
        }

        // Return sorted card cells for paging                                                   
        return sorted; // CHANGE
    }


    // -------------------- Lane paging commands --------------------

    function taskCellId(cell) {
        return String(cell && (cell.id || (cell.getId && cell.getId())) || '');
    }

    function normalizeStagedSearchQuery(value) {
        return String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();
    }

    // Backlog membership is personal view state. Scheduling remains authored task state. // NEW
    function selectedBacklogUserKey() { // NEW
        const owner=preferences?.context(); return owner?.ready ? JSON.stringify([owner.actor,owner.generation,owner.rootId]) : null; // CHANGE
    } // CHANGE
    function selectedBacklogBoardStates(create) { // CHANGE
        const owner=preferences?.context(), userKey=selectedBacklogUserKey(); if (!userKey) return null; // CHANGE
        const pageKey=JSON.stringify([owner.documentId || owner.rootId,owner.pageId,owner.rootId]); let users=selectedBacklogsByPage.get(pageKey); // CHANGE
        if (!users && create) { users=new Map(); selectedBacklogsByPage.set(pageKey,users); } let boards=users?.get(userKey); if (!boards && create) { boards=new Map(); users.set(userKey,boards); } return boards || null; // CHANGE
    } // CHANGE

    function getSelectedBacklog(board, create) { // NEW
        const boards = selectedBacklogBoardStates(create); // NEW
        if (!boards || !board) return null; // NEW
        const id = taskCellId(board); // NEW
        let backlog = boards.get(id); // NEW
        if (!backlog && create) { backlog = new Map(); boards.set(id, backlog); } // NEW
        return backlog || null; // NEW: an empty Map intentionally keeps custom mode active.
    } // NEW

    // Compare scheduling fields rather than parent lanes, which change during view projection. // NEW
    function backlogScheduleSignature(card) { // NEW
        const state = getEffectiveWorkflowState(card.value, laneKeyOfCard(card)); // NEW
        return JSON.stringify([state === 'STAGED' || state === 'DONE' ? state : 'OPEN', getAttr(card, TASK_ASSIGNED_DAY_ATTR) || '']); // NEW
    } // NEW

    function isPendingSelectedBacklogCard(card, board) { // NEW
        const backlog = getSelectedBacklog(board); // NEW
        const signature = backlog && backlog.get(taskCellId(card)); // NEW
        if (signature == null || !isWorkflowActionCard(card) || findBoardAncestor(card) !== board) return false; // NEW
        const state = getEffectiveWorkflowState(card.value, laneKeyOfCard(card)); // NEW
        if (state === 'DONE') return false; // NEW
        return signature === backlogScheduleSignature(card) || (state === 'STAGED' && !getAttr(card, TASK_ASSIGNED_DAY_ATTR)); // NEW
    } // NEW

    // Retain consumed signatures for ordinary scheduling undo/redo; explicit removal deletes them. // NEW
    function reconcileSelectedBacklog(board) { // NEW
        if (canonicalTaskView) return; // NEW: encoding never consumes a private working set.
        const backlog = getSelectedBacklog(board); // NEW
        if (!backlog) return; // NEW
        backlog.forEach((_signature, id) => { // NEW
            const card = model.getCell(id); // NEW
            if (!card || !isWorkflowActionCard(card) || findBoardAncestor(card) !== board) backlog.delete(id); // NEW
        }); // NEW
    } // NEW

    function isSelectedBacklogLane(board, laneKey) { // NEW
        return !!(board && laneKey === 'TODO_STAGED' && getBoardViewMode(board) === 'WEEK' && getSelectedBacklog(board)); // NEW
    } // NEW

    function selectedBacklogCards(board) { // NEW
        const backlog = getSelectedBacklog(board); // NEW
        if (!backlog) return []; // NEW
        const weekStart = getSelectedWeekStart(board); // NEW
        return Array.from(backlog.keys()).map(id => model.getCell(id)).filter(card => card && // NEW
            !isYearHiddenCard(card) && isPendingSelectedBacklogCard(card, board) && // NEW
            !isTaskDateInWeek(getAttr(card, TASK_ASSIGNED_DAY_ATTR), weekStart)); // NEW
    } // NEW

    function selectedBacklogLabel(board) { // NEW
        return 'Selected backlog (' + selectedBacklogCards(board).length + ')'; // NEW
    } // NEW

    function canManageSelectedBacklog(board, cards) { // NEW
        if (!board || !selectedBacklogUserKey() || isTeamPermissionModeActiveForTaskOverlay()) return false; // NEW
        const users = window.Trellis && window.Trellis.users; // CHANGE
        return [board].concat(cards || []).every(cell => // CHANGE
            !users?.canReadCell || users.canReadCell(cell)); // CHANGE: personal backlog selection needs readable content, not an edit hold.
    } // NEW

    function getBacklogSelectionContext(cells) { // NEW
        const cards = Array.from(new Set(cells || [])); // NEW
        if (!cards.length || cards.some(card => !card || !model.isVertex(card) || !isWorkflowActionCard(card) || // NEW
            getEffectiveWorkflowState(card.value, laneKeyOfCard(card)) === 'DONE')) return null; // NEW
        const board = findBoardAncestor(cards[0]); // NEW
        if (!board || cards.some(card => findBoardAncestor(card) !== board) || !canManageSelectedBacklog(board, cards)) return null; // NEW
        return { board, cards }; // NEW
    } // NEW

    // Include ancestor visibility: off-week task lanes retain cached visible child cells. // NEW
    function selectionCellStillVisibleInBoard(board, cell) { // NEW
        if (!board || !cell) return false; // NEW
        let current = cell; // NEW
        while (current && current !== board) { // NEW
            if (model.isVisible && model.isVisible(current) === false) return false; // NEW
            current = model.getParent(current); // NEW
        } // NEW
        return current === board; // NEW
    } // NEW

    function refreshSelectedBacklogBoard(board, resetSearch) { // NEW
        const lane = boardLanes(board).TODO_STAGED; // NEW
        if (lane && resetSearch) setStagedSearchQuery(lane, ''); // NEW
        runKanbanViewNoUndo(function () { // NEW
            scanAndReflowBoard(board, { scope: getBoardViewMode(board) === 'WEEK' ? 'classification' : 'badges', resetSelectedPeriodStagedPage: true }); // NEW
            const selected = getSelectionCellsList(); // NEW
            if (selected.length && selected.every(cell => cell === board || findBoardAncestor(cell) === board) && // NEW
                !selected.some(cell => selectionCellStillVisibleInBoard(board, cell))) setPagingSelectionCell(board); // NEW
        }); // NEW
        requestLanePagerOverlayRefresh(); // NEW
        requestStagedSearchOverlayRefresh(); // NEW
        scheduleTaskOverlayGestureRefresh(); // NEW
    } // NEW

    function addSelectedBacklogCards(cells) { // NEW
        const context = getBacklogSelectionContext(cells); // NEW
        if (!context) return 0; // NEW
        const wasCustom = !!getSelectedBacklog(context.board); // NEW
        const backlog = getSelectedBacklog(context.board, true); // NEW
        let added = 0; // NEW
        context.cards.forEach(card => { // NEW
            if (!isPendingSelectedBacklogCard(card, context.board)) { // NEW
                backlog.set(taskCellId(card), backlogScheduleSignature(card)); // NEW
                added += 1; // NEW
            } // NEW
        }); // NEW
        refreshSelectedBacklogBoard(context.board, !wasCustom); // NEW
        return added; // NEW
    } // NEW

    function removeSelectedBacklogCards(cells) { // NEW
        const context = getBacklogSelectionContext(cells); // NEW
        const backlog = context && getSelectedBacklog(context.board); // NEW
        if (!backlog || !isSelectedBacklogLane(context.board, 'TODO_STAGED') || // NEW
            context.cards.some(card => laneKeyOfCard(card) !== 'TODO_STAGED' || !isPendingSelectedBacklogCard(card, context.board))) return 0; // NEW
        context.cards.forEach(card => backlog.delete(taskCellId(card))); // NEW
        refreshSelectedBacklogBoard(context.board, false); // NEW
        return context.cards.length; // NEW
    } // NEW

    function clearSelectedBacklog(board) { // NEW
        const backlog = getSelectedBacklog(board); // NEW
        if (!backlog || !canManageSelectedBacklog(board)) return false; // NEW
        backlog.clear(); // NEW
        refreshSelectedBacklogBoard(board, true); // NEW
        return true; // NEW
    } // NEW

    function useStagedBacklog(board) { // NEW
        if (!getSelectedBacklog(board) || !canManageSelectedBacklog(board)) return false; // NEW
        selectedBacklogBoardStates(false).delete(taskCellId(board)); // NEW
        refreshSelectedBacklogBoard(board, true); // NEW
        return true; // NEW
    } // NEW

    function getStagedSearchQuery(lane) {
        return normalizeStagedSearchQuery(stagedSearchQueries.get(taskCellId(lane)) || '');
    }

    function setStagedSearchQuery(lane, value) {
        const laneId = taskCellId(lane);
        if (!laneId) return false;
        const next = normalizeStagedSearchQuery(value);
        const previous = getStagedSearchQuery(lane);
        if (next) stagedSearchQueries.set(laneId, next);
        else stagedSearchQueries.delete(laneId);
        return next !== previous;
    }

    function buildStagedSearchText(card) {
        const fields = [
            getCellDisplayText(card),
            getAttr(card, 'title'),
            getAttr(card, 'label'),
            getAttr(card, 'notes'),
            getAttr(card, 'card_note'),
            getAttr(card, 'plant_name'),
            getAttr(card, 'method'),
            getAttr(card, 'variety_name'),
            getAttr(card, 'start'),
            getAttr(card, 'end'),
            getAttr(card, 'due'),
            getAttr(card, TASK_ASSIGNED_DAY_ATTR)
        ];
        return normalizeStagedSearchQuery(fields.filter(value => value != null && value !== '').join(' '));
    }

    function weekStagedSearchApplies(board, lane, laneKey) {
        return !!(board && lane && laneKey === 'TODO_STAGED' && getBoardViewMode(board) === 'WEEK' &&
            getBoardVisibleLaneKeys(board, 'WEEK').indexOf('TODO_STAGED') >= 0 &&
            (!model.isVisible || model.isVisible(lane) !== false));
    }

    function applyStagedSearchFilter(lane, laneKey, cards, opts) {
        const board = (opts && opts.board) || findBoardAncestor(lane);
        if (!weekStagedSearchApplies(board, lane, laneKey)) return cards || [];
        const query = getStagedSearchQuery(lane);
        if (!query) return cards || [];
        const terms = query.split(/\s+/).filter(Boolean);
        if (!terms.length) return cards || [];
        return (cards || []).filter(card => {
            const haystack = buildStagedSearchText(card);
            return terms.every(term => haystack.indexOf(term) >= 0);
        });
    }

    function setCellVisibleNoUndo(cell, visible) { // NEW: cached page visibility persists without creating an undo edit
        const next = !!visible;
        const current = !model.isVisible || model.isVisible(cell);
        if (current === next) return false;
        bumpTaskReflowTestCounter('visibilityWrite'); // NEW
        if (cell && typeof cell.setVisible === 'function') cell.setVisible(next);
        else if (cell) cell.visible = next;
        return true;
    }

    function setCellGeometryNoUndo(cell, geometry) { // NEW: paging is view state even when it restacks the visible page
        const current = cell && (cell.getGeometry ? cell.getGeometry() : cell.geometry);
        if (!cell || !geometry || geometryMatchesRounded(current, geometry)) return false;
        bumpTaskReflowTestCounter('geometryWrite'); // NEW
        if (typeof cell.setGeometry === 'function') cell.setGeometry(geometry);
        else cell.geometry = geometry;
        return true;
    }

    function setLanePageLabelNoUndo(lane, pageIndex, pageCount) {
        const value = ensureXmlValue(lane);
        const board = findBoardAncestor(lane); // NEW
        const baseLabel = isSelectedBacklogLane(board, getAttr(lane, 'lane_key')) ? selectedBacklogLabel(board) : String(getAttr(lane, 'status') || ''); // CHANGE
        const nextLabel = pageCount > 1 ? `${baseLabel}\nPage ${pageIndex + 1} of ${pageCount}` : baseLabel;
        if ((value.getAttribute('label') || '') === nextLabel) return false;
        value.setAttribute('label', nextLabel);
        return true;
    }

    function findPageIndexForCardIndex(pages, cardIndex) {
        const index = (pages || []).findIndex(page => cardIndex >= page.start && cardIndex < page.end);
        return index >= 0 ? index : 0;
    }

    function applyPersistedHeightClamps(cards, plan) {
        let changed = false;
        (cards || []).forEach((card, index) => {
            const geo = card && (card.getGeometry ? card.getGeometry() : card.geometry);
            const nextHeight = plan.heights[index];
            if (!geo || nextHeight == null || Math.round(Number(geo.height) || 0) === nextHeight) return;
            const nextGeo = geo.clone ? geo.clone() : new mxGeometry(geo.x || 0, geo.y || 0, geo.width || 160, geo.height || nextHeight);
            nextGeo.height = nextHeight;
            changed = setCellGeometryNoUndo(card, nextGeo) || changed;
        });
        return changed;
    }

    function layoutVisibleLanePageNoUndo(lane, cards, plan, page) { // NEW: mirrors mxStackLayout without generating geometry edits
        const laneGeo = lane && (lane.getGeometry ? lane.getGeometry() : lane.geometry);
        if (!laneGeo || !page) return false;
        const x = TASK_LANE_STACK_BORDER;
        const width = Math.max(TASK_LANE_MIN_CARD_HEIGHT, Math.round(Number(laneGeo.width) || LANE_W) - (TASK_LANE_STACK_BORDER * 2));
        let y = TASK_LANE_HEADER_HEIGHT + TASK_LANE_STACK_BORDER + plan.pagerMarginTop;
        let changed = false;
        for (let index = page.start; index < page.end; index++) {
            const card = cards[index];
            const geo = card && (card.getGeometry ? card.getGeometry() : card.geometry);
            if (!geo) continue;
            const nextGeo = geo.clone ? geo.clone() : new mxGeometry(geo.x || 0, geo.y || 0, geo.width || width, geo.height || plan.heights[index]);
            nextGeo.x = x;
            nextGeo.y = y;
            nextGeo.width = width;
            nextGeo.height = plan.heights[index];
            changed = setCellGeometryNoUndo(card, nextGeo) || changed;
            y += nextGeo.height + TASK_LANE_STACK_SPACING;
        }
        return changed;
    }

    function setPagingSelectionCell(cell) {
        if (!cell || !graph.setSelectionCell) return;
        taskPagingSelectionGuard = true;
        try { graph.setSelectionCell(cell); } finally { taskPagingSelectionGuard = false; }
    }

    /** Resolve navigation intent against the filtered page plan, independently of rendering. */ // CHANGE
    function resolveTaskLanePageIndex(plan, cards, options, savedAnchor) { // CHANGE
        if (Number.isFinite(Number(options.targetPageIndex))) return Math.max(0, Math.min(plan.pages.length - 1, Math.trunc(Number(options.targetPageIndex)))); // CHANGE
        const anchor = options.anchorCardId == null ? savedAnchor : String(options.anchorCardId); // CHANGE
        const index = cards.findIndex(card => taskCellId(card) === String(anchor || '')); // CHANGE
        return index >= 0 ? findPageIndexForCardIndex(plan.pages, index) : 0; // CHANGE
    } // CHANGE

    function applyLanePaging(lane, laneKey, sortedCards, opts) { // CHANGE: task manager owns height planning, visibility, anchor, and selection repair
        bumpTaskReflowTestCounter('paging'); // NEW
        if (!lane) return null;
        const options = opts || {};
        if (taskPresentation && !renderingTaskView) { // CHANGE: page commands publish intent; only the owned renderer changes visibility and geometry.
            const board = options.board || findBoardAncestor(lane); // CHANGE
            const candidates = isSelectedBacklogLane(board, laneKey) ? (sortedCards || []).filter(card => isPendingSelectedBacklogCard(card, board)) : sortedCards || []; // CHANGE
            const cards = applyStagedSearchFilter(lane, laneKey, candidates.filter(isRenderableKanbanCard), options); // CHANGE
            const plan = buildTaskLanePagePlan(cards.map(card => model.getGeometry(card)?.height || DEFAULT_TASK_CARD_HEIGHT), model.getGeometry(lane)?.height || TASK_LANE_MIN_HEIGHT); // CHANGE
            const pageIndex = resolveTaskLanePageIndex(plan, cards, options, getAttr(lane, TASK_PAGE_ANCHOR_ATTR)); // CHANGE
            const card = !isWeekDayLane(laneKey) && plan.paged ? cards[plan.pages[pageIndex]?.start] : null; // CHANGE
            setAttrNoUndo(lane, TASK_PAGE_ANCHOR_ATTR, card ? taskCellId(card) : null, true); // CHANGE: unpaged searches clear the saved anchor.
            taskPresentation.refresh(); // CHANGE
            if (options.explicitNavigation) setPagingSelectionCell(lane); // CHANGE
            requestLanePagerOverlayRefresh(); // CHANGE
            return lanePagingStates.get(taskCellId(lane)) || null; // CHANGE
        } // CHANGE
        const board = options.board || findBoardAncestor(lane); // NEW
        const candidates = isSelectedBacklogLane(board, laneKey) ? (sortedCards || []).filter(card => isPendingSelectedBacklogCard(card, board)) : sortedCards || []; // NEW
        const renderableCards = canonicalTaskView ? candidates.filter(isRenderableKanbanCard) : applyStagedSearchFilter(lane, laneKey, candidates.filter(isRenderableKanbanCard), options); // CHANGE
        const allLaneCards = []; // NEW: rebuild the complete persisted visibility cache, including excluded occurrences
        for (let childIndex = 0; childIndex < model.getChildCount(lane); childIndex++) {
            const child = model.getChildAt(lane, childIndex);
            if (child && model.isVertex(child) && isKanbanCard(child)) allLaneCards.push(child);
        }
        allLaneCards.filter(card => renderableCards.indexOf(card) < 0).forEach(card => setCellVisibleNoUndo(card, false));
        setAttrNoUndo(lane, 'page_index', null, true); // CHANGE: legacy numeric state always resets during migration

        if (isWeekDayLane(laneKey)) { // NEW: time-based schedule lanes are never paged
            setAttrNoUndo(lane, TASK_PAGE_ANCHOR_ATTR, null, true);
            renderableCards.forEach(card => setCellVisibleNoUndo(card, true));
            lanePagingStates.delete(taskCellId(lane));
            requestLanePagerOverlayRefresh();
            return null;
        }

        const laneGeo = lane.getGeometry ? lane.getGeometry() : lane.geometry;
        if (canonicalTaskView && laneGeo) { // NEW: canonical Full includes every task, with no private page or search limit.
            layoutSavedTaskLane(lane, renderableCards);
            renderableCards.forEach(card => setCellVisibleNoUndo(card,true)); setLanePageLabelNoUndo(lane,0,1); return null; // NEW
        } // NEW
        const plan = buildTaskLanePagePlan(renderableCards.map(card => {
            const geo = card && (card.getGeometry ? card.getGeometry() : card.geometry);
            return geo ? geo.height : DEFAULT_TASK_CARD_HEIGHT;
        }), laneGeo ? laneGeo.height : TASK_LANE_MIN_HEIGHT);
        let changed = applyPersistedHeightClamps(renderableCards, plan);
        let pageIndex = 0;

        if (plan.paged) {
            pageIndex = resolveTaskLanePageIndex(plan, renderableCards, options, getAttr(lane, TASK_PAGE_ANCHOR_ATTR)); // CHANGE
            const anchorCard = renderableCards[plan.pages[pageIndex].start];
            setAttrNoUndo(lane, TASK_PAGE_ANCHOR_ATTR, taskCellId(anchorCard), true); // NEW: canonical page-first rebasing
        } else {
            setAttrNoUndo(lane, TASK_PAGE_ANCHOR_ATTR, null, true);
        }

        const page = plan.pages[pageIndex] || { start: 0, end: 0 };
        renderableCards.forEach((card, index) => {
            changed = setCellVisibleNoUndo(card, index >= page.start && index < page.end) || changed;
        });
        changed = layoutVisibleLanePageNoUndo(lane, renderableCards, plan, page) || changed;
        const nextStyle = setStyleKey(getCellStyleText(lane), 'marginTop', String(plan.pagerMarginTop));
        if (lane.getStyle() !== nextStyle) { lane.setStyle(nextStyle); changed = true; }
        changed = setLanePageLabelNoUndo(lane, pageIndex, plan.pages.length) || changed;

        const state = { lane, laneKey, board: findBoardAncestor(lane), cards: renderableCards, plan, pageIndex };
        lanePagingStates.set(taskCellId(lane), state);
        if (changed) {
            if (graph.view && graph.view.invalidate) graph.view.invalidate(lane, true, true);
            if (!options.deferRefresh) { bumpTaskReflowTestCounter('laneRefresh'); graph.refresh(lane); } // CHANGE
        }

        if (options.explicitNavigation) {
            setPagingSelectionCell(lane); // NEW: every real page change falls back to its lane
        }
        requestLanePagerOverlayRefresh();
        return state;
    }

    function navigateLaneToPage(lane, laneKey, targetPageIndex) {
        const current = lanePagingStates.get(taskCellId(lane));
        const currentIndex = current ? current.pageIndex : 0;
        const targetIndex = Math.trunc(Number(targetPageIndex));
        if (!Number.isFinite(targetIndex) || targetIndex === currentIndex) return current;
        return applyLanePaging(lane, laneKey, getLaneCardsInOrder(lane), { targetPageIndex: targetIndex, explicitNavigation: true });
    }

    function changeLanePage(lane, laneKey, delta) {
        if (!lane) return null;
        const current = lanePagingStates.get(taskCellId(lane)) || applyLanePaging(lane, laneKey, getLaneCardsInOrder(lane), { skipSelectionRepair: true });
        return navigateLaneToPage(lane, laneKey, (current ? current.pageIndex : 0) + delta);
    }


    function getLaneCardsInOrder(lane) {
        const out = [];
        if (!lane) return out;
        const n = model.getChildCount(lane);
        for (let i = 0; i < n; i++) {
            const c = model.getChildAt(lane, i);
            if (model.isVertex(c) && isRenderableKanbanCard(c)) {
                out.push(c);
            }
        }
        return out;
    }

    function getScheduleLaneCardsInOrder(board, lane, laneKey) {
        return getOrderedScheduleLaneCards(board, lane, laneKey);
    }


    function resortAndPageLane(lane, laneKey, opts) {
        if (isWeekDayLane(laneKey)) { // NEW: manual stack order is schedule order
            const board = (opts && opts.board) || findBoardAncestor(lane);
            const cards = getScheduleLaneCardsInOrder(board, lane, laneKey);
            applyLanePaging(lane, laneKey, cards, { deferRefresh: opts?.deferRefresh }); // CHANGE
            applySchedulePlanToDayLane(board, lane, laneKey, { refresh: false });
            return;
        }
        const sortedCards = sortLaneCards(lane, laneKey, opts) || [];
        const pageOptions = { deferRefresh: opts?.deferRefresh }; // CHANGE
        if (opts && opts.resetSelectedPeriodStagedPage && selectedPeriodStagedSortEnabled(laneKey, opts)) pageOptions.anchorCardId = ''; // NEW: selected-period changes start from the newly sorted first page
        if (opts && Number.isFinite(Number(opts.targetPageIndex))) pageOptions.targetPageIndex = Number(opts.targetPageIndex); // NEW: staged search resets paging to the first filtered page
        applyLanePaging(lane, laneKey, sortedCards, pageOptions);
    }

    function refreshSelectedPeriodStagedBadges(board, opts) {
        if (!board) return false;
        const lane = boardLanes(board).TODO_STAGED;
        if (!lane) return false;
        let changed = false;
        const insideUpdate = opts && opts.insideUpdate;
        if (!insideUpdate) model.beginUpdate();
        try {
            snapshotLaneCards(lane).forEach(card => {
                if (!isRenderableKanbanCard(card)) return;
                changed = updateBadgeForLane(card, 'TODO_STAGED', true) || changed;
            });
        } finally {
            if (!insideUpdate) model.endUpdate();
        }
        if (changed) graph.refresh(lane);
        return changed;
    }

    // -------------------- Card label rendering --------------------
    function refreshCardLabel(card, suppressRefresh) {
        if (preferences && !renderingTaskView) return; // NEW: domain commands never publish a personal label calculation.
        if (getAttr(card, 'kanban_card') !== '1') return; // CHANGE: preserve the existing non-card/null guard before preflight.
        const context = graph.__trellisEditContext || window.TrellisEditContext?.install(ui); // NEW
        if (!renderingTaskView && context && context.current()?.kind !== 'derived-presentation') return context.run('derived-presentation', { // NEW
          id: 'task-label:' + card.id, // NEW
          title: 'Task label', // NEW
          cells: () => [card], // NEW
          retry: () => { // NEW
            const current = model.getCell(card.id); // NEW
            if (current) return refreshCardLabel(current, false); // NEW
          }, // NEW
          deferredValue: false // NEW
        }, () => refreshCardLabel(card, suppressRefresh)); // NEW: cached badge/label rendering is not a content edit.
        const title = mxUtils.htmlEntities(getAttr(card, 'title') || 'Task');
        const parent = model.getParent(card);
        const laneKey = parent ? getAttr(parent, 'lane_key') : null;
        const badgesHtml = getAttr(card, 'badges_html') || '';
        const board = findBoardAncestor(card);
        const viewMode = board ? getBoardViewMode(board) : 'FULL';

        const linkCount = getLinkCount(card);
        const linkBadge = (linkCount > 1) ? renderBadge('Links', linkCount) : '';
        const noteBadge = renderBadge('Note', getCardNote(card));
        const editedDateBadge = hasCardDateOverride(card) ? renderBadge('Dates', 'Edited') : '';
        const repeatBadge = renderBadge('Repeat', getAttr(card, REPEAT_BADGE_ATTR));
        const scheduleTimeBadge = renderScheduleTimeBadge(card, laneKey);
        const stateBadge = viewMode === 'WEEK' && getEffectiveWorkflowState(card.value, laneKey) === 'DOING' ? renderBadge('State', 'DOING') : '';
        const missingBadge = viewMode !== 'FULL' && getAttr(card, TASK_SCHEDULER_MISSING_ATTR) === '1' ? renderBadge('Scheduler', 'Missing') : '';
        const incompleteBadge = viewMode !== 'FULL' ? renderBadge('Incomplete', getAttr(card, TASK_INCOMPLETE_DAY_ATTR)) : '';

        const badgesBlock = (scheduleTimeBadge || badgesHtml || stateBadge || missingBadge || incompleteBadge || repeatBadge || noteBadge || editedDateBadge || linkBadge)
            ? ('<br/>' + scheduleTimeBadge + badgesHtml + stateBadge + missingBadge + incompleteBadge + repeatBadge + noteBadge + editedDateBadge + linkBadge)
            : '';

        const html = title + badgesBlock;

        if (getAttr(card,'label')===html) return; // NEW: retain unchanged native labels and their active editor controls.
        ensureXmlValue(card).setAttribute('label', html);
        if (!suppressRefresh) {
            graph.refresh(card);
        }
    }




    function setBadge(card, text, suppressRefresh) {
        setAttrNoUndo(card, 'badge', text || '', suppressRefresh);
        // no refresh here; refreshCardLabel builds full badges block
    }

    function buildCardBadgeInputSignature(card, laneKey, badgeContext) { // NEW: runtime-only signature of every field that can affect card label badges
        const board = findBoardAncestor(card);
        const context = badgeContext || (board ? getBoardBadgeContext(board) : { viewMode: 'FULL' });
        const fields = [
            laneKey || '',
            context.viewMode || '',
            context.selectedDay || '',
            context.selectedWeekStart || '',
            context.weekBadgeAnchor || '',
            context.today || '',
            board ? getBoardViewMode(board) : 'FULL',
            getAttr(card, 'title') || '',
            getAttr(card, 'start') || '',
            getAttr(card, 'end') || '',
            getAttr(card, 'completed') || '',
            getAttr(card, TASK_WORKFLOW_STATE_ATTR) || '',
            getAttr(card, TASK_ASSIGNED_DAY_ATTR) || '',
            getAttr(card, TASK_SCHEDULE_START_MINUTE_ATTR) || '',
            getAttr(card, TASK_SCHEDULE_DURATION_MINUTES_ATTR) || '',
            getAttr(card, TASK_SCHEDULER_MISSING_ATTR) || '',
            getAttr(card, TASK_INCOMPLETE_DAY_ATTR) || '',
            getAttr(card, REPEAT_BADGE_ATTR) || '',
            getAttr(card, REPEAT_HIDDEN_ATTR) || '',
            getAttr(card, 'year_hidden') || '',
            getAttr(card, 'date_override') || '',
            getAttr(card, 'base_start') || '',
            getAttr(card, 'base_end') || '',
            getCardNote(card) || '',
            getAttr(card, LINK_ATTR) || '',
            getLinkCount(card)
        ];
        return fields.map(value => String(value).replace(/[|\\]/g, '\\$&')).join('|');
    }

    function updateBadgeForLane(card, laneKey, suppressRefresh) {
        if (preferences && !renderingTaskView) { taskPresentation?.refresh(); return false; } // NEW: badge calculations belong to the reversible projection.
        const oldBadge = getAttr(card, 'badge') || '';
        const oldHtml = getAttr(card, 'badges_html') || '';
        const board = findBoardAncestor(card);
        const badgeContext = board ? getBoardBadgeContext(board) : { viewMode: 'FULL' };
        const signature = buildCardBadgeInputSignature(card, laneKey, badgeContext);
        if (taskBadgeSignatures.get(card)?.signature === signature && taskBadgeSignatures.get(card)?.value === card.value) { bumpTaskReflowTestCounter('labelWriteSkip'); return false; } // CHANGE: read only the runtime cache, never legacy cell properties.

        const badges = computeBadgesFor(card, laneKey, badgeContext);
        const newBadge = badges.primaryText || '';
        const newHtml = badges.html || '';

        if (oldBadge === newBadge && oldHtml === newHtml) {
            taskBadgeSignatures.set(card,{signature,value:card.value}); // CHANGE: cache state stays separate from serialized model data.
            refreshCardLabel(card, suppressRefresh);
            return false;
        }

        setBadge(card, newBadge, true);
        setAttrNoUndo(card, 'badges_html', newHtml, true);
        taskBadgeSignatures.set(card,{signature,value:card.value}); // CHANGE: cache state stays separate from serialized model data.
        refreshCardLabel(card, suppressRefresh);
        return true;
    }




    // Delete old / unlink tasks
    function removeTasksLinkedOnlyTo(targetGroupId, opts) {
        if (!targetGroupId) return [];

        const grp = model.getCell(targetGroupId);
        if (!grp) return [];

        const linkedCells = getLinkedCellsOf(grp) || [];
        if (!linkedCells.length) return [];

        const affectedBoards = new Map();
        const groupLinkSet = getLinkSet(grp);
        const preserveCardIds = opts && opts.preserveCardIds instanceof Set ? opts.preserveCardIds : new Set();
        const insideUpdate = !!(opts && opts.insideUpdate);

        if (!insideUpdate) model.beginUpdate();
        try {
            for (const c of linkedCells) {
                if (!isKanbanCard(c)) continue;

                const linkSet = getLinkSet(c);
                if (!linkSet || !linkSet.has(targetGroupId)) continue;

                const board = findBoardAncestor(c);
                if (board) affectedBoards.set(board.id, board);

                if (preserveCardIds.has(String(c.id || (c.getId && c.getId()) || ''))) {
                    if (!opts?.retainedMatchedCardIds?.has(String(c.id))) markGeneratedTaskCardMissing(c, affectedBoards); // CHANGE: completed matched tasks are preserved, not marked missing.
                    continue;
                }

                if (linkSet.size === 1) {
                    groupLinkSet.delete(c.id);
                    model.remove(c);
                } else {
                    linkSet.delete(targetGroupId);
                    setLinkSet(c, linkSet);

                    groupLinkSet.delete(c.id);
                }
            }

            setLinkSet(grp, groupLinkSet);

        } finally {
            if (!insideUpdate) model.endUpdate();
        }

        const boards = Array.from(affectedBoards.values());

        const shouldReflow = !opts || opts.reflow !== false;
        if (shouldReflow) {
            boards.forEach(board => scanAndReflowBoard(board, opts && opts.insideUpdate ? { insideUpdate: true } : undefined));
        }

        return boards;
    }



    // -------------------- Task creation and card commands --------------------
    /** Keep generated siblings in Full order before ADD. Only move new cards, never manual siblings. */ // NEW
    function orderGeneratedBatch(byLane) { // NEW
        for (const [lane, cards] of byLane) { // NEW
            if (cards.length < 2) continue; // NEW
            const sorted = orderedLaneCards(cards, getAttr(lane, 'lane_key'), { viewMode: 'FULL' }); // NEW
            const start = model.getChildCount(lane) - cards.length; // NEW: createCard appends each new vertex.
            sorted.forEach((card, index) => { // NEW
                if (model.getChildAt(lane, start + index) !== card) model.add(lane, card, start + index); // NEW
            }); // NEW
        } // NEW
    } // NEW

    function createTasks(tasks, targetGroupId, opts) {
        const context = graph.__trellisEditContext || window.TrellisEditContext?.install(ui); // NEW
        if (context && context.current()?.kind !== 'generated-content') return context.run('generated-content', { // NEW
          id: 'generated-tasks:' + targetGroupId, // NEW
          title: 'Generate tasks', // NEW
          includeAncestors: false, // CHANGE: actual task boards own reflow; unrelated garden siblings are not dependencies.
          cells: () => taskAutomationCells(targetGroupId), // NEW
          retry: () => window.USL.scheduler.retryGeneratedTasks(model.getCell(targetGroupId)), // NEW
          deferredValue: [] // NEW
        }, () => createTasks(tasks, targetGroupId, opts)); // NEW
        if (!Array.isArray(tasks) || tasks.length === 0) return [];

        const reflow = !opts || opts.reflow !== false;
        const assignmentIdsByTaskKey = opts && opts.assignmentIdsByTaskKey;
        const instructionOverridesByTaskKey = opts && opts.instructionOverridesByTaskKey; // CHANGE
        const planningByTaskKey = opts && opts.planningByTaskKey; // NEW
        const attributionByTaskKey = opts && opts.attributionByTaskKey; // NEW
        const insideUpdate = !!(opts && opts.insideUpdate);
        const focusCreated = !opts || opts.focusCreated !== false; // NEW: scheduler saves can create cards without stealing graph focus

        let gardenModule = null;
        const grp = model.getCell(targetGroupId);
        if (grp) {
            const gm = findGardenModuleAncestor(grp);
            if (gm) gardenModule = gm;
        }

        const out = [];

        if (!insideUpdate) model.beginUpdate();
        try {
            const { board, lanes } = boardLayoutService.ensureBoardTemplateIn(gardenModule, { insideUpdate: true, createMainBoard: true });
            if (!board) return out;

            const byLane = new Map(); // NEW
            for (const t of tasks) {
                const laneKey = decideUpcomingLaneKey(t.startISO);
                const parentLane = lanes[laneKey] || lanes['TODO_STAGED'];

                const card = createCard(parentLane, {
                    title: t.title,
                    notes: t.notes,
                    startISO: t.startISO,
                    endISO: t.endISO
                }, /*suppressRefresh*/ true);

                if (t.method) setAttrNoUndo(card, 'method', t.method);
                if (t.plant_name) setAttrNoUndo(card, 'plant_name', t.plant_name);
                if (t.variety_name) setAttrNoUndo(card, 'variety_name', t.variety_name);
                const schedulerAttrs = buildSchedulerTaskMetadataAttributes(t);
                Object.keys(schedulerAttrs).forEach(function (key) { setAttrNoUndo(card, key, schedulerAttrs[key]); });
                if (typeof t.instructions === 'string') setAttrNoUndo(card, 'task_instructions', t.instructions); // CHANGE
                if (t.instructionProvenance) setAttrNoUndo(card, 'task_instruction_provenance_json', JSON.stringify(t.instructionProvenance)); // CHANGE
                const schedulerTaskKey = String(schedulerAttrs.scheduler_task_key || '');
                setAttrNoUndo(card, 'task_planning_override_json', '{}', true); // NEW
                if (Array.isArray(t.equipmentIds)) setAttrNoUndo(card, 'task_equipment_ids', JSON.stringify(t.equipmentIds), true); // NEW
                for (const [key, value] of Object.entries(planningByTaskKey?.get(schedulerTaskKey) || {})) setAttrNoUndo(card, key, value, true); // NEW
                if (attributionByTaskKey?.has(schedulerTaskKey)) context?.recreated.add(card); // NEW: an older logical task with unknown creation time must keep that time unknown.
                for (const [key, value] of Object.entries(attributionByTaskKey?.get(schedulerTaskKey) || {})) setAttrNoUndo(card, key, value); // NEW: recreation retains an unambiguous logical task's original creator.
                if (instructionOverridesByTaskKey && instructionOverridesByTaskKey.has(schedulerTaskKey)) setAttrNoUndo(card, TASK_INSTRUCTION_OVERRIDE_ATTR, instructionOverridesByTaskKey.get(schedulerTaskKey)); // CHANGE
                const preservedAssignees = schedulerTaskKey && assignmentIdsByTaskKey && assignmentIdsByTaskKey.get ? assignmentIdsByTaskKey.get(schedulerTaskKey) : null;
                if (preservedAssignees) {
                    const { roleIds, teamIds } = preservedAssignees;
                    if (roleIds?.length) setAttrNoUndo(card, TASK_ASSIGNEE_ROLE_IDS_ATTR, serializeTaskAssigneeRoleIds(roleIds), true);
                    if (teamIds?.length) setAttrNoUndo(card, TASK_ASSIGNEE_TEAM_IDS_ATTR, serializeTaskAssigneeRoleIds(teamIds), true);
                }

                if (grp) linkNewTask(grp, card); // CHANGE
                refreshSelectedToolEstimate(card); // NEW: restored choices use the current saved task context.
                updateBadgeForLane(card, getAttr(parentLane, 'lane_key'));

                if (!byLane.has(parentLane)) byLane.set(parentLane, []); // NEW
                byLane.get(parentLane).push(card); // NEW
                out.push({ cellId: card.id, title: t.title });
            }

            orderGeneratedBatch(byLane); // NEW
            // Run scan only on the affected board inside the same transaction
            if (board && reflow) {
                scanAndReflowBoard(board, { insideUpdate: true });
            }

        } finally {
            if (!insideUpdate) model.endUpdate();
        }

        if (focusCreated && out.length) { // CHANGE: preserve existing manual-create focus unless callers explicitly suppress it
            const last = out // CHANGE: never select a newly collapsed or paged-out repeat occurrence
                .slice()
                .reverse()
                .map(entry => model.getCell(entry.cellId))
                .find(cell => cell && isRenderableKanbanCard(cell) && (!model.isVisible || model.isVisible(cell)));
            if (last) {
                graph.setSelectionCell(last);
                graph.scrollCellToVisible(last, true);
            }
        }

        return out;
    }


    function createCard(parentLane, { title, notes, startISO, endISO }, suppressRefresh) {
        const card = createVertex('', 0, 0, 160, DEFAULT_TASK_CARD_HEIGHT, CARD_STYLE);
        model.add(parentLane, card, model.getChildCount(parentLane));
        setAttrNoUndo(card, 'kanban_card', '1', /*suppressRefresh*/ !!suppressRefresh);
        setAttrNoUndo(card, 'title', title || 'Task', !!suppressRefresh);
        if (notes) setAttrNoUndo(card, 'notes', notes, !!suppressRefresh);
        const dateAttributes = buildInitialCardDateAttributes(startISO, endISO);
        if (dateAttributes) {
            Object.entries(dateAttributes).forEach(([key, value]) => {
                setAttrNoUndo(card, key, value, !!suppressRefresh);
            });
        } else { // NEW: retain legacy tolerance for incomplete externally supplied tasks
            if (startISO) setAttrNoUndo(card, 'start', startISO, !!suppressRefresh);
            if (endISO) setAttrNoUndo(card, 'end', endISO, !!suppressRefresh);
        }
        const laneStatus = getAttr(parentLane, 'status') || parentLane.value || '';
        setAttrNoUndo(card, 'status', laneStatus, !!suppressRefresh);
        setAttrNoUndo(card, TASK_WORKFLOW_STATE_ATTR, 'STAGED', !!suppressRefresh);
        setAttrNoUndo(card, 'badge', '', !!suppressRefresh);
        setAttrNoUndo(card, 'badges_html', '', !!suppressRefresh);
        refreshCardLabel(card, !!suppressRefresh);
        return card;
    }




    // -------------------- Linking and scheduler sync commands --------------------
    function getLinkSet(cell) {
        const raw = getAttr(cell, LINK_ATTR);
        if (!raw) return new Set();
        return new Set(String(raw).split(',').map(s => s.trim()).filter(Boolean));
    }
    function setLinkSet(cell, set) {
        if (setDerivedCardAttribute(cell, LINK_ATTR, Array.from(set).join(','))) graph.refresh(cell); // CHANGE: relationship edits join their authorized command's native Undo transaction.
        if (getAttr(cell, 'kanban_card') === '1') refreshCardLabel(cell);                  // refresh only for cards
    }
    /** Initialize the new card with its other creation fields. Only the existing source needs a separate undoable link edit. */ // CHANGE
    function linkNewTask(group, card) { // CHANGE
        const links = getLinkSet(group); // NEW
        links.add(card.id); setLinkSet(group, links); // NEW
        setAttrNoUndo(card, LINK_ATTR, group.id, true); // NEW
        refreshCardLabel(card); // NEW
    } // CHANGE
    function getLinkedCellsOf(cell) {
        const out = [];
        getLinkSet(cell).forEach(id => {
            const c = model.getCell(id);
            if (c && model.isVertex(c)) out.push(c);
        });
        return out;
    }

    function rememberBoardForTaskSync(affectedBoards, card) {
        const board = findBoardAncestor(card);
        if (board) affectedBoards.set(board.id, board);
    }

    function historyCellIds(cells) {
        return (cells || []).map(cell => cell && (cell.id || (cell.getId && cell.getId()))).filter(Boolean).map(String);
    }

    function runTrellisHistoryTransaction(metadata, operation) {
        const history = typeof window !== "undefined" && window.Trellis && window.Trellis.history;
        if (history && typeof history.run === "function" && !isTrellisHistoryRestoring()) {
            return history.run(metadata, operation);
        }
        return operation();
    }

    function isTrellisHistoryRestoring() {
        const history = typeof window !== "undefined" && window.Trellis && window.Trellis.history;
        return !!(history && typeof history.isRestoring === "function" && history.isRestoring());
    }

    function buildDifferentialTaskSyncRecords(targetGroupId) {
        const grp = targetGroupId ? model.getCell(targetGroupId) : null;
        if (!grp) return null;
        const records = getLinkedCellsOf(grp)
            .filter(cell => isKanbanCard(cell))
            .filter(card => getLinkSet(card).has(targetGroupId))
            .map(card => ({ card, source: card.value, schedulerTaskKey: getSchedulerTaskKey(card.value), laneKey: laneKeyOfCard(card) }));
        return { group: grp, records };
    }

    /** A source, its linked tasks, and affected boards form one conservative dependency group. */ // NEW
    function taskAutomationCells(targetGroupId) { // NEW
        const source = buildDifferentialTaskSyncRecords(targetGroupId);
        const group = source?.group || model.getCell(targetGroupId), records = source?.records || []; // CHANGE: bed-first creation must also protect its existing destination board.
        if (!group) return []; // CHANGE
        const garden = findGardenModuleAncestor(group); // CHANGE
        return [group, ...records.map(record => record.card), ...new Set([...records.map(record => findBoardAncestor(record.card)), ...(garden ? [findBoardsIn(boardContainerForGarden(garden)).main].filter(Boolean) : [])].filter(Boolean))]; // CHANGE
    }

    /** Preserve facts only across unique stable occurrence identities; ambiguous replacements are new objects. */ // NEW
    function replacementTaskAttribution(records, tasks) { // NEW
        const result = new Map(), actor = window.Trellis?.users?.getCurrentUser?.();
        for (const task of tasks) {
            const key = String(task.scheduler_task_key || task.schedulerTaskKey || '');
            const matches = records.filter(record => record.schedulerTaskKey === key);
            if (!key || matches.length !== 1 || tasks.filter(item => String(item.scheduler_task_key || item.schedulerTaskKey || '') === key).length !== 1) continue;
            const source = matches[0].source, attrs = {};
            for (const name of ['createdAt', 'createdByUserId', 'lastEditedAt', 'lastEditedByUserId']) { const value = readAttributeValue(source, name); if (value) attrs[name] = value; }
            if (generatedTaskAttributesDiffer(source, task)) { attrs.lastEditedAt = String(Date.now()); if (actor) attrs.lastEditedByUserId = actor.id; }
            result.set(key, attrs);
        }
        return result;
    }

    function replaceTasksPreservingAssignments(targetGroupId, tasks, opts) {
        const context = graph.__trellisEditContext || window.TrellisEditContext?.install(ui); // NEW
        if (context && context.current()?.kind !== 'generated-content') return context.run('generated-content', { // NEW
          id: 'generated-tasks:' + targetGroupId, // NEW
          title: 'Replace generated tasks', // NEW
          includeAncestors: false, // CHANGE: actual task boards own reflow; unrelated garden siblings are not dependencies.
          cells: () => taskAutomationCells(targetGroupId), // NEW
          retry: () => window.USL.scheduler.retryGeneratedTasks(model.getCell(targetGroupId)), // NEW
          deferredValue: [] // NEW
        }, () => replaceTasksPreservingAssignments(targetGroupId, tasks, opts)); // NEW
        const normalizedTasks = Array.isArray(tasks) ? tasks : [];
        const options = opts || {};
        const operation = function () {
            const source = buildDifferentialTaskSyncRecords(targetGroupId);
            const diff = source && planDifferentialTaskSync(source.records, normalizedTasks); // NEW
            if (diff && !diff.legacyReplace && !diff.creates.length && !diff.updates.length && !diff.removes.length && !diff.missing.length) return source.records.map(record => ({ cellId: record.card.id, title: getAttr(record.card, 'title') })); // NEW: no-op regeneration must not recreate objects or advance attribution.
            const attributionByTaskKey = replacementTaskAttribution(source?.records || [], normalizedTasks); // NEW
            const preservation = planTaskAssignmentReplacement(source && source.records, normalizedTasks);
            const assignmentIdsByTaskKey = new Map(preservation.preserved.map(entry => [entry.key, entry]));
            const instructionOverridesByTaskKey = new Map(preservation.preserved.filter(entry => entry.instructionOverride != null).map(entry => [entry.key, entry.instructionOverride])); // CHANGE
            const planningByTaskKey = new Map(preservation.preserved.map(entry => [entry.key, entry.planningAttributes])); // NEW
            const preserveCardIds = new Set(preservation.retainMissing.map(record => String(record.card && (record.card.id || (record.card.getId && record.card.getId())) || '')));
            const retainedMatchedCardIds = new Set(preservation.retainMissing.filter(record => isCompletedPlanningTask(record.source || record.card?.value) && normalizedTasks.filter(task => String(task.scheduler_task_key || task.schedulerTaskKey || '') === getSchedulerTaskKey(record.source || record.card?.value)).length === 1).map(record => String(record.card.id))); // NEW
            removeTasksLinkedOnlyTo(targetGroupId, { reflow: !normalizedTasks.length, preserveCardIds, retainedMatchedCardIds, insideUpdate: !!options.insideUpdate }); // CHANGE
            const retainedKeys = new Set(preservation.retainMissing.map(record => getSchedulerTaskKey(record.source || record.card?.value || record))); // NEW
            const recreations = normalizedTasks.filter(task => !retainedKeys.has(String(task.scheduler_task_key || task.schedulerTaskKey || ''))); // NEW
            return recreations.length ? createTasks(recreations, targetGroupId, { reflow: true, assignmentIdsByTaskKey, instructionOverridesByTaskKey, planningByTaskKey, attributionByTaskKey, insideUpdate: !!options.insideUpdate, focusCreated: options.focusCreated !== false }) : []; // CHANGE
        };
        if (options.insideUpdate) return operation();
        return runTrellisHistoryTransaction({ category: "Tasks", action: "replace", origin: "Garden_Task_Manager", title: "Replace linked tasks", affectedCellIds: [targetGroupId].filter(Boolean) }, operation);
    }

    function applyGeneratedTaskAttributesToCard(card, task, lanes) {
        const attributes = buildGeneratedTaskSyncAttributesForExisting(card.value, task);
        model.setValue(card, cloneCardValueWithAttributes(card, attributes));
        refreshSelectedToolEstimate(card); // NEW
        if (!isSchedulerDateLocked(card.value)) putInLane(card, lanes, decideUpcomingLaneKey(task.startISO), true);
        refreshCardLabel(card, true);
    }

    function removeOrUnlinkGeneratedTaskCard(targetGroupId, card, affectedBoards) {
        const grp = targetGroupId ? model.getCell(targetGroupId) : null;
        if (!grp) return;
        rememberBoardForTaskSync(affectedBoards, card);
        const cardLinks = getLinkSet(card);
        const groupLinks = getLinkSet(grp);
        groupLinks.delete(card.id);
        setLinkSet(grp, groupLinks);
        if (cardLinks.size <= 1) {
            model.remove(card);
            return;
        }
        cardLinks.delete(targetGroupId);
        setLinkSet(card, cardLinks);
    }

    function markGeneratedTaskCardMissing(card, affectedBoards) {
        rememberBoardForTaskSync(affectedBoards, card);
        model.setValue(card, cloneCardValueWithAttributes(card, { [TASK_SCHEDULER_MISSING_ATTR]: '1' }));
        refreshCardLabel(card, true);
    }

    function applyDifferentialTaskSync(opts) {
        opts = opts || {};
        const context = graph.__trellisEditContext || window.TrellisEditContext?.install(ui); // NEW
        if (context && context.current()?.kind !== 'generated-content') return context.run('generated-content', { // NEW
          id: 'generated-tasks:' + opts.targetGroupId, // NEW
          title: 'Synchronize generated tasks', // NEW
          includeAncestors: false, // CHANGE: actual task boards own reflow; unrelated garden siblings are not dependencies.
          cells: () => taskAutomationCells(opts.targetGroupId), // NEW
          retry: () => window.USL.scheduler.retryGeneratedTasks(model.getCell(opts.targetGroupId)), // NEW
          deferredValue: [] // NEW
        }, () => applyDifferentialTaskSync(opts)); // NEW
        const targetGroupId = opts.targetGroupId;
        const tasks = Array.isArray(opts.tasks) ? opts.tasks : []; // CHANGE: the sync command owns its input guard and does not depend on an undefined global normalizer
        const insideUpdate = !!opts.insideUpdate;
        const focusCreated = opts.focusCreated !== false; // NEW: sync callers choose whether generated creations should steal focus
        const syncSource = buildDifferentialTaskSyncRecords(targetGroupId);
        if (!syncSource) return [];
        const plan = planDifferentialTaskSync(syncSource.records, tasks);
        if (plan.legacyReplace) {
            return replaceTasksPreservingAssignments(targetGroupId, tasks, { insideUpdate, focusCreated });
        }
        if (!plan.updates.length && !plan.removes.length && !plan.missing.length) {
            if (plan.creates.length) createTasks(plan.creates.map(item => item.task), targetGroupId, { reflow: true, insideUpdate, focusCreated });
            return plan;
        }

        const affectedBoards = new Map();
        const gardenModule = findGardenModuleAncestor(syncSource.group);
        if (!insideUpdate) model.beginUpdate();
        try {
            const template = boardLayoutService.ensureBoardTemplateIn(gardenModule, { insideUpdate: true, createMainBoard: true });
            if (!template || !template.board) return plan;
            plan.updates.forEach(item => {
                rememberBoardForTaskSync(affectedBoards, item.record.card);
                applyGeneratedTaskAttributesToCard(item.record.card, item.task, template.lanes);
                rememberBoardForTaskSync(affectedBoards, item.record.card);
            });
            plan.removes.forEach(item => {
                removeOrUnlinkGeneratedTaskCard(targetGroupId, item.record.card, affectedBoards);
            });
            plan.missing.forEach(item => {
                markGeneratedTaskCardMissing(item.record.card, affectedBoards);
            });
        } finally {
            if (!insideUpdate) model.endUpdate();
        }

        if (plan.creates.length) createTasks(plan.creates.map(item => item.task), targetGroupId, { reflow: true, insideUpdate, focusCreated });
        affectedBoards.forEach(board => scanAndReflowBoard(board, { skipPurge: true, insideUpdate }));
        return plan;
    }


    // -------------------- Board reflow orchestration --------------------

    function findBoardAncestor(cell) {
        let cur = cell;
        while (cur) {
            const key = getAttr(cur, 'board_key');
            if (key === BOARD_KEY || key === LEGACY_KANBAN_BOARD_KEY) return cur;
            cur = model.getParent(cur);
        }
        return null;
    }

    function markDirtyLane(dirtyLanes, lane) {
        if (!dirtyLanes || !lane) return;
        const laneKey = getAttr(lane, 'lane_key');
        if (!laneKey) return;
        dirtyLanes.set(lane.id, { lane, laneKey });
    }

    function markDirtyCardLane(dirtyLanes, card) {
        if (!card) return;
        markDirtyLane(dirtyLanes, model.getParent(card));
    }

    function snapshotLaneCards(lane) {
        const out = [];
        if (!lane) return out;

        const n = model.getChildCount(lane);
        for (let i = 0; i < n; i++) {
            const c = model.getChildAt(lane, i);
            if (model.isVertex(c) && isKanbanCard(c)) {
                out.push(c);
            }
        }

        return out;
    }

    function snapshotBoardCardsByLane(lanes) {
        const snapshots = [];

        for (const laneDef of LANES) {
            const laneKey = laneDef.key;
            const lane = lanes[laneKey];
            if (!lane) continue;

            snapshots.push({
                lane,
                laneKey,
                cards: snapshotLaneCards(lane)
            });
        }

        return snapshots;
    }

    function getBoardRepeatRecords(board) { // NEW: collect current lanes only after all automatic moves finish
        const records = [];
        const lanes = boardLanes(board);

        snapshotBoardCardsByLane(lanes).forEach(snapshot => {
            snapshot.cards.forEach(card => {
                records.push({
                    id: card.id,
                    card,
                    laneKey: snapshot.laneKey,
                    boardId: String(board.id), // NEW: repeat connectors never merge occurrences across boards
                    workflowState: getEffectiveWorkflowState(card.value, snapshot.laneKey), // NEW
                    seriesKey: buildRepeatSeriesKey(card.value),
                    startISO: getAttr(card, 'start'),
                    endISO: getAttr(card, 'end'),
                    yearHidden: isYearHiddenCard(card),
                    expanded: getAttr(card, REPEAT_EXPANDED_ATTR) === '1'
                });
            });
        });

        return records;
    }

    function setDerivedCardAttribute(card, key, value) { // NEW: derived attributes do not create separate undo steps
        const current = getAttr(card, key);
        const next = value == null || value === '' ? null : String(value);
        if ((current == null ? null : String(current)) === next) { bumpTaskReflowTestCounter('derivedSkip'); return false; } // CHANGE
        bumpTaskReflowTestCounter('derivedWrite'); // NEW
        if (preferences && !renderingTaskView) model.setValue(card, cloneCardValueWithAttributes(card, { [key]: next })); else setAttrNoUndo(card,key,next,true); // CHANGE
        return true;
    }

    function applyScheduleCardVisualStyle(card, laneKey, overflow) {
        if (!card || !isWeekDayLane(laneKey)) return false;
        let nextStyle = card.getStyle ? card.getStyle() : card.style || '';
        const before = nextStyle;
        if (isScheduleBreakCard(card)) {
            nextStyle = setStyleKey(nextStyle, 'fillColor', '#F3F4F6');
            nextStyle = setStyleKey(nextStyle, 'strokeColor', overflow ? '#B91C1C' : '#6B7280');
        } else {
            const state = getEffectiveWorkflowState(card.value, laneKey);
            nextStyle = setStyleKey(nextStyle, 'fillColor', WORKFLOW_CARD_FILL[state] || WORKFLOW_CARD_FILL.TODO);
            nextStyle = setStyleKey(nextStyle, 'strokeColor', overflow ? '#B91C1C' : '#000000');
        }
        if (nextStyle === before) return false;
        card.setStyle(nextStyle);
        return true;
    }

    function applyStagedCardVisualStyle(card, laneKey) { // NEW: moving back to staged clears week workflow colors
        if (!card || String(laneKey || '') !== 'TODO_STAGED' || isScheduleBreakCard(card)) return false;
        let nextStyle = card.getStyle ? card.getStyle() : card.style || '';
        const before = nextStyle;
        nextStyle = setStyleKey(nextStyle, 'fillColor', 'swimlane');
        nextStyle = removeStyleKeyIfValue(nextStyle, 'strokeColor', ['#000000', '#B91C1C']);
        if (nextStyle === before) return false;
        card.setStyle(nextStyle);
        return true;
    }

    function syncScheduleLanePhysicalOrder(lane, records) {
        let changed = false;
        (records || []).forEach((record, index) => {
            if (!record || !record.cell) return;
            if (model.getChildAt(lane, index) === record.cell) return;
            model.add(lane, record.cell, index);
            changed = true;
        });
        return changed;
    }

    function persistScheduleLaneOrder(records, visibleDay) {
        let changed = false;
        (records || []).forEach((record, index) => {
            if (!record || !record.cell) return;
            changed = setDerivedCardAttribute(record.cell, TASK_SCHEDULE_ORDER_ATTR, index) || changed;
            changed = setDerivedCardAttribute(record.cell, TASK_SCHEDULE_ORDER_DAY_ATTR, visibleDay) || changed;
        });
        return changed;
    }

    function applyScheduleCardGeometry(board, lane, card, item, plan) { // CHANGE: use the same canonical lane width as board layout
        const currentGeo = model.getGeometry(card);
        const laneWidth = getWeekDayLaneWidth(board, getAttr(lane, 'lane_key')); // CHANGE: avoid stale pre-layout lane geometry
        const nextWidth = Math.max(SCHEDULE_MIN_CARD_HEIGHT, laneWidth - (SCHEDULE_CARD_HORIZONTAL_INSET * 2));
        const nextGeo = currentGeo && currentGeo.clone ? currentGeo.clone() : new mxGeometry(SCHEDULE_CARD_HORIZONTAL_INSET, 0, nextWidth, SCHEDULE_MIN_CARD_HEIGHT);
        nextGeo.x = SCHEDULE_CARD_HORIZONTAL_INSET;
        nextGeo.width = nextWidth;
        if (item && plan) { // NEW: closed lanes retain vertical geometry while still matching lane width
            nextGeo.y = schedulePolicy.scheduleMinuteOffsetToPx(item.startMinute - plan.startMinute);
            nextGeo.height = item.height;
        }
        if (geometryMatchesRounded(currentGeo, nextGeo)) return false;
        model.setGeometry(card, nextGeo);
        return true;
    }

    function applySchedulePlanToDayLane(board, lane, laneKey, opts) {
        if (!board || !lane || !isWeekDayLane(laneKey)) return false;
        bumpTaskReflowTestCounter('schedulePack');
        const dayIndex = getWeekDayIndexForLaneKey(laneKey);
        const dayWindow = getBoardWeekWorkHours(board)[dayIndex];
        const visibleDay = getVisibleDateForWeekLane(board, laneKey);
        const records = getLaneScheduleRecords(board, lane, laneKey);
        const plan = buildStackSchedulePlan(records, dayWindow);
        let changed = syncScheduleLanePhysicalOrder(lane, records);
        if (!renderingTaskView) changed = persistScheduleLaneOrder(records, visibleDay) || changed; // CHANGE
        if (plan.closed) {
            records.forEach(record => {
                changed = applyScheduleCardGeometry(board, lane, record.cell, null, null) || changed; // CHANGE: closed day cards still follow lane-owned horizontal geometry
                const startChanged = setDerivedCardAttribute(record.cell, TASK_SCHEDULE_START_MINUTE_ATTR, null);
                const durationChanged = setDerivedCardAttribute(record.cell, TASK_SCHEDULE_DURATION_MINUTES_ATTR, null);
                const scheduleChanged = startChanged || durationChanged;
                if (scheduleChanged) refreshCardLabel(record.cell, true);
                changed = scheduleChanged || changed;
            });
            clearScheduleLaneOrderDirty(lane);
            return changed;
        }
        plan.items.forEach((item, index) => {
            const record = records[index];
            if (!record || !record.cell) return;
            const startChanged = setDerivedCardAttribute(record.cell, TASK_SCHEDULE_START_MINUTE_ATTR, item.startMinute);
            const durationChanged = setDerivedCardAttribute(record.cell, TASK_SCHEDULE_DURATION_MINUTES_ATTR, item.durationMinutes);
            const scheduleChanged = startChanged || durationChanged;
            if (scheduleChanged) refreshCardLabel(record.cell, true);
            changed = scheduleChanged || changed;
            changed = applyScheduleCardGeometry(board, lane, record.cell, item, plan) || changed;
            changed = applyScheduleCardVisualStyle(record.cell, laneKey, item.overflow) || changed;
        });
        clearScheduleLaneOrderDirty(lane);
        if (changed && (!opts || opts.refresh !== false)) graph.refresh(lane);
        return changed;
    }

    function enforceRepeatHiddenVisibility(card) {
        if (!isRepeatHiddenCard(card)) return false;
        const cur = model.isVisible ? model.isVisible(card) : true;
        if (cur === false) return false;
        model.setVisible(card, false);
        graph.refresh(card);
        return true;
    }

    function rebuildRepeatVisibility(board, dirtyLanes) { // NEW: apply one pure visibility plan per board scan
        const records = getBoardRepeatRecords(board);
        const plan = planRepeatSeriesVisibility(records);
        const cardsById = new Map(records.map(record => [String(record.id || ''), record.card]));
        let changed = false;

        plan.forEach(item => {
            if (!item) return;
            const card = cardsById.get(String(item.id || ''));
            if (!card) return;

            const hiddenChanged = setDerivedCardAttribute(
                card,
                REPEAT_HIDDEN_ATTR,
                item.repeatHidden ? '1' : null
            );
            const badgeChanged = setDerivedCardAttribute(card, REPEAT_BADGE_ATTR, item.repeatBadge || null);
            const visibilityChanged = item.repeatHidden ? enforceRepeatHiddenVisibility(card) : false;

            if (badgeChanged) refreshCardLabel(card, true);
            if (hiddenChanged || badgeChanged || visibilityChanged) {
                markDirtyCardLane(dirtyLanes, card);
                changed = true;
            }
        });

        return changed;
    }

    function boardLanes(board) { return lanesMap(board); }

    function normalizeTaskCardHeight(value, fallback) { // NEW: shared guard for persisted full-view heights and restored geometry
        const numeric = Number(value);
        const fallbackNumeric = Number(fallback);
        const base = Number.isFinite(numeric) ? numeric : (Number.isFinite(fallbackNumeric) ? fallbackNumeric : DEFAULT_TASK_CARD_HEIGHT);
        return Math.max(SCHEDULE_MIN_CARD_HEIGHT, Math.round(base));
    }

    function getPersistedFullCardHeight(card) {
        const raw = getAttr(card, TASK_FULL_CARD_HEIGHT_ATTR);
        return raw == null || raw === '' ? null : Math.max(DEFAULT_TASK_CARD_HEIGHT,normalizeTaskCardHeight(raw,DEFAULT_TASK_CARD_HEIGHT));
    }

    function persistFullCardHeight(card, height) {
        if (!card || isScheduleBreakCard(card)) return false;
        const normalized = normalizeTaskCardHeight(height, DEFAULT_TASK_CARD_HEIGHT);
        const next = normalized === DEFAULT_TASK_CARD_HEIGHT ? null : String(normalized);
        const current = getAttr(card, TASK_FULL_CARD_HEIGHT_ATTR);
        if ((current == null ? null : String(current)) === next) return false;
        setAttrNoUndo(card, TASK_FULL_CARD_HEIGHT_ATTR, next, true);
        return true;
    }

    function persistFullCardHeightFromGeometry(card) {
        const geo = card && model.getGeometry ? model.getGeometry(card) : (card && card.getGeometry ? card.getGeometry() : null);
        return geo ? persistFullCardHeight(card, geo.height) : false;
    }

    function setCardGeometryHeight(card, height) {
        const geo = card && model.getGeometry ? model.getGeometry(card) : (card && card.getGeometry ? card.getGeometry() : null);
        if (!geo) return false;
        const nextHeight = normalizeTaskCardHeight(height, DEFAULT_TASK_CARD_HEIGHT);
        if (roundedGeometryValue(geo.height) === nextHeight) return false;
        const nextGeo = geo.clone ? geo.clone() : new mxGeometry(geo.x || 0, geo.y || 0, geo.width || 160, geo.height || nextHeight);
        nextGeo.height = nextHeight;
        model.setGeometry(card, nextGeo);
        return true;
    }

    function getWeekScheduleHeightForCard(card) {
        return schedulePolicy.scheduleMinutesToPx(resolveStackScheduleDuration(scheduleRecord(card)));
    }

    function applyCardHeightForLaneTransition(card, sourceLaneKey, targetLaneKey) {
        if (preferences && !renderingTaskView) return false; // NEW: scheduling commands never persist the displayed card height.
        if (preferences) { if (!renderingTaskView || !card || !isKanbanCard(card) || isScheduleBreakCard(card)) return false; return setCardGeometryHeight(card,isWeekDayLane(targetLaneKey) ? getWeekScheduleHeightForCard(card) : getPersistedFullCardHeight(card) || DEFAULT_TASK_CARD_HEIGHT); } // CHANGE: derive displayed height without adopting a temporary clamp or schedule geometry.
        if (!card || !isKanbanCard(card) || isScheduleBreakCard(card)) return false;
        const hasSourceLane = !!sourceLaneKey;
        const sourceIsWeek = isWeekDayLane(sourceLaneKey);
        const targetIsWeek = isWeekDayLane(targetLaneKey);
        let changed = false;
        if (hasSourceLane && !sourceIsWeek) changed = persistFullCardHeightFromGeometry(card) || changed;
        if (targetIsWeek) {
            return (!sourceIsWeek ? setCardGeometryHeight(card, getWeekScheduleHeightForCard(card)) : false) || changed;
        }
        if (sourceIsWeek) {
            return setCardGeometryHeight(card, getPersistedFullCardHeight(card) || DEFAULT_TASK_CARD_HEIGHT) || changed;
        }
        return changed;
    }

    function putInLane(card, lanes, laneKey, suppressRefresh) {
        const lane = lanes[laneKey];
        if (!lane) return false;
        const sourceParent = model.getParent(card);
        const sourceLaneKey = sourceParent ? getAttr(sourceParent, 'lane_key') : null;
        const board = findBoardAncestor(lane); // NEW
        if (isSelectedBacklogLane(board, laneKey) && isUpcomingLane(sourceLaneKey)) { // NEW
            setDerivedCardAttribute(card, TASK_BACKLOG_SOURCE_LANE_ATTR, sourceLaneKey); // NEW: restore Full placement even after saving/reloading a projected board.
        } // NEW
        if (sourceParent === lane) {
            const heightChanged = applyCardHeightForLaneTransition(card, sourceLaneKey, laneKey);
            const styleChanged = applyStagedCardVisualStyle(card, laneKey);
            updateBadgeForLane(card, laneKey, suppressRefresh);
            return heightChanged || styleChanged;
        }
        applyCardHeightForLaneTransition(card, sourceLaneKey, laneKey);
        model.add(lane, card, model.getChildCount(lane));
        const status = getAttr(lane, 'status') || lane.value || '';
        setAttrNoUndo(card, 'status', status, true);
        applyStagedCardVisualStyle(card, laneKey);
        updateBadgeForLane(card, laneKey, suppressRefresh);
        return true;
    }


    // 2) Guard reclassifyUpcoming so it never moves cards out of protected lanes  
    function reclassifyUpcoming(card, lanes) {
        const parent = model.getParent(card);
        const curKey = parent ? getAttr(parent, 'lane_key') : null;
        if (curKey && PROTECTED_WORK_LANES.has(curKey)) {
            updateBadgeForLane(card, curKey, true);
            return false;
        }
        const startISO = getAttr(card, 'start');
        const laneKey = decideUpcomingLaneKey(startISO);
        return putInLane(card, lanes, laneKey, true);
    }

    function reclassifyDone(card, lanes) {
        let comp = getAttr(card, 'completed') || getAttr(card, 'end');
        if (!comp) {
            comp = todayISO();
            setAttrNoUndo(card, 'completed', comp, true);
        }
        const age = daysSince(comp);
        const target = classifyDoneLane(age);
        return putInLane(card, lanes, target, true);
    }

    function enforceYearHiddenVisibility(card) {
        if (!isYearHiddenCard(card)) return false;
        const cur = model.isVisible ? model.isVisible(card) : true;
        if (cur === false) return false;
        model.setVisible(card, false);
        graph.refresh(card);                                                          // NEW (or graph.refresh(model.getParent(card)) )
        return true;
    }

    function ensureWorkflowState(card, laneKey) {
        const current = normalizeWorkflowState(getAttr(card, TASK_WORKFLOW_STATE_ATTR));
        if (current) return current;
        const derived = deriveWorkflowStateFromLaneKey(laneKey);
        setAttrNoUndo(card, TASK_WORKFLOW_STATE_ATTR, derived, true);
        return derived;
    }

    function clearCompletedForOpenState(card, state) {
        if (!isOpenWorkflowState(state) && state !== 'STAGED') return false;
        if (getAttr(card, 'completed') == null) return false;
        setAttrNoUndo(card, 'completed', null, true);
        return true;
    }

    function classifyFullViewLane(card, state, laneKey) {
        if (state === 'TODO' || state === 'DOING') return state;
        if (state === 'DONE') {
            let comp = getAttr(card, 'completed') || getAttr(card, TASK_ASSIGNED_DAY_ATTR) || getAttr(card, 'end');
            if (!comp) {
                comp = todayISO();
                setAttrNoUndo(card, 'completed', comp, true);
            }
            return classifyDoneLane(daysSince(comp));
        }
        const sourceLane = getAttr(card, TASK_BACKLOG_SOURCE_LANE_ATTR); // NEW
        if (sourceLane) { // NEW
            setDerivedCardAttribute(card, TASK_BACKLOG_SOURCE_LANE_ATTR, null); // NEW
            if (isUpcomingLane(sourceLane) && !isManualStagedSource(card.value)) return decideUpcomingLaneKey(getAttr(card, 'start')); // NEW
        } // NEW
        if (isPhysicallyOrManuallyStaged(card.value, laneKey)) return 'TODO_STAGED';
        return decideUpcomingLaneKey(getAttr(card, 'start'));
    }

    function classifyPlanningViewLane(card, state, mode, selectedDay, selectedWeekStart, laneKey) {
        const assignedDay = getAttr(card, TASK_ASSIGNED_DAY_ATTR);
        const completedDay = getAttr(card, 'completed') || assignedDay;
        if (state === 'STAGED') return 'TODO_STAGED';
        if (mode === 'WEEK') {
            if (state === 'DONE') return getWeekLaneKeyForDate(completedDay, selectedWeekStart) || 'DONE_WEEK';
            return getWeekLaneKeyForDate(assignedDay, selectedWeekStart) || state;
        }
        return state; // CHANGE: legacy DAY normalizes before this point
    }

    function classifyCardForBoardView(card, board, laneKey) {
        const state = ensureWorkflowState(card, laneKey);
        const mode = getBoardViewMode(board);
        if (state !== 'DONE') clearCompletedForOpenState(card, state);
        if (mode === 'FULL') return classifyFullViewLane(card, state, laneKey);
        if (state !== 'DONE' && isPendingSelectedBacklogCard(card, board) && // NEW
            !isTaskDateInWeek(getAttr(card, TASK_ASSIGNED_DAY_ATTR), getSelectedWeekStart(board))) return 'TODO_STAGED'; // NEW
        return classifyPlanningViewLane(card, state, mode, getSelectedDay(board), getSelectedWeekStart(board), laneKey);
    }


    // 3) Scan logic: skip auto-move for protected lanes; still refresh badges     
    function normalizeReflowLaneKeySet(opts) { // NEW: optional affected-lane filter for narrow badge/layout scopes
        const laneKeys = opts && opts.laneKeys;
        if (!Array.isArray(laneKeys) || laneKeys.length === 0) return null;
        return new Set(laneKeys.map(key => String(key || '')).filter(Boolean));
    }

    function classifyBoardCards(board, lanes, dirtyLanes) { // NEW: classification and derived repair pass without board geometry/layout work
        bumpTaskReflowTestCounter('classification');
        let boardDirty = false;
        const snapshots = snapshotBoardCardsByLane(lanes); // CHANGE: stable snapshot before mutation

        for (const snap of snapshots) {
            const sourceLaneKey = snap.laneKey;

            for (const c of snap.cards) {
                if (!c || !model.isVertex(c) || !isKanbanCard(c)) continue;

                const beforeParent = model.getParent(c);

                if (isYearHiddenCard(c)) {
                    if (enforceYearHiddenVisibility(c)) {
                        markDirtyLane(dirtyLanes, beforeParent);
                        boardDirty = true;
                    }
                    continue;
                }

                if (isScheduleBreakCard(c)) {
                    if (reconcileScheduleBreakOwnership(board, sourceLaneKey, c)) {
                        boardDirty = true;
                    }
                    markDirtyLane(dirtyLanes, beforeParent);
                    continue;
                }

                const targetLaneKey = classifyCardForBoardView(c, board, sourceLaneKey);
                if (putInLane(c, lanes, targetLaneKey, true)) {
                    markDirtyLane(dirtyLanes, beforeParent);
                    markDirtyCardLane(dirtyLanes, c);
                    boardDirty = true;
                    continue;
                }

                if (updateBadgeForLane(c, targetLaneKey, true)) {
                    markDirtyLane(dirtyLanes, beforeParent);
                    boardDirty = true;
                }
            }
        }

        if (rebuildRepeatVisibility(board, dirtyLanes)) {
            boardDirty = true;
        }

        return boardDirty;
    }

    function refreshBoardBadges(board, lanes, opts) { // NEW: badge-only pass that can be lane-scoped
        bumpTaskReflowTestCounter('badges');
        const laneKeyFilter = normalizeReflowLaneKeySet(opts);
        let changed = false;
        const snapshots = snapshotBoardCardsByLane(lanes);
        snapshots.forEach(snap => {
            if (laneKeyFilter && !laneKeyFilter.has(snap.laneKey)) return;
            snap.cards.forEach(card => {
                if (!card || !model.isVertex(card) || !isRenderableKanbanCard(card)) return;
                changed = updateBadgeForLane(card, snap.laneKey, true) || changed;
            });
        });
        return changed;
    }

    function renderBoardLanes(board, lanes, dirtyLanes, sortContext, opts) { // NEW: lane sorting, schedule packing, paging, and optional board geometry
        bumpTaskReflowTestCounter('lanes');
        const laneKeyFilter = normalizeReflowLaneKeySet(opts);
        const laneRenderOptions = Object.assign({}, opts || {}, sortContext || {}, { insideUpdate: true }); // NEW: preserve selected-period paging flags while keeping current sort context authoritative
        if (!opts || opts.applyLayout !== false) applyBoardViewLayout(board, lanes, opts?.deferRefresh); // CHANGE: keep synchronous height measurements before paging.
        for (const { lane, laneKey } of dirtyLanes.values()) {
            if (laneKeyFilter && !laneKeyFilter.has(laneKey)) continue;
            resortAndPageLane(lane, laneKey, laneRenderOptions);
        }

        // Clean paging for untouched lanes without depending on child iteration order.
        for (const laneDef of LANES) {
            const laneKey = laneDef.key;
            if (laneKeyFilter && !laneKeyFilter.has(laneKey)) continue;
            const lane = lanes[laneKey];
            if (!lane || dirtyLanes.has(lane.id)) continue;

            if (isWeekDayLane(laneKey)) {
                resortAndPageLane(lane, laneKey, laneRenderOptions);
                continue;
            }

            if (selectedPeriodStagedSortEnabled(laneKey, sortContext)) {
                resortAndPageLane(lane, laneKey, laneRenderOptions);
                continue;
            }

            const cards = getLaneCardsInOrder(lane);
            applyLanePaging(lane, laneKey, cards, { deferRefresh: opts?.deferRefresh }); // CHANGE
        }
        if (canonicalTaskView) { // NEW: size the canonical board to its complete Full arrangement.
            const geometry=model.getGeometry(board).clone(); geometry.height=Math.max(BOARD_GEOM.h,...Object.values(lanes).filter(lane => model.isVisible(lane)).map(lane => lane.geometry.y+lane.geometry.height+BOARD_BOTTOM_PADDING)); setCellGeometryNoUndo(board,geometry); // NEW
        } // NEW
        repairSelectionAfterAutomaticPaging(); // NEW: repair once after every lane has its final visibility
    }

    function reflowBoard(board, opts) { // NEW: scoped reflow orchestrator behind scanAndReflowBoard compatibility API
        if (!board) return;
        if (taskPresentation && !renderingTaskView) { // CHANGE
            if (!model.updateLevel && opts?.scope==='badges') { // NEW: repeated selection can reuse a complete rendered badge cache.
                const context=getBoardBadgeContext(board), cards=collectBoardCards(board); // NEW
                const current=cards.every(({card,laneKey}) => { const cached=taskBadgeSignatures.get(card); return cached?.value===card.value && cached.signature===buildCardBadgeInputSignature(card,laneKey,context); }); // NEW
                if (current) { bumpTaskReflowTestCounter('badges'); cards.forEach(() => bumpTaskReflowTestCounter('labelWriteSkip')); return; } // NEW
            } // NEW
            taskPresentation.refresh(); return; // CHANGE
        } // CHANGE
        const context = graph.__trellisEditContext || window.TrellisEditContext?.install(ui); // NEW
        if (!renderingTaskView && context && context.current()?.kind !== 'derived-presentation') return context.run('derived-presentation', { // NEW
          id: 'board-reflow:' + board.id, // NEW
          title: 'Task board layout', // NEW
          cells: () => [board], // NEW
          retry: () => reflowBoard(model.getCell(board.id), { // NEW
            skipPurge: true // NEW
          }) // NEW
        }, () => reflowBoard(board, opts)); // NEW

        bumpTaskReflowTestCounter('reflow'); // NEW
        const scopePlan = normalizeTaskReflowScopePlan(opts && opts.scope); // CHANGE
        if (renderingTaskView) ensureLanes(board, scopePlan.layout); // CHANGE
        ensureBoardPlanningDefaults(board);
        reconcileSelectedBacklog(board); // NEW: removed and transferred cells never become accidental new members.
        const lanes = boardLanes(board);
        const sortContext = getBoardSortContext(board);
        const insideUpdate = opts && opts.insideUpdate;
        const dirtyLanes = new Map();
        let boardDirty = false;

        if (!insideUpdate) model.beginUpdate();
        try {
            if (scopePlan.classification) boardDirty = classifyBoardCards(board, lanes, dirtyLanes) || boardDirty;
            if (scopePlan.layout) bumpTaskReflowTestCounter('layout');
            const batch = scopePlan.layout && scopePlan.lanes && opts?.applyLayout !== false; // NEW: standalone page and badge commands stay immediate.
            if (scopePlan.lanes) renderBoardLanes(board, lanes, dirtyLanes, sortContext, Object.assign({ applyLayout: scopePlan.layout }, opts, { deferRefresh: batch })); // CHANGE
            else if (scopePlan.layout) applyBoardViewLayout(board, lanes);
            if (scopePlan.badges) boardDirty = refreshBoardBadges(board, lanes, opts) || boardDirty;

            if (boardDirty || batch) { // CHANGE: flush within the journal so rendering failures still roll back.
                bumpTaskReflowTestCounter('boardRefresh'); // NEW
                graph.refresh(board);
            }
        } finally {
            if (!insideUpdate) model.endUpdate();
        }
    }

    function scanAndReflowBoard(board, opts) { // CHANGE: compatibility wrapper for existing command paths
        return reflowBoard(board, opts);
    }

    function scanAllBoards(opts) {
        bumpTaskReflowTestCounter('scan'); // NEW
        const insideUpdate = opts && opts.insideUpdate;

        const boards=[]; // CHANGE: actual boards may live in companion Task modules or directly on the canvas.
        (function visit(parent) { for (let index=0;index<model.getChildCount(parent);index++) { const cell=model.getChildAt(parent,index); if (!cell) continue; if (isBoardCell(cell)) boards.push(cell); visit(cell); } })(model.getRoot()); // CHANGE
        if (!insideUpdate) model.beginUpdate(); // CHANGE
        try { for (const board of boards) scanAndReflowBoard(board,{insideUpdate:true}); for (const cell of Object.values(model.cells || {})) if (isKanbanCard(cell) && !findBoardAncestor(cell)) refreshCardLabel(cell,true); } finally { if (!insideUpdate) model.endUpdate(); } // CHANGE: standalone tasks retain derived labels inside the same reversible boundary. // CHANGE
    } // CHANGE

    function initializeLanePagingFromModel() { // NEW: load-time cache reconstruction avoids trusting stale serialized visibility
        (function walk(cell) {
            if (!cell) return;
            if (isBoardCell(cell)) {
                const lanes = boardLanes(cell);
                if (Object.values(lanes).some(lane => /^Selected backlog \(/.test(getAttr(lane, 'label') || '') || // NEW
                    snapshotLaneCards(lane).some(card => getAttr(card, TASK_BACKLOG_SOURCE_LANE_ATTR)))) { // NEW
                    runKanbanViewNoUndo(function () { scanAndReflowBoard(cell, { scope: 'classification' }); }); // NEW: serialized layout caches never restore a previous session's backlog.
                    return; // NEW
                } // NEW
                Object.keys(lanes).forEach(laneKey => applyLanePaging(lanes[laneKey], laneKey, getLaneCardsInOrder(lanes[laneKey]), { skipSelectionRepair: true }));
                return;
            }
            for (let index = 0; index < model.getChildCount(cell); index++) walk(model.getChildAt(cell, index));
        })(model.getRoot());
        repairSelectionAfterAutomaticPaging();
    }

    // -------------------- Kanban placement and group helpers --------------------
    function isKanbanCard(cell) { return getAttr(cell, 'kanban_card') === '1'; }
    function isScheduleBreakCard(cell) { return getAttr(cell, TASK_SCHEDULE_BREAK_ATTR) === '1'; }
    function isWorkflowActionCard(cell) { return isKanbanCard(cell) && !isScheduleBreakCard(cell); }

    function isTilerGroup(cell) {
        return !isKanbanCard(cell) && (
            getAttr(cell, 'tiler_group') === '1'
        );
    }

    function laneKeyOfCard(card) {
        const p = model.getParent(card);
        return p ? getAttr(p, 'lane_key') : null;
    }

    function allLinkedCardsDone(group) {
        const cards = getLinkedCellsOf(group).filter(isKanbanCard);
        if (cards.length === 0) return null;  // indicates "no linked cards"
        return cards.every(c => {
            const lk = laneKeyOfCard(c);
            return lk && isDoneLikeLane(lk);
        });
    }

    function updateGroupRenderState(group, opts) {
        if (!group || !isTilerGroup(group)) return;
        const cards = getLinkedCellsOf(group).filter(isKanbanCard);

        if (cards.length === 0) {
            const edges = graph.getEdges(group, null, true, true, true) || [];
            const insideUpdate = opts && opts.insideUpdate;
            if (!insideUpdate) model.beginUpdate();
            try {
                edges.forEach(e => model.remove(e));
                model.remove(group);
            } finally {
                if (!insideUpdate) model.endUpdate();
            }
            return;
        }

        // Completion is a state, not visibility
        const allDone = allLinkedCardsDone(group) === true;
        const wasDone = isTilerGroupCompleted(group);

        if (allDone === wasDone) return;                                                  // NEW (no change)

        const insideUpdate = opts && opts.insideUpdate;
        if (!insideUpdate) model.beginUpdate();
        try {
            setTilerGroupCompleted(group, allDone, opts && opts.recordHistory); // CHANGE
            applyCompletedStyleToGroup(group, allDone, opts && opts.recordHistory); // CHANGE
        } finally {
            if (!insideUpdate) model.endUpdate();
        }

        graph.refresh(group);
    }


    function updateRenderForGroupsLinkedTo(card, opts) { // CHANGE: completion is derived presentation within the originating task transaction.
        if (!card) return;
        const groups = getLinkedCellsOf(card).filter(isTilerGroup); // CHANGE
        const update = () => groups.forEach(group => updateGroupRenderState(group, opts)); // CHANGE
        const context = graph.__trellisEditContext || window.TrellisEditContext?.install(ui); // CHANGE
        if (opts?.recordHistory && context?.run) return context.run('derived-presentation', { id: 'task-completion:' + card.id, title: 'Planting completion', cells: () => groups, includeAncestors: false }, update); // CHANGE: an active planting editor blocks the entire task commit instead of leaving a delayed dependency change.
        return update(); // CHANGE
    }

    function isYearHiddenCard(card) {
        return !canonicalTaskView && window.TrellisPreferences?.gardenView(ui).isYearHidden(card);
    }

    function isRepeatHiddenCard(card) {
        return getAttr(card, REPEAT_HIDDEN_ATTR) === '1';
    }

    function isRenderableKanbanCard(card) {
        if (!isKanbanCard(card) || isYearHiddenCard(card)) return false; // CHANGE
        if (isCardVisibilityEligible(card.value)) return true; // NEW
        const board = findBoardAncestor(card); // NEW
        return isSelectedBacklogLane(board, laneKeyOfCard(card)) && isPendingSelectedBacklogCard(card, board); // NEW: exact chosen repeat occurrences bypass only the view's repeat folding.
    }

    function getKanbanChildSiblings(parent) { // NEW: duplicate lane checks need the target board's current children
        const out = [];
        if (!parent) return out;
        const count = model.getChildCount(parent);
        for (let i = 0; i < count; i++) out.push(model.getChildAt(parent, i));
        return out;
    }

    function canPlaceKanbanChild(parent, child) { // NEW: runtime adapter for the pure kanban parenting policy
        return canParentKanbanCell(parent, child, { laneKeys: KANBAN_LANE_KEYS, siblings: getKanbanChildSiblings(parent) });
    }

    function buildLaneDropWorkflowPatch(card, board, laneKey) {
        if (!card || !board) return null;
        if (isScheduleBreakCard(card)) return null;
        const mode = getBoardViewMode(board);
        const weekStart = getSelectedWeekStart(board);
        const selectedDay = getSelectedDay(board);
        const ctx = { mode, selectedDay, selectedWeekStart: weekStart, today: todayISO() };
        if (isWeekDayLane(laneKey)) {
            const dayWindow = getBoardWeekWorkHours(board)[getWeekDayIndexForLaneKey(laneKey)];
            if (dayWindow && dayWindow.closed) return null;
            ctx.dropDay = getDateForWeekLaneKey(laneKey, weekStart);
            return buildWorkflowPatch(card.value, 'TODO', ctx);
        }
        if (laneKey === 'TODO' || laneKey === 'DOING' || laneKey === 'DONE') return buildWorkflowPatch(card.value, laneKey, ctx);
        if (laneKey === 'TODO_STAGED' || isUpcomingLane(laneKey)) return buildWorkflowPatch(card.value, 'STAGED', Object.assign(ctx, { manualStaged: laneKey === 'TODO_STAGED' }));
        if (isDoneLikeLane(laneKey)) return buildWorkflowPatch(card.value, 'DONE', ctx);
        return null;
    }

    function applyCardPatchInsideUpdate(card, attributes) {
        if (!card || !attributes) return false;
        if (attributes[TASK_WORKFLOW_STATE_ATTR] && attributes[TASK_WORKFLOW_STATE_ATTR] !== 'DONE' && getAttr(card,'trellis_material_usage_json'))
            attributes = { ...attributes, trellis_material_usage_json:null };
        if (attributes[TASK_WORKFLOW_STATE_ATTR] && getAttr(card, TASK_BACKLOG_SOURCE_LANE_ATTR)) { // NEW
            attributes = Object.assign({}, attributes, { [TASK_BACKLOG_SOURCE_LANE_ATTR]: null }); // NEW: a real workflow edit supersedes temporary placement provenance within the existing undo transaction.
        } // NEW
        model.setValue(card, cloneCardValueWithAttributes(card, attributes));
        refreshCardLabel(card, true);
        return true;
    }

    function scheduleCardVerticalMidpoint(card) { // NEW: drop insertion uses visual position, never derived time attributes
        const geo = card && model.getGeometry(card);
        const top = geo ? Number(geo.y) : 0;
        const height = geo ? Number(geo.height) : SCHEDULE_MIN_CARD_HEIGHT;
        return (Number.isFinite(top) ? top : 0) + ((Number.isFinite(height) ? height : SCHEDULE_MIN_CARD_HEIGHT) / 2);
    }

    function orderMovedScheduleCards(movedCards) { // NEW: preserve schedule order for a block dragged from one day lane
        const cards = Array.from(new Set((movedCards || []).filter(card => card && isKanbanCard(card))));
        const sourceParents = Array.from(new Set(cards.map(card => model.getParent(card)).filter(Boolean)));
        if (sourceParents.length !== 1 || !isWeekDayLane(getAttr(sourceParents[0], 'lane_key'))) return cards;
        const sourceLane = sourceParents[0];
        const sourceBoard = findBoardAncestor(sourceLane);
        const movedSet = new Set(cards);
        const ordered = getOrderedScheduleLaneCards(sourceBoard, sourceLane, getAttr(sourceLane, 'lane_key')).filter(card => movedSet.has(card));
        cards.forEach(card => { if (ordered.indexOf(card) < 0) ordered.push(card); });
        return ordered;
    }

    function resolveScheduleDropLane(movedCards, target, dy) { // NEW: distinguish user moves from resize and internal geometry updates
        if (target && isWeekDayLane(getAttr(target, 'lane_key'))) return target;
        if (target || !Number.isFinite(Number(dy)) || Number(dy) === 0) return null;
        const sourceParents = Array.from(new Set((movedCards || []).map(card => model.getParent(card)).filter(Boolean)));
        return sourceParents.length === 1 && isWeekDayLane(getAttr(sourceParents[0], 'lane_key')) ? sourceParents[0] : null;
    }

    /** Resolve authored day membership independently of the currently projected parents. */ // NEW
    function sharedScheduleRecords(board, day) { // NEW
        return collectBoardCards(board).filter(({card}) => getAttr(card,TASK_ASSIGNED_DAY_ATTR) === day && // NEW
            (isScheduleBreakCard(card) || isOpenWorkflowState(getEffectiveWorkflowState(card.value,laneKeyOfCard(card))))) // NEW
            .map(({card},index) => ({id:card.id,cell:card,source:card.value,fallbackIndex:index})) // NEW
            .sort((a,b) => compareDateScopedScheduleOrderRecords(a,b,day)); // NEW
    } // NEW

    function createScheduleDropContext(movedCards, target, dy) { // CHANGE: snapshot stable order before the editor mutates parents and geometry
        const targetLane = resolveScheduleDropLane(movedCards, target, dy);
        if (!targetLane) return null;
        const targetBoard = findBoardAncestor(targetLane);
        if (!targetBoard) return null;
        const movedOrder = orderMovedScheduleCards(movedCards);
        const allAlreadyInTarget = movedOrder.length > 0 && movedOrder.every(card => model.getParent(card) === targetLane);
        if (allAlreadyInTarget && Number(dy) === 0) return null;
        const sourceBoards = [];
        movedOrder.forEach(card => {
            const sourceLane = model.getParent(card);
            const sourceBoard = sourceLane && isWeekDayLane(getAttr(sourceLane, 'lane_key')) ? findBoardAncestor(sourceLane) : null;
            if (sourceBoard && sourceBoards.indexOf(sourceBoard) < 0) sourceBoards.push(sourceBoard);
        });
        return {
            targetLane,
            targetBoard,
            targetLaneKey: getAttr(targetLane, 'lane_key'),
            targetOrderBefore: getOrderedScheduleLaneCards(targetBoard, targetLane, getAttr(targetLane, 'lane_key')),
            movedOrder,
            sourceBoards,
            destinationDay: getVisibleDateForWeekLane(targetBoard,getAttr(targetLane,'lane_key')), // NEW
            dropMidpoint: (() => { const origin=parentAbsoluteOrigin(targetLane); const bounds=movedOrder.map(card => { const geo=model.getGeometry(card), parent=parentAbsoluteOrigin(model.getParent(card)); const y=(geo?.y || 0)+parent.y-origin.y+(Number(dy) || 0); return [y,y+(geo?.height || SCHEDULE_MIN_CARD_HEIGHT)]; }); return (Math.min(...bounds.map(item => item[0]))+Math.max(...bounds.map(item => item[1])))/2; })(), // NEW
            targetMidpoints: new Map(getOrderedScheduleLaneCards(targetBoard,targetLane,getAttr(targetLane,'lane_key')).map(card => [card,scheduleCardVerticalMidpoint(card)])) // NEW
        };
    }

    function updateMovedBreakOwnership(context) { // NEW: cross-day break moves transfer the date while retaining duration
        if (!context) return;
        const destinationDay = getVisibleDateForWeekLane(context.targetBoard, context.targetLaneKey);
        context.movedOrder.forEach(card => {
            if (isScheduleBreakCard(card)) setDerivedCardAttribute(card, TASK_ASSIGNED_DAY_ATTR, destinationDay); // CHANGE
        });
    }

    function commitScheduleDropOrder(context) { // NEW: turn free-position drop geometry into one canonical schedule sequence
        if (!context) return false;
        const movedCards = context.movedOrder.filter(card => findBoardAncestor(card) === context.targetBoard); // CHANGE
        if (!movedCards.length) return false;
        const movedSet = new Set(movedCards); // CHANGE
        const stationaryCards = context.targetOrderBefore.filter(card => !movedSet.has(card) && findBoardAncestor(card) === context.targetBoard && getAttr(card,TASK_ASSIGNED_DAY_ATTR) === context.destinationDay); // CHANGE
        let insertIndex = stationaryCards.findIndex(card => context.targetMidpoints.get(card) > context.dropMidpoint); // CHANGE
        if (insertIndex < 0) insertIndex = stationaryCards.length;
        const nextOrder = stationaryCards.slice(0, insertIndex).concat(movedCards, stationaryCards.slice(insertIndex));
        // A deliberate drop owns shared order; no displayed parent or geometry becomes authored layout. // CHANGE
        return persistScheduleLaneOrder(nextOrder.map(cell => ({cell})), context.destinationDay); // CHANGE
    }

    function reflowScheduleDropBoards(context) { // NEW: close source gaps and pack the destination exactly once per board
        if (!context) return;
        const orderedBoards = context.sourceBoards.filter(board => board !== context.targetBoard);
        orderedBoards.push(context.targetBoard);
        orderedBoards.forEach(board => scanAndReflowBoard(board, { insideUpdate: true, scope: getTaskReflowScopeForCommand('drop') }));
    }

    function shouldInspectKanbanPlacement(parent, child) { // NEW: limit safety repairs to kanban structures and locked kanban cells
        const parentType = getKanbanCellType(parent, KANBAN_LANE_KEYS);
        const childType = getKanbanCellType(child, KANBAN_LANE_KEYS);
        return parentType === 'board' || parentType === 'lane' || childType === 'lane' || childType === 'card';
    }

    function isInvalidKanbanPlacement(cell) { // NEW: current parent violates the board/lane/card structure
        const parent = model.getParent(cell);
        return !!parent && shouldInspectKanbanPlacement(parent, cell) && !canPlaceKanbanChild(parent, cell);
    }

    function addBoardForKanbanParent(map, parent) { // NEW: board rescans stay scoped to touched kanban structures
        const board = parent ? findBoardAncestor(parent) : null;
        if (board && board.id) map.set(board.id, board);
    }

    function parentAbsoluteOrigin(parent) { // NEW: geometry conversion for preserving position during ejection
        let x = 0;
        let y = 0;
        let cur = parent;
        while (cur) {
            const geo = model.getGeometry(cur);
            if (geo) { x += Number(geo.x) || 0; y += Number(geo.y) || 0; }
            cur = model.getParent(cur);
        }
        return { x, y };
    }

    function moveCellToParentPreservingPosition(cell, parent) { // NEW: safety repair should not visually teleport malformed cells
        if (!cell || !parent || model.getParent(cell) === parent) return false;
        const geo = model.getGeometry(cell);
        const currentParent = model.getParent(cell);
        const currentOrigin = parentAbsoluteOrigin(currentParent);
        const targetOrigin = parentAbsoluteOrigin(parent);
        const nextGeo = geo && geo.clone ? geo.clone() : null;
        if (nextGeo) {
            nextGeo.x = (Number(geo.x) || 0) + currentOrigin.x - targetOrigin.x;
            nextGeo.y = (Number(geo.y) || 0) + currentOrigin.y - targetOrigin.y;
        }
        model.add(parent, cell, model.getChildCount(parent));
        if (nextGeo) model.setGeometry(cell, nextGeo);
        return true;
    }

    function nearestNonKanbanParent(cell) { // NEW: fallback quarantine for imported malformed children without a valid origin
        let cur = model.getParent(model.getParent(cell));
        while (cur) {
            const type = getKanbanCellType(cur, KANBAN_LANE_KEYS);
            if (type !== 'board' && type !== 'lane') return cur;
            cur = model.getParent(cur);
        }
        return graph.getDefaultParent ? graph.getDefaultParent() : null;
    }

    function safeKanbanRepairParent(cell, previousParent) { // NEW: prefer true drag revert, otherwise eject from the kanban container
        if (previousParent && canPlaceKanbanChild(previousParent, cell)) return previousParent;
        return nearestNonKanbanParent(cell);
    }

    function repairInvalidKanbanPlacements(invalidPlacements, affectedBoards) { // NEW: safety net for malformed/imported structures
        let changed = false;
        (invalidPlacements || []).forEach(entry => {
            const cell = entry && entry.cell;
            if (!cell || !isInvalidKanbanPlacement(cell)) return;
            const currentParent = model.getParent(cell);
            const repairParent = safeKanbanRepairParent(cell, entry.previousParent);
            if (!repairParent || repairParent === currentParent) return;
            addBoardForKanbanParent(affectedBoards, currentParent);
            addBoardForKanbanParent(affectedBoards, repairParent);
            if (moveCellToParentPreservingPosition(cell, repairParent)) changed = true;
        });
        return changed;
    }

    function installKanbanParentingGuards() { // CHANGE: block invalid drag/drop before the editor mutates the model
        if (graph.__trellisKanbanParentingGuardsInstalled) return;
        graph.__trellisKanbanParentingGuardsInstalled = true;

        const originalIsValidDropTarget = graph.isValidDropTarget;
        graph.isValidDropTarget = function (target, cells, evt) {
            const dragged = Array.isArray(cells) ? cells : [];
            if (target && dragged.some(cell => !canPlaceKanbanChild(target, cell))) return false;
            return originalIsValidDropTarget ? originalIsValidDropTarget.apply(this, arguments) : true;
        };

        const originalMoveCells = graph.moveCells;
        graph.moveCells = function (cells, dx, dy, clone, target, evt, mapping) {
            const moved = Array.isArray(cells) ? cells : [];
            const movedCards = moved.filter(cell => cell && isKanbanCard(cell));
            const moveCardKey = (card, index) => card && (card.id || (card.getId && card.getId())) || String(index);
            const sourceLaneKeys = new Map(movedCards.map((card, index) => [moveCardKey(card, index), laneKeyOfCard(card)]));
            if (target && moved.some(cell => !canPlaceKanbanChild(target, cell))) return moved;
            const targetLaneKey = target && getAttr(target, 'lane_key');
            const scheduleDropContext = !clone ? createScheduleDropContext(movedCards, target, dy) : null;
            if ((!targetLaneKey && !scheduleDropContext) || clone) return originalMoveCells.apply(this, arguments);
            const targetBoard = scheduleDropContext ? scheduleDropContext.targetBoard : findBoardAncestor(target);
            if (!targetBoard || !movedCards.length) return originalMoveCells.apply(this, arguments);
            let result;
            model.beginUpdate();
            try {
                result = originalMoveCells.apply(this, arguments);
                if (targetLaneKey) {
                    movedCards.forEach((card, index) => {
                        const patch = buildLaneDropWorkflowPatch(card, targetBoard, targetLaneKey);
                        if (patch && patch.attributes) applyCardPatchInsideUpdate(card, patch.attributes);
                        const backlog = targetLaneKey === 'TODO_STAGED' && getSelectedBacklog(targetBoard); // NEW
                        if (backlog && canManageSelectedBacklog(targetBoard, [card]) && // NEW
                            getEffectiveWorkflowState(card.value, targetLaneKey) === 'STAGED' && !backlog.has(taskCellId(card))) { // NEW
                            backlog.set(taskCellId(card), backlogScheduleSignature(card)); // NEW: dropping back uses normal unscheduling and enrolls the returned card.
                        } // NEW
                        applyCardHeightForLaneTransition(card, sourceLaneKeys.get(moveCardKey(card, index)), targetLaneKey);
                    });
                }
                if (scheduleDropContext) {
                    updateMovedBreakOwnership(scheduleDropContext);
                    commitScheduleDropOrder(scheduleDropContext);
                    reflowScheduleDropBoards(scheduleDropContext);
                } else {
                    scanAndReflowBoard(targetBoard, { insideUpdate: true, scope: getTaskReflowScopeForCommand('drop') });
                }
            } finally {
                model.endUpdate();
            }
            return result;
        };
    }

    installKanbanParentingGuards();




    // -------------------- Auto-status, badges, and DONE autopromotion --------------------
    let pendingRepairCards = new Set();
    let pendingRepairBoards = new Set();
    let pendingInvalidKanbanPlacements = new Map();
    let pendingWeekLaneWidthChanges = new Map();
    let pendingWeekLaneHourChanges = new Map();
    let pendingFullLaneHeightChanges = new Map();
    let pendingWeekBoardHeightChanges = new Map();
    let repairTimer = null;
    const taskOverlayGestureElements = [];
    const taskOverlayGestureRefreshers = new Set();
    // Standalone plugin hosts can omit the Trellis desktop runtime.
    const overlayViewport = window.TrellisOverlayViewport?.install(graph) || {
        camera: () => ({ scale: graph.view.scale || 1 }),
        fromView: value => value, fromModel: value => value, anchor: point => () => point,
        follow(node, bounds, place) { place(bounds, graph.view.scale || 1); },
        move(node, x, y) { node.style.left = Math.round(x) + 'px'; node.style.top = Math.round(y) + 'px'; },
        forget() {}
    };
    let taskOverlayGestureActive = false;
    let taskOverlayGestureRefreshScheduled = false;
    const userResizedWeekDayLaneKeys = new Set(); // NEW: separates deliberate hour edits from automatic swimlane geometry changes

    function cancelPendingKanbanRepairs() {
        if (repairTimer != null && typeof clearTimeout === "function") clearTimeout(repairTimer);
        repairTimer = null;
        pendingRepairCards.clear();
        pendingRepairBoards.clear();
        pendingInvalidKanbanPlacements.clear();
        pendingWeekLaneWidthChanges.clear();
        pendingWeekLaneHourChanges.clear();
        pendingFullLaneHeightChanges.clear();
        pendingWeekBoardHeightChanges.clear();
    }

    function userResizeLaneKey(cell, laneKey) {
        return String((cell && (cell.id || (cell.getId && cell.getId()))) || laneKey || '');
    }

    function markUserResizedWeekDayLanes(cells) {
        (Array.isArray(cells) ? cells : []).forEach(cell => {
            const laneKey = getAttr(cell, 'lane_key');
            if (!isWeekDayLane(laneKey)) return;
            const key = userResizeLaneKey(cell, laneKey);
            if (key) userResizedWeekDayLaneKeys.add(key);
        });
    }

    function isUserResizedWeekDayLane(cell, laneKey) {
        return userResizedWeekDayLaneKeys.has(userResizeLaneKey(cell, laneKey));
    }

    function installWeekDayLaneResizeOriginGuard() {
        if (graph.__trellisWeekDayLaneResizeOriginGuardInstalled) return;
        graph.__trellisWeekDayLaneResizeOriginGuardInstalled = true;
        if (typeof graph.resizeCells !== 'function') return;
        const originalResizeCells = graph.resizeCells;
        graph.resizeCells = function (cells) {
            markUserResizedWeekDayLanes(cells);
            try {
                return originalResizeCells.apply(this, arguments);
            } finally {
                setTimeout(function () { userResizedWeekDayLaneKeys.clear(); }, 0);
            }
        };
    }

    /** Presentation replay handles sizing and planning changes. Deferred placement repair would rewrite the stored lane style after Undo. */
    function skipsCardPlacementRepair(change) { // CHANGE
        const before = change.previous, after = change.cell?.value; // CHANGE
        if (!isKanbanCard(change.cell) || !before?.getAttribute || !after?.getAttribute) return false; // CHANGE
        const fields = new Set([TASK_FULL_CARD_HEIGHT_ATTR, TASK_SCHEDULE_DURATION_MINUTES_ATTR, TASK_DURATION_BASELINE_ATTR, 'task_type_id', 'task_equipment_ids', 'task_planning_override_json', 'task_quantity_basis', 'task_quantity_value', 'task_estimated_hours', 'task_equipment_estimate_note']);
        const names = new Set([...Array.from(before.attributes, attribute => attribute.name), ...Array.from(after.attributes, attribute => attribute.name)]); // CHANGE
        const changed = [...names].filter(name => before.getAttribute(name) !== after.getAttribute(name)); // CHANGE
        return changed.some(name => fields.has(name)) && changed.every(name => fields.has(name) || name === 'lastEditedAt' || name === 'lastEditedByUserId'); // CHANGE
    } // CHANGE

    function collectChangedKanbanCards(edit) {
        const out = new Set();
        const boards = new Set();
        const invalidPlacements = new Map();
        const laneWidthChanges = new Map();
        const laneHourChanges = new Map();
        const fullLaneHeightChanges = new Map();
        const weekBoardHeightChanges = new Map();
        if (isKanbanViewReflowing()) return { cards: out, boards, invalidPlacements, laneWidthChanges, laneHourChanges, fullLaneHeightChanges, weekBoardHeightChanges };
        if (!edit || !edit.changes) return { cards: out, boards, invalidPlacements, laneWidthChanges, laneHourChanges, fullLaneHeightChanges, weekBoardHeightChanges };

        for (const ch of edit.changes) {
            let cell = null;
            let previousParent = null;
            let currentParent = null;

            if (ch instanceof mxChildChange) {
                cell = ch.child;

                previousParent = ch.previous;
                currentParent = model.getParent(cell);
                const previousLaneKey = previousParent ? getAttr(previousParent, 'lane_key') : null;
                const currentLaneKey = currentParent ? getAttr(currentParent, 'lane_key') : null;

                if (cell && currentParent && shouldInspectKanbanPlacement(currentParent, cell) && !canPlaceKanbanChild(currentParent, cell)) {
                    invalidPlacements.set(cell.id || String(invalidPlacements.size), { cell, previousParent });
                }

                if (previousParent === currentParent) {
                    if (currentParent && isWeekDayLane(getAttr(currentParent, 'lane_key'))) {
                        markScheduleLaneOrderDirty(currentParent);
                        const board = findBoardAncestor(currentParent);
                        if (board) boards.add(board);
                    }
                    continue; // CHANGE: skip same-lane reorder while retaining cross-board moves to equivalent lanes
                }
            } else if (ch instanceof mxValueChange) {
                if (skipsCardPlacementRepair(ch)) continue; // NEW
                cell = ch.cell;
            } else if (ch instanceof mxStyleChange) {
                cell = ch.cell;
            } else if (ch instanceof mxGeometryChange) {
                cell = ch.cell; // CHANGE: schedule card height edits commit duration
                currentParent = model.getParent(cell);
                // Presentation changes (including remote geometry and Undo) cannot author
                // lane sizes, board heights or work hours. Only an explicit resize can.
                if (taskPresentation && (isBoardCell(cell) || managedTaskLane(cell))) {
                    const geo = model.getGeometry(cell);
                    if (roundedGeometryWidth(ch.previous) !== roundedGeometryWidth(geo) ||
                        roundedGeometryHeight(ch.previous) !== roundedGeometryHeight(geo)) {
                        boards.add(isBoardCell(cell) ? cell : currentParent);
                    }
                    continue;
                }
                if (isBoardCell(cell)) {
                    const geo = model.getGeometry(cell);
                    const previousHeight = roundedGeometryHeight(ch.previous);
                    const currentHeight = roundedGeometryHeight(geo);
                    const heightChanged = previousHeight == null || currentHeight == null || previousHeight !== currentHeight;
                    if (heightChanged && getBoardViewMode(cell) === 'FULL') {
                        fullLaneHeightChanges.set(cell.id || String(fullLaneHeightChanges.size), { board: cell, height: deriveFullLaneHeightFromBoardGeometry(cell) });
                        boards.add(cell);
                    }
                    if (heightChanged && getBoardViewMode(cell) === 'WEEK') {
                        weekBoardHeightChanges.set(cell.id || String(weekBoardHeightChanges.size), { board: cell, height: deriveWeekBoardHeightFromBoardGeometry(cell) });
                        boards.add(cell);
                    }
                    continue;
                }
                const changedLaneKey = getAttr(cell, 'lane_key');
                if (changedLaneKey && currentParent && isBoardCell(currentParent) && !isWeekDayLane(changedLaneKey)) {
                    const geo = model.getGeometry(cell);
                    const previousWidth = roundedGeometryWidth(ch.previous);
                    const currentWidth = roundedGeometryWidth(geo);
                    const widthChanged = previousWidth == null || currentWidth == null || previousWidth !== currentWidth;
                    const previousHeight = roundedGeometryHeight(ch.previous);
                    const currentHeight = roundedGeometryHeight(geo);
                    const heightChanged = previousHeight == null || currentHeight == null || previousHeight !== currentHeight;
                    if (widthChanged && (!model.isVisible || model.isVisible(cell) !== false)) {
                        laneWidthChanges.set(cell.id || changedLaneKey, { board: currentParent, laneKey: changedLaneKey, width: currentWidth, nonDay: true });
                    }
                    if (heightChanged && getBoardViewMode(currentParent) === 'FULL' && (!model.isVisible || model.isVisible(cell) !== false)) {
                        fullLaneHeightChanges.set(cell.id || changedLaneKey, { board: currentParent, height: normalizeFullLaneHeight(currentHeight, getBoardFullLaneHeight(currentParent)) });
                    }
                    if (heightChanged || widthChanged) boards.add(currentParent); // CHANGE: week staged height remains board-owned; every non-day width reflows layout
                    continue;
                }
                if (isWeekDayLane(changedLaneKey) && currentParent && isBoardCell(currentParent)) {
                    const geo = model.getGeometry(cell);
                    const previousWidth = roundedGeometryWidth(ch.previous);
                    const currentWidth = roundedGeometryWidth(geo);
                    const widthChanged = previousWidth == null || currentWidth == null || previousWidth !== currentWidth;
                    const previousTop = ch.previous ? roundedGeometryValue(ch.previous.y) : null;
                    const currentTop = geo ? roundedGeometryValue(geo.y) : null;
                    const previousBottom = ch.previous ? roundedGeometryValue(ch.previous.y) + roundedGeometryValue(ch.previous.height) : null;
                    const currentBottom = geo ? roundedGeometryValue(geo.y) + roundedGeometryValue(geo.height) : null;
                    const hoursChanged = previousTop != null && currentTop != null && previousBottom != null && currentBottom != null && (previousTop !== currentTop || previousBottom !== currentBottom);
                    if (widthChanged) {
                        laneWidthChanges.set(cell.id || changedLaneKey, { board: currentParent, laneKey: changedLaneKey, width: geo ? geo.width : null });
                        boards.add(currentParent);
                    }
                    if (hoursChanged && isUserResizedWeekDayLane(cell, changedLaneKey)) {
                        laneHourChanges.set(cell.id || changedLaneKey, { board: currentParent, laneKey: changedLaneKey, previousGeo: ch.previous, currentGeo: geo });
                        boards.add(currentParent);
                    }
                    if (hoursChanged && !isUserResizedWeekDayLane(cell, changedLaneKey)) boards.add(currentParent);
                    continue;
                }
                const laneKey = currentParent ? getAttr(currentParent, 'lane_key') : null;
                if (!isWeekDayLane(laneKey)) {
                    const previousHeight = roundedGeometryHeight(ch.previous);
                    const currentHeight = roundedGeometryHeight(model.getGeometry(cell));
                    const heightChanged = previousHeight == null || currentHeight == null || previousHeight !== currentHeight;
                    const currentBoard = findBoardAncestor(currentParent || cell);
                    if (heightChanged && currentBoard && getBoardViewMode(currentBoard) === 'FULL' && model.isVertex(cell) && isKanbanCard(cell) && !isScheduleBreakCard(cell)) {
                        out.add(cell);
                        boards.add(currentBoard);
                    }
                    continue;
                }
            }

            if (!cell || !model.isVertex(cell) || !isKanbanCard(cell)) continue;

            const previousBoard = previousParent ? findBoardAncestor(previousParent) : null;
            const currentBoard = findBoardAncestor(currentParent || cell);
            if (previousBoard) boards.add(previousBoard);
            if (currentBoard) boards.add(currentBoard);
            if (isYearHiddenCard(cell)) continue; // CHANGE: rescan its board without applying lane-status repair
            out.add(cell);
        }

        return { cards: out, boards, invalidPlacements, laneWidthChanges, laneHourChanges, fullLaneHeightChanges, weekBoardHeightChanges };
    }

    function scheduleKanbanRepair(cards, boards, invalidPlacements, laneWidthChanges, laneHourChanges, fullLaneHeightChanges, weekBoardHeightChanges) {
        if (isTrellisHistoryRestoring()) return;
        const hasCards = cards && cards.size > 0;
        const hasBoards = boards && boards.size > 0;
        const hasInvalidPlacements = invalidPlacements && invalidPlacements.size > 0;
        const hasLaneWidthChanges = laneWidthChanges && laneWidthChanges.size > 0;
        const hasLaneHourChanges = laneHourChanges && laneHourChanges.size > 0;
        const hasFullLaneHeightChanges = fullLaneHeightChanges && fullLaneHeightChanges.size > 0;
        const hasWeekBoardHeightChanges = weekBoardHeightChanges && weekBoardHeightChanges.size > 0;
        if (!hasCards && !hasBoards && !hasInvalidPlacements && !hasLaneWidthChanges && !hasLaneHourChanges && !hasFullLaneHeightChanges && !hasWeekBoardHeightChanges) return;

        if (hasCards) cards.forEach(card => pendingRepairCards.add(card));
        if (hasBoards) boards.forEach(board => pendingRepairBoards.add(board));
        if (hasInvalidPlacements) invalidPlacements.forEach((entry, key) => pendingInvalidKanbanPlacements.set(key, entry));
        if (hasLaneWidthChanges) laneWidthChanges.forEach((entry, key) => pendingWeekLaneWidthChanges.set(key, entry));
        if (hasLaneHourChanges) laneHourChanges.forEach((entry, key) => pendingWeekLaneHourChanges.set(key, entry));
        if (hasFullLaneHeightChanges) fullLaneHeightChanges.forEach((entry, key) => pendingFullLaneHeightChanges.set(key, entry));
        if (hasWeekBoardHeightChanges) weekBoardHeightChanges.forEach((entry, key) => pendingWeekBoardHeightChanges.set(key, entry));

        if (repairTimer != null) return;

        const repairRoot=model.getRoot(), repairOwner=preferences?.context(); // NEW
        repairTimer = setTimeout(function () {
            repairTimer = null;
            const currentOwner=preferences?.context(); if (model.getRoot()!==repairRoot || currentOwner?.actor!==repairOwner?.actor || currentOwner?.generation!==repairOwner?.generation) { cancelPendingKanbanRepairs(); return; } // NEW
            if (isTrellisHistoryRestoring()) { cancelPendingKanbanRepairs(); return; }

            const cardsToRepair = Array.from(pendingRepairCards);
            const boardsToRepair = Array.from(pendingRepairBoards);
            const invalidPlacementsToRepair = Array.from(pendingInvalidKanbanPlacements.values());
            const laneWidthChangesToRepair = Array.from(pendingWeekLaneWidthChanges.values());
            const laneHourChangesToRepair = Array.from(pendingWeekLaneHourChanges.values());
            const fullLaneHeightChangesToRepair = Array.from(pendingFullLaneHeightChanges.values());
            const weekBoardHeightChangesToRepair = Array.from(pendingWeekBoardHeightChanges.values());
            pendingRepairCards.clear();
            pendingRepairBoards.clear();
            pendingInvalidKanbanPlacements.clear();
            pendingWeekLaneWidthChanges.clear();
            pendingWeekLaneHourChanges.clear();
            pendingFullLaneHeightChanges.clear();
            pendingWeekBoardHeightChanges.clear();

            repairChangedCards(cardsToRepair, boardsToRepair, invalidPlacementsToRepair, laneWidthChangesToRepair, laneHourChangesToRepair, fullLaneHeightChangesToRepair, weekBoardHeightChangesToRepair);
        }, 0);
    }

    function repairChangedCards(cards, boards, invalidPlacements, laneWidthChanges, laneHourChanges, fullLaneHeightChanges, weekBoardHeightChanges) {
        if ((!cards || cards.length === 0) && (!boards || boards.length === 0) && (!invalidPlacements || invalidPlacements.length === 0) && (!laneWidthChanges || laneWidthChanges.length === 0) && (!laneHourChanges || laneHourChanges.length === 0) && (!fullLaneHeightChanges || fullLaneHeightChanges.length === 0) && (!weekBoardHeightChanges || weekBoardHeightChanges.length === 0)) return;
        if (isTrellisHistoryRestoring()) return;

        const affectedBoards = new Map();
        const touchedGroups = new Set();
        (boards || []).forEach(board => {
            if (board && board.id) affectedBoards.set(board.id, board);
        });

        model.beginUpdate();
        try {
            repairInvalidKanbanPlacements(invalidPlacements, affectedBoards);

            (laneWidthChanges || []).forEach(entry => {
                if (!entry || !entry.board) return;
                const changed = entry.nonDay ? persistNonDayLaneWidth(entry.board, entry.laneKey, entry.width) : persistWeekDayLaneWidth(entry.board, entry.laneKey, entry.width);
                if (changed) affectedBoards.set(entry.board.id || entry.laneKey, entry.board);
            });

            (laneHourChanges || []).forEach(entry => {
                if (!entry || !entry.board) return;
                if (persistWeekDayLaneHourResize(entry.board, entry.laneKey, entry.previousGeo, entry.currentGeo)) affectedBoards.set(entry.board.id || entry.laneKey, entry.board);
            });

            (fullLaneHeightChanges || []).forEach(entry => {
                if (!entry || !entry.board) return;
                if (persistFullLaneHeight(entry.board, entry.height)) affectedBoards.set(entry.board.id || String(entry.height), entry.board);
            });

            (weekBoardHeightChanges || []).forEach(entry => {
                if (!entry || !entry.board) return;
                if (persistWeekBoardHeight(entry.board, entry.height)) affectedBoards.set(entry.board.id || String(entry.height), entry.board);
            });

            for (const cell of (cards || [])) {
                if (!cell || !model.isVertex(cell) || !isKanbanCard(cell)) continue;
                if (isYearHiddenCard(cell)) continue;

                const parent = model.getParent(cell);
                if (!parent) continue;

                const laneKey = getAttr(parent, 'lane_key');
                if (!laneKey) continue;

                const currentBoard = findBoardAncestor(parent);
                if (currentBoard && currentBoard.id) affectedBoards.set(currentBoard.id, currentBoard);

                const laneStatus = getAttr(parent, 'status') || parent.value || '';
                setAttrNoUndo(cell, 'status', laneStatus, true);
                applyCardHeightForLaneTransition(cell, laneKey, laneKey);
                applyStagedCardVisualStyle(cell, laneKey);
                updateBadgeForLane(cell, laneKey, true);

                getLinkedCellsOf(cell).filter(isTilerGroup).forEach(g => touchedGroups.add(g.id));
            }

            const hasFullLaneHeightRepair = !!(fullLaneHeightChanges && fullLaneHeightChanges.length);
            const hasWeekBoardHeightRepair = !!(weekBoardHeightChanges && weekBoardHeightChanges.length);
            const hasCardRepair = !!((cards && cards.length) || (invalidPlacements && invalidPlacements.length));
            const scope = hasCardRepair ? getTaskReflowScopeForCommand('workflow') : ((hasFullLaneHeightRepair || hasWeekBoardHeightRepair) ? getTaskReflowScopeForCommand('boardResize') : getTaskReflowScopeForCommand('dayLaneResize'));
            affectedBoards.forEach(board => scanAndReflowBoard(board, { insideUpdate: true, scope })); // CHANGE: lane rendering now always measures after requested layout

            touchedGroups.forEach(id => {
                const group = model.getCell(id);
                if (!group) return;
                updateGroupRenderState(group, { insideUpdate: true });
            });

        } finally {
            model.endUpdate();
        }
    }

    if (!preferences || !window.TrellisLocalView) installWeekDayLaneResizeOriginGuard();

    // Join the native edit after the tiler has finished changing counts and geometry.
    // Undo/redo replay the resulting values without recalculating against a half-restored planting.
    function updateScheduleBookings(_sender, event) {
        if (taskDisposed || renderingTaskView || graph.__trellisLocalViewChanging || graph.__trellisSharingApplying ||
            graph.__trellisLocalView?.isApplying?.() || graph.__trellisLocalView?.isChanging?.()) return;
        const edit = event.getProperty('edit');
        const sources = new Map(), tasks = new Map();
        const catalogs = new Set();
        for (const change of edit.changes) {
            const { cell, previous } = change;
            if (!cell || !previous || (!previous.getAttribute && !change.geometry) || model.getCell(cell.id) !== cell) continue;
            const changed = (...keys) => previous.getAttribute && keys.some(key => previous.getAttribute(key) !== getAttr(cell, key));
            if (isKanbanCard(cell)) {
                if (changed('task_type_id', 'task_equipment_ids', 'task_complexity', 'task_quantity_basis',
                    'task_quantity_value', 'task_planning_override_json', 'trellis_reference_pin', 'scheduler_task_key', LINK_ATTR) && !tasks.has(cell)) {
                    tasks.set(cell, previous);
                }
            } else if (getAttr(cell, 'tiler_group') === '1' || getAttr(cell, 'garden_bed') === '1') {
                const size = sources.get(cell.id) || {};
                size.count ||= changed('plant_count_actual', 'plant_count');
                size.area ||= (change.geometry && (previous.width !== change.geometry.width || previous.height !== change.geometry.height)) ||
                    changed('spacing_cm', 'spacing_x_cm', 'spacing_y_cm', 'plant_count_actual', 'disabled_plants');
                size.rules ||= changed('trellis_reference_pin');
                if (size.count || size.area || size.rules) sources.set(cell.id, size);
            } else if (changed('trellis_references_json', 'equipment_inventory_json', 'task_type_registry_json')) catalogs.add(cell);
        }
        if (sources.size || catalogs.size) {
            for (const cell of Object.values(model.cells || {})) {
                if (!isKanbanCard(cell) || tasks.has(cell)) continue;
                if ([...getLinkSet(cell)].some(id => sources.has(id)) ||
                    (catalogs.size && catalogs.has(graph.__trellisEquipment?.planningGarden?.(cell)))) tasks.set(cell, null);
            }
        }
        for (const [card, previous] of tasks) {
            if (!canEditTaskPlanning(card) || isScheduleBreakCard(card) || !canChangeLayout(card)) continue;
            const inputs = scheduleInputs(card);
            if (!inputs) continue;
            const before = previous ? scheduleInputs(Object.assign(Object.create(card), { value: previous })) : lastScheduleInputs.get(card);
            lastScheduleInputs.set(card, inputs);
            const baseline = parseJsonObject(getAttr(card, TASK_DURATION_BASELINE_ATTR));
            if (sameScheduleInputs(before, inputs) && (!baseline || manualScheduleMinutes(baseline, inputs) != null)) continue;
            if (!previous && !before && !baseline) {
                const derived = !getAttr(card, 'task_quantity_value');
                const relevant = [...getLinkSet(card)].some(id => {
                    const size = sources.get(id);
                    return size?.rules || (derived && (inputs.unit === 'plants' && size?.count || inputs.unit === 'm2' && size?.area));
                });
                if (!relevant && !(catalogs.size && inputs.hours != null && Number(inputs.hours) !== Number(getAttr(card, 'task_estimated_hours')))) continue;
            }
            const attributes = updatedBooking(card, inputs);
            if (inputs.hours != null) attributes.task_estimated_hours = inputs.hours;
            if (Object.keys(attributes).some(key => getAttr(card, key) !== (attributes[key] == null ? null : String(attributes[key])))) {
                model.setValue(card, cloneCardValueWithAttributes(card, attributes));
            }
        }
    }
    if (mxEvent.BEFORE_UNDO) {
        model.addListener(mxEvent.BEFORE_UNDO, updateScheduleBookings);
        taskDisposers.push(() => model.removeListener(updateScheduleBookings));
    }

    model.addListener(mxEvent.CHANGE, function (_sender, evt) {
        const edit = evt.getProperty('edit');
        if (edit?.undone || edit?.redone) lastScheduleInputs = new WeakMap();
        const changes = collectChangedKanbanCards(edit);
        scheduleKanbanRepair(changes.cards, changes.boards, changes.invalidPlacements, changes.laneWidthChanges, changes.laneHourChanges, changes.fullLaneHeightChanges, changes.weekBoardHeightChanges); // CHANGE: defer mutation out of CHANGE event
    });

    graph.addListener(mxEvent.CELLS_REMOVED || 'cellsRemoved', function (_sender, evt) { // NEW: deleted role identities cannot remain assigned
        const deletedRoleIds = new Set();
        function collectRemoved(cell) {
            if (!cell) return;
            if (isRoleCard(cell)) deletedRoleIds.add(String(cell.id || (cell.getId && cell.getId()) || ''));
            const children = cell.children || []; // NEW: removed subtrees are no longer reachable from the model root
            for (let i = 0; i < children.length; i++) collectRemoved(children[i]);
        }
        (evt.getProperty('cells') || []).forEach(collectRemoved);
        if (!deletedRoleIds.size) return;
        const affected = [];
        (function walk(cell) {
            if (!cell) return;
            if (model.isVertex(cell) && isKanbanCard(cell)) {
                const current = getTaskAssigneeRoleIds(cell);
                const next = current.filter(id => !deletedRoleIds.has(id));
                if (next.length !== current.length) affected.push({ card: cell, ids: next });
            }
            const count = model.getChildCount(cell);
            for (let i = 0; i < count; i++) walk(model.getChildAt(cell, i));
        })(model.getRoot());
        if (!affected.length) return;
        model.beginUpdate(); // NEW: nested in the removal event so deletion and cleanup undo together
        try { affected.forEach(entry => model.setValue(entry.card, cloneCardValueWithAttributes(entry.card, { [TASK_ASSIGNEE_ROLE_IDS_ATTR]: serializeTaskAssigneeRoleIds(entry.ids) }))); }
        finally { model.endUpdate(); }
    });


    graph.addListener('linksChanged', function (_sender, evt) {
        const deletedIdArr = evt.getProperty('deletedIds') || [];
        const impactedIdArr = evt.getProperty('impactedIds') || [];
        if ((!deletedIdArr || deletedIdArr.length === 0) && impactedIdArr.length === 0) {
            console.warn('[Kanban] linksChanged: no deletedIds/impactedIds payload');
            return;
        }

        const deletedIds = new Set(deletedIdArr);
        const impactedIds = new Set(impactedIdArr);

        const toDelete = [];
        const deletedCards = [];
        const debug = [];
        let cardsSeen = 0, cardsLinkedToDeleted = 0, cardsWithSurvivors = 0, cardsNoLinks = 0;
        let removedCount = 0;

        function forEachCandidate(fn) {
            if (impactedIds.size > 0) {
                impactedIds.forEach(id => {
                    const c = model.getCell(id);
                    if (c && model.isVertex(c) && isKanbanCard(c)) fn(c);
                });
            } else {
                (function walk(p) {
                    const n = model.getChildCount(p);
                    for (let i = 0; i < n; i++) {
                        const ch = model.getChildAt(p, i);
                        if (!ch) continue;
                        if (model.isVertex(ch) && isKanbanCard(ch)) fn(ch);
                        walk(ch);
                    }
                })(model.getRoot());
            }
        }

        model.beginUpdate();
        try {
            // --- clean groups regardless of card deletion outcome -------------------------
            (function cleanGroupsAndReevaluate() {
                if (!deletedIds || deletedIds.size === 0) return;
                const touchedGroups = new Set();
                (function walk(p) {
                    const n = model.getChildCount(p);
                    for (let i = 0; i < n; i++) {
                        const ch = model.getChildAt(p, i);
                        if (!ch) continue;
                        if (model.isVertex(ch) && isTilerGroup(ch)) {
                            const links = getLinkSet(ch);
                            let changed = false;
                            deletedIds.forEach(id => {
                                if (links.has(id)) { links.delete(id); changed = true; }
                            });
                            if (changed) {
                                setLinkSet(ch, links);                                   // keeps undo; no label refresh for non-cards
                                touchedGroups.add(ch.id);
                            }
                        }
                        walk(ch);
                    }
                })(model.getRoot());

                touchedGroups.forEach(id => {
                    const g = model.getCell(id);
                    if (g) updateGroupRenderState(g);                                    // hide or delete now
                });
            })();
            // ------------------------------------------------------------------------------

            // Decide per candidate
            forEachCandidate(function (card) {
                cardsSeen++;
                if (getAttr(card, 'roadmap_source_object_name') || getAttr(card, 'roadmap_source_object_id')) { // NEW: roadmap deletion explicitly decides whether to preserve these independent tasks.
                    const surviving = getLinkSet(card); deletedIds.forEach(id => surviving.delete(id)); // NEW
                    setLinkSet(card, surviving); return; // NEW
                } // NEW

                // Current link set for this card
                const linkSet = getLinkSet(card);
                const beforeSize = linkSet.size;

                if (beforeSize === 0) {
                    // Already has no links -> delete according to rule
                    cardsNoLinks++;
                    toDelete.push(card);
                    debug.push(`[Orphan] card ${card.id} (${getAttr(card, 'title') || 'Untitled'}) had no links pre-cleanup → delete`);
                    return;
                }

                // Remove any references to deletedIds
                let removedAny = false;
                deletedIds.forEach(function (id) {
                    if (linkSet.has(id)) {
                        linkSet.delete(id);
                        removedAny = true;
                    }
                });

                const afterSize = linkSet.size;

                if (!removedAny && afterSize > 0) {
                    // Card not affected: still has non-deleted links
                    debug.push(`[Skip] card ${card.id} still linked to ${afterSize} survivors; no change`);
                    return;
                }

                if (afterSize === 0) {
                    // All links were to deleted ids -> orphan -> delete
                    cardsLinkedToDeleted++;
                    cardsNoLinks++;
                    setLinkSet(card, linkSet);
                    toDelete.push(card);
                    debug.push(`[Delete] card ${card.id} all links pointed to deletedIds; now orphaned → delete`);
                } else {
                    // Still has surviving links: keep, but persist pruned set
                    cardsLinkedToDeleted++;
                    cardsWithSurvivors++;
                    setLinkSet(card, linkSet);
                    debug.push(`[Keep] card ${card.id} pruned to ${afterSize} surviving links`);
                }
            });

            // Apply deletions inside same update
            if (toDelete.length > 0) {
                for (const c of toDelete) {
                    deletedCards.push({ id: c.id, title: getAttr(c, 'title') || 'Untitled' });
                    const edges = graph.getEdges(c, null, true, true, true) || [];
                    edges.forEach(e => model.remove(e));
                    model.remove(c);
                    removedCount++;
                }
            }

        } finally {
            model.endUpdate();
        }

        if (removedCount === 0) {
            console.log(`[Kanban] Orphan cleanup summary: deletedIds=${deletedIdArr.length}, cardsSeen=${cardsSeen}, linkedToDeleted=${cardsLinkedToDeleted}, survivors=${cardsWithSurvivors}, noLinks=${cardsNoLinks}, removed=0`);
            console.log('[Kanban] No cards removed. Detailed traces:\n' + debug.join('\n'));
        } else {
            console.log(`[Kanban] Orphan cleanup summary: deletedIds=${deletedIdArr.length}, cardsSeen=${cardsSeen}, linkedToDeleted=${cardsLinkedToDeleted}, survivors=${cardsWithSurvivors}, noLinks=${cardsNoLinks}, removed=${removedCount}`);
            console.log('[Kanban] Deleted cards:');
            deletedCards.forEach(c => console.log(`  - ${c.id}: ${c.title}`));
        }
    });



    // -------------------- Board discovery and dialogs --------------------
    graph.getSelectionModel().addListener(mxEvent.CHANGE, function () {
        clearTransientUnseenHighlights();
        const sel = graph.getSelectionCell();
        if (!sel || !model.isVertex(sel)) return;
        const key = getAttr(sel, 'board_key');
        if (key === BOARD_KEY || key === 'MAIN_KANBAN_BOARD') {
            if (!suppressDashboardSeenSelection && activeDashboardTaskContext && String(activeDashboardTaskContext.year || '') && markBoardYearViewed(sel, activeDashboardTaskContext.gardenModule, activeDashboardTaskContext.year)) window.dispatchEvent(new CustomEvent('trellisTaskBoardSeenStateChanged', { detail: { gardenModuleId: cellId(activeDashboardTaskContext.gardenModule), boardId: cellId(sel), year: activeDashboardTaskContext.year } }));
            taskCommands.scanAndReflowBoard(sel, { scope: getTaskReflowScopeForCommand('boardNavigation') });
            return;
        }
        const board = findBoardAncestor(sel);
        if (board && !suppressDashboardSeenSelection && activeDashboardTaskContext && String(activeDashboardTaskContext.year || '') && markBoardYearViewed(board, activeDashboardTaskContext.gardenModule, activeDashboardTaskContext.year)) window.dispatchEvent(new CustomEvent('trellisTaskBoardSeenStateChanged', { detail: { gardenModuleId: cellId(activeDashboardTaskContext.gardenModule), boardId: cellId(board), year: activeDashboardTaskContext.year } }));
        const selectedDayLane = board && weekDayLaneAncestorForCell(sel, board);
        let stagedRefreshCommand = 'selection';
        if (board && selectedDayLane && getBoardViewMode(board) === 'WEEK') {
            const day = getDateForWeekLaneKey(getAttr(selectedDayLane, 'lane_key'), getSelectedWeekStart(board));
            if (day && day !== getSelectedDay(board)) { taskCommands.setBoardPlanningView(board, 'WEEK', { [TASK_SELECTED_DAY_ATTR]: day }); stagedRefreshCommand = 'selectedPeriodStagedPaging'; } // CHANGE: selected-period changes need staged lane paging parity
        }
        taskCommands.scanAndReflowBoard(board, { scope: getTaskReflowScopeForCommand(stagedRefreshCommand), laneKeys: ['TODO_STAGED'], resetSelectedPeriodStagedPage: stagedRefreshCommand === 'selectedPeriodStagedPaging' });
    });

    function findBoardsIn(parent) {
        const out = { main: null, secondary: [] };
        if (!parent) return out;
        const n = model.getChildCount(parent);
        for (let i = 0; i < n; i++) {
            const c = model.getChildAt(parent, i);
            if (!model.isVertex(c)) continue;
            const key = getAttr(c, 'board_key');
            if (key !== BOARD_KEY && key !== 'MAIN_KANBAN_BOARD') continue;
            const role = getAttr(c, BOARD_ROLE_ATTR);
            const isMain = role === 'main' || key === 'MAIN_KANBAN_BOARD';
            if (isMain && !out.main) out.main = c;
            else out.secondary.push(c);
        }
        return out;
    }

    function taskModuleHasAnyBoard(taskModule) {
        const boards = findBoardsIn(taskModule); // NEW: reuse board recognition, including legacy main boards
        return !!(boards.main || boards.secondary.length); // NEW
    }

    function taskModuleAddBoardLabel(taskModule) {
        return taskModuleHasAnyBoard(taskModule) ? 'Add Secondary Task Board' : 'Add Main Task Board'; // NEW
    }

    function createBoardForTaskModuleState(taskModule) {
        if (taskModuleHasAnyBoard(taskModule)) return taskCommands.runModelUpdate({}, function () { return createSecondaryBoardIn(taskModule); }); // NEW
        const result = taskCommands.ensureBoardTemplateInUpdate(taskModule); // NEW
        return result && result.board ? result.board : result; // NEW
    }

    function cellId(cell) {
        return String(cell && (cell.id || (cell.getId && cell.getId())) || '');
    }

    function readJsonAttr(cell, key, fallback) {
        try {
            const parsed = JSON.parse(getAttr(cell, key) || '');
            return parsed && typeof parsed === 'object' ? parsed : fallback;
        } catch (_) {
            return fallback;
        }
    }

    function writeJsonAttr(cell, key, value) {
        setAttrNoUndo(cell, key, JSON.stringify(value || {}), true);
    }

    function boardDisplayName(board) {
        const raw = getAttr(board, 'label') || (typeof (board && board.value) === 'string' ? board.value : '') || 'Kanban';
        const holder = document && document.createElement ? document.createElement('div') : null;
        if (holder) { const template = document.createElement('template'); template.innerHTML = raw; return String(window.TrellisContentPolicy ? window.TrellisContentPolicy.plainText(raw) : template.content.textContent || '').replace(/\s+/g, ' ').trim() || 'Kanban'; } // CHANGE
        return String(raw || 'Kanban').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() || 'Kanban';
    }

    function normalizeBoardName(board, value) {
        const next = String(value == null ? '' : value).trim();
        return next || defaultBoardNameForRole(getAttr(board, BOARD_ROLE_ATTR)); // NEW: blank board names fall back by board role
    }

    function buildBoardLabelXmlValueForEdit(board) {
        if (!board) return null;
        const value = board.value;
        if (value && value.nodeType === 1) return value.cloneNode(true); // NEW: clone-backed writes preserve undo history values
        const doc = mxUtils.createXmlDocument();
        const node = doc.createElement('object');
        if (typeof value === 'string' && value) node.setAttribute('label', value);
        return node;
    }

    function writeBoardLabelUndoable(board, label) {
        if (!board || !isBoardCell(board)) return '';
        const next = normalizeBoardName(board, label);
        if (boardDisplayName(board) === next) return next;
        const node = buildBoardLabelXmlValueForEdit(board);
        if (!node) return next;
        node.setAttribute('label', next);
        model.beginUpdate();
        try {
            model.setValue(board, node);
        } finally {
            model.endUpdate();
        }
        if (graph.refresh) graph.refresh(board);
        return next;
    }

    function listBoardsInTaskModule(taskModule) {
        const boards = findBoardsIn(taskModule);
        return (boards.main ? [boards.main] : []).concat(boards.secondary || []);
    }

    function listBoardsForGarden(gardenModule, opts) {
        const taskModule = taskModuleForGarden(gardenModule);
        return taskModule ? listBoardsInTaskModule(taskModule) : [];
    }

    function userStateKeyForTaskCounts(gardenModule) {
        const owner=preferences?.context(); return owner?.ready && owner.actor!=='signed-out' ? owner.actor : null; // CHANGE: private read state belongs to the authenticated identity.

    }

    function taskStartYear(card) {
        const parsed = taskPolicy.parseTaskCalendarISO(getAttr(card, 'start') || getAttr(card, 'assigned_day') || '');
        return parsed ? String(parsed.year) : 'unscheduled';
    }

    function collectBoardCards(board) {
        const out = [];
        function visit(cell) {
            immediateChildren(cell).forEach(child => {
                if (isKanbanCard(child)) out.push(child);
                visit(child);
            });
        }
        if (board) visit(board);
        return out;
    }

    function seenCutoffsForBoard(board, viewerKey) {
        const result = {}; // CHANGE: private state never reads the old document attribute.
        const context=preferences?.context({cell:board}); for (const [subject,cutoff] of personalReadCutoffs) { const [documentId,pageId,boardId,year]=JSON.parse(subject); if (documentId===context?.documentId && pageId===context.pageId && boardId===String(board.id)) result[year]=cutoff; } // NEW
        return result; // NEW
    }

    function unseenSummaryForBoard(board, viewerKey) {
        const cutoffs = seenCutoffsForBoard(board, viewerKey);
        const years = new Map();
        let total = 0;
        collectBoardCards(board).forEach(card => {
            const createdAt = Number(getAttr(card, 'createdAt')) || 0;
            if (!createdAt) return;
            const year = taskStartYear(card);
            const cutoff = Number(cutoffs[year]) || 0;
            if (createdAt <= cutoff) return;
            total += 1;
            years.set(year, (years.get(year) || 0) + 1);
        });
        return { total, years };
    }

    function taskBoardUnseenSummaryForGarden(gardenModule) {
        const viewerKey = userStateKeyForTaskCounts(gardenModule);
        if (!viewerKey) return { hidden: true, total: 0, boards: [] };
        const boards = listBoardsForGarden(gardenModule, { ensure: false });
        let total = 0;
        const summaries = boards.map(board => {
            const summary = unseenSummaryForBoard(board, viewerKey);
            total += summary.total;
            const visibleYears = Array.from(summary.years.keys()).filter(year => year !== 'unscheduled').sort();
            return { board, boardId: cellId(board), name: boardDisplayName(board), count: summary.total, years: visibleYears };
        });
        return { hidden: false, total, boards: summaries };
    }

    function cellBoundsInModel(cell) {
        const geo = cell && model.getGeometry ? model.getGeometry(cell) : null;
        if (!geo) return null;
        let x = Number(geo.x) || 0;
        let y = Number(geo.y) || 0;
        let parent = model.getParent ? model.getParent(cell) : null;
        while (parent) {
            const parentGeo = model.getGeometry ? model.getGeometry(parent) : null;
            if (parentGeo) { x += Number(parentGeo.x) || 0; y += Number(parentGeo.y) || 0; } // NEW
            parent = model.getParent ? model.getParent(parent) : null;
        }
        return { x, y, width: Math.max(0, Number(geo.width) || 0), height: Math.max(0, Number(geo.height) || 0) }; // NEW
    }

    function clearTransientUnseenHighlights() {
        transientUnseenHighlightOverlays.forEach(overlay => { overlayViewport.forget(overlay); overlay.remove(); });
        transientUnseenHighlightOverlays.clear();
    }

    function positionUnseenHighlightOverlay(card, overlay) {
        const host = overlay && overlay.parentNode;
        const bounds = getCellVisualBounds(card, host);
        if (!bounds) return false;
        overlayViewport.follow(overlay, bounds, box => {
            overlay.style.left = Math.round(box.x - 3) + 'px';
            overlay.style.top = Math.max(0, Math.round(box.y - 3)) + 'px';
            overlay.style.width = Math.round(box.width + 6) + 'px';
            overlay.style.height = Math.round(box.height + 6) + 'px';
        });
        return true;
    }

    function addUnseenHighlightOverlay(card) {
        const host = ensureTaskControlOverlayHost();
        if (!host || !document || !document.createElement) return;
        const overlay = document.createElement('div');
        overlay.className = 'trellis-task-unseen-created-highlight';
        graph.__trellisOverlayVisibility?.mark(overlay); // NEW: informational overlays must not obstruct manipulation.
        overlay.style.cssText = 'position:absolute;box-sizing:border-box;border:4px solid #FACC15;border-radius:6px;pointer-events:none;background:transparent;z-index:' + GRAPH_OVERLAY_Z.ANNOTATION + ';';
        host.appendChild(overlay);
        if (!positionUnseenHighlightOverlay(card, overlay)) { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); return; }
        transientUnseenHighlightOverlays.set(card, overlay);
    }

    function refreshTransientUnseenHighlightPositions() {
        transientUnseenHighlightOverlays.forEach((overlay, card) => {
            if (!positionUnseenHighlightOverlay(card, overlay) && overlay && overlay.parentNode) { overlay.parentNode.removeChild(overlay); transientUnseenHighlightOverlays.delete(card); }
        });
    }

    function highlightUnseenCards(board, viewerKey, year) {
        clearTransientUnseenHighlights();
        if (!board || !viewerKey) return;
        const cutoffs = seenCutoffsForBoard(board, viewerKey);
        const targetYear = String(year || '');
        collectBoardCards(board).forEach(card => {
            const cardYear = taskStartYear(card);
            if (cardYear !== targetYear && cardYear !== 'unscheduled') return;
            const createdAt = Number(getAttr(card, 'createdAt')) || 0;
            if (!createdAt || createdAt <= (Number(cutoffs[cardYear]) || 0)) return;
            addUnseenHighlightOverlay(card);
        });
    }

    function markBoardYearViewed(board, gardenModule, year) {
        if (graph.__trellisSessionHistory?.busy()) return false; // CHANGE: Undo selection restoration is not a new dashboard visit.
        const viewerKey = userStateKeyForTaskCounts(gardenModule);
        if (!board) return false; // CHANGE
        const y = String(year || '').trim();
        if (!y) return false;
        const owner = preferences?.context({ cell: board }); if (!owner?.ready || owner.actor === 'signed-out') return false; // CHANGE
        if (readOwner !== owner.actor) { personalReadCutoffs.clear(); readOwner=owner.actor; } // NEW
        const through = Date.now(); // NEW: capture before the asynchronous write.
        for (const value of [y, 'unscheduled']) { const subject = readSubject(board, value); if (!subject) continue; personalReadCutoffs.set(subject, through); pendingReadWrites.set(JSON.stringify([owner.actor,subject]), { identityId: owner.actor, generation:owner.sessionGeneration, subject, through }); } // NEW
        void refreshPersonalReads(); // NEW
        return true;
    }

    function fitBoardInViewport(board) {
        if (!board) return;
        if (graph.setSelectionCell) {
            suppressDashboardSeenSelection = true;
            try { graph.setSelectionCell(board); } finally { suppressDashboardSeenSelection = false; }
        }
        const bounds = cellBoundsInModel(board); // CHANGE: task boards are nested inside companion Task modules
        if (bounds && typeof graph.fitWindow === 'function') { graph.fitWindow(bounds, 24); return; }
        if (bounds && typeof graph.scrollRectToVisible === 'function') { graph.scrollRectToVisible(bounds); return; }
        if (typeof graph.fit === 'function') graph.fit(48);
        if (graph.scrollCellToVisible) graph.scrollCellToVisible(board, true);
    }

    function openBoardForGarden(gardenModule, boardId, year) {
        const taskModule = taskModuleForGarden(gardenModule);
        const boards = taskModule ? listBoardsInTaskModule(taskModule) : [];
        const board = boards.find(candidate => cellId(candidate) === String(boardId || '')) || boards[0] || null;
        const viewerKey = userStateKeyForTaskCounts(gardenModule);
        fitBoardInViewport(board);
        if (viewerKey) highlightUnseenCards(board, viewerKey, String(year || ''));
        if (board) markBoardYearViewed(board, gardenModule, year);
        try { window.dispatchEvent(new CustomEvent('trellisTaskBoardSeenStateChanged', { detail: { gardenModuleId: cellId(gardenModule), boardId: cellId(board), year } })); } catch (_) { }
        return board;
    }

    function taskUnseenHighlightCountForTests() {
        return transientUnseenHighlightOverlays.size;
    }

    // -------------------- Dialog commands --------------------
    function showEditCardDialogImpl(card, transitionResolved = false) {
        if (!transitionResolved && graph.__trellisSharing?.transitionEditor) return graph.__trellisSharing.transitionEditor(() => showEditCardDialogImpl(card, true)); // CHANGE // CHANGE: notes are editable on every Kanban card
        if (!card || !isKanbanCard(card)) return;

        const datesEditableAtOpen = canEditCardDates(card);
        const currentRange = datesEditableAtOpen ? getTaskDateRange(card.value) : null;
        const currentNote = getCardNote(card);

        const div = document.createElement('div');
        div.style.padding = '12px';
        div.style.boxSizing = 'border-box';
        div.style.fontFamily = 'Arial, sans-serif';

        const heading = document.createElement('div');
        heading.textContent = 'Edit Card';
        heading.style.fontSize = '16px';
        heading.style.fontWeight = 'bold';
        heading.style.marginBottom = '12px';
        div.appendChild(heading);

        function addRow(labelText, input) {
            const row = document.createElement('div');
            row.style.display = 'flex';
            row.style.alignItems = 'center';
            row.style.gap = '10px';
            row.style.marginBottom = '10px';

            const label = document.createElement('label');
            label.textContent = labelText;
            label.style.width = '85px';
            label.style.flex = '0 0 85px';
            input.style.flex = '1';

            row.appendChild(label);
            row.appendChild(input);
            div.appendChild(row);
        }

        const titleInput = document.createElement('input');
        titleInput.type = 'text';
        titleInput.readOnly = true;
        titleInput.value = getAttr(card, 'title') || 'Task';
        addRow('Title:', titleInput);

        const noteInput = document.createElement('input');
        noteInput.type = 'text';
        noteInput.value = currentNote;
        noteInput.placeholder = 'Short card note';
        addRow('Note:', noteInput);

        const noteFeedback = document.createElement('div');
        noteFeedback.style.margin = '-6px 0 10px 95px';
        noteFeedback.style.fontSize = '12px';
        div.appendChild(noteFeedback);

        const materialUsers = graph.__trellisUsers || window.Trellis?.users;
        const materialOwner = materialUsers?.isProjectOwner?.() && window.trellisInventories?.procurementRead;
        const materialPlan = JSON.parse(getAttr(card,'trellis_material_plan_json') || '[]');
        const recordedUse = JSON.parse(getAttr(card,'trellis_material_usage_json') || '[]');
        const wasDone = !!getAttr(card,'completed') || getAttr(card,'workflow_state') === 'DONE';
        const changingMaterials = materialOwner && !wasDone;
        const canAdjust = materialUsers?.canMoveTask?.(card);
        const amountFields = new Map();
        const materialBox = document.createElement('div');
        materialBox.style.cssText = 'max-height:175px;overflow:auto;display:grid;gap:6px;margin-bottom:8px';
        const lines = document.createElement('div');
        function displayMaterials() {
            lines.replaceChildren();
            for (const line of materialPlan) {
                const row = document.createElement('label');
                row.style.cssText = 'display:flex;gap:8px;align-items:center;margin-bottom:4px';
                const title = document.createElement('span');
                title.style.flex = '1';
                title.textContent = line.name + ' · ' + line.amount + ' ' + line.unit + ' planned';
                row.appendChild(title);
                if (wasDone) {
                    const amount = document.createElement('input');
                    amount.type = 'number'; amount.min = '0'; amount.step = line.unit === 'each' ? '1' : 'any';
                    amount.style.width = '85px'; amount.required = true; amount.disabled = !canAdjust;
                    amount.value = recordedUse.find(r => r.id === line.id)?.amount ?? line.amount;
                    amount.setAttribute('aria-label',line.name + ' amount used');
                    amountFields.set(line.id, amount);
                    row.append('Used',amount);
                } else if (changingMaterials) {
                    const remove = mxUtils.button('Remove',() => {
                        materialPlan.splice(materialPlan.indexOf(line),1);
                        displayMaterials();
                    });
                    row.append(applyTaskButtonStyle(remove,'close'));
                }
                lines.append(row);
            }
        }
        if (materialPlan.length || changingMaterials) {
            materialBox.append(lines); div.appendChild(materialBox); displayMaterials();
        }
        if (changingMaterials) {
            const choose = mxUtils.button('Link material from Stock', async () => {
                choose.disabled = true;
                try {
                    const diagramId = graph.__trellisSharing?.context?.().diagramId || ui.getCurrentFile?.()?.__trellisLibraryProject?.diagramId;
                    const ownerIdentityId = materialUsers.getCurrentUser().portableIdentityId;
                    const year = Number(String(getAttr(card,'start') || getAttr(card,'assigned_day') || '').slice(0,4)) || new Date().getFullYear();
                    const result = await window.trellisInventories.procurementRead({garden:{diagramId,ownerIdentityId},year});
                    if (!choose.isConnected || materialUsers.getCurrentUser()?.portableIdentityId !== ownerIdentityId || !materialUsers.isProjectOwner()) return;
                    const options = document.createElement('select');
                    options.setAttribute('aria-label','Material requirement');
                    options.style.maxWidth = '100%';
                    const available = (result.landscape || []).flatMap(item => item.requirements.filter(r => !r.issue).map(req =>
                        ({ id:req.id, name:item.name, unit:item.unit, amount:req.amount, feature:result.features.find(f => f.key === req.feature)?.name })));
                    options.add(new Option(available.length ? 'Choose a requirement · ' + year : 'Add requirements in Supplies → Stock for ' + year,''));
                    available.forEach((r,index) => options.add(new Option([r.name, r.amount + ' ' + r.unit, r.feature].filter(Boolean).join(' · '), String(index))));
                    options.onchange = () => {
                        if (options.value === '') return;
                        const { id,name,unit,amount } = available[Number(options.value)];
                        if (!materialPlan.some(r => r.id === id)) materialPlan.push({id,name,unit,amount});
                        options.value = ''; displayMaterials();
                    };
                    choose.replaceWith(options);
                } catch (failure) { error.textContent = failure.message; choose.disabled = false; }
            });
            materialBox.appendChild(applyTaskButtonStyle(choose,'add'));
        }
        let seedQuantityInput = null, seedMixInput = null, seedMixSource = null; // NEW
        if (['direct_sowing', 'seedling_starting'].includes(getAttr(card, 'task_type_id'))) { // NEW
            seedQuantityInput = document.createElement('input'); seedQuantityInput.type = 'number'; seedQuantityInput.min = '0'; seedQuantityInput.step = '1'; // NEW
            seedQuantityInput.value = getAttr(card, 'trellis_seed_quantity') || ''; seedQuantityInput.placeholder = 'Use planned requirement'; // NEW
            seedQuantityInput.title = 'Correct the seed count used by this sowing. Blank uses the germination-adjusted planting requirement.'; // NEW
            addRow('Seeds used:', seedQuantityInput); // NEW
            // Corrections on an existing sowing share the same undoable task edit as total usage.
            const mixRaw = getAttr(card, 'trellis_seed_mix_json');
            const workspace = graph.__trellisOwnerWorkspace;
            try {
                const source = getLinkedCellsOf(card).find(cell => getAttr(cell,'plant_id'));
                const garden = source && findGardenModuleAncestor(source);
                const year = Number(String(source && (getAttr(source,'sow_date') || getAttr(source,'indoor_start')) || getAttr(card,'start')).slice(0,4));
                const S = window.TrellisSeedsCore;
                if (workspace && garden && S?.allocationFor && workspace.gardens().includes(garden)) {
                    workspace.assertCurrent();
                    const target = S.portable({plantId:getAttr(source,'plant_id'), varietyId:getAttr(source,'variety_id')},JSON.parse(getAttr(garden,'trellis_references_json') || 'null'));
                    const assigned = S.allocationFor(workspace.snapshot.seeds, year, target);
                    if (assigned) seedMixSource = assigned.source;
                }
            } catch (_) { /* Unavailable private plans do not prevent ordinary task edits. */ }
            if (mixRaw || seedMixSource) {
                const mix = mixRaw && JSON.parse(mixRaw);
                if (mix) seedMixSource = {cropRef:mix.cropRef,varietyRef:mix.varietyRef};
                seedMixInput = document.createElement('input'); seedMixInput.type = 'number'; seedMixInput.min = '0'; seedMixInput.step = '1';
                seedMixInput.value = String(mix?.seeds || 0);
                const label = window.TrellisInventories?.seedName?.(workspace, seedMixSource) || 'Substitute';
                addRow(label + ' (of total):', seedMixInput);
            }
        } // NEW

        let startInput = null;
        let endInput = null;

        if (datesEditableAtOpen && currentRange) { // CHANGE: completed cards receive a note-only dialog
            startInput = document.createElement('input');
            startInput.type = 'date';
            startInput.required = true;
            startInput.value = currentRange.startISO;
            addRow('Start date:', startInput);

            endInput = document.createElement('input');
            endInput.type = 'date';
            endInput.readOnly = true;
            endInput.value = currentRange.endISO;
            addRow('End date:', endInput);
        }

        const dateNote = document.createElement('p'); dateNote.textContent = 'Where the start date is editable, changing it shifts the end by the existing task duration. Completed tasks allow corrections to notes and seed usage.'; dateNote.style.fontSize = '12px'; div.appendChild(dateNote); // NEW: explain available and read-only dates beside the editor fields.

        const error = document.createElement('div');
        error.style.color = 'var(--trellis-red,#b91c1c)'; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        error.style.minHeight = '18px';
        error.style.fontSize = '12px';
        error.style.marginBottom = '8px';
        div.appendChild(error);

        function updateNoteFeedback() {
            const collapsed = String(noteInput.value || '').replace(/\s+/g, ' ').trim();
            const length = Array.from(collapsed).length;
            noteFeedback.textContent = length + '/' + CARD_NOTE_MAX_LENGTH;
            noteFeedback.style.color = length > CARD_NOTE_MAX_LENGTH ? 'var(--trellis-red,#b91c1c)' : 'var(--trellis-surface-muted,#6b7280)'; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        }

        function updateComputedEnd() {
            if (!startInput || !endInput || !currentRange) return null;
            const nextEnd = shiftTaskCalendarISO(startInput.value, currentRange.durationDays);
            endInput.value = nextEnd || '';
            error.textContent = nextEnd ? '' : 'Enter a valid start date.';
            return nextEnd;
        }

        noteInput.addEventListener('input', updateNoteFeedback);
        updateNoteFeedback();
        if (startInput) startInput.addEventListener('input', updateComputedEnd);

        const buttons = document.createElement('div');
        buttons.style.display = 'flex';
        buttons.style.justifyContent = 'flex-end';
        buttons.style.gap = '8px';

        const cancelButton = mxUtils.button('Cancel', function () {
            ui.hideDialog();
        });
        applyTaskButtonStyle(cancelButton, 'close'); // CHANGE: card-edit cancellation uses the red outline.
        let cardEditor = null; // CHANGE
        async function applyCardEdit(saveOptions = {}) { // CHANGE
            const attributes = {};
            if (changingMaterials && JSON.stringify(materialPlan) !== (getAttr(card,'trellis_material_plan_json') || '[]'))
                attributes.trellis_material_plan_json = materialPlan.length ? JSON.stringify(materialPlan) : null;
            if (amountFields.size && canAdjust) {
                if ([...amountFields.values()].some(node => !node.checkValidity())) { error.textContent = 'Enter a valid amount for each material.'; return false; }
                const usage = materialPlan.map(({id,unit}) => ({ id,unit,amount:amountFields.get(id).valueAsNumber }));
                if (JSON.stringify(usage) !== JSON.stringify(recordedUse)) attributes.trellis_material_usage_json = JSON.stringify(usage);
            }
            const notePatch = buildCardNotePatch(card.value, noteInput.value);
            if (notePatch && notePatch.changed) Object.assign(attributes, notePatch.attributes);

            if (seedQuantityInput && seedQuantityInput.value !== (getAttr(card, 'trellis_seed_quantity') || '')) { // NEW
                const value = seedQuantityInput.value; // NEW
                if (value !== '' && (!Number.isSafeInteger(Number(value)) || Number(value) < 0)) { error.textContent = 'Enter a nonnegative whole seed count.'; seedQuantityInput.focus(); return false; } // NEW
                attributes.trellis_seed_quantity = value === '' ? null : String(Number(value)); // NEW
            } // NEW
            if (seedMixInput) {
                const count = seedMixInput.valueAsNumber;
                if (!Number.isSafeInteger(count) || count < 0 || count && (seedQuantityInput.value === '' || count > Number(seedQuantityInput.value))) {
                    error.textContent = 'Enter total seeds used and the number of substitute seeds included in that total.'; return false;
                }
                const mix = count ? JSON.stringify({ ...seedMixSource, seeds: count }) : null;
                if ((getAttr(card,'trellis_seed_mix_json') || null) !== mix) attributes.trellis_seed_mix_json = mix;
            }
            let dateChanged = false;
            if (startInput && currentRange && startInput.value !== currentRange.startISO) {
                const nextEnd = updateComputedEnd();
                if (!nextEnd) {
                    startInput.focus();
                    return false;
                }

                if (!canEditCardDates(card)) { // CHANGE: reject the entire combined save if changed dates are no longer eligible
                    error.textContent = 'This card is no longer eligible for date editing.';
                    return false;
                }

                const datePatch = buildCardDateOverridePatch(card.value, startInput.value);
                if (!datePatch || datePatch.changed === false) {
                    error.textContent = 'The card dates could not be updated.';
                    return false;
                }

                Object.assign(attributes, datePatch.attributes);
                dateChanged = true;
            }

            if (Object.keys(attributes).length === 0) { // NEW: unchanged combined submission is a no-op
                if (saveOptions.closeAfter !== false) ui.hideDialog();
                return true;
            }

            if (!taskCommands.commitCardPatch(card, attributes, { reflow: dateChanged })) {
                error.textContent = 'The card could not be updated.';
                return false;
            }

            if (saveOptions.closeAfter !== false) ui.hideDialog();
            if (currentRange) Object.assign(currentRange, getTaskDateRange(card.value)); return true; // CHANGE
        } // CHANGE
        const saveButton = mxUtils.button('Save', () => cardEditor ? cardEditor.commit() : applyCardEdit()); // CHANGE
        saveButton.title = "Save the edits to this task card."; // CHANGE: explicit action tooltip.
        window.TrellisQuickstartCatalog?.bindSurface(div, 'task-card', { objectId: card.id }); window.TrellisQuickstartCatalog?.bindControls({ 'task-card-identity': titleInput, 'task-card-fields': [noteInput, seedQuantityInput, startInput, endInput], 'task-card-save': [saveButton, error] }); // NEW: semantic guide targets retain native behavior.

        applyTaskButtonStyle(saveButton, 'add');
        buttons.appendChild(cancelButton);
        buttons.appendChild(saveButton);
        div.appendChild(buttons);

        mxEvent.addListener(div, 'keydown', function (evt) {
            if (evt.key === 'Enter') saveButton.click();
            if (evt.key === 'Escape') ui.hideDialog();
        });

        cardEditor = taskDialogs.showTaskManagerDialog(div, 420, (datesEditableAtOpen ? 310 : 230) + (seedMixInput ? 60 : 0) + (materialPlan.length || changingMaterials ? 180 : 0), true, true, {  title: 'Task card', cells: [card], save: applyCardEdit }); // CHANGE
        noteInput.focus();
    }

    function getRepeatSeriesContext(card) { // NEW: resolve menu state from the current board, including year-hidden matches
        const board = findBoardAncestor(card);
        const seriesKey = card ? buildRepeatSeriesKey(card.value) : null;
        if (!board || !seriesKey) return null;

        const matchingRecords = getBoardRepeatRecords(board)
            .filter(record => record.seriesKey === seriesKey);
        const eligibleRecords = matchingRecords.filter(record => !record.yearHidden);
        if (eligibleRecords.length < 2) return null;

        return {
            board,
            cards: matchingRecords.map(record => record.card),
            expanded: matchingRecords.some(record => record.expanded)
        };
    }

    function setRepeatSeriesExpanded(card, expanded) { // CHANGE
        const context = getRepeatSeriesContext(card); if (!context) return false; // NEW
        for (const item of context.cards) setAttrNoUndo(item, REPEAT_EXPANDED_ATTR, expanded ? '1' : null, true); // NEW
        taskPresentation?.refresh(); return true; // NEW
    }

    /** Returns id -> connector visibility for repeats in the linked cards' boards; singletons are omitted. */ // NEW
    function getRepeatLinkVisibility(cards) { // NEW
        const boards = new Set((cards || []).filter(isKanbanCard).map(findBoardAncestor).filter(Boolean)); // NEW
        const records = []; // NEW
        boards.forEach(board => records.push(...getBoardRepeatRecords(board))); // NEW
        return planRepeatSeriesLinkVisibility(records); // NEW
    } // NEW

    /** Reveals an existing occurrence through normal repeat expansion and paging, without changing dates or links. */ // NEW
    function revealLinkedTaskOccurrence(card) { // NEW
        if (!isKanbanCard(card) || isYearHiddenCard(card)) return false; // NEW
        if (isRepeatHiddenCard(card)) taskCommands.setRepeatSeriesExpanded(card, true); // NEW
        const paging = graph.__trellisTaskPagingApi; // NEW
        return !!(paging && paging.revealCard(card)); // NEW
    } // NEW

    function collectBoardCards(board) {
        const cards = [];
        const lanes = boardLanes(board);
        Object.keys(lanes).forEach(laneKey => {
            snapshotLaneCards(lanes[laneKey]).forEach(card => cards.push({ card, laneKey }));
        });
        return cards;
    }

    /** Project authored day agendas without moving cells, changing the selected week, or writing derived attributes. */ // NEW
    function fieldScheduleForTasks(taskCells) { // NEW
        const tasks = new Map(), breaks = [], requested = new Map(), requestedTasks = new Set(taskCells); // NEW
        for (const card of taskCells) { // NEW
            const board = findBoardAncestor(card), day = getAttr(card, TASK_ASSIGNED_DAY_ATTR); // NEW
            if (!board || !parseTaskCalendarISO(day)) continue; // NEW
            if (!requested.has(board)) requested.set(board, new Set()); // NEW
            requested.get(board).add(day); // NEW
        } // NEW
        for (const [board, days] of requested) for (const day of days) { // NEW
            const records = collectBoardCards(board).filter(({ card, laneKey }) => // NEW
                getAttr(card, TASK_ASSIGNED_DAY_ATTR) === day && (isScheduleBreakCard(card) || getEffectiveWorkflowState(card.value, laneKey) !== 'STAGED') // NEW
            ).map(({ card }, index) => ({ ...scheduleRecord(card), fallbackIndex: index }));
            records.sort((a, b) => compareDateScopedScheduleOrderRecords(a, b, day)); // NEW
            const weekStart = getTaskWeekStartISO(day), dayIndex = Math.round((parseTaskCalendarISO(day).dayNumber - parseTaskCalendarISO(weekStart).dayNumber)); // NEW
            const hours = schedulePolicy.resolveWeekWorkHours(getAttr(board, TASK_WORK_HOURS_DEFAULTS_ATTR), getAttr(board, TASK_WORK_HOURS_WEEK_OVERRIDES_ATTR), weekStart); // NEW
            const plan = schedulePolicy.buildStackSchedulePlan(records, hours[dayIndex]); // NEW
            records.forEach((record, order) => { // NEW
                const item = plan.items[order], schedule = { board, assignedDay: day, order, closed: plan.closed, startMinute: plan.closed ? null : item.startMinute, durationMinutes: plan.closed ? null : item.durationMinutes }; // NEW
                if (isScheduleBreakCard(record.cell)) breaks.push({ cell: record.cell, ...schedule }); // NEW
                else if (requestedTasks.has(record.cell)) tasks.set(record.cell, schedule); // NEW: other workers reserve time without contributing exported task metadata.
            }); // NEW
        } // NEW
        return { tasks, breaks }; // NEW
    } // NEW

    function countEndDayCards(board) {
        const selectedDay = getSelectedDay(board);
        return collectBoardCards(board).filter(entry => {
            const state = getEffectiveWorkflowState(entry.card.value, entry.laneKey);
            return isOpenWorkflowState(state) && getAttr(entry.card, TASK_ASSIGNED_DAY_ATTR) === selectedDay;
        }).length;
    }

    function countEndWeekCards(board) {
        const weekStart = getSelectedWeekStart(board);
        return collectBoardCards(board).filter(entry => {
            const state = getEffectiveWorkflowState(entry.card.value, entry.laneKey);
            return isOpenWorkflowState(state) && isTaskDateInWeek(getAttr(entry.card, TASK_ASSIGNED_DAY_ATTR), weekStart);
        }).length;
    }

    function setBoardPlanningView(board, mode, attrs) {
        if (!board) return false;
        runKanbanViewNoUndo(function () {
            model.beginUpdate();
            try {
                if (mode) setAttrNoUndo(board, TASK_VIEW_MODE_ATTR, normalizeTaskViewMode(mode), true);
                Object.entries(attrs || {}).forEach(([key, value]) => setAttrNoUndo(board, key, value, true));
                const weekStart = getSelectedWeekStart(board);
                setAttrNoUndo(board, TASK_SELECTED_DAY_ATTR, clampTaskDayToWeek(getSelectedDay(board), weekStart), true);
                if (!taskPresentation) ensureLanes(board); // CHANGE
                scanAndReflowBoard(board, { insideUpdate: true, scope: getTaskReflowScopeForCommand('boardNavigation') });
            } finally {
                model.endUpdate();
            }
        });
        return true;
    }

    function selectedScheduleLaneForBoard(board) {
        return selectedWeekDayLaneForBoard(board);
    }

    function createBreakCard(parentLane) {
        const board = findBoardAncestor(parentLane);
        const laneKey = getAttr(parentLane, 'lane_key');
        const assignedDay = board ? getVisibleDateForWeekLane(board, laneKey) : null;
        const card = createVertex('', 0, 0, 160, scheduleMinutesToPx(30), BREAK_CARD_STYLE);
        model.add(parentLane, card, model.getChildCount(parentLane));
        setAttrNoUndo(card, 'kanban_card', '1', true);
        setAttrNoUndo(card, TASK_SCHEDULE_BREAK_ATTR, '1', true);
        if (assignedDay) setAttrNoUndo(card, TASK_ASSIGNED_DAY_ATTR, assignedDay, true);
        setAttrNoUndo(card, TASK_SCHEDULE_DURATION_MINUTES_ATTR, '30', true);
        setAttrNoUndo(card, 'title', 'Break', true);
        setAttrNoUndo(card, 'status', getAttr(parentLane, 'status') || parentLane.value || '', true);
        refreshCardLabel(card, true);
        return card;
    }

    function addBreakToSelectedDay(board) {
        const lane = selectedScheduleLaneForBoard(board);
        if (!board || !lane) return false;
        const laneKey = getAttr(lane, 'lane_key');
        const dayWindow = isWeekDayLane(laneKey) ? getBoardWeekWorkHours(board)[getWeekDayIndexForLaneKey(laneKey)] : null;
        if (dayWindow && dayWindow.closed) return false;
        model.beginUpdate();
        try {
            const day=getVisibleDateForWeekLane(board,laneKey), records=sharedScheduleRecords(board,day), added=createBreakCard(lane); records.push({cell:added}); // CHANGE
            persistScheduleLaneOrder(records,day); // NEW: explicit insertion owns its shared day order.
            scanAndReflowBoard(board, { insideUpdate: true, scope: getTaskReflowScopeForCommand('editHours') });
        } finally {
            model.endUpdate();
        }
        return true;
    }

    function saveSelectedWeekDayWorkHours(board, dayIndex, dayWindow) {
        if (!board || dayIndex < 0 || dayIndex >= WEEK_DAY_LANE_KEYS.length) return false;
        return taskTransactions.runModelUpdate({}, function () {
            const changed = persistSelectedWeekDayWorkWindow(board, dayIndex, dayWindow);
            if (changed) scanAndReflowBoard(board, { insideUpdate: true, scope: getTaskReflowScopeForCommand('editHours') });
            return changed;
        });
    }

    function openSelectedWeekDayFromDefaults(board, laneKey) {
        if (!board || !isWeekDayLane(laneKey)) return false;
        const dayIndex = getWeekDayIndexForLaneKey(laneKey);
        const editState = getBoardWeekWorkHourEditState(board);
        const dayWindow = normalizeWorkHourWindow(editState.week[dayIndex]);
        return saveSelectedWeekDayWorkHours(board, dayIndex, Object.assign({}, dayWindow, { closed: false }));
    }

    function closeSelectedWeekDay(board, lane) {
        if (!board || !lane || selectedWeekDayHasVisibleCards(lane)) return false;
        const laneKey = getAttr(lane, 'lane_key');
        if (!isWeekDayLane(laneKey)) return false;
        const dayIndex = getWeekDayIndexForLaneKey(laneKey);
        const editState = getBoardWeekWorkHourEditState(board);
        const dayWindow = normalizeWorkHourWindow(editState.week[dayIndex]);
        return saveSelectedWeekDayWorkHours(board, dayIndex, Object.assign({}, dayWindow, { closed: true }));
    }

    function elevateTaskManagerDialogImpl() { window.TrellisPluginUI?.elevateDialog(ui); }

    function showTaskManagerDialogImpl(node, width, height, modal, closable, editorSpec) {
        if (!node.dataset.quickstartSection) window.TrellisQuickstartCatalog?.bindSurface(node, 'tasks', { objectId: editorSpec?.cells?.[0]?.id }); // CHANGE: retain specialized task and roadmap form ownership.
        node.classList.add('trellis-surfaces'); // NEW: shared surface hierarchy.
        const pageId = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || ''; // CHANGE
        const owner=editorSpec && preferences?.bucket('task-dialog',[],{cell:editorSpec.cells[0]}); // NEW
        const guarded=editorSpec && {...editorSpec,save:editorSpec.save && (options => {owner?.assertOwner();return editorSpec.save(options);})}; // NEW
        const editor = editorSpec && graph.__trellisSharing?.registerObjectForm?.({ ...guarded, element: node, targets: editorSpec.cells.map(cell => JSON.stringify([pageId, String(cell.id)])), discard: () => ui.hideDialog() }); // CHANGE
        const unsubscribe=preferences?.subscribe(reason => { if (!reason.identity || !node.isConnected) return; try {owner?.assertOwner();} catch (_) {editor?.dispose(true);ui.hideDialog();} }); // NEW
        ui.showDialog(node, width, height, modal, closable, () => {unsubscribe?.();editor?.dispose(true);}); // CHANGE
        elevateTaskManagerDialogImpl(); return editor; // CHANGE
    }

    function formatMinuteTimeInput(minutes) {
        const safe = Math.max(0, Math.min(1440, Number(minutes) || 0));
        const hh = String(Math.floor(safe / 60)).padStart(2, '0');
        const mm = String(safe % 60).padStart(2, '0');
        return `${hh}:${mm}`;
    }

    function parseMinuteTimeInput(value, fallback) {
        const match = String(value || '').match(/^(\d{2}):(\d{2})$/);
        if (!match) return fallback;
        const h = Number(match[1]);
        const m = Number(match[2]);
        if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) return fallback;
        return snapScheduleMinutes((h * 60) + m, fallback);
    }

    function showEditHoursDialogImpl(board, transitionResolved = false) {
        if (!transitionResolved && graph.__trellisSharing?.transitionEditor) return graph.__trellisSharing.transitionEditor(() => showEditHoursDialogImpl(board, true)); // CHANGE
        if (!board) return;
        const weekStart = getSelectedWeekStart(board);
        const defaults = normalizeWeekWorkHours(parseJsonObject(getAttr(board, TASK_WORK_HOURS_DEFAULTS_ATTR)));
        const overridesRoot = parseJsonObject(getAttr(board, TASK_WORK_HOURS_WEEK_OVERRIDES_ATTR)) || { schemaVersion: 1, weeks: {} };
        const weeks = overridesRoot.weeks && typeof overridesRoot.weeks === 'object' ? overridesRoot.weeks : {};
        const weekOverrides = normalizeWeekWorkHours(weeks[weekStart], defaults);
        const div = document.createElement('div');
        div.className = 'trellis-task-hours-dialog';
        div.dataset.trellisSurface = 'canvas'; // NEW: shared surface hierarchy.
        div.style.cssText = 'padding:12px;box-sizing:border-box;font:12px Arial,sans-serif;';
        const title = document.createElement('div');
        title.textContent = 'Edit Hours';
        title.style.cssText = 'font-size:16px;font-weight:bold;margin-bottom:10px;';
        div.appendChild(title);
        const rows = [];
        const rowGridCss = 'display:grid;grid-template-columns:110px 78px minmax(136px,1fr) minmax(136px,1fr);gap:8px;align-items:center;';
        function styleTimeInput(input) {
            input.style.cssText = 'width:100%;min-width:136px;box-sizing:border-box;font:12px Arial,sans-serif;';
        }
        function updateClosedRowState(row, closed, start, end) {
            const isClosed = !!closed.checked;
            start.disabled = isClosed;
            end.disabled = isClosed;
            row.style.opacity = isClosed ? '0.72' : '1';
        }
        function addHeaderRow(section) { // CHANGE: each hours group owns its rows.
            const header = document.createElement('div');
            header.style.cssText = rowGridCss + 'font-weight:bold;color:var(--trellis-surface-ink,#374151);margin:0 0 5px;border-bottom:1px solid var(--trellis-surface-border,#d1d5db);padding-bottom:4px;'; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            ['Day', 'Closed', 'Start', 'End'].forEach(text => {
                const cell = document.createElement('div');
                cell.textContent = text;
                header.appendChild(cell);
            });
            section.appendChild(header); // CHANGE
        }
        function addSection(labelText, sourceDays, kind) {
            const section = document.createElement('section'); section.dataset.trellisSurface = 'section'; div.appendChild(section); // NEW
            const label = document.createElement('div');
            label.textContent = labelText;
            label.style.cssText = 'font-weight:bold;margin:12px 0 6px;';
            label.dataset.trellisSurface = 'header'; section.appendChild(label); // CHANGE
            addHeaderRow(section); // CHANGE
            sourceDays.forEach((day, index) => {
                const row = document.createElement('div');
                row.style.cssText = rowGridCss + 'margin-bottom:5px;';
                const name = document.createElement('span');
                name.textContent = KANBAN_LANE_DEFS[5 + index].label;
                const closed = document.createElement('input');
                closed.type = 'checkbox';
                closed.checked = !!day.closed;
                const start = document.createElement('input');
                start.type = 'time';
                start.step = String(SCHEDULE_MINUTE_SNAP * 60);
                start.value = formatMinuteTimeInput(day.startMinute);
                styleTimeInput(start);
                const end = document.createElement('input');
                end.type = 'time';
                end.step = String(SCHEDULE_MINUTE_SNAP * 60);
                end.value = formatMinuteTimeInput(day.endMinute);
                styleTimeInput(end);
                closed.addEventListener('change', function () { updateClosedRowState(row, closed, start, end); });
                updateClosedRowState(row, closed, start, end);
                row.appendChild(name);
                row.appendChild(closed);
                row.appendChild(start);
                row.appendChild(end);
                section.appendChild(row); // CHANGE
                rows.push({ kind, index, closed, start, end, fallback: day });
            });
        }
        addSection('Board defaults', defaults, 'default');
        addSection('Selected week', weekOverrides, 'week');
        const buttons = document.createElement('div');
        buttons.style.cssText = 'display:flex;justify-content:flex-end;gap:8px;margin-top:12px;';
        const cancel = mxUtils.button('Cancel', function () { ui.hideDialog(); });
        let hoursEditor = null; // CHANGE
        function applyWeekHours(saveOptions = {}) { // CHANGE
            const nextDefaults = defaults.slice();
            const nextWeek = weekOverrides.slice();
            rows.forEach(row => {
                const startMinute = parseMinuteTimeInput(row.start.value, row.fallback.startMinute);
                const endMinute = parseMinuteTimeInput(row.end.value, row.fallback.endMinute);
                const target = row.kind === 'default' ? nextDefaults : nextWeek;
                target[row.index] = normalizeWorkHourWindow({ closed: row.closed.checked, startMinute, endMinute });
            }); // CHANGE
            taskCommands.saveBoardWeekWorkHours(board, weekStart, weeks, nextDefaults, nextWeek);
            if (saveOptions.closeAfter !== false) ui.hideDialog(); return true; // CHANGE
        } // CHANGE
        const save = mxUtils.button('Save', () => hoursEditor ? hoursEditor.commit() : applyWeekHours()); // CHANGE
        save.title = "Save this task board's weekly work hours."; // CHANGE: explicit action tooltip.
        applyTaskButtonStyle(cancel, 'close'); // CHANGE: work-hours cancellation uses the red outline.
        applyTaskButtonStyle(save, 'add');
        buttons.appendChild(cancel);
        buttons.appendChild(save);
        div.appendChild(buttons);
        hoursEditor = taskDialogs.showTaskManagerDialog(div, 660, 600, true, true, {  title: 'Board work hours', cells: [board], save: applyWeekHours }); // CHANGE
    }

    function showEditDayHoursDialogImpl(board, laneKey, transitionResolved = false) {
        if (!transitionResolved && graph.__trellisSharing?.transitionEditor) return graph.__trellisSharing.transitionEditor(() => showEditDayHoursDialogImpl(board, laneKey, true)); // CHANGE
        if (!board || !isWeekDayLane(laneKey)) return;
        const dayIndex = getWeekDayIndexForLaneKey(laneKey);
        const editState = getBoardWeekWorkHourEditState(board);
        const day = normalizeWorkHourWindow(editState.week[dayIndex]);
        const div = document.createElement('div');
        div.className = 'trellis-task-day-hours-dialog';
        div.style.cssText = 'padding:12px;box-sizing:border-box;font:12px Arial,sans-serif;';
        const title = document.createElement('div');
        title.textContent = 'Change Hours - ' + KANBAN_LANE_DEFS[5 + dayIndex].label;
        title.style.cssText = 'font-size:16px;font-weight:bold;margin-bottom:10px;';
        div.appendChild(title);
        const row = document.createElement('div');
        row.style.cssText = 'display:grid;grid-template-columns:80px minmax(130px,1fr);gap:8px;align-items:center;margin-bottom:8px;';
        const closedLabel = document.createElement('label');
        closedLabel.textContent = 'Closed';
        const closed = document.createElement('input');
        closed.type = 'checkbox';
        closed.checked = !!day.closed;
        row.appendChild(closedLabel);
        row.appendChild(closed);
        const startLabel = document.createElement('label');
        startLabel.textContent = 'Start';
        const start = document.createElement('input');
        start.type = 'time';
        start.step = String(SCHEDULE_MINUTE_SNAP * 60);
        start.value = formatMinuteTimeInput(day.startMinute);
        const endLabel = document.createElement('label');
        endLabel.textContent = 'End';
        const end = document.createElement('input');
        end.type = 'time';
        end.step = String(SCHEDULE_MINUTE_SNAP * 60);
        end.value = formatMinuteTimeInput(day.endMinute);
        [start, end].forEach(input => { input.style.cssText = 'width:100%;min-width:130px;box-sizing:border-box;font:12px Arial,sans-serif;'; });
        row.appendChild(startLabel);
        row.appendChild(start);
        row.appendChild(endLabel);
        row.appendChild(end);
        function updateClosedState() {
            start.disabled = !!closed.checked;
            end.disabled = !!closed.checked;
            row.style.opacity = closed.checked ? '0.72' : '1';
        }
        closed.addEventListener('change', updateClosedState);
        updateClosedState();
        div.appendChild(row);
        const buttons = document.createElement('div');
        buttons.style.cssText = 'display:flex;justify-content:flex-end;gap:8px;margin-top:12px;';
        const cancel = mxUtils.button('Cancel', function () { ui.hideDialog(); });
        let hoursEditor = null; // CHANGE
        function applyDayHours(saveOptions = {}) { // CHANGE
            const startMinute = parseMinuteTimeInput(start.value, day.startMinute);
            const endMinute = parseMinuteTimeInput(end.value, day.endMinute);
            taskCommands.saveSelectedWeekDayWorkHours(board, dayIndex, normalizeWorkHourWindow({ closed: closed.checked, startMinute, endMinute }));
            if (saveOptions.closeAfter !== false) ui.hideDialog(); return true; // CHANGE
        } // CHANGE
        const save = mxUtils.button('Save', () => hoursEditor ? hoursEditor.commit() : applyDayHours()); // CHANGE
        save.title = "Save work hours for the selected day."; // CHANGE: explicit action tooltip.
        applyTaskButtonStyle(cancel, 'close'); // CHANGE: work-hours cancellation uses the red outline.
        applyTaskButtonStyle(save, 'add');
        buttons.appendChild(cancel);
        buttons.appendChild(save);
        div.appendChild(buttons);
        hoursEditor = taskDialogs.showTaskManagerDialog(div, 360, 210, true, true, {  title: 'Day work hours', cells: [board], save: applyDayHours }); // CHANGE
    }

    function saveBoardWeekWorkHours(board, weekStart, weeks, nextDefaults, nextWeek) {
        if (!board || !parseTaskCalendarISO(weekStart)) return false;
        return taskTransactions.runModelUpdate({}, function () {
            setAttrNoUndo(board, TASK_WORK_HOURS_DEFAULTS_ATTR, serializeWeekWorkHours(nextDefaults), true);
            const nextWeeks = weeks && typeof weeks === 'object' ? weeks : {};
            nextWeeks[weekStart] = { schemaVersion: 1, days: normalizeWeekWorkHours(nextWeek) };
            setAttrNoUndo(board, TASK_WORK_HOURS_WEEK_OVERRIDES_ATTR, JSON.stringify({ schemaVersion: 1, weeks: nextWeeks }), true);
            scanAndReflowBoard(board, { insideUpdate: true, scope: getTaskReflowScopeForCommand('editHours') });
            return true;
        });
    }

    function endDay(board) {
        const selectedDay = getSelectedDay(board);
        let changed = false;
        model.beginUpdate();
        try {
            collectBoardCards(board).forEach(entry => {
                const state = getEffectiveWorkflowState(entry.card.value, entry.laneKey);
                if (!isOpenWorkflowState(state) || getAttr(entry.card, TASK_ASSIGNED_DAY_ATTR) !== selectedDay) return;
                const patch = buildIncompletePatch(entry.card.value, selectedDay);
                if (patch) changed = applyCardPatchInsideUpdate(entry.card, patch.attributes) || changed;
            });
            if (changed) scanAndReflowBoard(board, { insideUpdate: true, scope: getTaskReflowScopeForCommand('workflow') });
        } finally {
            model.endUpdate();
        }
        return changed;
    }

    function endWeek(board) {
        const weekStart = getSelectedWeekStart(board);
        let changed = false;
        model.beginUpdate();
        try {
            collectBoardCards(board).forEach(entry => {
                const state = getEffectiveWorkflowState(entry.card.value, entry.laneKey);
                const assignedDay = getAttr(entry.card, TASK_ASSIGNED_DAY_ATTR);
                if (!isOpenWorkflowState(state) || !isTaskDateInWeek(assignedDay, weekStart)) return;
                const patch = buildIncompletePatch(entry.card.value, assignedDay);
                if (patch) changed = applyCardPatchInsideUpdate(entry.card, patch.attributes) || changed;
            });
            if (changed) scanAndReflowBoard(board, { insideUpdate: true, scope: getTaskReflowScopeForCommand('workflow') });
        } finally {
            model.endUpdate();
        }
        return changed;
    }

    function applyCardWorkflowAction(card, action) {
        return applyCardWorkflowActions([card], action) > 0;
    }

    function buildCardWorkflowContext(board) {
        return {
            mode: getBoardViewMode(board),
            selectedDay: getSelectedDay(board),
            selectedWeekStart: getSelectedWeekStart(board),
            today: todayISO()
        };
    }

    function uniqueKanbanCards(cells) {
        const out = [];
        const seen = new Set();
        for (const cell of (cells || [])) {
            const id = cell && (cell.id || (cell.getId && cell.getId()));
            if (!id || seen.has(id) || !model.isVertex(cell) || !isWorkflowActionCard(cell)) continue;
            seen.add(id);
            out.push(cell);
        }
        return out;
    }

    function selectedKanbanCards() {
        return uniqueKanbanCards(getSelectionCellsList());
    }

    function getAssignmentSelectionContext(cards) {
        const selected = uniqueKanbanCards(cards);
        const raw = getSelectionCellsList();
        if (!selected.length || raw.length !== selected.length || selected.some(isScheduleBreakCard)) return null;
        const board = findBoardAncestor(selected[0]);
        if (!board || getBoardViewMode(board) !== 'WEEK' || selected.some(card => findBoardAncestor(card) !== board)) return null;
        return { board, cards: selected, ...assignmentRoster(board) };
    }

    function applyTaskAssignmentSets(cards, nextIdsByCard, nextTeamsByCard) { // NEW: one undoable transaction for single or bulk assignment
        const context = getAssignmentSelectionContext(cards);
        if (!context || !nextIdsByCard || typeof nextIdsByCard.get !== 'function') return 0;
        const changes = [];
        for (const card of context.cards) {
            const attributes = {};
            for (const [key, next] of [[TASK_ASSIGNEE_ROLE_IDS_ATTR, nextIdsByCard], [TASK_ASSIGNEE_TEAM_IDS_ATTR, nextTeamsByCard]]) {
                if (!next?.has(card)) continue;
                const serialized = serializeTaskAssigneeRoleIds(next.get(card));
                if (serialized !== serializeTaskAssigneeRoleIds(getAttr(card, key))) attributes[key] = serialized;
            }
            if (Object.keys(attributes).length) changes.push({ card, attributes });
        }
        if (!changes.length) return 0; // NEW: a no-op draft creates no undo transaction
        return runTrellisHistoryTransaction({ category: "Assignments", action: "assign", origin: "Garden_Task_Manager", title: "Update task assignments", affectedCellIds: historyCellIds(changes.map(entry => entry.card)) }, function () {
            model.beginUpdate();
            try {
                changes.forEach(entry => model.setValue(entry.card, cloneCardValueWithAttributes(entry.card, entry.attributes)));
            } finally {
                model.endUpdate();
            }
            return changes.length;
        });
    }

    function confirmMaterialUsage(cards, commit) {
        const dialog = document.createElement('dialog');
        dialog.style.cssText = 'max-width:min(92vw,480px);border:1px solid var(--trellis-surface-border,#ddd);border-radius:8px;padding:20px;background:var(--trellis-surface-base,#fffdfa);color:var(--trellis-surface-ink,#332f28)';
        const title = document.createElement('h3'); title.textContent = 'Complete work'; dialog.append(title);
        const form = document.createElement('form'), fields = new Map();
        for (const card of cards) {
            if (getAttr(card,'completed') || getAttr(card,'workflow_state') === 'DONE') continue;
            const plan = JSON.parse(getAttr(card,'trellis_material_plan_json') || '[]');
            if (!plan.length) continue;
            const group = document.createElement('fieldset'), legend = document.createElement('legend');
            legend.textContent = getAttr(card,'title') || getAttr(card,'label') || 'Task';
            group.appendChild(legend);
            const entries = plan.map(({id,unit,name,amount}) => {
                const label = document.createElement('label'), input = document.createElement('input');
                label.style.cssText = 'display:grid;gap:4px;margin:8px 0';
                label.textContent = name + ' · ' + amount + ' ' + unit + ' planned';
                input.type = 'number'; input.min = '0'; input.step = unit === 'each' ? '1':'any';
                input.required = true; input.value = amount;
                label.append('Amount used (' + unit + ')',input); group.append(label);
                return {id,unit,input};
            });
            fields.set(card,entries); form.append(group);
        }
        const cancel = document.createElement('button'), accept = document.createElement('button');
        cancel.type = 'button'; cancel.textContent = 'Cancel'; cancel.onclick = () => dialog.close();
        accept.type = 'submit'; accept.textContent = 'Mark done'; accept.className = 'geBtn gePrimaryBtn';
        form.append(applyTaskButtonStyle(cancel,'close'),applyTaskButtonStyle(accept,'add'));
        form.onsubmit = event => {
            event.preventDefault();
            const usage = new Map();
            for (const [card,entries] of fields) usage.set(card,entries.map(({ id,unit,input }) => ({ id,unit,amount:input.valueAsNumber })));
            dialog.close(); commit(usage);
        };
        dialog.append(form); dialog.addEventListener('close', () => dialog.remove());
        document.body.append(dialog); dialog.showModal();
    }

    function applyCardWorkflowActions(cards, action, skipAlertPrompt = false, sowing = null, usage = null) { // CHANGE
        const selected = uniqueKanbanCards(cards);
        if (action === 'DONE' && !usage && selected.some(card => getAttr(card,'trellis_material_plan_json') && !getAttr(card,'completed') && getAttr(card,'workflow_state') !== 'DONE')) {
            confirmMaterialUsage(selected, values => taskCommands.applyCardWorkflowActions(cards, action, skipAlertPrompt, sowing, values));
            return 0;
        }
        if (action === 'DONE' && !skipAlertPrompt && graph.__trellisObservations?.confirmCompletion(selected, () => taskCommands.applyCardWorkflowActions(cards, action, true, sowing, usage))) return 0; // NEW
        const affectedBoards = new Map();
        let changedCount = 0;
        if (!selected.length) return 0;
        model.beginUpdate();
        try {
            selected.forEach(card => {
                const board = findBoardAncestor(card);
                if (!board) return;
                const patch = buildWorkflowPatch(card.value, action, buildCardWorkflowContext(board));
                if (!patch || !patch.attributes) return;
                if (usage?.has(card)) patch.attributes.trellis_material_usage_json = JSON.stringify(usage.get(card));
                if (sowing && selected.length === 1 && (action === 'DONE' || action === 'TODO')) {
                    patch.attributes.trellis_seed_quantity = sowing.trellis_seed_quantity;
                    patch.attributes.trellis_seed_mix_json = sowing.trellis_seed_mix_json;
                    if (action === 'DONE' && sowing.completed) patch.attributes.completed = sowing.completed;
                    if (Object.hasOwn(sowing, CARD_NOTE_ATTR)) patch.attributes[CARD_NOTE_ATTR] = sowing[CARD_NOTE_ATTR];
                }
                if (applyCardPatchInsideUpdate(card, patch.attributes)) {
                    changedCount += 1;
                    affectedBoards.set(board.id || board.getId && board.getId() || changedCount, board);
                }
            });
            affectedBoards.forEach(board => scanAndReflowBoard(board, { insideUpdate: true, scope: getTaskReflowScopeForCommand('workflow') }));
        } finally {
            model.endUpdate();
        }
        return changedCount;
    }

    function selectionIsOnlyStagedWorkflowCards(cards) {
        const raw = getSelectionCellsList();
        if (!cards || !cards.length || raw.length !== cards.length) return false;
        return cards.every(card => laneKeyOfCard(card) === 'TODO_STAGED');
    }

    function selectionIsOnlyWeekDayLaneCards(cards) {
        const raw = getSelectionCellsList();
        if (!cards || !cards.length || raw.length !== cards.length) return false;
        return cards.every(card => isWeekDayLane(laneKeyOfCard(card)));
    }

    function applyStagedStartDateAllocation(cards) {
        const selected = uniqueKanbanCards(cards).filter(card => laneKeyOfCard(card) === 'TODO_STAGED');
        const affectedBoards = new Map();
        let changedCount = 0;
        if (!selected.length) return 0;
        model.beginUpdate();
        try {
            selected.forEach(card => {
                const board = findBoardAncestor(card);
                if (!board) return;
                const patch = buildStagedStartDateAllocationPatch(card.value, buildCardWorkflowContext(board));
                if (!patch || !patch.attributes) return;
                if (applyCardPatchInsideUpdate(card, patch.attributes)) {
                    changedCount += 1;
                    affectedBoards.set(board.id || board.getId && board.getId() || changedCount, board);
                }
            });
            affectedBoards.forEach(board => scanAndReflowBoard(board, { insideUpdate: true, scope: getTaskReflowScopeForCommand('workflow') }));
        } finally {
            model.endUpdate();
        }
        return changedCount;
    }

    function applyBulkCardEdit(cards, opts) {
        const selected = uniqueKanbanCards(cards);
        const options = opts || {};
        const affectedBoards = new Map();
        const result = { changed: 0, noteChanged: 0, dateChanged: 0, dateSkipped: 0 };
        if (!selected.length || (!options.replaceNote && !options.setStartDate)) return result;
        model.beginUpdate();
        try {
            selected.forEach(card => {
                const attributes = {};
                let dateChangedForCard = false;
                if (options.replaceNote) {
                    const notePatch = buildCardNotePatch(card.value, options.note);
                    if (notePatch && notePatch.changed) {
                        Object.assign(attributes, notePatch.attributes);
                        result.noteChanged += 1;
                    }
                }
                if (options.setStartDate) {
                    if (!canEditCardDates(card)) {
                        result.dateSkipped += 1;
                    } else {
                        const datePatch = buildCardDateOverridePatch(card.value, options.startDate);
                        if (datePatch && datePatch.changed !== false && datePatch.attributes) {
                            Object.assign(attributes, datePatch.attributes);
                            dateChangedForCard = true;
                            result.dateChanged += 1;
                        }
                    }
                }
                if (Object.keys(attributes).length === 0) return;
                if (applyCardPatchInsideUpdate(card, attributes)) {
                    result.changed += 1;
                    if (!dateChangedForCard) updateBadgeForLane(card, laneKeyOfCard(card), true);
                    if (dateChangedForCard) {
                        const board = findBoardAncestor(card);
                        if (board) affectedBoards.set(board.id || board.getId && board.getId() || result.changed, board);
                    }
                }
            });
            affectedBoards.forEach(board => scanAndReflowBoard(board, { insideUpdate: true, scope: getTaskReflowScopeForCommand('dateEdit') }));
        } finally {
            model.endUpdate();
        }
        return result;
    }

    function resetCardDatesForCards(cards) {
        const selected = uniqueKanbanCards(cards);
        const affectedBoards = new Map();
        let changedCount = 0;
        if (!selected.length) return 0;
        model.beginUpdate();
        try {
            selected.forEach(card => {
                if (!hasCardDateOverride(card)) return;
                const patch = buildCardDateResetPatch(card.value);
                if (!patch) return;
                if (applyCardPatchInsideUpdate(card, patch)) {
                    changedCount += 1;
                    const board = findBoardAncestor(card);
                    if (board) affectedBoards.set(board.id || board.getId && board.getId() || changedCount, board);
                }
            });
            affectedBoards.forEach(board => scanAndReflowBoard(board, { insideUpdate: true, scope: getTaskReflowScopeForCommand('dateEdit') }));
        } finally {
            model.endUpdate();
        }
        return changedCount;
    }

    /** Planning sources are explicit planting links, never whichever object happens to be selected. */ // NEW
    function taskPlanningSeriesInfo(card) { // CHANGE
        const sources = getLinkedCellsOf(card).filter(cell => getAttr(cell, 'tiler_group') === '1' && getLinkSet(cell).has(String(card.id))); // CHANGE: only reciprocal links can authorize a source-rule edit.
        const source = sources.length === 1 ? sources[0] : null; // CHANGE
        const ruleId = getAttr(card, 'scheduler_rule_id'); // CHANGE
        const cards = source && ruleId ? getLinkedCellsOf(source).filter(cell => isKanbanCard(cell) && getAttr(cell, 'scheduler_rule_id') === ruleId && getLinkSet(cell).has(String(source.id))) : []; // CHANGE
        let rule = null; // CHANGE
        try { const matches = JSON.parse(getAttr(source, 'task_template_json') || '{}').rules?.filter(item => item.id === ruleId) || []; if (matches.length === 1) rule = matches[0]; } catch (_) { /* A legacy source may need scheduler resolution. */ } // CHANGE
        return { source, rule, ruleId, cards, recurring: !!source && !!ruleId && (rule?.repeatMode === 'interval' || rule?.repeat === true || cards.length > 1), // CHANGE
            reason: !source ? 'A series change needs one linked planting.' : !ruleId ? 'The source rule is unknown.' : '' }; // CHANGE
    } // CHANGE

    function canEditTaskPlanning(card) { // NEW
        const users = graph.__trellisUsers || window.Trellis?.users; // CHANGE
        return !!card && model.getCell(card.id) === card && isKanbanCard(card) && !isCompletedPlanningTask(card.value) // CHANGE
            && (!graph.isEnabled || graph.isEnabled()) && (!users?.canEditTaskDetails || users.canEditTaskDetails(card)); // CHANGE
    } // CHANGE

    /** Tasks can live in a linked Task Module, outside the garden's graph ancestry. */ // NEW
    function gardenForPlanningTask(card) { // CHANGE
        const sources = getLinkedCellsOf(card).filter(cell => getAttr(cell, 'tiler_group') === '1'); // CHANGE
        const gardens = new Set(sources.map(findGardenModuleAncestor).filter(Boolean)); // CHANGE
        if (gardens.size === 1) return [...gardens][0]; // CHANGE
        if (gardens.size > 1) return null; // CHANGE
        const board = findBoardAncestor(card), matches = []; // CHANGE
        const root = model.getRoot(); // CHANGE
        (function visit(cell) { // CHANGE
            if (!cell) return; // CHANGE
            if (isGardenModule(cell) && listBoardsForGarden(cell).includes(board)) matches.push(cell); // CHANGE
            immediateChildren(cell).forEach(visit); // CHANGE
        })(root); // CHANGE
        return matches.length === 1 ? matches[0] : findGardenModuleAncestor(card); // CHANGE
    } // CHANGE

    function listEquipmentPlanningTasks(garden) { // NEW
        const users = graph.__trellisUsers || window.Trellis?.users; // CHANGE
        return [...new Set(listBoardsForGarden(garden).flatMap(board => collectBoardCards(board).map(entry => entry.card)))].filter(card => !isScheduleBreakCard(card) && !isCompletedPlanningTask(card.value) // CHANGE
            && (!users?.canReadCell || users.canReadCell(card)) && gardenForPlanningTask(card) === garden); // CHANGE
    } // CHANGE

    /** Prepare detached task values and estimates before opening a single undoable transaction. */ // NEW
    function prepareTaskPlanningValue(card, patch, series, editedCard, inheritedTypeId) { // CHANGE
        const overrides = { ...readTaskPlanningOverride(card.value) }, attributes = {}; // CHANGE
        for (const key of ['taskTypeId', 'equipmentIds']) { // CHANGE
            if (!Object.prototype.hasOwnProperty.call(patch, key)) continue; // CHANGE
            if (series && card !== editedCard && Object.prototype.hasOwnProperty.call(overrides, key)) continue; // CHANGE
            if (series || key === 'taskTypeId' && patch[key] === null) delete overrides[key]; else overrides[key] = patch[key]; // CHANGE
            attributes[key === 'taskTypeId' ? 'task_type_id' : 'task_equipment_ids'] = key === 'taskTypeId' ? patch[key] ?? inheritedTypeId : patch[key] == null ? null : JSON.stringify(patch[key]); // CHANGE
        } // CHANGE
        if (!Object.keys(attributes).length && card !== editedCard) return null; // CHANGE
        attributes.task_planning_override_json = JSON.stringify(overrides); // CHANGE
        if (card === editedCard && Object.prototype.hasOwnProperty.call(patch, 'quantityValue')) { // CHANGE
            attributes.task_quantity_basis = patch.quantityBasis; attributes.task_quantity_value = String(patch.quantityValue); // CHANGE
        } // CHANGE
        const equipment = graph.__trellisEquipment; // CHANGE
        const detached = Object.create(card); detached.value = cloneCardValueWithAttributes(card, attributes); // CHANGE
        const result = equipment.recommendForTask(detached, equipment.planningGarden(card)); // CHANGE
        if (Object.prototype.hasOwnProperty.call(attributes, 'task_type_id') && !result.context.taskType) throw new Error('This task type is unavailable in an affected task’s reference version.'); // CHANGE
        if (Object.prototype.hasOwnProperty.call(attributes, 'task_equipment_ids') && Array.isArray(patch.equipmentIds)) { // CHANGE
            const existing = readTaskPlanningOverride(card.value); // NEW: stale saved IDs remain removable without blocking unrelated additions.
            const existingIds = equipment.readEquipmentIds(Object.prototype.hasOwnProperty.call(existing, 'equipmentIds') ? existing.equipmentIds : getAttr(card, 'task_equipment_ids')) || []; // NEW
            if (patch.equipmentIds.some(id => !existingIds.includes(id) && !result.context.inventory.some(eq => eq.id === id))) throw new Error('A selected tool is unavailable in an affected task’s reference version.'); // CHANGE
        } // NEW
        const inputs = scheduleInputs(detached, result);
        if (!sameScheduleInputs(scheduleInputs(card), inputs)) Object.assign(attributes, updatedBooking(card, inputs));
        if (result.estimate.estimatedHours != null) attributes.task_estimated_hours = String(result.estimate.estimatedHours); // CHANGE
        attributes.task_equipment_estimate_note = result.estimate.estimatedHours == null ? 'Previous estimate retained: ' + result.estimate.problems.join(' ') : result.estimate.problems.join(' ') || null; // CHANGE
        return { card, next: cloneCardValueWithAttributes(card, attributes) };
    } // CHANGE

    /** Reconciliation recalculates authored equipment choices, leaving manually entered estimates alone otherwise. */ // NEW
    function refreshSelectedToolEstimate(card) { // CHANGE
        if (!graph.__trellisEquipment || isCompletedPlanningTask(card.value)) return; // CHANGE
        if (!Object.keys(readTaskPlanningOverride(card.value)).length && getAttr(card, 'task_equipment_ids') == null) return; // CHANGE
        try { // CHANGE
            const prepared = prepareTaskPlanningValue(card, {}, false, card); // CHANGE
            if (prepared && prepared.next.outerHTML !== card.value.outerHTML) model.setValue(card, prepared.next); // CHANGE
        } catch (error) { // CHANGE
            model.setValue(card, cloneCardValueWithAttributes(card, { task_equipment_estimate_note: 'Previous estimate retained: ' + error.message })); // CHANGE
        } // CHANGE
    } // CHANGE

    // Encoding and board reflow can replace XML or recalculate these display fields.
    // Keep an independent baseline so in-place edits are also detected.
    function taskPlanningSnapshot(card) {
        const snapshot = cloneTaskDisplayData(card.value);
        for (const name of ['label', 'badge', 'badges_html', REPEAT_HIDDEN_ATTR, REPEAT_BADGE_ATTR]) {
            snapshot?.removeAttribute?.(name);
        }
        return snapshot;
    }

    const taskUpdatedMessage = 'This task was updated while you were editing. Reopen it to review the latest changes.';

    function applyTaskPlanningChange(card, patch, scope = 'occurrence') {
        return saveTaskPlanningChange(card, patch, scope);
    }

    /** Overlay saves additionally require the same live selection throughout asynchronous preparation. */
    async function saveTaskPlanningChange(card, patch, scope, validateDraft) {
        if (!canEditTaskPlanning(card)) throw new Error('You cannot edit planning details for this task.'); // CHANGE
        if (!graph.__trellisEquipment) throw new Error('Equipment planning is unavailable.'); // CHANGE
        const allowed = ['taskTypeId', 'equipmentIds', 'quantityBasis', 'quantityValue']; // CHANGE
        if (!patch || Object.keys(patch).some(key => !allowed.includes(key))) throw new Error('Unsupported task planning change.'); // CHANGE
        if (patch.taskTypeId != null && (typeof patch.taskTypeId !== 'string' || !patch.taskTypeId.trim())) throw new Error('Choose a task type.'); // CHANGE
        if (Object.prototype.hasOwnProperty.call(patch, 'equipmentIds') && patch.equipmentIds !== null && (!Array.isArray(patch.equipmentIds) || patch.equipmentIds.some(id => typeof id !== 'string' || !id.trim()))) throw new Error('Choose valid tools.'); // CHANGE
        if (patch.equipmentIds) patch = { ...patch, equipmentIds: [...new Set(patch.equipmentIds)] }; // CHANGE
        if (Object.prototype.hasOwnProperty.call(patch, 'quantityValue') && (!Number.isFinite(Number(patch.quantityValue)) || Number(patch.quantityValue) < 0 || !['plants', 'm2', 'row_meters', 'beds', 'harvest_kg', 'tasks', 'irrigation_zones'].includes(patch.quantityBasis))) throw new Error('Enter a non-negative job quantity and a supported unit.'); // CHANGE
        const series = scope === 'series', info = taskPlanningSeriesInfo(card); // CHANGE
        if (series && (info.reason || !info.recurring)) throw new Error(info.reason || 'This task has no recurring source rule.'); // CHANGE
        const users = graph.__trellisUsers || window.Trellis?.users; // CHANGE
        const actor = users?.getCurrentUser?.()?.id, root = model.getRoot(), commandOwner=preferences?.bucket('task-planning-command',[],{cell:card}); // CHANGE: capture portable ownership before asynchronous preparation. // CHANGE
        const affected = series ? info.cards.filter(item => !isCompletedPlanningTask(item.value)) : [card]; // CHANGE
        if (!affected.includes(card)) affected.push(card); // CHANGE
        if (affected.some(item => !canEditTaskPlanning(item))) throw new Error('You need task-detail permission for every affected occurrence.'); // CHANGE
        if (series && users?.canManagePlanting && !users.canManagePlanting(info.source)) throw new Error('You cannot edit the source planting.'); // CHANGE
        const before = new Map(affected.map(item => [item, taskPlanningSnapshot(item)]));
        const sourceBefore = series && cloneTaskDisplayData(info.source.value);
        const members = series && new Set(info.cards);
        function validateCommand() {
            validateDraft?.();
            commandOwner?.assertOwner();
            const currentUsers = graph.__trellisUsers || window.Trellis?.users;
            if (graph.getModel() !== model || root !== model.getRoot() || actor !== currentUsers?.getCurrentUser?.()?.id) {
                throw new Error('The active user or document changed. Reopen this view.');
            }
            for (const [item, snapshot] of before) {
                if (model.getCell(item.id) !== item || !taskDisplayEqual(snapshot, taskPlanningSnapshot(item))) throw new Error(taskUpdatedMessage);
                if (!canEditTaskPlanning(item)) throw new Error('You need task-detail permission for every affected occurrence.');
            }
            if (!series) return;
            const current = taskPlanningSeriesInfo(card);
            if (current.source !== info.source || model.getCell(info.source.id) !== info.source ||
                !taskDisplayEqual(sourceBefore, info.source.value) || current.cards.length !== info.cards.length ||
                current.cards.some(item => !members.has(item))) {
                throw new Error('The recurring series changed. Open the selection again.');
            }
            if (currentUsers?.canManagePlanting && !currentUsers.canManagePlanting(info.source)) throw new Error('You cannot edit the source planting.');
        }
        const sourceChange = series ? await window.USL?.scheduler?.taskPlanning?.prepareSeries(info.source, card, patch) : null; // CHANGE
        if (series && !sourceChange) throw new Error('The scheduler cannot update this source rule.'); // CHANGE
        if (series) validateCommand();
        let inheritedTypeId; // NEW
        if (Object.prototype.hasOwnProperty.call(patch, 'taskTypeId') && patch.taskTypeId === null) { // CHANGE
            const rule = series ? JSON.parse(sourceChange.templateJson).rules.find(rule => rule.id === info.ruleId) : info.rule; // CHANGE
            if (!rule) throw new Error('The source task type is unavailable.'); // CHANGE
            inheritedTypeId = window.USL?.scheduler?.taskPlanning?.resolveType?.(rule) || rule.taskTypeId; // CHANGE
            if (!inheritedTypeId) throw new Error('The source task type is unavailable.'); // CHANGE
        } // CHANGE
        const values = affected.map(item => prepareTaskPlanningValue(item, patch, series, card, inheritedTypeId)).filter(Boolean); // CHANGE
        const commit = () => {
            validateCommand();
            return runTrellisHistoryTransaction({ category: 'Tasks', action: 'planning', origin: 'Garden_Task_Manager', title: series ? 'Change task series planning' : 'Change task planning', affectedCellIds: values.map(item => item.card.id) }, () => taskTransactions.runModelUpdate({}, () => { // CHANGE
                const edit = model.currentEdit, start = edit?.changes?.length || 0; // CHANGE
                try { // CHANGE
                    if (series) model.setValue(info.source, cloneCardValueWithAttributes(info.source, { task_template_json: sourceChange.templateJson })); // CHANGE
                    values.forEach(item => { model.setValue(item.card, item.next); graph.refresh(item.card); }); // CHANGE
                    return true; // CHANGE
                } catch (error) { // CHANGE
                    if (edit?.changes) for (const change of edit.changes.splice(start).reverse()) change.execute(); // CHANGE
                    throw error; // CHANGE
                } // CHANGE
            })); // CHANGE
        }; // CHANGE
        const editContext = graph.__trellisEditContext || window.TrellisEditContext?.install(ui); // CHANGE
        const result = editContext ? editContext.run('manual', { id: 'task-planning:' + card.id, title: 'Task planning', manualSources: [card], cells: () => series ? [info.source, ...affected] : affected, deferredValue: false, retry: () => graph.setSelectionCell(card) }, commit) : commit(); // CHANGE
        if (result === false) throw new Error('A related editor is active. Close it and save this selection again.'); // CHANGE
        return result; // CHANGE
    } // CHANGE

    function createTaskCommandRuntime({ boardLayout, transactions }) { // CHANGE: command seam for UI, events, and menu entrypoints
        function replaceTasks(targetGroupId, tasks, opts) {
            return replaceTasksPreservingAssignments(targetGroupId, tasks, opts);
        }

        function createFootprintTasks(replacement, options, focusCreated) {
            // A new planting has no assignment history to reconcile, even for identical recipe keys.
            const group = model.getCell(replacement.targetGroupId);
            if (!options.insideUpdate || !isTilerGroup(group) || getLinkSet(group).size) {
                throw new Error('The new planting already has links. Reopen the scheduler and try again.');
            }
            const created = createTasks(replacement.tasks, group.id, { insideUpdate: true, focusCreated });
            const links = getLinkSet(group);
            if (created.length !== replacement.tasks.length || links.size !== created.length) {
                throw new Error('Could not create all planting tasks. Check the garden task board and try again.');
            }
            for (const { cellId } of created) {
                const card = model.getCell(cellId);
                const sources = card && getLinkSet(card);
                if (!links.has(cellId) || !sources || sources.size !== 1 || !sources.has(group.id)) {
                    throw new Error('A generated task could not be linked exclusively to the new planting. Review its tasks and retry.');
                }
            }
            return created;
        }

        function applySchedulerTaskReplacement(detail, opts) {
            const replacement = normalizeTaskReplacementDetail(detail);
            const options = opts || {};
            const focusCreated = options.focusCreated === true; // NEW: scheduler-origin replacements preserve the current viewport by default
            if ((replacement.mode !== 'replace' && replacement.mode !== 'sync') || !replacement.targetGroupId) return null;
            if (options.fromFootprint) return createFootprintTasks(replacement, options, focusCreated);
            if (replacement.mode === 'sync') return applyDifferentialTaskSync({ targetGroupId: replacement.targetGroupId, tasks: replacement.tasks, insideUpdate: !!options.insideUpdate, focusCreated });
            return replaceTasks(replacement.targetGroupId, replacement.tasks, { insideUpdate: !!options.insideUpdate, focusCreated });
        }

        function ensureBoardTemplateInUpdate(containerVertex) {
            return transactions.runModelUpdate({}, function () {
                return boardLayout.ensureBoardTemplateIn(containerVertex, { insideUpdate: true });
            });
        }

        const commands = { // CHANGE: the command seam owns editor mutation boundaries.
            runModelUpdate: transactions.runModelUpdate,
            createTasks,
            removeTasksLinkedOnlyTo,
            replaceTasks,
            applySchedulerTaskReplacement,
            applyDifferentialTaskSync,
            commitCardPatch,
            applyTaskPlanningChange, // NEW
            applyCardDateOverride,
            resetCardDates,
            resetCardDatesForCards,
            setCardNote,
            clearCardNote,
            setRepeatSeriesExpanded,
            setBoardPlanningView,
            saveBoardWeekWorkHours,
            saveSelectedWeekDayWorkHours,
            openSelectedWeekDayFromDefaults,
            closeSelectedWeekDay,
            endDay,
            endWeek,
            addBreakToSelectedDay,
            applyCardWorkflowAction,
            applyCardWorkflowActions,
            applyTaskAssignmentSets, // CHANGE: assignment forms share the same ownership boundary.
            applyStagedStartDateAllocation,
            addSelectedBacklogCards, // NEW
            removeSelectedBacklogCards, // NEW
            clearSelectedBacklog, // NEW
            useStagedBacklog, // NEW
            applyBulkCardEdit,
            scanAndReflowBoard,
            scanAllBoards,
            ensureBoardTemplateIn: boardLayout.ensureBoardTemplateIn,
            ensureBoardTemplateInUpdate
        }; // CHANGE
        const localOnly = new Set(['commitCardPatch', 'setCardNote', 'clearCardNote', 'applyTaskPlanningChange', 'applyTaskAssignmentSets']); // CHANGE
        const transactional = ['commitCardPatch', 'applyTaskPlanningChange', 'applyTaskAssignmentSets', 'applyCardDateOverride', 'resetCardDates', 'resetCardDatesForCards', 'setCardNote', 'clearCardNote', 'saveBoardWeekWorkHours', 'saveSelectedWeekDayWorkHours', 'openSelectedWeekDayFromDefaults', 'closeSelectedWeekDay', 'endDay', 'endWeek', 'addBreakToSelectedDay', 'applyCardWorkflowAction', 'applyCardWorkflowActions', 'applyStagedStartDateAllocation', 'applyBulkCardEdit']; // CHANGE
        for (const name of transactional) { // CHANGE
            const command = commands[name]; // CHANGE
            commands[name] = function (...args) { // CHANGE: forms and toolbar commands preflight their sources and actual reflow containers together.
                const context = graph.__trellisEditContext || window.TrellisEditContext?.install(ui); // CHANGE
                if (!context?.apply) return command(...args); // CHANGE
                const sources = (Array.isArray(args[0]) ? args[0] : [args[0]]).filter(cell => cell && typeof cell.getAttribute === 'function'); // CHANGE
                const reflows = !localOnly.has(name) || name === 'commitCardPatch' && args[2]?.reflow; // CHANGE
                const boards = reflows ? [...new Set(sources.map(cell => isBoardCell(cell) ? cell : findBoardAncestor(cell)).filter(Boolean))] : []; // CHANGE
                const metadata = { category: name === 'applyTaskAssignmentSets' ? 'Assignments' : 'Tasks', action: name, origin: 'Garden_Task_Manager', title: name === 'applyTaskAssignmentSets' ? 'Update task assignments' : name.replace(/([A-Z])/g, ' $1').replace(/^./, character => character.toUpperCase()), affectedCellIds: sources.map(cell => cell.id) }; // CHANGE
                return context.apply({ cells: [...sources, ...boards], manualSources: sources, includeAncestors: false, metadata, finalize: () => sources.forEach(cell => graph.refresh(cell)) }, () => command(...args)); // CHANGE
            }; // CHANGE
        } // CHANGE
        return Object.freeze(commands); // CHANGE
    } // CHANGE

    // A manual bed task has no scheduler occurrence. Its source is the bed,
    // so replacing a planting schedule cannot delete the task.
    function createPlotTask(bed, title) {
        const users = graph.__trellisUsers, garden = findGardenModuleAncestor(bed);
        const board = garden && findBoardsIn(boardContainerForGarden(garden)).main;
        if (!board || model.getCell(bed.id) !== bed || !users?.canWorkPlot?.(bed, board) ||
            !users.getBedSchedulingDecision(bed).allowed) throw Error('Select an assigned bed with an available garden task board.');
        const lane = lanesMap(board).TODO_STAGED;
        if (!lane || !String(title || '').trim()) throw Error('Enter a task name and check the garden backlog.');
        let card;
        const apply = () => taskTransactions.runModelUpdate({}, () => {
            card = createCard(lane, { title: String(title).trim() }, true);
            setAttrNoUndo(card, LINK_ATTR, String(bed.id), true);
            scanAndReflowBoard(board, { insideUpdate: true });
            return card;
        });
        const context = graph.__trellisEditContext || window.TrellisEditContext?.install(ui);
        if (context) context.apply({ cells: [bed, board], manualSources: [bed], includeAncestors: false }, apply);
        else apply();
        if (!card || model.getCell(card.id) !== card) throw Error('The bed task could not be saved. Check access and active edits.');
        return card;
    }

    function showPlotTaskDialog(bed) {
        const actor = graph.__trellisUsers.getCurrentUser()?.id;
        const form = document.createElement('form'), input = document.createElement('input');
        const label = document.createElement('label'), button = document.createElement('button');
        label.textContent = 'Task for ' + (getAttr(bed, 'label') || 'this bed');
        input.required = true;
        input.style.cssText = 'display:block;width:100%;box-sizing:border-box;margin:10px 0;padding:6px';
        label.appendChild(input); form.appendChild(label);
        button.textContent = 'Add to backlog';
        applyTaskButtonStyle(button, 'add');
        button.type = 'submit';
        form.appendChild(button);
        form.onsubmit = event => {
            event.preventDefault();
            try {
                if (actor !== graph.__trellisUsers.getCurrentUser()?.id) throw Error('Reopen this bed under your current account.');
                createPlotTask(bed, input.value); ui.hideDialog();
            }
            catch (err) { ui.alert(err.message); }
        };
        showTaskManagerDialogImpl(form, 320, 130, true, true);
        input.focus();
    }

    /** Create an ordinary unscheduled card on the explicitly selected existing board. */ // NEW
    function createAlertTask(board, source, alert, input) { // NEW
        const users = graph.__trellisUsers || window.Trellis?.users; // NEW
        if (!isBoardCell(board) || !users?.canAddCell(board)) throw Error('You cannot create tasks on this board.'); // NEW
        const existing = Object.values(model.cells || {}).find(cell => getAttr(cell, 'trellis_alert_source_json') === JSON.stringify({ objectId: getAttr(source, 'trellis_field_object_id'), alertId: alert.id })); // NEW
        if (existing) return existing; // NEW
        const lane = lanesMap(board).TODO_STAGED || Object.values(lanesMap(board)).find(cell => getAttr(cell, 'lane_key') === 'TODO'); // NEW
        if (!lane) throw Error('This board has no backlog lane. Configure it on desktop first.'); // NEW
        const roster = getBoardRoleRoster(board); // NEW
        if (input.assigneeId && !roster.some(role => role.id === input.assigneeId)) throw Error('Choose a current member of this board.'); // NEW
        let card; // NEW
        const apply = () => taskTransactions.runModelUpdate({}, () => { // NEW
            card = createCard(lane, { title: input.title, notes: 'Follow-up: ' + (getAttr(source, 'label') || getAttr(source, 'title') || source.id) }, true); // NEW
            setAttrNoUndo(card, 'trellis_alert_source_json', JSON.stringify({ objectId: getAttr(source, 'trellis_field_object_id'), alertId: alert.id }), true); // NEW
            setAttrNoUndo(card, 'trellis_field_object_id', window.crypto.randomUUID(), true); // NEW
            setAttrNoUndo(card, 'linkedTo', source.id, true); // NEW
            if (input.assigneeId) setAttrNoUndo(card, TASK_ASSIGNEE_ROLE_IDS_ATTR, JSON.stringify([input.assigneeId]), true); // NEW
            if (input.due) setAttrNoUndo(card, 'due', input.due, true); // NEW
            scanAndReflowBoard(board, { insideUpdate: true }); // NEW
            return card; // NEW
        }); // NEW
        const context = graph.__trellisEditContext || window.TrellisEditContext?.install(ui); // NEW
        const result = context?.apply ? context.apply({ cells: [board], manualSources: [board], includeAncestors: false }, apply) : apply(); // NEW
        if (!result || !card || model.getCell(card.id) !== card) throw Error('Task creation was not accepted. Close the active editor and retry.'); // NEW
        return card; // NEW
    } // NEW
    const taskCommands = createTaskCommandRuntime({
        graph,
        model,
        adapters: taskRuntimeAdapters,
        boardLayout: boardLayoutService,
        taskPolicy,
        schedulePolicy,
        transactions: taskTransactions
    });
    window.Trellis = window.Trellis || {}; window.Trellis.taskCommands = { commitCardPatch: taskCommands.commitCardPatch, createAlertTask, getAlertTaskBoards: () => Object.values(model.cells || {}).filter(isBoardCell).map(board => ({ cell: board, roles: getBoardRoleRoster(board) })) }; // NEW: reuse the real task command; the companion preserves dates by supplying only field attributes.

    if (typeof globalThis !== 'undefined' && globalThis.__TRELLIS_TASK_MANAGER_TEST__) {
        globalThis.__TRELLIS_TASK_MANAGER_RUNTIME_TEST_HOOKS__ = Object.freeze({
            addSelectedBacklogCards: taskCommands.addSelectedBacklogCards, // NEW
            removeSelectedBacklogCards: taskCommands.removeSelectedBacklogCards, // NEW
            clearSelectedBacklog: taskCommands.clearSelectedBacklog, // NEW
            useStagedBacklog: taskCommands.useStagedBacklog, // NEW
            createTasks: taskCommands.createTasks,
            replaceTasks: taskCommands.replaceTasks,
            applyDifferentialTaskSync: taskCommands.applyDifferentialTaskSync,
            unseenHighlightCount: taskUnseenHighlightCountForTests
        });
    }

    window.USL = window.USL || {};
    window.USL.tasks = Object.assign({}, window.USL.tasks, {
        automationCellsForSource: taskAutomationCells, // NEW: read-only dependency closure lets callers preflight before mutating the schedule source.
        applySchedulerTaskReplacement: taskCommands.applySchedulerTaskReplacement
    });

    /** Create an independently scheduled task; no day allocation or scheduler synchronization. */ // NEW
    function createRoadmapTaskInBoard(board, options) { // NEW
        const o = options || {}; // NEW
        const users = graph.__trellisUsers || (window.Trellis && window.Trellis.users); // NEW
        if (!board || ![BOARD_KEY, 'MAIN_KANBAN_BOARD'].includes(getAttr(board, 'board_key'))) throw new Error('Select a valid Task Board.'); // NEW
        if (users && users.canAddCell && !users.canAddCell(board)) throw new Error('You do not have permission to create tasks on this board.'); // NEW
        const title = String(o.title || '').trim(); // NEW
        if (!title || !parseTaskCalendarISO(o.startISO) || !parseTaskCalendarISO(o.endISO) || o.startISO > o.endISO) throw new Error('Enter a task name and valid inclusive task date range.'); // NEW
        if (!['TODO', 'DOING'].includes(o.workflowState)) throw new Error('Roadmap tasks must start in TODO or DOING.'); // NEW
        const eligibleRoles = new Set(getBoardRoleRoster(board).map(role => String(role.id))); // NEW
        if (normalizeTaskAssigneeRoleIds(o.assigneeRoleIds || []).some(id => !eligibleRoles.has(id))) throw new Error('Task assignees must be available on the destination board.'); // CHANGE
        return taskTransactions.runModelUpdate(o, function () { // NEW
            ensureLanes(board); // NEW
            const lanes = lanesMap(board), lane = lanes[o.workflowState] || lanes.TODO_STAGED; // NEW
            const card = createCard(lane, { title, startISO: o.startISO, endISO: o.endISO }, true); // NEW
            applyCardPatchInsideUpdate(card, { // NEW
                [TASK_WORKFLOW_STATE_ATTR]: o.workflowState, [TASK_ASSIGNED_DAY_ATTR]: null, // NEW
                [TASK_ASSIGNEE_ROLE_IDS_ATTR]: serializeTaskAssigneeRoleIds(o.assigneeRoleIds || []), // NEW
                roadmap_source_object_id: o.roadmapObjectId, roadmap_source_board_id: o.roadmapBoardId, // NEW
                roadmap_source_object_name: o.roadmapObjectName, roadmap_source_board_name: o.roadmapBoardName // NEW
            }); // NEW
            refreshCardLabel(card, true); scanAndReflowBoard(board, { insideUpdate: true, scope: getTaskReflowScopeForCommand('workflow') }); // NEW
            return card; // NEW
        }); // NEW
    } // NEW

    /** Membership linking is explicit and permission checked; it never changes Garden grants. */ // NEW
    function linkRoadmapAssigneesToBoard(board, roleIds) { // NEW
        const users = graph.__trellisUsers || (window.Trellis && window.Trellis.users); // NEW
        if (users && users.canManageAccess && !users.canManageAccess(board)) return false; // NEW
        const roles = normalizeTaskAssigneeRoleIds(roleIds).map(id => model.getCell(id)); // NEW
        if (roles.some(role => !isRoleCard(role))) return false; // NEW
        model.beginUpdate(); // NEW
        try { roles.forEach(role => { // NEW
            const boardLinks = getLinkSet(board), roleLinks = getLinkSet(role); boardLinks.add(String(role.id)); roleLinks.add(String(board.id)); // NEW
            model.setValue(board, cloneCardValueWithAttributes(board, { [LINK_ATTR]: Array.from(boardLinks).join(',') })); // NEW
            model.setValue(role, cloneCardValueWithAttributes(role, { [LINK_ATTR]: Array.from(roleLinks).join(',') })); // NEW
        }); } finally { model.endUpdate(); } // NEW
        return true; // NEW
    } // NEW

    // Include off-page and year-hidden work. Opening the list never switches board views.
    function teamWorkload(roles, requestedTeams = []) {
        const teamIds = new Set(requestedTeams), cache = new Map();
        const ids = new Set(roles.map(cellId)), today = todayISO(), result = [];
        const users = graph.__trellisUsers || window.Trellis?.users;
        const visit = cell => {
            if (isKanbanCard(cell)) {
                if (isScheduleBreakCard(cell) || isCompletedPlanningTask(cell.value)) return;
                const direct = getTaskAssigneeRoleIds(cell).filter(id => ids.has(id));
                const assignedTeams = getTaskAssigneeTeamIds(cell);
                if ((!direct.length && !assignedTeams.length) || users?.canReadCell?.(cell) === false) return;
                const board = findBoardAncestor(cell);
                if (!board || getEffectiveWorkflowState(cell.value, getAttr(model.getParent(cell), 'lane_key')) === 'DONE') return;
                const teams = assignedTeams.length ? resolveTaskAssignments(cell, board, cache).teams
                    .filter(team => team.eligible && (!teamIds.size || teamIds.has(team.id))) : [];
                const assignees = [...new Set([...direct, ...teams.flatMap(team => team.ids.filter(id => ids.has(id)))])];
                if (!assignees.length && !teams.some(team => teamIds.has(team.id))) return;
                const date = [TASK_ASSIGNED_DAY_ATTR, 'end', 'start'].map(key => getAttr(cell, key)).find(parseTaskCalendarISO) || '';
                result.push({ card: cell, title: getAttr(cell, 'title') || 'Task', board: getAttr(board, 'label') || 'Task board',
                    date, overdue: !!date && date < today, assignees, direct, teams });
                return;
            }
            for (const child of immediateChildren(cell)) visit(child);
        };
        if (ids.size || teamIds.size) visit(model.getRoot());
        return result.sort((a, b) => (a.date || 'z').localeCompare(b.date || 'z') || a.title.localeCompare(b.title));
    }

    graph.__trellisTaskManager = Object.assign({}, graph.__trellisTaskManager || {}, {
        reopenSowing(card) {
            if (!['direct_sowing','seedling_starting'].includes(getAttr(card,'task_type_id')) || !isKanbanCard(card) ||
                !(getAttr(card,'completed') || getAttr(card,'workflow_state') === 'DONE')) return false;
            return taskCommands.applyCardWorkflowActions([card],'TODO',false,{ trellis_seed_quantity:null, trellis_seed_mix_json:null }) > 0;
        },
        recordSowing(card, total, mix, note, date) {
            if (!['direct_sowing','seedling_starting'].includes(getAttr(card,'task_type_id')) || !isKanbanCard(card)) return false;
            if (!Number.isSafeInteger(total) || total < 0) throw new Error('Enter a whole seed count.');
            const changes = { trellis_seed_quantity:String(total), trellis_seed_mix_json:mix ? JSON.stringify(mix) : null };
            if (date !== undefined) {
                if (!parseTaskCalendarISO(date)) throw new Error('Enter a valid sowing date.');
                changes.completed = date;
            }
            if (note !== undefined) Object.assign(changes,buildCardNotePatch(card.value,note)?.attributes);
            if (getAttr(card,'completed') || getAttr(card,'workflow_state') === 'DONE') return taskCommands.commitCardPatch(card,changes,{ reflow:false });
            return taskCommands.applyCardWorkflowActions([card],'DONE',false,changes) > 0;
        },
        teamWorkload,
        createPlotTask,
        fieldScheduleForTasks, // NEW: read-only agenda projection shared with the Android exporter.
        listPlanningTasks: listEquipmentPlanningTasks, gardenForTask: gardenForPlanningTask, canEditTaskPlanning, taskPlanningSeriesInfo, applyTaskPlanningChange, // NEW
        resolveTaskAssignments,
        validPlanningAssigneeIds(card) {
            // A single person may hold distinct roles on linked boards.
            const crew = new Map();
            for (const profile of resolveTaskAssignments(card).effective) {
                const userId = getAttr(profile.cell, 'trellis_role_user_id');
                crew.set(userId ? 'user:' + userId : 'role:' + profile.id, profile.id);
            }
            return [...crew.values()];
        },
        getRepeatLinkVisibility, revealLinkedTaskOccurrence, // NEW: late-bound connector policy and normal task navigation
        createRoadmapTaskInBoard, getBoardRoleRoster, linkRoadmapAssigneesToBoard, // NEW
        listBoardsInTaskModule: function (moduleCell) { const boards = findBoardsIn(moduleCell); return [boards.main].concat(boards.secondary).filter(Boolean).map(board => ({ id: String(board.id), name: getAttr(board, 'label') || graph.convertValueToString(board), role: board === boards.main ? 'main' : 'secondary' })); }, // NEW
        openTaskCard: function (card) { const board = findBoardAncestor(card); if (!board) return null; setBoardPlanningView(board, 'FULL'); graph.setSelectionCell(card); if (graph.scrollCellToVisible) graph.scrollCellToVisible(card); return card; }, // NEW
        ensureMainBoardInTaskModule: function (taskModule) {
            return taskCommands.ensureBoardTemplateInUpdate(taskModule);
        },
        listBoardsForGarden: function (gardenModule) {
            return listBoardsForGarden(gardenModule);
        },
        createSecondaryBoardInTaskModule: function (taskModule) {
            return taskCommands.runModelUpdate({}, function () { return createSecondaryBoardIn(taskModule); });
        },
        openBoardForGarden: function (gardenModule, boardId, year) {
            return openBoardForGarden(gardenModule, boardId, year);
        },
        unseenCreatedSummaryForGarden: function (gardenModule) {
            return taskBoardUnseenSummaryForGarden(gardenModule);
        },
        markBoardYearViewed: function (gardenModule, board, year) {
            return markBoardYearViewed(board, gardenModule, year);
        },
        setActiveDashboardContext: function (gardenModule, year) {
            activeDashboardTaskContext = gardenModule && year ? { gardenModule, year: String(year) } : null;
        },
        clearTransientUnseenHighlights: clearTransientUnseenHighlights
    });

    // -------------------- DOM overlay host and installers --------------------
    function isTeamPermissionModeActiveForTaskOverlay() {
        const users = typeof window !== 'undefined' && window.Trellis && window.Trellis.users; // NEW
        return !!(users && typeof users.isTeamPermissionModeActive === 'function' && users.isTeamPermissionModeActive()); // NEW
    }

    function ensureTaskControlOverlayHost() {
        const pane = graph.view && graph.view.overlayPane ? graph.view.overlayPane : null;
        const paneIsSvg = !!(pane && pane.namespaceURI === 'http://www.w3.org/2000/svg');
        const baseHost = pane && !paneIsSvg ? pane : (graph.container || pane || null);
        if (!baseHost) return null;
        const style = window.getComputedStyle ? window.getComputedStyle(baseHost) : null;
        if (style && style.position === 'static') baseHost.style.position = 'relative';
        let host = baseHost;
        if (document && document.createElement && baseHost.namespaceURI !== 'http://www.w3.org/2000/svg') {
            host = graph.__trellisTaskControlLayer && graph.__trellisTaskControlLayer.parentNode === baseHost ? graph.__trellisTaskControlLayer : null;
            if (!host) {
                host = document.createElement('div');
                host.className = 'trellis-task-control-layer';
                graph.__trellisOverlayVisibility?.mark(host); // NEW: informational overlays must not obstruct manipulation.
                host.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;overflow:visible;pointer-events:none;z-index:' + GRAPH_OVERLAY_Z.CONTROL + ';';
                baseHost.appendChild(host);
                graph.__trellisTaskControlLayer = host;
            }
        }
        return host;
    }

    function getSelectionCellsList() {
        if (graph.getSelectionCells) return graph.getSelectionCells() || [];
        const cell = graph.getSelectionCell && graph.getSelectionCell();
        return cell ? [cell] : [];
    }

    function isBoardCell(cell) {
        return !!(cell && model.isVertex(cell) && (getAttr(cell, 'board_key') === BOARD_KEY || getAttr(cell, 'board_key') === LEGACY_KANBAN_BOARD_KEY));
    }

    function getStateHostBounds(cell, state, host) {
        if (!state) return null;
        const shapeNode = state.shape && state.shape.node ? state.shape.node : null;
        if (shapeNode && shapeNode.getBoundingClientRect && host && host.getBoundingClientRect) {
            const rect = shapeNode.getBoundingClientRect();
            const hostRect = host.getBoundingClientRect();
            if (rect && hostRect && rect.width > 0 && rect.height > 0) {
                return { x: rect.left - hostRect.left + (host.scrollLeft || 0), y: rect.top - hostRect.top + (host.scrollTop || 0), width: rect.width, height: rect.height, source: 'domRect' };
            }
        }
        return { ...overlayViewport.fromView(state), source: 'mxCellState' };
    }

    function getCellVisualBounds(cell, host) {
        const state = graph.view && graph.view.getState ? graph.view.getState(cell) : null;
        const stateBounds = getStateHostBounds(cell, state, host);
        if (stateBounds) return stateBounds;
        let cur = cell;
        let x = 0;
        let y = 0;
        let width = 0;
        let height = 0;
        while (cur) {
            const geo = model.getGeometry ? model.getGeometry(cur) : (cur.getGeometry ? cur.getGeometry() : null);
            if (geo) {
                x += Number(geo.x) || 0;
                y += Number(geo.y) || 0;
                if (cur === cell) { width = Number(geo.width) || 0; height = Number(geo.height) || 0; }
            }
            cur = model.getParent ? model.getParent(cur) : null;
        }
        return width > 0 || height > 0 ? { ...overlayViewport.fromModel({ x, y, width, height }), source: 'geometry' } : null;
    }

    function getCellStateBounds(cells, host) {
        let bounds = null;
        for (const cell of (cells || [])) {
            const state = graph.view && graph.view.getState ? graph.view.getState(cell) : null;
            const hostBounds = getStateHostBounds(cell, state, host);
            if (!hostBounds) continue;
            const x = Number(hostBounds.x) || 0;
            const y = Number(hostBounds.y) || 0;
            const width = Number(hostBounds.width) || 0;
            const height = Number(hostBounds.height) || 0;
            if (!bounds) {
                bounds = { x, y, right: x + width, bottom: y + height };
            } else {
                bounds.x = Math.min(bounds.x, x);
                bounds.y = Math.min(bounds.y, y);
                bounds.right = Math.max(bounds.right, x + width);
                bounds.bottom = Math.max(bounds.bottom, y + height);
            }
        }
        return bounds ? { x: bounds.x, y: bounds.y, width: bounds.right - bounds.x, height: bounds.bottom - bounds.y } : null;
    }

    function positionDomOverlayFromBounds(element, bounds, below, above, extraY, extraX) {
        if (!element || !bounds || !element.parentNode) return false;
        const left = bounds.x;
        const topBase = bounds.y;
        const yOffset = Number.isFinite(Number(extraY)) ? Number(extraY) : 0;
        const xOffset = Number.isFinite(Number(extraX)) ? Number(extraX) : 0;
        element.style.left = Math.round(left + xOffset) + 'px';
        if (below) element.style.top = Math.max(0, Math.round(topBase + bounds.height + 6 + yOffset)) + 'px';
        else if (above) element.style.top = Math.max(0, Math.round(topBase - element.offsetHeight - 6 - yOffset)) + 'px';
        else element.style.top = Math.max(0, Math.round(topBase + yOffset)) + 'px';
        return true;
    }

    function positionDomOverlayFromCellState(element, cell, below, above, extraY, extraX) {
        const state = graph.view && graph.view.getState ? graph.view.getState(cell) : null;
        const hostBounds = getStateHostBounds(cell, state, element && element.parentNode);
        if (!hostBounds) return false;
        const height = above ? element.offsetHeight : 0;
        overlayViewport.follow(element, hostBounds, box => {
            const y = below ? box.y + box.height + 6 + extraY : box.y - height - 6 - extraY;
            overlayViewport.move(element, box.x + extraX, Math.max(0, y));
        });
        return true;
    }

    function positionDomOverlayFromCellStateUnclamped(element, cell, below, above, extraY, extraX) {
        const state = graph.view && graph.view.getState ? graph.view.getState(cell) : null;
        const bounds = getStateHostBounds(cell, state, element && element.parentNode);
        if (!element || !bounds || !element.parentNode) return false;
        const yOffset = Number.isFinite(Number(extraY)) ? Number(extraY) : 0;
        const xOffset = Number.isFinite(Number(extraX)) ? Number(extraX) : 0;
        element.style.left = Math.round((Number(bounds.x) || 0) + xOffset) + 'px'; // NEW: selected task module overlays intentionally do not clamp to the viewport
        if (below) element.style.top = Math.round((Number(bounds.y) || 0) + (Number(bounds.height) || 0) + 6 + yOffset) + 'px';
        else if (above) element.style.top = Math.round((Number(bounds.y) || 0) - element.offsetHeight - 6 - yOffset) + 'px';
        else element.style.top = Math.round((Number(bounds.y) || 0) + yOffset) + 'px';
        return true;
    }

    function taskModuleLabelApi() {
        return graph && graph.__trellisModules ? graph.__trellisModules : {};
    }

    function plainModuleLabelFallback(cell, fallback) {
        const raw = getAttr(cell, 'label') || (typeof (cell && cell.value) === 'string' ? cell.value : '');
        if (document && document.createElement) {
            const holder = document.createElement('template'); // CHANGE: parse in an inert template.
            holder.innerHTML = raw; // CHANGE
            const text = String(window.TrellisContentPolicy ? window.TrellisContentPolicy.plainText(raw) : holder.content.textContent || '').replace(/\s+/g, ' ').trim();
            if (text) return text;
        }
        const stripped = String(raw || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
        return stripped || fallback || 'Task Module';
    }

    function getTaskModuleOverlayLabel(taskModule) {
        const api = taskModuleLabelApi();
        return typeof api.getModuleLabel === 'function' ? api.getModuleLabel(taskModule, 'Task Module') : plainModuleLabelFallback(taskModule, 'Task Module');
    }

    function buildTaskModuleLabelXmlValueForEdit(taskModule) {
        if (!taskModule) return null;
        const value = taskModule.value;
        if (value && value.nodeType === 1) return value.cloneNode(true);
        const doc = mxUtils.createXmlDocument ? mxUtils.createXmlDocument() : document.implementation.createDocument('', '', null);
        const node = doc.createElement('object');
        if (typeof value === 'string' && value) node.setAttribute('label', value);
        return node;
    }

    function writeTaskModuleOverlayLabelUndoable(taskModule, label) {
        const node = buildTaskModuleLabelXmlValueForEdit(taskModule);
        if (!node) return;
        node.setAttribute('label', label);
        model.beginUpdate();
        try {
            model.setValue(taskModule, node);
        } finally {
            model.endUpdate();
        }
        if (graph.refresh) graph.refresh(taskModule);
    }

    function writeTaskModuleOverlayLabel(taskModule, label) {
        const api = taskModuleLabelApi();
        if (typeof api.writeModuleLabel === 'function') return api.writeModuleLabel(taskModule, label);
        const next = String(label == null ? '' : label).trim() || 'Task Module';
        if (plainModuleLabelFallback(taskModule, 'Task Module') !== next) writeTaskModuleOverlayLabelUndoable(taskModule, next);
        return next;
    }

    function registerTaskOverlayGestureElement(element) {
        graph.__trellisOverlayVisibility?.mark(element); // NEW: also cover non-HTML host fallbacks.
        if (!element || taskOverlayGestureElements.indexOf(element) >= 0) return;
        taskOverlayGestureElements.push(element);
    }

    function unregisterTaskOverlayGestureElement(element) {
        overlayViewport.forget(element);
        const index = taskOverlayGestureElements.indexOf(element);
        if (index >= 0) taskOverlayGestureElements.splice(index, 1);
    }

    function hideTaskOverlayGestureElements() {
        taskOverlayGestureElements.forEach(element => { if (element && element.style) element.style.display = 'none'; });
    }

    function isTaskOverlayGestureCell(cell) {
        return !!(cell && model.isVertex(cell) && isKanbanCard(cell)); // CHANGE: preserve existing non-card overlay behavior while card drags hide the pager
    }

    function selectedOrTargetHasTaskCell(targetCell) {
        if (isTaskOverlayGestureCell(targetCell)) return true;
        return getSelectionCellsList().some(isTaskOverlayGestureCell);
    }

    function taskOverlayMouseEventCell(me) {
        if (me && typeof me.getCell === 'function') return me.getCell();
        return null;
    }

    function scheduleTaskOverlayGestureRefresh() {
        if (taskOverlayGestureRefreshScheduled) return;
        taskOverlayGestureRefreshScheduled = true;
        setTimeout(function () {
            taskOverlayGestureRefreshScheduled = false;
            Array.from(taskOverlayGestureRefreshers).forEach(refresh => refresh());
        }, 0);
    }

    function beginTaskOverlayGesture() {
        if (graph.__trellisOverlayVisibility) return; // NEW: shared manipulation state leaves clicks and panning unchanged.
        if (taskOverlayGestureActive) return;
        taskOverlayGestureActive = true;
        hideTaskOverlayGestureElements();
    }

    function endTaskOverlayGesture() {
        if (!taskOverlayGestureActive) return;
        taskOverlayGestureActive = false;
        scheduleTaskOverlayGestureRefresh();
    }

    function installTaskOverlayGestureGate() {
        graph.addListener && graph.addListener('trellisOverlayVisibilityChanged', function (_sender, event) { // NEW
            if (!event.getProperty('suppressed')) Array.from(taskOverlayGestureRefreshers).forEach(refresh => refresh()); // NEW: measure and reconcile before paint.
        }); // NEW
        if (graph.__trellisTaskOverlayGestureGateInstalled) return;
        graph.__trellisTaskOverlayGestureGateInstalled = true;
        if (graph.addMouseListener) {
            graph.addMouseListener({
                mouseDown(_sender, me) { if (selectedOrTargetHasTaskCell(taskOverlayMouseEventCell(me))) beginTaskOverlayGesture(); },
                mouseMove() {},
                mouseUp() { endTaskOverlayGesture(); }
            });
        }
        if (graph.addListener) {
            graph.addListener(mxEvent.CELLS_MOVED || 'cellsMoved', endTaskOverlayGesture);
            graph.addListener(mxEvent.CELLS_RESIZED || 'cellsResized', endTaskOverlayGesture);
        }
        if (graph.panningHandler && graph.panningHandler.addListener) {
            graph.panningHandler.addListener(mxEvent.PAN_START || 'panStart', beginTaskOverlayGesture);
            graph.panningHandler.addListener(mxEvent.PAN_END || 'panEnd', endTaskOverlayGesture);
        }
        const mouseUpTarget = window && window.addEventListener ? window : (document && document.addEventListener ? document : null);
        if (mouseUpTarget) listenTaskDom(mouseUpTarget, 'mouseup', endTaskOverlayGesture, true); // CHANGE
    }

    function createDeferredTaskOverlayRefresh(refresh) {
        let pending = false;
        if (refresh) taskOverlayGestureRefreshers.add(refresh);
        return function requestRefresh() {
            if (taskOverlayGestureActive) {
                hideTaskOverlayGestureElements();
                return;
            }
            if (taskDisposed || pending) return; // CHANGE
            pending = true;
            const timer = setTimeout(function () { // CHANGE
                taskOverlayTimers.delete(timer); if (taskDisposed) return; // CHANGE
                pending = false;
                if (taskOverlayGestureActive) { hideTaskOverlayGestureElements(); return; }
                refresh();
            }, 0); taskOverlayTimers.add(timer); // CHANGE
        };
    }

    function bindTeamPermissionModeOverlayRefresh(refresh) {
        if (typeof window !== 'undefined' && window.addEventListener && refresh) listenTaskDom(window, 'trellisTeamPermissionModeChanged', function (evt) { if (evt && evt.detail && evt.detail.active) hideTaskOverlayGestureElements(); refresh(); }); // NEW
    }

    function addGraphViewRefreshListener(refresh) {
        if (!refresh) return;
        if (!graph.__trellisOverlayViewport) {
            for (const name of [mxEvent.SCALE, mxEvent.TRANSLATE, mxEvent.SCALE_AND_TRANSLATE].filter(Boolean)) graph.view.addListener(name, refresh);
            listenTaskDom(graph.container, 'scroll', refresh, false);
        }
        // mxGraph treats an undefined event name as a wildcard. Some builds
        // omit REPAINT, in which case this would rebuild controls on every pinch.
        if (mxEvent.REPAINT && graph.view && graph.view.addListener) {
            graph.view.addListener(mxEvent.REPAINT, refresh);
        }
        if (model.addListener) model.addListener(mxEvent.CHANGE, refresh);
    }

    function setPagingSelectionCells(cells) {
        const next = (cells || []).filter(Boolean);
        if (!next.length) return;
        taskPagingSelectionGuard = true;
        try {
            if (next.length > 1 && graph.setSelectionCells) graph.setSelectionCells(next);
            else if (graph.setSelectionCell) graph.setSelectionCell(next[0]);
        } finally { taskPagingSelectionGuard = false; }
    }

    function selectedTaskBoard() {
        const boards = new Set();
        getSelectionCellsList().forEach(cell => {
            const board = isBoardCell(cell) ? cell : findBoardAncestor(cell);
            if (board) boards.add(board);
        });
        return boards.size === 1 ? Array.from(boards)[0] : null;
    }

    function selectedRenderableTaskCards() {
        return getSelectionCellsList().filter(cell => cell && model.isVertex(cell) && isRenderableKanbanCard(cell));
    }

    function isCellModelVisible(cell) {
        return !model.isVisible || model.isVisible(cell) !== false;
    }

    function repairSelectionAfterAutomaticPaging() { // NEW: automatic reflow never moves pages merely to retain selection
        if (canonicalTaskView || taskPagingSelectionGuard) return; // CHANGE
        const selectedCards = selectedRenderableTaskCards();
        if (!selectedCards.some(card => !isCellModelVisible(card))) return;
        const boards = new Set(selectedCards.map(findBoardAncestor).filter(Boolean));
        if (boards.size !== 1) return; // NEW: cross-board selection remains untouched
        const lanes = new Set(selectedCards.map(card => model.getParent(card)).filter(Boolean));
        if (lanes.size > 1) setPagingSelectionCell(Array.from(boards)[0]);
        else if (lanes.size === 1) setPagingSelectionCell(Array.from(lanes)[0]);
    }

    function revealExternallySelectedPage() { // NEW: user selection is authoritative and may reveal one hidden lane page
        if (taskPagingSelectionGuard) return;
        const selectedCards = selectedRenderableTaskCards();
        if (!selectedCards.some(card => !isCellModelVisible(card))) return;
        const boards = new Set(selectedCards.map(findBoardAncestor).filter(Boolean));
        if (boards.size !== 1) return; // NEW: do not rewrite cross-board selection
        const lanes = new Set(selectedCards.map(card => model.getParent(card)).filter(Boolean));
        if (lanes.size !== 1) { setPagingSelectionCell(Array.from(boards)[0]); return; }
        const lane = Array.from(lanes)[0];
        const laneKey = getAttr(lane, 'lane_key');
        const firstSelectedCard = selectedCards[0];
        applyLanePaging(lane, laneKey, getLaneCardsInOrder(lane), { anchorCardId: taskCellId(firstSelectedCard), skipSelectionRepair: true });
        setPagingSelectionCells(selectedCards.filter(isCellModelVisible)); // NEW: hidden siblings outside the revealed page are dropped
    }

    graph.__trellisTaskPagingApi = {
        revealCard(card) {
            if (!card || !isRenderableKanbanCard(card)) return false;
            if (isCellModelVisible(card)) return true;
            const lane = model.getParent(card);
            if (!lane) return false;
            const laneKey = getAttr(lane, 'lane_key');
            applyLanePaging(lane, laneKey, getLaneCardsInOrder(lane), { anchorCardId: taskCellId(card), skipSelectionRepair: true });
            requestLanePagerOverlayRefresh();
            return isCellModelVisible(card);
        }
    };

    function installLanePagerStyles() {
        const styleId = 'trellis-task-lane-pager-styles';
        if (!document || !document.createElement || document.getElementById(styleId)) return;
        const style = document.createElement('style');
        style.id = styleId;
        style.textContent = [
            '.trellis-task-lane-pager{position:absolute;display:flex;align-items:center;justify-content:center;gap:6px;pointer-events:auto;z-index:' + GRAPH_OVERLAY_Z.CONTROL_TOP + ';font:12px Arial,sans-serif;white-space:nowrap}',
            '.trellis-task-lane-pager__button{box-sizing:border-box;width:28px;height:28px;min-width:28px;border:1px solid var(--trellis-surface-border,#D1D5DB);border-radius:999px;padding:0;display:inline-flex;align-items:center;justify-content:center;background:var(--trellis-surface-base,#FFF);color:var(--trellis-blue,#2563EB);box-shadow:0 1px 2px rgba(0,0,0,.12);cursor:pointer}',
            '.trellis-task-lane-pager__button:hover:not(:disabled){background:var(--trellis-blue-soft,#EFF6FF);border-color:#93C5FD}',
            '.trellis-task-lane-pager__button:focus-visible,.trellis-task-lane-pager__select:focus-visible{outline:2px solid var(--trellis-blue-border,#2563EB);outline-offset:2px}',
            '.trellis-task-lane-pager__button:disabled{opacity:.38;cursor:default}',
            '.trellis-task-lane-pager__select{box-sizing:border-box;height:28px;max-width:100px;border:1px solid var(--trellis-surface-border,#D1D5DB);border-radius:4px;padding:0 22px 0 7px;background:var(--trellis-surface-base,#FFF);color:var(--trellis-surface-ink,#111);font:12px Arial,sans-serif;cursor:pointer}'
        ].join(''); // CHANGE: shared dialog colors retain original fallbacks outside panels.
        (document.head || document.body || document.documentElement).appendChild(style);
    }

    function createLanePagerChevron(direction) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 20 20');
        svg.setAttribute('width', '16');
        svg.setAttribute('height', '16');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('focusable', 'false');
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', direction < 0 ? 'M12.5 4.5 7 10l5.5 5.5' : 'M7.5 4.5 13 10l-5.5 5.5');
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', 'currentColor');
        path.setAttribute('stroke-width', '2.25');
        path.setAttribute('stroke-linecap', 'round');
        path.setAttribute('stroke-linejoin', 'round');
        svg.appendChild(path);
        return svg;
    }

    function stopDomPropagation(evt) { // NEW: native selects must keep their default opening behavior
        if (evt && evt.stopPropagation) evt.stopPropagation();
    }

    function createLanePagerNode(host, lane, laneKey) {
        const element = document.createElement('div');
        element.className = 'trellis-task-lane-pager';
        element.setAttribute('data-lane-id', taskCellId(lane)); // NEW: stable key supports retained-node inspection and diagnostics
        element.setAttribute('data-lane-key', String(laneKey || ''));
        const previous = document.createElement('button');
        previous.type = 'button';
        previous.className = 'trellis-task-lane-pager__button trellis-task-lane-pager__previous';
        applyTaskButtonStyle(previous, 'neutral', { compact: true });
        previous.setAttribute('aria-label', 'Previous page'); // CHANGE: keep the accessible name separate from state-specific hover help.
        previous.appendChild(createLanePagerChevron(-1));
        const selector = document.createElement('select');
        selector.className = 'trellis-task-lane-pager__select';
        const next = document.createElement('button');
        next.type = 'button';
        next.className = 'trellis-task-lane-pager__button trellis-task-lane-pager__next';
        applyTaskButtonStyle(next, 'neutral', { compact: true });
        next.setAttribute('aria-label', 'Next page'); // CHANGE: keep the accessible name separate from state-specific hover help.
        next.appendChild(createLanePagerChevron(1));
        [previous, selector, next].forEach(control => {
            control.addEventListener('mousedown', stopDomPropagation);
            control.addEventListener('mouseup', stopDomPropagation);
        });
        previous.addEventListener('click', function (evt) { consumeDomEvent(evt); changeLanePage(lane, laneKey, -1); });
        next.addEventListener('click', function (evt) { consumeDomEvent(evt); changeLanePage(lane, laneKey, 1); });
        selector.addEventListener('change', function (evt) { stopDomPropagation(evt); navigateLaneToPage(lane, laneKey, Number(selector.value)); });
        element.appendChild(previous);
        element.appendChild(selector);
        element.appendChild(next);
        host.appendChild(element);
        registerTaskOverlayGestureElement(element);
        return { element, previous, selector, next, lane, laneKey, pageCount: 0 };
    }

    function updateLanePagerOptions(node, state) {
        if (node.pageCount !== state.plan.pages.length) {
            node.selector.innerHTML = '';
            state.plan.pages.forEach((_page, index) => {
                const option = document.createElement('option');
                option.value = String(index);
                option.textContent = String(index + 1); // CHANGE: dropdown choices show only page numbers
                node.selector.appendChild(option);
            });
            node.pageCount = state.plan.pages.length;
        }
        node.selector.value = String(state.pageIndex);
        node.selector.setAttribute('aria-label', `${getAttr(state.lane, 'status') || 'Lane'} page, ${state.pageIndex + 1} of ${state.plan.pages.length}`);
        node.previous.disabled = state.pageIndex <= 0;
        node.next.disabled = state.pageIndex >= state.plan.pages.length - 1;
        node.previous.title = node.previous.disabled ? 'Already on the first page of this task lane.' : 'Previous page'; // CHANGE
        node.next.title = node.next.disabled ? 'Already on the last page of this task lane.' : 'Next page'; // CHANGE
    }

    function positionLanePager(node, state, host) {
        const bounds = getCellVisualBounds(state.lane, host);
        const geo = state.lane && (state.lane.getGeometry ? state.lane.getGeometry() : state.lane.geometry);
        if (!bounds || !geo || bounds.width <= 0 || bounds.height <= 0) return false;
        const measured = node.element.getBoundingClientRect ? node.element.getBoundingClientRect() : null;
        const pagerWidth = Math.max(1, Math.round(Number(node.element.offsetWidth) || (measured && measured.width) || 168));
        const pagerHeight = Math.max(1, Math.round(Number(node.element.offsetHeight) || (measured && measured.height) || 28));
        overlayViewport.follow(node.element, bounds, box => placeLanePager(node, box, geo, pagerWidth, pagerHeight));
        return true;
    }

    function placeLanePager(node, bounds, geo, pagerWidth, pagerHeight) {
        const effectiveScale = Math.min(bounds.width / Math.max(1, Number(geo.width) || bounds.width), bounds.height / Math.max(1, Number(geo.height) || bounds.height));
        const fitScale = Math.max(0.001, Math.min(1, Math.max(0, (bounds.width - 8) / pagerWidth), Math.max(0, (bounds.height - 4) / pagerHeight))); // CHANGE: low zoom scales the retained controls instead of hiding them
        const scaledWidth = pagerWidth * fitScale;
        const scaledHeight = pagerHeight * fitScale;
        const minLeft = bounds.x + (scaledWidth / 2) + 2;
        const maxLeft = bounds.x + bounds.width - (scaledWidth / 2) - 2;
        const idealLeft = bounds.x + (bounds.width / 2);
        const minTop = bounds.y + 2;
        const maxTop = bounds.y + bounds.height - scaledHeight - 2;
        const idealTop = bounds.y + (TASK_LANE_HEADER_HEIGHT * effectiveScale) + 4;
        node.element.style.left = Math.round(maxLeft >= minLeft ? Math.max(minLeft, Math.min(maxLeft, idealLeft)) : idealLeft) + 'px';
        node.element.style.top = Math.round(maxTop >= minTop ? Math.max(minTop, Math.min(maxTop, idealTop)) : bounds.y + 2) + 'px';
        node.element.style.transformOrigin = 'top center';
        node.element.style.transform = 'translateX(-50%) scale(' + fitScale.toFixed(3) + ')';
    }

    function installLanePagerOverlay() {
        if (graph.__trellisTaskLanePagerInstalled || !document || !document.createElement) return;
        graph.__trellisTaskLanePagerInstalled = true;
        installLanePagerStyles();
        const host = ensureTaskControlOverlayHost();
        if (!host) return;
        const nodes = new Map(); // NEW: keyed nodes retain focus and identity across refreshes

        function removeObsoleteNodes() {
            nodes.forEach((node, laneId) => {
                const state = lanePagingStates.get(laneId);
                const modelLane = model.getCell ? model.getCell(laneId) : (state && state.lane);
                if (state && state.plan.paged && modelLane) return;
                unregisterTaskOverlayGestureElement(node.element);
                if (node.element.parentNode) node.element.parentNode.removeChild(node.element);
                nodes.delete(laneId);
                if (!modelLane) lanePagingStates.delete(laneId);
            });
        }

        function refresh() {
            removeObsoleteNodes();
            const board = selectedTaskBoard();
            nodes.forEach(node => { node.element.style.display = 'none'; });
            if (isTeamPermissionModeActiveForTaskOverlay()) return; // NEW
            if (!board || taskOverlayGestureActive) return;
            lanePagingStates.forEach((state, laneId) => {
                if (!state || state.board !== board || !state.plan.paged || isWeekDayLane(state.laneKey)) return;
                if (!isCellModelVisible(state.lane) || (graph.isCellCollapsed && graph.isCellCollapsed(state.lane))) return;
                let node = nodes.get(laneId);
                if (!node) { node = createLanePagerNode(host, state.lane, state.laneKey); nodes.set(laneId, node); }
                updateLanePagerOptions(node, state);
                node.element.style.display = positionLanePager(node, state, host) ? 'flex' : 'none';
            });
        }

        requestLanePagerOverlayRefresh = createDeferredTaskOverlayRefresh(refresh);
        const selectionModel = graph.getSelectionModel && graph.getSelectionModel();
        if (selectionModel && selectionModel.addListener) selectionModel.addListener(mxEvent.CHANGE, function () { revealExternallySelectedPage(); requestLanePagerOverlayRefresh(); });
        bindTeamPermissionModeOverlayRefresh(requestLanePagerOverlayRefresh); // NEW
        addGraphViewRefreshListener(requestLanePagerOverlayRefresh);
        requestLanePagerOverlayRefresh();
    }

    function createStagedSearchNode(host, lane) {
        const element = document.createElement('div');
        element.className = 'trellis-task-staged-search';
        element.setAttribute('data-lane-id', taskCellId(lane));
        const input = document.createElement('input');
        input.type = 'search';
        input.className = 'trellis-task-staged-search__input';
        input.placeholder = 'Search staged tasks';
        input.setAttribute('aria-label', 'Search staged tasks');
        input.value = getStagedSearchQuery(lane);
        input.style.cssText = 'box-sizing:border-box;width:100%;height:28px;border:1px solid var(--trellis-control-border,#9CA3AF);border-radius:4px;padding:0 8px;background:var(--trellis-surface-base,#FFF);color:var(--trellis-surface-ink,#111);font:12px Arial,sans-serif;box-shadow:0 1px 2px rgba(0,0,0,.12);'; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        ['mousedown', 'mouseup', 'click', 'dblclick', 'pointerdown', 'pointerup', 'keydown', 'keypress', 'keyup'].forEach(type => input.addEventListener(type, stopDomPropagation));
        input.addEventListener('input', function () {
            setStagedSearchQuery(lane, input.value);
            const board = findBoardAncestor(lane);
            resortAndPageLane(lane, 'TODO_STAGED', Object.assign({}, getBoardSortContext(board), { board, targetPageIndex: 0 }));
            requestLanePagerOverlayRefresh();
            requestStagedSearchOverlayRefresh();
        });
        element.appendChild(input);
        host.appendChild(element);
        registerTaskOverlayGestureElement(element);
        return { element, input, lane };
    }

    function positionStagedSearch(node, lane, host) {
        const bounds = getCellVisualBounds(lane, host);
        const geo = lane && (lane.getGeometry ? lane.getGeometry() : lane.geometry);
        if (!bounds || !geo || bounds.width <= 0 || bounds.height <= 0) return false;
        overlayViewport.follow(node.element, bounds, box => placeStagedSearch(node, box, geo));
        return true;
    }

    function placeStagedSearch(node, bounds, geo) {
        const effectiveScale = Math.min(bounds.width / Math.max(1, Number(geo.width) || bounds.width), bounds.height / Math.max(1, Number(geo.height) || bounds.height));
        const width = Math.max(80, Math.min(240, Math.round(bounds.width - 12)));
        const height = 28;
        const fitScale = Math.max(0.001, Math.min(1, Math.max(0, (bounds.width - 8) / width), Math.max(0, (bounds.height - 4) / height)));
        node.element.style.position = 'absolute';
        node.element.style.pointerEvents = 'auto';
        node.element.style.zIndex = String(GRAPH_OVERLAY_Z.CONTROL_TOP);
        node.element.style.width = width + 'px';
        node.element.style.left = Math.round(bounds.x + (bounds.width / 2)) + 'px';
        node.element.style.top = Math.round(bounds.y + Math.max(2, 6 * effectiveScale)) + 'px';
        node.element.style.transformOrigin = 'top center';
        node.element.style.transform = 'translateX(-50%) scale(' + fitScale.toFixed(3) + ')';
    }

    function installWeekStagedSearchOverlay() {
        if (graph.__trellisTaskStagedSearchInstalled || !document || !document.createElement) return;
        graph.__trellisTaskStagedSearchInstalled = true;
        const host = ensureTaskControlOverlayHost();
        if (!host) return;
        const nodes = new Map();

        function removeObsoleteNodes() {
            nodes.forEach((node, laneId) => {
                const lane = model.getCell ? model.getCell(laneId) : node.lane;
                if (lane) return;
                unregisterTaskOverlayGestureElement(node.element);
                if (node.element.parentNode) node.element.parentNode.removeChild(node.element);
                nodes.delete(laneId);
                stagedSearchQueries.delete(laneId);
            });
        }

        function refresh() {
            removeObsoleteNodes();
            nodes.forEach(node => { node.element.style.display = 'none'; });
            if (isTeamPermissionModeActiveForTaskOverlay()) return; // NEW
            const board = selectedTaskBoard();
            if (!board || taskOverlayGestureActive || getBoardViewMode(board) !== 'WEEK') return;
            const lane = boardLanes(board).TODO_STAGED;
            if (!weekStagedSearchApplies(board, lane, 'TODO_STAGED')) return;
            const laneId = taskCellId(lane);
            let node = nodes.get(laneId);
            if (!node) { node = createStagedSearchNode(host, lane); nodes.set(laneId, node); }
            const searchLabel = getSelectedBacklog(board) ? 'Search selected backlog' : 'Search staged tasks'; // NEW
            node.input.placeholder = searchLabel; // NEW
            node.input.setAttribute('aria-label', searchLabel); // NEW
            if (document.activeElement !== node.input) node.input.value = getStagedSearchQuery(lane);
            node.element.style.display = positionStagedSearch(node, lane, host) ? 'block' : 'none';
        }

        requestStagedSearchOverlayRefresh = createDeferredTaskOverlayRefresh(refresh);
        const selectionModel = graph.getSelectionModel && graph.getSelectionModel();
        if (selectionModel && selectionModel.addListener) selectionModel.addListener(mxEvent.CHANGE, requestStagedSearchOverlayRefresh);
        bindTeamPermissionModeOverlayRefresh(requestStagedSearchOverlayRefresh); // NEW
        addGraphViewRefreshListener(requestStagedSearchOverlayRefresh);
        requestStagedSearchOverlayRefresh();
    }

    function roleInitials(name) {
        const words = String(name || '').trim().split(/\s+/).filter(Boolean);
        if (!words.length || String(name) === 'Deleted role') return '?';
        return (words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[words.length - 1][0]).toUpperCase();
    }

    function roleShortDisplayName(name) {
        const trimmed = String(name || '').trim();
        if (!trimmed || trimmed === 'Deleted role') return trimmed || 'Unnamed person';
        const words = trimmed.split(/\s+/).filter(Boolean);
        if (words.length === 1) return words[0];
        return words[0] + ' ' + words[words.length - 1][0].toUpperCase() + '.';
    }

    function roleAvatarColor(id) { // NEW: stable initials color without persisted presentation data
        const palette = ['#2563EB', '#7C3AED', '#DB2777', '#059669', '#D97706', '#4F46E5'];
        let hash = 0;
        for (const ch of String(id || '')) hash = ((hash * 31) + ch.charCodeAt(0)) | 0;
        return palette[Math.abs(hash) % palette.length];
    }

    function consumeDomEvent(evt) {
        if (evt && evt.stopPropagation) evt.stopPropagation();
        if (mxEvent && mxEvent.consume) mxEvent.consume(evt);
    }

    function makeRoleAvatarNode(profile, size, onClick) {
        const button = document.createElement(onClick === null ? 'span' : 'button');
        button.dataset.trellisButtonException = 'avatar'; // CHANGE: preserve the documented avatar control geometry.
        button.type = 'button';
        button.className = 'trellis-task-assignee-avatar';
        button.setAttribute('aria-label', 'Go to ' + profile.name + ' — ' + profile.roleTitle);
        button.title = profile.name + ' — ' + profile.roleTitle + (profile.eligible ? '' : ' (unavailable)');
        button.style.cssText = 'box-sizing:border-box;width:' + size + 'px;height:' + size + 'px;min-width:' + size + 'px;border-radius:50%;border:' + (profile.eligible ? '1px solid var(--trellis-surface-base,#fff)' : '2px solid #D97706') + ';padding:0;overflow:hidden;display:inline-flex;align-items:center;justify-content:center;color:#fff;font:bold ' + Math.max(8, Math.round(size * 0.45)) + 'px Arial,sans-serif;line-height:1;background:' + roleAvatarColor(profile.id) + ';cursor:' + (profile.cell ? 'pointer' : 'default') + ';'; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        if (profile.team) {
            button.classList.add('trellis-task-team-badge');
            button.style.background = '#2563eb';
            button.setAttribute('aria-label', 'Show assignments for ' + profile.name);
            button.innerHTML = '<svg viewBox="0 0 24 24" width="90%" height="90%" fill="currentColor" aria-hidden="true"><circle cx="12" cy="7" r="4"/><circle cx="4" cy="9" r="2.6"/><circle cx="20" cy="9" r="2.6"/><path d="M5 21v-3a7 6 0 0 1 14 0v3zM0 18v-2q0-4 6-3-2 2-2 5zm24 0v-2q0-4-6-3 2 2 2 5z"/></svg>';
        } else button.textContent = roleInitials(profile.name);
        if (profile.imageSource) {
            const image = document.createElement('img');
            image.alt = '';
            image.src = profile.imageSource;
            image.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block;';
            image.addEventListener('error', function () { if (image.parentNode) image.parentNode.removeChild(image); });
            button.appendChild(image);
            window.TrellisSplashEnhancements?.decoratePhotoFrame?.(button, { shape: 'circle', nativeBorder: true, statusBorder: !profile.eligible }); // NEW: retain the existing compact geometry and unavailable-role warning border.
        }
        if (onClick === null) { button.setAttribute('aria-hidden', 'true'); return button; }
        button.addEventListener('mousedown', consumeDomEvent);
        button.addEventListener('mouseup', consumeDomEvent);
        button.addEventListener('click', function (evt) { consumeDomEvent(evt); if (onClick && (profile.cell || profile.team)) onClick(profile); });
        return button;
    }

    function makeRoleAssigneePillNode(profile, onClick) {
        const row = document.createElement('div');
        row.className = 'trellis-task-assignee-pill';
        row.title = profile.name + ' - ' + profile.roleTitle + (profile.eligible ? '' : ' (unavailable)');
        row.style.cssText = 'box-sizing:border-box;width:100%;max-width:126px;height:22px;border:1px solid var(--trellis-surface-border,#D1D5DB);border-radius:11px;padding:2px 7px 2px 2px;background:var(--trellis-surface-base,#fff);color:var(--trellis-surface-ink,#111);display:flex;align-items:center;gap:5px;font:11px Arial,sans-serif;line-height:1;overflow:hidden;'; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        row.appendChild(makeRoleAvatarNode(profile, 16, onClick));
        const label = document.createElement('span');
        label.className = 'trellis-task-assignee-pill-label';
        label.textContent = roleShortDisplayName(profile.name);
        label.style.cssText = 'display:block;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:' + (profile.cell ? 'pointer' : 'default') + ';';
        label.addEventListener('mousedown', consumeDomEvent);
        label.addEventListener('mouseup', consumeDomEvent);
        label.addEventListener('click', function (evt) { consumeDomEvent(evt); if (profile.cell && onClick) onClick(profile); });
        row.appendChild(label);
        return row;
    }

    function navigateToRoleProfile(profile) {
        const roleCard = profile && profile.cell;
        if (!roleCard || model.getCell(cellId(roleCard)) !== roleCard) return;
        model.beginUpdate();
        try {
            let current = roleCard;
            while (current) {
                const parent = model.getParent(current);
                if (parent && model.isVisible && !model.isVisible(parent) && model.setVisible) model.setVisible(parent, true);
                if (parent && graph.isCellCollapsed && graph.isCellCollapsed(parent) && graph.foldCells) graph.foldCells(false, false, [parent]);
                current = parent;
            }
        } finally { model.endUpdate(); }
        if (graph.setSelectionCell) graph.setSelectionCell(roleCard);
        if (graph.scrollCellToVisible) graph.scrollCellToVisible(roleCard, true);
    }

    let editBadgeAssignments;

    function installWeekAssigneeBadgeLayer() {
        if (graph.__trellisTaskAssigneeBadgesInstalled || !document || !document.createElement) return;
        graph.__trellisTaskAssigneeBadgesInstalled = true;
        const host = ensureTaskControlOverlayHost();
        if (!host) return;
        let expandedAssigneeCardId = ''; // NEW: sticky expanded assignee grid follows the exact rendered card id
        const layer = document.createElement('div');
        layer.className = 'trellis-task-assignee-badge-layer';
        layer.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;overflow:visible;pointer-events:none;z-index:' + GRAPH_OVERLAY_Z.CONTROL + ';';
        host.appendChild(layer);
        registerTaskOverlayGestureElement(layer);

        function collapseExpandedAssigneeCard(requestRefresh) {
            expandedAssigneeCardId = '';
            if (requestRefresh) requestRefresh();
        }

        function appendAssigneeCollapsePill(stack, requestRefresh) {
            const collapse = document.createElement('button'); collapse.dataset.trellisButtonException = 'avatar'; // CHANGE: compact assignee stack control.
            collapse.title = "Collapse the list of assigned people."; // CHANGE: explicit action tooltip.
            collapse.type = 'button';
            collapse.className = 'trellis-task-assignee-collapse';
            collapse.textContent = '-';
            collapse.setAttribute('aria-label', 'Collapse assignees');
            collapse.style.cssText = 'box-sizing:border-box;width:22px;height:18px;border:1px solid var(--trellis-control-border,#6B7280);border-radius:9px;padding:0;background:var(--trellis-surface-base,#fff);color:var(--trellis-surface-ink,#111);font:bold 12px Arial,sans-serif;line-height:16px;cursor:pointer;'; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            collapse.addEventListener('mousedown', consumeDomEvent);
            collapse.addEventListener('click', function (evt) { consumeDomEvent(evt); collapseExpandedAssigneeCard(requestRefresh); });
            stack.appendChild(collapse);
        }

        function renderTeamDetails(stack, card, board, assignment) {
            stack.classList.add('trellis-task-assignee-names-popover', 'trellis-surfaces');
            stack.setAttribute('role', 'dialog');
            stack.setAttribute('aria-label', 'Assigned to');
            stack.style.cssText += 'width:270px;max-width:calc(100vw - 16px);max-height:min(320px,60vh);overflow:auto;align-items:stretch;transform:none;font:12px Arial,sans-serif;color:var(--trellis-surface-ink,#111);padding:6px;';
            const title = document.createElement('strong');
            title.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:3px';
            title.textContent = 'Assigned to';
            appendAssigneeCollapsePill(title, requestRefresh);
            title.lastChild.textContent = '×';
            stack.appendChild(title);
            function entry(profile, heading) {
                const row = document.createElement('button');
                row.type = 'button';
                row.dataset.trellisButtonException = 'avatar';
                row.style.cssText = 'display:flex;align-items:center;gap:5px;text-align:left;border:0;background:transparent;color:inherit;padding:4px;overflow-wrap:anywhere;cursor:pointer;font:inherit;';
                if (heading) { row.dataset.trellisSurface = 'inset'; row.style.fontWeight = '700'; }
                else row.style.paddingLeft = '18px';
                const image = makeRoleAvatarNode(profile, 20, null);
                row.append(image, profile.name + ' · ' + profile.roleTitle);
                row.disabled = !profile.cell;
                row.addEventListener('click', evt => {
                    consumeDomEvent(evt);
                    collapseExpandedAssigneeCard(requestRefresh);
                    navigateToRoleProfile(profile);
                });
                stack.appendChild(row);
            }
            for (const team of assignment.teams) {
                entry(team, true);
                team.members.forEach(member => entry(member, false));
            }
            if (assignment.direct.length) {
                const label = document.createElement('strong');
                label.textContent = 'Direct assignments';
                label.style.padding = '4px';
                stack.appendChild(label);
                assignment.direct.forEach(profile => entry(profile, false));
            }
            if (getBoardViewMode(board) === 'WEEK' && graph.isCellEditable?.(card) !== false) {
                const edit = document.createElement('button');
                edit.type = 'button';
                edit.textContent = 'Edit assignments';
                applyTaskButtonStyle(edit, 'open', { compact: true });
                edit.style.alignSelf = 'flex-end';
                edit.addEventListener('click', evt => {
                    consumeDomEvent(evt);
                    collapseExpandedAssigneeCard(requestRefresh);
                    editBadgeAssignments?.(card);
                });
                stack.appendChild(edit);
            }
        }

        function renderCardBadge(card, board, cache) {
            const assignment = resolveTaskAssignments(card, board, cache);
            const profiles = [...assignment.teams, ...assignment.direct];
            const cardId = String(card && card.id || '');
            if (!profiles.length || !cardId) { if (expandedAssigneeCardId === cardId) expandedAssigneeCardId = ''; return; }
            const state = graph.view && graph.view.getState ? graph.view.getState(card) : null;
            const bounds = getStateHostBounds(card, state, host);
            if (!bounds || bounds.width <= 0 || bounds.height <= 0) { if (expandedAssigneeCardId === cardId) expandedAssigneeCardId = ''; return; }
            const expanded = expandedAssigneeCardId === cardId;
            const stack = document.createElement('div');
            stack.className = expanded ? 'trellis-task-assignee-stack trellis-task-assignee-stack-expanded' : 'trellis-task-assignee-stack';
            stack.title = profiles.map(profile => profile.name + ' — ' + profile.roleTitle + (profile.eligible ? '' : ' (unavailable)')).join('\n');
            stack.style.cssText = expanded ? 'position:absolute;display:flex;flex-direction:column;gap:3px;align-items:flex-end;pointer-events:auto;left:' + Math.round(bounds.x + bounds.width - 4) + 'px;top:' + Math.round(bounds.y + 2) + 'px;transform:translateX(-100%);box-sizing:border-box;padding:3px;background:var(--trellis-surface-base,#fff);border:1px solid var(--trellis-control-border,#6B7280);border-radius:4px;box-shadow:0 2px 8px rgba(0,0,0,.18);z-index:' + GRAPH_OVERLAY_Z.CONTROL_TOP + ';' : 'position:absolute;display:flex;align-items:center;pointer-events:auto;left:' + Math.round(bounds.x + bounds.width - 4) + 'px;top:' + Math.round(bounds.y + 2) + 'px;transform:translateX(-100%);'; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            const details = expanded && assignment.teams.length > 0;
            const expand = () => { expandedAssigneeCardId = cardId; requestRefresh(); };
            if (details) renderTeamDetails(stack, card, board, assignment);
            else profiles.slice(0, expanded ? profiles.length : 3).forEach((profile, index) => {
                const avatar = expanded ? makeRoleAssigneePillNode(profile, navigateToRoleProfile) : makeRoleAvatarNode(profile, 16, profile.team ? expand : navigateToRoleProfile);
                if (!expanded && index) avatar.style.marginLeft = '-4px';
                stack.appendChild(avatar);
            });
            if (expanded && !details) appendAssigneeCollapsePill(stack, requestRefresh);
            if (!expanded && profiles.length > 3) {
                const more = document.createElement('button');
                more.dataset.trellisButtonException = 'avatar'; // CHANGE: preserve the documented avatar control geometry.
                more.title = 'Show all ' + profiles.length + ' assigned people'; // CHANGE: explicit action tooltip.
                more.type = 'button';
                more.className = 'trellis-task-assignee-overflow';
                more.textContent = '+' + (profiles.length - 3);
                more.setAttribute('aria-label', 'Show all ' + profiles.length + ' assigned people');
                more.style.cssText = 'box-sizing:border-box;height:16px;min-width:20px;margin-left:2px;border:1px solid var(--trellis-control-border,#6B7280);border-radius:8px;padding:0 3px;background:var(--trellis-surface-base,#fff);color:var(--trellis-surface-ink,#111);font:bold 9px Arial,sans-serif;line-height:14px;cursor:pointer;'; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                more.addEventListener('mousedown', consumeDomEvent);
                more.addEventListener('click', function (evt) { consumeDomEvent(evt); expandedAssigneeCardId = cardId; requestRefresh(); });
                stack.appendChild(more);
            }
            layer.appendChild(stack);
            overlayViewport.follow(stack, bounds, box => {
                if (details) {
                    const { scrollTop, clientHeight } = graph.container;
                    const right = box.x + box.width + 6;
                    const bottom = scrollTop + clientHeight - stack.offsetHeight - 4;
                    overlayViewport.move(stack, right, Math.max(scrollTop + 4, Math.min(box.y, bottom)));
                } else {
                    const compactTeam = !expanded && assignment.teams.length && (box.height < 60 || box.width < 155);
                    stack.style.transform = compactTeam ? 'none' : 'translateX(-100%)';
                    overlayViewport.move(stack, box.x + box.width + (compactTeam ? 6 : -4), box.y + 2);
                }
            }, !!details);
        }

        function refresh() {
            const cache = new Map();
            const expectedExpandedCardId = expandedAssigneeCardId;
            let renderedExpandedCard = false;
            Array.from(layer.children).forEach(overlayViewport.forget);
            layer.innerHTML = '';
            if (isTeamPermissionModeActiveForTaskOverlay()) { layer.style.display = 'none'; return; } // NEW
            if (taskOverlayGestureActive) { layer.style.display = 'none'; return; }
            layer.style.display = 'block';
            (function walk(cell) {
                if (!cell) return;
                if (isBoardCell(cell) && ['WEEK', 'FULL'].indexOf(getBoardViewMode(cell)) >= 0) {
                    collectBoardCards(cell).forEach(entry => {
                        if (!isScheduleBreakCard(entry.card) && hasTaskAssignees(entry.card.value)) {
                            renderCardBadge(entry.card, cell, cache);
                            renderedExpandedCard = renderedExpandedCard || (!!expectedExpandedCardId && String(entry.card && entry.card.id || '') === expectedExpandedCardId);
                        }
                    });
                    return;
                }
                const count = model.getChildCount(cell);
                for (let i = 0; i < count; i++) walk(model.getChildAt(cell, i));
            })(model.getRoot());
            if (expectedExpandedCardId && !renderedExpandedCard) expandedAssigneeCardId = '';
        }

        const requestRefresh = createDeferredTaskOverlayRefresh(refresh);
        addGraphViewRefreshListener(requestRefresh);
        bindTeamPermissionModeOverlayRefresh(requestRefresh); // NEW
        graph.addListener('linksChanged', requestRefresh);
        listenTaskDom(window, 'trellisHistoryAfterRestore', requestRefresh); // CHANGE
        listenTaskDom(window, 'trellisRoleAvatarsChanged', requestRefresh); // NEW: profile photos refresh the assignee badge layer without touching task edits.
        listenTaskDom(document, 'mousedown', evt => {
            if (expandedAssigneeCardId && !layer.contains(evt.target) && layer.querySelector('.trellis-task-assignee-names-popover')) collapseExpandedAssigneeCard(requestRefresh);
        }, true);
        listenTaskDom(document, 'keydown', function (evt) { if (expandedAssigneeCardId && (evt.key === 'Escape' || evt.keyCode === 27)) { consumeDomEvent(evt); collapseExpandedAssigneeCard(requestRefresh); } }); // CHANGE
        requestRefresh();
    }

    function makeNameInput({ value, title, commit, disabled = false }) { // CHANGE: reusable Task-style editor with caller-owned validation.
        let committedLabel = value; // CHANGE: Escape restores the latest committed label, not the first render label
        const input = document.createElement('input');
        input.type = 'text';
        input.value = committedLabel;
        input.title = title; input.disabled = disabled; // CHANGE
        input.setAttribute('aria-label', title); // CHANGE
        input.style.cssText = 'box-sizing:border-box;width:180px;min-width:0;border:1px solid rgba(75,85,99,.35);border-radius:4px;padding:3px 5px;font:12px Arial,sans-serif;font-weight:600;';
        ['mousedown', 'mouseup', 'click', 'dblclick', 'pointerdown', 'pointerup'].forEach(function (type) { input.addEventListener(type, stopDomPropagation); }); // NEW: text editing should not start graph gestures
        input.addEventListener('keydown', function (evt) {
            stopDomPropagation(evt);
            if (evt.key === 'Enter') {
                input.value = commit(input.value);
                committedLabel = input.value; // NEW
                if (input.blur) input.blur();
                if (evt.preventDefault) evt.preventDefault();
            } else if (evt.key === 'Escape') {
                input.value = committedLabel; // CHANGE
                if (evt.preventDefault) evt.preventDefault();
            }
        });
        ['keypress', 'keyup'].forEach(function (type) { input.addEventListener(type, stopDomPropagation); });
        input.addEventListener('blur', function () { input.value = commit(input.value); committedLabel = input.value; }); // CHANGE
        return input;
    }

    function installBoardHeaderControls() {
        if (graph.__trellisTaskBoardHeaderInstalled || !document || !document.createElement) return;
        graph.__trellisTaskBoardHeaderInstalled = true;
        const host = ensureTaskControlOverlayHost();
        if (!host) return;
        const bar = document.createElement('div');
        bar.className = 'trellis-task-board-header-controls';
        window.TrellisQuickstartCatalog?.bindSurface(bar, 'tasks'); // NEW: semantic guide targets retain native behavior.
        bar.style.cssText = 'position:absolute;display:none;flex-direction:column;gap:4px;align-items:flex-start;background:var(--trellis-surface-base,#fff);border:1px solid var(--trellis-surface-ink,#111);padding:4px;font:12px Arial,sans-serif;pointer-events:auto;'; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        bar.style.zIndex = String(GRAPH_OVERLAY_Z.CONTROL);
        host.appendChild(bar);
        registerTaskOverlayGestureElement(bar);
        const nameSlot = document.createElement('div');
        nameSlot.className = 'trellis-task-board-name-controls'; // NEW
        nameSlot.style.cssText = 'display:flex;align-items:center;width:100%;';
        bar.appendChild(nameSlot);
        const modeLabel = document.createElement('div');
        modeLabel.className = 'trellis-task-board-mode-label'; // NEW
        modeLabel.style.cssText = 'font:12px Arial,sans-serif;font-weight:700;line-height:1.2;color:var(--trellis-surface-ink,#111);'; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        bar.appendChild(modeLabel);
        const dateInput = document.createElement('input');
        dateInput.type = 'date';
        dateInput.style.cssText = 'font:12px Arial,sans-serif;width:132px;';
        bar.appendChild(dateInput);
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;gap:4px;align-items:center;white-space:nowrap;';
        bar.appendChild(row);
        const columnsPanel = document.createElement('div');
        columnsPanel.className = 'trellis-task-board-column-panel';
        columnsPanel.style.cssText = 'display:none;padding-top:2px;overflow:visible;';
        bar.appendChild(columnsPanel);
        const laneToggleRow = document.createElement('div');
        laneToggleRow.className = 'trellis-task-board-lane-toggles';
        laneToggleRow.style.cssText = 'display:flex;gap:6px;align-items:center;flex-wrap:nowrap;white-space:nowrap;';
        columnsPanel.appendChild(laneToggleRow);
        window.TrellisQuickstartCatalog?.bindControls({ 'tasks-board': [nameSlot, dateInput], 'tasks-edit': row, 'tasks-progress': laneToggleRow }); // NEW: semantic guide targets retain native behavior.
        let columnsExpanded = false;
        let columnsContextKey = null;

        function button(label, fn, variant) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = label;
            btn.style.cssText = 'font:12px Arial,sans-serif;padding:3px 6px;';
            applyTaskButtonStyle(btn, variant || 'neutral', { compact: true });
            mxEvent.addListener(btn, 'mousedown', evt => mxEvent.consume(evt));
            mxEvent.addListener(btn, 'click', function (evt) { mxEvent.consume(evt); fn(); requestRefresh(); });
            row.appendChild(btn);
            return btn;
        }

        function selectedBoard() {
            const cells = getSelectionCellsList();
            for (const cell of cells) {
                if (isBoardCell(cell)) return cell;
                const board = findBoardAncestor(cell);
                if (board) return board;
            }
            return null;
        }

        function restoreBoardSelectionIfNeeded(board) {
            if (!board || !graph.setSelectionCell) return;
            const stillVisible = getSelectionCellsList().some(cell => selectionCellStillVisibleInBoard(board, cell));
            if (!stillVisible) graph.setSelectionCell(board);
        }

        function selectBoardPlanningView(mode) { // CHANGE: explicit segments use the existing board-view command.
            const b = selectedBoard();
            if (!b || getBoardViewMode(b) === mode) return; // CHANGE: selecting the current view creates no edit.
            taskCommands.setBoardPlanningView(b, mode); // CHANGE
            restoreBoardSelectionIfNeeded(b);
        }

        function renderLaneVisibilityControls(board, mode) {
            laneToggleRow.innerHTML = '';
            const visibleKeys = getBoardVisibleLaneKeys(board, mode);
            const visibleSet = new Set(visibleKeys);
            const laneDefs = LANES.filter(lane => taskPolicy.getTaskViewLaneKeys(mode).indexOf(lane.key) >= 0);
            laneDefs.forEach(lane => {
                const label = document.createElement('label');
                label.className = 'trellis-task-board-lane-toggle';
                label.style.cssText = 'display:inline-flex;align-items:center;gap:3px;font:11px Arial,sans-serif;line-height:14px;white-space:nowrap;';
                label.setAttribute('data-lane-key', lane.key);
                const input = document.createElement('input');
                input.type = 'checkbox';
                input.checked = visibleSet.has(lane.key);
                input.disabled = !canChangeLayout(board) || (input.checked && visibleKeys.length <= 1);
                input.style.cssText = 'margin:0;';
                input.addEventListener('mousedown', stopDomPropagation);
                input.addEventListener('mouseup', stopDomPropagation);
                input.addEventListener('click', stopDomPropagation);
                input.addEventListener('change', function (evt) {
                    stopDomPropagation(evt);
                    const b = selectedBoard();
                    if (!b) return;
                    const changed = setBoardLaneVisible(b, lane.key, input.checked);
                    if (!changed) input.checked = getBoardVisibleLaneKeys(b).includes(lane.key);
                    restoreBoardSelectionIfNeeded(b);
                    requestRefresh();
                });
                const text = document.createElement('span');
                text.textContent = lane.label;
                label.appendChild(input);
                label.appendChild(text);
                laneToggleRow.appendChild(label);
            });
        }

        const modeToggle = document.createElement('div'); modeToggle.className = 'trellis-mode-toggle'; modeToggle.setAttribute('role', 'group'); modeToggle.setAttribute('aria-label', 'Task board view'); row.appendChild(modeToggle); // CHANGE
        const viewButtons = new Map(); // CHANGE: retain native buttons across board refreshes.
        for (const [mode, label] of [['FULL', 'Full'], ['WEEK', 'Week']]) { // CHANGE
            const segment = button(label, () => selectBoardPlanningView(mode), 'mode'); // CHANGE
            segment.dataset.taskBoardView = mode; segment.title = mode === 'WEEK' ? 'Show the weekly task schedule.' : 'Show the full task board.'; // CHANGE
            modeToggle.appendChild(segment); viewButtons.set(mode, segment); // CHANGE
        } // CHANGE
        const columnsToggle = button('Hide/Show columns', () => { columnsExpanded = !columnsExpanded; });
        const clearBacklogBtn = button('Clear all', () => { const b = selectedBoard(); if (b) taskCommands.clearSelectedBacklog(b); }, 'danger'); // NEW
        clearBacklogBtn.title = 'Remove all cards from your selected backlog without changing any tasks.'; // NEW
        const stagedBacklogBtn = button('Use staged backlog', () => { const b = selectedBoard(); if (b) taskCommands.useStagedBacklog(b); }); // NEW
        stagedBacklogBtn.title = 'Return to the default staged task backlog.'; // NEW
        const prev = button('<', () => { const b = selectedBoard(); if (!b) return; const mode = getBoardViewMode(b); if (mode === 'WEEK') taskCommands.setBoardPlanningView(b, null, { [TASK_SELECTED_WEEK_START_ATTR]: shiftTaskCalendarISO(getSelectedWeekStart(b), -7), [TASK_SELECTED_DAY_ATTR]: shiftTaskCalendarISO(getSelectedWeekStart(b), -7) }); });
        prev.title = 'Show the previous week on this task board.'; // CHANGE: explicit action tooltip.
        prev.setAttribute('aria-label', 'Previous week'); // CHANGE: explicit action tooltip.
        const next = button('>', () => { const b = selectedBoard(); if (!b) return; const mode = getBoardViewMode(b); if (mode === 'WEEK') taskCommands.setBoardPlanningView(b, null, { [TASK_SELECTED_WEEK_START_ATTR]: shiftTaskCalendarISO(getSelectedWeekStart(b), 7), [TASK_SELECTED_DAY_ATTR]: shiftTaskCalendarISO(getSelectedWeekStart(b), 7) }); });
        next.title = 'Show the next week on this task board.'; // CHANGE
        next.setAttribute('aria-label', 'Next week'); // CHANGE
        const todayBtn = button('Today', () => { const b = selectedBoard(); if (!b) return; const today = todayISO(); taskCommands.setBoardPlanningView(b, null, { [TASK_SELECTED_WEEK_START_ATTR]: getTaskWeekStartISO(today), [TASK_SELECTED_DAY_ATTR]: today }); });
        const endDayBtn = button('End Day', () => { const b = selectedBoard(); if (b) taskCommands.endDay(b); });
        endDayBtn.title = "Mark unfinished tasks assigned to the selected day as incomplete."; // CHANGE: explicit action tooltip.
        const endWeekBtn = button('End Week', () => { const b = selectedBoard(); if (b) taskCommands.endWeek(b); });
        endWeekBtn.title = "Mark unfinished tasks assigned to the selected week as incomplete."; // CHANGE: explicit action tooltip.
        const editHoursBtn = button('Edit Hours', () => { const b = selectedBoard(); if (b) taskDialogs.showEditHoursDialog(b); }, 'open');
        editHoursBtn.title = "Edit the selected day's work hours on this task board."; // CHANGE: explicit action tooltip.
        const addBreakBtn = button('Add Break', () => { const b = selectedBoard(); if (b) taskCommands.addBreakToSelectedDay(b); }, 'add');
        addBreakBtn.title = "Add a break to the selected day's schedule."; // CHANGE: explicit action tooltip.
        dateInput.addEventListener('mousedown', evt => evt.stopPropagation());
        dateInput.addEventListener('click', evt => evt.stopPropagation());
        mxEvent.addListener(dateInput, 'change', function (evt) {
            mxEvent.consume(evt);
            const b = selectedBoard();
            if (!b) return;
            const value = String(dateInput.value || '').trim();
            if (!value) { taskCommands.setBoardPlanningView(b, 'FULL'); requestRefresh(); return; }
            const weekStart = getTaskWeekStartISO(value);
            if (!weekStart) return;
            const mode = getBoardViewMode(b);
            taskCommands.setBoardPlanningView(b, 'WEEK', { [TASK_SELECTED_WEEK_START_ATTR]: weekStart, [TASK_SELECTED_DAY_ATTR]: value });
            requestRefresh();
        });
        let boardNameInput = null;
        let boardNameContextKey = null;

        function refresh() {
            if (isTeamPermissionModeActiveForTaskOverlay()) { bar.style.display = 'none'; return; } // NEW
            const board = selectedBoard();
            if (!board) { bar.style.display = 'none'; columnsExpanded = false; columnsContextKey = null; boardNameContextKey = null; boardNameInput = null; nameSlot.innerHTML = ''; return; } // CHANGE
            ensureBoardPlanningDefaults(board);
            const mode = getBoardViewMode(board);
            const nextColumnsContextKey = taskCellId(board) + ':' + mode;
            if (columnsContextKey !== nextColumnsContextKey) { columnsExpanded = false; columnsContextKey = nextColumnsContextKey; }
            bar.dataset.quickstartObject = taskCellId(board); // NEW
            const nextBoardNameContextKey = taskCellId(board);
            if (boardNameContextKey !== nextBoardNameContextKey || !boardNameInput) {
                nameSlot.innerHTML = '';
                boardNameInput = makeNameInput({ value: boardDisplayName(board), title: 'Task board name', commit: value => writeBoardLabelUndoable(board, value) }); // CHANGE // NEW
                nameSlot.appendChild(boardNameInput);
                boardNameContextKey = nextBoardNameContextKey;
            } else if (document.activeElement !== boardNameInput) {
                boardNameInput.value = boardDisplayName(board); // NEW: external label updates refresh without clobbering active edits
            }
            bar.style.display = 'flex';
            dateInput.value = mode === 'FULL' ? '' : getSelectedDay(board);
            const hasSelectedBacklog = !!getSelectedBacklog(board); // NEW
            modeLabel.textContent = mode === 'WEEK' ? 'Mode: Week' : 'Mode: Full';
            if (hasSelectedBacklog) modeLabel.textContent += ' | ' + selectedBacklogLabel(board); // NEW
            const showBacklogControls = hasSelectedBacklog && canManageSelectedBacklog(board); // NEW
            clearBacklogBtn.style.display = showBacklogControls ? '' : 'none'; // NEW
            stagedBacklogBtn.style.display = showBacklogControls ? '' : 'none'; // NEW
            for (const [key, segment] of viewButtons) { const active = key === mode; applyTaskButtonStyle(segment, 'mode', { compact: true, active }); segment.setAttribute('aria-pressed', String(active)); } // CHANGE
            columnsToggle.title = columnsExpanded ? 'Hide the task column visibility controls.' : 'Show controls for choosing visible task columns.'; // CHANGE
            columnsToggle.setAttribute('aria-expanded', columnsExpanded ? 'true' : 'false');
            columnsPanel.style.display = columnsExpanded ? 'block' : 'none';
            prev.style.display = mode === 'WEEK' ? '' : 'none';
            next.style.display = mode === 'WEEK' ? '' : 'none';
            todayBtn.textContent = mode === 'WEEK' ? 'This Week' : 'Today';
            todayBtn.title = 'Show the week containing today and select today\'s schedule.'; // CHANGE
            todayBtn.style.display = mode === 'WEEK' ? '' : 'none';
            renderLaneVisibilityControls(board, mode);
            endDayBtn.textContent = 'End Day (' + countEndDayCards(board) + ')';
            endWeekBtn.textContent = 'End Week (' + countEndWeekCards(board) + ')';
            const selectedScheduleLane = mode === 'WEEK' ? selectedScheduleLaneForBoard(board) : null;
            const selectedScheduleLaneKey = selectedScheduleLane ? getAttr(selectedScheduleLane, 'lane_key') : null;
            const selectedScheduleDayWindow = selectedScheduleLaneKey ? getBoardWeekWorkHours(board)[getWeekDayIndexForLaneKey(selectedScheduleLaneKey)] : null;
            const hasSelectedScheduleLane = !!selectedScheduleLane;
            const selectedScheduleDayOpen = hasSelectedScheduleLane && !(selectedScheduleDayWindow && selectedScheduleDayWindow.closed);
            endDayBtn.style.display = hasSelectedScheduleLane ? '' : 'none';
            endWeekBtn.style.display = mode === 'WEEK' ? '' : 'none';
            editHoursBtn.style.display = hasSelectedScheduleLane ? '' : 'none';
            addBreakBtn.style.display = selectedScheduleDayOpen ? '' : 'none';
            if (!positionDomOverlayFromCellState(bar, board, false, true, 0, TASK_BOARD_HEADER_OVERLAY_EXTRA_X)) bar.style.display = 'none';
        }

        const requestRefresh = createDeferredTaskOverlayRefresh(refresh);
        graph.getSelectionModel().addListener(mxEvent.CHANGE, requestRefresh);
        bindTeamPermissionModeOverlayRefresh(requestRefresh); // NEW
        addGraphViewRefreshListener(requestRefresh);
        requestRefresh();
    }

    function installWeekTimeScaleOverlay() {
        if (graph.__trellisTaskWeekTimeScaleInstalled || !document || !document.createElement) return;
        graph.__trellisTaskWeekTimeScaleInstalled = true;
        const host = ensureTaskControlOverlayHost();
        if (!host) return;
        const overlay = document.createElement('div');
        overlay.className = 'trellis-task-week-time-scale';
        overlay.style.cssText = 'position:absolute;display:none;pointer-events:none;font:11px Arial,sans-serif;color:var(--trellis-surface-muted,#4B5563);z-index:' + GRAPH_OVERLAY_Z.ANNOTATION + ';'; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        host.appendChild(overlay);
        let lastActiveBoard = null;

        function selectedBoard() {
            const cells = getSelectionCellsList();
            for (const cell of cells) {
                if (isBoardCell(cell)) return cell;
                const board = findBoardAncestor(cell);
                if (board) return board;
            }
            return null;
        }

        function resolveActiveBoard() {
            const board = selectedBoard();
            if (board) lastActiveBoard = board;
            return lastActiveBoard;
        }

        function isRenderableActiveBoard(board) {
            if (!board || !isBoardCell(board)) return false;
            if (model.getParent && !model.getParent(board)) return false;
            if (model.isVisible && model.isVisible(board) === false) return false;
            if (graph.isCellVisible && graph.isCellVisible(board) === false) return false;
            if (graph.isCellCollapsed && graph.isCellCollapsed(board)) return false; // CHANGE: hide week hours overlay while the task board is collapsed
            return true;
        }

        function clearOverlay() {
            overlayViewport.forget(overlay);
            overlay.style.display = 'none';
            overlay.innerHTML = '';
        }

        function addHourMark(fragment, labelWidth, gridLeft, gridWidth, y, minute, isBoundary) {
            const line = document.createElement('div');
            line.className = 'trellis-task-week-time-grid-line';
            line.style.cssText = 'position:absolute;left:' + gridLeft + 'px;top:' + y + 'px;width:' + gridWidth + 'px;border-top:1px solid ' + (isBoundary ? 'var(--trellis-surface-border,#CBD5E1)' : 'var(--trellis-surface-border,#E5E7EB)') + ';height:0;transform-origin:0 0;transform:scaleY(var(--hour-inverse));';
            fragment.appendChild(line);
            const label = document.createElement('div');
            label.className = 'trellis-task-week-time-label';
            label.textContent = formatScheduleClockMinute(minute);
            // Keep the text at its natural width even when the gutter is very narrow.
            label.style.cssText = 'position:absolute;left:' + labelWidth + 'px;top:' + y + 'px;width:max-content;white-space:nowrap;transform-origin:right top;transform:translateX(-100%) scale(var(--hour-inverse)) translateY(' + (y ? -7 : 0) + 'px);';
            fragment.appendChild(label);
        }

        function refresh() {
            const board = resolveActiveBoard();
            if (!isRenderableActiveBoard(board) || getBoardViewMode(board) !== 'WEEK') { clearOverlay(); return; }
            ensureBoardPlanningDefaults(board);
            const lanes = boardLanes(board);
            const visibleDayKeys = getBoardVisibleLaneKeys(board, 'WEEK').filter(laneKey => isWeekDayLane(laneKey) && lanes[laneKey]);
            const firstLane = visibleDayKeys.length ? lanes[visibleDayKeys[0]] : null;
            const lastLane = visibleDayKeys.length ? lanes[visibleDayKeys[visibleDayKeys.length - 1]] : null;
            if (!firstLane || !lastLane) { clearOverlay(); return; }
            const timeScale = schedulePolicy.buildWeekTimeScale(getBoardWeekWorkHours(board));
            if (!timeScale.active) { clearOverlay(); return; }
            const boardBounds = getCellVisualBounds(board, host);
            const viewScale = overlayViewport.camera().scale;
            const firstGeo = model.getGeometry(firstLane);
            const lastGeo = model.getGeometry(lastLane);
            if (!boardBounds || !firstGeo || !lastGeo) { clearOverlay(); return; }
            const labelWidth = WEEK_TIME_RULER_WIDTH * viewScale;
            const scaledGap = LANE_GAP * viewScale;
            const gridLeft = labelWidth + scaledGap;
            const gridWidth = Math.max(0, ((Number(lastGeo.x) || 0) + (Number(lastGeo.width) || 0) - (Number(firstGeo.x) || 0)) * viewScale);
            const gridHeight = schedulePolicy.scheduleMinuteOffsetToPx(timeScale.durationMinutes) * viewScale;
            const gutterX = (Number(firstGeo.x) || 0) - WEEK_TIME_RULER_WIDTH - LANE_GAP;
            overlay.style.transformOrigin = '0 0';
            overlayViewport.follow(overlay, boardBounds, (box, scale) => {
                overlayViewport.move(overlay, box.x + gutterX * scale, box.y + (BOARD_LANE_Y + WEEK_BOARD_TOP_MARGIN) * scale);
                overlay.style.transform = 'scale(' + (scale / viewScale) + ')';
                overlay.style.setProperty('--hour-inverse', String(viewScale / scale));
            });
            overlay.style.width = Math.round(labelWidth + scaledGap + gridWidth) + 'px';
            overlay.style.height = Math.round(gridHeight + 16) + 'px';
            overlay.style.display = 'block';
            overlay.innerHTML = '';
            const fragment = document.createDocumentFragment();
            timeScale.hourMarks.forEach((minute, index) => {
                const y = schedulePolicy.scheduleMinuteOffsetToPx(minute - timeScale.startMinute) * viewScale;
                addHourMark(fragment, labelWidth, gridLeft, gridWidth, y, minute, index === 0 || index === timeScale.hourMarks.length - 1);
            });
            overlay.appendChild(fragment);
        }

        const requestRefresh = createDeferredTaskOverlayRefresh(refresh);
        graph.getSelectionModel().addListener(mxEvent.CHANGE, requestRefresh);
        addGraphViewRefreshListener(requestRefresh);
        requestRefresh();
    }

    function installTaskReviewStyles() {
        if (document.getElementById('trellis-task-review-styles')) return;
        const style = document.createElement('style');
        style.id = 'trellis-task-review-styles';
        style.textContent = `
            .trellis-task-assignee-picker,.trellis-bulk-edit{container-type:inline-size}
            .trellis-task-review{display:grid;grid-template-columns:minmax(0,1.12fr) minmax(0,1fr);gap:12px;min-height:0;flex:1}
            .trellis-task-review>div{display:flex;flex-direction:column;min-width:0;min-height:0;gap:7px}
            .trellis-task-review>div+div{border-left:1px solid var(--trellis-surface-border,#ddd);padding-left:12px}
            .trellis-task-review-list{overflow:auto;min-height:0;overscroll-behavior:contain;scrollbar-width:thin}
            .trellis-task-review-list>div{display:flex;align-items:center;gap:8px;padding:7px 3px;overflow-wrap:anywhere;border-bottom:1px solid var(--trellis-surface-border,#ddd)}
            .trellis-task-review-list small{display:block;line-height:1.4;font-size:12px;color:var(--trellis-surface-muted,#555)}
            .trellis-task-review-list .task-review-label{flex:1;min-width:0}
            .trellis-bulk-edit .trellis-task-review{grid-template-columns:minmax(0,1fr) minmax(0,1.12fr)}
            .trellis-bulk-edit .trellis-task-review>div:first-child{overflow:auto}
            .trellis-bulk-edit .trellis-task-review-list>div{display:block}
            @container(max-width:580px){
                .trellis-task-review,.trellis-bulk-edit .trellis-task-review{display:flex;flex-direction:column;gap:8px}
                .trellis-task-review>div+div{border:0;padding-left:0}
                .trellis-task-assignee-picker .trellis-task-review>div+div{order:-1;max-height:38%}
                .trellis-task-assignee-picker .trellis-task-review>div:first-child,.trellis-bulk-edit .trellis-task-review>div+div{flex:1}
                .trellis-task-assignee-picker .trellis-task-review-list>div{padding-block:3px}
                .trellis-bulk-edit .trellis-task-review>div:first-child{max-height:60%}
            }`;
        document.head.appendChild(style);
    }

    function showBulkEditCardsDialogImpl(cards, transitionResolved = false) {
        if (!transitionResolved && graph.__trellisSharing?.transitionEditor) return graph.__trellisSharing.transitionEditor(() => showBulkEditCardsDialogImpl(cards, true)); // CHANGE
        const selected = uniqueKanbanCards(cards);
        if (!selected.length) return;
        if (selected.length === 1) { taskDialogs.showEditCardDialog(selected[0]); return; }
        const dateEditable = selected.filter(canEditCardDates);
        const firstRange = dateEditable.length ? getTaskDateRange(dateEditable[0].value) : null;
        installTaskReviewStyles();
        const div = document.createElement('div');
        div.className = 'trellis-bulk-edit';
        div.style.cssText = 'display:flex;flex-direction:column;height:100%;max-height:calc(100vh - 80px);';
        div.style.padding = '12px';
        div.style.boxSizing = 'border-box';
        div.style.fontFamily = 'Arial, sans-serif';
        const heading = document.createElement('div');
        heading.textContent = 'Edit ' + selected.length + ' Cards';
        heading.style.fontSize = '16px';
        heading.style.fontWeight = 'bold';
        heading.style.marginBottom = '10px';
        div.appendChild(heading);

        const layout = document.createElement('div'), fields = document.createElement('div'), preview = document.createElement('div');
        layout.className = 'trellis-task-review';
        const count = document.createElement('strong'), changes = document.createElement('div');
        changes.className = 'trellis-task-review-list';
        count.setAttribute('aria-live', 'polite');
        preview.append(count, changes);
        layout.append(fields, preview);
        div.appendChild(layout);

        function addToggleRow(toggle, labelText, input) {
            const row = document.createElement('div');
            row.style.display = 'flex';
            row.style.alignItems = 'center';
            row.style.gap = '8px';
            row.style.marginBottom = '10px';
            const label = document.createElement('label');
            label.style.width = '115px';
            label.style.flex = '0 0 115px';
            label.appendChild(toggle);
            label.appendChild(document.createTextNode(' ' + labelText));
            input.style.cssText = 'flex:1;min-width:0';
            input.setAttribute('aria-label', labelText);
            row.appendChild(label);
            row.appendChild(input);
            fields.appendChild(row);
        }

        const noteCheck = document.createElement('input');
        noteCheck.type = 'checkbox';
        const noteInput = document.createElement('input');
        noteInput.type = 'text';
        noteInput.placeholder = 'Replace notes on selected cards';
        addToggleRow(noteCheck, 'Replace notes', noteInput);
        const noteFeedback = document.createElement('div');
        noteFeedback.style.margin = '-6px 0 10px 0';
        noteFeedback.style.fontSize = '12px';
        fields.appendChild(noteFeedback);

        const dateCheck = document.createElement('input');
        dateCheck.type = 'checkbox';
        const startInput = document.createElement('input');
        startInput.type = 'date';
        startInput.disabled = !dateEditable.length;
        startInput.value = firstRange ? firstRange.startISO : '';
        addToggleRow(dateCheck, 'Set start date', startInput);
        dateCheck.disabled = !dateEditable.length;

        const error = document.createElement('div');
        error.style.color = 'var(--trellis-red,#b91c1c)'; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        error.style.minHeight = '18px';
        error.style.fontSize = '12px';
        error.style.marginBottom = '8px';
        div.appendChild(error);

        function updateNoteFeedback() {
            const collapsed = String(noteInput.value || '').replace(/\s+/g, ' ').trim();
            const length = Array.from(collapsed).length;
            noteFeedback.textContent = length + '/' + CARD_NOTE_MAX_LENGTH + ' - replaces existing notes when checked';
            noteFeedback.style.color = length > CARD_NOTE_MAX_LENGTH ? 'var(--trellis-red,#b91c1c)' : 'var(--trellis-surface-muted,#6b7280)'; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        }

        const previews = selected.map(card => {
            const row = document.createElement('div'), name = document.createElement('strong');
            const dates = document.createElement('small'), notes = document.createElement('small');
            name.textContent = getAttr(card, 'title') || 'Task ' + card.id;
            row.append(name, dates, notes);
            changes.appendChild(row);
            return {card, dates, notes};
        });
        function updatePreview() {
            updateNoteFeedback();
            const replacement = normalizeCardNote(noteInput.value) || 'No note';
            let skipped = 0;
            for (const {card, dates, notes} of previews) {
                const range = getTaskDateRange(card.value);
                const editable = canEditCardDates(card);
                if (!editable) skipped++;
                const currentNote = getCardNote(card) || 'No note';
                notes.textContent = 'Note · ' + currentNote + (noteCheck.checked && replacement !== currentNote ? ' → ' + replacement : '');
                dates.textContent = range ? 'Start · ' + range.startISO : 'No date';
                const datePatch = editable && dateCheck.checked && buildCardDateOverridePatch(card.value, startInput.value);
                if (!editable) dates.textContent += dateCheck.checked ? ' · Date skipped' : ' · Date locked';
                else if (datePatch?.changed) {
                    dates.textContent += ' → ' + datePatch.attributes.start;
                    if (range.durationDays) dates.textContent += ' · Ends ' + datePatch.attributes.end;
                }
                dates.style.color = !editable && dateCheck.checked ? 'var(--trellis-warning,#92400e)' : '';
            }
            count.textContent = 'Affected cards · ' + selected.length + (dateCheck.checked && skipped ? ' · ' + skipped + (skipped === 1 ? ' date skipped' : ' dates skipped') : '');
        }
        noteCheck.addEventListener('change', updatePreview);
        dateCheck.addEventListener('change', updatePreview);
        noteInput.addEventListener('input', () => { noteCheck.checked = true; updatePreview(); });
        startInput.addEventListener('input', () => { if (dateEditable.length) dateCheck.checked = true; updatePreview(); });
        updatePreview();

        const buttons = document.createElement('div');
        buttons.style.display = 'flex';
        buttons.style.justifyContent = 'flex-end';
        buttons.style.gap = '8px';
        const cancelButton = mxUtils.button('Cancel', function () { ui.hideDialog(); });
        let bulkEditor = null; // CHANGE
        function applyBulkEdit(saveOptions = {}) { // CHANGE
            const replaceNote = noteCheck.checked;
            const setStartDate = dateCheck.checked;
            if (!replaceNote && !setStartDate) { if (saveOptions.closeAfter !== false) ui.hideDialog(); return true; }
            if (setStartDate && !parseTaskCalendarISO(startInput.value)) {
                error.style.color = 'var(--trellis-red,#b91c1c)'; // CHANGE: shared dialog colors retain original fallbacks outside panels.
                error.textContent = 'Enter a valid start date.';
                startInput.focus();
                return false;
            }
            const result = taskCommands.applyBulkCardEdit(selected, { replaceNote, note: noteInput.value, setStartDate, startDate: startInput.value });
            if (setStartDate && result.dateSkipped > 0) {
                updatePreview();
                error.style.color = 'var(--trellis-warning,#92400e)'; // CHANGE: a partial save warns about skipped cards.
                error.textContent = 'Saved. Skipped ' + result.dateSkipped + ' card' + (result.dateSkipped === 1 ? '' : 's') + ' not eligible for date editing.';
                return true;
            }
            if (saveOptions.closeAfter !== false) ui.hideDialog();
            return true; // CHANGE
        } // CHANGE
        const saveButton = mxUtils.button('Save', () => bulkEditor ? bulkEditor.commit() : applyBulkEdit()); // CHANGE
        saveButton.title = "Apply the enabled edits to all selected task cards."; // CHANGE: explicit action tooltip.
        applyTaskButtonStyle(cancelButton, 'close'); // CHANGE: card-edit cancellation uses the red outline.
        applyTaskButtonStyle(saveButton, 'add');
        buttons.appendChild(cancelButton);
        buttons.appendChild(saveButton);
        div.appendChild(buttons);

        mxEvent.addListener(div, 'keydown', function (evt) {
            if (evt.key === 'Enter' && evt.target.tagName !== 'BUTTON') {
                evt.preventDefault();
                saveButton.click();
            }
            if (evt.key === 'Escape') ui.hideDialog();
        });
        const height = window.innerWidth < 680 ? 490 : Math.min(490, 190 + selected.length * 74);
        bulkEditor = taskDialogs.showTaskManagerDialog(div, Math.min(820, window.innerWidth - 64), Math.min(height, window.innerHeight - 88),
            true, true, { title: 'Selected tasks', cells: selected, save: applyBulkEdit });
        noteInput.focus();
    }

    function createTaskDialogRuntime({ ui, document, commands, adapters }) { // CHANGE: dialog seam owns DOM/input flow only
        return Object.freeze({
            showEditCardDialog: showEditCardDialogImpl,
            showEditHoursDialog: showEditHoursDialogImpl,
            showEditDayHoursDialog: showEditDayHoursDialogImpl,
            showBulkEditCardsDialog: showBulkEditCardsDialogImpl,
            showTaskManagerDialog: showTaskManagerDialogImpl,
            elevateTaskManagerDialog: elevateTaskManagerDialogImpl
        });
    }

    const taskDialogs = createTaskDialogRuntime({
        ui,
        document,
        commands: taskCommands,
        adapters: taskRuntimeAdapters
    });

    function showEditCardDialog(card) { return taskDialogs.showEditCardDialog(card); }
    function showEditHoursDialog(board) { return taskDialogs.showEditHoursDialog(board); }
    function showEditDayHoursDialog(board, laneKey) { return taskDialogs.showEditDayHoursDialog(board, laneKey); }
    function showBulkEditCardsDialog(cards) { return taskDialogs.showBulkEditCardsDialog(cards); }
    function showTaskManagerDialog(node, width, height, modal, closable, editorSpec) { return taskDialogs.showTaskManagerDialog(node, width, height, modal, closable, editorSpec); } // CHANGE
    function elevateTaskManagerDialog() { return taskDialogs.elevateTaskManagerDialog(); }

    function taskContainerPointForEvent(evt, fallbackX, fallbackY) {
        const x = evt?.clientX ?? fallbackX;
        const y = evt?.clientY ?? fallbackY;
        if (x == null || y == null) return null;
        const container = graph.container;
        const rect = container.getBoundingClientRect();
        return {
            x: x - rect.left + container.scrollLeft,
            y: y - rect.top + container.scrollTop
        };
    }

    // Capture before native selection and reject the whole gesture once it becomes a drag.
    function bindTaskOverlayClick(overlay, canStart, onClick, { onCancel, allowParentSelection = false } = {}) {
        let pending = null;

        function plainClick(evt) {
            return !!evt && (evt.button == null || evt.button === 0) && !evt.ctrlKey && !evt.metaKey && !evt.shiftKey && !evt.altKey && Number(evt.detail || 1) <= 1;
        }

        function cancel() {
            if (!pending) return;
            pending = null;
            onCancel?.();
        }

        function capture(_sender, event) {
            if (event.getProperty('eventName') !== mxEvent.MOUSE_DOWN) return;
            cancel();
            const me = event.getProperty('event'), evt = me?.getEvent();
            const cell = taskOverlayMouseEventCell(me);
            if (!cell || !plainClick(evt) || !canStart(cell) || isTeamPermissionModeActiveForTaskOverlay()) return;
            if (!graph.container.contains(evt.target) || overlay.contains(evt.target) || graph.__trellisOverlayVisibility?.isSuppressed()) return;
            if (evt.target.closest?.('input, select, textarea, button, [contenteditable="true"]')) return;
            pending = { cell, x: evt.clientX, y: evt.clientY };
        }

        function track(evt) {
            if (pending && Math.hypot(evt.clientX - pending.x, evt.clientY - pending.y) >= 4) cancel();
        }

        function finish(_sender, me) {
            if (!pending) return;
            const evt = me?.getEvent();
            if (!plainClick(evt) || taskOverlayMouseEventCell(me) !== pending.cell) return cancel();
            // Selection can redraw the lane and detach the original SVG target before mouseUp.
            // The event path still identifies the graph that received the release.
            if (!graph.container.contains(evt.target) && !evt.composedPath?.().includes(graph.container)) return cancel();
            if (overlay.contains(evt.target) || isTeamPermissionModeActiveForTaskOverlay() || graph.__trellisOverlayVisibility?.isSuppressed()) return cancel();
            track(evt);
            if (!pending) return;
            const { cell } = pending;
            pending = null;
            onClick(cell, evt);
        }

        graph.addListener(mxEvent.FIRE_MOUSE_EVENT, capture);
        graph.addMouseListener({ mouseDown() {}, mouseMove(_sender, me) { track(me.getEvent()); }, mouseUp: finish });
        graph.getSelectionModel().addListener(mxEvent.CHANGE, () => {
            if (!pending) return;
            const cells = getSelectionCellsList();
            if (cells.length === 1 && (cells[0] === pending.cell || (allowParentSelection && cells[0] === model.getParent(pending.cell)))) return;
            cancel();
        });
        [mxEvent.CELLS_MOVED, mxEvent.CELLS_RESIZED, mxEvent.ESCAPE].forEach(name => graph.addListener(name, cancel));
        graph.addListener('trellisOverlayVisibilityChanged', (_sender, event) => { if (event.getProperty('suppressed')) cancel(); });
        graph.panningHandler?.addListener?.(mxEvent.PAN_START, cancel);
        ['pointercancel', 'touchcancel'].forEach(name => listenTaskDom(document, name, cancel, true));
        ['mouseup', 'pointerup'].forEach(name => listenTaskDom(document, name, evt => { if (!graph.container.contains(evt.target)) cancel(); }, true));
        listenTaskDom(document, 'keydown', evt => { if (evt.key === 'Escape' || evt.keyCode === 27) cancel(); }, true);
        listenTaskDom(window, 'blur', cancel);
        return () => pending?.cell;
    }

    function installSelectedDayLaneActionOverlay() {
        if (graph.__trellisTaskDayLaneOverlayInstalled || !document || !document.createElement) return;
        graph.__trellisTaskDayLaneOverlayInstalled = true;
        const host = ensureTaskControlOverlayHost();
        if (!host) return;
        const overlay = document.createElement('div');
        overlay.className = 'trellis-task-selected-day-lane-actions';
        overlay.style.cssText = 'position:absolute;display:none;flex-direction:column;align-items:stretch;gap:4px;background:var(--trellis-surface-base,#fff);border:1px solid var(--trellis-surface-ink,#111);padding:4px;font:12px Arial,sans-serif;pointer-events:auto;max-height:80vh;overflow:auto;box-sizing:border-box;'; // CHANGE
        overlay.style.zIndex = String(GRAPH_OVERLAY_Z.CONTROL);
        host.appendChild(overlay);
        registerTaskOverlayGestureElement(overlay);
        mxEvent.addListener(overlay, 'mousedown', evt => mxEvent.consume(evt));
        mxEvent.addListener(overlay, 'mouseup', evt => mxEvent.consume(evt));

        function selectedDayLaneContext() {
            const cells = getSelectionCellsList();
            if (cells.length !== 1) return null;
            const lane = cells[0];
            const laneKey = getAttr(lane, 'lane_key');
            if (!lane || !model.isVertex(lane) || !isWeekDayLane(laneKey)) return null;
            const board = findBoardAncestor(lane);
            if (!board || getBoardViewMode(board) !== 'WEEK') return null;
            const dayIndex = getWeekDayIndexForLaneKey(laneKey);
            const dayWindow = getBoardWeekWorkHours(board)[dayIndex];
            return { board, lane, laneKey, dayIndex, dayWindow: normalizeWorkHourWindow(dayWindow) };
        }

        function add(label, fn, variant) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = label;
            btn.style.cssText = 'font:12px Arial,sans-serif;padding:3px 6px;';
            applyTaskButtonStyle(btn, variant || 'neutral', { compact: true });
            mxEvent.addListener(btn, 'click', function (evt) {
                mxEvent.consume(evt);
                const ctx = selectedDayLaneContext();
                if (ctx) fn(ctx);
                requestRefresh();
            });
            overlay.appendChild(btn);
            return btn;
        }

        const changeHoursBtn = add('Change Hours', ctx => taskDialogs.showEditDayHoursDialog(ctx.board, ctx.laneKey), 'open');
        changeHoursBtn.title = "Edit work hours for the selected day."; // CHANGE: explicit action tooltip.
        const addBreakBtn = add('Add Break', ctx => taskCommands.addBreakToSelectedDay(ctx.board), 'add');
        addBreakBtn.title = "Add a break to the selected day's schedule."; // CHANGE: explicit action tooltip.
        const openDayBtn = add('Open Day', ctx => taskCommands.openSelectedWeekDayFromDefaults(ctx.board, ctx.laneKey), 'open');
        openDayBtn.title = "Reopen the selected day using the board's default work hours."; // CHANGE: explicit action tooltip.
        const closeDayBtn = add('Close Day', ctx => taskCommands.closeSelectedWeekDay(ctx.board, ctx.lane), 'danger');
        closeDayBtn.title = "Close the selected empty day to scheduled work."; // CHANGE: explicit action tooltip.

        let clickAnchor = null;

        function besidePoint(point, size, start, extent) {
            const after = point + TASK_CURSOR_OVERLAY_GAP;
            const end = start + extent;
            if (!extent || point < start || point > end || after + size <= end) return after;
            return Math.max(start, point - TASK_CURSOR_OVERLAY_GAP - size);
        }

        function positionAtClick() {
            const container = graph.container;
            const height = overlay.offsetHeight;
            overlayViewport.follow(overlay, clickAnchor.project(overlayViewport.camera()), point => {
                const x = point.x + TASK_CURSOR_OVERLAY_GAP;
                const y = besidePoint(point.y, height, container.scrollTop, container.clientHeight);
                overlayViewport.move(overlay, x, y);
            }, true);
        }

        function refresh() {
            const ctx = isTeamPermissionModeActiveForTaskOverlay() ? null : selectedDayLaneContext();
            if (!ctx || clickAnchor?.lane !== ctx.lane) clickAnchor = null;
            if (!ctx || (!clickAnchor && pendingLane() === ctx.lane)) {
                overlayViewport.forget(overlay);
                overlay.style.display = 'none';
                return;
            }
            ensureBoardPlanningDefaults(ctx.board);
            const hasVisibleCards = selectedWeekDayHasVisibleCards(ctx.lane);
            const isClosed = !!ctx.dayWindow.closed;
            changeHoursBtn.style.display = '';
            addBreakBtn.style.display = isClosed ? 'none' : '';
            openDayBtn.style.display = hasVisibleCards || !isClosed ? 'none' : '';
            closeDayBtn.style.display = hasVisibleCards || isClosed ? 'none' : '';
            overlay.style.display = 'flex';
            if (clickAnchor) positionAtClick();
            else if (!positionDomOverlayFromCellState(overlay, ctx.lane, true, false, TASK_ACTION_OVERLAY_EXTRA_Y, TASK_ACTION_OVERLAY_EXTRA_X)) overlay.style.display = 'none';
        }

        const requestRefresh = createDeferredTaskOverlayRefresh(refresh);
        const pendingLane = bindTaskOverlayClick(overlay, cell => isWeekDayLane(getAttr(cell, 'lane_key')), (lane, evt) => {
            // draw.io cycles a repeated swimlane click to its parent. Keep this click on the day.
            const board = model.getParent(lane);
            if (isBoardCell(board) && getBoardViewMode(board) === 'WEEK' && graph.getSelectionCell() === board) {
                graph.setSelectionCell(lane);
            }
            // mxGraph may complete selection after mouseUp. Validate it in the deferred refresh.
            const point = taskContainerPointForEvent(evt);
            clickAnchor = point && { lane, project: overlayViewport.anchor(point) };
            requestRefresh();
        }, { onCancel: requestRefresh, allowParentSelection: true });
        graph.getSelectionModel().addListener(mxEvent.CHANGE, () => {
            const cells = getSelectionCellsList();
            if (cells.length !== 1 || cells[0] !== clickAnchor?.lane) clickAnchor = null;
            requestRefresh();
        });
        bindTeamPermissionModeOverlayRefresh(requestRefresh); // NEW
        addGraphViewRefreshListener(requestRefresh);
        listenTaskDom(window, 'resize', requestRefresh);
        requestRefresh();
    }

    function installSelectedTaskModuleBoardOverlay() {
        if (graph.__trellisSelectedTaskModuleBoardOverlayInstalled || !document || !document.createElement) return;
        graph.__trellisSelectedTaskModuleBoardOverlayInstalled = true;
        const host = ensureTaskControlOverlayHost();
        if (!host) return;
        const overlay = document.createElement('div');
        overlay.className = 'trellis-task-module-board-overlay';
        overlay.style.cssText = 'position:absolute;display:none;flex-direction:column;align-items:stretch;gap:4px;background:var(--trellis-surface-base,#fff);border:1px solid var(--trellis-surface-ink,#111);padding:4px;font:12px Arial,sans-serif;pointer-events:auto;'; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        overlay.style.zIndex = String(GRAPH_OVERLAY_Z.CONTROL);
        host.appendChild(overlay);
        registerTaskOverlayGestureElement(overlay);
        mxEvent.addListener(overlay, 'mousedown', evt => mxEvent.consume(evt));
        mxEvent.addListener(overlay, 'mouseup', evt => mxEvent.consume(evt));
        const labelControls = document.createElement('div');
        labelControls.className = 'trellis-task-module-label-controls';
        labelControls.style.cssText = 'display:flex;flex-direction:column;gap:4px;padding:2px 2px 4px;border-bottom:1px solid var(--trellis-surface-border,#e5e7eb);'; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        overlay.appendChild(labelControls);
        const addBoardBtn = document.createElement('button');
        addBoardBtn.title = "Create the main task board in the selected task module."; // CHANGE: explicit action tooltip.
        addBoardBtn.type = 'button';
        addBoardBtn.textContent = 'Add Main Task Board'; // CHANGE
        addBoardBtn.style.cssText = 'font:12px Arial,sans-serif;padding:3px 6px;';
        applyTaskButtonStyle(addBoardBtn, 'add', { compact: true });
        const marginsBtn = document.createElement('button'); // NEW
        marginsBtn.title = "Edit the selected task module's internal and external margins."; // CHANGE: explicit action tooltip.
        marginsBtn.type = 'button'; // NEW
        marginsBtn.textContent = 'Set Module Margins'; // NEW
        marginsBtn.style.cssText = 'font:12px Arial,sans-serif;padding:3px 6px;'; // NEW
        applyTaskButtonStyle(marginsBtn, 'open', { compact: true }); // NEW
        overlay.appendChild(marginsBtn); // NEW
        overlay.appendChild(addBoardBtn);
        let currentTaskModule = null;
        let pendingClickAnchor = null;
        let pendingAnchorCell = null; // NEW
        let lastClickAnchor = null;
        let pendingToggleCell = null;
        let manuallyHiddenTaskModule = null;

        function selectedTaskModule() {
            const cells = getSelectionCellsList();
            return cells.length === 1 && isTaskModule(cells[0]) ? cells[0] : null;
        }

        function makeTaskModuleLabelInput(taskModule) {
            const initialLabel = getTaskModuleOverlayLabel(taskModule);
            const input = document.createElement('input');
            input.type = 'text';
            input.value = initialLabel;
            input.setAttribute('aria-label', 'Task label');
            input.style.cssText = 'display:block;box-sizing:border-box;width:100%;min-width:0;margin-bottom:2px;border:1px solid rgba(75,85,99,0.35);border-radius:4px;padding:3px 5px;font:12px Arial,sans-serif;font-weight:600;';
            ['mousedown', 'mouseup', 'click', 'dblclick', 'pointerdown', 'pointerup'].forEach(type => input.addEventListener(type, function (evt) { if (evt && evt.stopPropagation) evt.stopPropagation(); }));
            input.addEventListener('keydown', function (evt) {
                if (evt && evt.stopPropagation) evt.stopPropagation();
                if (evt.key === 'Enter') {
                    input.value = writeTaskModuleOverlayLabel(taskModule, input.value);
                    if (input.blur) input.blur();
                    consumeDomEvent(evt);
                } else if (evt.key === 'Escape') {
                    input.value = initialLabel;
                    consumeDomEvent(evt);
                }
            });
            ['keypress', 'keyup'].forEach(type => input.addEventListener(type, function (evt) { if (evt && evt.stopPropagation) evt.stopPropagation(); }));
            input.addEventListener('blur', function () { input.value = writeTaskModuleOverlayLabel(taskModule, input.value); });
            return input;
        }

        function renderTaskModuleLabelControls(taskModule) {
            labelControls.innerHTML = '';
            labelControls.appendChild(makeTaskModuleLabelInput(taskModule));
        }

        function taskModuleContainsPoint(taskModule, point) {
            if (!taskModule || !point) return false;
            const geo = graph.getCellGeometry ? graph.getCellGeometry(taskModule) : (model.getGeometry ? model.getGeometry(taskModule) : null);
            if (!geo) return true;
            return point.x >= geo.x && point.y >= geo.y && point.x <= geo.x + geo.width && point.y <= geo.y + geo.height;
        }

        function taskMouseEventCell(me, evt) {
            const cell = me && typeof me.getCell === 'function' ? me.getCell() : null;
            if (cell || !evt || !graph.getCellAt || !graph.getPointForEvent) return cell;
            const point = graph.getPointForEvent(evt, false);
            return point ? graph.getCellAt(point.x, point.y) : null;
        }

        function isPlainPrimaryMouseEvent(evt) {
            if (!evt) return false;
            if ((mxEvent.isPopupTrigger && mxEvent.isPopupTrigger(evt)) || evt.button === 2) return false;
            return !mxEvent.isControlDown(evt) && !mxEvent.isMetaDown(evt) && !mxEvent.isShiftDown(evt) && Number(evt.detail || 1) <= 1;
        }

        function isTaskModuleCursorAnchorEvent(evt) {
            return isPlainPrimaryMouseEvent(evt) || !!(evt && ((mxEvent.isPopupTrigger && mxEvent.isPopupTrigger(evt)) || evt.button === 2)); // NEW
        }

        function taskModelPointForEvent(me, evt, fallbackX, fallbackY) {
            if (evt && graph.getPointForEvent) {
                try {
                    const point = graph.getPointForEvent(evt, false);
                    if (point && point.x != null && point.y != null) return { x: Number(point.x) || 0, y: Number(point.y) || 0 }; // CHANGE: validate click anchors in model coordinates
                } catch (_) { }
            }
            const rawX = fallbackX != null ? fallbackX : (me && typeof me.getGraphX === 'function' ? me.getGraphX() : (evt && evt.graphX != null ? evt.graphX : null));
            const rawY = fallbackY != null ? fallbackY : (me && typeof me.getGraphY === 'function' ? me.getGraphY() : (evt && evt.graphY != null ? evt.graphY : null));
            return rawX == null || rawY == null ? null : { x: Number(rawX) || 0, y: Number(rawY) || 0 }; // CHANGE: preserve legacy fallback when no native event point is available
        }

        function mouseAnchorForEvent(me, evt) {
            const graphX = me && typeof me.getGraphX === 'function' ? me.getGraphX() : (evt && evt.graphX != null ? evt.graphX : null);
            const graphY = me && typeof me.getGraphY === 'function' ? me.getGraphY() : (evt && evt.graphY != null ? evt.graphY : null);
            const containerPoint = taskContainerPointForEvent(evt, graphX, graphY);
            const modelPoint = taskModelPointForEvent(me, evt, graphX, graphY); // CHANGE
            if (!modelPoint || !containerPoint) return null;
            return { model: modelPoint, container: containerPoint, source: 'cursor' }; // CHANGE
        }

        function fallbackAnchorForTaskModule(taskModule) {
            const state = graph.view && graph.view.getState ? graph.view.getState(taskModule) : null;
            if (state) return { model: { x: state.x, y: state.y }, container: overlayViewport.fromView(state) };
            const geo = graph.getCellGeometry ? graph.getCellGeometry(taskModule) : (model.getGeometry ? model.getGeometry(taskModule) : null);
            return { model: { x: geo ? geo.x : 0, y: geo ? geo.y : 0 }, container: { x: geo ? geo.x : 0, y: geo ? geo.y : 0 } };
        }

        function overlayAnchorForTaskModule(taskModule) {
            if (pendingClickAnchor && taskModuleContainsPoint(taskModule, pendingClickAnchor.model)) return pendingClickAnchor;
            if (lastClickAnchor && taskModuleContainsPoint(taskModule, lastClickAnchor.model)) return lastClickAnchor;
            return fallbackAnchorForTaskModule(taskModule);
        }

        function positionTaskModuleOverlay(taskModule, anchor) {
            if (anchor && anchor.container) {
                const offsetX = anchor.source === 'cursor' ? TASK_CURSOR_OVERLAY_GAP : TASK_ACTION_OVERLAY_EXTRA_X;
                const offsetY = anchor.source === 'cursor' ? TASK_CURSOR_OVERLAY_GAP : TASK_ACTION_OVERLAY_EXTRA_Y;
                const point = anchor.project ? anchor.project(overlayViewport.camera()) : anchor.container;
                overlayViewport.follow(overlay, point, box => {
                    overlayViewport.move(overlay, box.x + offsetX, box.y + offsetY);
                });
                return true;
            }
            return positionDomOverlayFromCellStateUnclamped(overlay, taskModule, true, false, TASK_ACTION_OVERLAY_EXTRA_Y, TASK_ACTION_OVERLAY_EXTRA_X);
        }

        function rememberTaskModuleCursorAnchor(taskModule, anchor) {
            if (!anchor || anchor.source !== 'cursor' || !taskModuleContainsPoint(taskModule, anchor.model)) return null;
            lastClickAnchor = { model: { x: anchor.model.x, y: anchor.model.y }, container: { x: anchor.container.x, y: anchor.container.y }, source: 'cursor' };
            lastClickAnchor.project = overlayViewport.anchor(lastClickAnchor.container);
            return lastClickAnchor;
        }

        function hideOverlay() {
            overlay.style.display = 'none';
        }

        function showOverlay(taskModule, anchor) {
            if (isTeamPermissionModeActiveForTaskOverlay()) { hideOverlay(); return; } // NEW
            currentTaskModule = taskModule;
            renderTaskModuleLabelControls(taskModule);
            addBoardBtn.textContent = taskModuleAddBoardLabel(taskModule); // NEW
            overlay.style.display = 'flex';
            if (!positionTaskModuleOverlay(taskModule, anchor || fallbackAnchorForTaskModule(taskModule))) hideOverlay();
        }

        mxEvent.addListener(addBoardBtn, 'click', function (evt) {
            mxEvent.consume(evt);
            const taskModule = selectedTaskModule();
            if (!taskModule) return;
            const board = createBoardForTaskModuleState(taskModule); // CHANGE
            if (board && graph.setSelectionCell) graph.setSelectionCell(board);
            if (board && graph.scrollCellToVisible) graph.scrollCellToVisible(board, true);
            overlay.style.display = 'none';
        });

        mxEvent.addListener(marginsBtn, 'click', function (evt) {
            mxEvent.consume(evt);
            const taskModule = selectedTaskModule();
            const modules = taskModulesApi();
            if (taskModule && modules && typeof modules.promptSetModuleMargins === 'function') modules.promptSetModuleMargins(taskModule); // CHANGE
            overlay.style.display = 'none'; // NEW
        });

        function refresh() {
            if (isTeamPermissionModeActiveForTaskOverlay()) { hideOverlay(); return; } // NEW
            const taskModule = selectedTaskModule();
            if (!taskModule) { currentTaskModule = null; manuallyHiddenTaskModule = null; hideOverlay(); return; }
            if (manuallyHiddenTaskModule && manuallyHiddenTaskModule !== taskModule) manuallyHiddenTaskModule = null;
            if (manuallyHiddenTaskModule === taskModule) { currentTaskModule = taskModule; hideOverlay(); return; }
            const rememberedAnchor = rememberTaskModuleCursorAnchor(taskModule, pendingClickAnchor);
            showOverlay(taskModule, rememberedAnchor || overlayAnchorForTaskModule(taskModule));
            pendingClickAnchor = null;
            pendingAnchorCell = null; // NEW
        }

        function onMouseDown(_sender, me) {
            const evt = me && me.getEvent ? me.getEvent() : null;
            if (evt && overlay.contains(mxEvent.getSource ? mxEvent.getSource(evt) : evt.target)) return;
            if (isTeamPermissionModeActiveForTaskOverlay()) { pendingToggleCell = null; pendingClickAnchor = null; pendingAnchorCell = null; hideOverlay(); return; } // NEW
            pendingToggleCell = null;
            pendingClickAnchor = null;
            pendingAnchorCell = null; // NEW
            // CHANGE: Native images extend outside their cells, so inspect control identity before deep hit testing retargets the mouse event.
            const target = evt && (mxEvent.getSource ? mxEvent.getSource(evt) : evt.target); let foldModule = null; // CHANGE
            graph.view.states?.visit?.((_key, state) => { // CHANGE
                if (foldModule || !state.control?.node?.contains(target)) return; // CHANGE
                for (let cell = state.cell; cell; cell = model.getParent(cell)) if (isTaskModule(cell)) { foldModule = cell; break; } // CHANGE
            }); // CHANGE
            if (foldModule) { manuallyHiddenTaskModule = foldModule; hideOverlay(); return; } // CHANGE: keep the popup clear through native release/click; ordinary body clicks retain the existing toggle.
            if (!isTaskModuleCursorAnchorEvent(evt)) return; // CHANGE
            const selected = selectedTaskModule();
            const cell = taskMouseEventCell(me, evt);
            if (!isTaskModule(cell)) return;
            pendingClickAnchor = mouseAnchorForEvent(me, evt);
            pendingAnchorCell = cell; // NEW
            if (selected && cell === selected && isPlainPrimaryMouseEvent(evt)) pendingToggleCell = selected; // CHANGE
        }

        function onMouseUp(_sender, me) {
            const evt = me && me.getEvent ? me.getEvent() : null;
            if (isTeamPermissionModeActiveForTaskOverlay()) { pendingToggleCell = null; pendingClickAnchor = null; pendingAnchorCell = null; hideOverlay(); return; } // NEW
            const selected = selectedTaskModule();
            const toggleCell = pendingToggleCell;
            const anchorCell = pendingAnchorCell; // NEW
            const anchor = pendingClickAnchor || mouseAnchorForEvent(me, evt);
            pendingToggleCell = null;
            pendingAnchorCell = null; // NEW
            if (!toggleCell || selected !== toggleCell || !isPlainPrimaryMouseEvent(evt)) {
                if (anchorCell && selected === anchorCell && isTaskModuleCursorAnchorEvent(evt)) { // NEW
                    lastClickAnchor = rememberTaskModuleCursorAnchor(anchorCell, anchor) || anchor || lastClickAnchor; // NEW
                    showOverlay(anchorCell, lastClickAnchor); // NEW
                }
                pendingClickAnchor = null; // NEW
                return; // CHANGE
            }
            lastClickAnchor = rememberTaskModuleCursorAnchor(toggleCell, anchor) || anchor || lastClickAnchor;
            manuallyHiddenTaskModule = overlay.style.display !== 'none' && currentTaskModule === toggleCell ? toggleCell : null;
            if (manuallyHiddenTaskModule) hideOverlay();
            else { pendingClickAnchor = lastClickAnchor; showOverlay(toggleCell, lastClickAnchor); pendingClickAnchor = null; }
        }

        if (graph.addMouseListener) {
            graph.addMouseListener({ mouseDown: onMouseDown, mouseMove() {}, mouseUp: onMouseUp });
        }

        const requestRefresh = createDeferredTaskOverlayRefresh(refresh);
        graph.getSelectionModel().addListener(mxEvent.CHANGE, requestRefresh);
        bindTeamPermissionModeOverlayRefresh(requestRefresh); // NEW
        addGraphViewRefreshListener(requestRefresh);
        requestRefresh();
    }

    // Shared presentation services retain Task Manager behavior and keep model commands separate. // NEW
    graph.__trellisTaskUi = Object.freeze({ overlayViewport, ensureControlHost: ensureTaskControlOverlayHost, getCellVisualBounds, positionDomOverlayFromBounds, makeRoleAvatarNode, makeNameInput, showDialog: showTaskManagerDialogImpl, applyButtonStyle: applyTaskButtonStyle }); // NEW

    function installSelectedCardActionOverlay() {
        if (graph.__trellisTaskCardOverlayInstalled || !document || !document.createElement) return;
        graph.__trellisTaskCardOverlayInstalled = true;
        const host = ensureTaskControlOverlayHost();
        if (!host) return;
        const overlay = document.createElement('div');
        overlay.className = 'trellis-task-selected-card-actions';
        overlay.style.cssText = 'position:absolute;display:none;flex-direction:column;align-items:stretch;gap:4px;background:var(--trellis-surface-base,#fff);border:1px solid var(--trellis-surface-ink,#111);padding:4px;font:12px Arial,sans-serif;pointer-events:auto;'; // CHANGE: shared dialog colors retain original fallbacks outside panels.
        overlay.style.zIndex = String(GRAPH_OVERLAY_Z.CONTROL);
        host.appendChild(overlay);
        registerTaskOverlayGestureElement(overlay);
        mxEvent.addListener(overlay, 'mousedown', evt => mxEvent.consume(evt));
        mxEvent.addListener(overlay, 'mouseup', evt => mxEvent.consume(evt));

        function add(label, fn, variant) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = label;
            btn.style.cssText = 'font:12px Arial,sans-serif;padding:3px 6px;';
            applyTaskButtonStyle(btn, variant || 'neutral', { compact: true });
            mxEvent.addListener(btn, 'click', function (evt) { mxEvent.consume(evt); const cards = selectedKanbanCards(); if (cards.length) fn(cards); requestRefresh(); });
            overlay.appendChild(btn);
            return btn;
        }

        let assignmentPicker = null;
        let assignmentPickerSignature = '';
        let manuallyHiddenCard = null; // NEW: dismissal belongs to this single selection, independently of drag suppression.

        function singleSelectedCard() { // NEW
            const cells = getSelectionCellsList(); // NEW
            return cells.length === 1 && isKanbanCard(cells[0]) ? cells[0] : null; // NEW
        } // NEW

        function toggleCardActions(card) {
            if (singleSelectedCard() !== card) return;
            manuallyHiddenCard = manuallyHiddenCard === card ? null : card;
            refresh();
        }

        function refreshCardSelection() { // NEW
            const card = singleSelectedCard(); // NEW
            if (manuallyHiddenCard !== card) manuallyHiddenCard = null; // NEW: reset synchronously, including leave-and-return before a deferred refresh.
            requestRefresh(); // NEW
        } // NEW

        function closeAssignmentPicker(restoreActions) {
            overlayViewport.forget(assignmentPicker);
            assignmentPicker?.__popup?.dispose(); assignmentPicker?.__draftEditor?.dispose(); // NEW
            if (assignmentPicker && assignmentPicker.parentNode) assignmentPicker.parentNode.removeChild(assignmentPicker);
            assignmentPicker = null;
            assignmentPickerSignature = '';
            if (assignBtn) assignBtn.setAttribute('aria-expanded', 'false');
            if (restoreActions !== false) requestRefresh();
        }

        function positionAssignmentPickerFromBounds(picker, bounds) {
            if (!picker || !bounds) return false;
            overlayViewport.follow(picker, bounds, box => {
                if (picker.__popup) picker.__popup.reposition();
                else overlayViewport.move(picker, box.x + TASK_ACTION_OVERLAY_EXTRA_X,
                    Math.max(0, box.y + box.height + 6 + TASK_ACTION_OVERLAY_EXTRA_Y));
            }, true);
            return true;
        }

        function assignmentContextSignature(context) { // NEW: stale drafts never apply to changed graph state
            if (!context) return '';
            const profileById = new Map(context.roster.map(profile => [profile.id, profile]));
            context.cards.forEach(card => resolveCardAssigneeProfiles(card, context.board).forEach(profile => profileById.set(profile.id, profile)));
            return [
                context.board.id || '',
                JSON.stringify(context.teams.map(team => [team.id, team.cellId, team.name, team.ids])),
                Array.from(getLinkSet(context.board)).sort().join(','),
                context.cards.map(card => JSON.stringify([card.id, getTaskAssigneeRoleIds(card), getTaskAssigneeTeamIds(card)])).join('|'),
                Array.from(profileById.values()).sort((a, b) => a.id.localeCompare(b.id)).map(profile => [profile.id, profile.name, profile.roleTitle, profile.cardTitle, profile.imageSource, profile.eligible ? '1' : '0'].join('~')).join('|')
            ].join('||');
        }

        function appendPickerProfileRow(parent, profile, controls) {
            const row = document.createElement('div');
            row.className = 'trellis-task-assignee-picker-row';
            row.setAttribute('data-search-text', (profile.name + ' ' + profile.roleTitle + ' ' + profile.cardTitle).toLowerCase());
            row.style.cssText = 'display:grid;grid-template-columns:28px minmax(0,1fr) auto;overflow-wrap:anywhere;gap:6px;align-items:center;padding:3px 2px;';
            row.appendChild(makeRoleAvatarNode(profile, 24, navigateToRoleProfile));
            const label = document.createElement('div');
            const name = document.createElement('div');
            name.textContent = profile.name;
            name.style.fontWeight = '700';
            const title = document.createElement('div');
            title.className = 'trellis-task-assignee-title';
            title.textContent = profile.roleTitle.replace(/\s+/g, ' ').trim();
            title.style.cssText = 'font-size:11px;color:var(--trellis-surface-muted,#4B5563);'; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            label.appendChild(name); label.appendChild(title); row.appendChild(label);
            const controlHost = document.createElement('div');
            controlHost.style.cssText = 'display:flex;gap:12px;align-items:center;justify-content:flex-end;';
            controls(controlHost);
            row.appendChild(controlHost);
            parent.appendChild(row);
            return row;
        }

        function makeLabeledCheckbox(labelText) {
            const label = document.createElement('label');
            label.style.cssText = 'display:inline-flex;gap:3px;align-items:center;font-size:11px;white-space:nowrap;';
            const input = document.createElement('input');
            input.type = 'checkbox';
            label.appendChild(input);
            const text = document.createElement('span');
            text.textContent = labelText;
            label.appendChild(text);
            return { label, input };
        }

        function openAssignmentPicker(cards) {
            if (isTeamPermissionModeActiveForTaskOverlay()) { closeAssignmentPicker(false); overlay.style.display = 'none'; return; } // NEW
            const context = getAssignmentSelectionContext(cards);
            if (!context) return;
            if (assignmentPicker && assignmentPickerSignature === assignmentContextSignature(context) && assignmentPicker.__draftEditor?.active()) { assignmentPicker.__popup?.open(); assignBtn.setAttribute('aria-expanded', 'true'); assignmentPicker.querySelector('input')?.focus(); return; } // NEW: reopen the retained draft without reconstructing its controls.
            const rosterIds = new Set(context.roster.map(profile => profile.id));
            const profileById = new Map(context.roster.map(profile => [profile.id, profile]));
            context.cards.forEach(card => resolveCardAssigneeProfiles(card, context.board).forEach(profile => profileById.set(profile.id, profile)));
            if (!profileById.size && !context.teams.length && !context.cards.some(card => getTaskAssigneeTeamIds(card).length)) return;
            closeAssignmentPicker(false);
            const picker = document.createElement('div');
            picker.className = 'trellis-task-assignee-picker';
            picker.classList.add('trellis-surfaces'); // NEW: shared surface hierarchy.
            picker.setAttribute('role', 'dialog');
            picker.setAttribute('aria-label', 'Assign task cards');
            installTaskReviewStyles();
            picker.style.cssText = 'position:absolute;width:694px;box-sizing:border-box;max-width:calc(100vw - 16px);height:430px;max-height:430px;display:flex;flex-direction:column;background:var(--trellis-surface-base,#fff);border:1px solid var(--trellis-surface-ink,#111);border-radius:4px;box-shadow:0 4px 16px rgba(0,0,0,.25);padding:12px;pointer-events:auto;font:12px Arial,sans-serif;z-index:' + GRAPH_OVERLAY_Z.CONTROL_TOP + ';'; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            picker.addEventListener('mousedown', consumeDomEvent);
            const search = document.createElement('input');
            search.type = 'search';
            search.placeholder = 'Search people, teams or roles';
            search.setAttribute('aria-label', 'Search people, teams or roles');
            search.style.cssText = 'box-sizing:border-box;width:100%;margin-bottom:5px;padding:4px 6px;font:12px Arial,sans-serif;';
            const layout = document.createElement('div'), roster = document.createElement('div'), assigned = document.createElement('div');
            const list = document.createElement('div'), selection = document.createElement('div');
            const rosterTitle = document.createElement('strong'), summary = document.createElement('strong');
            rosterTitle.textContent = 'People and teams';
            summary.setAttribute('aria-live', 'polite');
            layout.className = 'trellis-task-review';
            selection.className = 'trellis-task-review-list';
            list.style.cssText = 'overflow:auto;min-height:0;scrollbar-width:thin;';
            roster.append(rosterTitle, search, list);
            assigned.append(summary, selection);
            layout.append(roster, assigned);
            picker.appendChild(layout);
            const users = graph.__trellisUsers || window.Trellis?.users;
            const single = context.cards.length === 1;
            const drafts = new Map(), rows = [], sections = [];
            const assignedTeams = new Set(context.cards.flatMap(getTaskAssigneeTeamIds));
            const missingTeams = [...assignedTeams].filter(id => !context.teamsById.has(id)).map(unavailableTeam);
            const roleTeams = new Map();
            for (const team of context.teams) for (const member of team.members) {
                if (!roleTeams.has(member.id)) roleTeams.set(member.id, []);
                roleTeams.get(member.id).push(team);
            }

            // A role has one draft, even when it appears in multiple sections.
            function draftFor(item) {
                const key = (item.team ? 'team:' : 'role:') + item.id;
                if (!drafts.has(key)) {
                    const read = item.team ? getTaskAssigneeTeamIds : getTaskAssigneeRoleIds;
                    const original = new Set(context.cards.filter(card => read(card).includes(item.id)));
                    const existing = original.size > 0;
                    drafts.set(key, { item, original, selected: existing, existing, savedExisting: existing,
                        all: item.eligible && original.size === context.cards.length, controls: [] });
                }
                return drafts.get(key);
            }
            function includesCard(draft, card) {
                return single ? draft.selected : draft.all || (draft.existing && draft.original.has(card));
            }
            function addControls(host, item) {
                const draft = draftFor(item);
                function changed(input) {
                    if (item.team && input.checked) {
                        const section = sections.find(group => group.team === item);
                        if (section) { section.expanded = true; filterGroups(); }
                    }
                    refreshDraft();
                }
                const control = makeLabeledCheckbox(single ? (item.team ? 'Assign team' : 'Direct') : 'Existing');
                const all = !single && makeLabeledCheckbox('All cards');
                draft.controls.push({ control, all });
                control.input.setAttribute('aria-label', item.name + ' ' + control.label.textContent);
                control.input.addEventListener('change', () => {
                    if (single) draft.selected = control.input.checked;
                    else draft.existing = control.input.checked;
                    changed(control.input);
                });
                host.appendChild(control.label);
                if (all) {
                    all.input.setAttribute('aria-label', item.name + ' All cards');
                    all.input.addEventListener('change', () => {
                        draft.all = all.input.checked;
                        if (draft.all) { draft.savedExisting = draft.existing; draft.existing = true; }
                        else draft.existing = draft.savedExisting;
                        changed(all.input);
                    });
                    host.appendChild(all.label);
                }
            }

            function addSection(label, profiles, team, unavailable = false) {
                if (!team && !profiles.length && !unavailable) return;
                const section = document.createElement('section');
                section.className = 'trellis-task-assignee-picker-group';
                section.dataset.trellisSurface = 'inset';
                const heading = document.createElement('div');
                heading.style.cssText = 'display:flex;align-items:center;gap:6px;padding:4px 2px;border-bottom:1px solid var(--trellis-surface-border,#D1D5DB);';
                const toggle = document.createElement('button');
                toggle.type = 'button';
                toggle.dataset.trellisButtonException = 'avatar';
                toggle.style.cssText = 'flex:1;min-width:0;text-align:left;border:0;padding:2px;background:transparent;font:inherit;font-weight:700;overflow-wrap:anywhere;cursor:pointer;color:' +
                    (unavailable ? 'var(--trellis-warning,#B45309)' : 'var(--trellis-surface-ink,#111)');
                const group = { section, toggle, label, team, rows: [], expanded: !team || assignedTeams.has(team.id) };
                sections.push(group);
                toggle.disabled = !profiles.length;
                if (toggle.disabled) toggle.style.cursor = 'default';
                toggle.addEventListener('click', () => { group.expanded = !group.expanded; filterGroups(); });
                heading.appendChild(toggle);
                if (team) addControls(heading, team);
                section.appendChild(heading);
                if (team && !profiles.length) {
                    const warning = document.createElement('div');
                    warning.style.cssText = 'padding:3px 0 4px 18px;color:var(--trellis-warning,#a04714);font-size:11px';
                    warning.textContent = '⚠ No eligible members';
                    section.appendChild(warning);
                }
                for (const profile of profiles.slice().sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))) {
                    const row = appendPickerProfileRow(section, profile, host => addControls(host, profile));
                    row.style.paddingLeft = '14px';
                    const source = document.createElement('span');
                    source.style.cssText = 'color:var(--trellis-accent,#2563b8);font-weight:600';
                    row.querySelector('.trellis-task-assignee-title').appendChild(source);
                    const entry = { row, profile, source };
                    group.rows.push(entry);
                    rows.push(entry);
                }
                list.appendChild(section);
            }

            for (const team of context.teams) addSection(team.name + ' (' + team.members.length + ')', team.members, team);
            addSection('Unassigned', context.roster.filter(profile => !roleTeams.has(profile.id)));
            const unavailable = [...profileById.values()].filter(profile => !rosterIds.has(profile.id));
            if (unavailable.length || missingTeams.length) addSection('Unavailable assignments', [...unavailable, ...missingTeams], null, true);

            const emptySearch = document.createElement('div');
            emptySearch.textContent = 'No matching people, teams or roles';
            emptySearch.style.cssText = 'padding:12px;text-align:center;color:var(--trellis-surface-muted,#6B7280)';
            list.appendChild(emptySearch);
            function filterGroups() {
                const query = search.value.trim().toLowerCase();
                let visible = false;
                for (const group of sections) {
                    const match = group.label.toLowerCase().includes(query);
                    const expanded = !!query || group.expanded;
                    group.toggle.textContent = (group.rows.length ? (expanded ? '▾ ' : '▸ ') : '　') + (group.team ? '👥 ' : '') + group.label;
                    group.toggle.setAttribute('aria-expanded', String(expanded));
                    let show = match;
                    for (const { row } of group.rows) {
                        const found = match || row.dataset.searchText.includes(query);
                        row.style.display = expanded && found ? 'grid' : 'none';
                        show ||= found;
                    }
                    group.section.style.display = show ? '' : 'none';
                    visible ||= show;
                }
                emptySearch.style.display = visible ? 'none' : 'block';
                picker.__popup?.reposition();
            }
            search.addEventListener('input', filterGroups);
            const warning = document.createElement('div');
            warning.style.cssText = 'color:var(--trellis-warning,#a04714);padding:4px;max-height:70px;overflow:auto';
            picker.appendChild(warning);
            // Project the same draft onto the summary, independent of search and collapsed groups.
            function renderAssigned() {
                const scroll = selection.scrollTop;
                const entries = [];
                let people = 0;
                const active = draft => single ? draft.selected : draft.all || draft.existing;
                for (const draft of drafts.values()) {
                    const {item} = draft;
                    const direct = active(draft);
                    const via = item.team ? [] : (roleTeams.get(item.id) || []).filter(team => active(draftFor(team)));
                    if (!direct && !via.length) continue;
                    if (!item.team) people++;
                    const labels = [];
                    if (direct) labels.push(single ? (item.team ? 'Team' : 'Direct') :
                        (draft.all ? 'All cards' : 'Existing · ' + draft.original.size + ' of ' + context.cards.length));
                    if (!item.eligible) labels.push('Unavailable');
                    if (via.length) labels.push('via ' + via.map(team => team.name).join(', '));
                    entries.push({ draft, direct, via, labels });
                }
                summary.textContent = (single ? 'Assigned to this task' : 'Assigned across ' + context.cards.length + ' cards') +
                    ' · ' + people + (people === 1 ? ' person' : ' people');
                entries.sort((a,b) => Number(!!b.draft.item.team) - Number(!!a.draft.item.team) || a.draft.item.name.localeCompare(b.draft.item.name));
                selection.replaceChildren();
                if (!entries.length) selection.textContent = 'No assignments yet.';
                for (const {draft, direct, via, labels} of entries) {
                    const {item} = draft;
                    const row = document.createElement('div'), label = document.createElement('div'), source = document.createElement('small');
                    label.className = 'task-review-label';
                    label.textContent = (item.team ? 'Team · ' : '') + item.name;
                    source.textContent = labels.join(' · ');
                    label.appendChild(source);
                    if (!item.team) row.appendChild(makeRoleAvatarNode(item, 24, navigateToRoleProfile));
                    row.appendChild(label);
                    const action = document.createElement('button');
                    action.type = 'button';
                    action.textContent = direct ? 'Remove' : 'View team';
                    action.title = direct ? 'Remove ' + item.name + (via.length ? ' directly. Team assignments remain.' : ' from the selected tasks.') : 'Show ' + via[0].name + ' in the roster.';
                    action.setAttribute('aria-label', action.title);
                    applyTaskButtonStyle(action, direct ? 'close' : 'open', {compact:true});
                    action.addEventListener('click', () => {
                        if (!direct) {
                            const group = sections.find(g => g.team === via[0]);
                            search.value = '';
                            group.expanded = true;
                            filterGroups();
                            const controls = draftFor(group.team).controls[0];
                            (controls.all || controls.control).input.focus();
                            group.section.scrollIntoView?.({block:'nearest'});
                            return;
                        }
                        draft.all = draft.existing = draft.selected = draft.savedExisting = false;
                        refreshDraft();
                        search.focus({preventScroll:true});
                    });
                    row.appendChild(action);
                    selection.appendChild(row);
                }
                selection.scrollTop = scroll;
            }
            function refreshDraft() {
                renderAssigned();
                for (const draft of drafts.values()) for (const { control, all } of draft.controls) {
                    control.input.checked = single ? draft.selected : draft.existing;
                    control.input.disabled = !single && (draft.all || !draft.original.size);
                    if (all) {
                        all.input.checked = draft.all;
                        all.input.disabled = !draft.item.eligible;
                    }
                }
                for (const { row, profile, source } of rows) {
                    const via = profile.team ? [] : (roleTeams.get(profile.id) || []).filter(team =>
                        context.cards.some(card => includesCard(draftFor(team), card)));
                    source.textContent = via.length ? ' · via ' + via.map(team => team.name).join(', ') : '';
                    row.style.background = via.length ? 'rgba(59,130,246,.09)' : '';
                }
                warning.textContent = users?.taskAccessWarnings?.(context.cards.map(card => ({
                    card, roles: context.roster.filter(profile => includesCard(draftFor(profile), card) ||
                        roleTeams.get(profile.id)?.some(team => includesCard(draftFor(team), card))).map(profile => profile.cell)
                }))).join(' · ') || '';
                warning.hidden = !warning.textContent;
                picker.__popup?.reposition();
            }
            refreshDraft();
            filterGroups();

            const footer = document.createElement('div');
            footer.style.cssText = 'display:flex;justify-content:flex-end;gap:6px;margin-top:6px;padding-top:5px;border-top:1px solid var(--trellis-surface-border,#D1D5DB);'; // CHANGE: shared dialog colors retain original fallbacks outside panels.
            const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = 'Cancel'; applyTaskButtonStyle(cancel, 'close', { compact: true }); // CHANGE: assignment cancellation uses the red outline.
            const apply = document.createElement('button'); apply.type = 'button'; apply.textContent = 'Apply'; applyTaskButtonStyle(apply, 'neutral', { compact: true });
            apply.title = "Apply the chosen team and individual assignments to the selected task cards."; // CHANGE: explicit action tooltip.
            cancel.addEventListener('click', function (evt) { consumeDomEvent(evt); closeAssignmentPicker(); });
            function saveAssignments() { // NEW: Apply and the existing editor decision share this domain command.
                const liveContext = getAssignmentSelectionContext(selectedKanbanCards());
                if (!liveContext || assignmentContextSignature(liveContext) !== assignmentPickerSignature) { return false; }
                const nextIdsByCard = new Map(), nextTeamsByCard = new Map();
                for (const card of liveContext.cards) {
                    const ids = [], teams = [];
                    for (const draft of drafts.values()) {
                        if (includesCard(draft, card)) (draft.item.team ? teams : ids).push(draft.item.id);
                    }
                    nextIdsByCard.set(card, ids);
                    nextTeamsByCard.set(card, teams);
                }
                taskCommands.applyTaskAssignmentSets(liveContext.cards, nextIdsByCard, nextTeamsByCard);
                return true; // NEW
            } // NEW
            apply.addEventListener('click', function (evt) { consumeDomEvent(evt); if (picker.__draftEditor?.guarded) void picker.__draftEditor.commit().then(ok => { if (ok) closeAssignmentPicker(); }); else if (saveAssignments()) closeAssignmentPicker(); }); // CHANGE
            footer.appendChild(cancel); footer.appendChild(apply); picker.appendChild(footer);
            host.appendChild(picker);
            const pickerBounds = getCellStateBounds(context.cards, picker.parentNode);
            if (!positionAssignmentPickerFromBounds(picker, pickerBounds)) { picker.parentNode.removeChild(picker); return; }
            assignmentPicker = picker;
            assignmentPickerSignature = assignmentContextSignature(context);
            const valid = () => !!getAssignmentSelectionContext(selectedKanbanCards()) && assignmentContextSignature(getAssignmentSelectionContext(selectedKanbanCards())) === assignmentPickerSignature && context.cards.every(card => !graph.isCellEditable || graph.isCellEditable(card)); // NEW
            picker.__popup = window.TrellisPopup?.create({ element: picker, owner: graph.container, anchor: () => window.TrellisPopup.graphAnchor(graph, context.cards), boundary: graph.container, requestClose(reason, event) { const result = picker.__draftEditor.requestClose(reason, event); if (reason === 'anchor-hidden' || reason === 'modal') { assignBtn.setAttribute('aria-expanded', 'false'); requestRefresh(); } return result; } }); // NEW
            if (picker.__popup) picker.__draftEditor = window.TrellisPopup.editor({ ui, element: picker, popup: picker.__popup, title: 'task assignments', cells: context.cards, valid, // NEW
                capture: () => [...drafts].map(([id, draft]) => [id, { selected: draft.selected, existing: draft.existing, all: draft.all, savedExisting: draft.savedExisting }]),
                restore(snapshot) { for (const [id, draft] of snapshot) Object.assign(drafts.get(id), draft); refreshDraft(); },
                save: saveAssignments, discard: reason => closeAssignmentPicker(reason === 'owner-lost' ? false : undefined), reveal: () => graph.scrollCellToVisible?.(context.cards[0]), returnFocus: () => { if (assignBtn.isConnected) assignBtn.focus({ preventScroll: true }); } }); // NEW
            picker.__popup?.open(); // NEW
            assignBtn.setAttribute('aria-expanded', 'true');
            overlay.style.display = 'none';
            search.focus();
        }

        const planning = document.createElement('div'); // NEW
        planning.classList.add('trellis-surfaces'); // NEW: shared surface hierarchy.
        planning.className = 'trellis-task-planning-controls'; // CHANGE
        planning.style.cssText = 'display:flex;flex-direction:column;gap:5px;width:300px;max-width:calc(100vw - 32px);font:12px Arial,sans-serif;'; // CHANGE
        ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'click', 'dblclick', 'keydown', 'keypress', 'keyup'].forEach(type => planning.addEventListener(type, stopDomPropagation)); // NEW: keep native input focus and keyboard behaviour.
        planning.addEventListener('toggle', () => requestRefresh(), true); // NEW: remeasure expanded controls.
        planning.addEventListener('keydown', event => { if (event.key === 'Escape') { planningSignature = ''; requestRefresh(); } }); // NEW
        overlay.appendChild(planning); // CHANGE
        let planningSignature = '', planningCard = null, planningHold = null, planningTransition = false; // CHANGE // CHANGE

        /** Keep an open checkbox draft and keyboard focus during unrelated graph/view refreshes. */ // NEW
        let planningOwner = null, planningValue = null, planningConflict = false;
        function renderPlanningControls(card) { // CHANGE
            if (planningOwner) try {planningOwner.assertOwner();} catch (_) {planningHold?.dispose(true);planningHold=null;planningSignature='';planningCard=null;planning.replaceChildren();planningOwner=null;} // NEW: retire a prior owner's unfinished checkbox draft.
            if (planningHold?.frozen?.()) return; // CHANGE: model updates must not replace a retained planning draft.
            // A queued view refresh must not dismiss the conflict before the user can read it.
            if (card && planningCard === card && planningSignature && planningConflict) return;
            if (!card || !graph.__trellisEquipment) { if (!planningHold?.dirty?.()) { planningHold?.dispose(true); planningHold = null; } planning.style.display = planningHold?.dirty?.() ? 'flex' : 'none'; planningSignature = ''; planningCard = null; return; } // CHANGE
            const equipment = graph.__trellisEquipment; // CHANGE
            let result; // CHANGE
            try { result = equipment.recommendForTask(card); } // CHANGE
            catch (error) { planning.replaceChildren(); planning.textContent = 'Equipment planning unavailable: ' + error.message; planning.style.display = ''; return; } // CHANGE
            const context = result.context; // CHANGE
            const originalValue = taskPlanningSnapshot(card);
            const signature = JSON.stringify([card.id, context.taskTypeId, context.quantity, context.crewSize, context.bedConditions, context.cropId, context.inventory, result.candidates.map(item => [item.equipment.id, item.unmet, item.unknown]), canEditTaskPlanning(card)]);
            planning.style.display = 'flex'; // CHANGE
            if (planningCard === card && planningSignature === signature && taskDisplayEqual(planningValue, originalValue)) return;
            if (planningHold?.dirty?.()) { // CHANGE: model/view refresh must not replace an unfinished tool selection.
                if (!planningTransition && planningCard !== card) { // CHANGE
                    planningTransition = true; void planningHold.transition(() => { planningHold?.dispose(true); planningHold = null; planningSignature = ''; renderPlanningControls(card); }).finally(() => { planningTransition = false; }); // CHANGE
                } // CHANGE
                return; // CHANGE
            } // CHANGE
            planningHold?.dispose(true); planningHold = null; // CHANGE
            planningOwner=preferences?.bucket('task-planning-draft',[],{cell:card}); planningCard = card; planningSignature = signature; planning.replaceChildren(); // CHANGE // CHANGE
            planningValue = originalValue;
            planningConflict = false;
            const editable = canEditTaskPlanning(card), owner = planningOwner, root = model.getRoot();
            const actor = (graph.__trellisUsers || window.Trellis?.users)?.getCurrentUser?.()?.id;
            const source = taskPlanningSeriesInfo(card).source;
            const template = source && getAttr(source, 'task_template_json');
            const message = document.createElement('div'); message.setAttribute('role', 'status'); message.style.cssText = 'font-size:11px;max-width:320px;white-space:normal;'; // CHANGE
            function button(label, action, parent = planning, variant = 'neutral', tooltip) { // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                const node = document.createElement('button'); node.type = 'button'; node.textContent = label; if (tooltip) node.title = tooltip; // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                applyTaskButtonStyle(node, variant, { compact: true }); node.addEventListener('click', event => { consumeDomEvent(event); action(); }); // CHANGE
                parent.appendChild(node); return node; // CHANGE
            } // CHANGE
            async function save(patch, scope) {
                function validateDraft() {
                    const users = graph.__trellisUsers || window.Trellis?.users;
                    if (graph.getModel() !== model || root !== model.getRoot() || actor !== users?.getCurrentUser?.()?.id) {
                        throw new Error('The active user or document changed. Reopen this view.');
                    }
                    const live = model.getCell(card.id);
                    if (!live) throw new Error('This task no longer exists.');
                    if (live !== card) throw new Error(taskUpdatedMessage);
                    const selected = selectedKanbanCards();
                    if (selected.length !== 1 || selected[0] !== card) throw new Error('The selected task has changed. Select the original task to continue.');
                    owner?.assertOwner();
                    if (!planning.contains(message)) throw new Error(taskUpdatedMessage);
                    if (!taskDisplayEqual(originalValue, taskPlanningSnapshot(card))) {
                        planningConflict = true;
                        throw new Error(taskUpdatedMessage);
                    }
                    if (!canEditTaskPlanning(card)) throw new Error('You no longer have permission to edit this task.');
                    if (scope === 'series' && (taskPlanningSeriesInfo(card).source !== source || getAttr(source, 'task_template_json') !== template)) {
                        throw new Error('The recurring series changed. Open the selection again.');
                    }
                }
                const enabled = planning.querySelectorAll('button:enabled,select:enabled,input:enabled');
                try {
                    validateDraft();
                    enabled.forEach(node => { node.disabled = true; });
                    if (hold) {
                        await hold.acquire();
                        validateDraft();
                    }
                    await saveTaskPlanningChange(card, patch, scope, validateDraft);
                    hold?.complete?.();
                    if (planning.contains(message)) { planningSignature = ''; requestRefresh(); }
                    return true;
                } catch (error) {
                    message.textContent = error.message;
                    if (!hold?.frozen?.() && canEditTaskPlanning(card)) enabled.forEach(node => { node.disabled = false; });
                    return false;
                }
            }
            function chooseScope(patch, parent) { // CHANGE
                const info = taskPlanningSeriesInfo(card); // CHANGE
                if (!info.recurring) { void save(patch, 'occurrence'); return; } // CHANGE
                planning.querySelector('.trellis-task-planning-scope')?.remove(); // CHANGE
                const scope = document.createElement('div'); scope.className = 'trellis-task-planning-scope'; scope.setAttribute('role', 'group'); scope.setAttribute('aria-label', 'Apply planning change to'); // CHANGE
                scope.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;padding:6px 0;'; // CHANGE
                const note = document.createElement('div'); note.textContent = 'Change this task or its repeating schedule?'; note.style.width = '100%'; scope.appendChild(note); // CHANGE // CHANGE: plain-language UI.
                button('This task', () => void save(patch, 'occurrence'), scope, "add", "Change this task only."); // CHANGE // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
                const series = button('Repeating schedule', () => void save(patch, 'series'), scope, "add", "Change the repeating task schedule."); // CHANGE // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
                const users = graph.__trellisUsers || window.Trellis?.users; // CHANGE
                series.disabled = !!info.reason || !window.USL?.scheduler?.taskPlanning || !!(users?.canManagePlanting && !users.canManagePlanting(info.source)); // CHANGE
                if (series.disabled) series.title = info.reason || 'Source planting editing is unavailable or not permitted.'; // CHANGE
                button('Cancel', () => { planningSignature = ''; requestRefresh(); }, scope, "close"); // CHANGE
                parent.appendChild(scope); scope.querySelector('button')?.focus(); // CHANGE
            } // CHANGE
            const typeLabel = document.createElement('label'); typeLabel.textContent = 'Task type'; // CHANGE
            const typeSelect = document.createElement('select'); typeSelect.setAttribute('aria-label', 'Task type'); typeSelect.style.cssText = 'display:block;box-sizing:border-box;width:100%;font:inherit;padding:4px;'; // CHANGE
            const taskTypes = context.moduleCell ? equipment.readTaskTypeRegistry(context.scope) : []; // CHANGE
            const placeholder = document.createElement('option'); placeholder.value = ''; placeholder.textContent = 'Choose task type'; typeSelect.appendChild(placeholder); // CHANGE
            const groups = equipment.groupedTaskTypeOptions?.(taskTypes, [], '') || [{options:taskTypes}];
            for (const group of groups) {
                const parent = group.name ? document.createElement('optgroup') : typeSelect;
                if (group.name) { parent.label = group.name; typeSelect.appendChild(parent); }
                for (const type of group.options) {
                    const option = document.createElement('option'); option.value = type.id;
                    option.textContent = type.name; parent.appendChild(option);
                }
            }
            if (context.taskTypeId && !taskTypes.some(type => type.id === context.taskTypeId)) { // CHANGE
                const missing = document.createElement('option'); missing.value = context.taskTypeId; missing.textContent = 'Unavailable type: ' + context.taskTypeId; typeSelect.appendChild(missing); // CHANGE
            } // CHANGE
            if (readTaskPlanningOverride(card.value).taskTypeId && taskPlanningSeriesInfo(card).rule) { // NEW
                const inherit = document.createElement('option'); inherit.value = '__inherit__'; inherit.textContent = 'Use source task type'; typeSelect.appendChild(inherit); // CHANGE
            } // CHANGE
            typeSelect.value = context.taskTypeId || ''; typeSelect.disabled = !editable || !taskTypes.length; // CHANGE
            typeSelect.addEventListener('change', () => { if (typeSelect.value) chooseScope({ taskTypeId: typeSelect.value === '__inherit__' ? null : typeSelect.value }, planning); }); // CHANGE
            typeLabel.appendChild(typeSelect); planning.appendChild(typeLabel); // CHANGE
            const tools = document.createElement('details'); tools.className = 'trellis-task-equipment-dropdown'; // CHANGE
            tools.classList.add('trellis-surfaces'); tools.dataset.trellisSurface = 'inset'; // NEW: shared surface hierarchy.
            const heading = document.createElement('summary'); heading.style.cssText = 'cursor:pointer;padding:4px;border:1px solid var(--trellis-control-border,#aaa);border-radius:3px;'; // CHANGE
            const names = result.selected.map(item => item.equipment.name); // CHANGE
            heading.textContent = result.selection === null ? 'Suggested tools (' + result.available.length + ')' : 'Selected tools: ' + (names.length ? names.slice(0, 2).join(', ') + (names.length > 2 ? ' +' + (names.length - 2) : '') : 'No tools'); // CHANGE
            if (equipment.equipmentThumbnail && result.selection !== null) {
                for (const entry of result.selected.slice(0, 2).reverse()) heading.prepend(equipment.equipmentThumbnail(entry.equipment, 20));
            }
            tools.appendChild(heading); // CHANGE
            const list = document.createElement('div'); list.style.cssText = 'max-height:240px;overflow:auto;padding:5px;'; tools.appendChild(list); // CHANGE
            const draft = new Set(result.selection || []), displayed = new Set(); // CHANGE
            const note = document.createElement('div'); note.textContent = 'Choose tools and Apply to use them in the estimate. Only the best independent saving applies; marked rules can combine. Each selected tool adds its setup and cleanup time.'; list.appendChild(note); // CHANGE
            const estimate = document.createElement('div'); estimate.className = 'trellis-task-equipment-preview'; estimate.style.cssText = 'font-size:11px;padding:5px 0;white-space:normal;'; // CHANGE
            function updateEstimate() { // CHANGE
                const preview = equipment.estimatePlanningSelection(context, [...draft]); // CHANGE
                estimate.textContent = preview.estimatedHours == null ? 'Previous estimate retained. ' + preview.problems.join(' ') : 'Estimated workload: ' + Math.round(preview.estimatedHours * 60) + ' minutes. ' + preview.problems.join(' '); // CHANGE
            } // CHANGE
            function group(label, entries, opportunities) { // CHANGE
                const pending = entries.filter(item => !displayed.has(item.equipment.id)); if (!pending.length) return; // CHANGE
                const title = document.createElement('strong'); title.textContent = label; title.style.cssText = 'display:block;margin-top:8px;'; list.appendChild(title); // CHANGE
                pending.forEach(item => { // CHANGE
                    displayed.add(item.equipment.id); // CHANGE
                    const row = document.createElement('label'); row.style.cssText = 'display:flex;gap:5px;align-items:flex-start;margin:6px 0;white-space:normal;'; // CHANGE
                    const check = document.createElement('input'); check.type = 'checkbox'; check.value = item.equipment.id; check.checked = draft.has(item.equipment.id); // CHANGE
                    check.dataset.unavailable = String(!!opportunities && !check.checked); check.disabled = !editable || check.dataset.unavailable === 'true'; // CHANGE
                    check.setAttribute('aria-label', item.equipment.name); // CHANGE
                    check.addEventListener('change', () => { if (check.checked) draft.add(check.value); else draft.delete(check.value); updateEstimate(); }); // CHANGE
                    const text = document.createElement('span'), name = document.createElement('strong'); name.textContent = item.equipment.name; text.appendChild(name); // CHANGE
                    const reasons = document.createElement('div'); reasons.style.fontSize = '11px'; reasons.textContent = [...item.reasons, ...item.unmet, ...item.unknown, ...(!item.relevant ? ['Does not match this task type.'] : [])].join(' '); text.appendChild(reasons); // CHANGE
                    row.appendChild(check);
                    if (equipment.equipmentThumbnail) row.appendChild(equipment.equipmentThumbnail(item.equipment, 28));
                    row.appendChild(text); list.appendChild(row);
                }); // CHANGE
            } // CHANGE
            group('Current selections', result.selected, false); // CHANGE
            group('Suggested tools', result.available, false); // CHANGE
            group('Opportunities — make available or resolve requirements first', result.opportunities, true); // CHANGE
            if (!result.candidates.length && !result.selected.length) { const empty = document.createElement('div'); empty.textContent = context.taskType ? 'No matching tools. Link this task type under Helps with in Equipment.' : 'Choose a task type to see tools.'; list.appendChild(empty); } // CHANGE
            list.appendChild(estimate); updateEstimate(); // CHANGE
            const actions = document.createElement('div'); actions.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;'; tools.appendChild(actions); // CHANGE
            button('Apply tools', () => chooseScope({ equipmentIds: [...draft] }, tools), actions, "open", !editable ? isCompletedPlanningTask(card.value) ? 'Completed task planning is preserved.' : 'You do not have permission to edit this task’s planning.' : 'Apply tools to this task or its repeating schedule.').disabled = !editable; // CHANGE // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
            button('No tools', () => chooseScope({ equipmentIds: [] }, tools), actions, "open", !editable ? isCompletedPlanningTask(card.value) ? 'Completed task planning is preserved.' : 'You do not have permission to edit this task’s planning.' : 'Explicitly use no tools for this task.').disabled = !editable; // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            button('Use suggestions', () => chooseScope({ equipmentIds: null }, tools), actions, "open", !editable ? isCompletedPlanningTask(card.value) ? 'Completed task planning is preserved.' : 'You do not have permission to edit this task’s planning.' : 'Clear the explicit tool override and use suggested tools for this task.').disabled = !editable; // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            planning.appendChild(tools); // CHANGE
            const pageId = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || ''; // CHANGE
            const hold = graph.__trellisSharing?.registerEditor?.({
                 // NEW
                kind: 'object-form', title: 'Task planning', element: planning, targets: [JSON.stringify([pageId, String(card.id)])], // CHANGE
                capture: () => ({ pageId, objectId: String(card.id), equipmentIds: [...draft] }), // CHANGE
                restore: baseline => { draft.clear(); for (const id of baseline?.equipmentIds || []) draft.add(id); planning.querySelectorAll('input[type="checkbox"]').forEach(field => { field.checked = draft.has(field.value); }); updateEstimate(); }, // CHANGE
                save: () => { if (taskPlanningSeriesInfo(card).recurring) { chooseScope({ equipmentIds: [...draft] }, tools); message.textContent = 'Choose This task or Repeating schedule to finish.'; return false; } return save({ equipmentIds: [...draft] }, 'occurrence'); }, // CHANGE // CHANGE: plain-language UI.
                freeze() { planning.querySelectorAll('input,select,button').forEach(field => { field.disabled = true; }); }, discard() { planning.style.display = 'none'; }, // CHANGE
            }); // CHANGE
            planningHold = hold;
            planning.onchange = () => hold?.touch();

            const quantity = document.createElement('details'), quantityLabel = document.createElement('summary'); quantityLabel.textContent = 'Set job quantity'; quantityLabel.style.cursor = 'pointer'; quantity.appendChild(quantityLabel); // CHANGE
            const units = document.createElement('select'); units.setAttribute('aria-label', 'Job quantity unit'); // CHANGE
            (context.taskType?.allowedQuantityBases || ['plants', 'm2', 'row_meters', 'beds', 'harvest_kg', 'tasks', 'irrigation_zones']).forEach(unit => { const option = document.createElement('option'); option.value = unit; option.textContent = unit.replace(/_/g, ' '); units.appendChild(option); }); // CHANGE
            units.value = context.quantity?.unit || getAttr(card, 'task_quantity_basis') || context.taskType?.defaultQuantityBasis || 'tasks'; units.disabled = !editable; // CHANGE
            const amount = document.createElement('input'); amount.type = 'number'; amount.min = '0'; amount.step = 'any'; amount.setAttribute('aria-label', 'Job quantity'); amount.style.width = '80px'; amount.value = context.quantity?.value ?? getAttr(card, 'task_quantity_value') ?? ''; amount.disabled = !editable; // CHANGE
            quantity.appendChild(amount); quantity.appendChild(units); // CHANGE
            button('Save quantity', () => { if (amount.value === '' || !amount.checkValidity()) { message.textContent = 'Enter zero or a positive quantity.'; return; } void save({ quantityBasis: units.value, quantityValue: Number(amount.value) }, 'occurrence'); }, quantity, "add", !editable ? isCompletedPlanningTask(card.value) ? 'Completed task planning is preserved.' : 'You do not have permission to edit this task’s planning.' : 'Save the quantity for this task.').disabled = !editable; // CHANGE // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
            planning.appendChild(quantity); // CHANGE
            if (getAttr(card, 'task_equipment_estimate_note')) message.textContent = getAttr(card, 'task_equipment_estimate_note'); // CHANGE
            if (!editable) message.textContent = isCompletedPlanningTask(card.value) ? 'Completed task planning is preserved.' : 'Read only — task-detail editing is not permitted.'; // CHANGE
            planning.appendChild(message); // CHANGE
        } // CHANGE

        const editBtn = add('Edit', cards => cards.length === 1 ? taskDialogs.showEditCardDialog(cards[0]) : taskDialogs.showBulkEditCardsDialog(cards), 'open');
        editBtn.title = "Edit the selected task cards."; // CHANGE: explicit action tooltip.
        const guideBtn = add('Guide', cards => { const guide = window.USL && window.USL.guide; if (cards.length === 1 && guide) guide.open(cards[0]); else ui.alert('The Task Guide plugin is unavailable.'); }, 'open'); // CHANGE
        guideBtn.title = 'Read and customize instructions for this task. Changes save automatically.'; // CHANGE
        editBadgeAssignments = card => {
            graph.setSelectionCell(card);
            if (singleSelectedCard() !== card) return;
            manuallyHiddenCard = null;
            openAssignmentPicker([card]);
            requestRefresh();
        };
        const assignBtn = add('Assign to', openAssignmentPicker, 'open');
        assignBtn.setAttribute('aria-haspopup', 'dialog');
        assignBtn.setAttribute('aria-expanded', 'false');
        const todoBtn = add('TODO', cards => taskCommands.applyCardWorkflowActions(cards, 'TODO'));
        todoBtn.title = "Set the selected task cards to TODO."; // CHANGE: explicit action tooltip.
        const doingBtn = add('DOING', cards => taskCommands.applyCardWorkflowActions(cards, 'DOING'));
        doingBtn.title = "Set the selected task cards to DOING."; // CHANGE: explicit action tooltip.
        const doneBtn = add('DONE', cards => taskCommands.applyCardWorkflowActions(cards, 'DONE'));
        doneBtn.title = "Mark the selected task cards as DONE."; // CHANGE: explicit action tooltip.
        const allocateBtn = add('Allocate to Start Dates', cards => taskCommands.applyStagedStartDateAllocation(cards), 'add');
        allocateBtn.title = "Schedule the selected staged tasks on their start dates."; // CHANGE: explicit action tooltip.
        const addBacklogBtn = add('Add to backlog', () => taskCommands.addSelectedBacklogCards(getSelectionCellsList()), 'add'); // NEW
        addBacklogBtn.title = 'Add the selected unfinished tasks to your planning backlog without changing their dates.'; // NEW
        const removeBacklogBtn = add('Remove from backlog', () => taskCommands.removeSelectedBacklogCards(getSelectionCellsList()), 'danger'); // NEW
        removeBacklogBtn.title = 'Remove the selected backlog cards from your working set without changing the tasks.'; // NEW
        const resetBtn = add('Reset Dates', cards => cards.length === 1 ? taskCommands.resetCardDates(cards[0]) : taskCommands.resetCardDatesForCards(cards), 'danger');
        resetBtn.title = "Remove date overrides from the selected task cards."; // CHANGE: explicit action tooltip.
        const clearBtn = add('Clear Note', cards => cards.length === 1 ? taskCommands.clearCardNote(cards[0]) : taskCommands.applyBulkCardEdit(cards, { replaceNote: true, note: '' }), 'danger');
        clearBtn.title = "Remove notes from the selected task cards."; // CHANGE: explicit action tooltip.

        function refresh() {
            if (isTeamPermissionModeActiveForTaskOverlay()) { closeAssignmentPicker(false); overlay.style.display = 'none'; return; } // NEW
            const cards = selectedKanbanCards();
            const assignmentContext = getAssignmentSelectionContext(cards);
            if (assignmentPicker?.__draftEditor && !assignmentPicker.__draftEditor.active()) closeAssignmentPicker(false); // NEW: retire drafts belonging to an obsolete author/document.
            if (assignmentPicker && assignmentContextSignature(assignmentContext) !== assignmentPickerSignature) closeAssignmentPicker(false);
            if (!cards.length) { closeAssignmentPicker(false); renderPlanningControls(null); overlay.style.display = 'none'; return; } // CHANGE
            if (manuallyHiddenCard && singleSelectedCard() === manuallyHiddenCard) { closeAssignmentPicker(false); overlay.style.display = 'none'; return; } // NEW
            renderPlanningControls(cards.length === 1 ? cards[0] : null); // NEW
            const bounds = getCellStateBounds(cards, overlay.parentNode);
            if (!bounds) { if (assignmentPicker?.__popup) assignmentPicker.__popup.hide(); else closeAssignmentPicker(false); overlay.style.display = 'none'; return; } // CHANGE: culling an offscreen graph state must not discard its draft.
            if (assignmentPicker) {
                if (assignmentPicker.__popup) assignmentPicker.__popup.reposition(); else if (!positionAssignmentPickerFromBounds(assignmentPicker, bounds)) closeAssignmentPicker(false); // CHANGE
                if (assignmentPicker && !assignmentPicker.hidden) { overlay.style.display = 'none'; return; } // NEW: a hidden retained draft must leave its reopen action accessible.
            }
            const single = cards.length === 1;
            const card = cards[0];
            const state = single ? getEffectiveWorkflowState(card.value, laneKeyOfCard(card)) : null;
            const showWorkflowButtons = selectionIsOnlyWeekDayLaneCards(cards);
            const backlogContext = getBacklogSelectionContext(getSelectionCellsList()); // NEW
            const showRemoveBacklog = backlogContext && isSelectedBacklogLane(backlogContext.board, 'TODO_STAGED') && // NEW
                backlogContext.cards.every(cell => laneKeyOfCard(cell) === 'TODO_STAGED' && isPendingSelectedBacklogCard(cell, backlogContext.board)); // NEW
            addBacklogBtn.style.display = backlogContext ? '' : 'none'; // NEW
            addBacklogBtn.disabled = !!(backlogContext && backlogContext.cards.every(cell => isPendingSelectedBacklogCard(cell, backlogContext.board))); // NEW
            removeBacklogBtn.style.display = showRemoveBacklog ? '' : 'none'; // NEW
            overlay.style.display = 'flex';
            editBtn.style.display = '';
            guideBtn.style.display = single ? '' : 'none'; // CHANGE: guidance always targets exactly one task.
            assignBtn.style.display = assignmentContext ? '' : 'none';
            if (assignmentContext) {
                const assignedCount = new Set(assignmentContext.cards.flatMap(getTaskAssigneeRoleIds)).size +
                    new Set(assignmentContext.cards.flatMap(getTaskAssigneeTeamIds)).size;
                const hasEditableProfiles = assignmentContext.roster.length > 0 || assignmentContext.teams.length > 0 || assignedCount > 0;
                assignBtn.disabled = !hasEditableProfiles;
                assignBtn.textContent = hasEditableProfiles ? ('Assign to' + (assignedCount ? ' (' + assignedCount + ')' : '')) : 'Assign to — link role cards to this board';
                assignBtn.title = hasEditableProfiles ? 'Assign teams or individual role cards' : 'Directly link role cards to this board to assign them'; // CHANGE
            }
            todoBtn.style.display = showWorkflowButtons && (!single || state !== 'TODO') ? '' : 'none';
            doingBtn.style.display = showWorkflowButtons && (!single || state !== 'DOING') ? '' : 'none';
            doneBtn.style.display = showWorkflowButtons && (!single || state !== 'DONE') ? '' : 'none';
            allocateBtn.style.display = selectionIsOnlyStagedWorkflowCards(cards) ? '' : 'none';
            resetBtn.style.display = single ? (canEditCardDates(card) && hasCardDateOverride(card) ? '' : 'none') : (cards.some(hasCardDateOverride) ? '' : 'none');
            clearBtn.style.display = single ? (getCardNote(card) ? '' : 'none') : (cards.some(getCardNote) ? '' : 'none');
            const rect = overlay.getBoundingClientRect();
            const container = graph.container, origin = container.getBoundingClientRect();
            overlayViewport.follow(overlay, bounds, box => {
                const maxTop = rect.height ? window.innerHeight - 8 - rect.height - origin.top + container.scrollTop : Infinity;
                const x = box.x + TASK_ACTION_OVERLAY_EXTRA_X;
                const below = box.y + box.height + 6 + TASK_ACTION_OVERLAY_EXTRA_Y;
                const y = below > maxTop && box.y > rect.height + 6 ? box.y - rect.height - 6 : below;
                overlayViewport.move(overlay, x, Math.max(0, y));
            }, true);
        }

        const requestRefresh = createDeferredTaskOverlayRefresh(refresh);
        graph.getSelectionModel().addListener(mxEvent.CHANGE, refreshCardSelection); // CHANGE
        bindTaskOverlayClick(overlay, cell => !assignmentPicker && singleSelectedCard() === cell, toggleCardActions);
        bindTeamPermissionModeOverlayRefresh(requestRefresh); // NEW
        addGraphViewRefreshListener(requestRefresh);
        ['trellisEquipmentPluginReady', 'trellisEquipmentChanged', 'trellisTaskTypesChanged', 'trellisEquipmentCapabilitiesChanged', 'trellisWorkloadAssumptionsChanged'].forEach(name => listenTaskDom(document, name, requestRefresh)); // CHANGE
        ['trellisReferencesChanged', 'trellisUsersSessionChanged', 'trellisUsersStoreChanged', 'trellisRoleAvatarsChanged'].forEach(name => listenTaskDom(window, name, requestRefresh)); // CHANGE
        listenTaskDom(document, 'mousedown', function (evt) { if (assignmentPicker && !assignmentPicker.__popup && !assignmentPicker.contains(evt.target) && evt.target !== assignBtn) closeAssignmentPicker(); }, true); // CHANGE
        listenTaskDom(document, 'keydown', function (evt) { if (assignmentPicker && !assignmentPicker.__popup && (evt.key === 'Escape' || evt.keyCode === 27)) { consumeDomEvent(evt); closeAssignmentPicker(); } }); // CHANGE
        requestRefresh();
    }

    // -------------------- Context menu installer --------------------
    (function addMenuHook() {

        window.TrellisPluginUI?.registerContextMenu(ui, {
            id: "gardenTasks",
            priority: 500,
            addItems: function (menu, cell, evt) {
            if (cell && ['garden_bed','gardenBed','is_garden_bed'].some(name => getAttr(cell, name) === '1') && graph.__trellisUsers?.canWorkPlot?.(cell)) {
                menu.addItem('Add bed task…', null, () => showPlotTaskDialog(cell));
            }
            const card = cell && model.isVertex(cell) && isKanbanCard(cell) ? cell : null;

            if (card) { // CHANGE: note actions are available in every Kanban lane
                menu.addSeparator();
                menu.addItem('Edit Card...', null, function () {
                    taskDialogs.showEditCardDialog(card);
                });

                if (getCardNote(card)) {
                    menu.addItem('Clear Card Note', null, function () {
                        taskCommands.clearCardNote(card);
                    });
                }

                if (canEditCardDates(card) && hasCardDateOverride(card)) {
                    menu.addItem('Reset Card Dates', null, function () {
                        taskCommands.resetCardDates(card);
                    });
                }

                const repeatContext = getRepeatSeriesContext(card);
                if (repeatContext) {
                    menu.addItem(
                        repeatContext.expanded ? 'Collapse Repeating Tasks' : 'Expand Repeating Tasks',
                        null,
                        function () {
                            taskCommands.setRepeatSeriesExpanded(card, !repeatContext.expanded);
                        }
                    );
                }
            }

            const taskModule = cell && model.isVertex(cell) && isTaskModule(cell) ? cell : null;
            if (!taskModule) return;

            menu.addSeparator();
            menu.addItem(taskModuleAddBoardLabel(taskModule), null, function () { // CHANGE
                createBoardForTaskModuleState(taskModule); // CHANGE
            });
            }
        });
    })();

    // -------------------- Boot sequence --------------------
    installTaskOverlayGestureGate();
    installLanePagerOverlay();
    installWeekStagedSearchOverlay();
    addGraphViewRefreshListener(refreshTransientUnseenHighlightPositions);
    if (model.addListener) model.addListener(mxEvent.CHANGE, clearTransientUnseenHighlights);
    if (!preferences) initializeLanePagingFromModel(); // CHANGE: normal startup rebuilds paging inside the presentation journal.
    installWeekAssigneeBadgeLayer();
    installBoardHeaderControls();
    installWeekTimeScaleOverlay();
    installSelectedTaskModuleBoardOverlay();
    installSelectedDayLaneActionOverlay();
    installSelectedCardActionOverlay();

    // -------------------- Event bridge installers --------------------
    function handleTasksCreatedEvent(ev) {
        const detail = ev && ev.detail ? ev.detail : {};
        const replacement = normalizeTaskReplacementDetail(detail);
        const tasks = replacement.tasks;
        const targetGroupId = replacement.targetGroupId;

        if ((replacement.mode !== 'replace' && replacement.mode !== 'sync') || !targetGroupId) return;

        const documentRoot = model.getRoot(), page = ui.currentPage, actor = graph.__trellisUsers?.getCurrentUser?.()?.id, source = model.getCell(targetGroupId); // NEW: legacy events belong to this exact document and source.
        setTimeout(function () {
            if (taskDisposed || model.getRoot() !== documentRoot || ui.currentPage !== page || graph.__trellisUsers?.getCurrentUser?.()?.id !== actor || !source || model.getCell(targetGroupId) !== source) return; // NEW
            runTrellisHistoryTransaction({ category: replacement.mode === 'sync' ? "Garden scheduling" : "Tasks", action: replacement.mode, origin: "Garden_Task_Manager", title: replacement.mode === 'sync' ? "Synchronize generated tasks" : "Replace generated tasks", affectedCellIds: [targetGroupId] }, function () {
                taskCommands.applySchedulerTaskReplacement(replacement);
            });
        }, 0);
    }

    listenTaskDom(window, 'tasksCreated', handleTasksCreatedEvent); // CHANGE

    // Rebuild projection from the current user's session set; ordinary scheduling owns history. // NEW
    function refreshSelectedBacklogSession() { // NEW
        cancelPendingKanbanRepairs(); // NEW
        stagedSearchQueries.clear(); // NEW
        runKanbanViewNoUndo(function () { taskCommands.scanAllBoards({ insideUpdate: false }); }); // NEW
        requestLanePagerOverlayRefresh(); // NEW
        requestStagedSearchOverlayRefresh(); // NEW
        scheduleTaskOverlayGestureRefresh(); // NEW
    } // NEW

    taskDisposers.push(preferences?.subscribe(reason => { if (reason.identity) { personalReadCutoffs.clear(); void refreshPersonalReads(); } })); // CHANGE
    void refreshPersonalReads(); // NEW
    listenTaskDom(window, 'trellisUsersSessionChanged', refreshSelectedBacklogSession); // NEW
    listenTaskDom(window, 'trellisUsersStoreChanged', refreshSelectedBacklogSession); // NEW
    if (ui.editor && typeof ui.editor.addListener === 'function') { // NEW
        ui.editor.addListener('fileLoaded', function () { // NEW
            selectedBacklogsByPage.clear(); // NEW: opening or reloading a document discards every user's working set.
            refreshSelectedBacklogSession(); // NEW
        }); // NEW
        ui.editor.addListener('pageSelected', refreshSelectedBacklogSession); // NEW
    } // NEW

    listenTaskDom(window, 'trellisHistoryBeforeRestore', function () { // CHANGE
        cancelPendingKanbanRepairs();
    });

    listenTaskDom(window, 'trellisHistoryAfterRestore', function () { // CHANGE
        try { taskCommands.scanAllBoards({ insideUpdate: false }); } catch (e) { }
    });

    listenTaskDom(window, "yearFilterChanged", function (ev) { // CHANGE
        try {
            // simplest: rescan boards so paging respects year_hidden
            taskCommands.scanAllBoards({ insideUpdate: false });
        } catch (e) { }
    });

    if (preferences && window.TrellisLocalView) { // NEW
        taskPresentation = window.TrellisLocalView.install(ui).registerPresentation('task-board-view', { // NEW
            prepareChange(change) { if (!(change instanceof mxGeometryChange) || !change.geometry || !projectedTaskCells.has(change.cell)) return; const display=model.getGeometry(change.cell)?.clone(), incoming=change.geometry.clone(); if (!display) return; return actual => { const base=model.getGeometry(actual.cell)?.clone(); if (base) { base.x += incoming.x-display.x; base.y += incoming.y-display.y; base.width += incoming.width-display.width; base.height += incoming.height-display.height; actual.geometry=actual.previous=base; } return actual; }; }, // NEW
            always: true, getState: () => ({}), // CHANGE: task changes use the existing native presentation journal.
            canonical: canonicalTaskPresentation, // CHANGE
            restore: restoreTaskPresentation // CHANGE // NEW
        }); // NEW
        const exportVariables=graph.getExportVariables; graph.getExportVariables=function() { const entries=[]; for (const cell of Object.values(model.cells || {})) if (isBoardCell(cell) || findBoardAncestor(cell) || isTaskModule(cell) || projectedTaskCells.has(cell)) entries.push({ id:String(cell.id), parent:String(cell.parent?.id || ''), index:cell.parent?.children?.indexOf(cell) ?? 0, visible:graph.isCellVisible(cell), xml:mxUtils.getXml(new mxCodec().encode(cell)) }); return { ...(exportVariables?.apply(this,arguments)||{}), __trellisTaskProjection: { [preferences.context().pageId]:entries } }; }; // NEW
        taskDisposers.push(preferences.subscribe(reason => { if (reason.identity) { cancelPendingKanbanRepairs(); graph.escape?.(); graph.stopEditing?.(true); graph.graphHandler?.reset?.(); personalReadCutoffs.clear(); readOwner=''; taskPresentation.refresh(); void refreshPersonalReads(); } })); // CHANGE
        const unsubscribeReads=window.trellisIdentity?.onStatus?.(() => { void refreshPersonalReads(); }); if (unsubscribeReads) taskDisposers.push(unsubscribeReads); // CHANGE // NEW // NEW
        listenTaskDom(window, 'trellisGardenToolsReady',() => taskPresentation.refresh()); // NEW: modules may finish loading after Task Manager.
        listenTaskDom(document, 'trellisEquipmentPluginReady', event => {
            if (event.detail?.graph === graph) taskPresentation.refresh();
        });
        graph.__trellisTaskManager.views=Object.freeze({ // NEW
            read(cell) { return Object.fromEntries([...personalTaskFields].map(field => [field,personalTaskValue(cell,field)])); }, // NEW
            patch(cell, values) { if (!cell || model.getCell(cell.id)!==cell || !findBoardAncestor(cell) && !isBoardCell(cell) && !isTaskModule(cell)) throw new Error('Choose a current task board, lane or card.'); for (const field of Object.keys(values)) if (!personalTaskFields.has(field)) throw new Error('Task domain edits require a task command.'); if (values.task_view_mode && !TASK_VIEW_MODES.includes(values.task_view_mode)) throw new Error('Choose Full or Week.'); for (const [field,value] of Object.entries(values)) setAttrNoUndo(cell,field,value,true); taskPresentation.refresh(); }, // NEW
            capture() { return graph.getExportVariables().__trellisTaskProjection; } // NEW
        }); // NEW
        graph.__trellisTaskManager.layout = Object.freeze({ setLaneVisible: setBoardLaneVisible });
        installTaskResizing();
    } // NEW
    console.log('[TaskManager] Kanban loaded. Use window.TaskBus.createTasks([...]).');
    graph.fireEvent(new mxEventObject('trellisSelectionVisualsRefresh')); // NEW: rebuild an existing planting selection when Task Manager loads second

    // -------------------- Garden-creation task board hook --------------------
    if (!graph.__uslKanbanGardenEventInstalled) {
        graph.__uslKanbanGardenEventInstalled = true;

        graph.addListener("usl:taskModuleReady", function (_sender, evt) {
            const taskModule = evt && typeof evt.getProperty === "function"
                ? evt.getProperty("taskModule")
                : null;
            const createMainBoard = !!(evt && typeof evt.getProperty === "function" && evt.getProperty("createMainBoard"));
            if (!createMainBoard) return;
            if (!taskModule || !model.isVertex(taskModule) || !isTaskModule(taskModule)) return;
            const documentRoot = model.getRoot(), page = ui.currentPage, actor = graph.__trellisUsers?.getCurrentUser?.()?.id; // CHANGE: a timer belongs to the document and actor that created its module.
            const spatial = graph.__trellisGeographic, epoch = spatial?.epoch(), garden = evt.getProperty('gardenCell');
            setTimeout(function () { // CHANGE: enter provenance at the deferred mutation boundary, preserving explicit board-command behavior.
                if (taskDisposed || model.getRoot() !== documentRoot || ui.currentPage !== page || graph.__trellisUsers?.getCurrentUser?.()?.id !== actor || model.getCell(taskModule.id) !== taskModule) return; // CHANGE: removed modules and obsolete page/actor callbacks cannot publish initialization.
                // The synchronous creator normally already initialized the board in its own edit.
                if (spatial !== graph.__trellisGeographic || spatial?.active() || spatial?.epoch() !== epoch ||
                    garden && (model.getCell(garden.id) !== garden || taskModuleForGarden(garden) !== taskModule) ||
                    findBoardsIn(taskModule).main) return;
                const context = graph.__trellisEditContext || window.TrellisEditContext?.install(ui);
                try {
                    if (context) context.scope('generated-content', () => taskCommands.ensureBoardTemplateInUpdate(taskModule));
                    else taskCommands.ensureBoardTemplateInUpdate(taskModule);
                } catch (error) { ui.handleError?.(error); }
            }, 0); // CHANGE
        });
    }

        }
    });
}

Draw.loadPlugin(function (ui) {
    createGardenTaskManagerRuntime({
        ui,
        taskPolicy: TaskPolicyCore,
        schedulePolicy: SchedulePolicyCore
    }).install();
    if (window.CustomEvent) window.dispatchEvent(new window.CustomEvent('trellisGardenToolsReady')); // NEW: notify document startup after installing this tool's API.
});
