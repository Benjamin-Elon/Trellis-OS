// Interactive checkout entry point. Tests inject the shared Electron fixture driver.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { restartAddress } from './src/main/trellis-development.js';

function launch(args, env) {
    const executable = createRequire(import.meta.url)('electron');
    // Give the UI its own process group. Ctrl+C belongs to this launcher, which
    // asks Electron to quit over IPC instead of terminating it with a signal.
    return spawn(executable, ['.', ...args], {
        cwd: fileURLToPath(new URL('.', import.meta.url)), env, detached: true,
        stdio: ['ignore', 'inherit', 'inherit', 'ipc']
    });
}

async function restartChannel(id) {
    let peer, settle;
    const response = new Promise(resolve => { settle = resolve; });
    const server = createServer(socket => {
        if (peer) return socket.destroy();
        peer = socket;
        server.close();
        let status = '';
        socket.on('data', chunk => {
            status += chunk;
            if (status.length > 64) socket.destroy();
        });
        socket.on('error', () => socket.destroy());
        socket.on('close', () => settle(status));
        socket.write('R'); // A single byte acknowledges a live requester before the owner starts Quit.
    });
    server.listen(restartAddress(id));
    await once(server, 'listening');
    return {
        close() {
            if (server.listening) server.close();
            peer?.destroy();
            settle('canceled');
        },
        async wait() {
            // An old or unrelated instance cannot answer. Do not time out a
            // connected owner while it is waiting for a save or handoff decision.
            const timer = setTimeout(() => { if (!peer) settle(''); }, 5000);
            const status = await response;
            clearTimeout(timer);
            if (status === 'canceled' || status === 'busy') return false;
            const match = /^exiting ([1-9]\d*)$/.exec(status);
            if (!match) throw Error('Another instance owns Trellis. Choose Quit TrellisOS from its tray menu once, then run npm start again.');
            const deadline = Date.now() + 15000;
            while (Date.now() < deadline) {
                // Signal zero tests existence only. Never send a terminating signal.
                try { process.kill(Number(match[1]), 0); }
                catch (error) { if (error.code === 'ESRCH') return true; throw error; }
                await delay(50);
            }
            throw Error('Trellis has not finished exiting. No replacement was launched.');
        }
    };
}

export async function runDevelopmentSession(args, start = launch, terminal = process) {
    const id = randomUUID();
    const channel = await restartChannel(id);
    let child, owned = false, interrupted = false;
    const interrupt = () => {
        if (interrupted) return;
        interrupted = true;
        channel.close();
        if (owned && child.connected) child.send('trellis:quit');
    };
    // Windows broadcasts console interrupts to npm.cmd and its child shell too.
    // Read Ctrl+C as input so neither can tear down the session during a prompt.
    const input = terminal.platform === 'win32' && terminal.stdin?.isTTY ? terminal.stdin : null;
    const raw = input?.isRaw;
    const onInput = data => { if (data.includes(3)) interrupt(); };
    terminal.on('SIGINT', interrupt);
    terminal.on('SIGTERM', interrupt);
    try {
        input?.setRawMode(true);
        input?.on('data', onInput);
        for (const replacement of [false, true]) {
            const env = { ...process.env, TRELLIS_DEV_SESSION: id, TRELLIS_DEV_REPLACEMENT: replacement ? '1' : '0' };
            delete env.ELECTRON_RUN_AS_NODE;
            delete env.TRELLIS_DEVELOPMENT_MARKET;
            const flags = new Map([['--populate-exchange', 'populate'], ['--reset-exchange', 'reset']]);
            if (flags.has(args[0])) env.TRELLIS_DEVELOPMENT_MARKET = flags.get(args[0]);
            let duplicate = false;
            child = start(env.TRELLIS_DEVELOPMENT_MARKET ? args.slice(1) : args, env);
            child.on('message', message => {
                if (message === 'trellis:owned') {
                    owned = true;
                    channel.close();
                    if (interrupted) child.send('trellis:quit');
                } else if (message === 'trellis:quit-canceled') {
                    interrupted = false;
                    console.info('Trellis quit canceled. The development session is still running.');
                } else if (message === 'trellis:duplicate') duplicate = true;
            });
            const [code] = await once(child, 'close');
            if (code !== 0 || !duplicate) return code ?? 1;
            if (interrupted) return 130;
            if (replacement) throw Error('Another launch already owns Trellis. No further restart was attempted.');
            const restart = await channel.wait();
            if (interrupted) return 130;
            if (!restart) {
                console.info('Trellis restart canceled or already in progress. The existing session was left in control.');
                return 1;
            }
        }
    } finally {
        channel.close();
        input?.off('data', onInput);
        input?.pause();
        input?.setRawMode(!!raw);
        terminal.off('SIGINT', interrupt);
        terminal.off('SIGTERM', interrupt);
    }
}

if (import.meta.main ?? (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)) {
    runDevelopmentSession(process.argv.slice(2)).then(code => { process.exitCode = code; }, error => {
        console.error(error.message);
        process.exitCode = 1;
    });
}
