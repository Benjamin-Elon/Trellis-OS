/** Acceptance-time scope, provenance, atomic reversal and durable notification regressions. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'; // NEW
import { applyCurrentEvent } from '../src/main/trellis-current-state.js'; // NEW
import { objects, diffObjects } from '../src/main/trellis-collaboration-protocol.js'; // NEW
import { previewReviews, reviewPolicy, validateReviewState, reviewedObjects } from '../src/main/trellis-change-reviews.js'; // CHANGE
import { createObjectViews } from '../src/main/trellis-object-views.js'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import { canonical, digest } from '../src/main/trellis-share-protocol.js'; // NEW

const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;'); // NEW
const key = id => JSON.stringify(['', id]); // NEW
const users = ['owner', 'other-owner', 'alice', 'bob', 'gardener', 'visitor', 'admin'].map(id => ({ id, name: id, ...(id === 'admin' ? { admin: true } : {}) })); // NEW
const cell = (id, parent, attributes = {}, style = '') => '<object id="' + id + '" ' + Object.entries(attributes).map(([name, value]) => name + '="' + escape(value) + '"').join(' ') + '><mxCell parent="' + parent + '" vertex="1" style="' + style + '"/></object>'; // NEW
function initial() { // NEW
    const grants = JSON.stringify([{ userId: 'alice', preset: 'coordinator' }, { userId: 'bob', preset: 'coordinator' }, { userId: 'gardener', preset: 'gardener' }, { userId: 'visitor', preset: 'visitor' }]); // NEW
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + escape(JSON.stringify({ usersEnabled: true, users })) + '"><mxCell parent="0"/></object>' + cell('bed', '1', { garden_bed: '1', trellis_owner_user_id: 'owner', trellis_access_grants_json: grants, label: 'Owner bed' }) + cell('other-bed', '1', { garden_bed: '1', trellis_owner_user_id: 'other-owner', trellis_access_grants_json: grants }) + cell('a', 'bed', { label: 'A' }) + cell('b', 'other-bed', { label: 'B' }) + '</root></mxGraphModel>'; // NEW
    return { xml, sequence: 0, attribution: {}, objectVersions: Object.fromEntries([...objects(xml)].map(([key, item]) => [key, { version: 0, hash: item.hash }])), holds: [], reservations: [], presence: [] }; // NEW
} // NEW
function change(xml, id, attributes) { // NEW
    const doc = new DOMParser().parseFromString(xml), node = [...Array.from(doc.getElementsByTagName('object')), ...Array.from(doc.getElementsByTagName('mxCell'))].find(node => node.getAttribute('id') === id); // NEW
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value); // NEW
    return new XMLSerializer().serializeToString(doc); // NEW
} // NEW
function event(state, userId, kind, fields) { // NEW
    const proposal = { id: 'operation-' + (state.sequence + 1), deviceId: 'device', sessionId: 'session-' + userId, userId, kind, at: 1000 + state.sequence, ...fields }; // NEW
    return { ...applyCurrentEvent(state, proposal, { coordinatorDeviceId: 'device' }), sequence: state.sequence + 1 }; // NEW
} // NEW
const save = (state, userId, xml, fields = {}) => event(state, userId, 'save', { ...diffObjects(state.xml, xml), changeReviewProtocol: 1, ...fields }); // NEW
function decide(state, userId, action, ids, fields = {}) { // NEW
    const preview = previewReviews(state, userId, { reviewIds: ids }, 1000 + state.sequence); // NEW
    return event(state, userId, 'change-review', { action, reviewIds: ids, token: preview.token, reason: '', ...fields }); // NEW
} // NEW

test('review scope follows active ownership, individual/inherited grants and gardener assignments', () => { // NEW
    const state = initial(), record = { keys: [key('a')], targets: [key('a')], facts: [], structural: false }; // NEW
    for (const [actor, manual, canFinalize] of [['admin', true, true], ['owner', true, true], ['other-owner', false, false], ['alice', true, false], ['gardener', true, false], ['visitor', false, false]]) { // NEW
        const value = reviewPolicy(state.xml, actor, record); assert.equal(value.manual, manual, actor); assert.equal(value.canFinalize, canFinalize, actor); // NEW
    } // NEW
    assert.equal(reviewPolicy(state.xml, 'owner', { ...record, structural: true }).canFinalize, false); // NEW
    assert.equal(reviewPolicy(state.xml, 'owner', { ...record, keys: [key('a'), key('b')] }).canFinalize, false); // NEW
}); // NEW

test('owner reversal restores exact content, finalizes review and notifies only the original editor', () => { // NEW
    const before = initial(), edited = save(before, 'alice', change(before.xml, 'a', { label: 'Alice edit' })), id = edited.changeReviews.entries[0].id; // NEW
    assert.equal(previewReviews(edited, 'owner', { reviewIds: [id] }).groups[0].eligible, true); // NEW
    const reverted = decide(edited, 'owner', 'reject', [id], { reason: 'Please retain the original planting name.' }); // CHANGE
    assert.equal(objects(reverted.xml).get(key('a')).label, 'A'); assert.equal(reverted.changeReviews.entries.length, 1); assert.equal(reverted.changeReviews.entries[0].status, 'reverted'); // NEW
    const [notice] = reverted.changeReviews.notifications; assert.equal(notice.userId, 'alice'); assert.equal(notice.reviewerUserId, 'owner'); assert.equal(notice.reason, 'Please retain the original planting name.'); assert.equal(notice.readAt, 0); // NEW
    validateReviewState(reverted); assert.deepEqual(JSON.parse(JSON.stringify(reverted.changeReviews)), reverted.changeReviews); // NEW
    assert.throws(() => decide(reverted, 'owner', 'reject', [id]), /already reviewed|latest preview|finalize|newer|changed/); // NEW
    const read = event(reverted, 'alice', 'change-review', { action: 'read', notificationId: notice.id, notificationVersion: digest(canonical(notice.decisionIds)) }); assert.ok(read.changeReviews.notifications[0].readAt); // NEW
    assert.throws(() => event(reverted, 'bob', 'change-review', { action: 'read', notificationId: notice.id }), /unavailable/); // NEW
}); // NEW

test('another author touching the same object skips the earlier transaction without merging fields', () => { // NEW
    let state = initial(); state = save(state, 'alice', change(state.xml, 'a', { label: 'Alice name' })); const alice = state.changeReviews.entries[0].id; // NEW
    state = save(state, 'bob', change(state.xml, 'a', { notes: 'Bob notes' })); // NEW
    assert.equal(state.changeReviews.entries[0].status, 'superseded'); // NEW
    const preview = previewReviews(state, 'owner', { authorUserId: 'alice' }); assert.equal(preview.groups[0].eligible, false); // NEW
    assert.throws(() => decide(state, 'owner', 'reject', [alice]), /changed|newer|reviewed/); assert.equal(state.changeReviews.notifications.length, 0); // NEW
    assert.equal(objects(state.xml).get(key('a')).node.getAttribute('notes'), 'Bob notes'); // NEW
}); // NEW

test('same-author chains unwind newest first while independent newer work remains intact', () => { // NEW
    let state = initial(); state = save(state, 'alice', change(state.xml, 'a', { label: 'A1' })); state = save(state, 'alice', change(state.xml, 'a', { label: 'A2' })); state = save(state, 'bob', change(state.xml, 'b', { label: 'B1' })); // NEW
    const ids = state.changeReviews.entries.filter(entry => entry.userId === 'alice').map(entry => entry.id), preview = previewReviews(state, 'owner', { reviewIds: ids }); // NEW
    assert.equal(preview.groups.length, 1); assert.equal(preview.groups[0].eligible, true); // NEW
    state = decide(state, 'owner', 'reject', ids); assert.equal(objects(state.xml).get(key('a')).label, 'A'); assert.equal(objects(state.xml).get(key('b')).label, 'B1'); // NEW
    assert.equal(state.changeReviews.notifications.length, 1); assert.equal(state.changeReviews.notifications[0].reviewIds.length, 2); // NEW
}); // NEW

test('rejection rechecks revoked ownership, cross-owner transactions, live holds and exact preview tokens', () => { // NEW
    const original = initial(), state = save(original, 'alice', change(original.xml, 'a', { label: 'A1' })), id = state.changeReviews.entries[0].id; // NEW
    const preview = previewReviews(state, 'owner', { reviewIds: [id] }); // NEW
    const held = { ...state, holds: [{ key: key('a'), claimId: 'hold', userId: 'bob', sessionId: 'other', deviceId: 'other', activeAt: 1000, expiresAt: null, requesters: [] }] }; // NEW
    assert.equal(previewReviews(held, 'owner', { reviewIds: [id] }).groups[0].eligible, false); // NEW
    const transferred = { ...state, xml: change(state.xml, 'bed', { trellis_owner_user_id: 'other-owner' }) }; assert.equal(previewReviews(transferred, 'owner', { reviewIds: [id] }).groups[0].eligible, false); // NEW
    assert.throws(() => event(transferred, 'owner', 'change-review', { action: 'reject', reviewIds: [id], token: preview.token, reason: '' }), /preview|changed/); // NEW
    const crossed = save(original, 'alice', change(change(original.xml, 'a', { label: 'A1' }), 'b', { label: 'B1' })); // NEW
    assert.equal(previewReviews(crossed, 'owner').groups[0].canKeep, false); assert.equal(previewReviews(crossed, 'admin').groups[0].eligible, true); // NEW
    assert.equal(previewReviews(state, 'gardener').groups[0].canKeep, false); // NEW
}); // NEW

test('account/access/ownership and mixed protected edits cannot be generically rejected', () => { // NEW
    const original = initial(), xml = change(change(original.xml, 'a', { label: 'Changed' }), 'bed', { trellis_access_open: '1' }); // NEW
    const state = save(original, 'admin', xml), preview = previewReviews(state, 'admin'); // NEW
    assert.equal(preview.groups[0].eligible, false); assert.match(preview.groups[0].reason, /dedicated workflows/); assert.equal(preview.groups[0].canKeep, true); // NEW
    const kept = decide(state, 'admin', 'keep', state.changeReviews.entries.map(entry => entry.id)); assert.equal(kept.xml, state.xml); assert.equal(kept.changeReviews.notifications.length, 0); // NEW
}); // NEW

test('local refresh leaves shared owner review pending; Keep clears it and enables safe automatic adoption', async t => { // NEW
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-review-views-')); // NEW
    t.after(async () => { assert.equal(path.dirname(path.resolve(folder)), path.resolve(os.tmpdir())); assert.ok(path.basename(folder).startsWith('trellis-review-views-')); await fs.rm(folder, { recursive: true, force: true }); }); // NEW
    const views = createObjectViews({ profile: folder, canvas: { diagramId: 'review' }, writeAtomic: async (name, text) => { await fs.mkdir(path.dirname(name), { recursive: true }); await fs.writeFile(name, text); } }); // NEW
    const owner = { callerId: 1, userId: 'owner' }, visitor = { callerId: 2, userId: 'visitor' }, initialState = initial(); // NEW
    await views.action(owner, { kind: 'open-view' }, initialState); await views.action(visitor, { kind: 'open-view' }, initialState); // NEW
    const state = save(initialState, 'alice', change(initialState.xml, 'a', { label: 'A1' })); // NEW
    assert.equal((await views.action(owner, { kind: 'changes' }, state)).groups[0].manual, true); assert.equal((await views.action(visitor, { kind: 'changes' }, state)).groups[0].manual, false); // NEW
    const automaticPreview = await views.action(visitor, { kind: 'review' }, state), newlyAssigned = { ...state, xml: change(state.xml, 'bed', { trellis_access_grants_json: JSON.stringify([{ userId: 'visitor', preset: 'gardener' }]) }) }; // NEW
    const stopped = await views.action(visitor, { kind: 'prepare-refresh', token: automaticPreview.token, automatic: true }, newlyAssigned); assert.equal(stopped.ok, false); assert.match(stopped.reason, /manual review/); // NEW: policy is checked again between preview and automatic prepare.
    let review = await views.action(owner, { kind: 'review' }, state), prepared = await views.action(owner, { kind: 'prepare-refresh', token: review.token }, state); // NEW
    await views.action(owner, { kind: 'ack-refresh', receipt: prepared.receipt }, state); // NEW
    review = await views.action(owner, { kind: 'review' }, state); assert.equal(review.groups[0].pendingView, false); assert.equal(review.groups[0].canKeep, true); assert.ok(review.details[0].fields.length); // NEW
    const kept = decide(state, 'owner', 'keep', state.changeReviews.entries.map(entry => entry.id)); // NEW
    assert.equal((await views.action(owner, { kind: 'changes' }, kept)).groups.length, 0); assert.equal((await views.action(visitor, { kind: 'changes' }, kept)).groups[0].manual, false); // NEW
}); // NEW

test('active team grants trigger scoped review and revoking team membership removes it', () => { // NEW
    const state = initial(), grants = JSON.stringify([{ subjectType: 'team', teamId: 'team-a', preset: 'gardener' }]); // NEW
    let xml = change(state.xml, 'bed', { trellis_access_grants_json: grants }); // NEW
    xml = xml.replace('</root>', cell('team', '1', { trellis_team_section: '1', trellis_team_id: 'team-a' }) + cell('role', 'team', { trellis_role_user_id: 'visitor' }, 'role_card=1;') + '</root>'); // NEW
    const record = { keys: [key('a')], targets: [key('a')], facts: [], structural: false }; // NEW
    assert.equal(reviewPolicy(xml, 'visitor', record).manual, true); assert.equal(reviewPolicy(xml, 'visitor', record).canFinalize, false); // NEW
    assert.equal(reviewPolicy(change(xml, 'role', { trellis_role_inactive: '1' }), 'visitor', record).manual, false); // NEW
}); // NEW

test('deleted content is restored through its retained scope; additions reverse without deleting later children', () => { // NEW
    let state = initial(); const doc = new DOMParser().parseFromString(state.xml), removed = Array.from(doc.getElementsByTagName('object')).find(node => node.getAttribute('id') === 'a'); removed.parentNode.removeChild(removed); // NEW
    state = save(state, 'alice', new XMLSerializer().serializeToString(doc)); const id = state.changeReviews.entries[0].id; // NEW
    assert.equal(previewReviews(state, 'owner', { reviewIds: [id] }).groups[0].eligible, true); state = decide(state, 'owner', 'reject', [id]); assert.equal(objects(state.xml).get(key('a')).label, 'A'); // NEW
    state = save(state, 'alice', state.xml.replace('</root>', cell('new', 'bed', { label: 'New' }) + '</root>')); const added = state.changeReviews.entries.at(-1).id; // NEW
    state = save(state, 'bob', state.xml.replace('</root>', cell('later', 'new', { label: 'Later child' }) + '</root>')); // NEW
    assert.equal(previewReviews(state, 'owner', { reviewIds: [added] }).groups[0].eligible, false); assert.equal(objects(state.xml).has(key('later')), true); // NEW
}); // NEW

test('page structure is admin-only and newer project work prevents a structural reversal', () => { // NEW
    const original = initial(), wrapped = '<mxfile><diagram id="main">' + original.xml + '</diagram></mxfile>'; // NEW
    let state = { ...original, xml: wrapped }; // NEW
    state = save(state, 'admin', wrapped.replace('</mxfile>', '<diagram id="new"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>')); // NEW
    const id = state.changeReviews.entries[0].id; assert.equal(previewReviews(state, 'owner', { reviewIds: [id] }).groups[0].canKeep, false); const preview = previewReviews(state, 'admin', { reviewIds: [id] }); assert.equal(preview.groups[0].eligible, true, preview.groups[0].reason); // CHANGE
    const reverted = decide(state, 'admin', 'reject', [id]); assert.equal(reverted.xml, wrapped); // NEW
    state = save(state, 'alice', change(state.xml, 'a', { label: 'Newer project edit' })); assert.equal(previewReviews(state, 'admin', { reviewIds: [id] }).groups[0].eligible, false); // NEW
}); // NEW

test('a prior Keep cannot accept a later edit that returns to the same content', () => { // NEW
    let state = initial(); state = save(state, 'alice', change(state.xml, 'a', { label: 'Previously kept' })); state = decide(state, 'owner', 'keep', [state.changeReviews.entries.at(-1).id]); // NEW
    assert.equal(reviewedObjects(state, [key('a')]), true); state = save(state, 'alice', change(state.xml, 'a', { label: 'Intermediate' })); state = save(state, 'alice', change(state.xml, 'a', { label: 'Previously kept' })); // NEW
    assert.equal(reviewedObjects(state, [key('a')]), false); assert.equal(state.changeReviews.entries.at(-1).status, 'pending'); // NEW
}); // NEW
