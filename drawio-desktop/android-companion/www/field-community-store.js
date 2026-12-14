/** Keep mutable drafts and durable operations independent of disposable message pages. */ // NEW
const identity = globalThis.TrellisIdentityProtocol;
const sections = ['drafts', 'requests', 'communities'];
const pageLimit = 12, pageBytes = 2 * 1024 * 1024;
const objectLimit = 64 * 1024 * 1024; // NEW

/** Protect offline drafts and submissions from eviction. Only downloaded or completed objects are replaceable. */ // NEW
export function compactPhotos(data, assets = []) {
    if (!data.photoCache && !assets.length) return;
    const cache = data.photoCache ||= {}, pinned = new Set();
    for (const [key, draft] of Object.entries(data.drafts)) if (key.startsWith('photos:') && Array.isArray(draft)) {
        for (const photo of draft) { pinned.add(photo.dataUrl.hash); pinned.add(photo.thumbnail.hash); }
    }
    for (const job of Object.values(data.requests)) {
        if (job.body || job.failedEnvelope) for (const hash of job.photoHashes || []) pinned.add(hash);
    }
    const now = Date.now();
    for (const { hash, value, staging } of assets) {
        cache[hash] = { size: JSON.stringify(value).length, at: now, holdUntil: staging ? now + 60000 : 0 };
        pinned.add(hash);
    }
    let size = Object.values(cache).reduce((bytes, record) => bytes + record.size, 0);
    for (const [hash, record] of Object.entries(cache).sort((a, b) => a[1].at - b[1].at)) {
        if (size <= objectLimit) break;
        if (pinned.has(hash) || record.holdUntil > now) continue;
        size -= record.size; delete cache[hash];
    }
    if (size > objectLimit) throw Error('Photo storage is full. Finish queued messages or remove unsent photos.');
}

/** Discard only replaceable reads. An outstanding receipt is still needed for its acknowledgment. */ // NEW
export function compactLibrary(library) {
    for (const community of Object.values(library.communities)) delete community.conversations;
    let bytes = 0, pages = 0, completed = 0;
    const jobs = Object.values(library.requests).sort((a, b) => b.at - a.at);
    const deleted = new Set(); // NEW: remove superseded ciphertext and grants when a deletion arrives.
    for (const [id, community] of Object.entries(library.communities)) { // NEW: include tombstones learned through synchronized inbox previews.
        for (const preview of Object.values(community.previews || {})) if (preview.deleted) deleted.add(JSON.stringify([id, preview.id]));
    }
    for (const job of jobs) {
        if (job.action === 'delete' && job.delivery === 'accepted') deleted.add(JSON.stringify([job.listing?.entry.communityId, job.messageId])); // NEW
        if (job.operation !== 'conversation') continue;
        for (const message of job.result?.messages || []) if (message.deleted) deleted.add(JSON.stringify([job.listing?.entry.communityId, message.id]));
    }
    for (const [id, community] of Object.entries(library.communities)) { // NEW: late inboxes cannot disclose previously deleted content.
        for (const preview of Object.values(community.previews || {})) if (deleted.has(JSON.stringify([id, preview.id]))) {
            delete preview.text; preview.deleted = true;
        }
    }
    for (const job of jobs) {
        if (!['complete', 'failed'].includes(job.status)) continue;
        if (job.operation === 'conversation' && job.result) {
            if (job.result.head) delete job.result.head.envelope;
            for (const message of job.result.messages || []) {
                if (!deleted.has(JSON.stringify([job.listing?.entry.communityId, message.id]))) continue;
                message.deleted = true;
                delete message.envelope; delete message.grant;
            }
            const size = new TextEncoder().encode(JSON.stringify(job.result)).length;
            if (pages >= pageLimit || pages && bytes + size > pageBytes) {
                delete job.result;
                job.evicted = true;
            } else { pages++; bytes += size; }
        }
        if (job.acknowledged && ++completed > 64) delete library.requests[job.id];
    }
}

/** The v2 single-record library is migrated only by a successful atomic IndexedDB commit. */ // NEW
export function communityStorage(db, nativeCall, session) {
    const id = session.account.identityId, root = 'community:' + id;
    const part = (field, key) => root + ':' + field + ':' + key;
    const aad = key => key === root ? 'mobile-cache:' + id : 'mobile-cache-part:' + key;
    const cipherKey = session.credentials.vaultKey;
    let indexed = false;
    async function unpack(saved, key) {
        if (!saved) throw Error('The community library is incomplete.');
        const record = JSON.parse((await nativeCall('unprotectPending', saved)).text);
        if (record.version !== 2 || record.identityId !== id) throw Error('This community library belongs to another identity or app version.');
        return identity.open(record.envelope, cipherKey, aad(key));
    }
    async function pack(value, key) {
        const envelope = await identity.seal(value, cipherKey, aad(key));
        return nativeCall('protectPending', { text: JSON.stringify({ version: 2, identityId: id, envelope }) });
    }
    async function load() {
        const saved = await db.get(root);
        if (!saved) return { version: 1, communities: {}, requests: {}, drafts: {}, read: {}, muted: {} };
        const data = await unpack(saved, root);
        if (data.version === 2) {
            for (const field of sections) {
                const pairs = await Promise.all(data[field].map(async key => {
                    const name = part(field, key);
                    return [key, await unpack(await db.get(name), name)];
                }));
                data[field] = Object.fromEntries(pairs);
            }
            data.version = 1;
            indexed = true;
        }
        if (data.version !== 1) throw Error('Upgrade Trellis to open this community library.');
        // Force one write of sanitized entries on the next commit if an earlier cache still had obsolete content. // NEW
        const before = JSON.stringify(data.requests);
        compactLibrary(data);
        if (before !== JSON.stringify(data.requests)) indexed = false;
        return data;
    }
    async function commit(previous, next, check, assets = []) { // CHANGE
        compactLibrary(next);
        compactPhotos(next, assets); // NEW
        const photoKey = hash => 'message-photo:' + id + ':' + hash; // NEW
        if (!db.commitCommunity) { // Small in-memory adapters retain the existing atomic single-record contract. // NEW
            const saved = await pack(next, root);
            for (const asset of assets) { check(); await db.put(photoKey(asset.hash), asset.value); } // NEW
            check(); await db.put(root, saved); return;
        }
        const index = { ...next, version: 2 }, entries = [], removed = [];
        for (const asset of assets) entries.push([photoKey(asset.hash), asset.value]); // NEW
        for (const hash of Object.keys(previous.photoCache || {})) if (!next.photoCache[hash]) removed.push(photoKey(hash)); // NEW
        for (const field of sections) {
            index[field] = Object.keys(next[field]);
            for (const key of index[field]) {
                if (indexed && JSON.stringify(previous[field][key]) === JSON.stringify(next[field][key])) continue;
                const name = part(field, key);
                entries.push([name, await pack(next[field][key], name)]);
            }
            for (const key of Object.keys(previous[field])) if (!Object.hasOwn(next[field], key)) removed.push(part(field, key));
        }
        entries.push([root, await pack(index, root)]);
        check();
        await db.commitCommunity(entries, removed);
        indexed = true;
    }
    return { load, commit };
}
