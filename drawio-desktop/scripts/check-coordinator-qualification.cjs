/** Fail closed unless the complete production campaign qualifies the exact current runtime sources. */ // NEW
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'); // NEW
const { sourceInventory, verifySources } = require('../test/helpers/responsiveness-sources.cjs'); // CHANGE
const operations = ['manual', 'autosave', 'overlap', 'unchanged', 'refresh', 'checkpoint', 'invitation']; // NEW
const fail = message => { throw new Error('Coordinator qualification remains closed: ' + message); }; // NEW
const read = filename => JSON.parse(fs.readFileSync(filename, 'utf8')); // NEW
const hash = filename => crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex'); // NEW

/** Compare inventories as well as hashes so new, unmeasured production code cannot pass an older gate. */ // NEW
function verifyRuntime(project, sourceRoot) { // NEW
    verifySources(sourceRoot); // NEW: unlisted additions to the frozen candidate cannot enter measurement.
    const manifest = read(path.join(sourceRoot, 'manifest.json')), current = sourceInventory(project); // CHANGE: policy additions, removals and edits invalidate the same candidate as runtime drift.
    const normalized = new Map(Object.entries(manifest).map(([relative, digest]) => [relative.replaceAll('\\', '/'), digest])); // NEW
    if (normalized.size !== current.size) fail('Runtime source inventory changed.'); // NEW
    for (const [relative, filename] of current) { // NEW
        const expected = normalized.get(relative); // NEW
        if (!expected || hash(filename) !== expected) fail('Runtime source changed: ' + relative); // CHANGE: frozen bytes were verified together with their complete inventory above.
    } // NEW
    return crypto.createHash('sha256').update(JSON.stringify([...normalized].sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0))).digest('hex'); // NEW: portable candidate identity excludes the checkout path and manifest formatting.
} // NEW

/** Validate scheduling separately from real execution, including strict legacy all-real reports. */ // NEW
function verifyAutosaveTiming(workload, expectedMode = 'real') { // NEW
    const invalid = () => fail('Autosave did not preserve its scheduling and automatic execution.'); // NEW
    if (!['real', 'split'].includes(expectedMode) || workload.rendererTimings?.filter(item => item.phase === 'save queue' && item.automatic === true).length !== 30) invalid(); // NEW
    const timing = workload.autosaveTiming; // NEW
    if (timing === undefined) { // NEW
        if (expectedMode !== 'real' || !Array.isArray(workload.autosaveScheduling) || workload.autosaveScheduling.length !== 30 || workload.autosaveScheduling.some(value => !Number.isFinite(value) || value < 20000)) invalid(); // NEW
        return; // NEW: historical evidence keeps its original strict wall-clock requirements.
    } // NEW
    if (!timing || timing.version !== 1 || timing.mode !== expectedMode || workload.autosaveScheduling !== undefined || !Array.isArray(timing.records) || timing.records.length !== 30) invalid(); // NEW
    timing.records.forEach((record, index) => { // NEW
        const controlled = expectedMode === 'split' && index > 0; // NEW
        if (!record || record.sampleIndex !== index || record.mode !== (controlled ? 'controlled' : 'real') || !Number.isFinite(record.wallWaitMs) || record.wallWaitMs < (controlled ? 0 : 20000) || record.quietAdvanceMs !== (controlled ? 20000 : 0) || !Number.isFinite(record.remainingBeforeMs) || record.remainingBeforeMs <= 0 || record.remainingBeforeMs > 20000 || record.remainingAfterMs !== 0 || record.executionAdvanceMs !== 0) invalid(); // NEW
    }); // NEW
} // NEW

/** Re-evaluate raw samples instead of trusting summary booleans or precomputed p95 values. */ // NEW
function verifyWorkload(result, run, sourceRoot) { // NEW
    const workload = result.cases?.[0]; // NEW
    if (!result.complete || !result.accepted || result.suspended || result.sampleCount !== 30 || result.recordCount !== run.edits || result.cases?.length !== 1 || path.resolve(result.sourceRoot) !== sourceRoot || workload?.gardenProtocol !== run.gardenProtocol || workload?.mode !== 'shared' || workload.productionService !== true || workload.historicalContentRevisions !== run.edits) fail('Missing complete production workload: ' + run.campaignIndex + '/' + run.edits); // NEW
    if (workload.archiveAudit?.archiveScans !== 0 || workload.archiveAudit?.historicalRecordsRead !== 0 || !workload.timings?.some(item => item.phase === 'read') || workload.timings.filter(item => item.phase === 'read').some(item => item.replayCount !== 0 || item.historicalRecordsRead !== 0)) fail('Historical work was observed.'); // NEW
    verifyAutosaveTiming(workload, run.autosaveTimingMode ?? 'real'); // CHANGE: split evidence never presents injected time as a real wait.
    for (const operation of operations) { // NEW
        const samples = workload.samples?.[operation]; // NEW
        if (!Array.isArray(samples) || samples.length !== 30 || samples.some(value => !Number.isFinite(value) || value < 0) || workload.rendererTimings.filter(item => item.phase === 'save UI completion' && item.operation === operation).length !== 30) fail('Incomplete operation: ' + operation); // NEW
        if (samples.slice().sort((a, b) => a - b)[Math.ceil(samples.length * .95) - 1] > 5000) fail('Five-second p95 exceeded: ' + operation); // NEW
    } // NEW
} // NEW

function verifyQualification(project, reportFile) { // NEW
    const summary = read(reportFile), sourceRoot = path.resolve(summary.sourceRoot); // NEW
    if (summary.pilot !== undefined && summary.pilot !== false) fail('Pilot reports cannot qualify a release.'); // NEW
    const autosaveTimingMode = summary.autosaveTimingMode ?? 'real'; // NEW
    if (!['real', 'split'].includes(autosaveTimingMode)) fail('Unknown autosave timing policy.'); // NEW
    if (!summary.complete || !summary.accepted || summary.requestedCampaigns !== 3 || summary.sampleCount !== 30 || summary.targetMs !== 5000 || JSON.stringify(summary.protocols) !== '[5]' || JSON.stringify(summary.editCounts) !== '[0,10000]' || summary.runs?.length !== 6) fail('All six fresh-and-10000 workloads for protocol 5 must qualify.'); // CHANGE: user-approved matrix retains fresh initialization and large-history cases.
    const expected = new Set([5].flatMap(protocol => [1, 2, 3].flatMap(campaign => [0, 10000].map(edits => protocol + '/' + campaign + '/' + edits)))); // CHANGE
    for (const run of summary.runs) { // NEW
        if (!expected.delete(run.gardenProtocol + '/' + run.campaignIndex + '/' + run.edits) || run.exitCode !== 0 || !run.qualified || !run.measurementComplete || !run.historyIndependent) fail('Missing, duplicated, or failed campaign workload.'); // NEW
        if ((run.autosaveTimingMode ?? 'real') !== autosaveTimingMode) fail('Mixed autosave timing policies.'); // NEW
        verifyWorkload(read(run.resultFile), run, sourceRoot); // NEW
        if (run.resultHash !== hash(run.resultFile)) fail('Raw workload evidence changed.'); // NEW
    } // NEW
    const candidateHash = verifyRuntime(project, sourceRoot); if (summary.candidateHash !== candidateHash) fail('Candidate manifest identity is missing or changed.'); // CHANGE
    return { accepted: true, reportFile: path.resolve(reportFile), sourceRoot, candidateHash, workloads: 6 }; // CHANGE
} // NEW

if (require.main === module) { // NEW
    try { // NEW
        const project = path.resolve(__dirname, '..'), supplied = process.argv.slice(2); // NEW
        if (supplied.length !== 1) fail('Supply the qualification summary.json path.'); // NEW
        console.log(JSON.stringify(verifyQualification(project, path.resolve(supplied[0])), null, 2)); // NEW
    } catch (error) { console.error(error.message); process.exitCode = 1; } // NEW
} // NEW
module.exports = { verifyQualification, verifyRuntime, verifyWorkload, verifyAutosaveTiming }; // CHANGE: runner and verifier share the same scheduling evidence validation.
