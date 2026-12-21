/** Verify orchestration and invalidation without launching native services recursively. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import os from 'node:os'; // CHANGE
import path from 'node:path'; // CHANGE
import { fullSuiteCommands, runFullSuite, sourceManifest } from '../scripts/test-full-suite.mjs'; // CHANGE
import { execFile } from 'node:child_process'; // CHANGE
import { promisify } from 'node:util'; // CHANGE

test('source audit includes root branding bytes and excludes generated nested builds', async t => { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-source-audit-')); // CHANGE
    t.after(async () => { if (path.dirname(path.resolve(root)) !== path.resolve(os.tmpdir()) || !path.basename(root).startsWith('trellis-source-audit-')) throw Error('Unexpected audit fixture path.'); await fs.rm(root, { recursive: true, force: true }); }); // CHANGE
    await promisify(execFile)('git', ['init', '--quiet'], { cwd: root, windowsHide: true }); // CHANGE
    const cordova = 'android-companion/android/capacitor-cordova-android-plugins'; await fs.writeFile(path.join(root, '.gitignore'), cordova + '/\npackage-lock.json\n'); // CHANGE: required generated inputs and dependency locks must be audited even when Git ignores them.
    for (const name of ['.npmrc', 'build/branding/mark.png', 'build/fuses.cjs', 'src/main.cjs', 'trellis_database/Trellis_database.sqlite', 'yarn.lock', 'audio/prompt.mp3', 'android/app/build/generated.cjs', 'node_modules/generated.cjs', cordova + '/build.gradle', cordova + '/src/main/AndroidManifest.xml', cordova + '/build/generated.cjs', 'package-lock.json', 'android-companion/package-lock.json']) { await fs.mkdir(path.dirname(path.join(root, name)), { recursive: true }); await fs.writeFile(path.join(root, name), 'before'); } // CHANGE
    const before = await sourceManifest(root); assert.deepEqual(Object.keys(before), ['.npmrc', cordova + '/build.gradle', cordova + '/src/main/AndroidManifest.xml', 'android-companion/package-lock.json', 'audio/prompt.mp3', 'build/branding/mark.png', 'build/fuses.cjs', 'package-lock.json', 'src/main.cjs', 'trellis_database/Trellis_database.sqlite', 'yarn.lock']); // CHANGE
    await fs.writeFile(path.join(root, 'build/branding/mark.png'), 'after'); const after = await sourceManifest(root); // CHANGE
    assert.notEqual(after['build/branding/mark.png'], before['build/branding/mark.png']); assert.equal(after['src/main.cjs'], before['src/main.cjs']); // CHANGE
    await fs.writeFile(path.join(root, 'package-lock.json'), 'changed desktop dependency');
    assert.notEqual((await sourceManifest(root))['package-lock.json'], before['package-lock.json']);
    await fs.writeFile(path.join(root, cordova, 'build.gradle'), 'changed Gradle input'); assert.notEqual((await sourceManifest(root))[cordova + '/build.gradle'], before[cordova + '/build.gradle']); // CHANGE
    await fs.writeFile(path.join(root, 'android-companion/package-lock.json'), 'changed dependency input'); assert.notEqual((await sourceManifest(root))['android-companion/package-lock.json'], before['android-companion/package-lock.json']); // CHANGE
}); // CHANGE

test('full suite enables every opt-in once and keeps independent suites in order', () => { // CHANGE
    const suites = fullSuiteCommands('/tmp/full'); // CHANGE
    assert.deepEqual(suites.map(suite => suite.name), ['node', 'python', 'android-host', 'android-jvm', 'android-native-ownership', 'production-home']); // CHANGE
    assert.deepEqual(suites[0].env, { TRELLIS_SYNCTHING_RUNTIME_TEST: '1', TRELLIS_SAVE_STRESS_TEST: '1', TRELLIS_DIALOG_BENCHMARK: '1', TRELLIS_GARDEN_JOIN_ELECTRON_TEST: '1', TRELLIS_IDENTITY_LOGIN_ELECTRON_TEST: '1', TRELLIS_PROOF_NATIVE_TEST: '1' }); // CHANGE
    assert.ok(suites[3].args.includes(':app:testDebugUnitTest')); // CHANGE
    assert.ok(suites[3].args.includes('--rerun-tasks')); // CHANGE: a full validation must execute JVM tests even when source hashes are unchanged.
}); // CHANGE

test('full suite continues after failure and reports changing inputs independently', async t => { // CHANGE
    const output = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-full-runner-')); t.after(() => fs.rm(output, { recursive: true, force: true })); // CHANGE
    let read = 0, active = false; const seen = []; // CHANGE
    const result = await runFullSuite(output, { suites: [{ name: 'first' }, { name: 'second' }], manifest: async () => ({ 'source.js': ++read === 1 ? 'before' : 'after' }), execute: async suite => { assert.equal(active, false); active = true; await new Promise(resolve => setTimeout(resolve, 5)); seen.push(suite.name); active = false; return { exitCode: seen.length === 1 ? 1 : 0 }; } }); // CHANGE
    assert.deepEqual(seen, ['first', 'second']); assert.equal(result.status, 'failed'); assert.equal(result.sourceStable, false); assert.deepEqual(result.changedSources, ['source.js']); // CHANGE
    assert.equal(JSON.parse(await fs.readFile(path.join(output, 'summary.json'))).suites.length, 2); // CHANGE
    const invalidated = await runFullSuite(output, { suites: [{ name: 'only' }], manifest: async () => ({ 'source.js': String(++read) }), execute: async () => ({ exitCode: 0 }) }); // CHANGE
    assert.equal(invalidated.status, 'invalidated'); // CHANGE
}); // CHANGE
