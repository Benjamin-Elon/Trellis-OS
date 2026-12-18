const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const root = path.resolve(__dirname, '..');

test('release candidate disables update discovery in the packaged app', async () => {
    const { disableUpdate } = await import('../src/main/disableUpdate.js');
    assert.equal(disableUpdate('2.8.0-rc.1'), true);
    assert.equal(disableUpdate('2.8.0-rc.10'), true);
    for (const platform of ['win32','linux','darwin']) {
        assert.equal(disableUpdate('2.8.0-rc.2', platform), true);
        assert.equal(disableUpdate('2.8.0', platform), platform === 'darwin');
    }
    assert.match(fs.readFileSync(path.join(root,'src/main/electron.js'),'utf8'), /disUpPkg\(app\.getVersion\(\)\)/);
});

test('release and candidate packaging use no publisher credentials or notarization', () => {
    for (const os of ['mac-arm64', 'mac-x64', 'linux-mac']) {
        const config = require('../electron-builder-' + os + '.json');
        assert.equal(config.mac.identity, os === 'mac-x64' ? null : '-');
        assert.equal(config.mac.notarize, false);
        assert.equal(config.afterSign, undefined);
    }
    for (const job of ['release', 'desktop-candidate']) {
        const file = fs.readFileSync(path.join(root, '../.github/workflows', job + '.yml'), 'utf8');
        const workflow = require('js-yaml').load(file);
        assert.equal((workflow.jobs.build?.env || workflow.env).CSC_IDENTITY_AUTO_DISCOVERY, 'false');
        assert.doesNotMatch(file, /CSC_LINK|CSC_KEY_PASSWORD|APPLEID|APPLE_TEAM_ID|APPLE_API_KEY|WIN_CSC|AZURE_SIGN/);
    }
});

test('candidate CI is branch-only, nonpublishing, native, and retains only reports', () => {
    const file = fs.readFileSync(path.join(root,'../.github/workflows/desktop-candidate.yml'),'utf8');
    const workflow = require('js-yaml').load(file);
    assert.deepEqual(workflow.permissions, {contents:'read'});
    assert.deepEqual(workflow.on,{push:{branches:['codex/desktop-2.8.0-rc.2']}});
    const {packages} = workflow.jobs;
    assert.equal(packages.strategy['fail-fast'],false);
    assert.doesNotMatch(file,/--publish always|gh release|git tag|--no-sandbox|release:prepare|secrets\./);
    assert.match(file,/--publish never/);
    const matrix = packages.strategy.matrix.include;
    assert.equal(matrix.length,18);
    assert.equal(new Set(matrix.map(row=>row.runner+' '+row.format)).size,18);
    for (const row of matrix) {
        const config = require('../electron-builder-' + row.config + '.json');
        assert.ok(config[row.os].target.some(entry=>entry.target === row.format && entry.arch.includes(row.arch)));
        assert.ok((config[row.os].fileAssociations || config.fileAssociations).some(entry=>entry.ext === 'trellis-invite'));
    }
    const uploads = packages.steps.filter(step=>step.uses?.startsWith('actions/upload-artifact'));
    assert.equal(uploads.length,1);
    for (const file of uploads[0].with.path.trim().split('\n')) {
        assert.match(file,/^drawio-desktop\/(dist\/qualification|\.test-artifacts\/linux-package-runtime)\/(manifest|result)\.json$/);
    }
});

test('draft checksums require all architectures and reject incomplete or changed packages', async t => {
    const { requiredAssets, packages, checksums } = require('../../.github/scripts/release-checksums.cjs');
    const { version } = require('../package.json');
    const names = requiredAssets(version);
    assert.equal(names.length, 15);
    const digest = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
    const assets = names.map((name, i) => ({ name, id: 'pkg-' + i, state: 'uploaded', size: 3, digest: 'sha256:' + digest }));
    const draft = { isDraft: true, tagName: 'v' + version, assets };
    const files = packages(draft, version);
    assert.throws(() => packages({ ...draft, isDraft: false }, version), /published/);
    assert.throws(() => packages({ ...draft, tagName: 'v0.0.0' }, version));
    for (const asset of assets) {
        assert.throws(() => packages({ ...draft, assets: assets.filter(other => other !== asset) }, version), /exactly one/);
    }
    assert.throws(() => packages({ ...draft, assets: assets.concat(assets[0]) }, version), /exactly one/);
    assert.throws(() => packages({ ...draft, assets: [{ ...assets[0], state: 'new' }, ...assets.slice(1)] }, version), /Incomplete/);
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'trellis-checksums-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    for (const file of names) fs.writeFileSync(path.join(dir, file), 'abc');
    assert.equal(await checksums(dir, files), names.map(name => digest + '  ' + name + '\n').join(''));
    fs.writeFileSync(path.join(dir, names[0]), 'bad');
    await assert.rejects(checksums(dir, files), /Wrong digest/);
    fs.writeFileSync(path.join(dir, names[0]), 'ab');
    await assert.rejects(checksums(dir, files), /Wrong size/);
    const workflow = require('js-yaml').load(fs.readFileSync(path.join(root, '../.github/workflows/release.yml'), 'utf8'));
    assert.deepEqual(workflow.jobs.checksums.needs, ['validate', 'build']);
    assert.ok(workflow.jobs.checksums.steps.some(step => step.run === 'node .github/scripts/release-checksums.cjs'));
});

test('a modified ASAR payload cannot qualify even when its header and file length match', async t => {
    const asar = require('@electron/asar');
    const { verifyIntegrity } = require('../scripts/inspect-desktop-archive.cjs');
    const directory = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'trellis-archive-'));
    t.after(() => fs.rmSync(directory,{recursive:true,force:true}));
    const source = path.join(directory,'source'), file = path.join(directory,'app.asar');
    fs.mkdirSync(source);
    fs.writeFileSync(path.join(source,'test.js'),'module.exports = 1;');
    await asar.createPackage(source,file);
    assert.equal(verifyIntegrity(file),1);
    const bytes = fs.readFileSync(file);
    bytes[bytes.length - 1] ^= 1;
    fs.writeFileSync(file,bytes);
    assert.throws(() => verifyIntegrity(file), /Corrupted ASAR entry/);
});

test('Linux inspection loads and rejects binaries from the wrong architecture', t => {
    const { assertNative } = require('../scripts/inspect-linux-packages.cjs');
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'trellis-elf-'));
    t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
    const file = path.join(dir,'binary');
    const header = Buffer.alloc(64);
    header.write('7f454c4602',0,'hex');
    header.writeUInt16LE(process.arch === 'arm64' ? 183 : 62,18);
    fs.writeFileSync(file,header);
    assertNative(file);
    header.writeUInt16LE(process.arch === 'arm64' ? 62 : 183,18);
    fs.writeFileSync(file,header);
    assert.throws(() => assertNative(file));
});
