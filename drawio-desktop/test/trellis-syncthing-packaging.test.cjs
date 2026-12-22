// NEW: Verify resource placement and startup/tray contracts without OS registration.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const vm = require('node:vm'); // NEW
const { fileURLToPath, pathToFileURL } = require('node:url'); // CHANGE: fixtures use valid file URLs on Windows too.
const { Arch } = require('electron-builder');
const packageSyncthing = require('../build/syncthing.cjs');
const { finalizeWindowsSync } = require('../build/sign-windows-sync.cjs');
const { Data, NtExecutable, NtExecutableResource, Resource } = require('resedit');

async function packagingFixture(t, platform, architecture, binary = Buffer.from('isolated packaging fixture')) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-package-test-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const source = path.join(root, 'vendor/syncthing', platform + '-' + architecture);
    await fs.mkdir(source, { recursive: true });
    const filename = platform === 'win32' ? 'syncthing.exe' : 'syncthing';
    const manifest = { version: '2.1.6', platform, arch: architecture, binarySha256: crypto.createHash('sha256').update(binary).digest('hex') };
    await fs.writeFile(path.join(source, filename), binary);
    await fs.writeFile(path.join(source, 'manifest.json'), JSON.stringify(manifest));
    await fs.writeFile(path.join(source, 'LICENSE.txt'), 'Upstream license notice');
    const context = { electronPlatformName: platform, arch: Arch[architecture], appOutDir: path.join(root, 'output'), packager: { projectDir: root, appInfo: { productFilename: 'Trellis' }, platformSpecificBuildOptions: {} } };
    const resources = platform === 'darwin' ? path.join(context.appOutDir, 'Trellis.app/Contents/Resources') : path.join(context.appOutDir, 'resources');
    return { source, filename, binary, context, target: path.join(resources, 'syncthing', platform + '-' + architecture) };
}

for (const platform of ['win32', 'darwin', 'linux']) {
    for (const architecture of ['x64', 'arm64']) {
        test('packages matching ' + platform + '-' + architecture + ' binary and notices outside ASAR', { skip: platform === 'darwin' && process.platform === 'darwin' }, async t => {
            const f = await packagingFixture(t, platform, architecture);
            await packageSyncthing(f.context);
            assert.deepEqual(await fs.readFile(path.join(f.target, f.filename)), f.binary);
            assert.equal(await fs.readFile(path.join(f.target, 'LICENSE.txt'), 'utf8'), 'Upstream license notice');
            assert.equal(JSON.parse(await fs.readFile(path.join(f.target, 'manifest.json'), 'utf8')).arch, architecture);
        });
    }
}

const signer = { status: 'Valid', subject: 'CN=Trellis test publisher', thumbprint: 'test certificate' };
const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');

async function windowsFixture(t, arch) {
    const project = path.resolve(__dirname, '..');
    const icon = await fs.readFile(path.join(project, 'build/icon.ico'));
    // Use both upstream PEs when staged. CI also exercises the resource changes without downloads.
    const binary = await fs.readFile(path.join(project, 'vendor/syncthing/win32-' + arch, 'syncthing.exe')).catch(error => {
        if (error.code !== 'ENOENT') throw error;
        const image = NtExecutable.createEmpty(false, false), resources = NtExecutableResource.from(image);
        image.newHeader.fileHeader.machine = arch === 'x64' ? 0x8664 : 0xaa64;
        const values = { ProductName: 'Syncthing', LegalCopyright: 'The Syncthing Authors', FileVersion: '2.1.6' };
        Resource.VersionInfo.create(0, {}, [{ lang: 0, codepage: 0, values }]).outputToResourceEntries(resources.entries);
        Resource.IconGroupEntry.replaceIconsForResource(resources.entries, 1, 0, [Data.IconFile.from(icon).icons[0].data]);
        resources.outputResource(image);
        return Buffer.from(image.generate());
    });
    const f = await packagingFixture(t, 'win32', arch, binary);
    await fs.mkdir(path.join(f.context.packager.projectDir, 'build'));
    await fs.writeFile(path.join(f.context.packager.projectDir, 'build/icon.ico'), icon);
    await fs.writeFile(path.join(f.source, 'Trellis Sync.exe'), 'stale vendor file');
    await packageSyncthing(f.context);
    return { ...f, icon, branded: path.join(f.target, 'Trellis Sync.exe'), original: path.join(f.target, f.filename),
        metadata: async () => JSON.parse(await fs.readFile(path.join(f.target, 'manifest.json'))) };
}

for (const arch of ['x64', 'arm64']) {
    test('unsigned Windows ' + arch + ' keeps the original Syncthing bytes and name', async t => {
        const f = await windowsFixture(t, arch);
        await finalizeWindowsSync(f.context, async () => ({ status: 'NotSigned' }));
        assert.deepEqual(await fs.readFile(f.original), f.binary);
        await assert.rejects(fs.access(f.branded), { code: 'ENOENT' });
        const manifest = await f.metadata();
        assert.equal(manifest.binaryName, 'syncthing.exe');
        assert.equal(manifest.binarySha256, sha256(f.binary));
        assert.equal(manifest.upstreamBinarySha256, manifest.binarySha256);
    });

    test('Windows ' + arch + ' applies Trellis resources before signing and hashes the final bytes', async t => {
        const f = await windowsFixture(t, arch);
        const checked = [];
        f.context.packager.signIf = async filename => {
            assert.equal(filename, f.branded);
            const image = NtExecutable.from(await fs.readFile(filename));
            assert.equal(image.newHeader.fileHeader.machine, arch === 'x64' ? 0x8664 : 0xaa64);
            const original = NtExecutable.from(f.binary, { ignoreCert: true });
            const code = pe => pe.getAllSections().find(section => section.info.name === '.text')?.data;
            assert.deepEqual(code(image), code(original));
            const { entries } = NtExecutableResource.from(image);
            const version = Resource.VersionInfo.fromEntries(entries)[0];
            const info = version.getStringValues(version.getAllLanguagesForStringValues()[0]);
            assert.equal(info.ProductName, 'Trellis Sync');
            assert.equal(info.FileDescription, 'Trellis Sync');
            assert.equal(info.OriginalFilename, 'Trellis Sync.exe');
            assert.equal(info.FileVersion, '2.1.6');
            assert.match(info.LegalCopyright, /Syncthing/);
            const group = Resource.IconGroupEntry.fromEntries(entries)[0];
            assert.equal(group.icons.length, Data.IconFile.from(f.icon).icons.length);
            await fs.appendFile(filename, 'test signing bytes');
            return true;
        };
        await finalizeWindowsSync(f.context, async filename => { checked.push(path.basename(filename)); return signer; });
        assert.deepEqual(checked, ['Trellis.exe', 'Trellis Sync.exe']);
        const manifest = await f.metadata();
        assert.equal(manifest.binaryName, 'Trellis Sync.exe');
        assert.equal(manifest.upstreamBinarySha256, sha256(f.binary));
        assert.equal(manifest.binarySha256, sha256(await fs.readFile(f.branded)));
        await assert.rejects(fs.access(f.original), { code: 'ENOENT' });
        assert.deepEqual(await fs.readFile(path.join(f.source, f.filename)), f.binary);
        assert.equal(await fs.readFile(path.join(f.target, 'LICENSE.txt'), 'utf8'), 'Upstream license notice');
    });
}

test('a signed release fails on an invalid app, skipped signer, changed publisher, unsigned helper or staged tampering', async t => {
    const f = await windowsFixture(t, 'x64');
    await assert.rejects(finalizeWindowsSync(f.context, async () => ({ status: 'HashMismatch' })), /app signature/);
    f.context.packager.forceCodeSigning = true;
    await assert.rejects(finalizeWindowsSync(f.context, async () => ({ status: 'NotSigned' })), /app signature/);
    f.context.packager.signIf = async () => false;
    await assert.rejects(finalizeWindowsSync(f.context, async () => signer), /skipped/);
    f.context.packager.signIf = async () => true;
    for (const result of [{ status: 'NotSigned' }, { ...signer, subject: 'another publisher' }, { ...signer, thumbprint: 'another certificate' }]) {
        await assert.rejects(finalizeWindowsSync(f.context, async file => file === f.branded ? result : signer), /valid signature/);
        await assert.rejects(fs.access(f.branded), { code: 'ENOENT' });
    }
    await fs.appendFile(f.original, 'changed');
    await assert.rejects(finalizeWindowsSync(f.context, async () => signer), /integrity/);
});

test('all supported Windows packagers install the sync signing hook', () => {
    for (const target of ['win', 'win-arm64', 'appx']) {
        assert.equal(require('../electron-builder-' + target + '.json').afterSign, 'build/sign-windows-sync.cjs');
    }
});

test('packaging rejects missing or modified binaries and does not bundle legacy architectures', async t => {
    const f = await packagingFixture(t, 'win32', 'x64');
    await fs.writeFile(path.join(f.source, f.filename), 'tampered');
    await assert.rejects(packageSyncthing(f.context), /integrity/);
    await fs.rm(path.join(f.source, 'manifest.json'));
    await assert.rejects(packageSyncthing(f.context), /Prepare Syncthing/);
    f.context.arch = Arch.ia32;
    await packageSyncthing(f.context);
    await assert.rejects(fs.access(f.context.appOutDir));
});

test('all release configurations exclude unselected vendor binaries from ASAR', async () => {
    const directory = path.join(__dirname, '..');
    const configurations = (await fs.readdir(directory)).filter(name => /^electron-builder.*\.json$/.test(name));
    for (const name of configurations) {
        const config = JSON.parse(await fs.readFile(path.join(directory, name), 'utf8'));
        assert.ok(config.files.includes('!vendor{,/**}') || config.files.includes('!vendor/syncthing/**'), name); // CHANGE: whole-vendor exclusion also keeps every unselected binary outside ASAR.
    }
});

test('Linux startup uses persistent AppImage path and rejects entry injection', async () => {
    const { getLinuxStartupCommand } = await import('../src/main/trellis-sharing-tray.js');
    const runtime = { execPath: '/tmp/.mount-Trellis/trellis', env: { APPIMAGE: '/home/person/Trellis 100%.AppImage' } };
    assert.equal(getLinuxStartupCommand({ isPackaged: true }, runtime), '"/home/person/Trellis 100%%.AppImage" --trellis-background');
    assert.equal(getLinuxStartupCommand({ isPackaged: false, getAppPath: () => '/work/Trellis' }, runtime), '"/tmp/.mount-Trellis/trellis" "/work/Trellis" --trellis-background');
    assert.throws(() => getLinuxStartupCommand({ isPackaged: true }, { ...runtime, env: { APPIMAGE: '/home/person/evil\nExec=other' } }), /Cannot register/);
});

test('tray Open action never interprets Electron MenuItem as a diagram filename', { skip: process.platform === 'linux' }, async () => {
    const { createSharingTray } = await import('../src/main/trellis-sharing-tray.js');
    let template, tooltip; // CHANGE: verify the tray public name.
    let unsubscribed = false;
    let destroyed = false;
    const opened = [];
    const pause = [];
    class FakeTray extends EventEmitter {
        setToolTip(value) { tooltip = value; } // CHANGE
        setContextMenu(menu) { template = menu; }
        destroy() { destroyed = true; }
    }
    const controller = await createSharingTray({ app: { quit() {} }, Tray: FakeTray, Menu: { buildFromTemplate: items => items }, nativeImage: { createFromPath: () => ({ isEmpty: () => false, resize() { return this; } }) }, iconPath: 'fixture.png', service: { listStatus: () => [{ label: 'Canvas', diagramPath: '/canvas.drawio', state: 'upToDate', connectedCollaborators: 2 }], onStatus: () => () => { unsubscribed = true; }, setPaused: async options => pause.push(options) }, openWindow: filename => opened.push(filename), store: { get: () => false } });
    assert.equal(tooltip, 'TrellisOS sharing'); // CHANGE
    assert.ok(template.some(item => item.label === 'Quit TrellisOS')); // CHANGE
    template.find(item => item.label === 'Open TrellisOS').click({ label: 'MenuItem' }); // CHANGE: TrellisOS branding.
    template.find(item => item.label && item.label.startsWith('Canvas:')).click();
    template.find(item => item.label === 'Pause All Syncing').click();
    assert.deepEqual(opened, [undefined, '/canvas.drawio']);
    assert.deepEqual(pause, [{ paused: true }]);
    controller.dispose();
    assert.equal(unsubscribed, true);
    assert.equal(destroyed, true);
});

test('unsupported sign-in registration is reported without persisting a success flag', { skip: process.platform === 'linux' }, async () => {
    const { setSharingStartup } = await import('../src/main/trellis-sharing-tray.js');
    let persisted = false;
    await assert.rejects(setSharingStartup({ isPackaged: true, setLoginItemSettings() {}, getLoginItemSettings: () => ({ openAtLogin: false }) }, true, { set() { persisted = true; } }), /did not enable/);
    assert.equal(persisted, false);
});

test('a native menu failure disposes the partial tray and its status subscription', { skip: process.platform === 'linux' }, async () => { // NEW
    const { createSharingTray } = await import('../src/main/trellis-sharing-tray.js'); let destroyed = false, unsubscribed = false; // NEW
    class BrokenTray extends EventEmitter { setToolTip() {} setContextMenu() { throw new Error('Menu failed'); } destroy() { destroyed = true; } } // NEW
    await assert.rejects(createSharingTray({ app: {}, Tray: BrokenTray, Menu: { buildFromTemplate: value => value }, nativeImage: { createFromPath: () => ({ isEmpty: () => false, resize() { return this; } }) }, iconPath: 'sample', service: { listStatus: () => [], onStatus: () => () => { unsubscribed = true; } }, openWindow() {}, store: { get: () => false } }), /Menu failed/); // NEW
    assert.equal(destroyed, true); assert.equal(unsubscribed, true); // NEW
}); // NEW

test('tray disposal destroys the native icon despite unsubscribe failure and suppresses late callbacks', { skip: process.platform === 'linux' }, async () => { // NEW
    const { createSharingTray } = await import('../src/main/trellis-sharing-tray.js'); // NEW
    let notify, unsubscribes = 0, destroys = 0, updates = 0; // NEW
    class FakeTray extends EventEmitter { setToolTip() { updates++; } setContextMenu() {} destroy() { destroys++; } } // NEW
    const controller = await createSharingTray({ app: {}, Tray: FakeTray, Menu: { buildFromTemplate: value => value }, nativeImage: { createFromPath: () => ({ isEmpty: () => false, resize() { return this; } }) }, iconPath: 'fixture', service: { listStatus: () => [], onStatus(callback) { notify = callback; return () => { unsubscribes++; throw Error('Unsubscribe failed'); }; } }, openWindow() {} }); // NEW
    assert.throws(() => controller.dispose(), /Unsubscribe failed/); notify(); controller.dispose(); // NEW
    assert.equal(destroys, 1); assert.equal(unsubscribes, 1); assert.equal(updates, 1); // NEW
}); // NEW

test('native destruction can retry without repeating unsubscribe or reviving callbacks', { skip: process.platform === 'linux' }, async () => { // NEW
    const { createSharingTray } = await import('../src/main/trellis-sharing-tray.js'); // NEW
    let destroys = 0, unsubscribes = 0, destroyed = false; // NEW
    class FakeTray extends EventEmitter { setToolTip() {} setContextMenu() {} isDestroyed() { return destroyed; } destroy() { if (++destroys === 1) throw Error('Native failure'); destroyed = true; } } // NEW
    const controller = await createSharingTray({ app: {}, Tray: FakeTray, Menu: { buildFromTemplate: value => value }, nativeImage: { createFromPath: () => ({ isEmpty: () => false, resize() { return this; } }) }, iconPath: 'fixture', service: { listStatus: () => [], onStatus: () => () => { unsubscribes++; } }, openWindow() {} }); // NEW
    assert.throws(() => controller.dispose(), /Native failure/); controller.dispose(); controller.dispose(); // NEW
    assert.equal(destroys, 2); assert.equal(unsubscribes, 1); assert.equal(destroyed, true); // NEW
}); // NEW

test('partial tray initialization preserves its original error when cleanup also fails', { skip: process.platform === 'linux' }, async () => { // NEW
    const { createSharingTray } = await import('../src/main/trellis-sharing-tray.js'); let destroys = 0; // NEW
    class FakeTray extends EventEmitter { setToolTip() {} setContextMenu() { throw Error('Original menu failure'); } destroy() { destroys++; } } // NEW
    await assert.rejects(createSharingTray({ app: {}, Tray: FakeTray, Menu: { buildFromTemplate: value => value }, nativeImage: { createFromPath: () => ({ isEmpty: () => false, resize() { return this; } }) }, iconPath: 'fixture', service: { listStatus: () => [], onStatus: () => () => { throw Error('Unsubscribe failure'); } }, openWindow() {} }), error => error.message === 'Original menu failure' && error.cause.message === 'Original menu failure'); // NEW
    assert.equal(destroys, 1); // NEW
}); // NEW

test('Electron file filter admits bundled media and managed images and blocks private files', async () => { // CHANGE: execute the production callback rather than duplicating its decision logic.
    const source = await fs.readFile(path.join(__dirname, '../src/main/electron.js'), 'utf8');
    const ast = require('@babel/parser').parse(source, { sourceType: 'module' });
    let callback;
    require('@babel/traverse').default(ast, { noScope: true, CallExpression(entry) { const node = entry.node; if (node.callee.type === 'MemberExpression' && node.callee.property.name === 'onBeforeRequest') callback = node.arguments[1]; } });
    assert.ok(callback);
    const calls = [];
    const uri = relative => pathToFileURL(path.join(os.tmpdir(), relative)).href; // NEW
    const codeDir = path.join(os.tmpdir(), 'app'); // NEW
    const fsProm = { realpath: async filename => filename.endsWith('clip-0002.mp3') ? path.join(os.tmpdir(), 'outside', 'clip-0002.mp3') : filename }; // NEW
    const filter = vm.runInNewContext(source.slice(callback.start, callback.end), { console: { log() {} }, path, fileURLToPath, fsProm, app: { getPath: () => os.tmpdir() }, codeDir, codeUrl: uri('app') + '/', pluginsCodeUrl: uri('plugins') + '/', isPluginsEnabled: () => true, assetBroker: { authorize: (caller, url, type) => caller === 7 && type === 'image' && url === 'trellis-asset://token/assets/managed.png' }, assertSharingFileAccess: async filename => { if (filename.endsWith('secret')) throw new Error('Private'); }, identityTransports: new Map(), sharingService: { isManagedAssetRequest: async (caller, url) => { calls.push([caller, url]); return url.endsWith('managed.png'); } } }); // CHANGE
    const check = async (url, type = 'image') => { let result; await filter({ url, resourceType: type, webContentsId: 7 }, value => { result = value; }); return !!result.cancel; };
    assert.equal(await check(uri('shared/managed.png')), true); // CHANGE: raw file serving is no longer an asset exception.
    assert.equal(await check('https://example.test/image.png'), true); // NEW
    assert.equal(await check('http://127.0.0.1/image.png'), true); // NEW
    assert.equal(await check('trellis-asset://token/assets/managed.png'), false); // NEW
    assert.equal(await check('trellis-asset://token/assets/managed.png', 'xhr'), true); // NEW
    assert.equal(await check(uri('shared/managed.png'), 'script'), true);
    assert.equal(await check(uri('shared/managed.png'), 'xhr'), true);
    assert.equal(await check(uri('outside/other.png')), true);
    assert.equal(await check(uri('plugins/secret')), true);
    assert.equal(await check(uri('app/image.png')), false);
    assert.equal(await check(uri('app/audio/narration/clip-0001.mp3'), 'media'), false); // NEW
    for (const candidate of [ // NEW
        uri('app/audio/narration/clip-0002.mp3'), uri('app/audio/narration/sub/clip-0001.mp3'), // NEW
        uri('app/audio/narration/clip-abc.mp3'), uri('app/audio/clip-0001.mp3'), // NEW
        uri('plugins/clip-0001.mp3'), uri('outside/clip-0001.mp3'), // NEW
        'http://127.0.0.1/clip-0001.mp3', 'https://example.test/clip-0001.mp3', // NEW
        'data:audio/mpeg,clip', 'blob:null/clip', 'trellis-asset://token/assets/managed.png' // NEW
    ]) assert.equal(await check(candidate, 'media'), true, candidate); // NEW
    assert.equal(calls.every(call => call[0] === 7), true);
});

test('tray filters retained registrations while preserving actionable current sync states', async () => { // NEW
    const { isTrayStatusVisible } = await import('../src/main/trellis-sharing-tray.js'); // NEW
    for (const key of ['localOnly', 'retired', 'fenced', 'revoked', 'localRemoved']) assert.equal(isTrayStatusVisible({ [key]: true }), false); // NEW
    for (const state of ['paused', 'awaitingApproval', 'initializing', 'unavailable', 'syncing', 'upToDate']) assert.equal(isTrayStatusVisible({ state, protocolVersion: 6 }), true); // CHANGE
    for (const protocolVersion of [3, 4]) assert.equal(isTrayStatusVisible({ protocolVersion }), false); // CHANGE
    assert.equal(isTrayStatusVisible({ label: 'Account', state: 'initializing' }), true); // NEW
}); // NEW
