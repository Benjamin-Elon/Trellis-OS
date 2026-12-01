/** Verify selected coverage and evidence gates without launching real daemons. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import os from 'node:os'; // CHANGE
import path from 'node:path'; // CHANGE
import { fileURLToPath } from 'node:url'; // CHANGE
import { acceptanceLanes, phase3Lanes, developmentGroups, developmentLanes, nativeWorkflows, parseVerificationArgs, runLane, changedInputs, runAcceptanceLanes, scenarioSelection } from '../scripts/verify-exchange-foundation.mjs'; // CHANGE
const project = fileURLToPath(new URL('../', import.meta.url)); // CHANGE
import { fixtureProfile } from './helpers/fixture-profile.mjs'; // CHANGE
import { profileFile, parseProfileArgs } from '../scripts/profile-exchange-fixtures.mjs'; // CHANGE

test('focused profiling requires an explicit file and preserves its regular expression', () => { // NEW
    assert.deepEqual(parseProfileArgs([]), {}); // NEW
    assert.deepEqual(parseProfileArgs(['--file', 'trellis-history.test.mjs', '--test-name-pattern', '^50 gardens']), { file: 'trellis-history.test.mjs', testNamePattern: '^50 gardens' }); // NEW
    for (const args of [['--file'], ['--file', '../escape.test.mjs'], ['--test-name-pattern', 'example'], ['--file', 'trellis-history.test.mjs', '--file', 'other.test.mjs'], ['--file', 'trellis-history.test.mjs', '--test-name-pattern', '['], ['--unknown']]) assert.throws(() => parseProfileArgs(args)); // NEW
}); // NEW

test('development and acceptance arguments cannot silently narrow one another', () => { // CHANGE
    assert.deepEqual(parseVerificationArgs([]), { dev: false, phase2: false, list: false }); // CHANGE
    assert.equal(parseVerificationArgs(['--phase2']).phase2, true);
    assert.equal(parseVerificationArgs(['--phase3']).phase3, true); // NEW
    assert.throws(() => parseVerificationArgs(['--phase2', '--phase3'])); // NEW
    assert.throws(() => parseVerificationArgs(['--dev', '--phase3', '--group', 'csa'])); // NEW // CHANGE
    assert.equal(parseVerificationArgs(['--list']).list, true); // CHANGE
    assert.equal(parseVerificationArgs(['--dev', '--group', 'native', '--workflow', 'gift']).workflow, 'gift'); // CHANGE
    for (const argv of [ // CHANGE
        ['--unknown'], ['--dev'], ['--dev', '--group'], ['--dev', '--group', 'missing'], ['--group', 'domain'], // CHANGE
        ['--dev', '--phase2', '--group', 'domain'], ['--dev', '--group', 'native'], // CHANGE
        ['--dev', '--group', 'native', '--workflow', 'missing'], ['--dev', '--group', 'ui', '--workflow', 'gift'], // CHANGE
        ['--phase2', '--phase2'], ['--list', '--phase2'], ['--dev', '--group', 'ui', '--group', 'domain'] // CHANGE
    ]) assert.throws(() => parseVerificationArgs(argv), undefined, argv.join(' ')); // CHANGE
}); // CHANGE

test('each named group selects present files once and keeps legacy recovery out of owner trading', async () => { // CHANGE
    const names = await fs.readdir(path.join(project, 'test')); // CHANGE
    for (const group of Object.keys(developmentGroups)) { // CHANGE
        const options = parseVerificationArgs(['--dev', '--group', group, ...(group === 'native' ? ['--workflow', 'gift'] : [])]); // CHANGE
        const [lane] = developmentLanes(options, names); // CHANGE
        assert.equal(lane.concurrency, 1); assert.equal(lane.files.length, new Set(lane.files).size); // CHANGE
        assert.throws(() => developmentLanes(options, names.filter(name => name !== lane.files[0])), /Missing selected test file/); // CHANGE
    } // CHANGE
    assert.ok(!developmentGroups.trading.includes('trellis-exchange-preparation.test.mjs')); // CHANGE
    assert.ok(developmentGroups.transport.includes('trellis-exchange-preparation.test.mjs')); // CHANGE
}); // CHANGE

test('acceptance includes all relocated suites without workflow filters or duplicate files', async () => { // CHANGE
    const names = await fs.readdir(path.join(project, 'test')); // CHANGE
    for (const phase2 of [false, true]) { // CHANGE
        const lanes = acceptanceLanes(names, phase2), files = lanes.flatMap(lane => lane.files); // CHANGE
        assert.equal(files.length, new Set(files).size); assert.ok(lanes.every(lane => !lane.workflow)); // CHANGE
        for (const file of ['trellis-exchange-preparation.test.mjs', 'trellis-exchange-owner-trading.test.mjs', 'trellis-exchange-transport-integration.test.mjs', 'trellis-exchange-verification.test.mjs']) assert.ok(files.includes(file), file); // CHANGE
        assert.equal(lanes[0].concurrency, 1); // CHANGE
    } // CHANGE
}); // CHANGE

test('Phase 3 acceptance requires CSA service, Chromium and native selections without inheriting Phase 2 acceptance', async () => { // NEW
    const names = await fs.readdir(path.join(project, 'test')), lanes = phase3Lanes(names), files = lanes.flatMap(lane => lane.files); // NEW
    assert.ok(files.includes('trellis-csa-owner.test.mjs')); assert.ok(files.includes('trellis-csa-service.test.mjs')); // NEW
    assert.ok(files.includes('trellis-csa-electron.test.cjs')); assert.deepEqual(lanes.at(-1).files, ['trellis-csa-runtime.test.mjs']); // NEW
    assert.equal(files.length, new Set(files).size); assert.ok(lanes.every(lane => !lane.workflow)); // NEW
    for (const name of files) assert.ok(names.includes(name), name); // NEW
}); // NEW

test('native workflow selectors match exactly one existing top-level scenario', async () => { // CHANGE
    const source = await fs.readFile(path.join(project, 'test/trellis-garden-communities-runtime.test.mjs'), 'utf8'); // CHANGE
    const names = [...source.matchAll(/^test\('([^']+)',/gm)].map(match => match[1]); // CHANGE: workflow identity depends on the top-level test name, including scenarios with their own bounded options.
    for (const workflow of Object.values(nativeWorkflows)) assert.equal(names.filter(name => name === workflow).length, 1, workflow); // CHANGE
}); // CHANGE

/** Produce the same reporter events as a child, with configurable failures and cleanup evidence. */ // CHANGE
async function reportedLane(t, changes = {}) { // CHANGE
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-verification-')); // CHANGE
    t.after(() => fs.rm(directory, { recursive: true, force: true })); // CHANGE
    const native = changes.native !== false, name = changes.name || nativeWorkflows.gift; // CHANGE
    const file = native ? 'trellis-garden-communities-runtime.test.mjs' : 'trellis-exchange-core.test.mjs'; // CHANGE
    let invocation; // CHANGE
    const lane = { name: native ? 'native' : 'domain', files: [file], ...(native && !changes.acceptance ? { workflow: nativeWorkflows.gift } : {}) }; // CHANGE
    const execute = async input => { // CHANGE
        invocation = input; const absolute = path.join(project, 'test', file); // CHANGE
        const skipped = changes.skipped || false, counts = { tests: 1, passed: skipped ? 0 : 1, failed: 0, skipped: skipped ? 1 : 0, cancelled: 0, todo: 0 }; // CHANGE
        const events = [{ type: 'test:pass', data: { file: absolute, name, skip: skipped, details: { duration_ms: 5 } } }]; // CHANGE
        if (changes.failure) { events[0].type = 'test:fail'; events[0].data.details.error = { message: 'Original domain failure' }; counts.passed = 0; counts.failed = 1; } // CHANGE
        if (changes.cancelled) { counts.passed = 0; counts.cancelled = 1; } // CHANGE
        if (changes.noTests) { events.length = 0; counts.tests = 0; counts.passed = 0; } // CHANGE
        if (changes.extra) { // CHANGE
            events.push({ type: 'test:pass', data: { file: absolute, name: 'unrelated workflow', skip: true, details: {} } }); counts.tests++; counts.skipped++; // CHANGE
        } // CHANGE
        if (native && !changes.noCleanup) events.push({ type: 'test:stdout', data: { message: 'RUNTIME_CLEANUP:' + JSON.stringify({ root: directory, services: [{ ok: true, forced: !!changes.forced }] }) + '\n' } }); // CHANGE
        if (!changes.noSummary) events.push({ type: 'test:summary', data: { success: true, counts, duration_ms: 5 } }); // CHANGE
        await input.output.writeFile(changes.truncated ? '{invalid' : events.map(event => JSON.stringify(event)).join('\n')); // CHANGE
        return { exitCode: changes.exitCode || 0, ...(changes.signal ? { signal: changes.signal } : {}) }; // CHANGE
    }; // CHANGE
    return { result: await runLane(lane, directory, execute), invocation, directory }; // CHANGE
} // CHANGE

test('selected native workflow sets opt-in, preserves exact filtering, and records intentional exclusions', async t => { // CHANGE
    const { result, invocation, directory } = await reportedLane(t, { extra: true }); // CHANGE
    assert.equal(result.status, 'passed'); assert.equal(invocation.env.TRELLIS_SYNCTHING_RUNTIME_TEST, '1'); // CHANGE
    assert.ok(invocation.args.includes('--test-concurrency=1')); // CHANGE
    assert.ok(invocation.args.includes('--test-name-pattern=^' + nativeWorkflows.gift + '$')); // CHANGE
    assert.deepEqual(result.selection.intentionallyExcluded, ['unrelated workflow']); // CHANGE
    assert.equal(result.selection.scope, 'one exact top-level scenario and its descendants'); assert.match(result.selection.excludedScope, /all other top-level scenarios/); // CHANGE
    assert.equal(result.confirmedCleanup, true); assert.ok(result.hashes['events.ndjson']); // CHANGE
    assert.equal(JSON.parse(await fs.readFile(path.join(directory, 'report.json'), 'utf8')).selection.workflow, nativeWorkflows.gift); // CHANGE
}); // CHANGE

test('acceptance does not inherit development selection and rejects skipped coverage', async t => { // CHANGE
    const { result, invocation } = await reportedLane(t, { acceptance: true }); // CHANGE
    assert.equal(result.status, 'passed'); assert.ok(!invocation.args.some(arg => arg.startsWith('--test-name-pattern'))); // CHANGE
    assert.equal((await reportedLane(t, { acceptance: true, extra: true })).result.status, 'failed'); // CHANGE
}); // CHANGE

test('unexpected skips, wrong workflow, missing summaries, forced cleanup and process failures reject evidence', async t => { // CHANGE
    for (const changes of [{ skipped: true }, { name: 'another workflow' }, { noTests: true }, { cancelled: true }, { failure: true }, { noSummary: true }, { noCleanup: true }, { forced: true }, { exitCode: 7 }, { signal: 'SIGTERM' }, { truncated: true }]) { // CHANGE
        const { result } = await reportedLane(t, changes); assert.equal(result.status, 'failed', JSON.stringify(changes)); // CHANGE
        if (changes.exitCode) assert.equal(result.exitCode, changes.exitCode); // CHANGE
        if (changes.truncated) assert.ok(result.reportError); // CHANGE
        if (changes.failure) assert.equal(result.failures[0].error, 'Original domain failure'); // CHANGE
    } // CHANGE
}); // CHANGE

test('non-native selected groups require no daemon cleanup', async t => { // CHANGE
    const { result, invocation } = await reportedLane(t, { native: false }); // CHANGE
    assert.equal(result.status, 'passed'); assert.equal(result.nativeCleanup.length, 0); // CHANGE
    assert.ok(!invocation.args.some(arg => arg.startsWith('--test-name-pattern'))); // CHANGE
}); // CHANGE

test('missing child files preserve launch failure and raw artifacts', async t => { // CHANGE
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-verification-missing-')); // CHANGE
    t.after(() => fs.rm(directory, { recursive: true, force: true })); // CHANGE
    const result = await runLane({ name: 'domain', files: ['missing-verification-fixture.test.mjs'] }, directory); // CHANGE
    assert.equal(result.status, 'failed'); assert.notEqual(result.exitCode, 0); assert.equal(result.summaryPresent, false); // CHANGE
    assert.match(await fs.readFile(path.join(directory, 'stderr.log'), 'utf8'), /missing-verification-fixture/); // CHANGE
}); // CHANGE

test('explicit files stay inside existing Exchange/CSA coverage and cannot narrow acceptance', async () => { // CHANGE
    const names = await fs.readdir(path.join(project, 'test')); // CHANGE
    for (const file of ['trellis-csa-owner.test.mjs', 'trellis-csa-runtime.test.mjs', 'trellis-inventories-electron.test.cjs']) { // CHANGE
        const options = parseVerificationArgs(['--dev', '--file', file]), [lane] = developmentLanes(options, names); // CHANGE
        assert.deepEqual(lane.files, [file]); assert.equal(lane.concurrency, 1); // CHANGE
        assert.equal(lane.name, file.includes('-runtime.') ? 'native' : file.includes('-electron.') ? 'electron' : 'selected'); // CHANGE
        assert.throws(() => developmentLanes(options, names.filter(name => name !== file)), /Missing selected test file/); // CHANGE
    } // CHANGE
    assert.throws(() => developmentLanes({ file: 'icon-assets.test.cjs' }, names), /outside Exchange\/CSA/); // CHANGE
    for (const argv of [ // CHANGE
        ['--file', 'trellis-csa-owner.test.mjs'], ['--phase3', '--file', 'trellis-csa-owner.test.mjs'], // CHANGE
        ['--dev', '--file', '../trellis-csa-owner.test.mjs'], ['--dev', '--file', 'C:\\trellis-csa-owner.test.mjs'], // CHANGE
        ['--dev', '--file', 'trellis-csa-owner.test.mjs', '--group', 'csa'], ['--dev', '--file', 'trellis-csa-owner.test.mjs', '--workflow', 'gift'], // CHANGE
        ['--dev', '--group', 'csa', '--test-name', 'one test'], ['--dev', '--file'], ['--dev', '--file', 'trellis-csa-owner.test.mjs', '--test-name'], // CHANGE
        ['--dev', '--file', 'trellis-csa-owner.test.mjs', '--file', 'trellis-csa-owner.test.mjs'] // CHANGE
    ]) assert.throws(() => parseVerificationArgs(argv), undefined, argv.join(' ')); // CHANGE
}); // CHANGE

test('exact scenario selection includes children and rejects selected skips and ambiguous parents', async t => { // CHANGE
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-verification-parent-')); // CHANGE
    t.after(() => fs.rm(directory, { recursive: true, force: true })); // CHANGE
    for (const [index, workflow, expected] of [[0, 'selected parent [literal].', 'passed'], [1, 'parent with skipped child', 'failed'], [2, 'duplicate parent', 'failed'], [3, 'missing scenario', 'failed'], [4, 'parent with failed child', 'failed']]) { // CHANGE
        const result = await runLane({ name: 'selected', files: ['fixtures/exchange-verification-scenarios.cjs'], workflow }, path.join(directory, String(index))); // CHANGE
        assert.equal(result.status, expected, workflow); // CHANGE
        if (expected === 'passed') { assert.equal(result.counts.passed, 3); assert.equal(result.counts.skipped, 0); } // CHANGE
    } // CHANGE
}); // CHANGE

test('selection evidence does not excuse unrelated passes or selected skipped descendants', () => { // CHANGE
    const event = (name, nesting = 0, skip = false) => ({ type: 'test:pass', data: { name, nesting, file: 'fixture.cjs', skip } }); // CHANGE
    assert.equal(scenarioSelection([event('child', 1), event('parent'), event('outside', 0, true)], 'parent').valid, true); // CHANGE
    assert.equal(scenarioSelection([event('parent'), event('outside')], 'parent').valid, false); // CHANGE
    assert.deepEqual(scenarioSelection([event('child', 1, true), event('parent')], 'parent').excluded, []); // CHANGE
}); // CHANGE

test('source checkpoints stop later lanes and preserve changed input names', async t => { // CHANGE
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-verification-checkpoint-')); // CHANGE
    t.after(() => fs.rm(directory, { recursive: true, force: true })); // CHANGE
    const before = { same: 'a', removed: 'b', edited: 'old' }, after = { same: 'a', edited: 'new', added: 'c' }; // CHANGE
    const changes = changedInputs(before, after, 'binary-old', 'binary-new'); // CHANGE
    assert.deepEqual(changes, ['removed', 'edited', 'added', 'bundled Syncthing binary']); // CHANGE
    const lanes = ['focused', 'electron', 'native'].map(name => ({ name })); // CHANGE
    for (const mode of ['drift', 'failed', 'stable']) { // CHANGE
        const output = path.join(directory, mode); await fs.mkdir(output); const launched = [], checked = []; // CHANGE
        const result = await runAcceptanceLanes(lanes, output, async lane => { checked.push(lane.name); return mode === 'drift' ? changes : []; }, async lane => { launched.push(lane.name); return { name: lane.name, status: mode === 'failed' ? 'failed' : 'passed', counts: {} }; }); // CHANGE
        assert.deepEqual(launched, mode === 'stable' ? ['focused', 'electron', 'native'] : ['focused']); assert.deepEqual(checked, launched); // CHANGE
        assert.deepEqual(result.changedSources, mode === 'drift' ? changes : []); // CHANGE
        assert.deepEqual(JSON.parse(await fs.readFile(path.join(output, 'checkpoints.json'), 'utf8')), result.checkpoints); // CHANGE
    } // CHANGE
}); // CHANGE

test('fixture timing is opt-in and records phase metadata without fixture contents', t => { // CHANGE
    const original = process.env.TRELLIS_TEST_PROFILE; // CHANGE
    t.after(() => { if (original === undefined) delete process.env.TRELLIS_TEST_PROFILE; else process.env.TRELLIS_TEST_PROFILE = original; }); // CHANGE
    const log = t.mock.method(console, 'log', () => {}); delete process.env.TRELLIS_TEST_PROFILE; // CHANGE
    const ordinary = fixtureProfile(t, 'fixture'); ordinary.mark('setup'); ordinary.ready(); ordinary.mark('scenario'); ordinary.finish(); // CHANGE
    assert.equal(log.mock.callCount(), 0); process.env.TRELLIS_TEST_PROFILE = '1'; // CHANGE
    const diagnostic = fixtureProfile(t, 'fixture'); diagnostic.mark('setup'); diagnostic.ready(); diagnostic.mark('scenario'); diagnostic.mark('cleanup'); diagnostic.finish(); // CHANGE
    assert.equal(log.mock.callCount(), 1); // CHANGE
    const message = log.mock.calls[0].arguments[0]; assert.ok(message.startsWith('FIXTURE_PROFILE:')); // CHANGE
    const record = JSON.parse(message.slice('FIXTURE_PROFILE:'.length)); // CHANGE
    assert.deepEqual(Object.keys(record).sort(), ['fixture', 'phases', 'test', 'version']); // CHANGE
    assert.deepEqual(record.phases.map(phase => phase.phase), ['setup', 'scenario', 'cleanup']); // CHANGE
    assert.ok(record.phases.every(phase => Number.isFinite(phase.durationMs) && phase.durationMs >= 0)); // CHANGE
}); // CHANGE

test('CPU diagnostics write to short artifact slots even when report paths are long', async t => { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-verification-cpu-')); // CHANGE
    t.after(() => fs.rm(root, { recursive: true, force: true })); // CHANGE
    const directory = path.join(root, 'x'.repeat(Math.max(1, 200 - root.length - 1))); // CHANGE
    const result = await profileFile('fixtures/exchange-profile-smoke.cjs', directory, [], { testNamePattern: '^profiling infrastructure sample$' }); // CHANGE: exercise identical real-child selection in all four samples.
    assert.equal(result.status, 'passed'); // CHANGE
    assert.equal(result.samples.length, 4); assert.ok(result.samples.slice(0, 3).every(sample => sample.fixtureRecords === 0)); // CHANGE
    assert.equal(result.samples[3].fixtureRecords, 1); assert.ok(result.cpu.profiles.length > 0); // CHANGE
    const profile = JSON.parse(await fs.readFile(path.join(result.cpu.directory, result.cpu.profiles[0]), 'utf8')); assert.ok(profile.nodes.length > 0); // CHANGE
    assert.equal(result.samples[3].profileCommand.environment.TRELLIS_TEST_PROFILE, '1'); // CHANGE
    assert.ok(result.samples[3].profileCommand.args.includes('--cpu-prof-dir=' + result.cpu.directory)); // CHANGE
    assert.ok(result.samples.every(sample => sample.profileCommand.args.includes('--test-name-pattern=^profiling infrastructure sample$'))); // NEW
    assert.ok(result.samples.every(sample => sample.selection.testNamePattern === '^profiling infrastructure sample$' && sample.counts.passed === 1)); // NEW
}); // CHANGE
