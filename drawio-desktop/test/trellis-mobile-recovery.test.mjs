/** Real phone identity projections, isolated durable registry and loopback HTTP. */ // NEW
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRecoveryAuthority } from '../src/main/trellis-recovery-authority.js';
import { createExchangeHttpServer } from '../src/main/trellis-exchange-broker.js';
import { phoneParticipant } from './helpers/phone-participant.mjs';
import { prepareRecovery, checkRecoveryBackup, restorePhone } from '../android-companion/www/field-recovery.js'; // CHANGE
import { verifyCommunityIdentity } from '../src/main/trellis-community-membership.js'; // NEW

test('a backup requires a live, pinned, current registration across service restart, rotation and revocation', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-recovery-'));
    let registry, server, url;
    async function start() {
        registry = await createRecoveryAuthority({ root });
        server = createExchangeHttpServer({ recovery: registry });
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        url = 'http://127.0.0.1:' + server.address().port + '/v1/recovery';
    }
    async function stop() {
        if (server?.listening) await new Promise(resolve => server.close(resolve));
        await registry?.stop();
    }
    t.after(async () => { await stop(); await fs.rm(root, { recursive: true, force: true }); });
    await start();
    const { account, session } = await phoneParticipant(url);
    const serviceKey = (await (await fetch(url)).json()).publicKey;
    const details = { account, credentials: session.credentials, serviceKey, passphrase: 'unrelated test recovery secret' };
    const submit = async input => {
        const body = JSON.stringify(input);
        for (const secret of [details.passphrase, session.credentials.privateKey.d, globalThis.TrellisIdentityProtocol.b64(session.credentials.vaultKey), '"d":'])
            assert.equal(body.includes(secret), false);
        const response = await fetch(url, { method: 'POST', body });
        const result = await response.json();
        if (!response.ok) throw Object.assign(Error(result.error), { status: response.status });
        return result;
    };
    await assert.rejects(prepareRecovery({ ...details, passphrase: 'phone-test-password' }), /different/);
    const first = await prepareRecovery(details);
    assert.equal(JSON.stringify(first.backup).includes(account.identityId), false);
    const previous = await submit(first.change);
    assert.deepEqual(await submit(first.change), previous);
    await stop();
    const check = (backup, callback = submit) => checkRecoveryBackup(backup, details.passphrase, callback);
    await assert.rejects(check(first.backup), /unavailable/);
    await start();
    let replay;
    assert.equal((await check(first.backup, async input => replay = await submit(input))).identityId, account.identityId);
    await assert.rejects(check(first.backup, () => replay), /could not be verified/);
    await assert.rejects(checkRecoveryBackup(first.backup, 'wrong passphrase', submit), /Incorrect/);
    const corrupt = structuredClone(first.backup);
    corrupt.sealed.data = corrupt.sealed.data.slice(0, -10) + 'AAA=';
    await assert.rejects(check(corrupt), /damaged/);
    const rotation = await prepareRecovery({ ...details, previous });
    const revoke = await prepareRecovery({ ...details, previous, revoke: true });
    const receipt = await submit(rotation.change);
    await assert.rejects(submit(revoke.change), { status: 409 });
    await assert.rejects(check(first.backup), /superseded/);
    assert.equal((await check(rotation.backup)).revision, 2);
    const revoked = await submit((await prepareRecovery({ ...details, previous: receipt, revoke: true })).change);
    await stop(); await start();
    await assert.rejects(check(rotation.backup), /revoked/);
    await assert.rejects(submit(first.change), { status: 409 });
    const { change, backup } = await prepareRecovery({ ...details, previous: revoked });
    await submit(change);
    const fresh = await phoneParticipant(url);
    let transports = 0, adopted = 0;
    const restore = { backup, passphrase: details.passphrase, password: 'new login password', db: fresh.db, submit,
        async nativeCall(method, input) {
            if (method === 'createRequest') return { requestId: 'new-request-' + ++transports, syncthingId: 'fresh-transport' };
            if (method === 'communityCrypto' && input.operation === 'stage') return { publicKey: fresh.account.events[0].payload.device.sharingPublicKey, envelope: 'staged' };
            if (method === 'communityCrypto' && input.operation === 'adopt') { adopted++; return {}; }
            return fresh.nativeCall(method, input);
        } };
    await assert.rejects(restorePhone({ ...restore, submit: async input => {
        const result = await submit(input);
        if (input.request.payload.kind === 'recovery-enroll') throw Error('Lost response');
        return result;
    } }), /retry/);
    assert.equal(adopted, 0);
    await stop(); await start();
    const recovered = await restorePhone(restore);
    assert.equal(transports, 1); assert.equal(adopted, 1);
    assert.equal(recovered.identityId, account.identityId);
    assert.equal(recovered.genesisHash, account.genesisHash);
    assert.notEqual(recovered.deviceId, account.deviceId);
    assert.equal(recovered.pendingPins, undefined);
    const protocol = globalThis.TrellisIdentityProtocol;
    const verified = await protocol.reduceEvents(recovered.events, recovered.identityId);
    assert.deepEqual(verified.revoked, [account.deviceId]);
    assert.deepEqual(verified.devices.map(device => device.id), [recovered.deviceId]);
    const head = verified.passwordHeads[0].payload;
    assert.deepEqual(await protocol.unlockPassword(head.credential, restore.password, recovered.identityId + ':' + head.id), session.credentials.vaultKey);
    const proof = verifyCommunityIdentity({ version: 2, identityId: recovered.identityId, genesisHash: change.request.payload.anchor, records: recovered.authorityRecords });
    assert.deepEqual(proof.devices.map(device => device.deviceId), ['fresh-transport']);
    await assert.rejects(check(backup), /revoked/);
    const tampered = structuredClone(recovered.events);
    tampered.at(-2).payload.recovery.grant.signature = 'invalid';
    await assert.rejects(protocol.reduceEvents(tampered, recovered.identityId), /Invalid recovery/);
});
