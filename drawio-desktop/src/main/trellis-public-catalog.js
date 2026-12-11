/** Explicitly published discovery data and opaque coordinator mail. This service grants no membership. */ // NEW
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { canonical, digest, verifyRecord } from './trellis-share-protocol.js';
import { writeAtomic } from './trellis-file-persistence.js';
import '../../drawio/src/main/webapp/js/trellis-identity-protocol.js';
import '../../drawio/src/main/webapp/js/trellis-mobile-community.js';
const protocol = globalThis.TrellisMobileCommunity;
const error = (status, message) => Object.assign(Error(message), { status });
const identifier = value => { if (typeof value !== 'string' || !/^[A-Za-z0-9_.:-]{1,160}$/.test(value)) throw error(400, 'Invalid catalog identifier.'); return value; };
const address = value => { if (!/^[a-f0-9]{64}$/.test(value || '')) throw error(400, 'Invalid encrypted object address.'); return value; };
const read = file => fs.readFile(file, 'utf8').then(JSON.parse).catch(failure => { if (failure.code === 'ENOENT') return null; throw failure; });

/** Authority verification is an injected, mandatory domain adapter; unverified client metadata is never indexed. */ // NEW
export function createPublicCatalog({ root, authorizePublication, now = Date.now, maxRequests = 512, maxBlobBytes = 4 * 1024 * 1024, scopeBytes = 1024 * 1024 * 1024 }) {
    if (typeof authorizePublication !== 'function') throw Error('Public publication verification is required.');
    let queue = Promise.resolve();
    const run = action => { const result = queue.then(action); queue = result.catch(() => {}); return result; };
    const scope = id => path.join(root, 'scopes', digest(identifier(id)));
    const save = async (file, value) => { await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 }); await writeAtomic(file, canonical(value)); };
    const owner = async (id, capability) => {
        const value = await read(path.join(scope(id), 'publication.json'));
        if (!value || typeof capability !== 'string' || digest(capability) !== value.capabilityHash) throw error(403, 'Coordinator authorization required.');
        return value;
    };
    async function publication(input) {
        const stored = await read(path.join(scope(input.publicationId), 'publication.json'));
        const verified = await authorizePublication(input, stored), entry = protocol.publicEntry(verified.entry), route = verified.route;
        if (!route?.payload || !verifyRecord(route, route.payload.publicKey) || route.payload.kind !== 'community-endpoint' || !route.payload.exchangeKey) throw error(403, 'Invalid coordinator endpoint.');
        const previous = await read(path.join(scope(entry.id), 'publication.json'));
        if (previous && (previous.anchor !== verified.anchor || previous.entry.communityId !== entry.communityId)) throw error(409, 'The public listing belongs to another pinned scope.');
        if (previous && (entry.revision < previous.entry.revision || entry.revision === previous.entry.revision && canonical(entry) !== canonical(previous.entry))) throw error(409, 'Public listing revision regressed or diverged.');
        const supplied = input.capability;
        const continuing = previous && typeof supplied === 'string' && digest(supplied) === previous.capabilityHash;
        const capability = continuing ? supplied : crypto.randomBytes(32).toString('base64url');
        await save(path.join(scope(entry.id), 'publication.json'), { entry, route, anchor: verified.anchor, ...(verified.position ? { position: verified.position } : {}), ...(verified.bootstrap ? { bootstrap: verified.bootstrap } : {}), capabilityHash: digest(capability), at: now(), bytes: previous?.bytes || 0 });
        return { entry, capability };
    }
    /** Search reads only sanitized projections and uses bounded numeric cursors, never private proof records. */ // NEW
    async function search(input = {}) {
        const type = input.type || 'community', query = String(input.query || '').trim().toLocaleLowerCase(), limit = Math.min(50, Math.max(1, Number(input.limit) || 30)), offset = Number(input.after || 0);
        if (!['community', 'seed', 'wanted', 'csa', 'offers'].includes(type) || query.length > 160 || !Number.isSafeInteger(offset) || offset < 0 || offset > 100000) throw error(400, 'Invalid directory search.');
        const directory = path.join(root, 'scopes'), names = await fs.readdir(directory).catch(failure => { if (failure.code === 'ENOENT') return []; throw failure; }), rows = [];
        if (names.length > 10000) throw error(503, 'The public directory requires maintenance.');
        for (const name of names) {
            const value = await read(path.join(directory, identifier(name), 'publication.json')), item = value?.entry;
            if (!item?.listed || (type === 'offers' ? item.type === 'community' : item.type !== type) || input.communityId && item.communityId !== input.communityId || query && ![item.title, item.description, item.city].join(' ').toLocaleLowerCase().includes(query)) continue;
            let distanceKm = null;
            if (Number.isFinite(input.latitude) && Number.isFinite(input.longitude) && Number.isFinite(item.latitude)) {
                const rad = Math.PI / 180, a = Math.sin((item.latitude - input.latitude) * rad / 2) ** 2 + Math.cos(item.latitude * rad) * Math.cos(input.latitude * rad) * Math.sin((item.longitude - input.longitude) * rad / 2) ** 2;
                distanceKm = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
            }
            rows.push({ ...item, at: value.at, distanceKm });
        }
        rows.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
        return { rows: rows.slice(offset, offset + limit), next: offset + limit < rows.length ? String(offset + limit) : null, total: rows.length };
    }
    async function detail(id) {
        const value = await read(path.join(scope(id), 'publication.json')); if (!value?.entry.listed) throw error(404, 'This public listing is unavailable.');
        return { entry: value.entry, route: value.route, anchor: value.anchor, ...(value.bootstrap ? { bootstrap: value.bootstrap } : {}), at: value.at };
    }
    /** Each request has an unguessable reply capability; retries retain the original ciphertext and identifier. */ // NEW
    async function submit(id, record) {
        const listing = await read(path.join(scope(id), 'publication.json')), p = record?.payload; // CHANGE: unlisting a community hides discovery without closing existing participant delivery.
        if (!listing || listing.entry.type !== 'community' && !listing.entry.listed) throw error(404, 'This public listing is unavailable.'); // NEW
        if (Buffer.byteLength(canonical(record)) > 512 * 1024) throw error(413, 'Mobile request exceeds its delivery limit.'); // NEW
        if (p?.kind !== 'mobile-community-request' || p.scopeId !== id || !p.id || !p.replyEndpoint?.payload || p.deviceId !== p.replyEndpoint.payload.deviceId || !verifyRecord(p.replyEndpoint, p.replyEndpoint.payload.publicKey) || !verifyRecord(record, p.replyEndpoint.payload.publicKey) || !p.envelope) throw error(403, 'Invalid mobile request.');
        identifier(p.id); const file = path.join(scope(id), 'requests', digest(p.id) + '.json'), previous = await read(file);
        if (previous) { if (canonical(previous.record) !== canonical(record)) throw error(409, 'The operation identifier was reused.'); return { requestId: p.id, reply: previous.reply }; }
        const names = await fs.readdir(path.dirname(file)).catch(failure => { if (failure.code === 'ENOENT') return []; throw failure; });
        if (names.length >= maxRequests) throw error(429, 'This community has too much pending mobile work. Retry later.');
        let devicePending = 0; for (const name of names) { const item = await read(path.join(path.dirname(file), name)); if (item?.record.payload.deviceId === p.deviceId && !item.response) devicePending++; } // NEW
        if (devicePending >= 16) throw error(429, 'Let this phone’s pending requests finish before adding more.'); // NEW
        const reply = crypto.randomBytes(32).toString('base64url');
        await save(file, { record, reply, at: now(), routeDevice: listing.route.payload.deviceId, response: null }); return { requestId: p.id, reply };
    }
    async function pending(id, capability) {
        await owner(id, capability); const directory = path.join(scope(id), 'requests'), names = await fs.readdir(directory).catch(failure => { if (failure.code === 'ENOENT') return []; throw failure; }), rows = [];
        let bytes = 0; for (const name of names.slice(0, maxRequests)) { if (!/^[A-Za-z0-9_.:-]+\.json$/.test(name)) continue; const value = await read(path.join(directory, name)); if (!value?.response) { const size = Buffer.byteLength(canonical(value.record)); if (rows.length >= 32 || bytes + size > 8 * 1024 * 1024) break; rows.push(value.record); bytes += size; } } // CHANGE: owner polls remain bounded independently of accumulated work.
        return { rows };
    }
    async function respond(id, capability, requestId, response) {
        const source = await owner(id, capability), file = path.join(scope(id), 'requests', digest(identifier(requestId)) + '.json'), value = await read(file);
        if (!value) throw error(404, 'Unknown mobile request.');
        if (!response?.payload || !verifyRecord(response, source.route.payload.publicKey)) throw error(403, 'A current coordinator signature is required.');
        if (value.response && canonical(value.response) !== canonical(response)) throw error(409, 'The original response must be retained.');
        await save(file, { ...value, response }); return { ok: true };
    }
    async function result(id, requestId, capability) {
        const value = await read(path.join(scope(id), 'requests', digest(identifier(requestId)) + '.json'));
        if (!value || typeof capability !== 'string' || capability !== value.reply) throw error(403, 'Reply authorization required.');
        return { response: value.response };
    }
    /** Only ciphertext is accepted here. The signed participant message contains the decryption key and address. */ // NEW
    async function putBlob(id, hash, value, capability) {
        await owner(id, capability); address(hash); const text = canonical(value); // CHANGE: only an authorized coordinator can allocate encrypted photo storage.
        if (Buffer.byteLength(text) > maxBlobBytes || digest(text) !== hash || typeof value.data !== 'string' || typeof value.iv !== 'string') throw error(400, 'Invalid encrypted photo.');
        const file = path.join(scope(id), 'blobs', hash + '.json'); if (await read(file)) return { hash };
        const listing = await read(path.join(scope(id), 'publication.json'));
        if (listing.bytes + Buffer.byteLength(text) > scopeBytes) throw error(429, 'This community photo store is full.');
        await save(file, value); await save(path.join(scope(id), 'publication.json'), { ...listing, bytes: listing.bytes + Buffer.byteLength(text) }); return { hash };
    }
    async function blob(id, hash) { const value = await read(path.join(scope(id), 'blobs', address(hash) + '.json')); if (!value) throw error(404, 'Photo is still arriving.'); return value; }
    async function acknowledge(id, requestId, capability) { // NEW: deletion is idempotent after a lost network response, but never discards unanswered work.
        if (typeof capability !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(capability)) throw error(403, 'Reply authorization required.');
        const file = path.join(scope(id), 'requests', digest(identifier(requestId)) + '.json'), value = await read(file);
        if (!value) return { ok: true };
        if (value.reply !== capability) throw error(403, 'Reply authorization required.');
        if (!value.response) throw error(409, 'The coordinator has not answered this request.');
        await fs.unlink(file); return { ok: true };
    } // NEW
    return { search, detail, publish: input => run(() => publication(input)), submit: (id, record) => run(() => submit(id, record)), pending, acknowledge: (...args) => run(() => acknowledge(...args)), respond: (...args) => run(() => respond(...args)), result, putBlob: (...args) => run(() => putBlob(...args)), blob, drain: () => queue }; // CHANGE
} // NEW
