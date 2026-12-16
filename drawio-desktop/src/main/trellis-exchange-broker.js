/** Capability-addressed ciphertext mailboxes. This process has no identity or project credentials. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import http from 'node:http'; // NEW
import { isIP } from 'node:net'; // NEW
import { acquireHostingLock } from './trellis-hosted-pilot.js'; // NEW: reuse stale-owner recovery in an isolated broker root.

const kinds = new Set(['pairing', 'project-invitation', 'community-invitation', 'community-public']); // NEW
const hash = value => crypto.createHash('sha256').update(value).digest('hex'); // NEW
const secret = () => crypto.randomBytes(32).toString('base64url'); // NEW
const failure = (status, message) => Object.assign(new Error(message), { status }); // NEW
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(value); // NEW

/** Flush before rename so a successful response always refers to a recoverable mailbox. */ // NEW
async function persist(filename, value) { // NEW
    const temporary = filename + '.' + crypto.randomUUID() + '.tmp'; // NEW
    try { // NEW
        const handle = await fs.open(temporary, 'wx', 0o600); // NEW
        try { await handle.writeFile(JSON.stringify(value)); await handle.sync(); } finally { await handle.close(); } // NEW
        await fs.rename(temporary, filename); // NEW
    } finally { await fs.rm(temporary, { force: true }); } // NEW
} // NEW

/** One process owns the root. Limits apply to ciphertext and active exchanges, independently of hosted coverage. */ // NEW
export async function createExchangeBroker({ root, now = Date.now, maxExchanges = 512, maxMessageBytes = 16 * 1024 * 1024, maxExchangeBytes = 64 * 1024 * 1024, maxMessages = 1024 } = {}) { // NEW
    root = path.resolve(root); await fs.mkdir(root, { recursive: true, mode: 0o700 }); // NEW
    const release = await acquireHostingLock(root); // NEW
    let queue = Promise.resolve(), stopped = false; // NEW
    const file = id => { if (!identifier(id)) throw failure(400, 'Invalid exchange identifier.'); return path.join(root, id + '.json'); }; // NEW
    const run = action => { if (stopped) return Promise.reject(failure(503, 'Exchange service is stopping.')); const next = queue.then(action); queue = next.catch(() => {}); return next; }; // NEW
    async function load(id) { // NEW
        let value; try { value = JSON.parse(await fs.readFile(file(id), 'utf8')); } catch (error) { if (error.code === 'ENOENT') throw failure(404, 'Exchange unavailable.'); throw error; } // NEW
        if (value.expiresAt <= now()) { await fs.rm(file(id), { force: true }); throw failure(410, 'Exchange expired.'); } // NEW
        if (value.closed) throw failure(410, 'Exchange closed.'); // NEW
        return value; // NEW
    } // NEW
    function role(value, capability) { // NEW
        if (typeof capability !== 'string' || capability.length !== 43) throw failure(403, 'Exchange authorization required.'); // NEW
        const candidate = hash(capability); // NEW
        if (crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(value.ownerHash))) return 'owner'; // NEW
        if (crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(value.guestHash))) return 'guest'; // NEW
        throw failure(403, 'Exchange authorization required.'); // NEW
    } // NEW
    async function collect() { // NEW
        let active = 0; // NEW
        for (const name of await fs.readdir(root)) { // NEW
            if (!/^[A-Za-z0-9_-]+\.json$/.test(name)) continue; // NEW
            const filename = path.join(root, name), value = JSON.parse(await fs.readFile(filename, 'utf8')); // NEW
            if (value.expiresAt <= now()) await fs.rm(filename, { force: true }); else active++; // NEW
        } // NEW
        return active; // NEW
    } // NEW
    return { // NEW
        create: input => run(async () => { // NEW
            if (!kinds.has(input?.kind)) throw failure(400, 'Unsupported exchange kind.'); // NEW
            const maximum = input.kind === 'pairing' ? 300000 : input.kind === 'community-public' ? Number.MAX_SAFE_INTEGER - now() : 7 * 86400000; // CHANGE: public links are explicitly revoked rather than periodically replaced.
            const duration = input.expiresIn ?? maximum; // NEW
            if (!Number.isSafeInteger(duration) || duration < 1000 || duration > maximum) throw failure(400, 'Invalid exchange expiry.'); // NEW
            if (await collect() >= maxExchanges) throw failure(429, 'Exchange capacity reached. Try again later.'); // NEW
            const id = crypto.randomUUID(), owner = secret(), guest = secret(), expiresAt = now() + duration; // NEW
            await persist(file(id), { version: 1, id, kind: input.kind, expiresAt, ownerHash: hash(owner), guestHash: hash(guest), bytes: 0, messages: [] }); // NEW
            return { version: 1, id, kind: input.kind, expiresAt, owner, guest }; // NEW
        }), // NEW
        publish: (id, capability, input) => run(async () => { // NEW
            const value = await load(id), sender = role(value, capability); // NEW
            if (value.kind === 'community-public') { value.messages = value.messages.filter(message => message.id === 'invitation' || message.createdAt + 7 * 86400000 > now()); value.bytes = value.messages.reduce((size, message) => size + Buffer.byteLength(JSON.stringify({ id: message.id, sender: message.sender, envelope: message.envelope })), 0); } // NEW
            if (!identifier(input?.id) || !input.envelope || typeof input.envelope !== 'object') throw failure(400, 'Invalid encrypted message.'); // NEW
            const encoded = JSON.stringify({ id: input.id, sender, envelope: input.envelope }); // NEW
            if (Buffer.byteLength(encoded) > maxMessageBytes) throw failure(413, 'Exchange message is too large.'); // NEW
            const previous = value.messages.find(message => message.id === input.id); // NEW
            if (previous) { if (JSON.stringify({ id: previous.id, sender: previous.sender, envelope: previous.envelope }) !== encoded) throw failure(409, 'Message identifier was reused.'); return { sequence: previous.sequence, duplicate: true }; } // NEW
            if (value.messages.length >= maxMessages || value.bytes + Buffer.byteLength(encoded) > maxExchangeBytes) throw failure(429, 'Exchange storage limit reached.'); // NEW
            const sequence = (value.sequence || value.messages.length) + 1; value.sequence = sequence; value.messages.push({ ...JSON.parse(encoded), sequence, createdAt: now() }); value.bytes += Buffer.byteLength(encoded); // CHANGE
            await persist(file(id), value); return { sequence }; // NEW
        }), // NEW
        read: (id, capability, after = 0) => run(async () => { // NEW
            const value = await load(id), recipient = role(value, capability); // NEW
            if (!Number.isSafeInteger(after) || after < 0) throw failure(400, 'Invalid exchange cursor.'); // NEW
            const messages = []; let bytes = 0, cursor = after; // NEW
            for (const message of value.messages) { if (message.sequence <= after) continue; if (message.sender !== recipient) { const size = Buffer.byteLength(JSON.stringify(message)); if (messages.length && bytes + size > maxMessageBytes) break; messages.push(message); bytes += size; } cursor = message.sequence; } // NEW
            return { version: 1, kind: value.kind, expiresAt: value.expiresAt, cursor, messages }; // CHANGE: bounded pages never advance past an undelivered message.
        }), // NEW
        // NEW: A guest can check a scoped permit but cannot mint one. No address or link is stored.
        mail: (id, capability, input) => run(async () => {
            const value = await load(id), owner = role(value, capability) === 'owner';
            if (value.kind === 'pairing' || !value.messages.some(m => m.id === 'invitation' && m.sender === 'owner'))
                throw failure(403, 'A published invitation is required.');
            if (input?.action === 'live' && !owner) return { kind: value.kind, expiresAt: value.expiresAt };
            if (!/^[a-f0-9]{64}$/.test(input?.binding)) throw failure(400, 'Invalid mail review.');
            const permits = (value.mailPermits || []).filter(item => item.until > now());
            if (input.action === 'authorize' && owner) {
                if (permits.length >= 32) throw failure(429, 'Too many pending reviews.');
                const token = secret();
                permits.push({ hash: hash(token), binding: input.binding, until: now() + 120000 });
                await persist(file(id), { ...value, mailPermits: permits });
                return { token };
            }
            if (input.action === 'check' && !owner && typeof input.token === 'string' &&
                permits.some(item => item.hash === hash(input.token) && item.binding === input.binding))
                return { kind: value.kind, expiresAt: value.expiresAt };
            throw failure(403, 'Invitation authorization expired. Review again.');
        }),
        revoke: (id, capability) => run(async () => { // NEW
            const value = await load(id); if (role(value, capability) !== 'owner') throw failure(403, 'Only the exchange owner may revoke it.'); // NEW
            await persist(file(id), { ...value, closed: true, messages: [], bytes: 0 }); return { ok: true }; // NEW
        }), // NEW
        collect: () => run(collect), // NEW
        async stop() { stopped = true; await queue; await release(); }, // NEW
    }; // NEW
} // NEW

/** No account cookie or plaintext credential is accepted. Proxy identity is deliberately ignored for rate limits. */ // NEW
export function createExchangeHttpServer({ broker, catalog, recovery, maxBodyBytes = 24 * 1024 * 1024, requestsPerMinute = 120, maxRateKeys = 4096, trustLoopbackProxy = false, now = Date.now, releasesUrl = 'https://github.com/Benjamin-Elon/trellis-studio/releases' }) { // CHANGE
    const buckets = new Map(); // NEW
    const send = (response, status, value) => { response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' }); response.end(JSON.stringify(value)); }; // NEW
    async function body(request) { // NEW
        const chunks = []; let size = 0; // NEW
        for await (const chunk of request) { size += chunk.length; if (size > maxBodyBytes) throw failure(413, 'Exchange message is too large.'); chunks.push(chunk); } // NEW
        try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (_) { throw failure(400, 'Invalid JSON request.'); } // NEW
    } // NEW
    return http.createServer(async (request, response) => { // NEW
        try { // NEW
            const address = request.socket.remoteAddress, forwarded = request.headers['x-real-ip']; // NEW
            const key = trustLoopbackProxy && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address) && typeof forwarded === 'string' && isIP(forwarded) ? forwarded : address, minute = Math.floor(now() / 60000); // CHANGE: only the configured local proxy may supply the originating address.
            let bucket = buckets.get(key); if (!bucket || bucket.minute !== minute) { for (const [address, entry] of buckets) if (entry.minute !== minute) buckets.delete(address); if (buckets.size >= maxRateKeys && !buckets.has(key)) throw failure(429, 'Service busy.'); buckets.set(key, bucket = { minute, count: 0 }); } // NEW
            if (++bucket.count > requestsPerMinute) { // CHANGE: the phone bridge exposes the JSON body, while other clients can use Retry-After.
                const retryAfter = Math.max(1, Math.ceil(((minute + 1) * 60000 - now()) / 1000));
                response.setHeader('Retry-After', retryAfter);
                return send(response, 429, { error: 'Too many requests. Try again shortly.', retryAfter });
            }
            const url = new URL(request.url, 'http://localhost'), parts = url.pathname.split('/').filter(Boolean); // NEW
            if (url.pathname === '/v1/recovery' && recovery) { // NEW: no backup or passphrase endpoint.
                if (request.method === 'GET') return send(response, 200, { version: 1, publicKey: recovery.publicKey });
                if (request.method === 'POST') return send(response, 200, await recovery.submit(await body(request)));
                throw failure(405, 'Unsupported recovery operation.');
            }
            if (parts[0] === 'v1' && parts[1] === 'catalog' && catalog) { // NEW: the same bounded HTTPS service carries explicitly public data and opaque participant mail.
                const capability = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.authorization || '')?.[1];
                if (parts.length === 2 && request.method === 'GET') return send(response, 200, await catalog.search({ // CHANGE: filter before pagination.
                    type: url.searchParams.get('type') || 'community', query: url.searchParams.get('query') || '', after: url.searchParams.get('after') || '',
                    city: url.searchParams.get('city') || '', communityId: url.searchParams.get('communityId') || '',
                    ...(url.searchParams.has('latitude') ? { latitude: Number(url.searchParams.get('latitude')), longitude: Number(url.searchParams.get('longitude')) } : {})
                }));
                if (parts.length === 2 && request.method === 'POST') return send(response, 200, await catalog.publish(await body(request)));
                const scope = parts[2];
                if (parts.length === 4 && parts[3] === 'route' && request.method === 'GET') return send(response, 200, await catalog.delivery(scope)); // NEW
                if (parts.length === 3 && request.method === 'GET') return send(response, 200, await catalog.detail(scope));
                if (parts[3] === 'requests' && parts.length === 4 && request.method === 'POST') return send(response, 200, await catalog.submit(scope, await body(request)));
                if (parts[3] === 'requests' && parts.length === 4 && request.method === 'GET') return send(response, 200, await catalog.pending(scope, capability));
                if (parts[3] === 'requests' && parts.length === 5 && request.method === 'GET') return send(response, 200, await catalog.result(scope, parts[4], capability));
                if (parts[3] === 'requests' && parts.length === 5 && request.method === 'POST') return send(response, 200, await catalog.respond(scope, capability, parts[4], await body(request)));
                if (parts[3] === 'requests' && parts.length === 5 && request.method === 'DELETE') return send(response, 200, await catalog.acknowledge(scope, parts[4], capability));
                if (parts[3] === 'blobs' && parts.length === 5 && request.method === 'POST') return send(response, 200, await catalog.putBlob(scope, parts[4], await body(request), capability)); // CHANGE
                if (parts[3] === 'blobs' && parts.length === 5 && request.method === 'GET') return send(response, 200, await catalog.blob(scope, parts[4], capability)); // CHANGE
                throw failure(405, 'Unsupported catalog request.');
            } // NEW
            if (request.method === 'GET' && url.pathname === '/connect') { // NEW
                const download = new URL(releasesUrl); if (download.protocol !== 'https:') throw new Error('HTTPS download URL required.'); // NEW
                const script = 'document.getElementById("open").href="trellis://connect"+location.hash;', scriptHash = crypto.createHash('sha256').update(script).digest('base64'), href = download.href.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); // NEW
                response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; script-src 'sha256-" + scriptHash + "'; style-src 'none'; base-uri 'none'; frame-ancestors 'none'" }); // NEW
                response.end('<!doctype html><meta charset="utf-8"><title>Connect with Trellis</title><h1>Connect with Trellis</h1><p>Open this connection in Trellis. If you need to install Trellis, return to this link afterward.</p><p><a id="open" href="trellis://connect">Open Trellis</a></p><p><a href="' + href + '">Install Trellis</a></p><script>' + script + '</script>'); return; // NEW
            } // NEW
            if (parts.length === 4 && parts[0] === 'v1' && parts[1] === 'exchanges' && parts[3] === 'mail' && request.method === 'POST') {
                const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.authorization || '')?.[1];
                return send(response, 200, await broker.mail(parts[2], token, await body(request)));
            } // NEW
            if (parts[0] !== 'v1' || parts[1] !== 'exchanges' || parts.length > 3) throw failure(404, 'Endpoint unavailable.'); // NEW
            const capability = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.authorization || '')?.[1]; // NEW
            if (parts.length === 2 && request.method === 'POST') return send(response, 201, await broker.create(await body(request))); // NEW
            if (parts.length !== 3) throw failure(405, 'Unsupported request.'); // NEW
            if (request.method === 'POST') return send(response, 200, await broker.publish(parts[2], capability, await body(request))); // NEW
            if (request.method === 'GET') return send(response, 200, await broker.read(parts[2], capability, Number(url.searchParams.get('after') || 0))); // NEW
            if (request.method === 'DELETE') return send(response, 200, await broker.revoke(parts[2], capability)); // NEW
            throw failure(405, 'Unsupported request.'); // NEW
        } catch (error) { send(response, error.status || 500, { error: error.status ? error.message : 'Exchange service unavailable.' }); } // NEW
    }); // NEW
} // NEW
