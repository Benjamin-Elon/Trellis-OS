import { createProofDirectory } from '../src/main/trellis-proof-directory.js'; // NEW
import { writeAtomic, writeImmutable } from '../src/main/trellis-file-persistence.js'; // CHANGE: fault gates retain production commit guards and exact publication semantics. // NEW
import { readProjectAuthority, projectAuthorityFrameAt, storeProjectAuthority } from '../src/main/trellis-project-proof-authority.js'; // NEW
import { projectAuthorityRecord } from '../src/main/trellis-coordinator-policy.js'; // NEW
/** Real signed peer streams and the production accepted-state owner, isolated from the user's files. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import os from 'node:os'; // NEW
import crypto from 'node:crypto'; // NEW
import vm from 'node:vm'; // CHANGE
import { createCurrentStateStore } from '../src/main/trellis-current-state.js'; // NEW
import { createPeerSubmissions } from '../src/main/trellis-peer-submissions.js'; // NEW
import { diffObjects, objects } from '../src/main/trellis-collaboration-protocol.js'; // NEW
import { signRecord } from '../src/main/trellis-share-protocol.js'; // NEW
import { coordinatorCandidates, verifyProjectAuthority } from '../src/main/trellis-coordinator-policy.js'; // CHANGE
import { createCoordinatorController } from '../src/main/trellis-coordinator-controller.js'; // NEW
import { createCollaborationStore } from '../src/main/trellis-collaboration-store.js'; // NEW

const key = '["","a"]', capabilities = Object.freeze({ peerProposals: true }); // NEW
const xml = label => '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="{&quot;usersEnabled&quot;:true,&quot;users&quot;:[{&quot;id&quot;:&quot;admin&quot;,&quot;admin&quot;:true},{&quot;id&quot;:&quot;peer&quot;,&quot;admin&quot;:true},{&quot;id&quot;:&quot;visitor&quot;}],&quot;invites&quot;:[]}"><mxCell parent="0"/></object><object id="a" label="' + label + '"><mxCell vertex="1" parent="1"/></object></root></mxGraphModel>'; // NEW
function keys() { const pair = crypto.generateKeyPairSync('ed25519'); return { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }; } // NEW
async function fixture(t, protocol = 6, overrides = {}, initialXml = xml('Initial')) { // CHANGE: established identity bindings belong in accepted genesis, not an unauthorized roster save.
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-peer-stream-')); // NEW
    t.after(async () => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); assert.ok(path.basename(root).startsWith('trellis-peer-stream-')); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const A = keys(), B = keys(), C = keys(), canvas = { protocolVersion: protocol, shareId: 'garden', diagramId: 'diagram', folderPath: root, coordinatorDeviceId: 'A', coordinatorPublicKey: A.publicKey, membershipVersion: 1, members: [{ deviceId: 'A', userId: 'admin', publicKey: A.publicKey }, { deviceId: 'B', userId: 'peer', publicKey: B.publicKey }, { deviceId: 'C', userId: 'visitor', publicKey: C.publicKey }] }; // NEW
    const common = { canvas, writeAtomic, writeImmutable, capabilities }; // NEW
    const create = (id, pair, extra = {}) => createCurrentStateStore({ ...common, deviceId: id, keys: pair, profile: path.join(root, 'private', id), ...extra }); // NEW
    const coordinator = create('A', A, overrides); await coordinator.initialize(initialXml); // CHANGE
    const stream = (id, pair, extra = {}) => createPeerSubmissions({ ...common, deviceId: id, keys: pair, profile: path.join(root, 'private', id), ...extra }); // NEW
    const proposal = (id, label, userId = 'peer', pair = B, deviceId = 'B') => signRecord({ schema: protocol, shareId: 'garden', diagramId: 'diagram', id, deviceId, userId, sessionId: 'session', kind: 'save', at: 1000, ownerInventoryProtocol: 1, changeReviewProtocol: 1, ...diffObjects(xml('Initial'), xml(label)) }, pair.privateKey); // NEW
    return { root, canvas, A, B, C, coordinator, create, stream, proposal, writeAtomic, writeImmutable }; // NEW
} // NEW
/** Match the existing signed membership transaction before changing a coordinator's accepted roster. */ // NEW
async function publishFixtureMembership(f) { // NEW
    f.canvas.membershipVersion++; await writeImmutable(path.join(f.root, '.trellis/membership', String(f.canvas.membershipVersion).padStart(12, '0') + '.json'), signRecord({ schema: 1, shareId: f.canvas.shareId, diagramId: f.canvas.diagramId, version: f.canvas.membershipVersion, coordinatorDeviceId: 'A', members: f.canvas.members, retiredMembers: f.canvas.retiredMembers || [] }, f.A.privateKey)); // NEW
} // NEW

for (const protocol of [6]) test('peer automatic acceptance, receipts and restart remain exact-once in protocol ' + protocol, async t => { // CHANGE
    const f = await fixture(t, protocol), follower = f.create('B', f.B); // NEW
    let active = false; const timer = setInterval(() => { if (active) return; active = true; f.coordinator.processPeers().finally(() => { active = false; }).catch(() => {}); }, 20); // NEW
    try { // NEW
        const fields = { id: 'save-1', ...diffObjects(xml('Initial'), xml('Delivered')) }; // NEW
        const accepted = await follower.append({ userId: 'peer', sessionId: 'session' }, 'save', fields); // NEW
        assert.equal(accepted.deviceId, 'B'); assert.equal(accepted.userId, 'peer'); // NEW
        assert.equal(objects((await f.coordinator.read()).xml).get(key).label, 'Delivered'); // NEW
        const restarted = f.create('B', f.B); await restarted.append({ userId: 'peer', sessionId: 'new-window' }, 'save', fields); // NEW
        assert.equal((await f.coordinator.read()).sequence, 1); // NEW
        await assert.rejects(restarted.append({ userId: 'peer', sessionId: 'new-window' }, 'save', { ...fields, changes: diffObjects(xml('Initial'), xml('Different')).changes }), /reused/); // NEW
    } finally { clearInterval(timer); while (active) await new Promise(resolve => setTimeout(resolve, 5)); } // NEW
}); // NEW
/** A delivered peer stream must survive temporarily absent accepted-state evidence. */ // NEW
for (const code of ['ENOENT', 'PEER_DEPENDENCY_PENDING', 'PROOF_PENDING']) test('missing accepted evidence during a queued peer save retries the same signed submission: ' + code, async t => { // CHANGE
    const f = await fixture(t), head = path.join(f.root, '.trellis', 'collaboration-v6', 'heads', 'A.json'); let published = false, missingReads = 0, active = false; // NEW
    const open = fs.open; t.mock.method(fs, 'open', async (filename, ...args) => { // NEW
        if (published && path.resolve(filename) === head && missingReads < 2) { missingReads++; throw Object.assign(new Error('Accepted evidence is still being delivered.'), { code }); } // NEW
        return open.call(fs, filename, ...args); // NEW
    }); // NEW
    const follower = f.create('B', f.B, { writeAtomic: async (filename, text, options) => { await f.writeAtomic(filename, text, options); if (filename.includes(path.join('submissions', 'heads'))) published = true; } }); // CHANGE
    const timer = setInterval(() => { // NEW
        if (active || missingReads < 2) return; active = true; // NEW
        f.coordinator.processPeers().finally(() => { active = false; }).catch(() => {}); // NEW
    }, 20); // NEW
    try { // NEW
        const fields = { id: 'delayed-evidence', ...diffObjects(xml('Initial'), xml('Delivered after evidence')) }, actor = { userId: 'peer', sessionId: 'session' }; // NEW
        const accepted = await follower.append(actor, 'save', fields); assert.equal(accepted.id, fields.id); assert.equal(missingReads, 2); // NEW
        await f.create('B', f.B).append({ ...actor, sessionId: 'reopened' }, 'save', fields); // NEW
        assert.equal((await f.coordinator.read()).sequence, 1); assert.equal((await follower.submissionPage()).entries.length, 1); // NEW
    } finally { clearInterval(timer); while (active) await new Promise(resolve => setTimeout(resolve, 5)); } // NEW
}); // NEW

/** Availability retries must not swallow evidence corruption or canceled verification. */ // NEW
for (const code of ['INVALID_PROOF', 'PROOF_HASH', 'PROOF_ROLLBACK', 'ABORT_ERR']) test('queued peer acceptance immediately propagates ' + code, async t => { // NEW
    const f = await fixture(t), head = path.join(f.root, '.trellis', 'collaboration-v6', 'heads', 'A.json'); let published = false, failedReads = 0; // NEW
    const open = fs.open; t.mock.method(fs, 'open', async (filename, ...args) => { // NEW
        if (published && path.resolve(filename) === head) { failedReads++; throw Object.assign(new Error('Evidence cannot be retried.'), { code }); } // NEW
        return open.call(fs, filename, ...args); // NEW
    }); // NEW
    const follower = f.create('B', f.B, { writeAtomic: async (filename, text, options) => { await f.writeAtomic(filename, text, options); if (filename.includes(path.join('submissions', 'heads'))) published = true; } }); // NEW
    await assert.rejects(follower.append({ userId: 'peer', sessionId: 'session' }, 'save', { id: 'terminal-evidence', ...diffObjects(xml('Initial'), xml('Unaccepted')) }), { code }); // NEW
    assert.equal(failedReads, 1); published = false; assert.equal((await f.coordinator.read()).sequence, 0); assert.equal((await follower.submissionPage()).entries.length, 1); // NEW
}); // NEW

/** Expiry preserves the exact signed slot; restoring evidence lets the same request finish once. */ // NEW
test('permanently pending peer evidence reaches the existing deadline and preserves exact retry', async t => { // NEW
    const f = await fixture(t), head = path.join(f.root, '.trellis', 'collaboration-v6', 'heads', 'A.json'); let published = false, missingReads = 0, offset = 0, active = false; // NEW
    const clock = performance.now.bind(performance); t.mock.method(performance, 'now', () => clock() + offset); // NEW: advance only this test's monotonic clock after evidence is observed missing.
    const open = fs.open; t.mock.method(fs, 'open', async (filename, ...args) => { // NEW
        if (published && path.resolve(filename) === head && !missingReads) { missingReads++; offset = 31000; throw Object.assign(new Error('Proof bytes have not arrived.'), { code: 'PROOF_PENDING' }); } // NEW
        return open.call(fs, filename, ...args); // NEW
    }); // NEW
    const follower = f.create('B', f.B, { writeAtomic: async (filename, text, options) => { await f.writeAtomic(filename, text, options); if (filename.includes(path.join('submissions', 'heads'))) published = true; } }); // NEW
    const fields = { id: 'deadline-evidence', ...diffObjects(xml('Initial'), xml('Delivered after deadline')) }, actor = { userId: 'peer', sessionId: 'session' }; // NEW
    await assert.rejects(follower.append(actor, 'save', fields), { code: 'PEER_PENDING' }); // NEW
    offset = 0; published = false; assert.equal(missingReads, 1); assert.equal((await f.coordinator.read()).sequence, 0); assert.equal((await follower.submissionPage()).entries.length, 1); // NEW
    const slot = path.join(f.root, '.trellis', 'collaboration-v6', 'submissions', 'streams', 'B', '000000000001.json'), original = await fs.readFile(slot, 'utf8'); // NEW
    const timer = setInterval(() => { if (active) return; active = true; f.coordinator.processPeers().catch(() => {}).finally(() => { active = false; }); }, 20); // NEW
    try { // NEW
        assert.equal((await f.create('B', f.B).append(actor, 'save', fields)).id, fields.id); // NEW
        assert.equal((await f.coordinator.read()).sequence, 1); assert.equal((await follower.submissionPage()).entries.length, 1); assert.equal(await fs.readFile(slot, 'utf8'), original); // NEW
    } finally { clearInterval(timer); while (active) await new Promise(resolve => setTimeout(resolve, 5)); } // NEW
}); // NEW

test('the accepted owner receives the verified stream position and an interrupted acceptance retains its predecessor', async t => { // NEW
    const f = await fixture(t), peer = f.stream('B', f.B), owner = f.stream('A', f.A), first = await peer.enqueue(f.proposal('private-first', 'First')); // NEW
    const seen = []; let interrupted = true; // NEW
    const accept = async (proposal, stream) => { seen.push({ proposal, stream }); if (interrupted) { interrupted = false; throw Error('Private acceptance interrupted'); } return { status: 'accepted' }; }; // NEW
    assert.equal((await owner.process(accept))[0].reason, 'Private acceptance interrupted'); assert.equal(await peer.outcome(first), null); // NEW
    assert.deepEqual(await owner.process(accept), []); assert.deepEqual(seen[0], seen[1]); // NEW
    assert.equal(seen[0].stream.sequence, 1); assert.equal(seen[0].stream.previous, null); assert.equal(seen[0].stream.authorDeviceId, 'B'); assert.match(seen[0].stream.hash, /^[a-f0-9]{64}$/); // NEW
    await peer.enqueue(f.proposal('private-second', 'Second')); assert.deepEqual(await owner.process(accept), []); // NEW
    assert.equal(seen[2].stream.previous, seen[0].stream.hash); assert.equal(seen[2].stream.sequence, 2); // NEW
}); // NEW
test('private terminal persistence precedes public rejection and cursor publication and retries its verified position', async t => { // NEW
    const f = await fixture(t), peer = f.stream('B', f.B), owner = f.stream('A', f.A), submitted = await peer.enqueue(f.proposal('wrong-user-terminal', 'Forbidden', 'visitor')); // NEW
    let interrupted = true; const seen = [], onTerminal = async (proposal, stream, result) => { seen.push({ proposal, stream, result }); if (interrupted) { interrupted = false; throw Object.assign(new Error('Private terminal storage interrupted'), { code: 'ENOSPC' }); } }; // NEW
    const accept = async () => { throw Error('Wrong-user proposal must not reach domain acceptance.'); }; // NEW
    assert.equal((await owner.process(accept, { onTerminal }))[0].code, 'ENOSPC'); assert.equal(await peer.outcome(submitted), null); assert.equal((await owner.cursorSnapshot()).find(row => row.authorDeviceId === 'B').sequence, 0); // NEW
    assert.deepEqual(await owner.process(accept, { onTerminal }), []); assert.deepEqual(seen[0], seen[1]); assert.equal((await peer.outcome(submitted)).status, 'rejected'); assert.equal((await owner.cursorSnapshot()).find(row => row.authorDeviceId === 'B').sequence, 1); // NEW
}); // NEW
test('an explicitly disabled peer capability rejects submission', async t => { // NEW
    const f = await fixture(t), follower = f.create('B', f.B, { capabilities: { peerProposals: false } }); // NEW
    await assert.rejects(follower.append({ userId: 'peer', sessionId: 'session' }, 'save', { id: 'closed', ...diffObjects(xml('Initial'), xml('No')) }), { code: 'COORDINATOR_REQUIRED' }); // NEW
}); // NEW
test('local and remote membership commands use the serialized stream owner and retain exact terminal results', async t => { // NEW
    const accepted = [], f = await fixture(t, 6, { acceptMembership: async (record, position) => { assert.equal(position.sequence, 0); accepted.push(record); return { status: 'accepted' }; } }); // NEW
    const fields = { id: 'local-membership', version: 1, operation: 'remove', targetDeviceId: 'C' }, actor = { userId: 'admin', sessionId: 'owner-window' }; // NEW
    assert.equal((await f.coordinator.submitMembership(actor, fields)).status, 'accepted'); // NEW
    const restarted = f.create('A', f.A, { acceptMembership: async () => { throw Error('Duplicate command was reapplied'); } }); // NEW
    assert.equal((await restarted.submitMembership({ ...actor, sessionId: 'reopened' }, { ...fields, version: 2 })).status, 'accepted'); // NEW
    await assert.rejects(restarted.submitMembership(actor, { ...fields, targetDeviceId: 'B' }), /reused/); // NEW
    const follower = f.create('B', f.B); assert.equal((await follower.submitMembership({ userId: 'peer', sessionId: 'peer-window' }, { ...fields, id: 'remote-membership' })).status, 'pending'); // NEW
    assert.deepEqual(await f.coordinator.processPeers(), []); assert.equal(accepted.length, 2); assert.equal(accepted[1].payload.actorUserId, 'peer'); // NEW
    const first = await follower.submissionPage({ limit: 1 }); assert.equal(first.entries[0].outcome.status, 'accepted'); assert.equal(first.nextBefore, null); // NEW
    await assert.rejects(follower.submissionPage({ limit: 101 }), /Invalid/); // NEW
}); // NEW
test('membership publication failure leaves its stream pending and repairs before advancing the checkpoint cursor', async t => { // NEW
    let attempts = 0; const f = await fixture(t, 6, { acceptMembership: async () => { if (++attempts === 1) throw Object.assign(new Error('Storage unavailable'), { code: 'ENOSPC' }); return { status: 'accepted' }; } }); // NEW
    const follower = f.create('B', f.B), fields = { id: 'membership-io', version: 1, operation: 'remove', targetDeviceId: 'C' }; // NEW
    await follower.submitMembership({ userId: 'peer', sessionId: 'window' }, fields); assert.equal((await f.coordinator.processPeers())[0].code, 'ENOSPC'); // NEW
    assert.equal((await follower.submissionPage()).entries[0].outcome, null); assert.deepEqual(await f.coordinator.processPeers(), []); // NEW
    assert.equal((await follower.submissionPage()).entries[0].outcome.status, 'accepted'); assert.equal(attempts, 2); // NEW
}); // NEW
test('duplicate publication is indexed and changed ID content cannot replace its signature', async t => { // NEW
    const f = await fixture(t), stream = f.stream('B', f.B), signed = f.proposal('same', 'Once'); // NEW
    assert.equal((await stream.enqueue(signed)).sequence, 1); assert.equal((await stream.enqueue(signed)).sequence, 1); // NEW
    await assert.rejects(stream.enqueue(f.proposal('same', 'Twice')), /reused/); // NEW
    assert.deepEqual(await f.coordinator.processPeers(), []); assert.equal((await f.coordinator.read()).sequence, 1); // NEW
    assert.equal((await stream.outcome(await stream.enqueue(signed))).status, 'accepted'); // NEW
}); // NEW
test('interrupted stream head publication repairs its original slot after restart', async t => { // NEW
    const f = await fixture(t); let fail = true; // NEW
    const stream = f.stream('B', f.B, { writeAtomic: async (filename, contents, options) => { if (fail && filename.includes(path.join('submissions', 'heads'))) { fail = false; throw Error('Head interrupted'); } return f.writeAtomic(filename, contents, options); } }); // CHANGE
    const proposal = f.proposal('interrupted', 'Recovered'); await assert.rejects(stream.enqueue(proposal), /interrupted/); // NEW
    assert.equal((await f.stream('B', f.B).enqueue(proposal)).sequence, 1); // NEW
    assert.deepEqual(await f.coordinator.processPeers(), []); assert.equal((await f.coordinator.read()).sequence, 1); // NEW
}); // NEW
test('missing next slot stays pending and a cursor-write interruption never reapplies acceptance', async t => { // NEW
    let failCursor = true; const f = await fixture(t, 6, { writeAtomic: async (filename, contents, options) => { if (failCursor && filename.includes(path.sep + 'cursors' + path.sep) && path.basename(filename) === 'B.json') { failCursor = false; throw Error('Cursor interrupted'); } return writeAtomic(filename, contents, options); } }); // CHANGE
    const stream = f.stream('B', f.B), submission = await stream.enqueue(f.proposal('cursor', 'Once')); // NEW
    const slot = path.join(f.root, '.trellis/collaboration-v6/submissions/streams/B/000000000001.json'), bytes = await fs.readFile(slot); await fs.unlink(slot); // CHANGE
    assert.deepEqual(await f.coordinator.processPeers(), []); assert.equal((await f.coordinator.read()).sequence, 0); // NEW
    await fs.writeFile(slot, bytes); assert.match((await f.coordinator.processPeers())[0].reason, /Cursor interrupted/); // NEW
    assert.equal((await stream.outcome(submission)).status, 'accepted'); // NEW
    assert.deepEqual(await f.coordinator.processPeers(), []); assert.equal((await f.coordinator.read()).sequence, 1); // NEW
}); // NEW
test('two signed gardeners cultivate separate community beds and cannot cross plots', async t => {
    const escape = text => text.replaceAll('&','&amp;').replaceAll('"','&quot;');
    const cell = (id, parent, attrs, x, width) => '<object id="' + id + '" ' + attrs +
        '><mxCell vertex="1" parent="' + parent + '"><mxGeometry x="' + x + '" width="' + width +
        '" height="80" as="geometry"/></mxCell></object>';
    const bed = (id, x, userId) => cell(id,'garden','garden_bed="1" trellis_access_grants_json="' +
        escape(JSON.stringify([{ userId, preset: 'gardener' }])) + '"',x,100);
    const initial = xml('Initial').replace('peer&quot;,&quot;admin&quot;:true','peer&quot;,&quot;admin&quot;:false')
        .replace('</root>', cell('garden','1','garden_module="1" trellis_owner_user_id="admin" trellis_references_json="' +
            escape(JSON.stringify(globalThis.TrellisReferenceCore.newStore({}))) + '"',0,300) +
            bed('east',0,'peer') + bed('west',150,'visitor') +
            cell('board','garden','board_key="KANBAN_BOARD"',0,200) +
            cell('lane','board','lane_key="TODO"',0,150) + '</root>');
    const f = await fixture(t,6,{},initial), streams = { B: f.stream('B', f.B), C: f.stream('C', f.C) };
    const submit = (deviceId,id,base,changed) => streams[deviceId].enqueue(signRecord({
        schema: 6, shareId: 'garden', diagramId: 'diagram', deviceId, id, sessionId: 'window-'+deviceId,
        userId: deviceId === 'B' ? 'peer' : 'visitor', kind: 'save', at: 1000,
        ownerInventoryProtocol: 1, changeReviewProtocol: 1, ...diffObjects(base,changed)
    },f[deviceId].privateKey));
    const planting = (id,x) => cell(id+'-crop','garden','label="'+id+'" tiler_group="1" linkedTo="'+id+'-task" trellis_planting_bed="' +
        escape(JSON.stringify(['',id])) + '"',x,50) +
        cell(id+'-task','lane','kanban_card="1" linkedTo="'+id+'-crop" scheduler_rule_id="water"',0,100);
    const [east,west] = await Promise.all([submit('B','east',initial,initial.replace('</root>',planting('east',10)+'</root>')),
        submit('C','west',initial,initial.replace('</root>',planting('west',160)+'</root>'))]);
    assert.deepEqual(await f.coordinator.processPeers(),[]);
    for (const [id,receipt] of [['B',east],['C',west]]) {
        const outcome = await streams[id].outcome(receipt);
        assert.equal(outcome?.status,'accepted',JSON.stringify(outcome));
    }
    const saved = (await f.coordinator.read()).xml;
    const other = saved.replace('label="west"','label="unauthorized"');
    assert.notEqual(saved,other);
    const denied = await submit('B','neighbor',saved,other);
    await f.coordinator.processPeers();
    assert.equal((await streams.B.outcome(denied)).status,'rejected');
    const taskChange = saved.replace('linkedTo="west-crop"', 'linkedTo="west-crop" completed="1"');
    const blocked = await submit('B','other-task',saved,taskChange);
    const completed = await submit('C','own-task',saved,taskChange);
    await f.coordinator.processPeers();
    assert.equal((await streams.B.outcome(blocked)).status,'rejected');
    assert.equal((await streams.C.outcome(completed)).status,'accepted');
    const reopened = await f.create('C',f.C).read();
    assert.equal(objects(reopened.xml).get('["","west-task"]').node.getAttribute('completed'),'1');
    assert.equal(objects(reopened.xml).get('["","west-crop"]').label,'west');
    assert.equal(objects(reopened.xml).get('["","east-crop"]').label,'east');
});

test('current permission failures and stale bases have durable distinct outcomes', async t => { // NEW
    const f = await fixture(t), visitor = f.stream('C', f.C), submission = await visitor.enqueue(f.proposal('unauthorized', 'Denied', 'visitor', f.C, 'C')); // NEW
    await f.coordinator.processPeers(); assert.equal((await visitor.outcome(submission)).status, 'rejected'); // NEW
    await f.coordinator.append({ userId: 'admin', sessionId: 'local' }, 'save', { id: 'local', ...diffObjects(xml('Initial'), xml('New base')) }); // NEW
    const stream = f.stream('B', f.B), stale = await stream.enqueue(f.proposal('stale', 'Old draft')); // NEW
    await f.coordinator.processPeers(); assert.equal((await stream.outcome(stale)).status, 'conflict'); // NEW
    assert.equal(objects((await f.coordinator.read()).xml).get(key).label, 'New base'); // NEW
}); // NEW
test('device signatures cannot impersonate another approved user', async t => { // NEW
    const f = await fixture(t), stream = f.stream('B', f.B); const submission = await stream.enqueue(f.proposal('forged-user', 'No', 'admin')); // NEW
    assert.deepEqual(await f.coordinator.processPeers(), []); assert.equal((await stream.outcome(submission)).status, 'rejected'); assert.equal((await f.coordinator.read()).sequence, 0); // NEW
}); // NEW
test('temporary editing holds and missing definitions preserve the same pending peer slot for retry', async t => { // NEW
    let unavailable = true, busy = true; // NEW
    const references = { run: operation => operation(), hydrate: async () => ({ unavailable: unavailable ? { a: 'Missing' } : {}, snapshots: {} }) }; // NEW
    const f = await fixture(t, 6, { references, validateRemote: async () => { if (busy) throw Object.assign(new Error('Still editing'), { code: 'EDITING_BUSY' }); } }); // NEW
    const stream = f.stream('B', f.B), submission = await stream.enqueue(f.proposal('pending', 'Retried')); // NEW
    assert.equal((await f.coordinator.processPeers())[0].code, 'PEER_DEPENDENCY_PENDING'); assert.equal(await stream.outcome(submission), null); // NEW
    unavailable = false; assert.equal((await f.coordinator.processPeers())[0].code, 'EDITING_BUSY'); assert.equal(await stream.outcome(submission), null); // NEW
    busy = false; assert.deepEqual(await f.coordinator.processPeers(), []); assert.equal((await stream.outcome(submission)).status, 'accepted'); // NEW
    assert.equal((await f.coordinator.read()).sequence, 1); // NEW
}); // NEW
test('explicit archive pages are bounded and report unavailable records without journal enumeration', async t => { // NEW
    const f = await fixture(t); // NEW
    await f.coordinator.append({ userId: 'admin', sessionId: 'local' }, 'save', { id: 'first', ...diffObjects(xml('Initial'), xml('First')) }); // NEW
    await f.coordinator.append({ userId: 'admin', sessionId: 'local' }, 'save', { id: 'second', ...diffObjects(xml('First'), xml('Second')) }); // NEW
    await f.coordinator.checkpoint(); const first = await f.coordinator.archivePage({ limit: 1 }); assert.equal(first.records[0].id, 'second'); assert.equal(first.next, 1); // NEW
    assert.equal((await f.coordinator.archivePage({ before: first.next, limit: 1 })).records[0].id, 'first'); // NEW
    await assert.rejects(f.coordinator.archivePage({ limit: 101 }), /page size/); await assert.rejects(f.coordinator.archivePage({ before: 3 }), /position/); // NEW
    await fs.unlink(path.join(f.root, '.trellis/collaboration-v6/epochs/initial-A/000000000001.json')); // CHANGE
    assert.equal((await f.coordinator.archivePage({ before: 1 })).unavailable, 1); assert.equal((await f.coordinator.read()).sequence, 2); // NEW
}); // NEW
test('verified planned handoff publishes a usable successor epoch and preserves old receipts across restart', async t => { // NEW
    const f = await fixture(t), capabilities = { peerProposals: true, handoff: true, takeover: true }, oldCanvas = structuredClone(f.canvas), newCanvas = structuredClone(f.canvas); // NEW
    const old = f.create('A', f.A, { canvas: oldCanvas, capabilities }), successor = f.create('B', f.B, { canvas: newCanvas, capabilities }); // NEW
    const delta = diffObjects(xml('Initial'), xml('Before handoff')); await old.append({ userId: 'admin', sessionId: 'old' }, 'save', { id: 'original', ...delta }); await old.checkpoint(); // NEW
    const state = await old.read(), readiness = await successor.readyForCoordinator(), rank = coordinatorCandidates(oldCanvas, state.xml).find(item => item.deviceId === 'B').rank; // NEW
    const transition = signRecord({ version: 1, kind: 'coordinator-transition', shareId: 'garden', diagramId: 'diagram', parent: readiness.payload.parent, checkpointId: readiness.payload.checkpointId, successorDeviceId: 'B', successorPublicKey: f.B.publicKey, rank, mode: 'planned', authorDeviceId: 'A', readiness, projectAuthority: await old.coordinationEvidence() }, f.A.privateKey); // NEW
    const adopted = await successor.adoptCoordinator(transition); assert.match(adopted.epoch, /^epoch-/); assert.equal(adopted.sequence, state.sequence); // NEW
    await old.adoptCoordinator(transition); assert.equal((await old.receipt('original')).proposal.payload.id, 'original'); // NEW
    await successor.append({ userId: 'peer', sessionId: 'new' }, 'save', { id: 'after', ...diffObjects(xml('Before handoff'), xml('After handoff')) }); // NEW
    const restarted = f.create('B', f.B, { canvas: structuredClone(f.canvas), capabilities }); assert.equal(objects((await restarted.read()).xml).get(key).label, 'After handoff'); // NEW
    assert.equal((await restarted.receipt('original')).sequence, 1); assert.equal((await restarted.receipt('after')).sequence, 2); // NEW
    const page = await restarted.archivePage(); assert.deepEqual(page.records.map(record => record.id), ['after']); assert.equal(page.next, null); assert.equal(page.unavailable, undefined); assert.equal(page.periods.length, 2); // NEW: the successor's sequence floor is a period boundary, not a missing archive record.
    const previous = await restarted.archivePage({ epoch: state.epoch }); assert.deepEqual(previous.records.map(record => record.id), ['original']); assert.equal(previous.next, null); // NEW
}); // NEW
test('handoff retains rejection-only cursor floors through bounded historical resolution and restart', async t => { // CHANGE
    const f = await controllers(t), stream = f.stream('C', f.C), submission = await stream.enqueue(f.proposal('denied', 'No', 'visitor', f.C, 'C')), available = new Set(['A', 'B']); // CHANGE
    await f.coordinator.processPeers(); // NEW
    for (let round = 0; round < 3; round++) for (const [from, to, target] of [[f.a, f.b, 'B'], [f.b, f.a, 'A']]) { // NEW
        await from.controller.requestHandoff(available, target); await to.controller.tick(available); await from.controller.tick(available); await to.controller.tick(available); await from.controller.tick(available); // NEW
    } // NEW
    await fs.unlink(path.join(f.root, '.trellis/collaboration-v6/submissions/streams/C/000000000001.json')); // CHANGE: historical outcome resolution cannot rely on the original peer slot.
    const capabilities = { peerProposals: true, handoff: true, takeover: true }, canvas = structuredClone(f.a.canvas), transferred = f.create('C', f.C, { canvas, capabilities }), options = { id: submission.proposal.payload.id }; // NEW
    await assert.rejects(transferred.submissionPage(options), { code: 'PROOF_PENDING' }); // NEW: four verified ancestry frames form one bounded step.
    assert.equal((await transferred.submissionPage(options)).entries[0].outcome.status, 'rejected'); // NEW
    const sequence = (await transferred.read()).sequence, restarted = f.create('C', f.C, { canvas: structuredClone(canvas), capabilities }); // NEW
    assert.equal((await restarted.submissionPage(options)).entries[0].outcome.status, 'rejected'); assert.equal((await restarted.read()).sequence, sequence); // NEW
}); // CHANGE
test('a successor resumes signed handoff intent after its head write is interrupted', async t => { // NEW
    const f = await fixture(t), capabilities = { peerProposals: true, handoff: true, takeover: true }, oldCanvas = structuredClone(f.canvas), newCanvas = structuredClone(f.canvas); // NEW
    const old = f.create('A', f.A, { canvas: oldCanvas, capabilities }); await old.checkpoint(); let fail = true; // NEW
    const successor = f.create('B', f.B, { canvas: newCanvas, capabilities, writeAtomic: async (filename, text, options) => { if (fail && filename.includes(path.sep + 'heads' + path.sep) && path.basename(filename) === 'B.json') { fail = false; throw Error('Successor interrupted'); } return f.writeAtomic(filename, text, options); } }); // CHANGE: interrupt the successor's epoch-scoped head.
    const readiness = await successor.readyForCoordinator(), transition = signRecord({ version: 1, kind: 'coordinator-transition', shareId: 'garden', diagramId: 'diagram', parent: readiness.payload.parent, checkpointId: readiness.payload.checkpointId, successorDeviceId: 'B', successorPublicKey: f.B.publicKey, rank: 4, mode: 'planned', authorDeviceId: 'A', readiness, projectAuthority: await old.coordinationEvidence() }, f.A.privateKey); // NEW
    await assert.rejects(successor.adoptCoordinator(transition), /Successor interrupted/); // NEW
    const restarted = f.create('B', f.B, { canvas: structuredClone(f.canvas), capabilities }); assert.match((await restarted.read()).epoch, /^epoch-/); // NEW
    await restarted.append({ userId: 'peer', sessionId: 'new' }, 'save', { id: 'recovered-handoff', ...diffObjects(xml('Initial'), xml('Recovered')) }); // NEW
    assert.equal(objects((await restarted.read()).xml).get(key).label, 'Recovered'); // NEW
}); // NEW
async function controllers(t) { // NEW
    const f = await fixture(t), capabilities = { peerProposals: true, handoff: true, takeover: true }; let time = 0; // NEW
    const make = (deviceId, keys) => { // NEW
        const canvas = { ...structuredClone(f.canvas), diagramPath: path.join(f.root, 'views', deviceId + '.drawio'), filename: 'Garden.drawio' }, store = createCollaborationStore({ canvas, deviceId, keys, profile: path.join(f.root, 'private', deviceId), writeAtomic: f.writeAtomic, writeImmutable: f.writeImmutable, capabilities }); // CHANGE: mutable projections belong to each isolated device.
        const controller = createCoordinatorController({ canvas, deviceId, keys, store, writeAtomic: f.writeAtomic, writeImmutable: f.writeImmutable, capabilities, monotonic: () => time }); // NEW
        return { canvas, store, controller }; // NEW
    }; // NEW
    return { ...f, a: make('A', f.A), b: make('B', f.B), time(value) { time = value; } }; // NEW
} // NEW
test('fresh signed challenges establish health; a normal handoff fences acceptance and converges devices', async t => { // NEW
    const f = await controllers(t), available = new Set(['A', 'B']); // NEW
    assert.equal((await f.b.controller.tick(available)).available, false); await f.a.controller.tick(available); assert.equal((await f.b.controller.tick(available)).available, true); // NEW
    await f.a.controller.requestHandoff(available, 'B'); await f.b.controller.tick(available); await f.a.controller.tick(available); // NEW
    await assert.rejects(f.a.store.action(9, 'admin', { kind: 'save', proposalId: 'fenced', baseXml: xml('Initial'), xml: xml('Forbidden after handoff') }), { code: 'COORDINATOR_HANDOFF_PENDING' }); // NEW
    await f.b.controller.tick(available); await f.a.controller.tick(available); // NEW
    assert.equal(f.a.canvas.coordinatorDeviceId, 'B'); assert.equal(f.b.canvas.coordinatorDeviceId, 'B'); assert.equal((await f.b.store.snapshot()).epoch, (await f.a.store.snapshot()).epoch); // NEW
}); // NEW
test('automatic takeover uses fresh local silence rather than stale signed responses or wall-clock time', async t => { // NEW
    const f = await controllers(t), available = new Set(['B']); await f.b.controller.tick(available); // NEW
    f.time(59999); await f.b.controller.tick(available); assert.equal(f.b.canvas.coordinatorDeviceId, 'A'); // NEW
    f.time(60000); assert.equal((await f.b.controller.tick(available)).available, true); assert.equal(f.b.canvas.coordinatorDeviceId, 'B'); // NEW
    await f.a.controller.tick(available); assert.equal(f.a.canvas.coordinatorDeviceId, 'B'); // NEW
}); // NEW
test('re-reading one signed response cannot postpone the sixty-second takeover deadline', async t => { // NEW
    const f = await controllers(t), available = new Set(['A', 'B']); // NEW
    await f.b.controller.tick(available); await f.a.controller.tick(available); await f.b.controller.tick(available); // NEW
    f.time(4900); await f.b.controller.tick(available); // NEW
    f.time(60000); await f.b.controller.tick(new Set(['B'])); assert.equal(f.b.canvas.coordinatorDeviceId, 'B'); // NEW
}); // NEW
test('the independent heartbeat lane completes an authenticated handoff without domain polling', async t => { // NEW
    const f = await controllers(t), available = new Set(['A', 'B']); // NEW
    await f.a.controller.requestHandoff(available, 'B'); // NEW
    const filename = path.join(f.root, '.trellis/collaboration-v6/coordination/offers/A.json'), offer = JSON.parse(await fs.readFile(filename, 'utf8')); // NEW
    await f.writeAtomic(filename, JSON.stringify({ ...offer, signature: 'forged' })); await f.b.controller.advanceHandoff(available); assert.equal(f.b.canvas.coordinatorDeviceId, 'A'); // NEW
    await f.writeAtomic(filename, JSON.stringify(offer)); // NEW
    await f.b.controller.advanceHandoff(available); await f.a.controller.advanceHandoff(available); await f.b.controller.advanceHandoff(available); await f.a.controller.advanceHandoff(available); // NEW
    assert.equal(f.a.canvas.coordinatorDeviceId, 'B'); assert.equal(f.b.canvas.coordinatorDeviceId, 'B'); // NEW
    await f.b.controller.requestHandoff(available, 'A'); await f.a.controller.advanceHandoff(available); await f.b.controller.advanceHandoff(available); await f.a.controller.advanceHandoff(available); await f.b.controller.advanceHandoff(available); // NEW
    assert.equal(f.a.canvas.coordinatorDeviceId, 'A'); t.mock.method(f.b.store, 'snapshot', () => { throw new Error('A stale offer must not read current evidence.'); }); await f.b.controller.advanceHandoff(available); // NEW
}); // NEW
test('planned A to B to A handoffs retain each epoch and restart the returning coordinator', async t => { // NEW
    const f = await controllers(t), available = new Set(['A', 'B']); // NEW
    for (const [from, to, target] of [[f.a, f.b, 'B'], [f.b, f.a, 'A']]) { // NEW
        await from.controller.requestHandoff(available, target); await to.controller.tick(available); await from.controller.tick(available); await to.controller.tick(available); await from.controller.tick(available); // NEW
        assert.equal(from.canvas.coordinatorDeviceId, target); assert.equal(to.canvas.coordinatorDeviceId, target); // NEW
    } // NEW
    const restarted = f.create('A', f.A, { canvas: structuredClone(f.canvas), capabilities: { peerProposals: true, handoff: true, takeover: true } }); // NEW
    assert.equal((await restarted.read()).epoch, (await f.a.store.snapshot()).epoch); // NEW
    await restarted.append({ userId: 'admin', sessionId: 'returned' }, 'save', { id: 'returned-save', ...diffObjects(xml('Initial'), xml('Returned')) }); // NEW
    assert.equal(objects((await restarted.read()).xml).get(key).label, 'Returned'); // NEW
}); // NEW
test('a returning local successor publishes its first head after reconciling a newer predecessor', async t => { // NEW
    const f = await fixture(t), capabilities = { peerProposals: true, handoff: true, takeover: true }, originalCanvas = structuredClone(f.canvas), successorCanvas = structuredClone(f.canvas); // NEW
    const original = f.create('A', f.A, { canvas: originalCanvas, capabilities }), successor = f.create('B', f.B, { canvas: successorCanvas, capabilities }); // NEW
    const ready = await successor.readyForCoordinator(), first = signRecord({ version: 1, kind: 'coordinator-transition', shareId: 'garden', diagramId: 'diagram', parent: ready.payload.parent, checkpointId: ready.payload.checkpointId, successorDeviceId: 'B', successorPublicKey: f.B.publicKey, rank: coordinatorCandidates(originalCanvas, (await original.read()).xml).find(item => item.deviceId === 'B').rank, mode: 'takeover', authorDeviceId: 'B', readiness: ready, projectAuthority: await original.coordinationEvidence() }, f.B.privateKey); // NEW
    await successor.adoptCoordinator(first); await successor.append({ userId: 'peer', sessionId: 'successor' }, 'save', { id: 'successor-content', ...diffObjects(xml('Initial'), xml('Successor')) }); await successor.checkpoint(); // NEW
    await original.append({ userId: 'admin', sessionId: 'offline' }, 'save', { id: 'offline-content', ...diffObjects(xml('Initial'), xml('Offline original')) }); // NEW
    const returning = f.create('A', f.A, { canvas: structuredClone(successorCanvas), profile: path.join(f.root, 'private', 'A-readiness'), capabilities }), returnReady = await returning.readyForCoordinator(); // NEW
    const transition = signRecord({ version: 1, kind: 'coordinator-transition', shareId: 'garden', diagramId: 'diagram', parent: returnReady.payload.parent, checkpointId: returnReady.payload.checkpointId, successorDeviceId: 'A', successorPublicKey: f.A.publicKey, rank: coordinatorCandidates(successorCanvas, (await successor.read()).xml).find(item => item.deviceId === 'A').rank, mode: 'planned', authorDeviceId: 'B', readiness: returnReady, projectAuthority: await successor.coordinationEvidence() }, f.B.privateKey); // NEW
    await successor.beginCoordinatorHandoff(transition); const adopted = await original.reconcileCoordinator(transition); assert.equal(adopted.adopted, true); // NEW
    const current = await original.read(); assert.equal(objects(current.xml).get(key).label, 'Successor'); assert.equal(originalCanvas.coordinatorDeviceId, 'A'); assert.equal((await original.receipt('successor-content')).sequence, current.sequence); // NEW
    const branches = await fs.readdir(path.join(f.root, 'private/A/divergent-branches/garden')); assert.ok(branches.length); // NEW
    const preserved = await Promise.all(branches.map(async name => JSON.parse(await fs.readFile(path.join(f.root, 'private/A/divergent-branches/garden', name), 'utf8')))); assert.ok(preserved.some(record => objects(record.payload.state.xml).get(key).label === 'Offline original')); // NEW
    const restarted = f.create('A', f.A, { canvas: structuredClone(f.canvas), capabilities }); assert.equal((await restarted.read()).epoch, current.epoch); assert.equal((await restarted.receipt('successor-content')).sequence, current.sequence); // NEW
}); // NEW
test('remote conflict crosses the real preload request adapter as structured review data and retains intent', async t => { // NEW
    const f = await fixture(t, 6, { validateRemote: async proposal => { if (proposal.kind === 'save') throw new Error('The object changed while this proposal was pending.'); } }); // NEW
    const canvas = { ...structuredClone(f.canvas), diagramPath: path.join(f.root, 'peer.drawio'), filename: 'Peer.drawio' }; // NEW
    const peer = createCollaborationStore({ canvas, deviceId: 'B', keys: f.B, profile: path.join(f.root, 'private/B'), writeAtomic: f.writeAtomic, writeImmutable: f.writeImmutable, capabilities }); // NEW
    let running = false; const timer = setInterval(() => { if (running) return; running = true; f.coordinator.processPeers().finally(() => { running = false; }).catch(() => {}); }, 10); // NEW
    try { // NEW
        const source = await fs.readFile(new URL('../src/main/electron-preload.js', import.meta.url), 'utf8'); // NEW
        const adapter = source.slice(source.indexOf('function sharingRequest('), source.indexOf('/** Fixed identity/library operations')); // NEW
        const request = vm.runInNewContext(adapter + '; sharingRequest', { requestViaIPC: (message, resolve, reject) => peer.action(7, 'peer', message.payload).then(resolve, error => reject(error.message)) }); // NEW
        const result = await request('collaborationAction', { kind: 'save', proposalId: 'remote-review', baseXml: xml('Initial'), xml: xml('Draft') }); // NEW
        assert.equal(result.code, 'CONFLICT'); assert.equal(result.submissionStatus, 'conflict'); assert.equal(result.localComplete, false); assert.ok(result.review); // NEW
        assert.equal(await fs.readFile(result.recoveryPath, 'utf8'), xml('Draft')); // NEW
        assert.equal((await peer.submissionPage({ id: 'remote-review' })).entries[0].outcome.status, 'conflict'); // NEW
    } finally { clearInterval(timer); while (running) await new Promise(resolve => setTimeout(resolve, 5)); } // NEW
}); // NEW
test('a long-offline follower traverses retained parent advertisements after A to B to A', async t => { // CHANGE
    const f = await controllers(t), available = new Set(['A', 'B']), capabilities = { peerProposals: true, handoff: true, takeover: true }; // CHANGE
    const canvas = { ...structuredClone(f.canvas), diagramPath: path.join(f.root, 'views/C.drawio') }; // CHANGE
    const store = createCollaborationStore({ canvas, deviceId: 'C', keys: f.C, profile: path.join(f.root, 'private/C'), writeAtomic: f.writeAtomic, writeImmutable: f.writeImmutable, capabilities }); // CHANGE
    const controller = createCoordinatorController({ canvas, deviceId: 'C', keys: f.C, store, writeAtomic: f.writeAtomic, writeImmutable: f.writeImmutable, capabilities }); // CHANGE
    for (const [from, to, target] of [[f.a, f.b, 'B'], [f.b, f.a, 'A']]) { await from.controller.requestHandoff(available, target); await to.controller.tick(available); await from.controller.tick(available); await to.controller.tick(available); await from.controller.tick(available); } // CHANGE
    await controller.tick(available); await controller.tick(available); assert.equal((await store.snapshot()).epoch, (await f.a.store.snapshot()).epoch); // CHANGE
    const evidence = await store.coordinationEvidence(), anchor = { shareId: 'garden', diagramId: 'diagram', genesisCoordinatorPublicKey: f.A.publicKey }; // CHANGE
    const verified = await readProjectAuthority(evidence, anchor, { repository: store.proofRepository }); assert.equal((await store.proofRepository.readRecord(verified.ancestryRef)).value.count, 2); assert.equal(verifyProjectAuthority(evidence, anchor).epoch, (await store.snapshot()).epoch); // CHANGE
    const descriptor = (await store.proofRepository.readRecord(verified.ancestryRef)).value, frame = await projectAuthorityFrameAt(store.proofRepository, verified.ancestryRef, descriptor.count - 1), original = await store.proofRepository.readRecord(frame.ref), changed = structuredClone(frame.frame); changed.transition.signature = 'forged'; // NEW
    const tipRef = await store.proofRepository.putRecord(changed, original.dependencies), root = (await createProofDirectory(store.proofRepository.own).prepare(descriptor.root, String(descriptor.count - 1), tipRef)).root, ancestryRef = await store.proofRepository.putRecord({ ...descriptor, root, tipRef }, [root, tipRef]), forged = await storeProjectAuthority(store.proofRepository, verified.record, ancestryRef); // NEW
    await assert.rejects(readProjectAuthority(forged, anchor, { repository: store.proofRepository }), /transition|authorization/); // CHANGE: a fully content-addressed forged graph still requires accepted succession signatures.
}); // CHANGE
test('reconciliation preserves original signed authors, deduplicates after restart and retains overlapping edits for review', async t => { // CHANGE
    const f = await fixture(t), capabilities = { peerProposals: true, handoff: true, takeover: true }; f.canvas.members.find(member => member.deviceId === 'C').userId = 'peer'; await publishFixtureMembership(f); await f.coordinator.checkpoint(); // CHANGE
    const make = id => { const canvas = structuredClone(f.canvas), pair = f[id]; return { canvas, store: f.create(id, pair, { canvas, capabilities }), pair }; }; // CHANGE
    const b = make('B'), c = make('C'), authority = await f.coordinator.coordinationEvidence(); // CHANGE
    for (const branch of [c, b]) { // CHANGE
        const readiness = await branch.store.readyForCoordinator(), id = branch.canvas.members.find(member => member.publicKey === branch.pair.publicKey).deviceId; // CHANGE
        await branch.store.adoptCoordinator(signRecord({ version: 1, kind: 'coordinator-transition', shareId: 'garden', diagramId: 'diagram', parent: readiness.payload.parent, checkpointId: readiness.payload.checkpointId, successorDeviceId: id, successorPublicKey: branch.pair.publicKey, rank: 4, mode: 'takeover', authorDeviceId: id, readiness, projectAuthority: authority }, branch.pair.privateKey)); // CHANGE
    } // CHANGE
    const actor = { userId: 'peer', sessionId: 'source' }; await c.store.append(actor, 'save', { id: 'branch-edit', ...diffObjects(xml('Initial'), xml('Divergent')) }); // CHANGE
    const source = async sequence => ({ decision: JSON.parse(await fs.readFile(path.join(c.store.directory, 'epochs', (await c.store.read()).epoch, String(sequence).padStart(12, '0') + '.json'), 'utf8')), authority: await c.store.coordinationEvidence() }); // CHANGE
    const first = await source(1), result = await b.store.reconcileSources([first]); assert.equal(result.accepted.length, 1, JSON.stringify(result)); assert.deepEqual(result.conflicts, []); // CHANGE
    const receipt = await b.store.receipt(result.accepted[0].id); assert.deepEqual(receipt.proposal.payload.source.decision.payload.proposal, first.decision.payload.proposal); // CHANGE
    const restarted = f.create('B', f.B, { canvas: structuredClone(f.canvas), capabilities }); assert.equal(objects((await restarted.read()).xml).get(key).label, 'Divergent'); assert.equal((await restarted.reconcileSources([first])).accepted[0].duplicate, true); // CHANGE
    const changedOriginal = signRecord({ ...first.decision.payload.proposal.payload, changes: diffObjects(xml('Initial'), xml('Changed source identity')).changes }, f.C.privateKey), changedDecision = signRecord({ ...first.decision.payload, proposal: changedOriginal }, f.C.privateKey), rejected = await restarted.reconcileSources([{ ...first, decision: changedDecision }]); assert.equal(rejected.accepted.length, 0); assert.equal(rejected.conflicts.length, 1); assert.equal(objects((await restarted.read()).xml).get(key).label, 'Divergent'); // NEW: a changed signed body cannot acquire another accepted receipt under the same source identity.
    await restarted.append({ userId: 'peer', sessionId: 'winning' }, 'save', { id: 'winner-overlap', ...diffObjects(xml('Divergent'), xml('Winning edit')) }); // CHANGE
    await c.store.append(actor, 'save', { id: 'source-overlap', ...diffObjects(xml('Divergent'), xml('Source edit')) }); // CHANGE
    const conflict = await restarted.reconcileSources([await source(2)]); assert.equal(conflict.conflicts[0].code, 'CONFLICT'); assert.equal(objects((await restarted.read()).xml).get(key).label, 'Winning edit'); // CHANGE
}); // CHANGE
test('a signed peer head advertising an unsupported contract cannot fall back to archive replay', async t => { // CHANGE
    const f = await fixture(t), stream = f.stream('B', f.B); await stream.enqueue(f.proposal('unsupported-head', 'No')); // CHANGE
    const filename = path.join(f.root, '.trellis/collaboration-v6/submissions/heads/B.json'), head = JSON.parse(await fs.readFile(filename, 'utf8')); // CHANGE
    head.payload.compatibility.features = ['peerProposals']; await fs.writeFile(filename, JSON.stringify(signRecord(head.payload, f.B.privateKey))); // CHANGE
    assert.match((await f.coordinator.processPeers())[0].reason, /Unsupported participant/); assert.equal((await f.coordinator.read()).sequence, 0); // CHANGE
}); // CHANGE
test('a late higher-priority sibling replaces a divergent coordinator only through preserved reconciliation', async t => { // CHANGE
    const f = await fixture(t), capabilities = { peerProposals: true, handoff: true, takeover: true }; f.canvas.members.find(member => member.deviceId === 'C').userId = 'peer'; await publishFixtureMembership(f); await f.coordinator.checkpoint(); // CHANGE
    const create = id => { const canvas = structuredClone(f.canvas); return { canvas, store: f.create(id, f[id], { canvas, capabilities }) }; }; // CHANGE
    const b = create('B'), c = create('C'), authority = await f.coordinator.coordinationEvidence(); let winning; // CHANGE
    for (const [id, branch] of [['C', c], ['B', b]]) { const readiness = await branch.store.readyForCoordinator(), record = signRecord({ version: 1, kind: 'coordinator-transition', shareId: 'garden', diagramId: 'diagram', parent: readiness.payload.parent, checkpointId: readiness.payload.checkpointId, successorDeviceId: id, successorPublicKey: f[id].publicKey, rank: 4, mode: 'takeover', authorDeviceId: id, readiness, projectAuthority: authority }, f[id].privateKey); await branch.store.adoptCoordinator(record); if (id === 'B') winning = record; } // CHANGE
    await c.store.append({ userId: 'peer', sessionId: 'divergent' }, 'save', { id: 'preserved-loser', ...diffObjects(xml('Initial'), xml('Losing branch')) }); // CHANGE
    const oldEpoch = (await c.store.read()).epoch, winningEpoch = (await b.store.read()).epoch; // CHANGE
    const head = JSON.parse(await fs.readFile(path.join(b.store.directory, 'heads', winningEpoch, 'B.json'), 'utf8')); // CHANGE
    const checkpoint = path.join(b.store.directory, 'checkpoints', head.payload.checkpointId + '.json'); // CHANGE
    await fs.rename(checkpoint, checkpoint + '.withheld'); // CHANGE
    await assert.rejects(c.store.reconcileCoordinator(winning), { code: 'ENOENT' }); // CHANGE: the advertisement arrives before the successor checkpoint.
    assert.equal((await c.store.read()).epoch, oldEpoch); // CHANGE
    assert.equal((await f.create('C', f.C, { canvas: structuredClone(f.canvas), capabilities }).read()).epoch, oldEpoch); // CHANGE: an incomplete successor never changes the private restart position.
    await fs.rename(checkpoint + '.withheld', checkpoint); // CHANGE
    const selected = await c.store.reconcileCoordinator(winning); assert.equal(selected.adopted, true); assert.equal((await c.store.read()).epoch, winningEpoch); // CHANGE
    const branch = JSON.parse(await fs.readFile(path.join(f.root, 'private/C/divergent-branches/garden', selected.branchId + '.json'), 'utf8')); assert.equal(objects(branch.payload.state.xml).get(key).label, 'Losing branch'); assert.equal(branch.payload.state.epoch, oldEpoch); // CHANGE
    const ancestry = (await b.store.proofRepository.readRecord(branch.payload.authority.ref)).value.ancestryRef, descriptor = (await b.store.proofRepository.readRecord(ancestry)).value, retainedTransition = (await projectAuthorityFrameAt(b.store.proofRepository, ancestry, descriptor.count - 1)).frame.transition; // NEW
    const recovered = await b.store.processReconciliation(retainedTransition); assert.equal(recovered.accepted.length, 1); assert.equal(objects((await b.store.read()).xml).get(key).label, 'Losing branch'); // CHANGE
    assert.deepEqual(await b.store.processReconciliation(retainedTransition), { accepted: [], conflicts: [] }); // CHANGE: the durable branch cursor prevents replaying the lifetime archive on each poll.
    const restarted = f.create('C', f.C, { canvas: structuredClone(f.canvas), capabilities }); assert.equal((await restarted.read()).epoch, (await b.store.read()).epoch); // CHANGE
    const position = path.join(f.root, 'private/C/accepted-positions/garden/C.json'); // CHANGE
    await fs.writeFile(position, JSON.stringify(signRecord({ ...JSON.parse(await fs.readFile(position, 'utf8')).payload, epoch: oldEpoch }, f.C.privateKey))); // CHANGE
    await assert.rejects(f.create('C', f.C, { canvas: structuredClone(f.canvas), capabilities }).read(), /private accepted position/); // CHANGE
}); // CHANGE

test('reconciliation follows losing descendants in order and resumes after missing successor data', async t => { // CHANGE
    const f = await fixture(t), capabilities = { peerProposals: true, handoff: true, takeover: true }; // CHANGE
    f.canvas.members.find(member => member.deviceId === 'C').userId = 'peer'; await publishFixtureMembership(f); await f.coordinator.checkpoint(); // CHANGE
    const branches = Object.fromEntries(['B', 'C'].map(id => { const canvas = structuredClone(f.canvas); return [id, { canvas, store: f.create(id, f[id], { canvas, capabilities }) }]; })); // CHANGE
    const authority = await f.coordinator.coordinationEvidence(); let losing; // CHANGE
    for (const id of ['C', 'B']) { // CHANGE
        const branch = branches[id], readiness = await branch.store.readyForCoordinator(), record = signRecord({ version: 1, kind: 'coordinator-transition', shareId: 'garden', diagramId: 'diagram', parent: readiness.payload.parent, checkpointId: readiness.payload.checkpointId, successorDeviceId: id, successorPublicKey: f[id].publicKey, rank: 4, mode: 'takeover', authorDeviceId: id, readiness, projectAuthority: authority }, f[id].privateKey); // CHANGE
        await branch.store.adoptCoordinator(record); if (id === 'C') losing = record; // CHANGE
    } // CHANGE
    const c = branches.C.store; // CHANGE
    await c.append({ userId: 'peer', sessionId: 'loser' }, 'save', { id: 'ancestor-edit', ...diffObjects(xml('Initial'), xml('Ancestor')) }); // CHANGE
    const parentEpoch = (await c.read()).epoch; await c.checkpoint(); // CHANGE
    const aCanvas = structuredClone(f.canvas), a = f.create('A', f.A, { canvas: aCanvas, capabilities }); await a.adoptCoordinator(losing); // CHANGE
    const readiness = await a.readyForCoordinator(), child = signRecord({ version: 1, kind: 'coordinator-transition', shareId: 'garden', diagramId: 'diagram', parent: readiness.payload.parent, checkpointId: readiness.payload.checkpointId, successorDeviceId: 'A', successorPublicKey: f.A.publicKey, rank: 4, mode: 'planned', authorDeviceId: 'C', readiness, projectAuthority: await c.coordinationEvidence() }, f.C.privateKey); // CHANGE
    await c.beginCoordinatorHandoff(child); await a.adoptCoordinator(child); // CHANGE
    await f.writeImmutable(path.join(a.directory, 'coordination', 'children', parentEpoch, 'C.json'), child); // CHANGE
    await a.append({ userId: 'admin', sessionId: 'descendant' }, 'save', { id: 'descendant-edit', ...diffObjects(xml('Ancestor'), xml('Descendant')) }); // CHANGE
    const childEpoch = (await a.read()).epoch, childHead = JSON.parse(await fs.readFile(path.join(a.directory, 'heads', childEpoch, 'A.json'), 'utf8')), checkpoint = path.join(a.directory, 'checkpoints', childHead.payload.checkpointId + '.json'); // CHANGE
    await fs.rename(checkpoint, checkpoint + '.withheld'); // CHANGE
    await assert.rejects(branches.B.store.processReconciliation(child), { code: 'ENOENT' }); // CHANGE
    assert.equal(objects((await branches.B.store.read()).xml).get(key).label, 'Ancestor'); // CHANGE
    await fs.rename(checkpoint + '.withheld', checkpoint); // CHANGE
    const result = await branches.B.store.processReconciliation(child); assert.equal(result.accepted.length, 1); // CHANGE
    assert.equal(objects((await branches.B.store.read()).xml).get(key).label, 'Descendant'); // CHANGE
    const restarted = f.create('B', f.B, { canvas: structuredClone(branches.B.canvas), capabilities }); // CHANGE
    assert.deepEqual(await restarted.processReconciliation(child), { accepted: [], conflicts: [] }); // CHANGE
}); // CHANGE

test('signed reconciliation pages authenticate the whole chain, bound work, and retry a crash after acceptance', async t => { // CHANGE
    const { reconcileDecisionPages } = await import('../src/main/trellis-reconciliation.js'), { digest, canonical } = await import('../src/main/trellis-share-protocol.js'), f = await fixture(t); // CHANGE
    const start = { sequence: 0, hash: '0'.repeat(64) }, decisions = new Map(); let hash = start.hash; // CHANGE
    for (let sequence = 1; sequence <= 40; sequence++) { const record = signRecord({ sequence, previous: hash }, f.A.privateKey); decisions.set(sequence, record); hash = digest(canonical(record)); } // CHANGE
    const file = path.join(f.root, 'page-progress.json'), applied = new Set(); let crash = true, reads = 0; // CHANGE
    const input = { file, keys: f.B, writeAtomic: f.writeAtomic, scope: { shareId: 'garden', epoch: 'losing' }, start, end: { sequence: 40, hash }, readDecision: async sequence => { reads++; const value = decisions.get(sequence); if (!value) throw Object.assign(new Error('Missing decision'), { code: 'ENOENT' }); return value; }, apply: async decision => { applied.add(decision.payload.sequence); if (crash && decision.payload.sequence === 3) { crash = false; throw Object.assign(new Error('Receipt already durable'), { code: 'EIO' }); } } }; // CHANGE
    decisions.delete(23); await assert.rejects(reconcileDecisionPages({ ...input, budget: { remaining: 32 } }), { code: 'ENOENT' }); assert.equal(applied.size, 0); // CHANGE
    const previous = decisions.get(22), restored = signRecord({ sequence: 23, previous: digest(canonical(previous)) }, f.A.privateKey); decisions.set(23, restored); // CHANGE
    let complete = false; // CHANGE
    for (let pass = 0; pass < 10 && !complete; pass++) { // CHANGE
        reads = 0; // CHANGE
        try { complete = await reconcileDecisionPages({ ...input, budget: { remaining: 32 } }); } catch (error) { assert.equal(error.code, 'EIO'); } // CHANGE
        assert.ok(reads <= 32); // CHANGE
    } // CHANGE
    assert.equal(complete, true); assert.equal(applied.size, 40); reads = 0; // CHANGE
    assert.equal(await reconcileDecisionPages({ ...input, budget: { remaining: 32 } }), true); assert.equal(reads, 0); // CHANGE
    const forged = signRecord({ sequence: 5, previous: 'f'.repeat(64) }, f.A.privateKey); decisions.set(5, forged); // CHANGE
    await assert.rejects(reconcileDecisionPages({ ...input, file: file + '.forged', budget: { remaining: 100 } }), /chain|extend/); // CHANGE
}); // CHANGE

test('durable peer publication announces exact slots and acceptance evidence without archive scans', async t => { // CHANGE
    const announcements = [], f = await fixture(t, 6, { onPublish: async files => { for (const filename of files) { assert.ok((await fs.stat(filename)).isFile()); announcements.push(filename); } } }); // CHANGE
    const published = [], stream = f.stream('B', f.B, { onPublish: async files => { published.push(...files); for (const filename of files) assert.ok((await fs.stat(filename)).isFile()); } }); // CHANGE
    await stream.enqueue(f.proposal('announce-save', 'Announced')); // CHANGE
    assert.equal(published.length, 2); assert.ok(published.every(filename => filename.endsWith('.json'))); // CHANGE
    await f.coordinator.processPeers(); assert.ok(announcements.some(filename => filename.includes(path.join('.trellis', 'proofs')))); assert.ok(announcements.some(filename => filename.includes('heads'))); // CHANGE
    assert.ok(announcements.every(filename => filename.endsWith('.json'))); // CHANGE
}); // CHANGE

test('a signed wrong-user slot is rejected durably without blocking a later authorized save', async t => { // CHANGE
    const f = await fixture(t), stream = f.stream('B', f.B), wrong = await stream.enqueue(f.proposal('wrong-user', 'Denied', '')); // CHANGE
    const valid = await stream.enqueue(f.proposal('correct-user', 'Accepted')); await f.coordinator.processPeers(); // CHANGE
    assert.equal((await stream.outcome(wrong)).status, 'rejected'); assert.equal((await stream.outcome(valid)).status, 'accepted'); // CHANGE
    assert.equal(objects((await f.coordinator.read()).xml).get(key).label, 'Accepted'); // CHANGE
    await f.create('A', f.A).processPeers(); assert.equal((await stream.outcome(wrong)).status, 'rejected'); // CHANGE
}); // CHANGE
test('pre-login release never occupies a peer publication slot', async t => { // CHANGE
    const f = await fixture(t), follower = createCollaborationStore({ canvas: f.canvas, deviceId: 'B', keys: f.B, profile: path.join(f.root, 'private/B'), writeAtomic: f.writeAtomic, writeImmutable: f.writeImmutable, capabilities }); // CHANGE
    follower.sessionFor('window', ''); follower.forget('window'); await follower.snapshot(); // CHANGE: document replacement closes a pre-login native context. // CHANGE
    await assert.rejects(fs.stat(path.join(f.root, '.trellis/collaboration-v6/submissions/heads/B.json')), { code: 'ENOENT' }); // CHANGE
}); // CHANGE

test('an unconfirmed challenge retains its nonce throughout the response window', async t => { // CHANGE
    const f = await controllers(t), available = new Set(['A', 'B']); await f.b.controller.tick(available); // CHANGE
    f.time(6000); await f.b.controller.tick(available); await f.a.controller.tick(available); f.time(9000); // CHANGE
    assert.equal((await f.b.controller.tick(available)).available, true); // CHANGE
}); // CHANGE

/** Definitive private capacity failure crosses the same signed stream as successor-owned work. */ // CHANGE
for (const code of ['EXCHANGE_WANTED_CAPACITY', 'OWNER_WORKSPACE_REJECTED', 'EXCHANGE_COMMAND_REJECTED']) test('remote private rejection is durable while storage failure retains the original proposal: ' + code, { timeout: 10000 }, async t => { // CHANGE
    let attempts = 0; const f = await fixture(t, 6, { prepareWorkspaceEffects: async (_previous, _changed, proposal) => { // CHANGE
        if (proposal.kind !== 'workspace-command') return undefined; attempts++; // CHANGE
        throw Object.assign(new Error(attempts === 1 ? 'Interrupted dependency publication' : 'Private capacity details'), { code: attempts === 1 ? 'ENOSPC' : code }); // CHANGE
    } }, xml('Initial').replace('&quot;id&quot;:&quot;peer&quot;', '&quot;id&quot;:&quot;peer&quot;,&quot;portableIdentityId&quot;:&quot;bob&quot;')); // CHANGE: use a previously bound owner without weakening membership authorization.
    const follower = f.create('B', f.B), actor = { userId: 'peer', sessionId: 'owner' }; // CHANGE
    const envelope = signRecord({ kind: 'private-community-message', channelId: 'workspace-intent-garden', sender: { payload: { deviceId: 'B', publicKey: f.B.publicKey } } }, f.B.privateKey); // CHANGE
    const fields = { id: 'wanted-over-cap', workspace: { scope: { projectId: 'diagram', ownerIdentityId: 'bob' }, intentHash: 'a'.repeat(64), envelope } }; // CHANGE
    const expected = code === 'EXCHANGE_WANTED_CAPACITY' ? code : 'PEER_REJECTED'; // CHANGE
    const error = follower.append(actor, 'workspace-command', fields).then(() => assert.fail('Over-cap request accepted'), error => error); // CHANGE
    const peer = f.stream('B', f.B); // CHANGE
    while (!(await peer.page()).entries.length) await new Promise(resolve => setTimeout(resolve, 5)); // CHANGE
    assert.equal((await f.coordinator.processPeers())[0].code, 'ENOSPC'); assert.equal((await peer.page()).entries[0].outcome, null); // CHANGE
    assert.deepEqual(await f.coordinator.processPeers(), []); assert.equal((await error).code, expected); // CHANGE
    const outcome = (await peer.page()).entries[0].outcome; assert.equal(outcome.status, 'rejected'); assert.doesNotMatch(outcome.reason, /Private capacity details/); // CHANGE
    const restarted = f.create('B', f.B); await assert.rejects(restarted.append({ ...actor, sessionId: 'reopened' }, 'workspace-command', fields), { code: expected }); // CHANGE
    await assert.rejects(restarted.append(actor, 'workspace-command', { ...fields, workspace: { ...fields.workspace, intentHash: 'b'.repeat(64) } }), /reused/); // CHANGE
    assert.equal(attempts, 2); assert.equal((await f.coordinator.read()).sequence, 0); // CHANGE: rejected private proposals cannot advance the accepted canvas.
}); // CHANGE

test('one garden retains its schedule and permissions through offline saves and an interrupted handoff', async t => {
    const { loadSchedulerHooks, makePlant, makeCity } = await import('./helpers/garden-scheduler-harness.cjs');
    const hooks = loadSchedulerHooks(), core = hooks.sharedCore;
    const plant = makePlant(hooks, { gdd_to_maturity: 30, days_germ: 0 });
    const method = core.resolveMethodBehavior({ methodId: 'direct_sow.field', methodCategoryId: 'direct_sow' });
    const [row] = hooks.computeScheduleResult(new core.ScheduleInputs({
        plant, city: makeCity(hooks, 20), ...method, policy: core.PolicyFlags.fromResolvedBehavior(plant, method),
        startISO: '2024-02-28', seasonStartYear: 2024, seasonEndISO: '2024-12-31',
        dailyRatesMap: { 2: 10, 3: 10 }, harvestWindowDays: 7,
        bedProfile: { sunExposure: 'unknown', windExposure: 'unknown' }
    })).rows;
    // Three daily increments of ten include February 29. The seven harvest days end March 7.
    assert.deepEqual([row.sow, row.harvStart, row.harvEnd], ['2024-02-28', '2024-03-01', '2024-03-08']);
    const initial = xml('East bed').replace('</root>',
        '<object id="crop" label="Peas" trellis_owner_user_id="visitor" tiler_group="1">' +
        '<mxCell vertex="1" parent="1"><mxGeometry width="180" height="90" as="geometry"/></mxCell></object></root>');
    const f = await fixture(t, 6, {}, initial);
    const scheduled = initial.replace('label="Peas"',
        `label="Peas" sow_date="${row.sow}" harvest_start="${row.harvStart}" harvest_end="${row.harvEnd}"`);
    const actor = { userId: 'admin', sessionId: 'local' };
    const peers = { peerProposals: true, handoff: true, takeover: true };
    const owner = f.create('A', f.A, { capabilities: peers, canvas: structuredClone(f.canvas) });
    const stream = f.stream('C', f.C);
    const queue = (id, base, next) => stream.enqueue(signRecord({
        schema: 6, shareId: 'garden', diagramId: 'diagram', deviceId: 'C', userId: 'visitor',
        sessionId: 'field', kind: 'save', id, at: 1000, ownerInventoryProtocol: 1,
        changeReviewProtocol: 1, ...diffObjects(base, next)
    }, f.C.privateKey));

    // Each device edits a different object from the same offline base.
    const planting = await queue('planting', initial, scheduled);
    await owner.append(actor, 'save', { id: 'rename', ...diffObjects(initial, initial.replace('East bed', 'East plot')) });
    assert.deepEqual(await owner.processPeers(), []);
    assert.equal((await stream.outcome(planting)).status, 'accepted');
    const base = (await owner.read()).xml;
    const late = await queue('late', base, base.replace('label="Peas"', 'label="Beans"'));
    const disabled = base.replace('visitor&quot;}', 'visitor&quot;,&quot;disabled&quot;:true}');
    assert.notEqual(disabled, base);
    await owner.append(actor, 'save', { id: 'disable', ...diffObjects(base, disabled) });
    assert.deepEqual(await owner.processPeers(), []);
    assert.equal((await stream.outcome(late)).status, 'rejected');

    await owner.checkpoint();
    const before = await owner.read();
    const successor = f.create('B', f.B, {
        canvas: structuredClone(f.canvas), capabilities: peers,
        writeAtomic: async (file, data, options) => {
            if (file.includes(path.sep + 'heads' + path.sep) && path.basename(file) === 'B.json') {
                throw new Error('Interrupted successor head');
            }
            return writeAtomic(file, data, options);
        }
    });
    const readiness = await successor.readyForCoordinator();
    const transition = signRecord({
        version: 1, kind: 'coordinator-transition', shareId: 'garden', diagramId: 'diagram',
        parent: readiness.payload.parent, checkpointId: readiness.payload.checkpointId,
        successorDeviceId: 'B', successorPublicKey: f.B.publicKey, authorDeviceId: 'A', mode: 'planned',
        rank: coordinatorCandidates(f.canvas, before.xml).find(member => member.deviceId === 'B').rank,
        readiness, projectAuthority: await owner.coordinationEvidence()
    }, f.A.privateKey);
    await assert.rejects(successor.adoptCoordinator(transition), /Interrupted successor head/);
    const reopened = f.create('B', f.B, { canvas: structuredClone(f.canvas), capabilities: peers });
    const recovered = await reopened.read();
    assert.notEqual(recovered.epoch, before.epoch);
    assert.deepEqual(await reopened.processPeers(), []);
    const after = await reopened.read();
    assert.equal(after.sequence, 3);
    assert.equal(after.xml, before.xml);
    const cells = objects(after.xml), crop = cells.get('["","crop"]').node;
    assert.equal(cells.get(key).label, 'East plot');
    assert.deepEqual(['label', 'sow_date', 'harvest_start', 'harvest_end'].map(name => crop.getAttribute(name)),
        ['Peas', '2024-02-28', '2024-03-01', '2024-03-08']);
    const policy = JSON.parse(cells.get('["","1"]').node.getAttribute('trellis_users_json'));
    assert.equal(policy.users.find(user => user.id === 'visitor').disabled, true);
    assert.equal((await reopened.receipt('planting')).sequence, 2);
    assert.equal(await reopened.receipt('late'), null);
});
