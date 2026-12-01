/** Authorization tests use real Ed25519 signatures and an independently checked source view. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import crypto from 'node:crypto'; // NEW
import { createProofAuthority, signProofSummary } from '../src/main/trellis-proof-authority.js'; // NEW
import { signRecord } from '../src/main/trellis-share-protocol.js'; // NEW

function fixture() { // NEW
    const pair = crypto.generateKeyPairSync('ed25519'), keys = { privateKey: pair.privateKey, publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }) }; // NEW
    const scope = { kind: 'project', id: 'garden' }, ref = { version: 1, scope, kind: 'record', hash: 'a'.repeat(64), bytes: 100 }; // NEW
    let current = { epoch: 'initial-device', sequence: 3, hash: 'b'.repeat(64) }, summary = { mayEdit: true }, sourceSummary = summary, auditError, roleScope = scope; // NEW
    const role = async () => ({ scope: roleScope, deviceId: 'device', publicKey: keys.publicKey, epoch: current.epoch }); // NEW
    const options = { scope, requesterDeviceId: 'requester', verifyRole: role, readPosition: async () => current, verifySources: async () => { if (auditError) throw Object.assign(new Error('audit'), { code: auditError }); return { summary: sourceSummary }; } }; // NEW
    const authority = createProofAuthority(options); // NEW
    const fetchSummary = request => signProofSummary(request, { scope, deviceId: 'device', keys, verifyRole: role, readPosition: options.readPosition, summarize: async () => ({ sources: [ref], evidenceRoot: ref, summary }) }); // NEW
    return { authority, options, fetchSummary, keys, ref, scope, intent: { target: 'bed' }, setSource: value => { sourceSummary = value; }, setError: value => { auditError = value; }, setRole: value => { roleScope = value; }, move: () => { current = { ...current, sequence: current.sequence + 1 }; }, fallback: () => ({ sources: [ref], evidenceRoot: ref, position: current }) }; // NEW
} // NEW

test('fresh live summaries authorize exact intents and offline audit independently verifies sources', async () => { // NEW
    const f = fixture(), result = await f.authority.authorize({ operation: 'edit', intent: f.intent, fetchSummary: f.fetchSummary }); // NEW
    assert.equal(result.status, 'live-trusted'); assert.equal((await f.authority.audit(result.authorization)).status, 'independently-verified'); // NEW
    f.setError('PROOF_PENDING'); assert.equal((await f.authority.audit(result.authorization)).status, 'pending'); // NEW
    f.setError(null); f.setSource({ mayEdit: false }); assert.equal((await f.authority.audit(result.authorization)).code, 'PROOF_CONTRADICTION'); // NEW
    assert.equal(result.authorization.mode, 'live-trusted'); // NEW
}); // NEW

test('unavailability falls back while cryptographic failure never does', async () => { // NEW
    const f = fixture(), input = { operation: 'edit', intent: f.intent, fallback: f.fallback() }; // NEW
    const unavailable = () => { throw Object.assign(new Error('offline'), { code: 'COORDINATOR_UNAVAILABLE' }); }; // NEW
    assert.equal((await f.authority.authorize({ ...input, fetchSummary: unavailable })).status, 'independently-verified'); // NEW
    const invalid = async request => { const signed = await f.fetchSummary(request); signed.payload.summary.mayEdit = false; return signed; }; // NEW
    assert.equal((await f.authority.authorize({ ...input, fetchSummary: invalid })).status, 'invalid'); // NEW
    f.setError('PROOF_PENDING'); assert.equal((await f.authority.authorize({ ...input, fetchSummary: unavailable })).status, 'pending'); // NEW
}); // NEW

test('challenge replay, wrong intent, scope escalation and position changes are rejected', async () => { // NEW
    const f = fixture(), request = f.authority.challenge('edit', f.intent), response = await f.fetchSummary(request); // NEW
    assert.equal((await f.authority.verifyLive(response, request)).status, 'live-trusted'); // NEW
    await assert.rejects(f.authority.verifyLive(response, request), { code: 'PROOF_REPLAY' }); // NEW
    const wrong = async request => { const response = await f.fetchSummary(request); return signRecord({ ...response.payload, operation: 'delete' }, f.keys.privateKey); }; // NEW
    assert.equal((await f.authority.authorize({ operation: 'edit', intent: f.intent, fetchSummary: wrong })).code, 'PROOF_SCOPE'); // NEW
    const moved = async request => { const response = await f.fetchSummary(request); f.move(); return response; }; // NEW
    const changed = await f.authority.authorize({ operation: 'edit', intent: f.intent, fetchSummary: moved }); assert.equal(changed.code, 'PROOF_POSITION_CHANGED'); assert.equal(changed.status, 'pending'); // CHANGE: a new accepted position needs a fresh response rather than contradicting retained history.
    f.setRole({ kind: 'community', id: 'garden' }); // NEW
    const result = await f.authority.authorize({ operation: 'edit', intent: f.intent, fetchSummary: f.fetchSummary }); // NEW
    assert.notEqual(result.status, 'live-trusted'); // NEW
}); // NEW

test('historical authorization cannot substitute sources after a live decision', async () => { // NEW
    const f = fixture(), result = await f.authority.authorize({ operation: 'edit', intent: f.intent, fetchSummary: f.fetchSummary }); // NEW
    const substituted = structuredClone(result.authorization); substituted.sources[0].hash = 'd'.repeat(64); // NEW
    assert.equal((await f.authority.audit(substituted)).status, 'invalid'); // NEW
}); // NEW

test('expired summaries fail and a coordinator timeout can use independently verified sources', async () => { // NEW
    const f = fixture(); let clock = 0; // NEW
    const authority = createProofAuthority({ ...f.options, monotonic: () => clock, timeoutMs: 5 }); // NEW
    const request = authority.challenge('edit', f.intent), response = await f.fetchSummary(request); clock = 6; // NEW
    await assert.rejects(authority.verifyLive(response, request), { code: 'PROOF_REPLAY' }); // NEW
    let signal; const result = await authority.authorize({ operation: 'edit', intent: f.intent, fetchSummary: async (_request, options) => { signal = options.signal; return new Promise(() => {}); }, fallback: f.fallback() }); // CHANGE
    assert.equal(result.status, 'independently-verified'); assert.equal(signal.aborted, true); // CHANGE: timeout cancels the transport slot even when the supplied monotonic clock does not advance.
}); // NEW

test('unavailable local evidence storage remains pending and cannot become a contradiction fence', async () => { // NEW
    const f = fixture(), live = await f.authority.authorize({ operation: 'edit', intent: f.intent, fetchSummary: f.fetchSummary }); // NEW
    for (const code of ['ENOSPC', 'EIO', 'EACCES']) { // NEW
        const authority = createProofAuthority({ ...f.options, verifySources: async () => { throw Object.assign(new Error('Evidence storage is unavailable.'), { code }); } }); // NEW
        const result = await authority.audit(live.authorization); assert.equal(result.status, 'pending'); assert.equal(result.code, code); // NEW
    } // NEW
}); // NEW
