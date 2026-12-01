/** NEW: Disposable real-signature/encryption fixture; no installed projects or actual chat recipients. */
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { createCommunityTransport } from '../../src/main/trellis-community-transport.js';
import { writeAtomic, writeImmutable } from '../../src/main/trellis-file-persistence.js';
import { applyJournalRecord } from '../../src/main/trellis-journal.js';
import { createEventsArchive, eventsJournalOptions } from '../../src/main/trellis-events.js';
import { createEventsService } from '../../src/main/trellis-events-service.js';

export const teachingCourse = () => ({ kind: 'course', id: 'course-1', title: 'Plan your growing season', description: 'A practical garden course.', sessions: [{ id: 'session-1', title: 'Read your growing space', notes: '<p>Observe sunlight and access.</p>', photos: [], links: [] }, { id: 'session-2', title: 'Plan the beds', notes: '<p>Compare planting choices.</p>', photos: [], links: [] }], archived: false });
export const teachingOffering = () => ({ kind: 'offering', id: 'offering-1', title: 'February group', description: 'Plan together.', category: 'course', courseId: 'course-1', courseRevision: 1, registration: 'required', capacity: 12, price: 60, currency: 'USD', timeZone: 'America/Los_Angeles', location: { mode: 'in-person', city: 'Oakwood', venue: 'Teaching garden' }, instructors: 'Alex', occurrences: ['2027-02-06', '2027-02-13'].map((date, index) => ({ id: 'occurrence-' + index, sessionId: 'session-' + (index + 1), date, endDate: date, start: '10:00', end: '12:00', venue: '', cancelled: false })), state: 'scheduled' });
export const communityEvent = () => ({ kind: 'event', id: 'event-1', title: 'Saturday working bee', description: 'Care for the shared garden.', category: 'working-bee', notes: '<p>Bring gloves.</p>', photos: [], links: [], recurrence: { start: '2027-02-06', end: '2027-02-20', frequency: 'weekly', weekday: 6 }, occurrences: ['2027-02-06', '2027-02-13', '2027-02-20'].map((date, index) => ({ id: 'bee-' + index, date, endDate: date, start: '09:00', end: '11:00', venue: '', cancelled: false })), registration: 'required', capacity: 12, price: 0, currency: 'USD', timeZone: 'America/Los_Angeles', location: { mode: 'in-person', city: 'Oakwood', venue: 'Community garden' }, state: 'scheduled' });

export async function eventsFixture(t, options = {}) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-events-')), services = [], messages = [], users = [];
    t.after(async () => { await Promise.all(services.map(service => service.stop())); assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-events-')); await fs.rm(root, { recursive: true, force: true }); });
    for (const id of ['alice', 'bob', 'reader']) {
        const pair = crypto.generateKeyPairSync('ed25519'), keys = { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey };
        const transport = createCommunityTransport({ profile: path.join(root, id), userDataPath: root, deviceId: () => id, keys: () => keys, initialize: async () => {}, writeAtomic, writeImmutable });
        users.push({ id, name: id, admin: id !== 'reader', devices: [{ deviceId: id, publicKey: keys.publicKey }], keys, transport, endpoint: await transport.endpoint() });
    }
    let identityId = 'alice', generation = 1, managers = users.slice(0, 2), coordinator = true, available = true, state = { journalProtocol: 1, journalRoot: null, journalPublishedRoot: null, journalCount: 0, journalPublishedCount: 0, community: { binding: { communityId: 'community', generation: 'binding' } } };
    const scope = { kind: 'project', id: 'project', anchor: 'trusted-project', domain: 'events' }, directory = path.join(root, 'project-events'), archive = createEventsArchive({ directory, writeImmutable });
    const identities = { requireSession: async () => {}, session: () => ({ identityId, generation }) };
    async function commit(intent) { const prepared = await archive.prepare(state, intent, scope, managers); if (!prepared.duplicate) state = applyJournalRecord(state, prepared, scope, managers, eventsJournalOptions); return { state }; }
    function ctx(identity = identityId) { return { scope, journalOptions: eventsJournalOptions, directory, endpointDirectory: path.join(root, 'endpoints'), state, members: users, managers, owner: coordinator, available, name: 'Teaching project', coordinator: { deviceId: 'alice', publicKey: users[0].keys.publicKey }, daemon: { communities: users.find(user => user.id === identity).transport }, commit: options.commit ? intent => options.commit(intent, commit) : commit }; }
    const community = () => ({ scope: { kind: 'community', id: 'community', anchor: 'trusted-community' }, name: 'Oakwood', members: users, state: { archived: false, gardens: [{ anchor: { diagramId: 'project' }, bindingGeneration: 'binding' }] } });
    const sources = { resolve: async (identity, owner) => { assert.equal(owner.kind, 'project'); assert.equal(owner.id, 'project'); return ctx(identity); }, all: async identity => [ctx(identity)], communityContexts: async () => [community()], mirror: async () => {} };
    const library = { catalog: async () => [{ diagramId: 'project', name: 'Teaching project' }], list: async () => ({ gardens: [] }) };
    const serviceOptions = { identities, library, sources, directory: path.join(root, 'local'), protect: text => Buffer.from(text).toString('base64'), unprotect: text => Buffer.from(text, 'base64').toString(), now: () => Date.parse('2027-01-01T12:00:00Z'), memberHub: { send: async input => { messages.push(input); return { state: 'queued', operationId: input.operationId }; }, startConversation: async () => ({ id: 'conversation', participants: ['alice', 'reader'] }) } };
    const service = createEventsService(serviceOptions); services.push(service);
    const cmd = (kind, input = {}) => service.command({ kind, projectId: 'project', operationId: crypto.randomUUID(), ...input });
    await service.status();
    return { root, service, services, serviceOptions, users, scope, archive, messages, ctx, cmd, commit, state: () => state, switch: id => { identityId = id; generation++; }, managers: value => { managers = value; }, coordinator: value => { coordinator = value; }, available: value => { available = value; } };
}
