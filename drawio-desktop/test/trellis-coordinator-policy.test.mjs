/** Eligibility and transition proofs derive from independently accepted state, never self-declared ranks. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import crypto from 'node:crypto'; // NEW
import { backupReplicationPeers, coordinatorCandidates, createCoordinatorHealth, chooseCoordinator, coordinatorReadiness, verifyCoordinatorTransition, verifyBackupConsent, compareCoordinatorTransitions, projectAuthority, verifyProjectAuthority, requiredCoordinatorExtensions, automaticBackupApproval } from '../src/main/trellis-coordinator-policy.js'; // CHANGE
import { signRecord, canonical, digest, inspectDiagram, SYNC_PROTOCOL } from '../src/main/trellis-share-protocol.js'; // NEW

test('only accepted attachment protocol state adds the photo coordination requirement', () => { // NEW
    assert.equal(requiredCoordinatorExtensions({ memberMessagingProtocol: 3 }).messageAttachments, undefined);
    assert.equal(requiredCoordinatorExtensions({ memberMessagingProtocol: 4 }).messageAttachments, 1);
    assert.equal(requiredCoordinatorExtensions({ state: { memberMessagingProtocol: 4 } }).messageAttachments, 1);
});

function fixture() { // NEW
    const pairs = Object.fromEntries(['A', 'B', 'C', 'D', 'E'].map(id => { const pair = crypto.generateKeyPairSync('ed25519'); return [id, { publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }), privateKey: pair.privateKey }]; })); // NEW
    const canvas = { shareId: 'garden', diagramId: 'diagram', coordinatorDeviceId: 'A', coordinatorPublicKey: pairs.A.publicKey, members: ['A', 'B', 'C', 'D'].map(deviceId => ({ deviceId, userId: deviceId, publicKey: pairs[deviceId].publicKey })) }; // NEW
    const escape = value => JSON.stringify(value).replaceAll('"', '&quot;'); // NEW
    const xml = '<mxGraphModel><root><mxCell id="0"/><object id="1" trellis_users_json="' + escape({ usersEnabled: true, users: [{ id: 'A', admin: true }, { id: 'B' }, { id: 'C' }, { id: 'D' }] }) + '"><mxCell parent="0"/></object><object id="g" garden_module="1" trellis_owner_user_id="B" trellis_access_grants_json="' + escape([{ userId: 'C', preset: 'gardener', capabilities: ['coordinate_collaboration'] }]) + '"><mxCell vertex="1" parent="1"/></object></root></mxGraphModel>'; // NEW
    const state = { xml, epoch: 'initial-A', sequence: 5, headHash: 'a'.repeat(64) }, checkpointId = 'b'.repeat(64); // NEW
    const transition = (successorDeviceId, mode = 'planned') => { const successor = canvas.members.find(member => member.deviceId === successorDeviceId), rank = coordinatorCandidates(canvas, xml).find(member => member.deviceId === successorDeviceId).rank; return signRecord({ version: 1, kind: 'coordinator-transition', shareId: canvas.shareId, diagramId: canvas.diagramId, parent: { epoch: state.epoch, sequence: state.sequence, hash: state.headHash }, checkpointId, successorDeviceId, successorPublicKey: successor.publicKey, rank, mode, authorDeviceId: mode === 'planned' ? 'A' : successorDeviceId, readiness: coordinatorReadiness(canvas, state, checkpointId, successor, pairs[successorDeviceId].privateKey) }, pairs[mode === 'planned' ? 'A' : successorDeviceId].privateKey); }; // NEW
    return { canvas, state, pairs, checkpointId, transition }; // NEW
} // NEW

test('backup readiness requires a fresh matching nonce and expires independently of connection state', async t => { // NEW
    const fs = await import('node:fs/promises'), os = await import('node:os'), path = await import('node:path'); // NEW
    const { createCoordinatorController } = await import('../src/main/trellis-coordinator-controller.js'), { writeAtomic, writeImmutable } = await import('../src/main/trellis-syncthing-service.js'); // NEW
    const f = fixture(), folder = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-backup-readiness-')); f.canvas.folderPath = folder; let time = 0, checks = 0; // NEW
    t.after(async () => { assert.equal(path.dirname(folder), path.resolve(os.tmpdir())); await fs.rm(folder, { recursive: true, force: true }); }); // NEW
    const store = { heartbeatState: () => f.state, snapshot: async () => f.state, coordinatorReadiness: async () => { checks++; return coordinatorReadiness(f.canvas, f.state, f.checkpointId, f.canvas.members[1], f.pairs.B.privateKey); } }; // NEW
    const make = deviceId => createCoordinatorController({ canvas: f.canvas, deviceId, keys: f.pairs[deviceId], store, writeAtomic, writeImmutable, monotonic: () => time, now: () => 100000 + time }); // NEW
    const owner = make('A'), backup = make('B'), observer = make('C'), root = path.join(folder, '.trellis', 'collaboration-v' + SYNC_PROTOCOL.garden, 'coordination'); // NEW
    await owner.probeAvailability(new Set(['B'])); await observer.probeAvailability(new Set(['B'])); await backup.pulse(f.state); // NEW
    for (let i = 0; i < 20; i++) { if (await fs.stat(path.join(root, 'availability-responses/A/B.json')).then(() => true, () => false)) break; await new Promise(resolve => setTimeout(resolve, 10)); } // NEW
    for (let i = 0; i < 80 && !owner.readyDevices().length; i++) { await owner.pulse(); if (!owner.readyDevices().length) await new Promise(resolve => setTimeout(resolve, 10)); } assert.deepEqual(owner.readyDevices(), ['B']); // NEW // NEW
    for (let i = 0; i < 80 && !observer.readyDevices().length; i++) { await observer.pulse(); if (!observer.readyDevices().length) await new Promise(resolve => setTimeout(resolve, 10)); } assert.deepEqual(observer.readyDevices(), ['B']); assert.equal(checks, 1, 'Observers share one readiness verification for the same accepted state.'); // NEW
    const position = { epoch: f.state.epoch, sequence: f.state.sequence, hash: f.state.headHash };
    assert.deepEqual(owner.readyDevices(position), ['B']);
    assert.deepEqual(owner.readyDevices({ ...position, sequence: position.sequence + 1 }), []);
    assert.deepEqual(owner.readyDevices({ ...position, hash: '0'.repeat(64) }), []);
    time += 10001; assert.deepEqual(owner.readyDevices(), []); // NEW
    await owner.probeAvailability(new Set(['B'])); await owner.pulse(f.state); assert.deepEqual(owner.readyDevices(), [], 'A previous signed reply cannot answer a fresh challenge.'); // NEW
    await backup.pulse(f.state); for (let i = 0; i < 80 && !owner.readyDevices().length; i++) { await new Promise(resolve => setTimeout(resolve, 10)); await owner.pulse(f.state); } assert.deepEqual(owner.readyDevices(), ['B']); // NEW
}); // NEW

test('shutdown keeps the last eligible offer only within its deadline', async t => {
    const fs = await import('node:fs/promises'), os = await import('node:os'), path = await import('node:path');
    const { createCoordinatorController } = await import('../src/main/trellis-coordinator-controller.js');
    const { writeAtomic, writeImmutable } = await import('../src/main/trellis-syncthing-service.js');
    for (const outcome of ['delayed', 'expired', 'cancelled', 'fallback']) {
        const f = fixture(), folder = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-shutdown-offer-'));
        f.canvas.folderPath = folder;
        t.after(() => fs.rm(folder, { recursive: true, force: true }));
        let time = 0;
        const publications = [];
        const store = {
            snapshot: async () => f.state,
            checkpoint: async () => {},
            coordinationPosition: async () => ({ epoch: f.state.epoch, sequence: f.state.sequence, hash: f.state.headHash, checkpointId: f.checkpointId }),
            beginCoordinatorHandoff: async record => publications.push(record.payload.successorDeviceId)
        };
        const controller = createCoordinatorController({
            canvas: f.canvas, deviceId: 'A', keys: f.pairs.A, store, writeAtomic, writeImmutable,
            monotonic: () => time, now: () => 100000 + time
        });
        const devices = new Set(outcome === 'fallback' ? ['B', 'C'] : ['B']);
        const root = path.join(folder, '.trellis', 'collaboration-v' + SYNC_PROTOCOL.garden, 'coordination');
        const offer = async () => JSON.parse(await fs.readFile(path.join(root, 'offers/A.json'), 'utf8')).payload;
        await controller.requestHandoff(devices, undefined, { deadline: 130000 });
        const first = await offer();
        assert.equal(first.successorDeviceId, 'B');
        time = 11000;
        await controller.tick(devices);
        assert.equal((await offer()).successorDeviceId, outcome === 'fallback' ? 'C' : 'B');
        assert.equal(controller.status().draining, true, outcome);
        if (outcome === 'expired') time = 30000;
        if (outcome === 'cancelled') controller.cancel();
        const successor = f.canvas.members.find(member => member.deviceId === 'B');
        const ready = coordinatorReadiness(f.canvas, f.state, f.checkpointId, successor, f.pairs.B.privateKey);
        await writeAtomic(path.join(root, 'ready', first.id + '.json'), JSON.stringify(ready));
        await controller.tick(devices);
        assert.deepEqual(publications, outcome === 'delayed' ? ['B'] : [], outcome);
        if (outcome === 'expired' || outcome === 'cancelled') assert.equal(controller.status().draining, false);
    }
});

test('an unanswered withdrawal offer tries the next candidate and a late abandoned reply cannot transfer authority', async t => { // NEW
    const fs = await import('node:fs/promises'), os = await import('node:os'), path = await import('node:path'); // NEW
    const { createCoordinatorController } = await import('../src/main/trellis-coordinator-controller.js'), { writeAtomic, writeImmutable } = await import('../src/main/trellis-syncthing-service.js'); // NEW
    const f = fixture(), folder = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-backup-fallback-')); f.canvas.folderPath = folder; let time = 0; // NEW
    t.after(async () => { assert.equal(path.dirname(folder), path.resolve(os.tmpdir())); await fs.rm(folder, { recursive: true, force: true }); }); // NEW
    const position = { epoch: f.state.epoch, sequence: f.state.sequence, hash: f.state.headHash, checkpointId: f.checkpointId }; // NEW
    const store = { snapshot: async () => f.state, checkpoint: async () => {}, coordinationPosition: async () => position }; // NEW
    const controller = createCoordinatorController({ canvas: f.canvas, deviceId: 'A', keys: f.pairs.A, store, writeAtomic, writeImmutable, monotonic: () => time, now: () => 100000 + time }); // NEW
    const devices = new Set(['B', 'C']); await controller.requestHandoff(devices, undefined, { withdraw: true }); // NEW
    const offerFile = path.join(folder, '.trellis', 'collaboration-v' + SYNC_PROTOCOL.garden, 'coordination/offers/A.json'), first = JSON.parse(await fs.readFile(offerFile, 'utf8')).payload; assert.equal(first.successorDeviceId, 'B'); // NEW
    time += 11000; await controller.tick(devices); const second = JSON.parse(await fs.readFile(offerFile, 'utf8')).payload; assert.equal(second.successorDeviceId, 'C'); assert.equal(second.withdraw, true); // NEW
    time += 11000; await controller.tick(devices); assert.equal(controller.status().draining, false); // NEW
    const readiness = coordinatorReadiness(f.canvas, f.state, f.checkpointId, f.canvas.members[2], f.pairs.C.privateKey); // NEW
    await writeAtomic(path.join(folder, '.trellis', 'collaboration-v' + SYNC_PROTOCOL.garden, 'coordination/ready', second.id + '.json'), JSON.stringify(readiness)); await controller.tick(devices); // NEW
    assert.equal(f.canvas.coordinatorDeviceId, 'A'); assert.equal(f.state.coordination?.withdrawn?.A, undefined); // NEW
}); // NEW

test('failure succession skips a connected but nonresponsive incumbent and an unready higher-ranked backup', async t => { // NEW
    const fs = await import('node:fs/promises'), os = await import('node:os'), path = await import('node:path'); // NEW
    const { createCoordinatorController } = await import('../src/main/trellis-coordinator-controller.js'), { writeAtomic, writeImmutable } = await import('../src/main/trellis-syncthing-service.js'); // NEW
    const f = fixture(), folder = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-ready-takeover-')); f.canvas.folderPath = folder; let time = 0, adopted = null; // NEW
    t.after(async () => { assert.equal(path.dirname(folder), path.resolve(os.tmpdir())); await fs.rm(folder, { recursive: true, force: true }); }); // NEW
    const store = { snapshot: async () => f.state, coordinationPosition: async () => ({ checkpointId: f.checkpointId }), coordinatorReadiness: async () => coordinatorReadiness(f.canvas, f.state, f.checkpointId, f.canvas.members[2], f.pairs.C.privateKey), adoptCoordinator: async record => { adopted = record; f.canvas.coordinatorDeviceId = 'C'; f.canvas.coordinatorPublicKey = f.pairs.C.publicKey; } }; // NEW
    const controller = createCoordinatorController({ canvas: f.canvas, deviceId: 'C', keys: f.pairs.C, store, writeAtomic, writeImmutable, monotonic: () => time, now: () => 100000 + time }); // NEW
    await controller.tick(new Set(['A', 'B', 'C'])); time += 61000; await controller.tick(new Set(['A', 'B', 'C'])); // NEW
    assert.equal(adopted?.payload.successorDeviceId, 'C'); assert.equal(adopted.payload.mode, 'takeover'); // NEW
}); // NEW

test('active phone membership requires both participant and delivery support from successors', () => { // NEW
    const state = { explicitMembers: { three: { devices: [{ mobile: true }] } } };
    assert.equal(requiredCoordinatorExtensions(state).mobileCoordination, 1);
    assert.equal(requiredCoordinatorExtensions(state).mobileParticipation, 1);
    assert.equal(requiredCoordinatorExtensions({ explicitMembers: {} }).mobileCoordination, undefined);
});
test('every garden requires current field and membership support alongside its domain extensions', () => { // NEW
    const f = fixture(), current = f.transition('B'), payload = { ...current.payload.readiness.payload }; delete payload.extensions; // NEW
    const legacy = signRecord({ ...current.payload, readiness: signRecord(payload, f.pairs.B.privateKey) }, f.pairs.A.privateKey); // NEW
    assert.throws(() => verifyCoordinatorTransition(legacy, f), /required coordinator extensions/); // CHANGE: new pilot builds always require the automatic setup contract. // NEW
    f.state.inventoryProtocol = 1; assert.deepEqual(requiredCoordinatorExtensions(f.state), { communityMembership: 1, fieldProcessing: 1, inventory: 1 }); // NEW
    assert.throws(() => verifyCoordinatorTransition(legacy, f), /required coordinator extensions/); // NEW
    assert.equal(verifyCoordinatorTransition(f.transition('B'), f).deviceId, 'B'); // NEW
    f.state.exchangeProtocol = 1; const privateReady = f.transition('B'), extensions = { ...privateReady.payload.readiness.payload.extensions }; delete extensions.privateCoordination; // CHANGE
    const unsupported = signRecord({ ...privateReady.payload, readiness: signRecord({ ...privateReady.payload.readiness.payload, extensions }, f.pairs.B.privateKey) }, f.pairs.A.privateKey); // CHANGE
    assert.throws(() => verifyCoordinatorTransition(unsupported, f), /required coordinator extensions/); // CHANGE
    assert.equal(verifyCoordinatorTransition(privateReady, f).deviceId, 'B'); // CHANGE
}); // NEW

test('private directory routing retains its coordinator requirement after active references are withdrawn', () => { // NEW
    const f = fixture(); f.state.state = { exchangeDirectoryProtocol: 1, exchangeReferences: {} }; // NEW
    assert.deepEqual(requiredCoordinatorExtensions(f.state), { communityMembership: 1, fieldProcessing: 1, exchangeDirectory: 1 }); assert.equal(verifyCoordinatorTransition(f.transition('B'), f).deviceId, 'B'); // NEW
    const transition = f.transition('B'), readiness = { ...transition.payload.readiness.payload, extensions: { inventory: 1, exchangeDiscovery: 1, deviceRevocation: 1 } }; // NEW
    const unsupported = signRecord({ ...transition.payload, readiness: signRecord(readiness, f.pairs.B.privateKey) }, f.pairs.A.privateKey); // NEW
    assert.throws(() => verifyCoordinatorTransition(unsupported, f), /required coordinator extensions/); // NEW
}); // NEW

test('portable coordinator ancestry retains the predecessor’s required inventory implementation', () => { // NEW
    const f = fixture(); f.state.inventoryProtocol = 1; const authority = projectAuthority(f.canvas, f.state, f.checkpointId, 'A', f.pairs.A.privateKey), transition = f.transition('B'); // NEW
    const nextCanvas = { ...f.canvas, coordinatorDeviceId: 'B', coordinatorPublicKey: f.pairs.B.publicKey }, nextState = { ...f.state, epoch: 'epoch-' + digest(canonical(transition)), headHash: digest(canonical(transition)) }; // NEW
    const proof = { ancestry: [{ authority, transition }], authority: projectAuthority(nextCanvas, nextState, f.checkpointId, 'B', f.pairs.B.privateKey) }, anchor = { shareId: 'garden', diagramId: 'diagram', genesisCoordinatorPublicKey: f.pairs.A.publicKey }; // NEW
    assert.equal(verifyProjectAuthority(proof, anchor).coordinatorDeviceId, 'B'); // NEW
    const readiness = { ...transition.payload.readiness.payload }; delete readiness.extensions; // NEW
    const incompatible = signRecord({ ...transition.payload, readiness: signRecord(readiness, f.pairs.B.privateKey) }, f.pairs.A.privateKey), incompatibleState = { ...nextState, epoch: 'epoch-' + digest(canonical(incompatible)), headHash: digest(canonical(incompatible)) }; // NEW
    assert.throws(() => verifyProjectAuthority({ ancestry: [{ authority, transition: incompatible }], authority: projectAuthority(nextCanvas, incompatibleState, f.checkpointId, 'B', f.pairs.B.privateKey) }, anchor), /required coordinator extensions/); // NEW
}); // NEW

test('linked-device retirement survives portable authority and succession and blocks unsupported readiness or dropped fences', () => { // NEW
    const f = fixture(), retired = { deviceId: 'E', userId: 'C', publicKey: f.pairs.E.publicKey, epoch: f.state.epoch, acceptedThrough: 4, retiredAt: 1, identityRevocation: { identityId: 'C-identity', revocationId: 'removed-personal-device' } }; // NEW
    f.canvas.retiredMembers = [retired]; assert.deepEqual(requiredCoordinatorExtensions(f.state, f.canvas), { communityMembership: 1, fieldProcessing: 1, deviceRevocation: 1 }); // NEW
    const authority = projectAuthority(f.canvas, f.state, f.checkpointId, 'A', f.pairs.A.privateKey), transition = f.transition('B'), anchor = { shareId: 'garden', diagramId: 'diagram', genesisCoordinatorPublicKey: f.pairs.A.publicKey }; // NEW
    assert.deepEqual(verifyProjectAuthority({ ancestry: [], authority }, anchor).retiredMembers, [retired]); // NEW
    const readiness = { ...transition.payload.readiness.payload, extensions: { inventory: 1, exchangeDiscovery: 1 } }, unsupported = signRecord({ ...transition.payload, readiness: signRecord(readiness, f.pairs.B.privateKey) }, f.pairs.A.privateKey); // NEW
    assert.throws(() => verifyCoordinatorTransition(unsupported, f), /required coordinator extensions/); // NEW
    const nextCanvas = { ...f.canvas, coordinatorDeviceId: 'B', coordinatorPublicKey: f.pairs.B.publicKey }, nextState = { ...f.state, epoch: 'epoch-' + digest(canonical(transition)), headHash: digest(canonical(transition)) }; // NEW
    const nextAuthority = projectAuthority(nextCanvas, nextState, f.checkpointId, 'B', f.pairs.B.privateKey), proof = { ancestry: [{ authority, transition }], authority: nextAuthority }; // NEW
    assert.deepEqual(verifyProjectAuthority(proof, anchor).retiredMembers, [retired]); // NEW
    const dropped = signRecord({ ...nextAuthority.payload, retiredMembers: [] }, f.pairs.B.privateKey); assert.throws(() => verifyProjectAuthority({ ...proof, authority: dropped }, anchor), /dropped.*retirement/); // NEW
    const readded = signRecord({ ...nextAuthority.payload, members: [...nextAuthority.payload.members, { deviceId: retired.deviceId, userId: retired.userId, publicKey: retired.publicKey }] }, f.pairs.B.privateKey); assert.throws(() => verifyProjectAuthority({ ...proof, authority: readded }, anchor), /excludes re-enrollment/); // NEW
    const malformed = signRecord({ ...authority.payload, retiredMembers: [{ ...retired, acceptedThrough: -1 }] }, f.pairs.A.privateKey); assert.throws(() => verifyProjectAuthority({ ancestry: [], authority: malformed }, anchor), /retired device cutoff/); // NEW
}); // NEW

test('directories retain their discovery support requirement even after the last advertisement is withdrawn', () => { // NEW
    const f = fixture(); f.state.state = { exchangeDiscoveryProtocol: 1, exchangeListings: {} }; // NEW
    assert.deepEqual(requiredCoordinatorExtensions(f.state), { communityMembership: 1, fieldProcessing: 1, exchangeDiscovery: 1 }); // NEW
    const transition = f.transition('B'); assert.equal(verifyCoordinatorTransition(transition, f).deviceId, 'B'); // NEW
    const readiness = signRecord({ ...transition.payload.readiness.payload, extensions: { inventory: 1 } }, f.pairs.B.privateKey); // NEW
    const unsupported = signRecord({ ...transition.payload, readiness }, f.pairs.A.privateKey); assert.throws(() => verifyCoordinatorTransition(unsupported, f), /required coordinator extensions/); // NEW
}); // NEW
test('any-garden owner and explicitly appointed gardener qualify without promoting a visitor or changing edit permissions', () => { // NEW
    const f = fixture(); assert.deepEqual(coordinatorCandidates(f.canvas, f.state.xml).map(value => [value.deviceId, value.rank]), [['A', 4], ['B', 3], ['C', 2]]); // NEW
    assert.equal(chooseCoordinator(coordinatorCandidates(f.canvas, f.state.xml), 'C', true, new Set(['A', 'B', 'C'])).deviceId, 'C'); // NEW
    assert.equal(chooseCoordinator(coordinatorCandidates(f.canvas, f.state.xml), 'D', true, new Set(['B', 'C'])).deviceId, 'B'); // NEW
}); // NEW
test('takeover uses sixty seconds of local monotonic silence and only matching responses renew health', () => { // NEW
    let time = 0; const health = createCoordinatorHealth({ monotonic: () => time }); health.select('A'); // NEW
    time = 59999; assert.equal(health.canTakeOver(), false); health.response('B'); time = 60000; assert.equal(health.canTakeOver(), true); // NEW
    health.response('A'); assert.equal(health.canTakeOver(), false); time += 60000; assert.equal(health.canTakeOver(), true); // NEW
    health.select('B'); assert.equal(health.unavailableFor(), 0); // NEW
}); // NEW

test('only approved personal garden grants qualify through access roles', () => { // CHANGE
    const f = fixture(), parsed = inspectDiagram(f.state.xml), garden = parsed.cells.find(cell => cell.id === 'g').node; // CHANGE
    const set = grants => { garden.setAttribute('trellis_access_grants_json', JSON.stringify(grants)); return parsed.document.serialize(); }; // CHANGE
    const ordinary = set([{ userId: 'C', preset: 'gardener' }, { userId: 'D', preset: 'coordinator', derived: true }, { subjectType: 'team', teamId: 'team', preset: 'coordinator' }]); // CHANGE
    assert.deepEqual(coordinatorCandidates(f.canvas, ordinary).map(entry => entry.deviceId), ['A', 'B']); // CHANGE
    const teamMember = ordinary.replace('</root>', '<object id="team" trellis_team_section="1" trellis_team_id="team"><mxCell vertex="1" parent="1"/></object><object id="team-role" trellis_role_user_id="D"><mxCell vertex="1" parent="team" style="role_card=1;"/></object></root>'); // CHANGE
    assert.deepEqual(coordinatorCandidates(f.canvas, teamMember).map(entry => entry.deviceId), ['A', 'B']); // CHANGE
    const appointed = set([{ userId: 'C', preset: 'coordinator' }, { userId: 'D', preset: 'gardener', capabilities: ['coordinate_collaboration'] }]); // CHANGE
    assert.deepEqual(coordinatorCandidates(f.canvas, appointed).map(entry => [entry.deviceId, entry.rank]), [['A', 4], ['B', 3], ['C', 2], ['D', 2]]); // CHANGE
    const bedOnly = ordinary.replace('</root>', '<object id="bed" garden_bed="1" trellis_access_grants_json="[{&quot;userId&quot;:&quot;D&quot;,&quot;preset&quot;:&quot;coordinator&quot;}]"><mxCell vertex="1" parent="g"/></object></root>'); // CHANGE
    assert.deepEqual(coordinatorCandidates(f.canvas, bedOnly).map(entry => entry.deviceId), ['A', 'B']); // CHANGE
    assert.equal(chooseCoordinator(coordinatorCandidates(f.canvas, ordinary), 'C', true, new Set(['C'])), null); // CHANGE: withdrawing an opt-in can leave no successor.
    assert.equal(coordinatorCandidates({ ...f.canvas, members: f.canvas.members.filter(entry => entry.deviceId !== 'C') }, appointed).some(entry => entry.deviceId === 'C'), false); // CHANGE
}); // CHANGE
test('planned and exceptional transitions require the verified parent and successor readiness', () => { // NEW
    const f = fixture(); // CHANGE
    for (const mode of ['planned', 'takeover']) { // CHANGE
        assert.equal(verifyCoordinatorTransition(f.transition('B', mode), f).deviceId, 'B'); // CHANGE
        const optedIn = f.transition('C', mode); // CHANGE
        assert.equal(verifyCoordinatorTransition(optedIn, f).deviceId, 'C'); // CHANGE
        const revoked = { ...f.state, xml: f.state.xml.replace('coordinate_collaboration', 'withdrawn') }; // CHANGE
        assert.throws(() => verifyCoordinatorTransition(optedIn, { ...f, state: revoked }), /eligibility/); // CHANGE
    } // CHANGE
    assert.throws(() => verifyCoordinatorTransition(f.transition('B'), { ...f, state: { ...f.state, sequence: 4 } }), /parent/); // NEW
    assert.throws(() => verifyCoordinatorTransition(f.transition('B'), { ...f, checkpointId: 'c'.repeat(64) }), /parent/); // NEW
    const forged = structuredClone(f.transition('B').payload); forged.rank = 4; assert.throws(() => verifyCoordinatorTransition(signRecord(forged, f.pairs.A.privateKey), f), /eligibility/); // NEW
    forged.rank = 3; forged.readiness = coordinatorReadiness(f.canvas, f.state, f.checkpointId, f.canvas.members[1], f.pairs.C.privateKey); // NEW
    assert.throws(() => verifyCoordinatorTransition(signRecord(forged, f.pairs.A.privateKey), f), /verified/); // NEW
}); // NEW
test('competing sibling transitions use role then stable identifiers, independent of arrival order', () => { // NEW
    const f = fixture(), owner = verifyCoordinatorTransition(f.transition('B', 'takeover'), f), gardener = verifyCoordinatorTransition(f.transition('C', 'takeover'), f); // NEW
    assert.equal([gardener, owner].sort(compareCoordinatorTransitions)[0].deviceId, 'B'); assert.equal([owner, gardener].sort(compareCoordinatorTransitions)[0].deviceId, 'B'); // NEW
    assert.throws(() => compareCoordinatorTransitions(owner, { ...gardener, parent: { ...gardener.parent, sequence: 6 } }), /same verified parent/); // NEW
}); // NEW
test('community backup requires mutual, project-scoped consent bound to the receiving device key', () => { // NEW
    const f = fixture(), approval = signRecord({ version: 1, kind: 'backup-approval', shareId: 'garden', diagramId: 'diagram', deviceId: 'A', communityId: 'community', generation: 'generation', backupDeviceId: 'E', backupPublicKey: f.pairs.E.publicKey, enabled: true }, f.pairs.A.privateKey); // NEW
    const acceptance = signRecord({ version: 1, kind: 'backup-acceptance', approvalHash: digest(canonical(approval)), deviceId: 'E' }, f.pairs.E.privateKey); // NEW
    assert.equal(verifyBackupConsent({ approval, acceptance }, f.canvas, f.state.xml).rank, 1); // NEW
    assert.throws(() => verifyBackupConsent({ approval }, f.canvas, f.state.xml), /consent/); // NEW
    assert.throws(() => verifyBackupConsent({ approval, acceptance }, { ...f.canvas, shareId: 'other' }, f.state.xml), /approval/); // NEW
    assert.throws(() => verifyBackupConsent({ approval, acceptance: signRecord(acceptance.payload, f.pairs.B.privateKey) }, f.canvas, f.state.xml), /consent/); // NEW
}); // NEW
test('compact authority refuses rollback and replacement of the successor boundary hash', () => { // CHANGE
    const f = fixture(), transition = f.transition('B'), verified = verifyCoordinatorTransition(transition, f), authority = projectAuthority(f.canvas, f.state, f.checkpointId, 'A', f.pairs.A.privateKey); // CHANGE
    const canvas = { ...f.canvas, coordinatorDeviceId: 'B', coordinatorPublicKey: f.pairs.B.publicKey }, state = { ...f.state, epoch: verified.epoch, headHash: digest(canonical(transition)) }; // CHANGE
    const evidence = next => ({ ancestry: [{ authority, transition }], authority: projectAuthority(canvas, next, f.checkpointId, 'B', f.pairs.B.privateKey) }); // CHANGE
    assert.equal(verifyProjectAuthority(evidence(state), f.canvas).epoch, verified.epoch); // CHANGE
    assert.throws(() => verifyProjectAuthority(evidence({ ...state, sequence: state.sequence - 1 }), f.canvas), /regressed/); // CHANGE
    assert.throws(() => verifyProjectAuthority(evidence({ ...state, headHash: 'd'.repeat(64) }), f.canvas), /regressed/); // CHANGE
}); // CHANGE

test('unchanged coordinator challenges produce one stable signed response', async t => { // CHANGE
    const fs = await import('node:fs/promises'), os = await import('node:os'), path = await import('node:path'); // CHANGE
    const { createCoordinatorController } = await import('../src/main/trellis-coordinator-controller.js'); // CHANGE
    const { writeAtomic, writeImmutable } = await import('../src/main/trellis-syncthing-service.js'); // CHANGE
    const f = fixture(), folder = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-stable-response-')); f.canvas.folderPath = folder; // CHANGE
    t.after(async () => { assert.equal(path.dirname(folder), path.resolve(os.tmpdir())); await fs.rm(folder, { recursive: true, force: true }); }); // CHANGE
    const root = path.join(folder, '.trellis/collaboration-v6/coordination'), challenge = nonce => signRecord({ version: 1, shareId: f.canvas.shareId, diagramId: f.canvas.diagramId, kind: 'coordinator-challenge', deviceId: 'B', epoch: f.state.epoch, nonce }, f.pairs.B.privateKey); // CHANGE
    await writeAtomic(path.join(root, 'challenges/B.json'), JSON.stringify(challenge('one'))); let responses = 0; // CHANGE
    const controller = createCoordinatorController({ canvas: f.canvas, deviceId: 'A', keys: f.pairs.A, store: { snapshot: async () => f.state, coordinationPosition: async () => ({ checkpointId: f.checkpointId }) }, writeImmutable, writeAtomic: async (file, data) => { if (file === path.join(root, 'responses/B.json')) responses++; await writeAtomic(file, data); } }); // CHANGE
    await controller.tick(); await controller.tick(); assert.equal(responses, 1); // CHANGE
    await writeAtomic(path.join(root, 'challenges/B.json'), JSON.stringify(challenge('two'))); await controller.tick(); assert.equal(responses, 2); // CHANGE
}); // CHANGE

/** Default trust binds the system role to the accepted project and authenticated coordinator lineage. */ // CHANGE
test('automatic backup trusts coordinator approval without granting personal ownership and requires successor support', () => { // CHANGE
    const f = fixture(), approval = signRecord({ version: 1, kind: 'backup-approval', shareId: 'garden', diagramId: 'diagram', deviceId: 'B', communityId: 'community', generation: 'generation', bindingGeneration: 'association', role: 'community-coordinator', automatic: true, enabled: true, revision: 1 }, f.pairs.B.privateKey); // CHANGE
    assert.equal(automaticBackupApproval(approval, f.canvas), false); // CHANGE
    const canvas = { ...f.canvas, coordinatorDeviceId: 'B', coordinatorPublicKey: f.pairs.B.publicKey }; // CHANGE
    assert.equal(automaticBackupApproval(approval, canvas), true); // CHANGE
    const acceptance = signRecord({ version: 1, kind: 'backup-acceptance', approvalHash: digest(canonical(approval)), deviceId: 'E', enabled: true, ready: true, revision: 1 }, f.pairs.E.privateKey); // CHANGE
    assert.equal(verifyBackupConsent({ approval, acceptance, role: { deviceId: 'E', publicKey: f.pairs.E.publicKey } }, canvas, f.state.xml).rank, 1); // CHANGE
    assert.deepEqual(requiredCoordinatorExtensions({ backupConsents: [{ approval }] }), { communityMembership: 1, fieldProcessing: 1, ownerInventories: 1 }); // CHANGE
    const successor = f.transition('B'), legacyReadiness = { ...successor.payload.readiness.payload, extensions: { inventory: 1 } }; // CHANGE
    assert.throws(() => verifyCoordinatorTransition(signRecord({ ...successor.payload, readiness: signRecord(legacyReadiness, f.pairs.B.privateKey) }, f.pairs.A.privateKey), { ...f, state: { ...f.state, ownerInventoryProtocol: 1 } }), /required coordinator extensions/); // CHANGE
}); // CHANGE

test('accepted owner settlement requires successor support for archived local fences', () => { // CHANGE
    assert.deepEqual(requiredCoordinatorExtensions({ ownerSettlementProtocol: 1 }), { communityMembership: 1, fieldProcessing: 1, ownerSettlements: 1 }); // CHANGE
}); // CHANGE

test('coordinator succession rejects a successor without archived owner accounting support', () => { // CHANGE
    const f = fixture(); f.state.ownerAccountingProtocol = 1; f.state.ownerSettlementProtocol = 1; // CHANGE
    const transition = f.transition('B'), extensions = { ...transition.payload.readiness.payload.extensions }; delete extensions.ownerAccounting; // CHANGE
    const unsupported = signRecord({ ...transition.payload, readiness: signRecord({ ...transition.payload.readiness.payload, extensions }, f.pairs.B.privateKey) }, f.pairs.A.privateKey); // CHANGE
    assert.throws(() => verifyCoordinatorTransition(unsupported, f), /required coordinator extensions/); assert.equal(verifyCoordinatorTransition(transition, f).deviceId, 'B'); // CHANGE
}); // CHANGE

/** A departure may poll repeatedly before the successor can read the offered checkpoint. */ // CHANGE
test('unchanged planned handoff preserves its offer until the successor can acknowledge', async t => { // CHANGE
    const fs = await import('node:fs/promises'), os = await import('node:os'), path = await import('node:path'); // CHANGE
    const { createCoordinatorController } = await import('../src/main/trellis-coordinator-controller.js'); // CHANGE
    const { writeAtomic, writeImmutable } = await import('../src/main/trellis-syncthing-service.js'); // CHANGE
    const f = fixture(), folder = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-stable-offer-')); f.canvas.folderPath = folder; // CHANGE
    t.after(async () => { assert.equal(path.dirname(folder), path.resolve(os.tmpdir())); await fs.rm(folder, { recursive: true, force: true }); }); // CHANGE
    let checkpoints = 0; // CHANGE
    const store = { snapshot: async () => f.state, checkpoint: async () => { checkpoints++; }, coordinationPosition: async () => ({ epoch: f.state.epoch, sequence: f.state.sequence, hash: f.state.headHash, checkpointId: f.checkpointId }) }; // CHANGE
    const controller = createCoordinatorController({ canvas: f.canvas, deviceId: 'A', keys: f.pairs.A, store, writeAtomic, writeImmutable }); // CHANGE
    const filename = path.join(folder, '.trellis/collaboration-v6/coordination/offers/A.json'), devices = new Set(['B']); // CHANGE
    assert.equal((await controller.requestHandoff(devices, 'B')).pending, true); // CHANGE
    const first = await fs.readFile(filename, 'utf8'); // CHANGE
    assert.equal((await controller.requestHandoff(devices, 'B')).pending, true); // CHANGE
    assert.equal(await fs.readFile(filename, 'utf8'), first); // CHANGE
    assert.equal(checkpoints, 1); // CHANGE
    assert.equal(controller.status().draining, true); // CHANGE
    f.state.sequence++; f.state.headHash = digest('new accepted key wrap'); // CHANGE
    assert.equal((await controller.requestHandoff(devices, 'B')).pending, true); // CHANGE
    assert.notEqual(await fs.readFile(filename, 'utf8'), first); // CHANGE
    assert.equal(checkpoints, 2); // CHANGE
}); // CHANGE


test('seed request succession requires support for recovering the accepted original intent', () => { // CHANGE
    const f = fixture(); f.state.seedRequestProtocol = 1; // CHANGE
    assert.deepEqual(requiredCoordinatorExtensions({ seedRequestProtocol: 1 }), { communityMembership: 1, fieldProcessing: 1, seedRequests: 1, seedRequestRecovery: 1 }); // CHANGE
    const transition = f.transition('B'), extensions = { ...transition.payload.readiness.payload.extensions }; delete extensions.seedRequestRecovery; // CHANGE
    const unsupported = signRecord({ ...transition.payload, readiness: signRecord({ ...transition.payload.readiness.payload, extensions }, f.pairs.B.privateKey) }, f.pairs.A.privateKey); // CHANGE
    assert.throws(() => verifyCoordinatorTransition(unsupported, f), /required coordinator extensions/); // CHANGE
    assert.equal(verifyCoordinatorTransition(transition, f).deviceId, 'B'); // CHANGE
}); // CHANGE


/** A long domain read must not turn a live, verified coordinator into an exceptional takeover candidate. */ // CHANGE
test('independent signed heartbeats prevent takeover while the coordinator domain queue is blocked', async t => { // CHANGE
    const fs = await import('node:fs/promises'), os = await import('node:os'), path = await import('node:path'); // CHANGE
    const { createCoordinatorController } = await import('../src/main/trellis-coordinator-controller.js'); // CHANGE
    const { writeAtomic, writeImmutable } = await import('../src/main/trellis-syncthing-service.js'); // CHANGE
    const f = fixture(), folder = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-heartbeat-regression-')); f.canvas.folderPath = folder; // CHANGE
    t.after(async () => { assert.equal(path.dirname(folder), path.resolve(os.tmpdir())); assert.ok(path.basename(folder).startsWith('trellis-heartbeat-regression-')); await fs.rm(folder, { recursive: true, force: true }); }); // CHANGE
    let clock = 0, blocked = false, release, entered; const gate = new Promise(resolve => { release = resolve; }), waiting = new Promise(resolve => { entered = resolve; }); // CHANGE
    const store = { peek: () => f.state, snapshot: async () => { if (blocked) { entered(); await gate; } return f.state; }, coordinationPosition: async () => ({ checkpointId: f.checkpointId }), coordinatorReadiness: async () => { throw new Error('A live coordinator must not be replaced.'); } }; // CHANGE
    const owner = createCoordinatorController({ canvas: f.canvas, deviceId: 'A', keys: f.pairs.A, store, writeAtomic, writeImmutable, monotonic: () => clock }); // CHANGE
    const peer = createCoordinatorController({ canvas: { ...f.canvas }, deviceId: 'B', keys: f.pairs.B, store: { ...store, snapshot: async () => f.state }, writeAtomic, writeImmutable, monotonic: () => clock }); // CHANGE
    await owner.tick(); await peer.tick(); await owner.pulse(); await peer.pulse(); assert.equal((await peer.tick()).available, true); // CHANGE
    blocked = true; const processing = owner.tick(); await waiting; // CHANGE
    try { // CHANGE
        for (let index = 0; index < 15; index++) { // CHANGE
            clock += 5000; await peer.pulse(); await owner.pulse(); await peer.pulse(); // CHANGE
            assert.equal((await peer.tick()).available, true); // CHANGE
        } // CHANGE
        assert.equal(f.canvas.coordinatorDeviceId, 'A'); // CHANGE
    } finally { release(); await processing; } // CHANGE
}); // CHANGE


test('heartbeat caching retains custom accepted coordinator eligibility facts', async t => { // CHANGE
    const fs = await import('node:fs/promises'), os = await import('node:os'), path = await import('node:path'); // CHANGE
    const { createCoordinatorController } = await import('../src/main/trellis-coordinator-controller.js'); // CHANGE
    const { writeAtomic, writeImmutable } = await import('../src/main/trellis-syncthing-service.js'); // CHANGE
    const f = fixture(), folder = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-scope-heartbeat-')); f.canvas.folderPath = folder; // CHANGE
    t.after(async () => { assert.equal(path.dirname(folder), path.resolve(os.tmpdir())); assert.ok(path.basename(folder).startsWith('trellis-scope-heartbeat-')); await fs.rm(folder, { recursive: true, force: true }); }); // CHANGE
    const state = { ...f.state, state: { administrators: ['A'] } }; let reads = 0; // CHANGE
    const store = { snapshot: async () => { reads++; return state; }, coordinationPosition: async () => ({ checkpointId: f.checkpointId }) }; // CHANGE
    const controller = createCoordinatorController({ canvas: f.canvas, deviceId: 'A', keys: f.pairs.A, store, writeAtomic, writeImmutable, candidatesFor: accepted => f.canvas.members.filter(member => accepted.state.administrators.includes(member.userId)) }); // CHANGE
    await controller.tick(); await controller.pulse(); assert.equal(reads, 1); assert.equal(controller.status().available, true); // CHANGE
}); // CHANGE

test('accepted CSA seasons require enforcing successors for private enrollment and recovery decisions', () => { // NEW
    const f = fixture(); f.state.csaSeasonProtocol = 1;
    assert.deepEqual(requiredCoordinatorExtensions(f.state).csaSeasons, 2); // CHANGE: compact-contact routing requires an enforcing successor.
    const transition = f.transition('B'), extensions = { ...transition.payload.readiness.payload.extensions }; delete extensions.csaSeasons;
    const unsupported = signRecord({ ...transition.payload, readiness: signRecord({ ...transition.payload.readiness.payload, extensions }, f.pairs.B.privateKey) }, f.pairs.A.privateKey);
    assert.throws(() => verifyCoordinatorTransition(unsupported, f), /required coordinator extensions/);
    assert.equal(verifyCoordinatorTransition(transition, f).deviceId, 'B');
});

test('CSA handoff rejects a predecessor client that cannot route compact retained contacts', () => { // NEW
    const f = fixture(); f.state.csaSeasonProtocol = 1; const transition = f.transition('B'); // NEW
    const extensions = { ...transition.payload.readiness.payload.extensions, csaSeasons: 1 }; // NEW
    const unsupported = signRecord({ ...transition.payload, readiness: signRecord({ ...transition.payload.readiness.payload, extensions }, f.pairs.B.privateKey) }, f.pairs.A.privateKey); // NEW
    assert.throws(() => verifyCoordinatorTransition(unsupported, f), /required coordinator extensions/); // NEW
    assert.equal(verifyCoordinatorTransition(transition, f).deviceId, 'B'); // NEW
}); // NEW

/** Transport scan backpressure must not serialize the nonce protocol behind HTTP work. */ // NEW
test('routine packet publication remains live while scan hints drain during shutdown', { timeout: 10000 }, async t => { // NEW
    const fs = await import('node:fs/promises'), os = await import('node:os'), path = await import('node:path'); // NEW
    const { createCoordinatorController } = await import('../src/main/trellis-coordinator-controller.js'); // NEW
    const { writeAtomic, writeImmutable } = await import('../src/main/trellis-syncthing-service.js'); // NEW
    const f = fixture(), folder = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-scan-backpressure-')); f.canvas.folderPath = folder; // NEW
    let release, started; const gate = new Promise(resolve => { release = resolve; }), entered = new Promise(resolve => { started = resolve; }); // NEW
    t.after(async () => { release(); assert.equal(path.dirname(folder), path.resolve(os.tmpdir())); await fs.rm(folder, { recursive: true, force: true }); }); // NEW
    const controller = createCoordinatorController({ canvas: f.canvas, deviceId: 'A', keys: f.pairs.A, store: { heartbeatState: () => f.state }, writeAtomic, writeImmutable, onPublish: async () => { started(); await gate; } }); // NEW
    const pulse = controller.pulse(); await entered; await pulse; let drained = false; // NEW: the old awaited scan path cannot finish this pulse.
    const draining = controller.flush().then(() => { drained = true; }); await Promise.resolve(); assert.equal(drained, false); // NEW
    release(); await draining; assert.equal(drained, true); // NEW
}); // NEW

/** Coordinator preferences cannot prevent a consented backup from downloading the state needed to prove readiness. */ // NEW
test('accepted community backup replicates while succession participation is disabled and readiness is pending', () => { // NEW
    const f = fixture(), approval = signRecord({ version: 1, kind: 'backup-approval', shareId: 'garden', diagramId: 'diagram', deviceId: 'A', communityId: 'community', generation: 'generation', role: 'community-coordinator', enabled: true }, f.pairs.A.privateKey); // NEW
    const acceptance = signRecord({ version: 1, kind: 'backup-acceptance', approvalHash: digest(canonical(approval)), deviceId: 'E', enabled: true, ready: false, revision: 1 }, f.pairs.E.privateKey); // NEW
    const consent = { approval, acceptance, eligible: true, role: { deviceId: 'E', publicKey: f.pairs.E.publicKey } }, state = { ...f.state, backupConsents: [consent], coordination: { policyRevision: 1, policy: { community: false, hosted: false, preset: 'availability' }, reports: {}, withdrawn: {} } }; // NEW
    const automatic = { ...state, coordination: { ...state.coordination, policyRevision: 0 } }; f.canvas.coordinationState = automatic.coordination; // NEW
    assert.equal(coordinatorCandidates(f.canvas, automatic.xml, automatic.backupConsents, automatic).some(peer => peer.deviceId === 'E'), true); // NEW
    assert.equal(coordinatorCandidates(f.canvas, automatic.xml, automatic.backupConsents).some(peer => peer.deviceId === 'E'), true); // NEW: initialized uptime cannot freeze the default before consent arrives.
    assert.deepEqual(backupReplicationPeers(f.canvas, state).map(peer => peer.deviceId), ['E']); // NEW
    assert.equal(coordinatorCandidates(f.canvas, state.xml, state.backupConsents, state).some(peer => peer.deviceId === 'E'), false); // NEW
    assert.deepEqual(backupReplicationPeers(f.canvas, { ...state, backupConsents: [{ ...consent, detached: true }] }), []); // NEW
    assert.deepEqual(backupReplicationPeers(f.canvas, { ...state, backupConsents: [{ ...consent, acceptance: signRecord(acceptance.payload, f.pairs.B.privateKey) }] }), []); // NEW
}); // NEW

test('cancelled directory summary requests release their slot when the monotonic clock is stalled', async t => { // NEW
    const fs = await import('node:fs/promises'), os = await import('node:os'), path = await import('node:path'), { createCoordinatorController } = await import('../src/main/trellis-coordinator-controller.js'), { writeAtomic, writeImmutable } = await import('../src/main/trellis-syncthing-service.js'); // NEW
    const f = fixture(), folder = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-summary-cancel-')); f.canvas.folderPath = folder; // NEW
    const store = { snapshot: async () => f.state, proofSummary: async () => {} }, controller = createCoordinatorController({ canvas: f.canvas, deviceId: 'B', keys: f.pairs.B, store, writeAtomic, writeImmutable, monotonic: () => 0 }); // NEW
    t.after(async () => { controller.cancel(); await controller.flush(); assert.equal(path.dirname(folder), path.resolve(os.tmpdir())); await fs.rm(folder, { recursive: true, force: true }); }); // NEW
    const request = { version: 1, scope: { kind: 'community', id: 'community' }, nonce: 'first', requesterDeviceId: 'B', operation: 'community-facts', intentHash: digest('intent') }, first = new AbortController(); // NEW
    const cancelled = controller.requestProofSummary(request, {}, { signal: first.signal }); first.abort(); // NEW
    const second = new AbortController(), retried = controller.requestProofSummary({ ...request, nonce: 'second' }, {}, { signal: second.signal }); setTimeout(() => second.abort(), 50); // NEW
    await Promise.all([assert.rejects(cancelled, { code: 'ABORT_ERR' }), assert.rejects(retried, { code: 'ABORT_ERR' })]); // NEW
}); // NEW
