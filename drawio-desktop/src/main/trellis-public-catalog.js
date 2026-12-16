/** Explicitly published discovery data and opaque coordinator mail. This service grants no membership. */ // NEW
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { canonical, digest, verifyRecord } from './trellis-share-protocol.js';
import { writeAtomic } from './trellis-file-persistence.js';
import { publicationClaim } from './trellis-public-proof.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-identity-protocol.js';
import '../../drawio/src/main/webapp/js/trellis-mobile-community.js';
const protocol = globalThis.TrellisMobileCommunity;
const error = (status, message) => Object.assign(Error(message), { status });
const identifier = value => { if (typeof value !== 'string' || !/^[A-Za-z0-9_.:-]{1,160}$/.test(value)) throw error(400, 'Invalid catalog identifier.'); return value; };
const address = value => { if (!/^[a-f0-9]{64}$/.test(value || '')) throw error(400, 'Invalid encrypted object address.'); return value; };
const read = file => fs.readFile(file, 'utf8').then(JSON.parse).catch(failure => { if (failure.code === 'ENOENT') return null; throw failure; });

/** Authority verification is an injected, mandatory domain adapter; unverified client metadata is never indexed. */ // NEW
export function createPublicCatalog({ root, authorizePublication, now = Date.now, maxRequests = 512, maxBlobBytes = 4 * 1024 * 1024, scopeBytes = 1024 * 1024 * 1024,
    requestTtl = 7 * 86400000, blobTtl = 30 * 86400000, previewTtl = 86400000, mailBytes = 64 * 1024 * 1024 }) { // CHANGE
    if (typeof authorizePublication !== 'function') throw Error('Public publication verification is required.');
    let queue = Promise.resolve();
    const cursors = new Map(); // NEW: only scheduling hints, never required for durable delivery.
    const run = action => { const result = queue.then(action); queue = result.catch(() => {}); return result; };
    const privateAddress = id => /^delivery-[a-f0-9]{64}$/.test(id); // NEW
    const scope = id => path.join(root, privateAddress(id) ? 'delivery' : 'scopes', digest(identifier(id))); // CHANGE: never enumerate delivery records during search.
    const save = async (file, value) => { await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 }); await writeAtomic(file, canonical(value)); };
    const owner = async (id, capability) => {
        const value = await read(path.join(scope(id), 'publication.json'));
        if (!value?.ownerNonce || typeof capability !== 'string' || digest(capability) !== value.capabilityHash) throw error(403, 'Coordinator authorization required.'); // CHANGE: legacy bearer tokens need a fresh proof.
        return value;
    };
    // Bind challenges to the last successful write without storing requests or revealing whether a scope exists. // NEW
    const challengeKey = crypto.randomBytes(32);
    function challengeMac(id, stored, nonce, expires) {
        return crypto.createHmac('sha256', challengeKey).update(canonical([id, stored?.ownerNonce || null, nonce, expires])).digest();
    }
    function challengeFor(id, stored) {
        const nonce = crypto.randomBytes(32).toString('base64url'), expires = now() + 120000;
        return { nonce, expires, mac: challengeMac(id, stored, nonce, expires).toString('hex') };
    }
    function verifyOwnership(input, stored, route) {
        const { challenge, ownership, capabilityHash, publicationId } = input;
        if (!challenge || !ownership) throw error(426, 'Upgrade the coordinator to authenticate publication ownership.');
        if (!/^[a-zA-Z0-9_-]{43}$/.test(challenge.nonce) || !Number.isSafeInteger(challenge.expires) || challenge.expires <= now()
            || !/^[a-f0-9]{64}$/.test(challenge.mac) || !crypto.timingSafeEqual(Buffer.from(challenge.mac, 'hex'),
                challengeMac(publicationId, stored, challenge.nonce, challenge.expires))) throw error(409, 'Request a fresh coordinator challenge.');
        const expected = publicationClaim({ ...input, route });
        if (typeof capabilityHash !== 'string' || !/^[a-f0-9]{64}$/.test(capabilityHash) || !verifyRecord(ownership, route.payload.publicKey)
            || ownership.payload.authorDeviceId !== route.payload.deviceId
            || Object.entries(expected).some(([key, value]) => ownership.payload[key] !== value)) throw error(403, 'Invalid coordinator ownership signature.');
    }
    async function publication(input) {
        const stored = await read(path.join(scope(input.publicationId), 'publication.json'));
        if (input.kind === 'mobile-publication-challenge') return { challenge: challengeFor(input.publicationId, stored) }; // NEW
        const verified = await authorizePublication(input, stored), route = verified.route; // CHANGE
        if (privateAddress(input.publicationId) !== !!verified.delivery || !!input.delivery !== !!verified.delivery) throw error(403, 'Invalid publication scope.');
        const entry = verified.delivery ? verified.entry : protocol.publicEntry(verified.entry);
        if (!route?.payload || !verifyRecord(route, route.payload.publicKey) || route.payload.kind !== 'community-endpoint' || !route.payload.exchangeKey) throw error(403, 'Invalid coordinator endpoint.');
        if (entry.id !== input.publicationId) throw error(403, 'Publication scope differs from its proof.'); // NEW
        const previous = stored; // CHANGE
        if (previous && (previous.anchor !== verified.anchor || previous.entry.communityId !== entry.communityId)) throw error(409, 'The public listing belongs to another pinned scope.');
        if (previous && (entry.revision < previous.entry.revision || entry.revision === previous.entry.revision && canonical(entry) !== canonical(previous.entry))) throw error(409, 'Public listing revision regressed or diverged.');
        verifyOwnership(input, previous, route); // CHANGE: consume the challenge atomically with the new capability hash.
        const delivery = verified.delivery ? { ownership: input.ownership, archived: verified.archived, generation: (previous?.generation || 0) + 1 } : {}; // NEW
        if (entry.offerId && verified.offerRevision !== undefined) {
            const revision = verified.offerRevision;
            if (!Number.isSafeInteger(revision) || revision < 1 || revision < (previous?.offerRevision || 0) ||
                previous?.offerRevision && entry.revision === previous.entry.revision && revision !== previous.offerRevision)
                throw error(409, 'Invalid offer consent revision.');
            delivery.offerRevision = revision;
        }
        await save(path.join(scope(entry.id), 'publication.json'), { entry, route, ...delivery, anchor: verified.anchor, ...(verified.position ? { position: verified.position } : {}), ...(verified.bootstrap ? { bootstrap: verified.bootstrap } : {}), ownerNonce: input.challenge.nonce, capabilityHash: input.capabilityHash, at: now(), bytes: previous?.bytes || 0 });
        return { entry, ownerNonce: input.challenge.nonce }; // CHANGE: the broker never issues or returns the coordinator secret.
    }
    /** Search reads only sanitized projections and uses bounded numeric cursors, never private proof records. */ // NEW
    async function search(input = {}) {
        const type = input.type || 'community', query = String(input.query || '').trim().toLocaleLowerCase(), limit = Math.min(50, Math.max(1, Number(input.limit) || 30)), offset = Number(input.after || 0);
        if (!['community', 'seed', 'wanted', 'csa', 'offers'].includes(type) || query.length > 160 || !Number.isSafeInteger(offset) || offset < 0 || offset > 100000) throw error(400, 'Invalid directory search.');
        const city = String(input.city || '').trim().toLocaleLowerCase(); // NEW
        if (city.length > 160 || input.latitude != null && (!Number.isFinite(input.latitude) || Math.abs(input.latitude) > 90 ||
            !Number.isFinite(input.longitude) || Math.abs(input.longitude) > 180)) throw error(400, 'Invalid search location.');
        if (input.communityId) identifier(input.communityId);
        const directory = path.join(root, 'scopes'), names = await fs.readdir(directory).catch(failure => { if (failure.code === 'ENOENT') return []; throw failure; }), rows = [];
        if (names.length > 10000) throw error(503, 'The public directory requires maintenance.');
        for (const name of names) {
            const value = await read(path.join(directory, identifier(name), 'publication.json')), item = value?.entry;
            if (!item?.listed || now() - value.at >= previewTtl || (type === 'offers' ? item.type === 'community' : item.type !== type) || input.communityId && item.communityId !== input.communityId || query && ![item.title, item.description, item.city].join(' ').toLocaleLowerCase().includes(query)) continue; // CHANGE
            if (city && !item.city.toLocaleLowerCase().includes(city)) continue; // NEW
            let distanceKm = null;
            if (Number.isFinite(input.latitude) && Number.isFinite(input.longitude) && Number.isFinite(item.latitude)) {
                const rad = Math.PI / 180, a = Math.sin((item.latitude - input.latitude) * rad / 2) ** 2 + Math.cos(item.latitude * rad) * Math.cos(input.latitude * rad) * Math.sin((item.longitude - input.longitude) * rad / 2) ** 2;
                distanceKm = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
            }
            rows.push({ ...item, ...(value.offerRevision ? { offerRevision: value.offerRevision } : {}), at: value.at, distanceKm });
        }
        rows.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
        return { rows: rows.slice(offset, offset + limit), next: offset + limit < rows.length ? String(offset + limit) : null, total: rows.length };
    }
    async function delivery(id) { // NEW: the caller already has the address. Never disclose the directory or its members.
        const value = privateAddress(id) && await read(path.join(scope(id), 'publication.json'));
        if (!value?.ownership || value.archived) throw error(404, 'Community delivery is unavailable.');
        return { route: value.route, ownership: value.ownership, generation: value.generation };
    }
    async function detail(id) {
        const value = await read(path.join(scope(id), 'publication.json')); if (!value?.entry.listed || now() - value.at >= previewTtl) throw error(404, 'This public listing is unavailable.'); // CHANGE
        const entry = value.offerRevision ? { ...value.entry, offerRevision: value.offerRevision } : value.entry;
        return { entry, route: value.route, anchor: value.anchor, ...(value.bootstrap ? { bootstrap: value.bootstrap } : {}), at: value.at };
    }
    const namesIn = directory => fs.readdir(directory).catch(failure => { if (failure.code === 'ENOENT') return []; throw failure; }); // NEW
    /** Serialize reclamation with writes. File sizes include ciphertext, framing and retained replies. */ // NEW
    async function inventory(directory, blobs = false) {
        let bytes = 0;
        const rows = [];
        for (const name of await namesIn(directory)) {
            if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
            const file = path.join(directory, name), stat = await fs.stat(file);
            const item = blobs ? null : await read(file);
            if (now() - (blobs ? stat.mtimeMs : item.at) >= (blobs ? blobTtl : requestTtl)) {
                await fs.unlink(file);
                continue;
            }
            bytes += stat.size;
            if (item) rows.push({ file, size: stat.size, item });
        }
        return { bytes, rows };
    }
    async function sweep() {
        for (const area of ['delivery', 'scopes']) {
            for (const name of await namesIn(path.join(root, area))) {
                if (!/^[a-f0-9]{64}$/.test(name)) continue;
                const directory = path.join(root, area, name);
                await run(async () => {
                    await inventory(path.join(directory, 'requests'));
                    const { bytes } = await inventory(path.join(directory, 'blobs'), true);
                    const file = path.join(directory, 'publication.json'), listing = await read(file);
                    if (listing && listing.bytes !== bytes) await save(file, { ...listing, bytes });
                });
            }
        }
    }
    /** Each request has an unguessable reply capability; retries retain the original ciphertext and identifier. */ // NEW
    async function submit(id, record) {
        const listing = await read(path.join(scope(id), 'publication.json')), p = record?.payload; // CHANGE: unlisting a community hides discovery without closing existing participant delivery.
        if (!listing || listing.archived || !listing.ownership && listing.entry.type !== 'community' && !listing.entry.listed) throw error(404, 'This community is unavailable.'); // CHANGE
        if (Buffer.byteLength(canonical(record)) > 512 * 1024) throw error(413, 'Mobile request exceeds its delivery limit.'); // NEW
        if (p?.kind !== 'mobile-community-request' || p.scopeId !== id || !p.id || !p.replyEndpoint?.payload || p.deviceId !== p.replyEndpoint.payload.deviceId || !verifyRecord(p.replyEndpoint, p.replyEndpoint.payload.publicKey) || !verifyRecord(record, p.replyEndpoint.payload.publicKey) || !p.envelope) throw error(403, 'Invalid mobile request.');
        const routeHash = digest(canonical(listing.route)); // NEW: only the same sender can rewrap an unchanged operation for a verified successor.
        if (listing.ownership && (p.version !== 2 || !/^[a-f0-9]{64}$/.test(p.operationHash))) throw error(426, 'Upgrade Field for participant delivery.');
        if (listing.ownership && p.routeHash !== routeHash) throw error(409, 'Refresh the community route.');
        identifier(p.id); const file = path.join(scope(id), 'requests', digest(p.id) + '.json');
        const { rows, bytes } = await inventory(path.dirname(file)), prior = rows.find(row => row.file === file);
        if (prior) {
            const previous = prior.item, old = previous.record.payload;
            if (canonical(previous.record) === canonical(record)) return { requestId: p.id, reply: previous.reply };
            if (!listing.ownership || old.routeHash === routeHash || old.deviceId !== p.deviceId ||
                old.replyEndpoint.payload.publicKey !== p.replyEndpoint.payload.publicKey || old.operationHash !== p.operationHash)
                throw error(409, 'The operation identifier was reused.');
        }
        if (!prior && rows.length >= maxRequests) throw error(429, 'This community has too much pending mobile work. Retry later.');
        const devicePending = rows.filter(row => row !== prior && row.item.record.payload.deviceId === p.deviceId && !row.item.response).length;
        if (devicePending >= 16) throw error(429, 'Let this phone’s pending requests finish before adding more.'); // NEW
        const reply = crypto.randomBytes(32).toString('base64url');
        const item = { record, reply, at: now(), routeDevice: listing.route.payload.deviceId, response: null };
        const reserve = Math.min(8 * 1024 * 1024, Math.floor(mailBytes / 4)); // NEW: leave room for a reply when request admission reaches its limit.
        if (bytes - (prior?.size || 0) + Buffer.byteLength(canonical(item)) > mailBytes - reserve) throw error(429, 'Community delivery storage is full.');
        await save(file, item); return { requestId: p.id, reply };
    }
    async function pending(id, capability) {
        const source = await owner(id, capability), rows = [], routeHash = digest(canonical(source.route)); // CHANGE
        if (source.archived) return { rows };
        const records = await inventory(path.join(scope(id), 'requests'));
        const eligible = records.rows.filter(({ item }) => !item.response && (!source.ownership || item.record.payload.routeHash === routeHash));
        eligible.sort((a, b) => a.file < b.file ? -1 : a.file > b.file ? 1 : 0);
        const next = eligible.findIndex(row => row.file > (cursors.get(id) || ''));
        const start = Math.max(0, next);
        let bytes = 0, last;
        for (let i = 0; i < eligible.length; i++) { // NEW: persistent failures in the first page cannot starve subsequent work.
            const { item, size, file } = eligible[(start + i) % eligible.length];
            if (rows.length >= 32 || bytes + size > 8 * 1024 * 1024) break;
            rows.push(item.record); bytes += size; last = file;
        }
        cursors.delete(id);
        if (last && rows.length < eligible.length) cursors.set(id, last);
        if (cursors.size > 4096) cursors.delete(cursors.keys().next().value);
        return { rows };
    }
    async function respond(id, capability, requestId, response) {
        const source = await owner(id, capability), file = path.join(scope(id), 'requests', digest(identifier(requestId)) + '.json'), value = await read(file);
        if (!value || now() - value.at >= requestTtl) throw error(410, 'Expired mobile request.'); // CHANGE
        if (source.archived || source.ownership && (value.record.payload.routeHash !== digest(canonical(source.route)) ||
            response?.payload?.channelId !== 'mobile-reply-' + requestId)) throw error(409, 'Delivery authority changed.');
        if (!response?.payload || !verifyRecord(response, source.route.payload.publicKey)) throw error(403, 'A current coordinator signature is required.');
        if (value.response && canonical(value.response) !== canonical(response)) throw error(409, 'The original response must be retained.');
        const next = { ...value, response }, size = Buffer.byteLength(canonical(next)); // CHANGE
        if (size > 8 * 1024 * 1024) throw error(413, 'Response exceeds delivery limit.');
        const { bytes, rows } = await inventory(path.dirname(file));
        if (bytes - (rows.find(row => row.file === file)?.size || 0) + size > mailBytes) throw error(429, 'Community delivery storage is full.');
        await save(file, next); return { ok: true };
    }
    async function result(id, requestId, capability) {
        const value = await read(path.join(scope(id), 'requests', digest(identifier(requestId)) + '.json'));
        if (!value || now() - value.at >= requestTtl) throw error(410, 'Expired mobile request.'); // NEW
        if (typeof capability !== 'string' || capability !== value.reply) throw error(403, 'Reply authorization required.');
        if (privateAddress(id)) {
            const source = await delivery(id);
            if (value.record.payload.routeHash !== digest(canonical(source.route))) throw error(409, 'Refresh the community route.');
        }
        return { response: value.response };
    }
    /** Short-lived object capabilities are bound to a single owner generation, direction and digest. */ // NEW
    const transfers = new Map(); // NEW
    async function photoAccess(id, hash, capability, action) { // NEW
        const ticket = transfers.get(digest(String(capability))); // NEW
        if (!ticket) return owner(id, capability); // NEW
        const listing = await read(path.join(scope(id), 'publication.json')); // NEW
        if (!listing || ticket.until <= now() || ticket.id !== id || ticket.hash !== hash || ticket.action !== action || // NEW
            listing.capabilityHash !== ticket.owner) throw error(403, 'Renew photo authorization.'); // NEW
        return listing; // NEW
    } // NEW
    /** Only ciphertext is accepted here. The signed participant message contains the decryption key and address. */ // NEW
    async function putBlob(id, hash, value, capability) {
        address(hash); // NEW
        const listing = await photoAccess(id, hash, capability, 'upload'); // CHANGE
        if (listing.archived) throw error(403, 'This community is archived.');
        if (['upload','download'].includes(value?.authorize)) { // NEW
            await owner(id, capability); // NEW: a participant cannot delegate.
            for (const [key, transfer] of transfers) if (transfer.until <= now()) transfers.delete(key); // NEW
            if (transfers.size >= 4096) throw error(429, 'Photo transfer capacity reached.'); // NEW
            const token = crypto.randomBytes(32).toString('base64url'); // NEW
            transfers.set(digest(token), { owner: listing.capabilityHash, id, hash, action: value.authorize, until: now() + 300000 }); // NEW
            return { token }; // NEW
        } // NEW
        address(hash); const text = canonical(value);
        if (Buffer.byteLength(text) > maxBlobBytes || digest(text) !== hash || typeof value.data !== 'string' || typeof value.iv !== 'string') throw error(400, 'Invalid encrypted photo.');
        const file = path.join(scope(id), 'blobs', hash + '.json'); // CHANGE
        const { bytes } = await inventory(path.dirname(file), true); // NEW: account for interrupted writes and release expired quota.
        const existing = await read(file);
        if (existing && digest(canonical(existing)) === hash) return { hash };
        if (existing) throw error(409, 'Photo content differs from its address.');
        const total = bytes + Buffer.byteLength(text);
        if (total > scopeBytes) throw error(429, 'This community photo store is full.');
        await save(file, value); await save(path.join(scope(id), 'publication.json'), { ...listing, bytes: total }); return { hash };
    }
    async function blob(id, hash, capability) { // CHANGE: authorize under the same serialization boundary as ownership transfers.
        const listing = await photoAccess(id, hash, capability, 'download'); // CHANGE
        if (listing.archived) throw error(403, 'This community is archived.');
        const file = path.join(scope(id), 'blobs', address(hash) + '.json');
        const stat = await fs.stat(file).catch(failure => { if (failure.code !== 'ENOENT') throw failure; });
        if (!stat || now() - stat.mtimeMs >= blobTtl) throw error(404, 'Photo is unavailable.');
        const value = await read(file);
        if (digest(canonical(value)) !== hash) throw error(409, 'Photo content differs from its address.');
        return value;
    }
    async function acknowledge(id, requestId, capability) { // NEW: deletion is idempotent after a lost network response, but never discards unanswered work.
        if (typeof capability !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(capability)) throw error(403, 'Reply authorization required.');
        const file = path.join(scope(id), 'requests', digest(identifier(requestId)) + '.json'), value = await read(file);
        if (!value) return { ok: true };
        if (value.reply !== capability) throw error(403, 'Reply authorization required.');
        if (!value.response) throw error(409, 'The coordinator has not answered this request.');
        await fs.unlink(file); return { ok: true };
    } // NEW
    return { search, detail, delivery, sweep, publish: input => run(() => publication(input)), submit: (id, record) => run(() => submit(id, record)), pending: (...args) => run(() => pending(...args)), acknowledge: (...args) => run(() => acknowledge(...args)), respond: (...args) => run(() => respond(...args)), result: (...args) => run(() => result(...args)), putBlob: (...args) => run(() => putBlob(...args)), blob: (...args) => run(() => blob(...args)), drain: () => queue }; // CHANGE
} // NEW
