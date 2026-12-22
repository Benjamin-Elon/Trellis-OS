import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { runDevelopmentSession } from '../start.mjs';
import { attachDevelopmentTerminal, developmentLaunch, handleDevelopmentRestart } from '../src/main/trellis-development.js';

test('only an interactive development launch can request a restart of this checkout', () => {
    const host = () => ({ env: { TRELLIS_DEV_SESSION: randomUUID() }, connected: true, send() {} });
    assert.equal(developmentLaunch({ isPackaged: true }, false, host()), null);
    assert.equal(developmentLaunch({}, true, host()), null);
    assert.equal(developmentLaunch({}, false, { ...host(), connected: false }), null);
    assert.equal(developmentLaunch({}, false, { ...host(), env: {} }), null);
    const session = host(), request = developmentLaunch({}, false, session);
    assert.ok(request);
    assert.equal(session.env.TRELLIS_DEV_SESSION, undefined);
    assert.equal(handleDevelopmentRestart(undefined, {}), false);
    // Ineligible requests must be consumed without even opening the reply pipe.
    assert.equal(handleDevelopmentRestart(request, { isPackaged: true }), true);
    assert.equal(handleDevelopmentRestart({ ...request, checkout: 'different' }, {}), true);
    assert.equal(handleDevelopmentRestart({ ...request, replacement: true }, {}), true);
    assert.equal(handleDevelopmentRestart({ ...request, id: '../bad' }, {}), true);
});

test('development Exchange flags reach only the development process and leave document arguments intact', async () => {
    for (const mode of ['populate', 'reset', undefined]) {
        const args = mode ? ['--' + mode + '-exchange', 'garden.drawio'] : ['garden.drawio'];
        const status = await runDevelopmentSession(args, (files, env) => {
            assert.deepEqual(files, ['garden.drawio']);
            assert.equal(env.TRELLIS_DEVELOPMENT_MARKET, mode);
            const child = new EventEmitter();
            setImmediate(() => { child.emit('message', 'trellis:owned'); child.emit('close', 0); });
            return child;
        }, new EventEmitter());
        assert.equal(status, 0);
    }
});

test('Windows console Ctrl+C shares pending quit, allows retry after cancel and restores input', async () => {
    const terminal = Object.assign(new EventEmitter(), { platform: 'win32' });
    const input = terminal.stdin = Object.assign(new EventEmitter(), {
        isTTY: true, isRaw: false, setRawMode(value) { this.isRaw = value; }, pause() {}
    });
    const child = new EventEmitter(), host = new EventEmitter();
    child.connected = host.connected = true;
    let attempts = 0;
    child.send = message => host.emit('message', message);
    host.send = message => {
        child.emit('message', message);
        if (message === 'trellis:quit-canceled') setImmediate(() => input.emit('data', Buffer.from([3])));
    };
    const status = await runDevelopmentSession(['project.drawio'], (args, env) => {
        assert.deepEqual(args, ['project.drawio']);
        assert.ok(env.TRELLIS_DEV_SESSION);
        setImmediate(() => {
            attachDevelopmentTerminal({
                async requestQuit() {
                    if (++attempts === 1) return false;
                    setImmediate(() => child.emit('close', 0));
                    return true;
                }
            }, host);
            assert.equal(input.isRaw, true);
            input.emit('data', Buffer.from([3]));
            terminal.emit('SIGINT');
        });
        return child;
    }, terminal);
    assert.equal(status, 0);
    assert.equal(attempts, 2);
    assert.equal(input.isRaw, false);
    assert.equal(input.listenerCount('data'), 0);
    assert.equal(terminal.listenerCount('SIGINT'), 0);
});
