/** Exercise the real loopback listener, encrypted connection lifecycle, and MIME payload without a live account. */ // NEW
import assert from 'node:assert/strict'; // NEW
import { createHash, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'; // NEW
import { EventEmitter, once } from 'node:events'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import test from 'node:test'; // NEW
import { createGmailTransport } from '../src/main/trellis-gmail.js'; // NEW
import { createInviteMail } from '../src/main/trellis-invite-mail.js'; // NEW
import { maxInvitationBytes, parseGardenInvitation, readGardenInvitationFile } from '../src/main/trellis-garden-join-service.js'; // NEW
import { encodeBlock, SYNC_PROTOCOL } from '../src/main/trellis-share-protocol.js'; // NEW

const payload = { // NEW
    protocolVersion: SYNC_PROTOCOL.garden, shareId: 'share', diagramId: 'diagram', deviceId: Array(8).fill('AAAAAAA').join('-'), coordinatorPublicKey: 'key', // NEW
    folderId: SYNC_PROTOCOL.gardenFolder('share', SYNC_PROTOCOL.garden), filename: 'Garden.drawio', label: 'Jalapeño garden 🌱', // NEW
    senderEmail: 'project@example.org', inviteId: 'invite', pendingUserId: 'pending', code: 'test-code', email: 'grower@example.org', // NEW
    expiresAt: Date.now() + 86400000, membershipVersion: 1 // NEW
}; // NEW
const inviteInput = { generation: 1, shareId: 'share', inviteId: 'invite', code: 'test-code' }; // NEW
const json = (value, status = 200) => new Response(JSON.stringify(value), { status }); // NEW
const latest = 'https://github.com/Benjamin-Elon/trellis-studio/releases/latest'; // NEW

async function fixture(t) { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'trellis-invite-mail-')); // NEW
    t.after(() => fs.rm(root, { recursive: true, force: true })); // NEW
    const events = new EventEmitter(), key = randomBytes(32); // NEW
    let active = { identityId: 'alice', generation: 1 }, project = 'garden-context', saved = payload, available = true; // NEW
    let authorization, decline = false, authorizeLater = false, submitStatus = 200, refreshStatus = 200, beforeRefresh, revoked = false, launches = 0; // CHANGE
    const submissions = []; // NEW
    const gmail = createGmailTransport({ // NEW
        clientId: 'desktop-client.apps.googleusercontent.com', // NEW
        async openBrowser(target) { // NEW
            launches++; authorization = new URL(target); events.emit('browser'); // CHANGE
            if (authorizeLater) return; // NEW
            const callback = new URL(authorization.searchParams.get('redirect_uri')); // NEW
            assert.equal(callback.hostname, '127.0.0.1'); // NEW
            callback.search = 'state=forged&code=forged'; // NEW
            assert.equal((await fetch(callback)).status, 400); // NEW
            callback.search = new URLSearchParams({ state: authorization.searchParams.get('state'), ...(decline ? { error: 'access_denied' } : { code: 'auth-code' }) }); // NEW
            assert.equal((await fetch(callback)).status, 200); // NEW
        }, // NEW
        async request(url, { method, headers, body, redirect }) { // NEW
            assert.equal(redirect, 'error'); // NEW
            switch (new URL(url).pathname) { // NEW
                case '/token': // NEW
                    assert.equal(method, 'POST'); // NEW
                    if (body.get('grant_type') === 'authorization_code') { // NEW
                        assert.equal(body.get('code'), 'auth-code'); // NEW
                        assert.equal(body.get('redirect_uri'), authorization.searchParams.get('redirect_uri')); // NEW
                        assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256'); // NEW
                        assert.equal(authorization.searchParams.get('code_challenge'), createHash('sha256').update(body.get('code_verifier')).digest('base64url')); // NEW
                        assert.deepEqual(authorization.searchParams.get('scope').split(' '), ['openid', 'email', 'https://www.googleapis.com/auth/gmail.send']); // NEW
                        return json({ access_token: 'access-token', refresh_token: 'private-refresh-token', scope: authorization.searchParams.get('scope') }); // NEW
                    } // NEW
                    await beforeRefresh?.(); // NEW
                    assert.equal(body.get('refresh_token'), 'private-refresh-token'); // NEW
                    return refreshStatus === 200 ? json({ access_token: 'access-token' }) : json({ error: 'invalid_grant' }, refreshStatus); // NEW
                case '/v1/userinfo': // NEW
                    assert.equal(headers.Authorization, 'Bearer access-token'); // NEW
                    return json({ email: 'verified@example.com', email_verified: true }); // NEW
                case '/gmail/v1/users/me/messages/send': // NEW
                    assert.equal(headers.Authorization, 'Bearer access-token'); // NEW
                    submissions.push(Buffer.from(JSON.parse(body).raw, 'base64url').toString('utf8')); // NEW
                    if (!submitStatus) throw new Error('lost response'); // NEW
                    return json({}, submitStatus); // NEW
                case '/revoke': // NEW
                    assert.equal(body.get('token'), 'private-refresh-token'); // NEW
                    revoked = true; return json({}); // NEW
                default: throw new Error('Unexpected provider URL'); // NEW
            } // NEW
        } // NEW
    }); // NEW
    function requireProtection() { if (!available) throw new Error('Credential protection is unavailable.'); } // NEW
    const identities = { session: () => active, requireSession: async () => {}, identityRoot: id => path.join(root, id), onChange: fn => events.on('identity', fn) }; // NEW
    const service = () => createInviteMail({ // NEW
        identities, gmail, clientId: 'desktop-client.apps.googleusercontent.com', releasesUrl: latest, requireProtection, // NEW
        protect(text) { // NEW
            requireProtection(); const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv); // NEW
            const bytes = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]); // NEW
            return Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString('base64'); // NEW
        }, // NEW
        unprotect(text) { // NEW
            requireProtection(); const bytes = Buffer.from(text, 'base64'), cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12)); // NEW
            cipher.setAuthTag(bytes.subarray(12, 28)); return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8'); // NEW
        }, // NEW
        currentProject: owner => owner === 1 ? project : null, // NEW
        async readSavedInvite(owner, input, identity) { // NEW
            assert.equal(owner, 1); // CHANGE
            if (identity.identityId !== 'alice') throw new Error('Sign in with the identity for this project.'); // NEW
            if (!saved || input.code !== saved.code) throw new Error('The invitation was revoked or rotated.'); // NEW
            return encodeBlock('INVITE', saved); // NEW
        } // NEW
    }); // NEW
    return { root, service, submissions, launches: () => launches, revoked: () => revoked, browser: () => once(events, 'browser'), deny: () => { decline = true; }, waitForConsent: () => { authorizeLater = true; }, // CHANGE
        setProject(value) { project = value; }, setInvite(value) { saved = value; }, setProtection(value) { available = value; }, // NEW
        setSession(value) { active = value; events.emit('identity'); }, setRefreshStatus(value) { refreshStatus = value; }, // NEW
        setSubmitStatus(value) { submitStatus = value; }, pauseRefresh(fn) { beforeRefresh = fn; } }; // NEW
} // NEW

test('Gmail consent is remembered privately per identity, then sends the exact reviewed message and attachment', async t => { // NEW
    const f = await fixture(t), initial = f.service(); // NEW
    assert.equal((await initial.status()).state, 'disconnected'); // NEW
    assert.deepEqual(await initial.connect(1, inviteInput), { enabled: true, generation: 1, state: 'connected', email: 'verified@example.com' }); // NEW
    const storage = await fs.readFile(path.join(f.root, 'alice', 'gmail.json'), 'utf8'); // NEW
    assert.doesNotMatch(storage, /private-refresh-token|verified@example/); // NEW
    const mail = f.service(); // NEW: recreate the service to verify startup uses encrypted state rather than process memory.
    assert.equal((await mail.status()).email, 'verified@example.com'); // NEW
    const review = await mail.prepare(1, inviteInput); // NEW
    assert.equal(review.from, 'verified@example.com'); assert.equal(review.to, payload.email); // NEW
    assert.ok(review.body.includes(latest)); assert.equal(review.attachment, 'Garden invitation.trellis-invite'); // NEW
    assert.equal(f.submissions.length, 0); // NEW
    assert.deepEqual(await mail.send(1, { ...inviteInput, id: review.id }), { state: 'sent' }); // NEW
    assert.match(f.submissions[0], /^From: verified@example\.com\r\nReply-To: verified@example\.com\r\nTo: grower@example\.org\r\nSubject: Trellis garden project invite/); // NEW
    const boundary = /boundary="([^"]+)"/.exec(f.submissions[0])[1]; // NEW
    const [bodyPart, attachmentPart] = f.submissions[0].split('--' + boundary).slice(1, 3); // NEW
    const decode = part => Buffer.from(part.split('\r\n\r\n')[1], 'base64').toString(); // NEW
    assert.equal(decode(bodyPart), review.body); // NEW
    assert.ok(attachmentPart.includes('filename="' + review.attachment + '"')); // NEW
    const block = decode(attachmentPart); assert.ok(review.body.endsWith(block)); // NEW
    assert.deepEqual(parseGardenInvitation(block), { ...parseGardenInvitation(encodeBlock('INVITE', payload)), senderEmail: review.from }); // NEW
    await assert.rejects(mail.send(1, { ...inviteInput, id: review.id }), /Review/); // NEW
    f.setSession({ identityId: 'bob', generation: 2 }); // NEW
    assert.equal((await mail.status()).state, 'disconnected'); // NEW
    await assert.rejects(mail.prepare(1, inviteInput), /Sign in/); // NEW
    f.setSession({ identityId: 'alice', generation: 3 }); // NEW
    assert.equal((await mail.status()).email, review.from); // NEW
    assert.equal((await mail.disconnect(1, { generation: 3 })).revoked, true); // NEW
    assert.equal(f.revoked(), true); assert.equal((await mail.status()).state, 'disconnected'); // NEW
}); // NEW

test('denied or interrupted Gmail consent leaves the identity disconnected and requires protected storage', async t => { // NEW
    const f = await fixture(t), mail = f.service(); // NEW
    f.setProtection(false); assert.equal((await mail.status()).state, 'unavailable'); // NEW
    await assert.rejects(mail.connect(1, inviteInput), /protection/); // NEW
    f.setProtection(true); f.deny(); // NEW
    await assert.rejects(mail.connect(1, inviteInput), /canceled or denied/); // NEW
    f.waitForConsent(); const browser = f.browser(), login = mail.connect(1, inviteInput); // NEW
    await browser; f.setSession(null); await assert.rejects(login, /canceled/); // NEW
    f.setSession({ identityId: 'alice', generation: 2 }); // NEW
    assert.equal((await mail.status()).state, 'disconnected'); // NEW
}); // NEW

test('the same saved invitation is checked before Google consent, even without a Gmail connection', async t => { // NEW
    const f = await fixture(t), mail = f.service(); // NEW
    f.setSession(null); assert.equal((await mail.status()).state, 'locked'); // NEW
    await assert.rejects(mail.prepare(1, inviteInput), /Sign in/); // NEW
    f.setSession({ identityId: 'bob', generation: 2 }); // NEW
    const wrong = { ...inviteInput, generation: 2 }; // NEW
    await assert.rejects(mail.prepare(1, wrong), /identity for this project/); // NEW
    await assert.rejects(mail.connect(1, wrong), /identity for this project/); // NEW
    assert.equal(f.launches(), 0); // NEW
    f.setSession({ identityId: 'alice', generation: 3 }); // NEW
    const resumed = { ...inviteInput, generation: 3 }; // NEW
    assert.equal(await mail.prepare(1, resumed), null); // NEW
    assert.equal((await mail.connect(1, resumed)).state, 'connected'); // NEW
    assert.equal(f.launches(), 1); assert.equal(f.submissions.length, 0); // NEW
}); // NEW

test('sending rejects stale invitations and duplicate clicks and surfaces uncertain or revoked Gmail requests', async t => { // NEW
    const f = await fixture(t), mail = f.service(); // NEW
    await mail.connect(1, inviteInput); // NEW
    const prepare = () => mail.prepare(1, inviteInput); // NEW
    const send = review => mail.send(1, { ...inviteInput, id: review.id }); // NEW
    const review = await prepare(); // NEW
    f.setProject('another-project'); await assert.rejects(send(review), /project changed/); f.setProject('garden-context'); // NEW
    f.setInvite(null); await assert.rejects(send(review), /revoked or rotated/); // NEW
    f.setInvite({ ...payload, code: 'rotated' }); await assert.rejects(send(review), /revoked or rotated/); // NEW
    f.setInvite({ ...payload, expiresAt: Date.now() - 1 }); await assert.rejects(send(review), /expired/); // NEW
    f.setInvite(payload); // NEW
    let release; const refreshing = new Promise(resolve => f.pauseRefresh(() => new Promise(done => { release = done; resolve(); }))); // NEW
    f.setSubmitStatus(0); const submission = send(review); await refreshing; // NEW
    await assert.rejects(send(review), /already processing/); release(); // NEW
    assert.deepEqual(await submission, { state: 'unknown' }); assert.equal(f.submissions.length, 1); // NEW
    await assert.rejects(send(review), /Review/); // NEW
    f.pauseRefresh(null); f.setRefreshStatus(400); // NEW
    assert.deepEqual(await send(await prepare()), { state: 'reconnect' }); // NEW
    assert.equal((await mail.status()).state, 'reconnect'); assert.equal(f.submissions.length, 1); // NEW
}); // NEW

test('invitation files use the existing paste parser and reject invalid bytes, oversize data, and extra blocks', async t => { // NEW
    const f = await fixture(t), filename = path.join(f.root, 'Garden.TRELLIS-INVITE'); // NEW
    const block = encodeBlock('INVITE', payload); // NEW
    await fs.writeFile(filename, block); assert.equal(await readGardenInvitationFile(filename), block); // NEW
    assert.deepEqual(parseGardenInvitation(await readGardenInvitationFile(filename)), parseGardenInvitation('Forwarded plain text\n\n' + block)); // NEW
    await fs.writeFile(filename, block + '\n' + block); await assert.rejects(readGardenInvitationFile(filename), /exactly one/); // NEW
    await fs.writeFile(filename, Buffer.alloc(maxInvitationBytes + 1)); await assert.rejects(readGardenInvitationFile(filename), /up to 64 KB/); // NEW
    await fs.writeFile(filename, Buffer.from([0xff, 0xfe, 0xfd])); await assert.rejects(readGardenInvitationFile(filename), /plain text/); // NEW
    await fs.writeFile(filename, encodeBlock('INVITE', { ...payload, expiresAt: Date.now() - 1 })); // NEW
    const expired = await readGardenInvitationFile(filename); assert.throws(() => parseGardenInvitation(expired), /expired/); // NEW
}); // NEW
