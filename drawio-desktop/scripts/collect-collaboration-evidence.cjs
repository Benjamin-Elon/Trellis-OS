/** Run real acceptance cases and retain their raw counts, logs and exact candidate identity. */ // NEW
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto'); // NEW
const { spawnSync } = require('node:child_process'); // NEW
const { verifyRuntime } = require('./check-coordinator-qualification.cjs'); // NEW
const { integrationCases } = require('./check-collaboration-qualification.cjs'); // NEW
const project = path.resolve(__dirname, '..'); // NEW
const cases = { // NEW
    'duplicate-reordered': ['duplicate publication|missing next slot', 'trellis-peer-submissions.test.mjs'], // NEW
    'missing-dependencies': ['temporary editing holds|missing accepted predecessor|missing accepted evidence', 'trellis-peer-submissions.test.mjs', 'trellis-current-state.test.mjs'], // CHANGE
    'revoked-authority': ['permission failures|revoked community authority|competing directory', 'trellis-peer-submissions.test.mjs', 'trellis-community-coordinator.test.mjs'], // NEW
    'invitation-expiry': ['device approval rechecks invitation expiry', 'trellis-garden-communities.test.mjs'], // NEW
    'storage-restarts': ['interrupted|publication failure|private accepted-position failure', 'trellis-peer-submissions.test.mjs', 'trellis-current-state.test.mjs'], // NEW
    'competing-takeovers': ['competing sibling|competing directory|late higher-priority sibling', 'trellis-coordinator-policy.test.mjs', 'trellis-community-coordinator.test.mjs', 'trellis-peer-submissions.test.mjs'], // NEW
    'returning-incumbent': ['planned A to B to A|long-offline follower', 'trellis-peer-submissions.test.mjs'], // NEW
    'eligibility-loss': ['accepted administrator replacement|accepted unbind|competing directory', 'trellis-community-coordinator.test.mjs'], // NEW
    'backup-withdrawal': ['backup consent provisions|remote garden administrators|accepted unbind', 'trellis-garden-communities.test.mjs', 'trellis-community-coordinator.test.mjs'], // NEW
    'stale-checkpoints': ['signed older head|malformed and tampered|unapproved epoch', 'trellis-current-state.test.mjs'], // NEW
    'forged-transitions': ['planned and exceptional transitions|compact authority refuses', 'trellis-coordinator-policy.test.mjs'], // NEW
    'clock-skew': ['local monotonic silence|rather than stale signed responses or wall-clock', 'trellis-coordinator-policy.test.mjs', 'trellis-peer-submissions.test.mjs'], // NEW
    'reconciliation-crashes': ['reconciliation|directory reviews page|competing directory', 'trellis-peer-submissions.test.mjs', 'trellis-community-coordinator.test.mjs', 'trellis-garden-home.test.cjs'], // NEW
    'native-quit': [null, 'trellis-lifecycle-electron.test.cjs'], // NEW
    'registration-cutover': ['reviewed re-sharing|interrupted re-sharing', 'trellis-syncthing.test.mjs'], // NEW
    'proof-integrity': [null, 'trellis-proof-store.test.mjs', 'trellis-proof-repository.test.mjs', 'trellis-proof-backup.test.mjs', 'trellis-publication.test.mjs', 'trellis-publication-crash.test.mjs'], // NEW
    'proof-trust-audit': [null, 'trellis-proof-authority.test.mjs', 'trellis-project-proof-authority.test.mjs', 'trellis-community-proof-owner.test.mjs', 'trellis-proof-replay.test.mjs'], // NEW
    'proof-growth': [null, 'trellis-proof-growth.test.mjs', 'trellis-proof-replay.test.mjs', 'trellis-directory-metadata.test.mjs'], // NEW
    'history-independence': ['ordinary production saves|lagging replicas|checkpoint directory browsing remains bounded', 'trellis-current-state.test.mjs', 'trellis-garden-communities.test.mjs'] // NEW
}; // NEW
const hash = filename => crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex'); // NEW

/** A successful exit needs complete nonempty test counts and verified unchanged sources. */ // NEW
function recordCase(sourceRoot, output, key) { // NEW
    const candidateHash = verifyRuntime(project, sourceRoot), [kind, name] = key.split('/'); // NEW
    let selection; // NEW
    if (kind === 'correctness' && integrationCases.includes(name)) selection = cases[name]; // NEW
    else if (kind === 'native' && name === process.platform) selection = [null, 'trellis-lifecycle-electron.test.cjs', 'trellis-peer-runtime.test.mjs', 'trellis-proof-native.test.mjs', 'trellis-garden-communities-runtime.test.mjs']; // NEW
    else if (key !== 'repository/release-checks') throw Error('Choose a correctness case, native/' + process.platform + ', or repository/release-checks. Packaging requires reports from the actual target builds.'); // NEW
    const stem = key.replaceAll('/', '-') + '-' + Date.now(), logFile = path.join(output, stem + '.log'), resultFile = path.join(output, stem + '.json'), repositoryOutput = path.join(output, stem + '-reports'); // NEW
    const args = selection ? ['--test', '--test-concurrency=1', '--test-reporter=tap', ...(selection[0] ? ['--test-name-pattern=' + selection[0]] : []), ...selection.slice(1).map(file => path.join('test', file))] : ['scripts/test-report-runner.mjs', '--out-dir', repositoryOutput, '--test-concurrency=1']; // NEW
    const env = { ...process.env, TRELLIS_SYNCTHING_RUNTIME_TEST: '1', TRELLIS_PROOF_NATIVE_TEST: '1', TRELLIS_SAVE_STRESS_TEST: '1', TRELLIS_DIALOG_BENCHMARK: '1', TRELLIS_GARDEN_JOIN_ELECTRON_TEST: '1', TRELLIS_IDENTITY_LOGIN_ELECTRON_TEST: '1' }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const fd = fs.openSync(logFile, 'wx'); let run; // NEW
    console.log('Running', key, logFile); // NEW
    try { run = spawnSync(process.execPath, args, { cwd: project, env, windowsHide: true, stdio: ['ignore', fd, fd], timeout: 90 * 60 * 1000 }); } finally { fs.closeSync(fd); } // NEW
    const text = fs.readFileSync(logFile, 'utf8'), count = label => { const match = text.match(new RegExp('^# ' + label + ' (\\d+)\\s*$', 'm')); return match ? Number(match[1]) : null; }; // NEW
    const counts = selection ? { passed: count('pass'), failed: count('fail'), skipped: count('skipped'), cancelled: count('cancelled') } : fs.existsSync(path.join(repositoryOutput, 'latest.json')) ? JSON.parse(fs.readFileSync(path.join(repositoryOutput, 'latest.json'))).counts : {}; // NEW
    let sourceError; try { if (verifyRuntime(project, sourceRoot) !== candidateHash) sourceError = 'Candidate identity changed.'; } catch (error) { sourceError = error.message; } // NEW
    const complete = !run.error && Number.isInteger(run.status) && Object.values(counts).length >= 4 && Object.values(counts).every(Number.isSafeInteger); // NEW
    const accepted = complete && run.status === 0 && counts.passed > 0 && counts.failed === 0 && counts.skipped === 0 && counts.cancelled === 0 && !sourceError; // NEW
    const raw = { kind, name, candidateHash, sourceRoot, complete, accepted, pilot: false, ...counts, environment: { platform: process.platform, arch: process.arch, node: process.version, cpu: os.cpus()[0]?.model }, command: { executable: process.execPath, args }, exitCode: run.status, ...(run.error ? { error: run.error.message } : {}), ...(sourceError ? { sourceError } : {}) }; // NEW
    fs.writeFileSync(resultFile, JSON.stringify(raw, null, 2), { flag: 'wx' }); // NEW
    return { kind, name, resultFile, logFile, resultHash: hash(resultFile), logHash: hash(logFile), exitCode: run.status, accepted }; // NEW
} // NEW
function main(args = process.argv.slice(2)) { // NEW
    if (args.length < 3) throw Error('Usage: node scripts/collect-collaboration-evidence.cjs <frozen-source-root> <output-directory> <correctness/name|native/platform|repository/release-checks> [...]'); // NEW
    const sourceRoot = path.resolve(args[0]), output = path.resolve(args[1]), candidateHash = verifyRuntime(project, sourceRoot); fs.mkdirSync(output, { recursive: true }); // NEW
    const summaryFile = path.join(output, 'integration.json'), summary = fs.existsSync(summaryFile) ? JSON.parse(fs.readFileSync(summaryFile)) : { candidateHash, sourceRoot, complete: false, accepted: false, pilot: false, runs: [] }; // NEW
    if (summary.candidateHash !== candidateHash) throw Error('The integration directory belongs to another candidate.'); // NEW
    for (const key of args.slice(2)) { // NEW
        const run = recordCase(sourceRoot, output, key); summary.runs = summary.runs.filter(previous => previous.kind !== run.kind || previous.name !== run.name); summary.runs.push(run); // NEW
        fs.writeFileSync(summaryFile, JSON.stringify(summary, null, 2)); console.log(key, run.accepted ? 'passed' : 'failed', run.resultFile); // NEW
        if (!run.accepted) process.exitCode = 1; // NEW
    } // NEW
    const required = new Set([...integrationCases.map(name => 'correctness/' + name), ...['win32', 'darwin', 'linux'].map(name => 'native/' + name), ...['win32/x64', 'win32/arm64', 'darwin/x64', 'darwin/arm64', 'linux/x64', 'linux/arm64'].map(name => 'packaging/' + name), 'repository/release-checks']); // CHANGE
    for (const run of summary.runs) { // CHANGE
        if (run.exitCode !== 0 || run.resultHash !== hash(run.resultFile) || run.logHash !== hash(run.logFile)) continue; // CHANGE
        const raw = JSON.parse(fs.readFileSync(run.resultFile)); // CHANGE
        if (raw.candidateHash === candidateHash && raw.complete === true && raw.accepted === true) required.delete(run.kind + '/' + run.name); // CHANGE
    } // CHANGE
    summary.missing = [...required]; summary.complete = required.size === 0; summary.accepted = summary.complete; // CHANGE
    fs.writeFileSync(summaryFile, JSON.stringify(summary, null, 2)); // CHANGE
    console.log('Integration evidence:', summaryFile, 'missing:', summary.missing.length); // CHANGE
} // NEW
if (require.main === module) { try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; } } // NEW
module.exports = { recordCase, main }; // NEW
