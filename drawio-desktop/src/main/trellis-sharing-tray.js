// NEW: Cross-platform startup registration and reachable background sharing controls.
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import '../../drawio/src/main/webapp/js/trellis-sync-contract.js'; // NEW: tray eligibility follows the supported protocol contract.

const run = promisify(execFile);
/** Build an XDG Exec value using the installed executable, not an AppImage mount. */
export function getLinuxStartupCommand(app, runtime = process) { // NEW: independently validate and escape desktop-entry arguments.
    const executable = app.isPackaged && runtime.env.APPIMAGE || runtime.execPath;
    const argumentsToQuote = [executable, ...(app.isPackaged ? [] : [app.getAppPath()])];
    if (argumentsToQuote.some(value => /[\r\n\0]/.test(value))) throw new Error('Cannot register this executable for startup.');
    return argumentsToQuote.map(value => '"' + value.replace(/%/g, '%%').replace(/(["\\`$])/g, '\\$1') + '"').join(' ') + ' --trellis-background';
}
export async function setSharingStartup(app, enabled, store) {
    if (process.platform === 'linux') {
        const directory = path.join(process.env.XDG_CONFIG_HOME || path.join(app.getPath('home'), '.config'), 'autostart');
        const filename = path.join(directory, 'trellis-sharing.desktop');
        if (enabled) {
            const command = getLinuxStartupCommand(app); // CHANGE: AppImage mounts disappear when the running process exits.
            await fs.mkdir(directory, { recursive: true });
            await fs.writeFile(filename, '[Desktop Entry]\nType=Application\nName=Trellis OS Sharing\nExec=' + command + '\nTerminal=false\nX-GNOME-Autostart-enabled=true\n', { mode: 0o600 }); // CHANGE: validate before creating startup files.
        } else await fs.rm(filename, { force: true });
    } else {
        app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath, args: [...(app.isPackaged ? [] : [app.getAppPath()]), '--trellis-background'] });
        if (enabled && !app.getLoginItemSettings().openAtLogin) throw new Error('The operating system did not enable startup sharing.');
    }
    store?.set('trellisSharingStartup', enabled);
}
/** Only actionable current sync registrations belong in the tray; retained files stay in Garden Projects. */ // NEW
export function isTrayStatusVisible(status) { // NEW
    return (status.protocolVersion == null || globalThis.TrellisSyncContract.supportedGardens.includes(status.protocolVersion)) && !status.localOnly && !status.retired && !status.fenced && !status.revoked && !status.localRemoved; // NEW
} // NEW
export async function createSharingTray({ app, Tray, Menu, nativeImage, iconPath, service, openWindow, store }) {
    if (process.platform === 'linux') {
        // A successful constructor alone does not establish that the desktop displays tray icons.
        await run('gdbus', ['call', '--session', '--dest', 'org.kde.StatusNotifierWatcher', '--object-path', '/StatusNotifierWatcher', '--method', 'org.freedesktop.DBus.Peer.Ping'], { timeout: 2000 });
    }
    const icon = nativeImage.createFromPath(iconPath);
    if (icon.isEmpty()) throw new Error('Sharing tray icon is unavailable.');
    const tray = new Tray(icon.resize({ width: 20, height: 20 }));
    let disposed = false, unsubscribed = false, destroyed = false; // CHANGE: callback suppression and native destruction have separate lifetimes.
    function update() { // CHANGE: aggregate service notifications always rebuild the complete transport list.
        if (disposed) return; // NEW
        const statuses = service.listStatus().filter(isTrayStatusVisible); // CHANGE // NEW
        tray.setToolTip('Trellis OS sharing'); // CHANGE: Trellis OS branding.
        tray.setContextMenu(Menu.buildFromTemplate([
            { label: 'Open Trellis OS', click: () => openWindow() }, // CHANGE: Electron passes a MenuItem argument to click handlers, not a canvas path.
            { type: 'separator' },
            ...statuses.map(status => ({ label: status.label + ': ' + (status.connectedCollaborators == null ? 'connection count unavailable' : status.connectedCollaborators + ' connected collaborators') + ' (' + (status.state === 'initializing' ? 'Starting syncing' : status.state) + ')', click: () => openWindow(status.diagramPath) })),
            { type: 'separator' },
            { label: 'Pause All Syncing', click: () => service.setPaused({ paused: true }).catch(showError) }, // CHANGE
            { label: 'Resume All Syncing', click: () => service.setPaused({ paused: false }).catch(showError) }, // CHANGE
            { label: 'Restart Sharing', click: () => service.stop().then(() => service.start()).catch(showError) }, // CHANGE
            { label: 'Start Trellis at Sign-in', type: 'checkbox', checked: !!store?.get('trellisSharingStartup'), click: item => setSharingStartup(app, item.checked, store).then(() => update()).catch(showError) }, // CHANGE
            { label: 'Quit Trellis OS', click: () => app.quit() } // CHANGE: Trellis OS branding.
        ]));
    }
    function showError(error) { if (!disposed) tray.setToolTip(error.message); } // NEW: late requests cannot access a destroyed tray.
    let unsubscribe; // NEW
    /** Attempt both cleanup steps; a failed native destruction remains retryable at final exit. */ // NEW
    function dispose() { // NEW
        disposed = true; // NEW: late notifications cannot access the icon, even when cleanup fails.
        const errors = []; // NEW
        if (!unsubscribed && unsubscribe) { // NEW
            unsubscribed = true; // NEW: an unsubscribe which throws must never block a native retry.
            try { unsubscribe(); } catch (error) { errors.push(error); } // NEW
        } // NEW
        if (!destroyed) { // NEW
            try { if (!tray.isDestroyed?.()) tray.destroy(); destroyed = true; } catch (error) { errors.push(error); } // NEW
        } // NEW
        if (errors.length) throw new AggregateError(errors, errors.map(error => error.message).join('; ')); // NEW
    } // NEW
    try { // NEW: a failed menu/subscription must not leak the partially created native tray.
        tray.on('double-click', () => openWindow()); // CHANGE
        unsubscribe = service.onStatus(update); update(); // CHANGE
    } catch (error) { // CHANGE: preserve the initialization error even when cleanup also fails.
        try { dispose(); } catch (cleanupError) { throw new AggregateError([error, cleanupError], error.message, { cause: error }); } // NEW
        throw error; // NEW
    } // CHANGE
    return { tray, dispose }; // CHANGE
}

/** Present all current transports through the existing tray service interface. */ // NEW
export function createSharingGroup({ getServices, getIdentityStatuses, subscribe, canStart }) { // NEW
    async function run(method, input) { // NEW
        if (method !== 'stop' && !canStart()) throw new Error('Trellis is shutting down.'); // NEW
        const results = await Promise.allSettled(getServices().map(service => service[method](input))); // NEW
        const failure = results.find(result => result.status === 'rejected'); // NEW
        if (failure) throw failure.reason; // NEW
    } // NEW
    return { // NEW
        listStatus: () => [...getIdentityStatuses(), ...getServices().flatMap(service => service.listStatus())], // NEW
        async handoffCoordinators(input) { // NEW
            const results = await Promise.allSettled(getServices().map(service => service.handoffCoordinators ? service.handoffCoordinators(input) : Promise.resolve({ complete: true }))); // NEW
            return { complete: results.every(result => result.status === 'fulfilled' && result.value.complete === true), projects: results.flatMap(result => result.status === 'fulfilled' ? result.value.projects || [] : [{ reason: result.reason.message }]) }; // NEW: identity and legacy transports share one caller-owned handoff budget.
        }, // NEW
        onStatus: subscribe, // NEW
        setPaused: input => run('setPaused', input), // NEW
        stop: input => run('stop', input || { deadline: Date.now() + 10000 }), // NEW
        start: () => run('start') // NEW
    }; // NEW
} // NEW
