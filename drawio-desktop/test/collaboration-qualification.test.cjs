/** Peer and final acceptance use independent raw evidence, never producer success flags alone. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'); // NEW
const { verifyPeerWorkload, verifyCollaborationRelease } = require('../scripts/check-collaboration-qualification.cjs'); // NEW
function workload() { // NEW
    return { complete: true, accepted: true, pilot: false, sampleCount: 5, statistic: 'slowest-three-mean', gardenProtocol: 6, recordCount: 10000, sourceRoot: path.resolve('candidate'), transport: 'syncthing', isolatedProfiles: true, clock: 'sender-monotonic', coordinatorExecutionClock: 'real', historyIndependent: true, archiveAudit: { archiveScans: 0, historicalRecordsRead: 0 }, cleanup: { confirmed: true }, samples: Array(5).fill(10000), coordinatorExecutionSamples: Array(5).fill(5000), receipts: Array.from({ length: 5 }, (_, index) => ({ id: 'edit-' + index, sequence: index + 1, hash: 'a'.repeat(64), verified: true })), environment: { platform: 'win32', arch: 'x64', cpu: 'recorded CPU', syncthingVersion: '2.1.6', network: 'isolated loopback TCP' } }; // NEW
} // NEW
const verify = result => verifyPeerWorkload(result, { gardenProtocol: 6, edits: 10000 }, path.resolve('candidate')); // NEW
test('peer and coordinator slowest-three limits qualify independently', () => { // CHANGE
    const raw = workload(); raw.samples = [1, 9000.25, 12000, 2, 8999.75]; raw.coordinatorExecutionSamples = [1, 5000, 2, 5000, 5000]; // CHANGE
    raw.slowestThreeMeanMs = 999999; const original = raw.samples.slice(), result = verify(raw); // CHANGE
    assert.equal(result.slowestThreeMeanMs, 10000); assert.equal(result.coordinatorSlowestThreeMeanMs, 5000); assert.deepEqual(raw.samples, original); // CHANGE
}); // CHANGE
for (const [name, change] of [ // NEW
    ['peer latency', raw => { raw.samples[3] = raw.samples[4] = 10001; }], ['coordinator execution', raw => { raw.coordinatorExecutionSamples[3] = raw.coordinatorExecutionSamples[4] = 5001; }], // NEW
    ['extra samples', raw => raw.samples.push(1)], ['negative samples', raw => { raw.samples[0] = -1; }], ['old count', raw => { raw.sampleCount = 30; }], ['old statistic', raw => { raw.statistic = 'p95'; }], ['missing statistic', raw => { delete raw.statistic; }], ['missing samples', raw => raw.samples.pop()], ['nonnumeric samples', raw => { raw.samples[0] = '100'; }], ['non-finite samples', raw => { raw.samples[0] = Infinity; }], // NEW
    ['unverified receipt', raw => { raw.receipts[0].verified = false; }], ['duplicate receipt', raw => { raw.receipts[1] = raw.receipts[0]; }], ['incomplete cleanup', raw => { raw.cleanup.confirmed = false; }], // NEW
    ['historical reads', raw => { raw.archiveAudit.historicalRecordsRead = 1; }], ['archive scans', raw => { raw.archiveAudit.archiveScans = 1; }], ['pilot evidence', raw => { raw.pilot = true; }], // NEW
    ['unsupported protocol', raw => { raw.gardenProtocol = 4; }], ['source mismatch', raw => { raw.sourceRoot = 'changed'; }], ['missing environment', raw => { delete raw.environment.network; }], // NEW
    ['wrong transport', raw => { raw.transport = 'mock'; }], ['wall clock substitution', raw => { raw.clock = 'wall'; }] // NEW
]) test('peer gate rejects ' + name, () => { const raw = workload(); change(raw); assert.throws(() => verify(raw), /remains closed/); }); // NEW
test('a final manifest cannot waive incomplete evidence', () => { const fs = require('node:fs'), os = require('node:os'), root = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-final-gate-')); try { const filename = path.join(root, 'final.json'); fs.writeFileSync(filename, JSON.stringify({ complete: false, pilot: false })); assert.throws(() => verifyCollaborationRelease(root, filename), /complete non-pilot/); } finally { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); fs.rmSync(root, { recursive: true, force: true }); } }); // NEW

test('peer resume rejects obsolete sampling and repetition policies', () => { // CHANGE
    const { verifyResumePolicy } = require('../scripts/benchmark-peer-saves.cjs'); // CHANGE
    const prior = { pilot: false, sampleCount: 5, statistic: 'slowest-three-mean', requestedCampaigns: 1, protocols: [6], editCounts: [0, 10000], runs: [] }; // CHANGE
    verifyResumePolicy(prior, false); // CHANGE
    for (const changed of [{ sampleCount: 10 }, { sampleCount: 30 }, { statistic: 'p95' }, { statistic: undefined }, { requestedCampaigns: 3 }, { pilot: true }, { runs: null }]) assert.throws(() => verifyResumePolicy({ ...prior, ...changed }, false), /compatible/); // CHANGE
    assert.throws(() => verifyResumePolicy(prior, true), /compatible/); // CHANGE
}); // CHANGE

/** Build a small complete source-bound peer campaign for independent matrix and digest checks. */ // CHANGE
async function peerCampaign(t) { // CHANGE
    const fs = require('node:fs'), os = require('node:os'), crypto = require('node:crypto'); // CHANGE
    const { captureSources } = require('./helpers/responsiveness-sources.cjs'), { verifyRuntime } = require('../scripts/check-coordinator-qualification.cjs'); // CHANGE
    const project = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-peer-gate-')); // CHANGE
    t.after(() => { assert.equal(path.dirname(project), path.resolve(os.tmpdir())); fs.rmSync(project, { recursive: true, force: true }); }); // CHANGE
    for (const directory of ['src/main', 'drawio/src/main/webapp/js', 'drawio/src/main/webapp/plugins/garden_planner_plugins', 'drawio/src/main/webapp/mxgraph', 'test/helpers', 'scripts']) fs.mkdirSync(path.join(project, directory), { recursive: true }); // CHANGE
    for (const filename of ['package.json', 'package-lock.json', 'drawio/src/main/webapp/index.html', 'drawio/src/main/webapp/mxgraph/mxClient.js']) fs.writeFileSync(path.join(project, filename), 'fixture'); // CHANGE
    const sourceRoot = captureSources(project, path.join(project, 'frozen')), summary = { complete: true, accepted: true, pilot: false, sampleCount: 5, statistic: 'slowest-three-mean', requestedCampaigns: 1, protocols: [6], editCounts: [0, 10000], sourceRoot, candidateHash: verifyRuntime(project, sourceRoot), runs: [] }; // CHANGE
    for (const edits of [0, 10000]) { const resultFile = path.join(project, edits + '.json'); fs.writeFileSync(resultFile, JSON.stringify({ ...workload(), sourceRoot, recordCount: edits })); summary.runs.push({ gardenProtocol: 6, campaignIndex: 1, edits, exitCode: 0, qualified: true, resultFile, resultHash: crypto.createHash('sha256').update(fs.readFileSync(resultFile)).digest('hex') }); } // CHANGE
    const filename = path.join(project, 'summary.json'), persist = () => fs.writeFileSync(filename, JSON.stringify(summary)); persist(); return { project, summary, filename, persist }; // CHANGE
} // CHANGE
test('both fresh and historical peer workloads qualify once', async t => { // CHANGE
    const f = await peerCampaign(t); assert.equal(require('../scripts/check-collaboration-qualification.cjs').verifyPeerQualification(f.project, f.filename).workloads, 2); // CHANGE
}); // CHANGE
for (const [name, change] of [ // CHANGE
    ['missing workload', summary => summary.runs.pop()], ['duplicate workload', summary => { summary.runs[1] = summary.runs[0]; }], ['extra workload', summary => summary.runs.push(summary.runs[0])], // CHANGE
    ['old statistic', summary => { summary.statistic = 'p95'; }], ['old count', summary => { summary.sampleCount = 30; }], ['old repetitions', summary => { summary.requestedCampaigns = 3; }], // CHANGE
    ['wrong campaign', summary => { summary.runs[0].campaignIndex = 2; }], ['missing candidate', summary => { delete summary.candidateHash; }], // CHANGE
    ['changed raw evidence', summary => { require('node:fs').appendFileSync(summary.runs[0].resultFile, ' '); }] // CHANGE
]) test('peer campaign rejects ' + name, async t => { const f = await peerCampaign(t); change(f.summary); f.persist(); assert.throws(() => require('../scripts/check-collaboration-qualification.cjs').verifyPeerQualification(f.project, f.filename), /remains closed/); }); // CHANGE

/** Fresh proof formats cannot qualify from the old integration matrix alone. */ // NEW
test('release integration requires proof integrity, trust audit and growth evidence', async t => { // NEW
    const f = await peerCampaign(t), fs = require('node:fs'), crypto = require('node:crypto'), { integrationCases, verifyIntegration } = require('../scripts/check-collaboration-qualification.cjs'), digest = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); // NEW
    const keys = [...integrationCases.map(name => ['correctness', name]), ...['win32', 'darwin', 'linux'].map(name => ['native', name]), ...['win32/x64', 'win32/arm64', 'darwin/x64', 'darwin/arm64', 'linux/x64', 'linux/arm64'].map(name => ['packaging', name]), ['repository', 'release-checks']]; // NEW
    const report = { complete: true, accepted: true, pilot: false, candidateHash: f.summary.candidateHash, sourceRoot: f.summary.sourceRoot, runs: [] }, filename = path.join(f.project, 'integration.json'); // NEW
    for (const [kind, name] of keys) { const stem = kind + '-' + name.replaceAll('/', '-'), resultFile = path.join(f.project, stem + '.json'), logFile = path.join(f.project, stem + '.log'), [platform, arch = 'x64'] = kind === 'native' || kind === 'packaging' ? name.split('/') : ['win32', 'x64']; fs.writeFileSync(resultFile, JSON.stringify({ complete: true, accepted: true, failed: 0, skipped: 0, passed: 1, kind, name, candidateHash: f.summary.candidateHash, environment: { platform, arch } })); fs.writeFileSync(logFile, 'unit fixture'); report.runs.push({ kind, name, resultFile, logFile, resultHash: digest(resultFile), logHash: digest(logFile), exitCode: 0 }); } // NEW
    fs.writeFileSync(filename, JSON.stringify(report)); assert.equal(verifyIntegration(f.project, filename, f.summary.candidateHash).accepted, true); // NEW
    for (const name of ['proof-integrity', 'proof-trust-audit', 'proof-growth']) { assert.ok(integrationCases.includes(name)); fs.writeFileSync(filename, JSON.stringify({ ...report, runs: report.runs.filter(run => run.name !== name) })); assert.throws(() => verifyIntegration(f.project, filename, f.summary.candidateHash), /Missing integration evidence/); } // NEW
}); // NEW
