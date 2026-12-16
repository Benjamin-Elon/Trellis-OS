// Local qualification only. Forward raw bytes to the synthetic broker's proxy
// through Docker Desktop's local pipe. Node still authenticates the TLS peer.
const { spawn } = require('node:child_process');
const { Duplex } = require('node:stream');
const net = require('node:net');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const tls = require('node:tls');
const fs = require('node:fs');
const path = require('node:path');

function forward(docker, project) {
    if (process.platform !== 'win32' || !path.isAbsolute(docker) || !/^trellis-run-[a-f0-9]{24}$/.test(project))
        throw Error('A local Windows campaign is required.');
    const relay = "const s=require('node:net').connect(8443,'127.0.0.1');process.stdin.pipe(s).pipe(process.stdout);s.once('close',()=>process.stdin.destroy())";
    const child = spawn(docker, ['--host', 'npipe:////./pipe/dockerDesktopLinuxEngine', 'exec', '-i',
        project + '-broker-1', 'node', '-e', relay], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    return child;
}

function connect({ docker, project, ca }) {
    const child = forward(docker, project);
    const pipe = Duplex.from({ readable: child.stdout, writable: child.stdin });
    const socket = tls.connect({ socket: pipe, servername: 'localhost', ca, rejectUnauthorized: true });
    child.once('error', error => socket.destroy(error));
    pipe.once('error', error => socket.destroy(error));
    socket.once('close', () => { pipe.destroy(); child.kill(); });
    return socket;
}

// Keep Docker processes out of the Electron lifecycle. Only encrypted bytes
// cross this unguessable, campaign-local pipe. Electron verifies TLS itself.
async function openFixtureRelay(env) {
    const project = env.TRELLIS_LOCAL_DOCKER_PROJECT;
    if (!project) return;
    const name = '\\\\.\\pipe\\' + project + '-' + randomUUID();
    const active = new Map();
    const server = net.createServer(stream => {
        const child = forward(env.TRELLIS_DOCKER, project);
        const closed = new Promise(resolve => child.once('close', () => {
            active.delete(stream);
            stream.destroy();
            resolve();
        }));
        active.set(stream, closed);
        const abort = () => stream.destroy();
        child.once('error', abort);
        child.stdin.once('error', abort);
        child.stdout.once('error', abort);
        stream.once('error', abort);
        stream.once('close', () => child.kill());
        stream.pipe(child.stdin);
        child.stdout.pipe(stream);
    });
    server.listen(name);
    await once(server, 'listening');
    env.TRELLIS_LOCAL_BROKER_PIPE = name;
    return async () => {
        const closed = new Promise(resolve => server.close(resolve));
        for (const stream of active.keys()) stream.destroy();
        await Promise.all([closed, ...active.values()]);
    };
}

function configureFixture() {
    const { Agent, setGlobalDispatcher, getGlobalDispatcher } = require('undici');
    const ordinary = getGlobalDispatcher();
    const { TRELLIS_LOCAL_BROKER_PIPE: pipe, TRELLIS_LOCAL_DOCKER_PROJECT: project, NODE_EXTRA_CA_CERTS: file } = process.env;
    if (!/^trellis-run-[a-f0-9]{24}$/.test(project) || !pipe?.startsWith('\\\\.\\pipe\\' + project + '-'))
        throw Error('Missing local broker relay.');
    const ca = fs.readFileSync(file);
    const dispatcher = new Agent({ connect(options, done) {
        if (options.protocol !== 'https:' || options.hostname !== 'localhost' || Number(options.port) !== 8443)
            return done(Error('Unexpected qualification origin.'));
        const socket = tls.connect({ path: pipe, servername: 'localhost', ca, rejectUnauthorized: true });
        const failed = error => done(error);
        socket.once('error', failed);
        socket.once('secureConnect', () => { socket.off('error', failed); done(null, socket); });
    } });
    setGlobalDispatcher({
        dispatch(options, handler) {
            return (new URL(options.origin).origin === 'https://localhost:8443' ? dispatcher : ordinary).dispatch(options, handler);
        }
    });
}
module.exports = { connect, configureFixture, openFixtureRelay };
