import { createHash } from 'node:crypto';
import path from 'node:path';

export const brandedHelper = 'Trellis Sync.exe';
export const originalHelper = 'syncthing.exe';

// Older bundles and development downloads predate the binaryName field.
export function windowsSyncFilename(manifest) {
    if (manifest.binaryName === undefined || manifest.binaryName === originalHelper) return originalHelper;
    if (manifest.binaryName === brandedHelper && typeof manifest.upstreamBinarySha256 === 'string' &&
        /^[a-f0-9]{64}$/.test(manifest.upstreamBinarySha256)) return brandedHelper;
    throw new Error('Bundled Syncthing integrity check failed.');
}

// One controller for all identities and legacy projects, including tray-only startup.
export function createWindowsSyncNotice({ app, store, icon, dialog, getWindow, onError, runtime = process }) {
    if (runtime.platform !== 'win32' || (!app.isPackaged && app.trellisDisposableFixture)) return null;
    const directory = app.isPackaged ? runtime.env.PORTABLE_EXECUTABLE_DIR || path.win32.dirname(runtime.execPath) : app.getAppPath();
    const location = path.win32.normalize(directory).replace(/[\\]+$/, '').toLowerCase();
    const key = 'trellisSyncNotice.' + createHash('sha256').update(location).digest('hex');
    const controller = new AbortController();
    let pending, acknowledged = false;

    async function explain(filename) {
        try { if (store?.get(key) === true) { acknowledged = true; return; } }
        catch (error) { onError(error); }
        const name = filename === brandedHelper ? 'Trellis Sync' : 'Syncthing';
        const options = {
            title: 'Trellis Sync', message: 'Setting up Trellis Sync', type: 'info', icon,
            detail: [
                'Trellis uses Syncthing, an open-source synchronization service, to keep your projects up to date across devices and support collaboration.',
                'Windows may ask you to allow ' + name + ' to communicate over your network.',
                'We recommend allowing access on trusted private networks. Blocking access may limit synchronization and collaboration.'
            ].join('\n\n'),
            buttons: ['Continue'], defaultId: 0, cancelId: 0, noLink: true, signal: controller.signal
        };
        const parent = getWindow();
        if (parent) await dialog.showMessageBox(parent, options);
        else await dialog.showMessageBox(options);
        if (controller.signal.aborted) return;
        acknowledged = true;
        try { store?.set(key, true); }
        catch (error) { onError(error); } // Keep this session usable if preferences are read-only.
        return true; // The executable needs checking again after an unbounded wait for input.
    }

    return {
        beforeLaunch(filename) {
            if (acknowledged || controller.signal.aborted) return;
            return pending ??= explain(filename).finally(() => { pending = undefined; });
        },
        dispose() { controller.abort(); }
    };
}
