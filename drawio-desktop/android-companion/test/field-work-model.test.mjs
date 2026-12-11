/** User-facing date, filtering, and completion invariants for the daily work view. */ // NEW
import test from 'node:test';
import assert from 'node:assert/strict';
import { planningWindow, shiftDay, timeRange, weekDays, workGroups } from '../www/field-work-model.js';
const state = { date: '2026-07-15', query: '', location: '', hideCompleted: false };
const task = (id, extra = {}) => ({ id, title: id, instructions: '', annotation: '', assignedDay: null, planningStartDay: '2026-07-13', planningEndDay: '2026-07-17', locations: [], progress: { state: 'TODO' }, ...extra });
const work = tasks => ({ agendaVersion: 1, tasks, gardens: [{ regions: [{ id: 'carrots', label: 'North carrots', kind: 'planting-group' }] }] });

test('assigned workday controls the agenda independently of planning dates and completion day', () => { // NEW
    const tasks = [task('scheduled', { assignedDay: state.date, planningStartDay: '2026-08-01' }), task('missed', { assignedDay: '2026-07-14' }), task('future', { assignedDay: '2026-07-16' }), task('done', { assignedDay: state.date, progress: { state: 'DONE', completedDay: '2026-07-16' } })];
    const result = workGroups(work(tasks), state, state.date);
    assert.deepEqual(result.scheduled.map(item => item.id), ['done', 'scheduled']);
    assert.deepEqual(result.catchup.map(item => item.id), ['missed']);
    assert.equal(result.within.length, 0);
    assert.equal(workGroups(work(tasks), { ...state, date: '2026-07-17' }, state.date).catchup.length, 1, 'Selecting a future date must not declare today’s work missed.');
});

test('inclusive planning windows partition unscheduled tasks without dropping past, future, or invalid dates', () => { // NEW
    const result = workGroups(work([task('ends-today', { planningEndDay: state.date }), task('starts-today', { planningStartDay: state.date }), task('single-day', { planningStartDay: '', planningEndDay: state.date }), task('past', { planningEndDay: '2026-07-14' }), task('future', { planningStartDay: '2026-07-16' }), task('invalid', { planningEndDay: '2026-02-30' }), task('reversed', { planningEndDay: '2026-07-01' }), task('undated', { planningStartDay: '', planningEndDay: '' })]), state, state.date);
    assert.deepEqual(result.within.map(item => item.id), ['ends-today', 'single-day', 'starts-today']);
    assert.deepEqual(result.past.map(item => item.id), ['past']);
    assert.deepEqual(result.upcoming.map(item => item.id), ['future']);
    assert.deepEqual(result.undated.map(item => item.id), ['invalid', 'reversed', 'undated']);
    assert.deepEqual(planningWindow(task('single', { planningEndDay: '' })), { start: '2026-07-13', end: '2026-07-13' });
});

test('search and location filtering use only accessible exported planting-group labels', () => { // NEW
    const tasks = [task('weeding', { locations: ['carrots', 'missing', 'carrots'] }), task('unlocated', { locations: ['missing'] }), task('other-worker', { assignedToMe: false, locations: ['carrots'] })];
    assert.deepEqual(workGroups(work(tasks), { ...state, query: 'north carrots' }, state.date).all.map(item => item.id), ['weeding']);
    assert.deepEqual(workGroups(work(tasks), { ...state, location: 'carrots' }, state.date).all.map(item => item.id), ['weeding']);
    assert.deepEqual(workGroups(work(tasks), { ...state, location: 'none' }, state.date).all.map(item => item.id), ['unlocated']);
});

test('completed tasks retain their place and can be hidden explicitly', () => { // NEW
    const tasks = [task('first', { planningEndDay: '2026-07-15', progress: { state: 'DONE' } }), task('second')];
    assert.deepEqual(workGroups(work(tasks), state, state.date).within.map(item => item.id), ['first', 'second']);
    assert.deepEqual(workGroups(work(tasks), { ...state, hideCompleted: true }, state.date).within.map(item => item.id), ['second']);
});

test('legacy packages keep scheduling unknown instead of interpreting planning dates as appointments', () => { // NEW
    const result = workGroups({ ...work([task('legacy', { plannedDay: state.date })]), agendaVersion: undefined }, state, state.date);
    assert.equal(result.legacy, true); assert.equal(result.all.length, 1); assert.equal(result.scheduled.length, 0); assert.equal(result.within.length, 0);
});

test('calendar navigation crosses DST, month and year boundaries without timezone shifts', () => { // NEW
    assert.equal(shiftDay('2026-03-08', 1), '2026-03-09');
    assert.equal(shiftDay('2026-12-31', 1), '2027-01-01');
    assert.deepEqual(weekDays('2027-01-01'), ['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    assert.throws(() => shiftDay('2026-02-30', 1));
    assert.equal(timeRange({ startMinute: 1430, durationMinutes: 30 }), '23:50–00:20 (+1d)');
    assert.equal(timeRange({ closed: true, startMinute: null, durationMinutes: null }), 'Time not set');
});
