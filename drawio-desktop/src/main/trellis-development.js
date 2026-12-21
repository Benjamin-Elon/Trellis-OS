import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Only a development launcher can ask to replace an owner of this checkout.
// Derive the return address locally. Never connect to an endpoint supplied in argv.
const idPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const directory = fileURLToPath(new URL('../../', import.meta.url));
const checkout = process.platform === 'win32' ? directory.toLowerCase() : directory;

export function restartAddress(id) {
    if (typeof id !== 'string' || !idPattern.test(id)) throw Error('Invalid development session ID');
    const name = 'trellis-' + id;
    return process.platform === 'win32' ? '\\\\.\\pipe\\' + name : path.join(tmpdir(), name);
}

export function developmentLaunch(app, background, host = process) {
    const id = host.env.TRELLIS_DEV_SESSION;
    delete host.env.TRELLIS_DEV_SESSION;
    const replacement = host.env.TRELLIS_DEV_REPLACEMENT === '1';
    delete host.env.TRELLIS_DEV_REPLACEMENT;
    if (app.isPackaged || background || !host.connected || !host.send || !idPattern.test(id)) return null;
    return { id, checkout, replacement };
}

// A second start must use the same document approvals and service shutdown as Quit.
// The one-shot pipe stays open while the user answers prompts. Only acknowledge
// success after services have stopped, and let the launcher wait for process exit.
export function handleDevelopmentRestart(request, app, lifecycle) {
    if (!request) return false;
    if (app.isPackaged || request.checkout !== checkout || request.replacement ||
        typeof request.id !== 'string' || !idPattern.test(request.id)) return true;

    const socket = createConnection(restartAddress(request.id));
    socket.on('error', () => socket.destroy());
    socket.setTimeout(5000, () => socket.destroy());
    socket.once('data', async message => {
        if (message.toString() !== 'R' || !lifecycle.acceptsWindows) {
            socket.end('busy');
            return;
        }
        socket.setTimeout(0);
        const approved = await lifecycle.requestQuit('development restart', async () => {
            if (!socket.destroyed) {
                await new Promise(resolve => {
                    socket.once('close', resolve);
                    socket.end('exiting ' + process.pid, resolve);
                });
            }
            app.quit();
        });
        if (!approved && !socket.destroyed) socket.end('canceled');
    });
    return true;
}

export function attachDevelopmentTerminal(lifecycle, host = process) {
    const quit = async () => {
        if (!await lifecycle.requestQuit('development terminal') && host.connected) {
            host.send('trellis:quit-canceled');
        }
    };
    host.on('message', message => {
        if (message === 'trellis:quit') void quit();
    });
    host.once('disconnect', quit);
    if (host.connected) host.send('trellis:owned');
    else void quit();
}
