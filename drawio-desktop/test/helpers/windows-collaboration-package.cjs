/** Verify unpublished Windows packages against frozen production sources and actual build outputs. */ // NEW
const test = require('node:test'); // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const crypto = require('node:crypto'); // NEW
const vm = require('node:vm'); // NEW
const { spawnSync } = require('node:child_process'); // NEW
const asar = require('@electron/asar'); // NEW
const yaml = require('js-yaml'); // NEW
const fuses = require('@electron/fuses'); // NEW

if (!process.env.TRELLIS_PACKAGE_CANDIDATE) throw Error('Supply TRELLIS_PACKAGE_CANDIDATE with the frozen candidate record.'); // NEW
const candidate = JSON.parse(fs.readFileSync(process.env.TRELLIS_PACKAGE_CANDIDATE)); // NEW
const output = candidate.packaging.temporary; // NEW
const unpacked = path.join(output, 'win-unpacked'); // NEW
const archive = path.join(unpacked, 'resources', 'app.asar'); // NEW
const artifacts = path.join(candidate.directory, 'artifacts'); // NEW
const packaged = JSON.parse(asar.extractFile(archive, 'package.json')); // NEW
const config = JSON.parse(fs.readFileSync(path.join(candidate.sourceRoot, 'packaging-root/electron-builder-win.json'))); // NEW
const appExecutable = path.join(unpacked, (config.executableName || packaged.productName) + '.exe'); // NEW
const syncDirectory = path.join(unpacked, 'resources/syncthing/win32-x64');
const syncManifest = JSON.parse(fs.readFileSync(path.join(syncDirectory, 'manifest.json')));
const syncExecutable = path.join(syncDirectory, require('../../src/main/trellis-windows-sync.js').windowsSyncFilename(syncManifest));
const sha512 = filename => crypto.createHash('sha512').update(fs.readFileSync(filename)).digest('base64'); // NEW

/** Check each production file, including recursively stored browser modules. */ // NEW
function compareSources(source, target) { // NEW
    let checked = 0; // NEW
    for (const entry of fs.readdirSync(source, { withFileTypes: true })) { // NEW
        const filename = path.join(source, entry.name), packedName = path.join(target, entry.name); // NEW
        if (entry.isDirectory()) checked += compareSources(filename, packedName); // NEW
        else if (/\.[cm]?js$/.test(entry.name) && !entry.name.includes('.test.')) { // NEW
            assert.deepEqual(asar.extractFile(archive, packedName), fs.readFileSync(filename), packedName); // NEW
            checked++; // NEW
        } // NEW
    } // NEW
    return checked; // NEW
} // NEW

test('both Windows installer targets completed without publishing', () => { // NEW
    assert.equal(process.platform, 'win32'); assert.equal(process.arch, 'x64'); // NEW
    const result = JSON.parse(fs.readFileSync(path.join(candidate.packaging.directory, 'build-result.json'))); // NEW
    assert.equal(result.exitCode, 0); assert.equal(result.published, false); // NEW
    for (const name of [packaged.productName + '-' + packaged.version + '.msi', packaged.productName + '-' + packaged.version + '-windows-installer.exe']) { // NEW
        assert.ok(fs.statSync(path.join(output, name)).size > 1000000); // NEW
    } // NEW
}); // NEW

test('packaged production modules match the complete frozen runtime', () => { // NEW
    let checked = 0; // NEW
    for (const [prefix, target] of [ // NEW
        ['main', 'src/main'], // NEW
        ['browser-js', 'drawio/src/main/webapp/js'], // NEW
        ['plugins', 'drawio/src/main/webapp/plugins/garden_planner_plugins'] // NEW
    ]) checked += compareSources(path.join(candidate.sourceRoot, prefix), path.normalize(target)); // NEW
    assert.ok(checked > 100); // NEW
}); // NEW

test('the packaged contract enables all five garden-5 and community-2 capabilities', () => { // NEW
    const context = {}; // NEW
    vm.runInNewContext(asar.extractFile(archive, path.normalize('drawio/src/main/webapp/js/trellis-sync-contract.js')).toString(), context); // NEW
    const contract = context.TrellisSyncContract; // NEW
    assert.equal(contract.garden, 5); assert.equal(contract.community, 2); // NEW
    assert.equal(Object.keys(contract.capabilities).length, 5); // NEW
    assert.ok(Object.values(contract.capabilities).every(value => value === true)); // NEW
}); // NEW

test('the matching Syncthing executable and its manifest are outside ASAR', () => { // NEW
    const binary = syncExecutable, manifest = syncManifest;
    assert.equal(manifest.arch, 'x64'); assert.equal(manifest.platform, 'win32'); // NEW
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex'), manifest.binarySha256); // NEW
    assert.ok(!asar.listPackage(archive).some(name => name.startsWith(path.sep + 'vendor' + path.sep))); // NEW
}); // NEW

test('the packaged app and transport executables contain x64 machine headers', () => { // NEW
    for (const filename of [appExecutable, syncExecutable]) {
        const fd = fs.openSync(filename, 'r'), data = Buffer.alloc(4096); // NEW
        try { // NEW
            const count = fs.readSync(fd, data, 0, data.length, 0), offset = data.readUInt32LE(60); // NEW
            assert.ok(offset + 6 <= count); // NEW
            assert.equal(data.toString('ascii', offset, offset + 4), 'PE\u0000\u0000'); // NEW
            assert.equal(data.readUInt16LE(offset + 4), 0x8664); // NEW
        } finally { fs.closeSync(fd); } // NEW
    } // NEW
}); // NEW

test('the actual packaged transport reports the pinned version', () => { // NEW
    const run = spawnSync(syncExecutable, ['--version'], { cwd: output, windowsHide: true, encoding: 'utf8', timeout: 15000 });
    const manifest = JSON.parse(fs.readFileSync(path.join(candidate.sourceRoot, 'packaging-vendor/win32-x64/manifest.json'))); // NEW
    assert.equal(run.status, 0, run.stderr); assert.ok(run.stdout.includes('v' + manifest.version)); // NEW
}); // NEW

test('packaged fuses require ASAR and disable Node launch and inspection', async () => { // NEW
    const wire = await fuses.getCurrentFuseWire(appExecutable); // NEW
    for (const name of ['RunAsNode', 'EnableNodeOptionsEnvironmentVariable', 'EnableNodeCliInspectArguments']) { // NEW
        assert.equal(wire[fuses.FuseV1Options[name]], 48); // NEW
    } // NEW
    assert.equal(wire[fuses.FuseV1Options.OnlyLoadAppFromAsar], 49); // NEW
}); // NEW

test('retained update assets match metadata names, hashes and blockmaps', () => { // NEW
    const metadata = yaml.load(fs.readFileSync(path.join(artifacts, 'latest.yml'), 'utf8')); // NEW
    assert.equal(metadata.version, packaged.version); assert.ok(metadata.files.length); // NEW
    for (const file of metadata.files) { // NEW
        const filename = path.resolve(artifacts, decodeURIComponent(file.url)); // NEW
        assert.equal(path.dirname(filename), path.resolve(artifacts)); // NEW
        assert.equal(sha512(filename), file.sha512); // NEW
        assert.ok(fs.statSync(filename + '.blockmap').size > 0); // NEW
    } // NEW
}); // NEW
