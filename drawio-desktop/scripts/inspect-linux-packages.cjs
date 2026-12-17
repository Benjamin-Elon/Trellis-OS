/** Inspect real unpublished artifacts and bind their contents to the candidate source. */ // NEW
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict'), vm = require('node:vm'); // NEW
const { execFileSync } = require('node:child_process'); // NEW
const asar = require('@electron/asar'), fuses = require('@electron/fuses'); // NEW
const hash = filename => crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex'); // NEW
/** Compare production source bytes against the actual archive, rather than trusting build success. */ // NEW
function compareTree(archive, directory) { // NEW
    let count = 0; // NEW
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) { // NEW
        const filename = path.join(directory, entry.name); // NEW
        if (entry.isDirectory()) count += compareTree(archive, filename); // NEW
        else if (/\.(?:[cm]?js|json|html|css)$/.test(filename)) { assert.deepEqual(asar.extractFile(archive, filename), fs.readFileSync(filename), filename); count++; } // NEW
    } // NEW
    return count; // NEW
} // NEW
/** Validate architecture independently of filenames and package metadata. */ // NEW
function assertNative(filename) { // NEW
    const fd = fs.openSync(filename, 'r'), header = Buffer.alloc(64); // NEW
    try { fs.readSync(fd, header); } finally { fs.closeSync(fd); } // NEW
    assert.equal(header.subarray(0, 4).toString('hex'), '7f454c46', filename); assert.equal(header[4], 2); assert.equal(header.readUInt16LE(18), process.arch === 'arm64' ? 183 : 62); // NEW
} // NEW
async function main() { // NEW
    assert.equal(process.platform, 'linux'); assert.ok(['x64', 'arm64'].includes(process.arch)); // NEW
    const output = path.resolve(process.argv[2]), inspection = path.resolve('.test-artifacts/linux-packages/inspection'); // NEW
    fs.mkdirSync(inspection, { recursive: true }); // NEW
    const metadata = JSON.parse(fs.readFileSync('package.json')), context = {}; // NEW
    vm.runInNewContext(fs.readFileSync('drawio/src/main/webapp/js/trellis-sync-contract.js', 'utf8'), context); // NEW
    const contract = context.TrellisSyncContract, packages = []; // NEW
    const formats = process.argv.slice(3);
    for (const format of formats.length ? formats : ['AppImage', 'deb']) { // NEW
        const names = fs.readdirSync(output).filter(name => name.endsWith('.' + format)); assert.equal(names.length, 1, format); // NEW
        const artifact = path.join(output, names[0]), extraction = path.join(inspection, format); fs.mkdirSync(extraction, { recursive: true }); // NEW
        let appRoot; // NEW
        assert.ok(['deb', 'rpm', 'AppImage'].includes(format));
        if (format === 'rpm') {
            // bsdtar can read an RPM directly, including its cpio payload.
            execFileSync('bsdtar', ['-xf', artifact, '-C', extraction]);
            assert.equal(execFileSync('rpm', ['-qp', '--qf', '%{ARCH}', artifact], { encoding: 'utf8' }), process.arch === 'arm64' ? 'aarch64' : 'x86_64');
            appRoot = path.join(extraction, 'opt', metadata.productName);
        } else if (format === 'deb') { // NEW
            assert.equal(execFileSync('dpkg-deb', ['-f', artifact, 'Architecture'], { encoding: 'utf8' }).trim(), process.arch === 'arm64' ? 'arm64' : 'amd64'); // NEW
            execFileSync('dpkg-deb', ['-x', artifact, extraction]); appRoot = path.join(extraction, 'opt', metadata.productName); // NEW
        } else { // NEW
            fs.chmodSync(artifact, 0o755); execFileSync(artifact, ['--appimage-extract'], { cwd: extraction, stdio: 'ignore' }); appRoot = path.join(extraction, 'squashfs-root'); // NEW: extraction is static inspection, not runtime acceptance.
        } // NEW
        const archive = path.join(appRoot, 'resources/app.asar'), executable = path.join(appRoot, 'trellis-studio'); // NEW
        assertNative(executable); // NEW
        require('./inspect-desktop-archive.cjs').inspectArchive(archive);
        const packaged = JSON.parse(asar.extractFile(archive, 'package.json')); assert.equal(packaged.version, metadata.version); // NEW
        const compared = ['src/main', 'drawio/src/main/webapp/js', 'drawio/src/main/webapp/plugins/garden_planner_plugins', 'drawio/src/main/webapp/styles'].reduce((sum, directory) => sum + compareTree(archive, directory), 0); // NEW
        const sqlite = path.join(appRoot, 'resources/app.asar.unpacked/node_modules/better-sqlite3');
        const rebuilt = path.join(sqlite, 'build/Release/better_sqlite3.node');
        assertNative(fs.existsSync(rebuilt) ? rebuilt : path.join(sqlite, 'prebuilds/linux-' + process.arch + '.node'));
        const transport = path.join(appRoot, 'resources/syncthing/linux-' + process.arch), manifest = JSON.parse(fs.readFileSync(path.join(transport, 'manifest.json'))); // NEW
        assert.equal(manifest.platform, 'linux'); assert.equal(manifest.arch, process.arch); assert.equal(hash(path.join(transport, 'syncthing')), manifest.binarySha256); // NEW
        assertNative(path.join(transport, 'syncthing')); assert.match(execFileSync(path.join(transport, 'syncthing'), ['--version'], { encoding: 'utf8' }), new RegExp('v' + manifest.version.replaceAll('.', '\\.'))); // NEW
        const wire = await fuses.getCurrentFuseWire(executable); // NEW
        for (const option of ['RunAsNode', 'EnableNodeOptionsEnvironmentVariable', 'EnableNodeCliInspectArguments']) assert.equal(wire[fuses.FuseV1Options[option]], 48, option); // NEW
        assert.equal(wire[fuses.FuseV1Options.OnlyLoadAppFromAsar], 49); // NEW
        if (format === 'AppImage') { // NEW
            const desktop = fs.readdirSync(appRoot).find(name => name.endsWith('.desktop')); const entry = fs.readFileSync(path.join(appRoot, desktop), 'utf8'); // NEW
            assert.match(entry, /^Exec=.*--enable-sandbox/m); assert.doesNotMatch(entry, /--no-sandbox/); assert.match(entry, /application\/vnd\.trellis\.invitation/); // NEW
        } // NEW
        packages.push({ format, filename: names[0], sha256: hash(artifact), bytes: fs.statSync(artifact).size, sourceFilesCompared: compared, asarSha256: hash(archive), version: metadata.version }); // NEW
    } // NEW
    let appImageIntegration;
    if (packages.some(item => item.format === 'AppImage')) {
    const integrationFiles = ['install.sh', 'trellis-os-appimage.profile', 'README.txt'], integrationName = 'trellis-os-appimage-integration.tar.gz'; // NEW: distribute the actual installer outside the image so Ubuntu can load its policy before the first launch.
    assert.ok(fs.existsSync(path.join(output, integrationName)), 'The normal AppImage build must emit its integration bundle'); // CHANGE: qualification must inspect the distributed bundle, not manufacture a CI-only fix.
    assert.deepEqual(execFileSync('tar', ['-tzf', path.join(output, integrationName)], { encoding: 'utf8' }).trim().split(/\r?\n/).sort(), [...integrationFiles].sort()); // NEW
    appImageIntegration = { filename: integrationName, sha256: hash(path.join(output, integrationName)), files: Object.fromEntries(integrationFiles.map(name => [name, hash(path.join('build/appimage', name))])) }; // NEW
    }
    fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify({ commit: process.env.GITHUB_SHA, builtOn: process.env.ImageOS, platform: 'linux', arch: process.arch, published: false, contract: { garden: contract.garden, contractRevision: contract.contractRevision }, packages, appImageIntegration }, null, 2) + '\n'); // CHANGE
    console.log(JSON.stringify(packages)); // NEW
} // NEW
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; }); // NEW
module.exports = { assertNative }; // NEW
