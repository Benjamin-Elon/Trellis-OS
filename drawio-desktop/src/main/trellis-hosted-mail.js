/** NEW: isolated hosted mail outbox. No project replica, private identity key or SMTP credentials enter requests. */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { isIP } from 'node:net';
import { acquireHostingLock } from './trellis-hosted-pilot.js';
import { writeAtomic } from './trellis-file-persistence.js';
import { verifyCommunityIdentity } from './trellis-community-membership.js';
import { canonical, digest, verifyRecord } from './trellis-share-protocol.js';
import { address, anchor, binding, invitationMessage, permit } from './trellis-mail-protocol.js';

const minute = 60000, hour = 60 * minute, day = 24 * hour;
const fail = (message, status = 400) => { throw Object.assign(Error(message), { status }); };
const pending = job => ['queued', 'submitting'].includes(job.state);
const receipt = job => ({ state: job.state === 'submitting' ? 'queued' : job.state, operationId: job.id, exchangeId: job.exchangeId });
const codeHash = (key, id, code) => crypto.createHmac('sha256', key).update(id + ':' + code).digest('hex');

function seal(key, data) {
    const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const body = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]);
}
function open(key, bytes) {
    const cipher = crypto.createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
    cipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]));
}
function finish(job, state, time) {
    job.state = state;
    job.finished = time;
    delete job.message;
    delete job.capability;
}
function verifySender(record, previous, now) {
    const p = record?.payload;
    if (p?.kind !== 'invitation-mail' || p.version !== 1 || !Number.isSafeInteger(p.at) || Math.abs(now - p.at) > 2 * minute)
        fail('Refresh your invitation and check your clock.', 403);
    try {
        const proof = verifyCommunityIdentity(p.identityProof, previous);
        const device = proof.devices.find(d => d.deviceId === p.authorDeviceId && !d.mobile);
        if (device && verifyRecord(record, device.publicKey)) return proof;
    } catch { /* Never echo untrusted identity or key data. */ }
    fail('A current approved desktop identity is required.', 403);
}

/** One writer, one worker. A persisted submitting record is never retried after an ambiguous crash. */
export async function createHostedMail({ root, key, from, origin, deliver, allowLoopback = false, now = Date.now,
    paused = false, suspended = [], capacity = 128, dailyLimit = 20 }) {
    if (!Buffer.isBuffer(key) || key.length !== 32) throw Error('A 32-byte mail storage key is required.');
    address(from);
    const protocol = globalThis.TrellisExchangeProtocol;
    origin = protocol.origin(origin, allowLoopback);
    await fs.mkdir(root, { recursive: true, mode: 0o700 });
    const release = await acquireHostingLock(root), file = path.join(root, 'outbox.bin');
    let state = { accounts: {}, jobs: [], limits: {} }, tail = Promise.resolve(), busy, stopped = false;
    async function persist(next) {
        const bytes = seal(key, next);
        if (bytes.length > 32 * 1024 * 1024) fail('Mail storage full. Try again later.', 503);
        await writeAtomic(file, bytes);
        state = next;
    }
    try {
        const bytes = await fs.readFile(file).catch(e => { if (e.code !== 'ENOENT') throw e; });
        if (bytes) state = open(key, bytes);
        for (const job of state.jobs) if (job.state === 'submitting') finish(job, 'unconfirmed', now());
        await persist(state);
    } catch (e) { await release(); throw e; }

    function run(action) {
        const task = tail.then(action);
        tail = task.catch(() => {});
        return task;
    }
    function clean(next, at) {
        next.jobs = next.jobs.filter(job => !job.finished || job.finished + 30 * day > at);
        for (const job of next.jobs) if (pending(job) && job.state !== 'submitting' && job.expires <= at) finish(job, 'failed', at);
        for (const [id, account] of Object.entries(next.accounts)) {
            if (account.challenge?.expires <= at) delete account.challenge;
            if (!account.email && !account.challenge && !next.jobs.some(j => j.owner === id)) delete next.accounts[id];
        }
        for (const [id, row] of Object.entries(next.limits)) if (row.until <= at) delete next.limits[id];
    }
    function reserve(next, tag, max, duration, time) {
        const id = digest(tag), row = next.limits[id] ||= { count: 0, until: time + duration };
        if (++row.count > max) fail('Email limit reached. Please try again later.', 429);
    }
    function available(next, time, ip) {
        if (paused) fail('Email delivery is paused. Use the link or QR code.', 503);
        if (next.jobs.filter(pending).length >= capacity || next.jobs.length >= 10000 || Object.keys(next.accounts).length >= 2048)
            fail('Mail queue is full. Try again later.', 429);
        reserve(next, 'global', 200, hour, time);
        reserve(next, 'ip:' + ip, 60, hour, time);
    }
    function startCode(next, account, owner, input, ip, time) {
        const email = address(input.email), id = crypto.randomUUID();
        if (account.challenge?.sent + minute > time) fail('Wait 60 seconds before requesting another code.', 429);
        available(next, time, ip);
        reserve(next, 'verify:' + email.toLowerCase(), 5, hour, time);
        reserve(next, 'challenge:' + owner, 5, hour, time);
        const code = String(crypto.randomInt(1000000)).padStart(6, '0'), expires = time + 10 * minute;
        account.challenge = { email, id, hash: codeHash(key, id, code), expires, attempts: 0, sent: time };
        next.jobs.push({ id, owner, expires, due: time, attempts: 0, state: 'queued',
            message: { from, to: email, subject: 'Verify your Trellis email address',
                text: 'Your Trellis verification code is ' + code + '. It expires in 10 minutes. If you did not request this, ignore this message.' } });
        return { challengeId: id, expires };
    }
    async function confirm(next, account, input) {
        const c = account.challenge;
        if (!c || c.id !== input.challengeId || c.attempts >= 5) fail('Request a new verification code.');
        if (!/^\d{6}$/.test(input.code) || codeHash(key, c.id, input.code) !== c.hash) {
            c.attempts++;
            await persist(next); // NEW: a failed attempt must survive restart.
            fail(c.attempts >= 5 ? 'Request a new verification code.' : 'Incorrect verification code.');
        }
        account.email = c.email;
        account.version = c.id;
        delete account.challenge;
        return { email: account.email, version: account.version, from };
    }
    async function checkExchange(id, capability, kind, input) {
        const result = await permit(origin, id, capability, input);
        if (result.kind !== kind || result.expiresAt <= now()) fail('Invitation expired or changed.', 410);
        return result.expiresAt;
    }
    async function submit(next, account, owner, input, ip, time, device) {
        const review = input.review, id = review?.operationId;
        if (!/^[a-f0-9-]{36}$/.test(id)) fail('Review the invitation again.');
        const hash = binding(account.proof, review);
        const existing = next.jobs.find(j => j.id === id && j.owner === owner);
        if (existing) {
            if (hash !== existing.hash) fail('This operation was already used for a different review.', 409);
            return receipt(existing);
        }
        if (!account.email || review.version !== account.version) fail('Sender address changed. Review again.');
        const { link, kind } = review;
        if (typeof link !== 'string' || !link.startsWith(origin + '/connect#') || !/^[A-Za-z0-9_-]+$/.test(link.split('#')[1]) || link.split('#').length !== 2)
            fail('Invalid invitation link.');
        const parsed = protocol.parseLink(link, origin);
        if (parsed.kind !== kind || parsed.direction !== 'approve' || !parsed.bootstrapKey) fail('Invalid invitation link.');
        const message = invitationMessage({ from, replyTo: account.email, to: review.message.to, link, kind });
        if (canonical(message) !== canonical(review.message)) fail('The invitation changed. Review again.');
        available(next, time, ip);
        reserve(next, 'sender:' + owner, dailyLimit, day, time);
        reserve(next, 'email:' + account.email.toLowerCase(), dailyLimit, day, time);
        reserve(next, 'recipient:' + message.to.toLowerCase(), 10, day, time);
        const expiry = await checkExchange(parsed.id, parsed.capability, kind, { action: 'check', binding: hash, token: input.token });
        const job = { id, owner, device, hash, version: account.version, exchangeId: parsed.id, kind, capability: parsed.capability,
            expires: Math.min(expiry, parsed.expiresAt, time + day), due: time, message, attempts: 0, state: 'queued' };
        next.jobs.push(job);
        return receipt(job);
    }

    async function handle(record, ip) {
        const p = record?.payload;
        if (!p?.identityProof) fail('Sign in to Trellis.', 403);
        const owner = anchor(p.identityProof), time = now(), previous = state.accounts[owner];
        const proof = verifySender(record, previous?.proof, time);
        if (previous && canonical(previous.proof) !== canonical(proof)) {
            // Retain newly learned revocations even if the requested operation is later refused.
            const updated = structuredClone(state);
            updated.accounts[owner].proof = proof;
            await persist(updated);
        }
        if (suspended.includes(owner)) fail('Email delivery suspended.', 403);
        const next = structuredClone(state);
        clean(next, time);
        const account = next.accounts[owner] ||= {};
        account.proof = proof;
        const input = p.input || {};
        let result;
        if (p.action === 'status') {
            result = { from, paused, email: account.email || '', version: account.version,
                deliveries: next.jobs.filter(j => j.owner === owner && j.exchangeId).slice(-50).map(receipt) };
            return result;
        } else if (p.action === 'begin') result = startCode(next, account, owner, input, ip, time);
        else if (p.action === 'confirm') result = await confirm(next, account, input);
        else if (p.action === 'send') result = await submit(next, account, owner, input, ip, time, p.authorDeviceId);
        else fail('Unsupported mail request.');
        await persist(next);
        return result;
    }
    function eligible(job, account) {
        if (suspended.includes(job.owner) || job.expires <= now() || !account) return false;
        return job.exchangeId ? account.version === job.version && account.proof.devices.some(d => d.deviceId === job.device)
            : account.challenge?.id === job.id && account.challenge.attempts < 5;
    }
    async function dispatch() {
        const item = await run(async () => {
            const next = structuredClone(state), time = now();
            clean(next, time);
            const job = !paused && next.jobs.find(j => j.state === 'queued' && j.due <= time);
            if (!job) {
                if (JSON.stringify(next) !== JSON.stringify(state)) await persist(next);
                return;
            }
            if (!eligible(job, next.accounts[job.owner])) {
                finish(job, 'failed', time);
                await persist(next);
                return;
            }
            if (job.exchangeId) {
                try { await checkExchange(job.exchangeId, job.capability, job.kind, { action: 'live' }); }
                catch (error) {
                    if ([400, 403, 404, 410].includes(error.status)) finish(job, 'failed', time);
                    else job.due = now() + minute;
                    await persist(next);
                    return;
                }
            }
            if (!eligible(job, next.accounts[job.owner])) { finish(job, 'failed', now()); await persist(next); return; }
            job.state = 'submitting';
            job.attempts++;
            await persist(next);
            return job;
        });
        if (!item) return;
        let outcome;
        try { await deliver(item.message, item.id); outcome = 'submitted'; }
        catch (error) {
            const code = error.responseCode;
            outcome = code >= 400 && code < 500 ? 'retry' : code >= 500 && code < 600 ? 'failed' : 'unconfirmed';
        }
        await run(async () => {
            const next = structuredClone(state), job = next.jobs.find(j => j.id === item.id && j.owner === item.owner);
            if (outcome === 'retry' && job.attempts < 5 && eligible(job, next.accounts[job.owner])) {
                job.state = 'queued';
                job.due = now() + minute * 2 ** (job.attempts - 1);
            } else finish(job, outcome === 'retry' ? 'failed' : outcome, now());
            await persist(next);
        });
    }
    return {
        request(record, ip = 'local') {
            if (stopped) fail('Mail service is stopping.', 503);
            return run(() => handle(record, ip));
        },
        tick() { if (!stopped) return busy ||= dispatch().finally(() => { busy = null; }); },
        async stop() { stopped = true; try { await busy; await tail; } finally { await release(); } }
    };
}

/** Trusted reverse proxy overwrites X-Real-IP. Never log message bodies or SMTP error text. */
export function createMailHttpServer(service, trustProxy = false) {
    const rates = new Map();
    let inflight = 0;
    return http.createServer({ requestTimeout: 20000 }, async (request, response) => {
        const send = (status, result) => {
            response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            response.end(JSON.stringify(result));
        };
        inflight++;
        try {
            if (request.method !== 'POST' || request.url !== '/v1/mail/request') fail('Unsupported request.', 404);
            const peer = request.socket.remoteAddress, forwarded = request.headers['x-real-ip'];
            const ip = trustProxy && peer === '127.0.0.1' && typeof forwarded === 'string' && isIP(forwarded) ? forwarded : peer;
            const bucket = Math.floor(Date.now() / minute);
            for (const [key, value] of rates) if (value.bucket !== bucket) rates.delete(key);
            if (inflight > 32 || rates.size >= 4096) fail('Mail service busy.', 429);
            if (!rates.has(ip)) rates.set(ip, { bucket, count: 0 });
            if (++rates.get(ip).count > 60) fail('Try again in a minute.', 429);
            const parts = [];
            let bytes = 0;
            for await (const chunk of request) {
                if ((bytes += chunk.length) > 512 * 1024) fail('Request too large.', 413);
                parts.push(chunk);
            }
            const record = JSON.parse(Buffer.concat(parts).toString());
            send(200, await service.request(record, ip));
        } catch (error) {
            send(error.status || 400, { error: error.status ? error.message : 'Could not process this mail request. Check the address and try again.' });
        } finally { inflight--; }
    });
}
