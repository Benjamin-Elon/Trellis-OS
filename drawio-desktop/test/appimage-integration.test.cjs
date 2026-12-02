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
