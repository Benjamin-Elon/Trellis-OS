/** Independent final gate composes raw save, interaction, peer and native integration evidence. */ // NEW
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), vm = require('node:vm'); // NEW
const { verifyRuntime } = require('./check-coordinator-qualification.cjs'); // NEW
const { verifySavingRedesign } = require('./check-saving-redesign-qualification.cjs'); // NEW
const read = filename => JSON.parse(fs.readFileSync(filename, 'utf8')); // NEW
const hash = filename => crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex'); // NEW
const fail = message => { throw Error('Collaboration qualification remains closed: ' + message); }; // NEW
/** Validate and recompute a five-sample mean without mutating captured evidence. */ // CHANGE
function slowestThreeMean(samples, maximum, name) { // CHANGE
    if (!Array.isArray(samples) || samples.length !== 5 || samples.some(value => !Number.isFinite(value) || value < 0)) fail('Five finite nonnegative ' + name + ' samples are required.'); // CHANGE
    const mean = samples.slice().sort((a, b) => b - a).slice(0, 3).reduce((sum, value) => sum + value, 0) / 3; // CHANGE
    if (mean > maximum) fail(name + ' slowest-three mean exceeded its limit.'); // CHANGE
    return mean; // CHANGE
} // CHANGE
const integrationCases = Object.freeze(['duplicate-reordered', 'missing-dependencies', 'revoked-authority', 'invitation-expiry', 'storage-restarts', 'competing-takeovers', 'returning-incumbent', 'eligibility-loss', 'backup-withdrawal', 'stale-checkpoints', 'forged-transitions', 'clock-skew', 'reconciliation-crashes', 'native-quit', 'registration-cutover', 'history-independence', 'proof-integrity', 'proof-trust-audit', 'proof-growth']); // NEW
/** Summary booleans cannot substitute for raw sender-clock and coordinator-execution measurements. */ // NEW
function verifyPeerWorkload(result, run, sourceRoot) { // NEW
    if (run.gardenProtocol !== 6 || result.complete !== true || result.accepted !== true || result.pilot !== false || result.sampleCount !== 5 || result.statistic !== 'slowest-three-mean' || result.gardenProtocol !== 6 || result.recordCount !== run.edits || path.resolve(result.sourceRoot || '.') !== path.resolve(sourceRoot) || result.transport !== 'syncthing' || result.isolatedProfiles !== true || result.clock !== 'sender-monotonic' || result.coordinatorExecutionClock !== 'real' || result.historyIndependent !== true || result.archiveAudit?.archiveScans !== 0 || result.archiveAudit?.historicalRecordsRead !== 0 || result.cleanup?.confirmed !== true || result.receipts?.length !== 5 || new Set(result.receipts.map(receipt => receipt?.id)).size !== 5 || result.receipts.some(receipt => receipt?.verified !== true || !Number.isSafeInteger(receipt.sequence) || receipt.sequence < 1 || !/^[a-f0-9]{64}$/.test(receipt.hash))) fail('Missing complete native peer workload.'); // NEW
    if (!result.environment?.platform || !result.environment.arch || !result.environment.cpu || !result.environment.syncthingVersion || !result.environment.network) fail('Peer environment must identify the real controlled network and runtime.'); // NEW
    return { slowestThreeMeanMs: slowestThreeMean(result.samples, 10000, 'peer acceptance'), coordinatorSlowestThreeMeanMs: slowestThreeMean(result.coordinatorExecutionSamples, 5000, 'coordinator execution') }; // CHANGE
} // NEW
function verifyPeerQualification(project, filename) { // NEW
    const summary = read(filename), sourceRoot = path.resolve(summary.sourceRoot || '.'); // NEW
    if (summary.complete !== true || summary.accepted !== true || summary.pilot !== false || summary.sampleCount !== 5 || summary.statistic !== 'slowest-three-mean' || summary.requestedCampaigns !== 1 || JSON.stringify(summary.protocols) !== '[6]' || JSON.stringify(summary.editCounts) !== '[0,10000]' || summary.runs?.length !== 2) fail('Both native peer workloads must pass.'); // NEW
    const expected = new Set([1].flatMap(repetition => [0, 10000].map(edits => '6/' + repetition + '/' + edits))); // NEW
    for (const run of summary.runs) { if (!expected.delete(run.gardenProtocol + '/' + run.campaignIndex + '/' + run.edits) || run.exitCode !== 0 || run.qualified !== true || hash(run.resultFile) !== run.resultHash) fail('Missing, changed or failed peer workload.'); verifyPeerWorkload(read(run.resultFile), run, sourceRoot); } // NEW
    const candidateHash = verifyRuntime(project, sourceRoot); if (candidateHash !== summary.candidateHash) fail('Peer candidate identity changed.'); return { accepted: true, candidateHash, workloads: 2 }; // NEW
} // NEW
/** Native and packaging records must retain their actual child report and log for the same frozen candidate. */ // NEW
function verifyIntegration(project, filename, candidateHash) { // NEW
    const report = read(filename); // NEW
    if (report.complete !== true || report.accepted !== true || report.pilot !== false || report.candidateHash !== candidateHash || verifyRuntime(project, path.resolve(report.sourceRoot || '.')) !== candidateHash || !Array.isArray(report.runs)) fail('Integration evidence does not cover the complete candidate.'); // NEW
    const required = new Set([...integrationCases.map(name => 'correctness/' + name), ...['win32', 'darwin', 'linux'].map(platform => 'native/' + platform), ...['win32/x64', 'win32/arm64', 'darwin/x64', 'darwin/arm64', 'linux/x64', 'linux/arm64'].map(target => 'packaging/' + target), 'repository/release-checks']); // NEW
    for (const run of report.runs) { // NEW
        const key = run.kind + '/' + run.name; if (!required.has(key)) fail('Unexpected or duplicated integration evidence: ' + key); // NEW
        if (run.exitCode !== 0 || run.resultHash !== hash(run.resultFile) || run.logHash !== hash(run.logFile)) fail('Failed or changed integration evidence: ' + key); // NEW
        const raw = read(run.resultFile); if (raw.candidateHash !== candidateHash || raw.complete !== true || raw.accepted !== true || raw.kind !== run.kind || raw.name !== run.name || raw.failed !== 0 || raw.skipped !== 0 || !Number.isSafeInteger(raw.passed) || raw.passed < 1 || !raw.environment?.platform || !raw.environment.arch) fail('Incomplete raw integration evidence: ' + key); // NEW
        if (run.kind === 'native' && raw.environment.platform !== run.name || run.kind === 'packaging' && raw.environment.platform + '/' + raw.environment.arch !== run.name) fail('Platform identity mismatch: ' + key); // NEW
        required.delete(key); // NEW
    } // NEW
    if (required.size) fail('Missing integration evidence: ' + [...required].join(', ')); // NEW
    return { accepted: true, candidateHash, runs: report.runs.length }; // NEW
} // NEW
function verifyCollaborationRelease(project, manifestFile) { // NEW
    const manifest = read(manifestFile); if (manifest.complete !== true || manifest.pilot !== false) fail('A complete non-pilot release manifest is required.'); // NEW
    const saving = verifySavingRedesign(project, manifest.saves, manifest.interactions), peers = verifyPeerQualification(project, manifest.peers); // NEW
    if (saving.saves.candidateHash !== peers.candidateHash || manifest.candidateHash !== peers.candidateHash) fail('All performance evidence must identify the exact same candidate.'); // NEW
    const context = {}; vm.runInNewContext(fs.readFileSync(path.join(project, 'drawio/src/main/webapp/js/trellis-sync-contract.js'), 'utf8'), context); const contract = context.TrellisSyncContract; // NEW
    if (contract.garden !== 6 || contract.community !== 3 || Object.keys(contract.capabilities).length !== 5 || Object.values(contract.capabilities).some(value => value !== true)) fail('The qualified candidate must enable every collaboration capability together.'); // NEW
    const integration = verifyIntegration(project, manifest.integration, peers.candidateHash); // NEW
    if (manifest.referenceEnvironment?.platform !== 'win32' || manifest.referenceEnvironment.arch !== 'x64') fail('The full-performance reference must be Windows x64.'); // NEW
    return { accepted: true, candidateHash: peers.candidateHash, saving, peers, integration }; // NEW
} // NEW
if (require.main === module) { try { if (process.argv.length !== 3) fail('Supply the final collaboration manifest.'); console.log(JSON.stringify(verifyCollaborationRelease(path.resolve(__dirname, '..'), path.resolve(process.argv[2])), null, 2)); } catch (error) { console.error(error.message); process.exitCode = 1; } } // NEW
module.exports = { verifyPeerWorkload, verifyPeerQualification, verifyIntegration, verifyCollaborationRelease, integrationCases }; // NEW
