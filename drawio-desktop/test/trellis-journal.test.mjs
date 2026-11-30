/** Journal acceptance and service tests use real signatures, encryption, immutable indexes, and files. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { createRequire } from 'node:module'; // NEW
import { createCommunityTransport } from '../src/main/trellis-community-transport.js'; // NEW
import { writeAtomic, writeImmutable } from '../src/main/trellis-syncthing-service.js'; // NEW
import { createJournalArchive, applyJournalRecord, acceptJournalRequests, journalScopeKey, journalContent, validateJournalState } from '../src/main/trellis-journal.js'; // NEW
import { createJournalService } from '../src/main/trellis-journal-service.js'; // NEW
import { journalReadMemory } from './helpers/journal-read-memory.mjs'; // NEW
import { journalRangesUnread } from '../src/main/trellis-journal-read-state.js'; // NEW
import { canonical, digest } from '../src/main/trellis-share-protocol.js'; // NEW
import { JOURNAL_REQUEST_BYTES } from '../src/main/trellis-journal.js'; // CHANGE

test('journal media interruption leaves no poisoned authoritative address and upload can retry', async t => { // CHANGE
    const f = await fixture(t), write = fs.writeFile, media = path.join(f.ctx().directory, 'media'); let fail = true; // CHANGE
    t.mock.method(fs, 'writeFile', async (filename, data, options) => { // CHANGE
        if (fail && path.dirname(String(filename)) === media) { fail = false; await write(filename, String(data).slice(0, 4), options); throw Object.assign(new Error('Interrupted media write'), { code: 'EIO' }); } // CHANGE
        return write(filename, data, options); // CHANGE
    }); // CHANGE
    await assert.rejects(f.service.upload({ owner: f.owner, asset: png(32, 32), thumbnail: png(16, 16) }), { code: 'EIO' }); assert.deepEqual(await fs.readdir(media), []); // CHANGE
    const uploaded = await f.service.upload({ owner: f.owner, asset: png(32, 32), thumbnail: png(16, 16) }); // CHANGE
    assert.ok((await f.archive.load('media', uploaded.asset)).envelope); assert.ok((await f.archive.load('media', uploaded.thumbnail)).envelope); // CHANGE
}); // CHANGE

test('a transient journal commit failure survives restart and retries the identical signed intent', async t => { // CHANGE
    let failing = true; const attempts = []; // CHANGE
    const f = await fixture(t, { commit: async (intent, commit) => { attempts.push(canonical(intent)); if (failing) throw Object.assign(new Error('Storage unavailable'), { code: 'EIO' }); return commit(intent); } }); // CHANGE
    const first = await f.save('retry-post', undefined, 0, { operationId: 'stable-operation' }); // CHANGE
    assert.equal(first.state, 'pending'); assert.equal(first.code, 'JOURNAL_OUTCOME_UNCERTAIN'); // CHANGE
    const filename = path.join(f.root, 'local', digest('alice'), 'operations', digest(first.operationId) + '.json'), saved = JSON.parse(await fs.readFile(filename)); // CHANGE
    assert.equal(saved.state, 'pending'); await f.service.stop(); failing = false; // CHANGE
    const restarted = createJournalService(f.serviceOptions); f.services.push(restarted); // CHANGE
    const result = await restarted.operationStatus({ operationId: first.operationId }); // CHANGE
    assert.equal(result.state, 'accepted'); assert.equal(attempts.length, 2); assert.equal(attempts[0], attempts[1]); // CHANGE
    assert.equal(await f.archive.operation(f.state().journalRoot, first.operationId), digest(canonical(saved.intent))); // CHANGE
}); // CHANGE

test('an exception after acceptance remains pending until exact evidence reconciles it, without a second commit', async t => { // CHANGE
    let calls = 0; // CHANGE
    const f = await fixture(t, { commit: async (intent, commit) => { calls++; await commit(intent); throw Object.assign(new Error('Lost completion'), { code: 'ENOSPC' }); } }); // CHANGE
    const result = await f.save('accepted-post', undefined, 0, { operationId: 'accepted-operation' }); // CHANGE
    assert.equal(result.state, 'pending'); assert.equal((await f.service.operationStatus({ operationId: result.operationId })).state, 'accepted'); assert.equal(calls, 1); // CHANGE
}); // CHANGE

test('fresh acceptance proof supersedes a cached local rejection for the same signed operation', async t => { // CHANGE
    const f = await fixture(t); f.coordinator(false); const result = await f.save('cached-rejection'); // CHANGE
    const filename = path.join(f.root, 'local', digest('alice'), 'operations', digest(result.operationId) + '.json'), job = JSON.parse(await fs.readFile(filename)); // CHANGE
    await f.commit(job.intent); job.state = 'rejected'; job.code = 'EIO'; await writeAtomic(filename, canonical(job)); // CHANGE
    const reconciled = await f.service.operationStatus({ operationId: result.operationId }); assert.equal(reconciled.state, 'accepted'); assert.equal(reconciled.code, ''); // CHANGE
}); // CHANGE

for (const after of [false, true]) test('coordinator storage failure ' + (after ? 'after' : 'before') + ' acceptance never signs a rejection', async t => { // CHANGE
    const f = await fixture(t); f.coordinator(false); const result = await f.save('coordinator-retry'); let failing = true, calls = 0; // CHANGE
    const parameters = { directory: f.ctx().directory, scope: f.scope, managers: f.ctx().managers, coordinator: f.ctx().coordinator, sign: value => f.users[0].transport.sign(value), write: (filename, value) => writeAtomic(filename, canonical(value)), commit: async intent => { calls++; if (after || !failing) { const accepted = await f.commit(intent); if (!failing) return accepted; } throw Object.assign(new Error('Injected coordinator storage failure'), { code: 'EIO' }); } }; // CHANGE
    await assert.rejects(acceptJournalRequests({ ...parameters, state: f.state() }), { code: 'EIO' }); // CHANGE
    const receiptFile = path.join(f.ctx().directory, 'receipts', 'alice.json'); await assert.rejects(fs.stat(receiptFile), { code: 'ENOENT' }); // CHANGE
    failing = false; await acceptJournalRequests({ ...parameters, state: f.state() }); // CHANGE
    assert.equal(JSON.parse(await fs.readFile(receiptFile)).payload.state, 'accepted'); assert.equal(calls, after ? 1 : 2); // CHANGE
    assert.equal((await f.service.operationStatus({ operationId: result.operationId })).state, 'accepted'); // CHANGE
}); // CHANGE

test('temporary and corrupt outbox files are isolated, diagnostics are bounded, and later scan batches progress', async t => { // CHANGE
    const errors = [], f = await fixture(t, { service: { onError: error => errors.push(error) } }); f.coordinator(false); // CHANGE
    const queued = await f.save('scan-post'), folder = path.join(f.root, 'local', digest('alice'), 'operations'), source = JSON.parse(await fs.readFile(path.join(folder, digest(queued.operationId) + '.json'))); // CHANGE
    for (let index = 0; index < 38; index++) { // CHANGE
        const operationId = 'batch-' + index, intent = await f.users[0].transport.sign({ ...source.intent.payload, operationId }); // CHANGE
        await fs.writeFile(path.join(folder, digest(operationId) + '.json'), canonical({ ...source, operationId, intent })); // CHANGE
    } // CHANGE
    const damaged = path.join(folder, '0'.repeat(64) + '.json'); await fs.writeFile(damaged, '{'); await fs.writeFile(path.join(folder, '0'.repeat(64) + '.json.crash.tmp'), '{'); // CHANGE
    const tamperedId = 'tampered-operation', tampered = { ...source, operationId: tamperedId, intent: await f.users[0].transport.sign({ ...source.intent.payload, operationId: tamperedId }) }; tampered.intent.signature = 'invalid'; await fs.writeFile(path.join(folder, digest(tamperedId) + '.json'), canonical(tampered)); // CHANGE
    const disappearing = path.join(folder, 'f'.repeat(64) + '.json'); await fs.writeFile(disappearing, '{}'); // CHANGE
    const open = fs.open, observed = new Set(); let batch = new Set(), vanished = false; // CHANGE
    t.mock.method(fs, 'open', async (filename, ...args) => { // CHANGE
        if (path.dirname(String(filename)) === folder && /^[a-f0-9]{64}\.json$/.test(path.basename(String(filename)))) { batch.add(path.basename(filename)); observed.add(path.basename(filename)); } // CHANGE
        if (filename === disappearing && !vanished) { vanished = true; await fs.rm(filename); } // CHANGE
        return open(filename, ...args); // CHANGE
    }); // CHANGE
    for (let index = 0; index < 5; index++) { batch = new Set(); await f.service.refresh('alice'); assert.ok(batch.size <= 32); } // CHANGE
    assert.equal(observed.size, 42); assert.equal(vanished, true); assert.equal(await fs.readFile(damaged, 'utf8'), '{'); assert.equal(errors.filter(error => error.phase === 'outbox').length, 2); // CHANGE
}); // CHANGE

test('outbox reads honor their byte budget and reject oversized new jobs before publication', async t => { // CHANGE
    const f = await fixture(t, { allowOwnerMetadata: true }); f.coordinator(false); const queued = await f.save('budget-post'), folder = path.join(f.root, 'local', digest('alice'), 'operations'), original = JSON.parse(await fs.readFile(path.join(folder, digest(queued.operationId) + '.json'))); // CHANGE
    for (let index = 0; index < 24; index++) { // CHANGE
        const operationId = 'large-' + index, intent = await f.users[0].transport.sign({ ...original.intent.payload, operationId }), text = canonical({ ...original, operationId, intent, padding: 'x'.repeat(400 * 1024) }); // CHANGE
        assert.ok(Buffer.byteLength(text) < JOURNAL_REQUEST_BYTES); await fs.writeFile(path.join(folder, digest(operationId) + '.json'), text); // CHANGE
    } // CHANGE
    const open = fs.open; let bytes = 0; const files = new Set(); // CHANGE
    t.mock.method(fs, 'open', async (filename, ...args) => { // CHANGE
        if (path.dirname(String(filename)) === folder && /^[a-f0-9]{64}\.json$/.test(path.basename(String(filename))) && !files.has(filename)) { files.add(filename); bytes += (await fs.stat(filename)).size; } // CHANGE
        return open(filename, ...args); // CHANGE
    }); // CHANGE
    await f.service.refresh('alice'); assert.ok(bytes <= 8 * 1024 * 1024); assert.ok(files.size < 25); // CHANGE
    const before = await fs.readdir(folder); await assert.rejects(f.service.saveDraft({ owner: { ...f.owner, ignored: 'x'.repeat(JOURNAL_REQUEST_BYTES) }, entryId: 'too-large', expectedRevision: 0, content: { title: 'Large', body: '', photos: [] } }), { code: 'INPUT_LIMIT' }); // CHANGE
    assert.deepEqual(await fs.readdir(folder), before); // CHANGE
}); // CHANGE
test('an acceptance receipt waits for its locally verified journal root before completing', async t => { // NEW
    const f = await fixture(t); await f.service.read({ owner: f.owner }); f.coordinator(false); // NEW
    const queued = await f.save('receipt-first'); // NEW
    const requestFile = path.join(f.ctx().directory, 'requests', 'alice.json'), intent = JSON.parse(await fs.readFile(requestFile)); // NEW
    const receipt = await f.users[0].transport.sign({ kind: 'journal-receipt', operationId: queued.operationId, requestHash: digest(canonical(intent)), state: 'accepted' }); // NEW
    await writeAtomic(path.join(f.ctx().directory, 'receipts', 'alice.json'), canonical(receipt)); // NEW
    assert.equal((await f.service.operationStatus({ operationId: queued.operationId })).state, 'pending'); // NEW
    await f.commit(intent); // NEW
    assert.equal((await f.service.operationStatus({ operationId: queued.operationId })).state, 'accepted'); // NEW
}); // NEW
test('a native coordinator accepts an opaque manager draft without a personal manager session', async t => { // NEW
    const f = await fixture(t), author = f.users[1]; f.managers([author]); // NEW
    const draft = await author.transport.seal({ title: 'Background draft', body: 'Private manager text', photos: [] }, [author.endpoint], 'journal-' + journalScopeKey(f.scope)); // NEW
    const intent = await f.intent('save', 'background-post', 0, { draft, assets: [] }, author); // NEW
    const directory = f.ctx().directory; await fs.mkdir(path.join(directory, 'requests'), { recursive: true }); await fs.writeFile(path.join(directory, 'requests', author.id + '.json'), canonical(intent)); // NEW
    const state = await acceptJournalRequests({ directory, scope: f.scope, state: f.state(), managers: [author], coordinator: { publicKey: f.users[0].keys.publicKey }, commit: f.commit, sign: value => f.users[0].transport.sign(value), write: (filename, record) => writeAtomic(filename, canonical(record)) }); // NEW
    assert.ok(state.journalRoot); // NEW
    const entry = await f.archive.lookup(state.journalRoot, 'background-post'); // NEW
    assert.equal(await f.users[0].transport.open(entry.draft, entry.draft.payload.channelId), null); // NEW
    assert.equal((await author.transport.open(entry.draft, entry.draft.payload.channelId)).title, 'Background draft'); // NEW
    assert.equal(JSON.parse(await fs.readFile(path.join(directory, 'receipts', author.id + '.json'))).payload.state, 'accepted'); // NEW
}); // NEW
test('published pagination follows publication order and keeps edits in their original position', async t => { // NEW
    const f = await fixture(t); await f.service.read({ owner: f.owner }); // NEW
    for (let index = 0; index < 21; index++) { const id = 'post-' + index; await f.save(id, { title: id, body: 'Update', photos: [] }); await f.service.publish({ owner: f.owner, entryId: id, expectedRevision: 1 }); } // NEW
    const first = await f.service.list({ owner: f.owner }); assert.equal(first.entries.length, 20); assert.equal(first.entries[0].id, 'post-20'); // NEW
    const last = await f.service.list({ owner: f.owner, before: first.before }); assert.equal(last.entries.length, 1); assert.equal(last.entries[0].id, 'post-0'); assert.equal(last.before, null); // NEW
    await f.save('post-0', { title: 'Edited oldest post', body: 'Still oldest', photos: [] }, 2); await f.service.publish({ owner: f.owner, entryId: 'post-0', expectedRevision: 3 }); // NEW
    assert.equal((await f.service.list({ owner: f.owner })).entries[0].id, 'post-20'); // NEW
}); // NEW
test('a remote manager draft queues durably and the coordinator accepts its original signed intent', async t => { // NEW
    const f = await fixture(t); await f.service.read({ owner: f.owner }); f.switch('bob'); await f.service.read({ owner: f.owner }); f.coordinator(false); // NEW
    const queued = await f.save('remote-post'); assert.equal(queued.state, 'pending'); // NEW
    f.coordinator(true); await f.service.refresh('alice'); // NEW
    f.coordinator(false); const accepted = await f.service.operationStatus({ operationId: queued.operationId }); assert.equal(accepted.state, 'accepted'); // NEW
    f.switch('alice'); assert.equal((await f.service.entry({ owner: f.owner, entryId: 'remote-post', draft: true })).entry.content.title, 'A garden update'); // NEW
}); // NEW
test('public replicas contain only accepted published heads and photos, excluding draft roots and originals', async t => { // NEW
    const f = await fixture(t); await f.service.read({ owner: f.owner }); await f.save('public-post'); await f.service.publish({ owner: f.owner, entryId: 'public-post', expectedRevision: 1 }); // NEW
    await f.save('private-post', { title: 'Secret draft', body: 'Not published', photos: [] }); // NEW
    const destination = path.join(f.root, 'public-replica'); await f.archive.mirrorPublic(f.state(), destination); // NEW
    const publicArchive = createJournalArchive({ directory: destination, writeImmutable }), result = await publicArchive.page({ ...f.state(), journalRoot: null, journalCount: 0 }); // NEW
    assert.equal(result.entries.length, 1); assert.equal(result.entries[0].id, 'public-post'); // NEW
    assert.equal(await publicArchive.lookup(f.state().journalPublishedRoot, 'private-post'), null); // NEW
    const files = await fs.readdir(path.join(destination, 'heads')); // NEW
    for (const name of files) assert.doesNotMatch(await fs.readFile(path.join(destination, 'heads', name), 'utf8'), /Secret draft|editingDraft|private-community-message/); // NEW
    await assert.rejects(publicArchive.assertRoot(f.state().journalRoot)); // NEW
}); // NEW
test('a revoked manager device cannot read a shared draft or upload new media', async t => { // NEW
    const f = await fixture(t); await f.service.read({ owner: f.owner }); await f.save(); // NEW
    f.managers([{ ...f.users[0], devices: [] }, f.users[1]]); // NEW
    assert.equal((await f.service.read({ owner: f.owner })).canManage, false); // NEW
    await assert.rejects(f.service.entry({ owner: f.owner, entryId: 'post-one', draft: true }), /administrators/); // NEW
    await assert.rejects(f.service.upload({ owner: f.owner, asset: png(10, 10), thumbnail: png(10, 10) }), /administrators/); // NEW
}); // NEW
test('cover publication is atomic, retains encrypted crop originals, and exposes no source metadata', async t => { // NEW
    const f = await fixture(t); await f.service.read({ owner: f.owner }); // NEW
    const uploaded = await f.service.upload({ owner: f.owner, asset: png(640, 360), thumbnail: png(320, 180), source: png(800, 600) }); // NEW
    const photo = { asset: uploaded.asset, thumbnail: uploaded.thumbnail, caption: '', alt: 'Community cover', shape: 'square', editing: { source: uploaded.source, centerX: .5, centerY: .5, zoom: 1 } }; // NEW
    const saved = await f.service.saveDraft({ owner: f.owner, entryId: 'cover', expectedRevision: 0, operationId: 'save-cover', publishCover: true, content: { title: 'Community images', body: '', photos: [photo] } }); // NEW
    assert.equal(saved.state, 'accepted'); assert.equal(saved.revision, 1); // NEW
    const manager = await f.service.entry({ owner: f.owner, entryId: 'cover', draft: true }); assert.equal(manager.entry.content.photos[0].editing.source, uploaded.source); // NEW
    assert.match((await f.service.media({ owner: f.owner, entryId: 'cover', index: 0, draft: true, source: true })).dataUrl, /^data:image/); // NEW
    f.switch('reader'); const viewed = await f.service.read({ owner: f.owner }); // NEW
    assert.equal(viewed.cover.content.photos[0].editing, undefined); // NEW
    await assert.rejects(f.service.media({ owner: f.owner, entryId: 'cover', index: 0, source: true }), /restricted/); // NEW
    assert.equal((await f.service.list({ owner: f.owner })).entries.length, 0); // NEW
}); // NEW
const require = createRequire(import.meta.url), { png } = require('./helpers/project-images.cjs'); // NEW

test('compact unread comparisons retain acknowledgements spanning withdrawn publication gaps', () => { // NEW
    assert.equal(journalRangesUnread({ baseline: 0, ranges: [[1, 100]] }, [[2, 3], [10, 12]]), false); // NEW
    assert.equal(journalRangesUnread({ baseline: 3, ranges: [[5, 9]] }, [[1, 3], [5, 9], [11, 11]]), true); // NEW
    assert.equal(journalRangesUnread({ baseline: 3, ranges: [[5, 9]] }, [[1, 3], [5, 9]]), false); // NEW
}); // NEW

test('journal summaries isolate unavailable owners and reject obsolete login generations', async t => { // NEW
    const f = await fixture(t), captured = f.serviceOptions.identities.session(); // NEW
    const result = await f.service.summary({ owners: [f.owner, { kind: 'project', id: 'missing' }] }); // NEW
    assert.equal(result.journals[0].complete, true); assert.equal(result.journals[1].complete, false); // NEW
    f.switch('alice'); await assert.rejects(f.service.markAllRead({ owner: f.owner, expectedGeneration: captured.generation }), error => error.code === 'JOURNAL_IDENTITY_CHANGED'); // NEW
}); // NEW

test('unavailable private progress leaves published content readable and reports incomplete attention', async t => { // NEW
    const f = await fixture(t); await f.save(); await f.service.publish({ owner: f.owner, entryId: 'post-one', expectedRevision: 1 }); // NEW
    f.serviceOptions.readStore.update = async () => { throw Error('Injected private storage failure'); }; // NEW
    const journal = await f.service.read({ owner: f.owner }), page = await f.service.list({ owner: f.owner }); // NEW
    assert.equal(journal.complete, false); assert.match(journal.readError, /unavailable/); assert.equal(page.entries[0].id, 'post-one'); assert.equal(page.complete, false); // NEW
    await assert.rejects(f.service.markRead({ owner: f.owner, entryId: 'post-one' }), /private storage failure/); // NEW
}); // NEW

test('new publications notify readers, previews do not acknowledge, and edits preserve read state', async t => { // NEW
    const f = await fixture(t); f.switch('reader'); await f.service.read({ owner: f.owner }); f.switch('alice'); // NEW
    await f.save(); await f.service.publish({ owner: f.owner, entryId: 'post-one', expectedRevision: 1 }); // NEW
    assert.equal((await f.service.read({ owner: f.owner })).unread, false); f.switch('reader'); // NEW
    assert.equal((await f.service.list({ owner: f.owner })).entries[0].unread, true); // NEW
    await f.service.entry({ owner: f.owner, entryId: 'post-one' }); assert.equal((await f.service.read({ owner: f.owner })).unread, true); // NEW
    await f.service.markRead({ owner: f.owner, entryId: 'post-one' }); assert.equal((await f.service.read({ owner: f.owner })).unread, false); // NEW
    f.switch('alice'); await f.save('post-one', { title: 'Edited', body: 'Updated', photos: [] }, 2); await f.service.publish({ owner: f.owner, entryId: 'post-one', expectedRevision: 3 }); // NEW
    f.switch('reader'); assert.equal((await f.service.list({ owner: f.owner })).entries[0].unread, false); // NEW
    await assert.rejects(f.service.markRead({ owner: f.owner, entryId: 'introduction' }), /no longer published/); // NEW
}); // NEW

test('history starts read; mark all spans pages, excludes withdrawn posts, and retains republished status', async t => { // NEW
    const f = await fixture(t); await f.save('history'); await f.service.publish({ owner: f.owner, entryId: 'history', expectedRevision: 1 }); // NEW
    f.switch('reader'); assert.equal((await f.service.read({ owner: f.owner })).unread, false); f.switch('alice'); // NEW
    for (let index = 0; index < 22; index++) { const entryId = 'new-' + index; await f.save(entryId); await f.service.publish({ owner: f.owner, entryId, expectedRevision: 1 }); } // NEW
    await f.service.unpublish({ owner: f.owner, entryId: 'new-0', expectedRevision: 2 }); f.switch('reader'); // NEW
    assert.equal((await f.service.read({ owner: f.owner })).unread, true); await f.service.markAllRead({ owner: f.owner }); // NEW
    assert.equal((await f.service.read({ owner: f.owner })).unread, false); f.switch('alice'); // NEW
    await f.service.publish({ owner: f.owner, entryId: 'new-0', expectedRevision: 3 }); f.switch('reader'); // NEW
    assert.equal((await f.service.list({ owner: f.owner, before: 2 })).entries[0].unread, true); // NEW
    await f.service.markRead({ owner: f.owner, entryId: 'new-0' }); f.switch('alice'); // NEW
    await f.service.unpublish({ owner: f.owner, entryId: 'new-0', expectedRevision: 4 }); await f.service.publish({ owner: f.owner, entryId: 'new-0', expectedRevision: 5 }); // NEW
    f.switch('reader'); assert.equal((await f.service.read({ owner: f.owner })).unread, false); // NEW
}); // NEW

test('mark all captures its immutable root before a later publication and browse-only journals never track', async t => { // NEW
    const f = await fixture(t); f.switch('reader'); await f.service.read({ owner: f.owner }); f.switch('alice'); // NEW
    await f.save('first'); await f.service.publish({ owner: f.owner, entryId: 'first', expectedRevision: 1 }); // NEW
    await f.save('later'); const later = await f.intent('publish', 'later', 1, { draftHash: digest(canonical((await f.archive.lookup(f.state().journalRoot, 'later')).draft)), content: { title: 'Later', body: '', photos: [] } }); // NEW
    const original = f.serviceOptions.readStore.update; let injected = false; // NEW
    f.serviceOptions.readStore.update = async (...args) => { if (!injected) { injected = true; await f.commit(later); } return original(...args); }; // NEW
    f.switch('reader'); await f.service.markAllRead({ owner: f.owner }); assert.equal((await f.service.read({ owner: f.owner })).unread, true); // NEW
    const resolve = f.serviceOptions.sources.resolve; f.serviceOptions.sources.resolve = async (...args) => ({ ...await resolve(...args), publishedOnly: true }); // NEW
    assert.equal((await f.service.read({ owner: f.owner })).tracking, false); // NEW
}); // NEW

async function fixture(t, options = {}) { // CHANGE // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-journals-')), services = []; // CHANGE
    t.after(async () => { await Promise.all(services.map(service => service.stop())); assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-journals-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const users = []; // NEW
    for (const id of ['alice', 'bob', 'reader']) { // NEW
        const pair = crypto.generateKeyPairSync('ed25519'), keys = { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }; // NEW
        const transport = createCommunityTransport({ profile: path.join(root, id), userDataPath: root, deviceId: () => id, keys: () => keys, initialize: async () => {}, writeAtomic, writeImmutable }); // NEW
        users.push({ id, devices: [{ deviceId: id, publicKey: keys.publicKey }], keys, transport, endpoint: await transport.endpoint() }); // NEW
    } // NEW
    const scope = { kind: 'project', id: 'garden', anchor: 'trusted-garden' }, owner = { kind: 'project', id: 'garden' }, directory = path.join(root, 'shared-journal'); // NEW
    let state = {}, managers = users.slice(0, 2), identityId = 'alice', generation = 1, coordinator = true, available = true; // NEW
    const archive = createJournalArchive({ directory, writeImmutable }); // NEW
    const identities = { requireSession: async () => {}, session: () => ({ identityId, generation }) }; // NEW
    async function commit(intent) { const prepared = await archive.prepare(state, intent, scope, managers); if (!prepared.duplicate) state = applyJournalRecord(state, prepared, scope, managers); return { state }; } // NEW
    function ctx(id = identityId) { return { scope, name: 'Test garden', directory, endpointDirectory: path.join(root, 'endpoints'), state, members: users, managers, owner: coordinator, available, coordinator: { deviceId: 'alice', publicKey: users[0].keys.publicKey }, daemon: { communities: users.find(user => user.id === id).transport }, commit: options.commit ? intent => options.commit(intent, commit) : commit }; } // CHANGE
    const sources = { resolve: async (_identity, value) => { assert.deepEqual(options.allowOwnerMetadata ? { kind: value.kind, id: value.id } : value, owner); return ctx(_identity); }, all: async id => [ctx(id)], mirror: async () => {} }; // NEW
    const serviceOptions = { identities, sources, readStore: journalReadMemory(), directory: path.join(root, 'local'), protect: async value => Buffer.from(value).toString('base64'), unprotect: async value => Buffer.from(value, 'base64').toString(), now: () => Date.now(), ...(options.service || {}) }; const service = createJournalService(serviceOptions); services.push(service); // CHANGE
    async function intent(action, id, revision, extra = {}, author = users[0]) { // NEW
        return author.transport.sign({ version: 1, kind: 'journal-intent', scope, operationId: crypto.randomUUID(), actorIdentityId: author.id, entryId: id, action, expectedRevision: revision, at: Date.now(), ...extra }); // NEW
    } // NEW
    async function save(id = 'post-one', content = { title: 'A garden update', body: '<p>Winter planting.</p>', photos: [] }, revision = 0, extra = {}) { return service.saveDraft({ owner, entryId: id, expectedRevision: revision, content, ...extra }); } // NEW
    return { root, users, scope, owner, archive, service, services, serviceOptions, intent, save, commit, state: () => state, ctx, switch: id => { identityId = id; generation++; }, managers: value => { managers = value; }, coordinator: value => { coordinator = value; }, available: value => { available = value; } }; // NEW
} // NEW

test('shared drafts remain encrypted and unreadable to ordinary members; publication is deliberate', async t => { // NEW
    const f = await fixture(t); await f.service.read({ owner: f.owner }); // NEW
    const saved = await f.save(); assert.equal(saved.state, 'accepted'); // NEW
    const draft = await f.archive.lookup(f.state().journalRoot, 'post-one'); // NEW
    assert.doesNotMatch(canonical(draft), /Winter planting/); // NEW
    assert.equal(f.state().journalPublishedRoot, null); // NEW
    f.switch('reader'); assert.equal((await f.service.list({ owner: f.owner })).entries.length, 0); // NEW
    await assert.rejects(f.service.entry({ owner: f.owner, entryId: 'post-one', draft: true }), /administrators/); // NEW
    f.switch('alice'); const published = await f.service.publish({ owner: f.owner, entryId: 'post-one', expectedRevision: 1, operationId: 'publish-one' }); // NEW
    assert.equal(published.state, 'accepted'); f.switch('reader'); // NEW
    const posts = await f.service.list({ owner: f.owner }); assert.equal(posts.entries.length, 1); assert.match(posts.entries[0].content.body, /Winter planting/); // NEW
    assert.equal(posts.entries[0].hasDraft, false); // NEW
    const exposed = await f.archive.lookup(f.state().journalPublishedRoot, 'post-one'); assert.equal(exposed.draft, undefined); assert.equal(exposed.editingDraft, undefined); // NEW
}); // NEW

test('a newly connected manager obtains encrypted draft keys from an existing manager', async t => { // NEW
    const f = await fixture(t); await f.service.read({ owner: f.owner }); await f.save(); // NEW
    f.switch('bob'); await f.service.read({ owner: f.owner }); // NEW
    await assert.rejects(f.service.entry({ owner: f.owner, entryId: 'post-one', draft: true }), error => error.code === 'JOURNAL_KEYS_PENDING'); // NEW
    await f.service.refresh('alice'); // NEW
    const entry = await f.service.entry({ owner: f.owner, entryId: 'post-one', draft: true }); assert.match(entry.entry.content.body, /Winter planting/); // NEW
    const edited = await f.save('post-one', { title: 'Bob edited', body: 'Shared text', photos: [] }, 1); assert.equal(edited.state, 'accepted'); // NEW
    f.switch('alice'); assert.equal((await f.service.entry({ owner: f.owner, entryId: 'post-one', draft: true })).entry.content.title, 'Bob edited'); // NEW
}); // NEW

test('editing a published post preserves its public revision and retains private photo sources', async t => { // NEW
    const f = await fixture(t); await f.service.read({ owner: f.owner }); // NEW
    const images = await f.service.upload({ owner: f.owner, asset: png(640, 360), thumbnail: png(320, 180) }); // NEW
    const content = { title: 'Photo update', body: 'Original', photos: [{ asset: images.asset, thumbnail: images.thumbnail, caption: 'Our beds', alt: 'Raised beds' }] }; // NEW
    await f.save('photos', content); await f.service.publish({ owner: f.owner, entryId: 'photos', expectedRevision: 1, operationId: 'publish-photos' }); // NEW
    const publicRoot = f.state().journalPublishedRoot; // NEW
    const edit = await f.service.entry({ owner: f.owner, entryId: 'photos', draft: true }); assert.equal(edit.entry.content.photos[0].asset, images.asset); // NEW
    assert.match((await f.service.media({ owner: f.owner, entryId: 'photos', index: 0, draft: true })).dataUrl, /^data:image/); // NEW
    await f.save('photos', { ...edit.entry.content, body: 'Private revision' }, 2); // NEW
    assert.equal(f.state().journalPublishedRoot, publicRoot); // NEW
    f.switch('reader'); assert.equal((await f.service.entry({ owner: f.owner, entryId: 'photos' })).entry.content.body, 'Original'); // NEW
    assert.match((await f.service.media({ owner: f.owner, entryId: 'photos', index: 0 })).dataUrl, /^data:image/); // NEW
    await assert.rejects(f.service.media({ owner: f.owner, entryId: 'photos', index: 0, draft: true }), /administrators/); // NEW
}); // NEW

test('stale saves conflict without overwriting; exact retries are idempotent and changed payloads are rejected', async t => { // NEW
    const f = await fixture(t); await f.service.read({ owner: f.owner }); await f.save('post-one', undefined, 0, { operationId: 'save-once' }); // NEW
    const repeat = await f.save('post-one', undefined, 0, { operationId: 'save-once' }); assert.equal(repeat.state, 'accepted'); assert.equal(f.state().journalCount, 1); // NEW
    await assert.rejects(f.save('post-one', { title: 'Different', body: '', photos: [] }, 0, { operationId: 'save-once' }), /reused/); // NEW
    const conflict = await f.save('post-one', { title: 'Stale', body: '', photos: [] }, 0); assert.equal(conflict.state, 'rejected'); assert.equal(conflict.code, 'JOURNAL_CONFLICT'); // NEW
    const entry = await f.service.entry({ owner: f.owner, entryId: 'post-one', draft: true }); assert.equal(entry.entry.content.title, 'A garden update'); // NEW
    await f.service.publish({ owner: f.owner, entryId: 'post-one', expectedRevision: 1, operationId: 'publish-once' }); // NEW
    assert.equal((await f.service.publish({ owner: f.owner, entryId: 'post-one', expectedRevision: 1, operationId: 'publish-once' })).state, 'accepted'); // NEW
}); // NEW

test('unpublishing restores a manager draft; deletion removes both public and draft entries', async t => { // NEW
    const f = await fixture(t); await f.service.read({ owner: f.owner }); await f.save(); await f.service.publish({ owner: f.owner, entryId: 'post-one', expectedRevision: 1 }); // NEW
    await f.service.unpublish({ owner: f.owner, entryId: 'post-one', expectedRevision: 2 }); // NEW
    assert.equal((await f.service.list({ owner: f.owner })).entries.length, 0); // NEW
    assert.equal((await f.service.list({ owner: f.owner, drafts: true })).entries.length, 1); // NEW
    await f.service.remove({ owner: f.owner, entryId: 'post-one', expectedRevision: 3 }); // NEW
    assert.equal((await f.service.list({ owner: f.owner, drafts: true })).entries.length, 0); // NEW
}); // NEW

test('pending operations survive coordinator absence and cannot publish after manager removal', async t => { // NEW
    const f = await fixture(t); await f.service.read({ owner: f.owner }); f.coordinator(false); // NEW
    const queued = await f.save(); assert.equal(queued.state, 'pending'); assert.equal(f.state().journalRoot, undefined); // NEW
    f.managers([f.users[1]]); await f.service.refresh('alice'); // NEW
    const result = await f.service.operationStatus({ operationId: queued.operationId }); assert.equal(result.state, 'rejected'); assert.match(result.reason, /removed/); // NEW
}); // NEW

test('immutable proofs reject tampering and cross-scope replay', async t => { // NEW
    const f = await fixture(t), draft = await f.users[0].transport.seal({ title: 'Secure', body: '', photos: [] }, [f.users[0].endpoint], 'journal-' + journalScopeKey(f.scope)); // NEW
    const intent = await f.intent('save', 'post-one', 0, { draft, assets: [] }), prepared = await f.archive.prepare({}, intent, f.scope, f.users.slice(0, 2)); // NEW
    const forged = structuredClone(prepared); forged.next.editor = 'reader'; // NEW
    assert.throws(() => applyJournalRecord({}, forged, f.scope, f.users.slice(0, 2)), /signed intent/); // NEW
    assert.throws(() => applyJournalRecord({}, prepared, { ...f.scope, id: 'other-garden' }, f.users.slice(0, 2)), /authority/); // NEW
    assert.throws(() => applyJournalRecord({}, prepared, f.scope, [f.users[2]]), /authority/); // NEW
    const state = applyJournalRecord({}, prepared, f.scope, f.users.slice(0, 2)); validateJournalState(state); // NEW
    assert.throws(() => applyJournalRecord(state, prepared, f.scope, f.users.slice(0, 2))); // NEW
    assert.throws(() => validateJournalState({ ...state, journalProtocol: 2 }), /Unsupported/); // NEW
}); // NEW

test('media limits and journal content are enforced; recovery is identity fenced', async t => { // NEW
    const f = await fixture(t); await f.service.read({ owner: f.owner }); // NEW
    await assert.rejects(f.service.upload({ owner: f.owner, asset: png(2049, 1), thumbnail: png(96, 96) }), /limit/); // NEW
    await assert.rejects(f.service.upload({ owner: f.owner, asset: 'https://example.test/image.png', thumbnail: png(96, 96) }), /supported/); // NEW
    assert.throws(() => journalContent({ title: 'x', body: '', photos: Array(11).fill({}) }), /ten/); // NEW
    await f.service.recovery({ owner: f.owner, entryId: 'new', content: { title: 'Local recovery', body: 'Private', photos: [] }, expectedRevision: 0 }); // NEW
    assert.equal((await f.service.recovery({ owner: f.owner, entryId: 'new' })).recovery.content.title, 'Local recovery'); // NEW
    f.switch('bob'); assert.equal((await f.service.recovery({ owner: f.owner, entryId: 'new' })).recovery, null); // NEW
    await assert.rejects(f.service.read({ owner: f.owner, expectedIdentityId: 'alice' }), /account changed/); // NEW
}); // NEW

