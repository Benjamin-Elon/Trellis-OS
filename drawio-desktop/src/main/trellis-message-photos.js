/** The replicated community directory contains immutable ciphertext. No participant keys are stored here. */ // NEW
import path from 'node:path';
import fs from 'node:fs/promises';
import { canonical, digest } from './trellis-share-protocol.js';
import { writeImmutable } from './trellis-file-persistence.js';

function filename(directory, hash) {
    if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) throw Error('Invalid message photo address.');
    return path.join(directory, 'message-photos', hash + '.json');
}

function checked(hash, value, thumbnail) {
    const text = canonical(value);
    if (typeof value?.data !== 'string' || typeof value?.iv !== 'string' || digest(text) !== hash ||
        Buffer.byteLength(text) > (thumbnail ? 256 * 1024 : 4 * 1024 * 1024)) throw Error('Invalid encrypted photo.');
    return text;
}

export async function storePhoto(directory, hash, value, thumbnail) {
    await writeImmutable(filename(directory, hash), checked(hash, value, thumbnail), { canonicalText: true });
}

export async function readPhoto(directory, hash, thumbnail) {
    const file = await fs.open(filename(directory, hash), 'r');
    try {
        if ((await file.stat()).size > 4 * 1024 * 1024) throw Error('Invalid encrypted photo size.');
        const value = JSON.parse(await file.readFile('utf8'));
        checked(hash, value, thumbnail);
        return value;
    } finally { await file.close(); }
}
