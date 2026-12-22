import test from 'node:test';
import assert from 'node:assert/strict';
import { createWindowsSyncNotice, windowsSyncFilename } from '../src/main/trellis-windows-sync.js';

function desktop(overrides = {}) {
    const calls = [], store = new Map();
    const options = {
        app: { isPackaged: true }, store, icon: 'window-icon.png',
        runtime: { platform: 'win32', execPath: 'C:/Apps/Trellis/Trellis Studio.exe', env: {} },
        dialog: { showMessageBox: async (...args) => { calls.push(args); } },
        getWindow: () => null, onError: assert.fail, ...overrides
    };
    return { calls, store, options, notice: createWindowsSyncNotice(options) };
}

test('first background startup waits for one shared dialog before any account or project starts', async () => {
    const { promise, resolve } = Promise.withResolvers();
    const { calls, store, options, notice } = desktop();
    options.dialog.showMessageBox = (...args) => { calls.push(args); return promise; };
    const first = notice.beforeLaunch('syncthing.exe');
    assert.equal(first, notice.beforeLaunch('syncthing.exe'));
    assert.equal(store.size, 0);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].length, 1); // No parent at Windows sign-in.
    const [dialog] = calls[0];
    assert.equal(dialog.message, 'Setting up Trellis Sync');
    assert.match(dialog.detail, /allow Syncthing to communicate/);
    assert.match(dialog.detail, /trusted private networks/);
    assert.equal(dialog.icon, options.icon);
    assert.deepEqual(dialog.buttons, ['Continue']);
    assert.equal(dialog.cancelId, 0);
    resolve({ response: 0 });
    await first;
    await notice.beforeLaunch('syncthing.exe');
    assert.equal(calls.length, 1);
    assert.equal(store.size, 1);
});

test('signed builds identify Trellis Sync, and acknowledgment follows the user and install location across upgrades', async () => {
    const parent = {};
    const { calls, options, notice } = desktop({ getWindow: () => parent });
    await notice.beforeLaunch('Trellis Sync.exe');
    assert.equal(calls[0][0], parent);
    assert.match(calls[0][1].detail, /uses Syncthing,.*\n\nWindows may ask you to allow Trellis Sync/);
    options.runtime.execPath = 'c:\\APPS\\trellis\\Trellis Studio.exe';
    await createWindowsSyncNotice(options).beforeLaunch('Trellis Sync.exe');
    assert.equal(calls.length, 1);
    await createWindowsSyncNotice({ ...options, store: new Map() }).beforeLaunch('Trellis Sync.exe');
    assert.equal(calls.length, 2);
    options.runtime.execPath = 'D:/Trellis/Trellis Studio.exe';
    await createWindowsSyncNotice(options).beforeLaunch('Trellis Sync.exe');
    assert.equal(calls.length, 3);
    options.runtime.env.PORTABLE_EXECUTABLE_DIR = 'C:/Apps/Trellis/';
    await createWindowsSyncNotice(options).beforeLaunch('syncthing.exe');
    assert.equal(calls.length, 3);
});

test('development uses the checkout, while disposable fixtures and other platforms skip the Windows dialog', async () => {
    const { options, calls } = desktop({ app: { isPackaged: false, getAppPath: () => 'C:/repo' } });
    await createWindowsSyncNotice(options).beforeLaunch('syncthing.exe');
    assert.equal(calls.length, 1);
    options.app.trellisDisposableFixture = true;
    assert.equal(createWindowsSyncNotice(options), null);
    options.app.isPackaged = true;
    assert.ok(createWindowsSyncNotice(options));
    for (const platform of ['linux', 'darwin']) {
        options.runtime.platform = platform;
        assert.equal(createWindowsSyncNotice(options), null);
    }
});

test('quit aborts a pending dialog without acknowledging it, and read-only preferences only prompt once per run', async () => {
    const { options, notice, store } = desktop();
    options.dialog.showMessageBox = ({ signal }) => new Promise(resolve => signal.addEventListener('abort', resolve));
    const wait = notice.beforeLaunch('syncthing.exe');
    notice.dispose();
    await wait;
    assert.equal(store.size, 0);
    const errors = [];
    const broken = desktop({ store: { get() { throw Error('read'); }, set() { throw Error('write'); } }, onError: e => errors.push(e.message) });
    await broken.notice.beforeLaunch('syncthing.exe');
    await broken.notice.beforeLaunch('syncthing.exe');
    assert.deepEqual(errors, ['read', 'write']);
    assert.equal(broken.calls.length, 1);
});

test('only the two approved helper names can be resolved from packaged metadata', () => {
    assert.equal(windowsSyncFilename({}), 'syncthing.exe');
    assert.equal(windowsSyncFilename({ binaryName: 'syncthing.exe' }), 'syncthing.exe');
    assert.throws(() => windowsSyncFilename({ binaryName: 'Trellis Sync.exe' }), /integrity/);
    for (const binaryName of ['../other.exe', 'untrusted.exe', '', null]) {
        assert.throws(() => windowsSyncFilename({ binaryName, upstreamBinarySha256: 'a'.repeat(64) }), /integrity/);
    }
});
