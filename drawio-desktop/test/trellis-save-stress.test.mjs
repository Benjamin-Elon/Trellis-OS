/** Signed historical fixtures use production reducers; native owner-driven performance is qualified separately. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import os from 'node:os'; // CHANGE
import path from 'node:path'; // CHANGE
import crypto from 'node:crypto'; // CHANGE
import { createCollaborationStore } from '../src/main/trellis-collaboration-store.js'; // CHANGE
import { diffObjects, applyChanges, objects } from '../src/main/trellis-collaboration-protocol.js'; // CHANGE
import { digest, canonical, signRecord, withDiagramInspectionCache, inspectDiagram } from '../src/main/trellis-share-protocol.js'; // CHANGE
import { createCurrentStateStore, applyCurrentEvent } from '../src/main/trellis-current-state.js'; // NEW
import { previewReviews } from '../src/main/trellis-change-reviews.js'; // NEW
import { writeAtomic, writeImmutable } from '../src/main/trellis-file-persistence.js'; // CHANGE
import { projectAuthority } from '../src/main/trellis-coordinator-policy.js'; // NEW
import { storeProjectAuthority } from '../src/main/trellis-project-proof-authority.js'; // NEW

test('10,000 signed historical decisions preserve current state across cold, warm and restarted reads: protocol 6', { skip: process.env.TRELLIS_SAVE_STRESS_TEST !== '1', timeout: 240000 }, async t => { // CHANGE
    const protocolVersion = 6, directory = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-save-stress-')); // CHANGE: the signed records and on-disk fixture use the same current protocol.
    t.after(async () => { assert.equal(path.dirname(path.resolve(directory)), path.resolve(os.tmpdir())); assert.ok(path.basename(directory).startsWith('trellis-save-stress-')); await fs.rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }); // CHANGE
    const pair = crypto.generateKeyPairSync('ed25519'), keys = { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }; // CHANGE
    const canvas = { protocolVersion, membershipVersion: 1, shareId: 'stress', diagramId: 'diagram', folderPath: directory, diagramPath: path.join(directory, 'Garden.drawio'), coordinatorDeviceId: 'device', coordinatorPublicKey: keys.publicKey, members: [{ deviceId: 'device', userId: 'admin', publicKey: keys.publicKey }] }; // CHANGE
    const users = JSON.stringify({ usersEnabled: true, users: [{ id: 'admin', admin: true }] }).replaceAll('"', '&quot;'); // CHANGE
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + users + '"><mxCell parent="0"/></object><object id="a" label="Original"><mxCell vertex="1" parent="1"/></object>' + Array.from({ length: 100 }, (_, i) => '<object id="notes-' + i + '" notes="' + 'garden planning '.repeat(1350) + '"><mxCell vertex="1" parent="1"/></object>').join('') + '</root></mxGraphModel>'; // CHANGE
    const samples = [], make = () => createCollaborationStore({ canvas, keys, deviceId: 'device', profile: path.join(directory, 'private'), now: () => 2000, writeAtomic, writeImmutable, onTiming: sample => samples.push(sample) }); // CHANGE
    const journal = make(); await journal.initialize(xml); // CHANGE
    const actor = { userId: 'admin', sessionId: journal.sessionFor(1, 'admin') }, key = '["","a"]'; // CHANGE
    const claimed = await journal.action(1, 'admin', { kind: 'claim', targets: [key] }), hold = claimed.collaboration.holds[0], initial = await journal.snapshot(); // CHANGE
    await journal.action(1, 'admin', { kind: 'release' }); // NEW
    const owner = createCurrentStateStore({ canvas, keys, deviceId: 'device', profile: path.join(directory, 'private'), writeAtomic, writeImmutable }); // NEW
    let state = await owner.read(); const historyDocument = inspectDiagram(initial.xml); // NEW
    for (const cell of historyDocument.cells.filter(cell => cell.id.startsWith('notes-'))) cell.node.parentNode.removeChild(cell.node); // NEW: the historical fixture stays small; the final signed edit restores the identical large current document.
    const compact = historyDocument.document.serialize(), variants = [compact.replace('label="Original"', 'label="Updated"'), compact], acceptedDirectory = path.join(directory, '.trellis', 'collaboration-v' + protocolVersion), pending = []; // NEW
    const publish = async proposal => { // NEW: construct a signed fixture through the same deterministic authorization/review reducer, without measuring fixture construction as an application operation.
        const previous = state.headHash, sequence = state.sequence + 1, changed = applyCurrentEvent(state, proposal, canvas); // NEW
        const record = signRecord({ schema: protocolVersion, shareId: canvas.shareId, diagramId: canvas.diagramId, kind: 'commit', epoch: state.epoch, sequence, previous, acceptedAt: proposal.at, proposal: signRecord(proposal, keys.privateKey), contentHash: digest(changed.xml) }, keys.privateKey); // NEW
        state = { ...changed, sequence, headHash: digest(canonical(record)) }; pending.push(writeImmutable(path.join(acceptedDirectory, 'epochs', state.epoch, String(sequence).padStart(12, '0') + '.json'), record)); // NEW
        if (pending.length === 20) { await Promise.all(pending); pending.length = 0; } // NEW
    }; // NEW
    await withDiagramInspectionCache(async () => { // NEW: the fixture alternates only these bounded documents; production memory limits remain unchanged.
        for (let index = 0; index < 10000; index++) { // CHANGE
            const next = index === 9999 ? initial.xml : variants[index % 2], delta = diffObjects(state.xml, next); // NEW
            await publish({ schema: protocolVersion, shareId: canvas.shareId, diagramId: canvas.diagramId, deviceId: 'device', ...actor, id: 'historical-edit-' + index, kind: 'save', at: 2000, ownerInventoryProtocol: 1, changeReviewProtocol: 1, ...delta }); // NEW
            if ((index + 1) % 100 === 0) { // NEW
                const reviewIds = state.changeReviews.entries.filter(entry => entry.status === 'pending').map(entry => entry.id), preview = previewReviews(state, 'admin', { reviewIds }, 2000); // NEW
                await publish({ schema: protocolVersion, shareId: canvas.shareId, diagramId: canvas.diagramId, deviceId: 'device', ...actor, id: 'historical-review-' + index, kind: 'change-review', at: 2000, action: 'keep', reason: '', reviewIds, token: preview.token }); // NEW
            } // NEW
        } // CHANGE
    }); await Promise.all(pending); // NEW
    const oldHead = JSON.parse(await fs.readFile(path.join(acceptedDirectory, 'heads/device.json'), 'utf8')).payload, receiptRoot = oldHead.receiptRoot || null; // NEW
    const checkpoint = signRecord({ schema: protocolVersion, shareId: canvas.shareId, diagramId: canvas.diagramId, kind: 'checkpoint', deviceId: 'device', state, members: canvas.members, membershipVersion: canvas.membershipVersion, receiptRoot }, keys.privateKey), checkpointId = digest(canonical(checkpoint)); // NEW
    await writeImmutable(path.join(acceptedDirectory, 'checkpoints', checkpointId + '.json'), checkpoint); const authority = await storeProjectAuthority(owner.proofRepository, projectAuthority(canvas, state, checkpointId, 'device', keys.privateKey), null); // NEW
    await writeAtomic(path.join(acceptedDirectory, 'heads/device.json'), JSON.stringify(signRecord({ schema: protocolVersion, shareId: canvas.shareId, diagramId: canvas.diagramId, deviceId: 'device', epoch: state.epoch, sequence: state.sequence, hash: state.headHash, checkpointId, checkpointSequence: state.sequence, authorityProofRef: authority.ref, receiptRoot }, keys.privateKey))); // NEW
    const lastId = 'historical-edit-9999'; // NEW
    const archived = path.join(directory, 'unavailable-history'); await fs.rename(path.join(acceptedDirectory, 'epochs', state.epoch), archived); // CHANGE: any attempted covered-record read must now fail.
    assert.ok((await fs.readdir(archived)).length >= 10000); // CHANGE: signed content and review fixtures were reduced and checkpointed before history becomes unavailable.
    const observations = []; samples.length = 0; // CHANGE
    for (const [label, store] of [['cold', make()], ['warm', journal], ['restart', make()]]) { // CHANGE
        const started = performance.now(), current = await store.snapshot(); observations.push({ label, durationMs: performance.now() - started }); // CHANGE
        assert.equal(current.xml, initial.xml); assert.equal(current.sequence, state.sequence); assert.equal(current.lastEditId, lastId); assert.equal(current.errors.length, 0); assert.ok(current.records.length < 10); // CHANGE
        assert.equal(current.objectVersions[key].hash, objects(initial.xml).get(key).hash); // CHANGE
    } // CHANGE
    assert.ok(samples.filter(sample => sample.phase === 'read').every(sample => sample.replayCount === 0 && sample.historicalRecordsRead === 0)); // CHANGE
    const latest = journal, next = initial.xml.replace('label="Original"', 'label="After history"'); // CHANGE
    assert.equal((await latest.action(1, 'admin', { kind: 'save', baseXml: initial.xml, xml: next })).ok, true); assert.equal((await make().snapshot()).xml, next); // CHANGE: correctness includes an actual current save after historical accumulation.
    t.diagnostic(JSON.stringify({ protocolVersion, records: 10000, observations, releaseQualified: false })); // CHANGE
}); // CHANGE
