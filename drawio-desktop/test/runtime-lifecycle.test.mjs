/** Real filesystem checks for cleanup retention and bounded runtime observations. */ // CHANGE
import test from 'node:test'; // CHANGE
import assert from 'node:assert/strict'; // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import os from 'node:os'; // CHANGE
import path from 'node:path'; // CHANGE
import { loopbackPeer, cleanupRuntimeServices, waitForRuntime } from './helpers/runtime-lifecycle.mjs'; // CHANGE

test('runtime cleanup attempts all owners and preserves profile on any unconfirmed exit', async t => { // CHANGE
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-cleanup-test-')); t.after(() => fs.rm(root, { recursive: true, force: true })); // CHANGE
    let otherStopped = false; // CHANGE
    await assert.rejects(cleanupRuntimeServices([{ stop: async () => { throw new Error('daemon alive'); } }, { stop: async () => { otherStopped = true; return { ok: true, forced: false }; } }], root), /preserved runtime profile/); // CHANGE
    assert.equal(otherStopped, true); await fs.access(root); // CHANGE
    await cleanupRuntimeServices([{ stop: async () => ({ ok: true, forced: false }) }], root); await assert.rejects(fs.access(root), { code: 'ENOENT' }); // CHANGE: fixtures attest the same explicit normal exit as native services.
}); // CHANGE

test('runtime phase bounds include a hung observation and retain its phase name', async () => { // CHANGE
    await assert.rejects(waitForRuntime('blocked directory membership', () => new Promise(() => {}), 25), /blocked directory membership: Observation exceeded/); // CHANGE
}); // CHANGE

test('native test peers share only the scenario address book and update it on restart', () => {
    for (const protocol of ['quic', 'tcp']) {
        const addresses = new Map(), one = loopbackPeer(addresses, protocol), two = loopbackPeer(addresses, protocol);
        assert.equal(one.loopbackOnly, true);
        assert.equal(one.loopbackProtocol, protocol);
        for (const port of [23001, 23002]) {
            one.onListening({ deviceId: 'one', port });
            assert.deepEqual(two.deviceAddresses('one'), [protocol + '://127.0.0.1:' + port]);
        }
        assert.deepEqual(loopbackPeer(new Map(), protocol).deviceAddresses('one'), ['dynamic']);
    }
    assert.throws(() => loopbackPeer(new Map(), 'invalid'), /loopback protocol/);
});
