/** NEW: Real accepted records, encrypted manager content and end-to-end event/course orchestration. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { canonical } from '../src/main/trellis-share-protocol.js';
import { createEventsService } from '../src/main/trellis-events-service.js';
import { journalScopeKey } from '../src/main/trellis-journal.js'; // NEW
import { createJournalSources } from '../src/main/trellis-journal-service.js'; // NEW
import { eventsJournalOptions } from '../src/main/trellis-events.js'; // NEW
import { rosterId, eventsEntryId, encodeEventContent } from '../src/main/trellis-events.js';
import { eventsFixture, teachingCourse, teachingOffering, communityEvent } from './helpers/events-fixture.mjs';
import imageFixtures from './helpers/project-images.cjs'; // NEW

async function scheduled(f) { await f.cmd('course.save', { record: teachingCourse(), expectedRevision: 0 }); return f.cmd('offering.save', { record: teachingOffering(), expectedRevision: 0 }); }
test('private course library, published full outlines and private rosters remain distinct', async t => {
    const f = await eventsFixture(t); await scheduled(f);
    assert.equal((await f.service.list({ scope: 'community', communityId: 'community' })).rows.length, 0);
    await f.cmd('roster.save', { record: { kind: 'roster', id: rosterId('offering-1'), activityId: 'offering-1', occurrenceId: null, participants: [{ id: 'person', name: 'Private participant', contact: 'private@example.org' }] }, expectedRevision: 0 });
    assert.equal(f.state().journalPublishedRoot, null);
    const published = await f.cmd('publish', { id: 'offering-1', expectedRevision: 1 }); assert.equal(published.state, 'accepted'); assert.equal(published.announcementSuggested, true); assert.equal(f.messages.length, 0);
    f.switch('reader'); const browse = await f.service.list({ scope: 'community', communityId: 'community' }); assert.equal(browse.rows.length, 1); assert.equal(browse.rows[0].registeredCount, 1); assert.equal(browse.rows[0].outline, undefined);
    const full = await f.service.read({ projectId: 'project', id: 'offering-1' }); assert.match(full.record.outline.sessions[0].notes, /sunlight/);
    await assert.rejects(f.service.roster({ projectId: 'project', id: 'offering-1' }), /owner or administrator/);
    await assert.rejects(f.service.read({ projectId: 'project', id: 'course-1', manage: true }), /owner or administrator/);
    const destination = path.join(f.root, 'public'); await f.archive.mirrorPublic(f.state(), destination);
    const files = await fs.readdir(path.join(destination, 'heads')); for (const filename of files) assert.doesNotMatch(await fs.readFile(path.join(destination, 'heads', filename), 'utf8'), /Private participant|private@example/);
});
test('course changes require explicit application and publication without resetting schedules or rosters', async t => {
    const f = await eventsFixture(t); await scheduled(f); await f.cmd('publish', { id: 'offering-1', expectedRevision: 1 });
    const course = teachingCourse(); course.sessions[0].notes = '<p>Improved lesson.</p>'; await f.cmd('course.save', { record: course, expectedRevision: 1 });
    let current = await f.service.read({ projectId: 'project', id: 'offering-1', manage: true }); assert.equal(current.record.courseRevision, 1); assert.equal(current.availableCourseRevision, 2);
    await assert.rejects(f.cmd('offering.applyRevision', { id: 'offering-1', courseRevision: 1, expectedRevision: 2 }), /changed/);
    await f.cmd('offering.applyRevision', { id: 'offering-1', courseRevision: 2, expectedRevision: 2 });
    assert.equal((await f.service.read({ projectId: 'project', id: 'offering-1' })).record.courseRevision, 1);
    current = await f.service.read({ projectId: 'project', id: 'offering-1', manage: true }); assert.equal(current.record.courseRevision, 2); assert.deepEqual(current.record.occurrences, teachingOffering().occurrences);
    await f.cmd('publish', { id: 'offering-1', expectedRevision: 3 }); assert.match((await f.service.read({ projectId: 'project', id: 'offering-1' })).record.outline.sessions[0].notes, /Improved/);
    const attempted = { ...current.record, outline: teachingCourse() }; attempted.outline.sessions[0].notes = 'Offering-specific edit'; await f.cmd('offering.save', { record: attempted, expectedRevision: 4 }); assert.match((await f.service.read({ projectId: 'project', id: 'offering-1', manage: true })).record.outline.sessions[0].notes, /Improved/);
});
test('managing-team duplication creates fresh course/session identities without offerings or participants', async t => {
    const f = await eventsFixture(t); await scheduled(f);
    await f.cmd('course.duplicate', { id: 'course-1', newId: 'course-copy', expectedRevision: 1 });
    const copy = await f.service.read({ projectId: 'project', id: 'course-copy', manage: true }); assert.equal(copy.record.title, 'Plan your growing season (copy)'); assert.notEqual(copy.record.sessions[0].id, teachingCourse().sessions[0].id);
    const all = await f.service.list({ scope: 'manage', projectId: 'project' }); assert.equal(all.rows.filter(row => row.kind === 'offering').length, 1);
    f.switch('reader'); await assert.rejects(f.cmd('course.duplicate', { id: 'course-1', newId: 'stolen-copy', expectedRevision: 1 }), /owner or administrator/);
});
test('recurring events browse once, preserve occurrence rosters, and reject published pattern changes', async t => {
    const f = await eventsFixture(t); await f.cmd('event.save', { record: communityEvent(), expectedRevision: 0 }); await f.cmd('publish', { id: 'event-1', expectedRevision: 1 });
    const result = await f.service.list({ scope: 'community', communityId: 'community', filters: { from: '2027-02-13', to: '2027-02-14' } }); assert.equal(result.rows.length, 1); assert.equal(result.rows[0].matchingOccurrence.id, 'bee-1');
    await f.cmd('roster.save', { record: { kind: 'roster', id: rosterId('event-1', 'bee-1'), activityId: 'event-1', occurrenceId: 'bee-1', participants: [{ id: 'helper', name: 'Helper', contact: '' }] }, expectedRevision: 0 });
    await f.cmd('occurrence.update', { id: 'event-1', occurrenceId: 'bee-1', scope: 'one', patch: { date: '2027-02-14', endDate: '2027-02-14' }, expectedRevision: 2 });
    assert.equal((await f.service.roster({ projectId: 'project', id: 'event-1', occurrenceId: 'bee-1' })).record.participants[0].name, 'Helper');
    const current = await f.service.read({ projectId: 'project', id: 'event-1', manage: true }); current.record.recurrence.frequency = 'biweekly'; await assert.rejects(f.cmd('event.save', { record: current.record, expectedRevision: 3 }), /new series/);
});
test('roster count publication is atomic and never contains the encrypted private participant body', async t => {
    const f = await eventsFixture(t); await scheduled(f); await f.cmd('publish', { id: 'offering-1', expectedRevision: 1 });
    const record = { kind: 'roster', id: rosterId('offering-1'), activityId: 'offering-1', occurrenceId: null, participants: [{ id: 'person', name: 'Confidential name', contact: 'confidential@example.org' }] };
    await f.cmd('roster.save', { record, expectedRevision: 0 });
    const privateHead = await f.archive.lookup(f.state().journalRoot, eventsEntryId(record.id)), publicHead = await f.archive.lookup(f.state().journalPublishedRoot, eventsEntryId(record.id));
    assert.doesNotMatch(canonical(privateHead), /Confidential name|confidential@example/); assert.doesNotMatch(canonical(publicHead), /Confidential name|confidential@example/); assert.match(publicHead.published.body, /availability/);
    assert.equal((await f.service.list({ scope: 'community', communityId: 'community' })).rows[0].remaining, 11);
});
test('queued events survive restart, retain exact operation identity and cannot be changed through a retry', async t => {
    let failing = true; const attempts = [], f = await eventsFixture(t, { commit: async (intent, commit) => { attempts.push(canonical(intent)); if (failing) throw Object.assign(new Error('Storage unavailable'), { code: 'EIO' }); return commit(intent); } });
    const input = { kind: 'course.save', projectId: 'project', record: teachingCourse(), expectedRevision: 0, operationId: 'stable-save' }, queued = await f.service.command(input); assert.equal(queued.state, 'pending');
    assert.equal((await f.service.list({ scope: 'manage', projectId: 'project' })).pending.length, 1);
    await f.service.stop(); failing = false; const restarted = createEventsService(f.serviceOptions); f.services.push(restarted);
    assert.equal((await restarted.operationStatus({ operationId: 'stable-save', projectId: 'project' })).state, 'accepted'); assert.equal(attempts[0], attempts[1]);
    await assert.rejects(restarted.command({ ...input, record: { ...teachingCourse(), title: 'Different' } }), /reused/);
    const otherDevice = createEventsService({ ...f.serviceOptions, directory: path.join(f.root, 'new-local') }); f.services.push(otherDevice); assert.equal((await otherDevice.command(input)).state, 'accepted');
});
test('announcements are separate explicit sends and are restricted to the source conversations', async t => {
    const f = await eventsFixture(t); await scheduled(f); await f.cmd('publish', { id: 'offering-1', expectedRevision: 1 }); assert.equal(f.messages.length, 0);
    const targets = await f.service.announcementTargets({ projectId: 'project', id: 'offering-1' }); assert.deepEqual(targets.targets.map(row => row.id), ['community', 'project']);
    await assert.rejects(f.service.announce({ projectId: 'project', id: 'offering-1', destination: 'another-community', text: 'Hello', operationId: 'announce' }), /available/);
    await f.service.announce({ projectId: 'project', id: 'offering-1', destination: 'community', text: 'Join our course.', operationId: 'announce' }); assert.equal(f.messages.length, 1); assert.equal(f.messages[0].references[0].reference.eventId, 'offering-1');
});
test('signed public projections reject attempts to publish participant records', async t => {
    const f = await eventsFixture(t), record = { kind: 'roster', id: 'roster-attack', activityId: 'offering-1', occurrenceId: null, participants: [{ id: 'person', name: 'Private name', contact: '' }] }, content = encodeEventContent(record), draft = await f.users[0].transport.seal(content, [f.users[0].endpoint], 'journal-' + journalScopeKey(f.scope)); // CHANGE
    const intent = await f.users[0].transport.sign({ kind: 'journal-intent', version: 1, operationId: 'attack', scope: f.scope, actorIdentityId: 'alice', authorDeviceId: 'alice', entryId: 'record-roster-attack', action: 'save-publish', expectedRevision: 0, at: Date.now(), draft, assets: [], content });
    await assert.rejects(f.archive.prepare(f.state(), intent, f.scope, f.ctx().managers), /publish|public/i); assert.equal(f.state().journalPublishedRoot, null); // CHANGE
});

test('registration changes cannot hide or discard existing occurrence participants', async t => { // NEW
    const f = await eventsFixture(t), event = communityEvent(); await f.cmd('event.save', { record: event, expectedRevision: 0 });
    await f.cmd('roster.save', { record: { kind: 'roster', id: rosterId(event.id, 'bee-1'), activityId: event.id, occurrenceId: 'bee-1', participants: [{ id: 'one', name: 'One', contact: '' }, { id: 'two', name: 'Two', contact: '' }] }, expectedRevision: 0 });
    await assert.rejects(f.cmd('event.save', { record: { ...event, capacity: 1 }, expectedRevision: 1 }), /Capacity/);
    await assert.rejects(f.cmd('event.save', { record: { ...event, registration: 'drop-in', capacity: null }, expectedRevision: 1 }), /drop-in/);
    await assert.rejects(f.cmd('event.save', { record: { ...event, occurrences: event.occurrences.filter(row => row.id !== 'bee-1') }, expectedRevision: 1 }), /Cancel an occurrence/);
});

test('a community-only reader opens published replica outlines without downloading the source project', async t => { // NEW
    const f = await eventsFixture(t); await scheduled(f); await f.cmd('publish', { id: 'offering-1', expectedRevision: 1 });
    const communityDirectory = path.join(f.root, 'community', 'journals'), replica = path.join(f.root, 'community', 'events', 'projects', 'project'); await f.archive.mirrorPublic(f.state(), replica); f.switch('reader');
    const anchor = { shareId: 'garden', diagramId: 'project', genesisCoordinatorPublicKey: f.users[0].keys.publicKey }, proof = { payload: { name: 'Teaching project', binding: { communityId: 'community', generation: 'binding' }, members: [{ identityId: 'alice', admin: true }], events: { journalProtocol: 1, journalPublishedRoot: f.state().journalPublishedRoot, journalPublishedCount: f.state().journalPublishedCount } } };
    const communities = { journalContexts: async () => [{ scope: { kind: 'community', id: 'community', anchor: 'community-proof' }, directory: communityDirectory, name: 'Oakwood', members: f.users, state: { archived: false, gardens: [{ anchor, bindingGeneration: 'binding' }], evidence: new Map([['garden', proof]]) } }] }, library = { catalog: async () => [] };
    const sources = createJournalSources({ identities: f.serviceOptions.identities, library, communities, domain: 'events', journalOptions: eventsJournalOptions }), service = createEventsService({ ...f.serviceOptions, directory: path.join(f.root, 'reader-local'), sources, library, communities }); f.services.push(service);
    assert.equal((await service.status()).projects.length, 0); const listing = await service.list({ scope: 'community', communityId: 'community' }); assert.equal(listing.rows.length, 1);
    assert.match((await service.read({ projectId: 'project', id: 'offering-1' })).record.outline.sessions[0].notes, /sunlight/);
    await assert.rejects(service.roster({ projectId: 'project', id: 'offering-1' }), /owner or administrator/);
    await assert.rejects(service.resolveLink({ reference: { kind: 'project', projectId: 'project' } }), /download/i);
});

test('session photographs use encrypted sources and independently readable public renditions', async t => { // NEW
    const f = await eventsFixture(t), bitmap = imageFixtures.png(32, 20), photo = await f.service.upload({ projectId: 'project', asset: bitmap, thumbnail: bitmap }), course = teachingCourse();
    course.sessions[0].photos.push({ asset: photo.asset, thumbnail: photo.thumbnail, caption: 'Teaching beds', alt: 'Beds prepared for class' });
    await f.cmd('course.save', { record: course, expectedRevision: 0 }); await f.cmd('offering.save', { record: teachingOffering(), expectedRevision: 0 }); await f.cmd('publish', { id: 'offering-1', expectedRevision: 1 });
    f.switch('reader'); const published = await f.service.read({ projectId: 'project', id: 'offering-1' }), display = published.record.outline.sessions[0].photos[0];
    assert.notEqual(display.asset, photo.asset); assert.equal((await f.service.media({ projectId: 'project', id: 'offering-1', asset: display.asset })).dataUrl, bitmap);
    await assert.rejects(f.service.media({ projectId: 'project', id: 'offering-1', asset: photo.asset }), /unavailable/);
    assert.equal(display.caption, 'Teaching beds'); assert.equal(display.alt, 'Beds prepared for class');
});
