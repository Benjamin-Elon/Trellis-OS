/** Source-hashed inventory and Exchange verification; all selected lanes run serially. */ // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import path from 'node:path'; // CHANGE
import crypto from 'node:crypto'; // CHANGE
import os from 'node:os'; // CHANGE
import { spawn, execFile } from 'node:child_process'; // CHANGE
import { promisify } from 'node:util'; // CHANGE
import { fileURLToPath } from 'node:url'; // CHANGE
import { buildTestReport, parseNdjsonEvents, formatMarkdownReport } from './test-report-runner.mjs'; // CHANGE
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), root = path.dirname(project), exec = promisify(execFile); // CHANGE
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex'); // CHANGE
/** Explicit development coverage; shared-boundary changes may require more than one group. */ // CHANGE
export const developmentGroups = { // CHANGE
    procurement: ['trellis-procurement.test.mjs', 'trellis-supplier-matching.test.mjs', 'trellis-fulfillment.test.mjs', 'trellis-procurement-projection.test.mjs', 'trellis-procurement-ui.test.mjs', 'trellis-csa-availability.test.mjs', 'trellis-owner-workspace.test.mjs', 'trellis-procurement-electron.test.cjs'],
    csa: ['trellis-csa-owner.test.mjs', 'trellis-csa-service.test.mjs', 'trellis-csa-projection.test.mjs', 'year-planner.test.cjs', 'trellis-owner-workspace.test.mjs', 'trellis-coordinator-policy.test.mjs', 'trellis-sync-contract.test.mjs'], // CHANGE
    inventories: ['trellis-inventories.test.mjs', 'trellis-owner-workspace.test.mjs', 'trellis-seed-effects.test.mjs', 'trellis-permissions.test.mjs'], // CHANGE
    domain: ['trellis-exchange-core.test.mjs', 'trellis-exchange-rates.test.mjs', 'trellis-exchange-service.test.mjs', 'trellis-exchange-availability.test.mjs', 'trellis-exchange-coordinator.test.mjs', 'trellis-csa-projection.test.mjs', 'trellis-wanted-capacity.test.mjs', 'trellis-publication.test.mjs', 'year-planner.test.cjs'], // CHANGE
    trading: ['trellis-exchange-owner-trading.test.mjs', 'trellis-garden-communities.test.mjs'], // CHANGE
    transport: ['trellis-exchange-preparation.test.mjs', 'trellis-exchange-transport-integration.test.mjs', 'trellis-exchange-archive.test.mjs', 'trellis-exchange-key-index.test.mjs', 'trellis-exchange-history.test.mjs', 'trellis-exchange-vault.test.mjs', 'trellis-exchange-channel-policy.test.mjs', 'trellis-exchange-preload.test.mjs', 'trellis-linked-device-revocations.test.mjs', 'trellis-peer-submissions.test.mjs', 'trellis-current-state.test.mjs', 'trellis-community-current-state.test.mjs', 'trellis-community-coordinator.test.mjs', 'trellis-sync-contract.test.mjs', 'trellis-metadata-channels.test.mjs'], // CHANGE
    ui: ['trellis-inventories-dom.test.mjs', 'trellis-inventories-electron.test.cjs', 'trellis-csa-electron.test.cjs'], // CHANGE
    native: ['trellis-garden-communities-runtime.test.mjs'] // CHANGE
}; // CHANGE
/** Exact existing scenario names avoid accidentally selecting similarly named workflows. */ // CHANGE
export const nativeWorkflows = { // CHANGE
    community: 'real peers deliver departed-member access and automatically replicate and detach community backup', // CHANGE
    free: 'real owners publish, request, approve and fulfill a free seed order without sharing the source canvas', // CHANGE
    sale: 'real owners complete a multi-crop sale with each original quote and currency', // CHANGE
    barter: 'real owners reserve and transfer both barter directions independently', // CHANGE
    cancel: 'real owners cancel a delivered request and fence delayed supplier approval', // CHANGE
    amend: 'real owners approve revised terms and transfer the amended whole quantity', // CHANGE
    wanted: 'real owners serialize wanted holds and reuse released capacity', // CHANGE
    partial: 'real owners close remaining barter obligations and receive the already transferred line' // CHANGE
}; // CHANGE
/** Reject ambiguous or partial acceptance invocations before creating reports or spawning tests. */ // CHANGE
export function parseVerificationArgs(argv) { // CHANGE
    const options = { dev: false, phase2: false, list: false }; const seen = new Set(); // CHANGE
    for (let index = 0; index < argv.length; index++) { // CHANGE
        const arg = argv[index]; if (seen.has(arg)) throw new Error('Duplicate option: ' + arg); seen.add(arg); // CHANGE
        if (['--dev', '--phase2', '--phase3', '--phase5', '--list'].includes(arg)) options[arg.slice(2)] = true; // CHANGE
        else if (['--group', '--workflow', '--file', '--test-name'].includes(arg)) { // CHANGE
            const value = argv[++index]; if (!value || value.startsWith('--')) throw new Error('Missing value for ' + arg); options[arg.slice(2)] = value; // CHANGE
        } else throw new Error('Unknown option: ' + arg); // CHANGE
    } // CHANGE
    if (['phase2','phase3','phase5'].filter(phase => options[phase]).length > 1) throw new Error('Select one acceptance phase.'); // CHANGE
    if (options.list) { if (argv.length !== 1) throw new Error('--list must be used alone'); return options; } // CHANGE
    if (options.dev) { // CHANGE
        if (options.phase2 || options.phase3 || options.phase5) throw new Error('--dev cannot select phase acceptance'); // CHANGE
        if (options.file) { // CHANGE
            if (options.group || options.workflow) throw new Error('--file cannot be combined with --group or --workflow'); // CHANGE
            if (!/^[\w-]+\.test\.[cm]js$/.test(options.file)) throw new Error('--file requires a test basename'); // CHANGE
            return options; // CHANGE
        } // CHANGE
        if (options['test-name']) throw new Error('--test-name requires --file'); // CHANGE
        if (!Object.hasOwn(developmentGroups, options.group)) throw new Error('Select --file or --group: ' + Object.keys(developmentGroups).join(', ')); // CHANGE
        if (options.group === 'native' && !Object.hasOwn(nativeWorkflows, options.workflow)) throw new Error('Select --workflow: ' + Object.keys(nativeWorkflows).join(', ')); // CHANGE
        if (options.group !== 'native' && options.workflow) throw new Error('--workflow requires --group native'); // CHANGE
    } else if (options.group || options.workflow || options.file || options['test-name']) throw new Error('Development selectors require --dev; acceptance always runs all required lanes'); // CHANGE
    return options; // CHANGE
} // CHANGE
/** Select serial development files, failing closed if any named coverage disappears. */ // CHANGE
export function developmentLanes(options, names) { // CHANGE
    if (options.file) { // CHANGE
        const eligible = ['trellis-phase5-csa-contacts.test.mjs', 'trellis-phase5-recovery.test.mjs', 'trellis-phase5-privacy.test.mjs', 'trellis-phase5-storage.test.mjs', 'trellis-phase5-read-bounds.test.mjs', 'trellis-phase5-hidden-electron.test.cjs', 'trellis-phase5-verification.test.mjs', 'trellis-activity-inbox.test.mjs', 'trellis-activity-inbox-electron.test.cjs', 'trellis-activity-inbox-runtime.test.mjs', ...Object.values(developmentGroups).flat(), ...acceptanceLanes(names, true).flatMap(lane => lane.files), ...phase3Lanes(names).flatMap(lane => lane.files)]; // CHANGE
        if (!eligible.includes(options.file)) throw new Error('File is outside Exchange/CSA coverage: ' + options.file); // CHANGE
        if (!names.includes(options.file)) throw new Error('Missing selected test file: ' + options.file); // CHANGE
        const name = /-runtime\.test\.mjs$/.test(options.file) ? 'native' : /-electron\.test\.cjs$/.test(options.file) ? 'electron' : 'selected'; // CHANGE
        return [{ name, files: [options.file], concurrency: 1, ...(options['test-name'] ? { workflow: options['test-name'] } : {}) }]; // CHANGE
    } // CHANGE
    const files = developmentGroups[options.group]; // CHANGE
    for (const file of files) if (!names.includes(file)) throw new Error('Missing selected test file: ' + file); // CHANGE
    const workflow = options.workflow ? nativeWorkflows[options.workflow] : undefined; // CHANGE
    return [{ name: options.group, files: [...files], concurrency: 1, ...(workflow ? { workflow } : {}) }]; // CHANGE
} // CHANGE
/** Hash tracked and nonignored files within the tested application, including assets and dirty or untracked inputs. */ // CHANGE
export async function sources() { // CHANGE
    const { stdout } = await exec('git', ['-c', 'safe.directory=' + root.replaceAll('\\', '/'), 'ls-files', '-co', '--exclude-standard', '-z'], { cwd: project, maxBuffer: 32 * 1024 * 1024, windowsHide: true }); // CHANGE
    const names = [...new Set(stdout.split('\0').filter(name => name && !/(?:^|\/)(?:node_modules|vendor|dist|\.gradle|\.tool-cache|\.test-artifacts|test-results)(?:\/|$)/.test(name)))].sort(), result = {}; // CHANGE
    for (const name of names) { try { result[name] = hash(await fs.readFile(path.join(project, name))); } catch (error) { if (error.code !== 'ENOENT') throw error; result[name] = 'missing'; } } return result; // CHANGE
} // CHANGE
/** Reuse suite boundaries already established by repository tests; no performance or complete-feature acceptance is implied. */ // CHANGE
export function acceptanceLanes(names, phase2 = false) { // CHANGE
    const focus = /^trellis-(?:exchange-(?!.*runtime)[\w-]+|inventories(?:-dom)?|seed-effects|csa-projection|permissions|coordinator-policy|community-current-state|community-coordinator|garden-communities|linked-device-revocations|current-state|collaboration(?:-worker)?|lifecycle|sync-contract|syncthing|metadata-channels|peer-submissions|activity-v3|publication)\.test\.(?:mjs|cjs)$/; // CHANGE
    return [ // CHANGE
        { name: 'focused', concurrency: 1, files: [...names].sort().filter(name => focus.test(name) || phase2 && (/^trellis-(?:owner-workspace|wanted-capacity|references-ui|startup-defaults)\.test\.[cm]js$/.test(name) || name === 'year-planner.test.cjs')) }, // CHANGE
        { name: 'electron', files: ['trellis-inventories-electron.test.cjs', 'trellis-permissions-electron.test.cjs', 'trellis-lifecycle-electron.test.cjs'] }, // CHANGE
        { name: 'native', files: ['trellis-peer-runtime.test.mjs', 'trellis-exchange-private-runtime.test.mjs', 'trellis-exchange-vault-runtime.test.mjs', 'trellis-garden-communities-runtime.test.mjs', 'trellis-identity-runtime.test.mjs', 'trellis-syncthing-runtime.test.mjs', ...(phase2 ? ['trellis-owner-workspace-runtime.test.mjs'] : [])] } // CHANGE
    ]; // CHANGE
} // CHANGE
/** Phase 3 runs CSA integration plus the affected foundation regressions, with a fresh native season. */ // NEW
export function phase3Lanes(names) { // NEW
    const focused = { ...acceptanceLanes(names, false)[0], concurrency: 1 }; // CHANGE
    focused.files = [...new Set([...focused.files, 'trellis-csa-owner.test.mjs', 'trellis-csa-service.test.mjs', 'trellis-owner-workspace.test.mjs', 'trellis-wanted-capacity.test.mjs', 'trellis-sync-persistence.test.mjs', 'year-planner.test.cjs'])].sort(); // CHANGE
    return [focused, { name: 'electron', files: ['trellis-csa-electron.test.cjs', 'trellis-inventories-electron.test.cjs', 'trellis-permissions-electron.test.cjs', 'trellis-lifecycle-electron.test.cjs'] }, { name: 'native', files: ['trellis-csa-runtime.test.mjs'] }]; // NEW
} // NEW
/** Terminal events finish children before their parent; keep each top-level scenario's subtree together. */ // CHANGE
export function scenarioSelection(events, name) { // CHANGE
    if (!name) return { valid: true, excluded: [] }; // CHANGE
    const roots = [], outside = []; let subtree = []; // CHANGE
    for (const event of events) { // CHANGE
        if (!['test:pass', 'test:fail', 'test:skip', 'test:todo'].includes(event.type) || !event.data?.file) continue; // CHANGE
        subtree.push(event); // CHANGE
        if ((event.data.nesting || 0) !== 0) continue; // CHANGE
        if (event.data.name === name) roots.push(event); else outside.push(...subtree); // CHANGE
        subtree = []; // CHANGE
    } // CHANGE
    const skipped = event => event.type === 'test:skip' || !!(event.data.skip || event.data.details?.skip); // CHANGE
    const valid = roots.length === 1 && roots[0].type === 'test:pass' && !skipped(roots[0]) && !roots[0].data.todo && !roots[0].data.details?.todo && !subtree.length && outside.every(skipped); // CHANGE
    return { valid, excluded: outside.filter(skipped).map(event => event.data.name) }; // CHANGE
} // CHANGE
/** Retain raw stdout events (including native timings/exits) and stderr even if the child fails or its report is incomplete. */ // CHANGE
export async function runLane(lane, directory, execute = executeTests) { // CHANGE
    await fs.mkdir(directory, { recursive: true }); const eventsFile = path.join(directory, 'events.ndjson'), stderrFile = path.join(directory, 'stderr.log'), output = await fs.open(eventsFile, 'wx'), errors = await fs.open(stderrFile, 'wx'); // CHANGE
    const pattern = lane.workflow ? '^' + lane.workflow.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$' : lane.testNamePattern || null; // CHANGE: focused profiling uses the same Node selection for every sample.
    const args = ['--test', '--test-concurrency=' + (lane.concurrency || 1), '--test-reporter=./scripts/test-report-ndjson-reporter.mjs', ...(pattern ? ['--test-name-pattern=' + pattern] : []), ...lane.files.map(name => './test/' + name)], env = { ...process.env }; delete env.NODE_TEST_CONTEXT; delete env.ELECTRON_RUN_AS_NODE; // CHANGE
    if (lane.name === 'native') env.TRELLIS_SYNCTHING_RUNTIME_TEST = '1';Object.assign(env,lane.environment||{}); // CHANGE: explicit opt-ins are disclosed with their lane.
    const startedAt = new Date().toISOString(); let result; // CHANGE
    try { result = await execute({ args, env, output, errors }); } finally { await output.close(); await errors.close(); } // CHANGE
    const raw = await fs.readFile(eventsFile, 'utf8'); let events = [], reportError; // CHANGE
    try { events = parseNdjsonEvents(raw); } catch (error) { reportError = error.message; } // CHANGE: retain malformed/truncated raw reports as failed evidence.
    const report = buildTestReport(events, { exitCode: reportError ? 1 : result.exitCode, generatedAt: new Date().toISOString(), nodeVersion: process.version, projectRoot: project }); // CHANGE
    const messages = events.filter(event => ['test:stdout', 'test:stderr', 'test:diagnostic'].includes(event.type)).map(event => event.data?.message || '').join(''), cleanup = messages.split(/\r?\n/).filter(line => line.includes('RUNTIME_CLEANUP:')).map(line => JSON.parse(line.slice(line.indexOf('RUNTIME_CLEANUP:') + 16))); // CHANGE
    const complete = lane.files.length > 0 && lane.files.every(name => report.files.some(file => file.file.replaceAll('\\', '/').endsWith('/' + name))); // CHANGE
    const summaryPresent = events.some(event => event.type === 'test:summary' && !event.data?.file), clean = lane.name !== 'native' || cleanup.length > 0 && cleanup.every(entry => entry.services.length > 0 && entry.services.every(service => service.ok === true && service.forced === false)); // CHANGE
    const selection = scenarioSelection(events, lane.workflow); // CHANGE
    const passed = result.exitCode === 0 && !result.signal && !result.error && report.status === 'passed' && complete && summaryPresent && clean && selection.valid && report.counts.passed > 0 && !report.counts.failed && report.counts.skipped === selection.excluded.length && !report.counts.cancelled && !report.counts.todo; // CHANGE
    report.selection = { files: lane.files, workflow: lane.workflow || null, testNamePattern: lane.testNamePattern || null, valid: selection.valid, scope: lane.workflow ? 'one exact top-level scenario and its descendants' : pattern ? 'scenarios matching the recorded Node name pattern' : 'all scenarios in selected files', excludedScope: lane.workflow ? 'all other top-level scenarios; Node may omit their individual names' : pattern ? 'nonmatching scenarios; Node may omit their individual names' : null, intentionallyExcluded: selection.excluded }; // CHANGE: a filtered development sample never claims whole-file coverage.
    await fs.writeFile(path.join(directory, 'report.json'), JSON.stringify(report, null, 2)); await fs.writeFile(path.join(directory, 'report.md'), formatMarkdownReport(report)); await fs.writeFile(path.join(directory, 'runtime-evidence.log'), messages); // CHANGE
    const reportFiles = ['events.ndjson', 'stderr.log', 'report.json', 'report.md', 'runtime-evidence.log'], hashes = {}; for (const name of reportFiles) hashes[name] = hash(await fs.readFile(path.join(directory, name))); // CHANGE
    const failures = report.files.flatMap(file => file.failures.map(test => ({ file: file.file, name: test.name, error: test.error }))); // CHANGE
    const diagnostics = messages.split(/\r?\n/).filter(line => /RUNTIME_(?:PHASE|OPERATION|PROFILE_RETAINED):/.test(line)).slice(-12); // CHANGE
    return { name: lane.name, status: passed ? 'passed' : 'failed', ...result, reportError, startedAt, completedAt: new Date().toISOString(), command: { executable: process.execPath, args, cwd: project, environment:{...(lane.name === 'native'?{TRELLIS_SYNCTHING_RUNTIME_TEST:'1'}:{}),...lane.environment||{}} }, files: lane.files, selection: report.selection, counts: report.counts, complete, summaryPresent, confirmedCleanup: clean, nativeCleanup: cleanup, failures, diagnostics, slowestTests: report.slowestTests.slice(0, 5), directory, hashes }; // CHANGE
} // CHANGE
/** One child process owns each lane; retain process errors and signals alongside test failures. */ // CHANGE
async function executeTests({ args, env, output, errors }) { // CHANGE
    return new Promise(resolve => { // CHANGE
        const child = spawn(process.execPath, args, { cwd: project, env, windowsHide: true, stdio: ['ignore', output.fd, errors.fd] }); // CHANGE
        child.once('error', error => resolve({ exitCode: 1, error: error.message })); // CHANGE
        child.once('close', (code, signal) => resolve({ exitCode: signal ? 1 : code ?? 1, signal })); // CHANGE
    }); // CHANGE
} // CHANGE
/** Put failure context and slow checks beside their raw artifacts without exposing fixture contents. */ // CHANGE
function laneDiagnostics(result) { // CHANGE
    const failureNotes = result.failures.map(failure => '- ' + failure.name + ': ' + failure.error); // CHANGE
    if (result.selection.valid === false) failureNotes.push('- Selection: expected one passing top-level scenario with the exact selected name; no unrelated scenario may run.'); // CHANGE
    if (result.error || result.reportError || result.signal) failureNotes.push('- Process/report: ' + (result.error || result.reportError || result.signal)); // CHANGE
    if (!result.complete || !result.summaryPresent || !result.confirmedCleanup) failureNotes.push('- Evidence: complete=' + result.complete + ', summary=' + result.summaryPresent + ', normal cleanup=' + result.confirmedCleanup); // CHANGE
    return '\n\n### ' + result.name + '\n\nArtifacts: ' + result.directory + '\n\nFailures:\n' + (failureNotes.join('\n') || '- None') + '\n\nSlowest checks:\n' + result.slowestTests.map(test => '- ' + test.name + ': ' + test.durationMs + ' ms').join('\n') + '\n\nRecent runtime phases and retained profiles:\n```\n' + result.diagnostics.join('\n') + '\n```\n'; // CHANGE
} // CHANGE
/** Development results live separately and cannot update an acceptance campaign or its final pointer. */ // CHANGE
async function verifyDevelopment(options) { // CHANGE
    const selected = developmentLanes(options, await fs.readdir(path.join(project, 'test'))); // CHANGE
    const directory = path.join(project, '.test-artifacts/exchange-completion/development', (options.file || options.group) + '-' + new Date().toISOString().replace(/[:.]/g, '-')); // CHANGE
    const result = await runLane(selected[0], directory); // CHANGE
    const summary = { mode: 'development', status: result.status, group: options.group || null, file: options.file || null, workflow: result.selection.workflow, acceptance: false, directory, suites: [result] }; // CHANGE
    const scenarioArgument = options['test-name'] ? " --test-name '" + options['test-name'].replaceAll("'", process.platform === 'win32' ? "''" : "'\\''") + "'" : ''; // CHANGE
    const reproduce = 'node scripts/verify-exchange-foundation.mjs --dev ' + (options.file ? '--file ' + options.file + scenarioArgument : '--group ' + options.group + (options.workflow ? ' --workflow ' + options.workflow : '')); // CHANGE
    const markdown = '# Development checks\n\nStatus: **' + result.status + '**. This subset is not acceptance evidence.\n\nSelected files:\n' + result.files.map(file => '- ' + file).join('\n') + '\n\nWorkflow: ' + (result.selection.workflow || 'all tests in selected files') + '\n\nReproduce from drawio-desktop:\n\n```\n' + reproduce + '\n```\n\n' + formatMarkdownReport(JSON.parse(await fs.readFile(path.join(directory, 'report.json'), 'utf8'))) + laneDiagnostics(result); // CHANGE
    const selectionNote = result.selection.excludedScope ? '\n\nIntentionally excluded: ' + result.selection.excludedScope + '.\n' : ''; // CHANGE
    await fs.writeFile(path.join(directory, 'summary.json'), JSON.stringify(summary, null, 2)); await fs.writeFile(path.join(directory, 'summary.md'), markdown + selectionNote); // CHANGE
    console.log('DEVELOPMENT:', result.status, path.join(directory, 'summary.md')); return summary; // CHANGE
} // CHANGE
/** Compare all inputs, retaining additions, removals and a changed bundled daemon. */ // CHANGE
export function changedInputs(before, after, beforeBinary, afterBinary) { // CHANGE
    return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(name => before[name] !== after[name]).concat(beforeBinary === afterBinary ? [] : ['bundled Syncthing binary']); // CHANGE
} // CHANGE
/** Run serial lanes with source checkpoints; never launch another lane after failure or observed drift. */ // CHANGE
export async function runAcceptanceLanes(lanes, directory, checkpoint, run = runLane) { // CHANGE
    const results = [], checkpoints = []; // CHANGE
    for (const lane of lanes) { // CHANGE
        console.log('FOUNDATION:', lane.name, 'started', new Date().toISOString()); // CHANGE
        const result = await run(lane, path.join(directory, lane.name)); results.push(result); // CHANGE
        console.log('FOUNDATION:', lane.name, result.status, JSON.stringify(result.counts)); // CHANGE
        const changes = await checkpoint(lane); checkpoints.push({ lane: lane.name, checkedAt: new Date().toISOString(), changedSources: changes }); // CHANGE
        await fs.writeFile(path.join(directory, 'checkpoints.json'), JSON.stringify(checkpoints, null, 2)); // CHANGE
        if (result.status !== 'passed' || changes.length) break; // CHANGE
    } // CHANGE
    return { results, checkpoints, changedSources: [...new Set(checkpoints.flatMap(entry => entry.changedSources))] }; // CHANGE
} // CHANGE
/** Never reuse an earlier partial campaign: fresh before/after evidence brackets every selected lane. */ // CHANGE
export async function verify(options = parseVerificationArgs(process.argv.slice(2))) { // CHANGE
    if (options.list) { console.log(JSON.stringify({ groups: developmentGroups, nativeWorkflows }, null, 2)); return; } // CHANGE
    if (options.dev) return verifyDevelopment(options); // CHANGE
    if (options.phase5) return (await import('./verify-exchange-phase5.mjs')).verifyPhase5(); // NEW
    const phase2 = options.phase2, phase3 = options.phase3, evidence = path.join(project, '.test-artifacts/exchange-completion', phase3 ? 'phase3' : phase2 ? 'phase2' : 'phase1'); // CHANGE
    const directory = path.join(evidence, 'campaign-' + new Date().toISOString().replace(/[:.]/g, '-')); await fs.mkdir(directory, { recursive: true }); // CHANGE
    const before = await sources(), binary = path.join(project, 'vendor', 'syncthing', process.platform + '-' + process.arch, process.platform === 'win32' ? 'syncthing.exe' : 'syncthing'), binaryHash = hash(await fs.readFile(binary)); // CHANGE
    await fs.writeFile(path.join(directory, 'source-before.json'), JSON.stringify(before, null, 2)); // CHANGE
    const names = await fs.readdir(path.join(project, 'test')), selectedLanes = phase3 ? phase3Lanes(names) : acceptanceLanes(names, phase2); // CHANGE
    for (const lane of selectedLanes) for (const file of lane.files) await fs.access(path.join(project, 'test', file)); // CHANGE
    const campaign = await runAcceptanceLanes(selectedLanes, directory, async lane => { // CHANGE
        const current = await sources(), changes = changedInputs(before, current, binaryHash, hash(await fs.readFile(binary))); // CHANGE
        await fs.writeFile(path.join(directory, 'source-after-' + lane.name + '.json'), JSON.stringify(current, null, 2)); return changes; // CHANGE
    }); // CHANGE
    const results = campaign.results, after = await sources(), changedSources = [...new Set([...campaign.changedSources, ...changedInputs(before, after, binaryHash, hash(await fs.readFile(binary)))])]; // CHANGE
    await fs.writeFile(path.join(directory, 'source-after.json'), JSON.stringify(after, null, 2)); // CHANGE
    const environment = { node: process.version, platform: process.platform, arch: process.arch, os: os.release(), electron: JSON.parse(await fs.readFile(path.join(project, 'node_modules/electron/package.json'), 'utf8')).version, syncthing: { path: binary, sha256: binaryHash } }; // CHANGE
    const status = results.some(result => result.status !== 'passed') ? 'failed' : changedSources.length ? 'invalidated' : 'passed', summary = { version: 1, status, ...(phase3 ? { phase: 3, validationPassed: status === 'passed', phase3Complete: status === 'passed', phase2Baseline: 'deferred' } : phase2 ? { phase: 2, validationPassed: status === 'passed', phase2Complete: status === 'passed' } : { phase1Complete: status === 'passed' }), sourceStable: !changedSources.length, changedSources, checkpoints: campaign.checkpoints, generatedAt: new Date().toISOString(), environment, sourceCount: Object.keys(before).length, sourceBeforeSha256: hash(JSON.stringify(before)), sourceAfterSha256: hash(JSON.stringify(after)), directory, suites: results, unrunSuites: selectedLanes.filter(lane => !results.some(result => result.name === lane.name)).map(lane => lane.name), featureComplete: false, windowsAccepted: false, releaseAccepted: false, published: false }; // CHANGE
    const markdown = '# Phase ' + (phase3 ? '3 CSA verification' : phase2 ? '2 verification' : '1 foundation verification') + '\n\nStatus: **' + status + '**. Source stable: ' + summary.sourceStable + '.\n\n| Lane | Result | Passed | Failed | Skipped | Cancelled |\n| --- | --- | ---: | ---: | ---: | ---: |\n' + results.map(result => '| ' + result.name + ' | ' + result.status + ' | ' + result.counts.passed + ' | ' + result.counts.failed + ' | ' + result.counts.skipped + ' | ' + result.counts.cancelled + ' |').join('\n') + '\n\nSeparate suite counts are preserved. Native foundation fixtures may seed accepted proposals/registrations or authorized replicas. Native Phase 2 trade cases start through production listing and request services using fixture identities, projects, stock and community membership. They do not pre-register the agreements under test. A passing source-stable Phase 2 campaign closes the selected Phase 2 scope recorded in docs/inventories-exchange.md. Full-feature, Phase 5 and release qualification remain separate.\n'; // CHANGE
    const scopeNote = phase3 ? '\nCSA native fixtures establish signed identities, verified community membership, an accepted owner plan, and a linked successor. Seasons, enrollment, messages, allocations, collection, closure and replacement use production services and encrypted native transport. Chromium uses disclosed service fixtures. The deferred full Phase 2 baseline remains separate.\n' : ''; // NEW
    const driftNote = changedSources.length ? '\nChanged inputs:\n' + changedSources.map(name => '- ' + name).join('\n') + '\n' : ''; // CHANGE
    const unrunNote = '\nUnrun lanes: ' + (summary.unrunSuites.join(', ') || 'none') + '.\n'; // CHANGE
    const detailedMarkdown = markdown + scopeNote + driftNote + unrunNote + '\nReproduce: `node scripts/verify-exchange-foundation.mjs' + (phase3 ? ' --phase3' : phase2 ? ' --phase2' : '') + '`\n' + results.map(laneDiagnostics).join('\n'); // CHANGE
    await fs.writeFile(path.join(directory, 'summary.json'), JSON.stringify(summary, null, 2)); await fs.writeFile(path.join(directory, 'summary.md'), detailedMarkdown); await fs.mkdir(path.join(evidence, 'final'), { recursive: true }); await fs.writeFile(path.join(evidence, 'final/summary.json'), JSON.stringify(summary, null, 2)); await fs.writeFile(path.join(evidence, 'final/summary.md'), detailedMarkdown); // CHANGE
    console.log('FOUNDATION:', status, path.join(directory, 'summary.md')); return summary; // CHANGE
} // CHANGE
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) verify().then(summary => { if (summary) process.exitCode = summary.status === 'passed' ? 0 : 1; }).catch(error => { console.error(error); process.exitCode = 1; }); // CHANGE
