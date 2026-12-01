/** NEW: Behavioural contracts for educator content, repeating dates and safe resource references. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { eventsCore as C, encodeEventContent, decodeEventContent, rosterId, validateEventsState } from '../src/main/trellis-events.js'; // CHANGE
const calendar = globalThis.TrellisAllocationCore;
const session = (id = 'session') => ({ id, title: 'Read the site', notes: '<p>Observe the beds.</p>', photos: [], links: [] });
const course = () => ({ kind: 'course', id: 'course', title: 'Plan a garden', description: '', sessions: [session()], archived: false });
const event = () => ({ kind: 'event', id: 'event', title: 'Working bee', description: '', category: 'working-bee', notes: '', photos: [], links: [], registration: 'required', capacity: 12, price: 0, currency: 'USD', timeZone: 'America/Los_Angeles', location: { mode: 'in-person', city: 'Oakwood', venue: 'Community garden' }, recurrence: { start: '2027-02-06', end: '2027-02-20', frequency: 'weekly', weekday: 6 }, occurrences: ['2027-02-06', '2027-02-13', '2027-02-20'].map((date, index) => ({ id: 'date-' + index, date, endDate: date, start: '09:00', end: '11:00', venue: '', cancelled: false })), state: 'scheduled' });

test('event repeats cross New Year while CSA retains its plan-year constraint', () => {
    const rule = { frequency: 'weekly', weekday: 6 };
    assert.deepEqual(calendar.calendarDates('2026-12-26', '2027-01-09', rule), ['2026-12-26', '2027-01-02', '2027-01-09']);
    assert.throws(() => calendar.pickupDates('2026-12-26', '2027-01-09', rule), /plan year/);
    assert.deepEqual(calendar.calendarDates('2027-01-01', '2027-03-31', { frequency: 'monthly', weekday: 6, ordinal: 'last' }), ['2027-01-30', '2027-02-27', '2027-03-27']);
});
test('time boundaries reject skipped local times and support overnight activities', () => {
    assert.throws(() => calendar.calendarWindow('2027-03-14', '2027-03-14', 'America/Los_Angeles', '02:30', '03:30'), /skipped/);
    const window = calendar.calendarWindow('2027-02-06', '2027-02-07', 'America/Los_Angeles', '22:00', '01:00');
    assert.equal(window.closesAt - window.opensAt, 3 * 3600000);
    assert.throws(() => calendar.pickupWindow('2027-02-06', 'America/Los_Angeles', '22:00', '01:00'), /same day/);
});
test('filtering matches the relevant series occurrence and skips cancelled dates', () => {
    const record = C.event(event()); record.occurrences[0].cancelled = true;
    const result = C.matches(C.summary(record), { from: '2027-02-13', to: '2027-02-14', category: 'working-bee', cost: 'free' }, Date.parse('2027-01-01'));
    assert.equal(result.matchingOccurrence.id, 'date-1'); assert.equal(result.matchingCount, 1);
    assert.equal(C.matches(C.summary(record), { from: '2027-02-06', to: '2027-02-06' }, Date.parse('2027-01-01')), null);
    assert.equal(C.matches(C.summary(record), { cost: 'paid' }, Date.parse('2027-01-01')), null);
});
test('published series preserve identities, rules and past occurrences', () => {
    const before = C.event(event()), changed = C.clone(before); changed.recurrence.frequency = 'biweekly';
    assert.throws(() => C.validateChange(before, changed, { published: true }), /new series/);
    const rescheduled = C.clone(before); rescheduled.occurrences[2].date = rescheduled.occurrences[2].endDate = '2027-02-21';
    assert.doesNotThrow(() => C.validateChange(before, rescheduled, { published: true, now: Date.parse('2027-01-01') }));
    const replacement = C.clone(before); replacement.occurrences[0].id = 'replacement';
    assert.throws(() => C.validateChange(before, replacement, { published: true, now: Date.parse('2027-01-01') }), /cannot be replaced/);
    assert.throws(() => C.validateChange(before, rescheduled, { published: true, now: Date.parse('2027-03-01') }), /Past occurrences/);
    const changedZone = { ...before, timeZone: 'UTC' }; assert.throws(() => C.validateChange(before, changedZone, { published: true, now: Date.parse('2027-03-01') }), /timezone/); // NEW
});

test('roster identities cannot collide and incomplete event checkpoints are rejected', () => { // NEW
    assert.notEqual(rosterId('activity-a', 'b'), rosterId('activity', 'a-b'));
    assert.doesNotThrow(() => validateEventsState({})); assert.throws(() => validateEventsState({ eventsRoot: 'a'.repeat(64) }), /events state/);
    assert.throws(() => validateEventsState({ eventsProtocol: 1, eventsRoot: null, eventsPublishedRoot: null, eventsCount: NaN, eventsPublishedCount: 0 }), /journal state/);
});
test('session image indexes survive private-to-public media address changes', () => {
    const value = course(); value.sessions[0].photos = [{ asset: 'a'.repeat(64), thumbnail: 'b'.repeat(64), caption: 'The beds', alt: 'Raised beds' }];
    const encoded = encodeEventContent(value); encoded.photos[0].asset = 'c'.repeat(64);
    const decoded = decodeEventContent(encoded); assert.equal(decoded.sessions[0].photos[0].asset, 'c'.repeat(64)); assert.equal(decoded.sessions[0].photos[0].caption, 'The beds');
    assert.throws(() => decodeEventContent({ ...encoded, photos: [] }), /image is missing/);
});
test('typed links reject code, credentials and arbitrary reference fields', () => {
    assert.throws(() => C.links([{ kind: 'web', label: 'Bad', url: 'javascript:alert(1)' }]), /HTTP/);
    assert.throws(() => C.links([{ kind: 'web', label: 'Bad', url: 'https://name:password@example.org' }]), /credentials/);
    assert.throws(() => C.reference({ kind: 'project', projectId: 'project', path: 'C:/private' }), /Invalid/);
    assert.deepEqual(C.reference({ kind: 'object', projectId: 'project', pageId: 'page', objectId: 'cell' }), { kind: 'object', projectId: 'project', pageId: 'page', objectId: 'cell' });
});
test('rosters have no attendance, payment or membership fields', () => {
    const value = { kind: 'roster', id: 'roster', activityId: 'event', occurrenceId: 'date-1', participants: [{ id: 'person', name: 'Alex', contact: 'alex@example.org' }] };
    assert.equal(C.roster(value).participants[0].name, 'Alex');
    for (const extra of [{ attendance: true }, { paid: true }, { userId: 'member' }]) assert.throws(() => C.roster({ ...value, participants: [{ ...value.participants[0], ...extra }] }), /Invalid participant/);
    assert.throws(() => C.roster({ ...value, participants: [value.participants[0], value.participants[0]] }), /unique/);
});
test('discovery summaries omit teaching bodies and distinguish significant changes', () => {
    const value = C.event(event()), result = C.summary(value);
    assert.equal(result.notes, undefined); assert.equal(result.photos, undefined); assert.equal(result.participants, undefined);
    assert.equal(C.majorChange(value, { ...value, description: 'Corrected spelling' }), false);
    assert.equal(C.majorChange(value, { ...value, price: 20 }), true);
});
