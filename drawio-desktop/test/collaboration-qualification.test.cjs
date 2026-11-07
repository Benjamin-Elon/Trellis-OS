/** Peer and final acceptance use independent raw evidence, never producer success flags alone. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'); // NEW
const { verifyPeerWorkload, verifyCollaborationRelease } = require('../scripts/check-collaboration-qualification.cjs'); // NEW
function workload() { // NEW
    return { complete: true, accepted: true, pilot: false, sampleCount: 30, gardenProtocol: 5, recordCount: 10000, sourceRoot: path.resolve('candidate'), transport: 'syncthing', isolatedProfiles: true, clock: 'sender-monotonic', coordinatorExecutionClock: 'real', historyIndependent: true, archiveAudit: { archiveScans: 0, historicalRecordsRead: 0 }, cleanup: { confirmed: true }, samples: Array(30).fill(10000), coordinatorExecutionSamples: Array(30).fill(5000), receipts: Array.from({ length: 30 }, (_, index) => ({ id: 'edit-' + index, sequence: index + 1, hash: 'a'.repeat(64), verified: true })), environment: { platform: 'win32', arch: 'x64', cpu: 'recorded CPU', syncthingVersion: '2.1.6', network: 'isolated loopback TCP' } }; // NEW
} // NEW
const verify = result => verifyPeerWorkload(result, { gardenProtocol: 5, edits: 10000 }, path.resolve('candidate')); // NEW
test('peer and coordinator p95 boundaries qualify independently', () => { assert.equal(verify(workload()).p95, 10000); const raw = workload(); raw.samples[29] = 20000; assert.equal(verify(raw).p95, 10000); }); // NEW
for (const [name, change] of [ // NEW
    ['peer latency', raw => { raw.samples[28] = raw.samples[29] = 10001; }], ['coordinator execution', raw => { raw.coordinatorExecutionSamples[28] = raw.coordinatorExecutionSamples[29] = 5001; }], // NEW
    ['missing samples', raw => raw.samples.pop()], ['nonnumeric samples', raw => { raw.samples[0] = '100'; }], ['non-finite samples', raw => { raw.samples[0] = Infinity; }], // NEW
    ['unverified receipt', raw => { raw.receipts[0].verified = false; }], ['duplicate receipt', raw => { raw.receipts[1] = raw.receipts[0]; }], ['incomplete cleanup', raw => { raw.cleanup.confirmed = false; }], // NEW
    ['historical reads', raw => { raw.archiveAudit.historicalRecordsRead = 1; }], ['archive scans', raw => { raw.archiveAudit.archiveScans = 1; }], ['pilot evidence', raw => { raw.pilot = true; }], // NEW
    ['unsupported protocol', raw => { raw.gardenProtocol = 4; }], ['source mismatch', raw => { raw.sourceRoot = 'changed'; }], ['missing environment', raw => { delete raw.environment.network; }], // NEW
    ['wrong transport', raw => { raw.transport = 'mock'; }], ['wall clock substitution', raw => { raw.clock = 'wall'; }] // NEW
]) test('peer gate rejects ' + name, () => { const raw = workload(); change(raw); assert.throws(() => verify(raw), /remains closed/); }); // NEW
test('a final manifest cannot waive incomplete evidence', () => { const fs = require('node:fs'), os = require('node:os'), root = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-final-gate-')); try { const filename = path.join(root, 'final.json'); fs.writeFileSync(filename, JSON.stringify({ complete: false, pilot: false })); assert.throws(() => verifyCollaborationRelease(root, filename), /complete non-pilot/); } finally { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); fs.rmSync(root, { recursive: true, force: true }); } }); // NEW
