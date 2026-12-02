/** Serial development measurements only: three normal runs and one instrumented run per file. */ // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import path from 'node:path'; // CHANGE
import { spawn } from 'node:child_process'; // CHANGE
import os from 'node:os'; // NEW: disclose resource pressure alongside serial measurements.
import { fileURLToPath } from 'node:url'; // CHANGE
import { runLane, sources, changedInputs } from './verify-exchange-foundation.mjs'; // CHANGE
const project = fileURLToPath(new URL('../', import.meta.url)); // CHANGE
const files = ['trellis-csa-owner.test.mjs', 'trellis-exchange-preparation.test.mjs', 'trellis-exchange-transport-integration.test.mjs', 'trellis-garden-communities.test.mjs']; // CHANGE

/** Select one top-level test file without changing the established unfiltered campaign. */ // NEW
export function parseProfileArgs(argv) { // NEW
    const options = {}; // NEW
    for (let index = 0; index < argv.length; index++) { // NEW
        const name = argv[index], key = name === '--file' ? 'file' : name === '--test-name-pattern' ? 'testNamePattern' : null; // NEW
        if (!key || options[key] !== undefined || !argv[index + 1] || argv[index + 1].startsWith('--')) throw new Error('Use --file <test filename> and optional --test-name-pattern <regular expression>.'); // NEW
        options[key] = argv[++index]; // NEW
    } // NEW
    if (options.file && !/^[\w-]+\.test\.(?:cjs|mjs)$/.test(options.file)) throw new Error('Profiling requires one top-level test filename.'); // NEW
    if (options.testNamePattern) { if (!options.file) throw new Error('--test-name-pattern requires --file.'); new RegExp(options.testNamePattern); } // NEW
    return options; // NEW
} // NEW

/** Retain CPU samples alongside the existing raw events; baseline children disable all fixture instrumentation. */ // CHANGE
export function executeProfile(directory, diagnostic) { // CHANGE
    return ({ args, env, output, errors }) => new Promise(resolve => { // CHANGE
        const cpuArgs = diagnostic ? ['--cpu-prof', '--cpu-prof-dir=' + directory] : []; // CHANGE
        const child = spawn(process.execPath, [...cpuArgs, ...args], { cwd: project, env: { ...env, TRELLIS_TEST_PROFILE: diagnostic ? '1' : '0' }, windowsHide: true, stdio: ['ignore', output.fd, errors.fd] }); // CHANGE
        child.once('error', error => resolve({ exitCode: 1, error: error.message })); // CHANGE
        child.once('close', (code, signal) => resolve({ exitCode: signal ? 1 : code ?? 1, signal, profileCommand: { executable: process.execPath, args: [...cpuArgs, ...args], environment: { TRELLIS_TEST_PROFILE: diagnostic ? '1' : '0' } } })); // CHANGE
    }); // CHANGE
} // CHANGE

/** Aggregate only disjoint phases; test parent durations already include their descendants. */ // CHANGE
async function measurements(result) { // CHANGE
    const report = JSON.parse(await fs.readFile(path.join(result.directory, 'report.json'), 'utf8')); // CHANGE
    const phases = new Map(), records = (await fs.readFile(path.join(result.directory, 'runtime-evidence.log'), 'utf8')).split(/\r?\n/).filter(line => line.startsWith('FIXTURE_PROFILE:')).map(line => JSON.parse(line.slice('FIXTURE_PROFILE:'.length))); // CHANGE
    for (const record of records) for (const phase of record.phases.filter(phase => phase.phase !== 'scenario')) { // CHANGE
        const key = record.fixture + '/' + phase.phase, previous = phases.get(key) || { phase: key, count: 0, totalMs: 0 }; // CHANGE
        previous.count++; previous.totalMs += phase.durationMs; phases.set(key, previous); // CHANGE
    } // CHANGE
    return { ...result, executionMs: report.durationMs, phases: [...phases.values()].sort((a, b) => b.totalMs - a.totalMs), fixtureRecords: records.length, scenarios: report.files.flatMap(file => file.tests.map(test => ({ name: test.name, status: test.status }))).sort((a, b) => a.name.localeCompare(b.name)) }; // CHANGE
} // CHANGE

/** Summarize CPU self time without treating idle samples as CPU work or as a disk-wait measurement. */ // CHANGE
async function cpuSummary(directory) { // CHANGE
    const totals = new Map(), profiles = (await fs.readdir(directory)).filter(name => name.endsWith('.cpuprofile')); // CHANGE
    for (const name of profiles) { // CHANGE
        const profile = JSON.parse(await fs.readFile(path.join(directory, name), 'utf8')), nodes = new Map(profile.nodes.map(node => [node.id, node.callFrame])); // CHANGE
        for (let index = 0; index < (profile.samples || []).length; index++) { // CHANGE
            const frame = nodes.get(profile.samples[index]); if (!frame) continue; // CHANGE
            const key = (frame.functionName || '(anonymous)') + ' @ ' + (frame.url || '(runtime)'); // CHANGE
            totals.set(key, (totals.get(key) || 0) + (profile.timeDeltas?.[index] || 0) / 1000); // CHANGE
        } // CHANGE
    } // CHANGE
    return { directory, profiles, selfTime: [...totals].map(([frame, durationMs]) => ({ frame, durationMs })).sort((a, b) => b.durationMs - a.durationMs).slice(0, 20) }; // CHANGE
} // CHANGE

/** Independent samples are measurements, never retries that replace a failed result. */ // CHANGE
export async function profileFile(file, directory, completedFiles, options = {}) { // CHANGE: selected samples retain identical file/name filters.
    const samples = [], cpuDirectory = path.join(directory, 'cpu', String(files.indexOf(file))); // CHANGE
    await fs.mkdir(cpuDirectory, { recursive: true }); // CHANGE: keep V8's native profile writer below Windows path limits.
    for (let index = 0; index < 4; index++) { // CHANGE
        const diagnostic = index === 3, output = path.join(directory, file, diagnostic ? 'diagnostic' : 'baseline-' + (index + 1)); // CHANGE
        console.log('FIXTURE MEASUREMENT:', file, diagnostic ? 'diagnostic' : 'baseline ' + (index + 1)); // CHANGE
        const host = { parallelism: os.availableParallelism(), totalMemory: os.totalmem(), freeMemory: os.freemem(), uptimeSeconds: os.uptime() }; // NEW
        const lane = { name: /-runtime\.test\.mjs$/.test(file) ? 'native' : 'selected', concurrency: 1, files: [file], testNamePattern: options.testNamePattern }; // NEW
        const sample = await measurements(await runLane(lane, output, executeProfile(cpuDirectory, diagnostic))); // CHANGE
        samples.push({ diagnostic, host, ...sample }); // CHANGE
        await fs.writeFile(path.join(directory, 'progress.json'), JSON.stringify({ acceptance: false, completedFiles, current: file, samples }, null, 2)); // CHANGE
    } // CHANGE
    const baseline = samples.filter(sample => !sample.diagnostic), diagnostic = samples.find(sample => sample.diagnostic); // CHANGE
    const cpu = await cpuSummary(cpuDirectory), comparisonIssues = []; // CHANGE
    const sameScenarios = sample => JSON.stringify(sample.scenarios) === JSON.stringify(baseline[0].scenarios); // CHANGE
    const baselineComparable = baseline.every(sample => sample.status === 'passed' && sample.fixtureRecords === 0 && sameScenarios(sample)); // CHANGE
    for (let index = 0; index < baseline.length; index++) if (baseline[index].status !== 'passed') comparisonIssues.push('Baseline ' + (index + 1) + ' failed; retain its raw failure evidence.'); // CHANGE
    if (baseline.some(sample => sample.fixtureRecords !== 0)) comparisonIssues.push('An ordinary baseline unexpectedly emitted fixture timings.'); // CHANGE
    if (diagnostic.status !== 'passed') comparisonIssues.push('The diagnostic sample failed.'); // CHANGE
    if (files.includes(file) && !diagnostic.fixtureRecords) comparisonIssues.push('The diagnostic sample emitted no fixture timings.'); // CHANGE: generic CPU workloads need not implement the Exchange fixture phases.
    if (!cpu.profiles.length) comparisonIssues.push('The diagnostic CPU artifact is missing.'); // CHANGE
    if (!samples.every(sameScenarios)) comparisonIssues.push('Scenario names or results differ between samples.'); // CHANGE
    const sorted = baseline.map(sample => sample.executionMs).sort((a, b) => a - b); // CHANGE
    return { file, testNamePattern: options.testNamePattern || null, status: comparisonIssues.length ? 'failed' : 'passed', baselineComparable, comparisonIssues, medianExecutionMs: baselineComparable ? sorted[1] : null, cpu, samples }; // CHANGE
} // CHANGE

/** Present file wall times and disjoint fixture phases without treating diagnostic overhead as a baseline. */ // CHANGE
function formatProfileReport(summary) { // CHANGE
    const ranked = [...summary.files].sort((a, b) => (b.medianExecutionMs || 0) - (a.medianExecutionMs || 0)); // CHANGE
    const lines = ['# Exchange fixture measurements', '', 'Status: **' + summary.status + '**. Source stable: ' + summary.sourceStable + '.', '', // CHANGE
        'Unrun files: ' + (summary.unrunFiles.join(', ') || 'none') + '.', '', // CHANGE
        'Selected files: ' + summary.selection.files.join(', ') + '. Name pattern: ' + (summary.selection.testNamePattern ? JSON.stringify(summary.selection.testNamePattern) : 'all scenarios') + '.', '', // NEW
        'Development diagnostics only; no acceptance pointer is updated. Baseline times exclude instrumentation. Parent and child durations are never added together.', '', // CHANGE
        '| File | Result | Baseline seconds (result) | Median seconds |', '| --- | --- | --- | --- |']; // CHANGE
    for (const result of ranked) { // CHANGE
        const times = result.samples.filter(sample => !sample.diagnostic).map(sample => (sample.executionMs / 1000).toFixed(2) + ' (' + sample.status + ')').join(', '); // CHANGE
        lines.push('| ' + result.file + ' | ' + result.status + ' | ' + times + ' | ' + (result.medianExecutionMs === null ? 'incomparable' : (result.medianExecutionMs / 1000).toFixed(2)) + ' |'); // CHANGE
    } // CHANGE
    for (const result of ranked) { // CHANGE
        const diagnostic = result.samples.at(-1); // CHANGE
        lines.push('', '## ' + result.file, '', 'Diagnostic phases (instrumented, not baseline):', ''); // CHANGE
        for (const issue of result.comparisonIssues) lines.push('- Comparison issue: ' + issue); // CHANGE
        for (const phase of diagnostic.phases) lines.push('- ' + phase.phase + ': ' + (phase.totalMs / 1000).toFixed(2) + ' s across ' + phase.count + ' fixtures'); // CHANGE
        lines.push('', 'Raw evidence: ' + diagnostic.directory); // CHANGE
        lines.push('', 'CPU artifacts: ' + result.cpu.directory); // CHANGE
    } // CHANGE
    lines.push('', 'CPU self-time samples are diagnostic; idle samples do not distinguish storage waits from other asynchronous waits. Phase measurements include production operations called in that phase. Scenario intervals from multiple fixtures may overlap, so they are retained only in the raw records and are excluded from aggregated phase totals.', ''); // CHANGE
    return lines.join('\n'); // CHANGE
} // CHANGE

/** Run every sample even after a failed sample; retain failures and never produce acceptance evidence. */ // CHANGE
export async function profileExchangeFixtures(options = {}) { // CHANGE
    const selectedFiles = options.file ? [options.file] : files; // NEW
    for (const file of selectedFiles) await fs.access(path.join(project, 'test', file)); // NEW: reject missing selections before creating a partial campaign.
    const directory = options.directory || path.join(project, '.test-artifacts/exchange-completion/development', 'fixture-profile-' + new Date().toISOString().replace(/[:.]/g, '-')); // CHANGE
    await fs.mkdir(directory, { recursive: true }); const results = [], before = await sources(); let observedChanges = []; // CHANGE
    await fs.writeFile(path.join(directory, 'source-before.json'), JSON.stringify(before, null, 2)); // CHANGE
    for (const file of selectedFiles) { // CHANGE
        results.push(await profileFile(file, directory, results.map(result => result.file), options)); // CHANGE
        await fs.writeFile(path.join(directory, 'results.json'), JSON.stringify(results, null, 2)); // CHANGE
        const checkpoint = await sources(); observedChanges = changedInputs(before, checkpoint); // CHANGE
        await fs.writeFile(path.join(directory, 'source-after-' + file + '.json'), JSON.stringify(checkpoint, null, 2)); // CHANGE
        if (observedChanges.length) break; // CHANGE
    } // CHANGE
    const after = await sources(), changedSources = [...new Set([...observedChanges, ...changedInputs(before, after)])]; // CHANGE
    await fs.writeFile(path.join(directory, 'source-after.json'), JSON.stringify(after, null, 2)); // CHANGE
    const summary = { mode: 'fixture-profiling', acceptance: false, status: results.some(result => result.status !== 'passed') ? 'failed' : changedSources.length ? 'invalidated' : 'passed', sourceStable: !changedSources.length, changedSources, selection: { files: selectedFiles, testNamePattern: options.testNamePattern || null }, unrunFiles: selectedFiles.filter(file => !results.some(result => result.file === file)), generatedAt: new Date().toISOString(), node: process.version, directory, files: results }; // CHANGE
    await fs.writeFile(path.join(directory, 'summary.json'), JSON.stringify(summary, null, 2)); // CHANGE
    await fs.writeFile(path.join(directory, 'summary.md'), formatProfileReport(summary)); // CHANGE
    console.log('FIXTURE PROFILE:', summary.status, path.join(directory, 'summary.md')); return summary; // CHANGE
} // CHANGE
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { // CHANGE
    profileExchangeFixtures(parseProfileArgs(process.argv.slice(2))).then(result => { process.exitCode = result.status === 'passed' ? 0 : 1; }).catch(error => { console.error(error); process.exitCode = 1; }); // CHANGE
} // CHANGE
