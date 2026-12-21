/** Reject false qualification and unsafe cleanup/manifest inputs without requiring Docker. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import { campaignPath, tapCounts, accepted, requiredStages, hash, command, localDockerHost, localDockerEnvironment } from '../scripts/lib/hosted-local.mjs'; // NEW
import { verifyPackage } from '../scripts/hosted-local-integrity.mjs'; // NEW
test('acceptance requires every gate, current sources, no skipped tests and confirmed client cleanup', () => { // NEW
    const counts = { tests: 3, pass: 3, fail: 0, cancelled: 0, skipped: 0, todo: 0 }, report = { sourceHash: 'candidate', stages: Object.fromEntries(requiredStages.map(name => [name, { status: 'passed' }])), cleanup: { status: 'passed' } }; // NEW
    report.stages['linux-suites'].evidence = { ...counts }; report.stages.https.evidence = { ...counts }; report.stages.windows.evidence = { cleanupConfirmed: true }; assert.equal(accepted(report, 'candidate'), true); // NEW
    assert.equal(accepted(report, 'changed'), false); report.stages.https.evidence.skipped = 1; assert.equal(accepted(report, 'candidate'), false); report.stages.https.evidence.skipped = 0; report.stages.windows.evidence.cleanupConfirmed = false; assert.equal(accepted(report, 'candidate'), false); // NEW
    report.stages.windows.evidence.cleanupConfirmed = true; delete report.stages.takeover; assert.equal(accepted(report, 'candidate'), false); // NEW
}); // NEW
test('TAP acceptance rejects a zero exit with missing, skipped, cancelled or partial results', () => { // NEW
    const good = '# tests 3\n# pass 3\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n'; assert.equal(tapCounts(good).tests, 3); // NEW
    for (const bad of ['', good.replace('# pass 3', '# pass 2'), good.replace('# skipped 0', '# skipped 1'), good.replace('# cancelled 0', '# cancelled 1'), good.replace('# tests 3', '# tests 0')]) assert.throws(() => tapCounts(bad), /incomplete/); // NEW
}); // NEW
test('campaign paths cannot name another workspace, parent, absolute path or sibling', () => { // NEW
    const base = path.join(os.tmpdir(), 'hosted-local'), id = 'run-' + 'a'.repeat(24); assert.equal(path.dirname(campaignPath(base, id)), base); for (const bad of ['../other', base, 'run-' + 'b'.repeat(25), id + '/child']) assert.throws(() => campaignPath(base, bad)); // NEW
}); // NEW
test('hosted staging includes the npm lock and verifies it before installing', async () => {
    const staging = await fs.readFile(new URL('../scripts/package-hosted-pilot.mjs', import.meta.url), 'utf8');
    assert.match(staging, /'package-lock\.json'/);
    const dockerfile = await fs.readFile(new URL('../deploy/Dockerfile.hosted', import.meta.url), 'utf8');
    assert.match(dockerfile, /node scripts\/hosted-local-integrity\.mjs[^]*npm ci --include=dev[^]*npm run electron:install/);
});
test('package verification rejects changed bytes, duplicate entries and traversal', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-package-integrity-')); t.after(() => fs.rm(root, { recursive: true, force: true })); const file = { path: 'package-lock.json', sha256: hash('original') }; await fs.writeFile(path.join(root, file.path), 'original'); // NEW
    const manifest = files => fs.writeFile(path.join(root, 'source-manifest.json'), JSON.stringify({ version: 1, files })); await manifest([file]); assert.equal((await verifyPackage(root)).files, 1); // NEW
    await fs.writeFile(path.join(root, file.path), 'changed'); await assert.rejects(verifyPackage(root), /integrity/); await manifest([file, file]); await fs.writeFile(path.join(root, file.path), 'original'); await assert.rejects(verifyPackage(root), /duplicate/); await manifest([{ ...file, path: '../source.js' }]); await assert.rejects(verifyPackage(root), /Unsafe/); // NEW
}); // NEW
test('command evidence is flushed and nonzero child exits cannot pass silently', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-command-evidence-')); t.after(() => fs.rm(root, { recursive: true, force: true })); const log = path.join(root, 'command.log'); // NEW
    const result = await command(process.execPath, ['-e', 'console.log("native-result");console.error("diagnostic");'], { log }); assert.match(result.stdout, /native-result/); assert.match(await fs.readFile(log, 'utf8'), /diagnostic/); await assert.rejects(command(process.execPath, ['-e', 'process.exit(9)']), /exited 9/); // NEW
}); // NEW
test('additional context files cannot silently enter a package build', async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-build-context-')); t.after(() => fs.rm(root, { recursive: true, force: true })); await fs.writeFile(path.join(root, 'code.js'), 'public'); await fs.writeFile(path.join(root, 'source-manifest.json'), JSON.stringify({ version: 1, files: [{ path: 'code.js', sha256: hash('public') }] })); await fs.writeFile(path.join(root, 'private.key'), 'synthetic secret'); // NEW
    await assert.rejects(verifyPackage(root), /Unexpected package input/); assert.equal((await verifyPackage(root, { allowInstalledFiles: true })).files, 1); // NEW
}); // NEW
test('local qualification cannot inherit a remote Docker destination or alter the user environment', () => { // NEW
    const original = { PATH: 'keep', DOCKER_HOST: 'tcp://remote:2376', DOCKER_CONTEXT: 'production', DOCKER_TLS_VERIFY: '1', DOCKER_CERT_PATH: '/private', BUILDX_BUILDER: 'remote', BUILDX_HOST: 'tcp://remote', BUILDKIT_HOST: 'tcp://remote', COMPOSE_BAKE: 'true' }, env = localDockerEnvironment(original); assert.deepEqual(env, { PATH: 'keep' }); assert.equal(original.DOCKER_CONTEXT, 'production'); assert.equal(localDockerHost, 'npipe:////./pipe/dockerDesktopLinuxEngine'); // NEW
}); // NEW
