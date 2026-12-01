/** NEW: Production project coordinator replay/checkpoints keep event and journal roots isolated. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createCollaborationStore } from '../src/main/trellis-collaboration-store.js';
import { createCommunityTransport } from '../src/main/trellis-community-transport.js';
import { createEventsArchive, eventsJournalState, eventsScope, encodeEventContent, eventsEntryId } from '../src/main/trellis-events.js';
import { journalScopeKey, projectJournalManagers } from '../src/main/trellis-journal.js';
import { requiredCoordinatorExtensions } from '../src/main/trellis-coordinator-policy.js';
import { writeAtomic, writeImmutable } from '../src/main/trellis-file-persistence.js';
import { SYNC_PROTOCOL } from '../src/main/trellis-share-protocol.js'; // CHANGE
import { teachingCourse } from './helpers/events-fixture.mjs';

test('accepted event records survive ordinary canvas saves, exact retries and checkpoint restart', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-events-coordinator-'));
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-events-coordinator-')); await fs.rm(root, { recursive: true, force: true }); });
    const pair = crypto.generateKeyPairSync('ed25519'), keys = { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }, member = { deviceId: 'device', userId: 'admin', publicKey: keys.publicKey };
    const canvas = { protocolVersion: SYNC_PROTOCOL.garden, shareId: 'garden', diagramId: 'diagram', folderPath: root, diagramPath: path.join(root, 'Garden.drawio'), coordinatorDeviceId: member.deviceId, coordinatorPublicKey: keys.publicKey, members: [member] };
    const users = JSON.stringify({ usersEnabled: true, users: [{ id: 'admin', portableIdentityId: 'alice', name: 'Alice', admin: true }] }).replaceAll('"', '&quot;');
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + users + '"><mxCell parent="0"/></object><mxCell id="bed" parent="1" vertex="1"/></root></mxGraphModel>';
    const parameters = { canvas, keys, deviceId: member.deviceId, profile: path.join(root, 'private'), writeAtomic, writeImmutable }, store = createCollaborationStore(parameters); await store.initialize(xml);
    const transport = createCommunityTransport({ profile: path.join(root, 'crypto'), userDataPath: root, deviceId: () => member.deviceId, keys: () => keys, known: shareId => shareId === canvas.shareId ? canvas : null, online: () => true, collaborationStore: () => store, initialize: async () => {}, writeAtomic, writeImmutable }); // CHANGE
    const scope = eventsScope(canvas), archive = createEventsArchive({ directory: path.join(root, '.trellis/events'), writeImmutable }), record = teachingCourse();
    const draft = await transport.seal(encodeEventContent(record), [await transport.endpoint()], 'journal-' + journalScopeKey(scope));
    const intent = await transport.sign({ kind: 'journal-intent', version: 1, scope, operationId: 'course-save', actorIdentityId: 'alice', entryId: eventsEntryId(record.id), action: 'save', expectedRevision: 0, at: Date.now(), draft, assets: [] });
    await store.commitJournal('events-course-save', state => archive.prepare(eventsJournalState(state), intent, scope, projectJournalManagers(state, canvas)), () => {});
    const before = await store.snapshot(); assert.ok(before.eventsRoot); assert.equal(before.journalRoot, undefined); assert.equal(requiredCoordinatorExtensions(before, canvas).eventsCourses, 1);
    const eventsContext = await transport.journalContext({ shareId: canvas.shareId, domain: 'events' }), journalContext = await transport.journalContext({ shareId: canvas.shareId }); assert.equal(eventsContext.state.journalRoot, before.eventsRoot); assert.equal(eventsContext.scope.domain, 'events'); assert.equal(journalContext.state.journalRoot, undefined); await assert.rejects(transport.journalContext({ shareId: canvas.shareId, domain: 'arbitrary' }), /namespace/); // NEW
    await store.commitJournal('events-course-save', () => { throw Error('An exact retry must use the accepted receipt.'); }, () => {}); assert.equal((await store.snapshot()).sequence, before.sequence);
    await store.action('canvas-save', 'admin', { kind: 'save', baseXml: xml, xml: xml.replace('id="bed"', 'id="bed" value="Updated bed"') }); await store.checkpoint();
    const restarted = createCollaborationStore(parameters), after = await restarted.snapshot(); assert.equal(after.eventsRoot, before.eventsRoot); assert.equal(after.eventsCount, 1); assert.equal(after.journalRoot, undefined); assert.equal((await archive.lookup(after.eventsRoot, eventsEntryId(record.id))).id, eventsEntryId(record.id));
});
