import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { digest } from './trellis-share-protocol.js';
import { readJson } from './trellis-input-policy.js';
import { writeAtomic } from './trellis-file-persistence.js';
import { readPhoto, storePhoto } from './trellis-message-photos.js';

const quota = 64 * 1024 * 1024;
const list = directory => fs.readdir(directory).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
});

// Calls run under the same serial queue as the durable outbox. Only the protected
// local manifest contains the keys. Draft objects never enter a replica.
export function createMessageDrafts({ directory, protect, unprotect, wire, submitted }) {
    return async function draft(identityId, groupKey, conversationId, change, check) {
        const root = path.join(directory, 'drafts', digest(identityId));
        const folder = path.join(root, digest(conversationId));
        const file = path.join(folder, 'draft.json');
        const objects = path.join(folder, 'message-photos');
        const record = await readJson(file, 512 * 1024).catch(error => {
            if (error.code === 'ENOENT') return null;
            throw error;
        });
        let saved = record && JSON.parse(await unprotect(record.sealed));
        if (saved && (saved.identityId !== identityId || saved.groupKey !== groupKey || saved.conversationId !== conversationId))
            throw Error('The message draft belongs to a different conversation.');
        async function prune() {
            const keep = new Set(saved?.photos.flatMap(photo => [photo.dataUrl.hash, photo.thumbnail.hash]) || []);
            for (const entry of await list(objects)) {
                if (/^[a-f0-9]{64}\.json$/.test(entry) && !keep.has(entry.slice(0, -5)))
                    await fs.unlink(path.join(objects, entry));
            }
        }
        async function clear() {
            check();
            await fs.rm(file, { force: true });
            saved = null;
            await prune();
        }
        // Recover the crash window between outbox commit and draft removal.
        if (saved && await submitted(identityId, saved.revision)) await clear();
        if (change === 'sweep') return;
        if (change === undefined) {
            if (!saved) return null;
            const photos = [];
            for (const manifest of saved.photos) {
                const photo = {};
                for (const key of ['dataUrl', 'thumbnail']) {
                    const ref = manifest[key], thumbnail = key === 'thumbnail';
                    photo[key] = await wire.openPhoto(ref, await readPhoto(folder, ref.hash, thumbnail), thumbnail);
                }
                photos.push(photo);
            }
            check();
            return { revision: saved.revision, text: saved.text, photos };
        }
        if (change.expected !== (saved?.revision ?? null)) throw Error('This draft changed in another window. Reopen the conversation.');
        const { text, photos } = change;
        if (typeof text !== 'string' || Buffer.byteLength(text) > 32768) throw Error('Invalid draft text.');
        const prepared = photos === undefined ? null : await wire.photoAssets(photos, conversationId);
        const manifests = prepared?.manifests ?? saved?.photos ?? [];
        if (!text && !manifests.length) {
            await clear();
            return { revision: null };
        }
        const revision = randomUUID();
        const next = { identityId, groupKey, conversationId, revision, text, photos: manifests };
        const encoded = JSON.stringify({ sealed: await protect(JSON.stringify(next)) });
        let bytes = Buffer.byteLength(encoded) + (prepared?.assets || []).reduce((n, asset) => n + Buffer.byteLength(JSON.stringify(asset.value)), 0);
        for (const entry of await list(root)) {
            if (!/^[a-f0-9]{64}$/.test(entry)) continue;
            const other = path.join(root, entry);
            if (other !== folder) bytes += (await fs.stat(path.join(other, 'draft.json')).catch(error => {
                if (error.code === 'ENOENT') return null;
                throw error;
            }))?.size || 0;
            if (other === folder && prepared) continue;
            const blobs = path.join(other, 'message-photos');
            for (const name of await list(blobs)) bytes += (await fs.stat(path.join(blobs, name))).size;
        }
        if (bytes > quota) throw Error('Draft storage is full. Send or discard another draft first.');
        try {
            for (const [index, asset] of (prepared?.assets || []).entries()) {
                check();
                await storePhoto(folder, asset.hash, asset.value, index % 2 === 1);
            }
            await writeAtomic(file, encoded, { directoryMode: 0o700, beforeCommit: check });
            saved = next;
        } finally {
            if (prepared) await prune();
        }
        return { revision };
    };
}
