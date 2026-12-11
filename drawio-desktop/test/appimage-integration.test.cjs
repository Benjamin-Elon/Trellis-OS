/** The build must ship the exact executable-scoped policy and installer that qualification exercises. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os'); // NEW
const { execFileSync } = require('node:child_process'); // NEW
const bundle = require('../build/appimage.cjs'); // NEW
test('real AppImage builds emit a complete integration bundle through the configured build hook', async t => { // NEW
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-appimage-bundle-')); t.after(() => fs.rm(directory, { recursive: true, force: true })); // NEW
    const config = JSON.parse(await fs.readFile(path.join(__dirname, '../electron-builder-linux-mac.json'), 'utf8')); // NEW
    assert.equal(config.afterAllArtifactBuild, 'build/appimage.cjs'); assert.deepEqual(config.appImage.executableArgs, ['--enable-sandbox']); // NEW
    const [artifact] = await bundle({ outDir: directory, artifactPaths: [path.join(directory, 'Trellis.AppImage')] }); // NEW
    const names = execFileSync('tar', ['-tzf', artifact], { encoding: 'utf8', windowsHide: true }).trim().split(/\r?\n/).sort(); // NEW
    assert.deepEqual(names, ['README.txt', 'install.sh', 'trellis-os-appimage.profile']); // NEW
    const extracted = path.join(directory, 'extracted'); await fs.mkdir(extracted); execFileSync('tar', ['-xzf', artifact, '-C', extracted], { windowsHide: true }); // NEW
    for (const name of names) assert.deepEqual(await fs.readFile(path.join(extracted, name)), await fs.readFile(path.join(__dirname, '../build/appimage', name))); // NEW
    const policy = await fs.readFile(path.join(extracted, 'trellis-os-appimage.profile'), 'utf8'); // NEW
    assert.match(policy, /profile "trellis-os-appimage" "\/opt\/trellis-os-appimage\/Trellis-OS\.AppImage" flags=\(unconfined\)/); assert.match(policy, /\buserns,/); // NEW
    assert.doesNotMatch(policy, /\*|\/tmp\/|\/home\//); // NEW: a future edit must not attach namespace eligibility to writable mount or download wildcards.
}); // NEW
test('non-AppImage builds do not emit a companion integration artifact', async t => { // NEW
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-appimage-skipped-')); t.after(() => fs.rm(directory, { recursive: true, force: true })); // NEW
    assert.deepEqual(await bundle({ outDir: directory, artifactPaths: ['Trellis.deb', 'Trellis.dmg'] }), []); assert.deepEqual(await fs.readdir(directory), []); // NEW
}); // NEW

/** Exercise the installer's actual ownership check against old, new, and unrelated profile headers. */ // CHANGE
test('AppImage ownership accepts both brand spellings without accepting unrelated profiles', async t => { // CHANGE
    const bash = process.platform === 'win32' ? path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Git/bin/bash.exe') : 'bash'; // CHANGE
    if (process.platform === 'win32') { try { await fs.access(bash); } catch { t.skip('Git Bash is required to exercise the installer ownership check on Windows'); return; } } // CHANGE
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-appimage-ownership-')); t.after(() => fs.rm(directory, { recursive: true, force: true })); // CHANGE
    const installer = await fs.readFile(path.join(__dirname, '../build/appimage/install.sh'), 'utf8'); // CHANGE
    const ownershipCheck = installer.split('\n').find(line => line.includes('head -n 1 "$installed_profile"')).split(' || fail ')[0].trim(); // CHANGE
    const profile = await fs.readFile(path.join(__dirname, '../build/appimage/trellis-os-appimage.profile'), 'utf8'); // CHANGE
    const options = { cwd: directory, env: { ...process.env, installed_profile: 'existing.profile' }, encoding: 'utf8', windowsHide: true, stdio: 'pipe' }; // CHANGE
    for (const header of ['# Trellis OS AppImage integration v1', '# TrellisOS AppImage integration v1', profile.split('\n')[0]]) { // CHANGE: retain legacy profiles during upgrades and removal.
        await fs.writeFile(path.join(directory, 'existing.profile'), header + '\n'); // CHANGE
        assert.doesNotThrow(() => execFileSync(bash, ['-c', ownershipCheck], options), header); // CHANGE
    } // CHANGE
    for (const header of ['# Other AppImage integration v1', '# TrellisOS AppImage integration v10', '# TrellisOS AppImage integration v1 unrelated', 'prefix # TrellisOS AppImage integration v1']) { // CHANGE
        await fs.writeFile(path.join(directory, 'existing.profile'), header + '\n'); // CHANGE
        assert.throws(() => execFileSync(bash, ['-c', ownershipCheck], options), error => error.status === 1, header); // CHANGE
    } // CHANGE
}); // CHANGE
