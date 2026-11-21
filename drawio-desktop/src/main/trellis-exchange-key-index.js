/** Persistent encrypted radix index. New paths get fresh keys; an old root cannot unlock future generations. */ // CHANGE
import crypto from 'node:crypto'; // CHANGE
import { canonical, digest } from './trellis-share-protocol.js'; // CHANGE
import '../../drawio/src/main/webapp/js/trellis-identity-protocol.js'; // CHANGE
const protocol = globalThis.TrellisIdentityProtocol, hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value); // CHANGE
const requireThat = condition => { if (!condition) throw new Error('Invalid encrypted Exchange key index.'); }; // CHANGE
function pointer(value) { // CHANGE
    requireThat(value && Object.keys(value).length === 2 && hash(value.address) && typeof value.key === 'string' && Buffer.from(value.key, 'base64').length === 32 && Buffer.from(value.key, 'base64').toString('base64') === value.key); return value; // CHANGE
} // CHANGE
/** Every operation visits one SHA-256 route, never lists history and never retains decrypted nodes. */ // CHANGE
export function createExchangeKeyIndex({ archive, shareId }) { // CHANGE
    const context = 'exchange-key-index-' + shareId; // CHANGE
    async function read(reference, depth, prefix) { // CHANGE
        pointer(reference); const key = Buffer.from(reference.key, 'base64'); let node; // CHANGE
        try { node = await protocol.open((await archive.readKeyNode(reference.address)).body, key, context); } finally { key.fill(0); } // CHANGE
        requireThat(node?.kind === 'key' || node?.kind === 'branch'); // CHANGE
        if (node.kind === 'key') requireThat(Object.keys(node).length === 3 && hash(node.id) && node.id.startsWith(prefix) && typeof node.key === 'string' && digest(Buffer.from(node.key, 'base64')) === node.id); // CHANGE
        else { // CHANGE
            requireThat(Object.keys(node).length === 3 && node.depth === depth && depth < 64 && Array.isArray(node.children) && node.children.length > 0 && node.children.length <= 16); // CHANGE
            let previous = ''; for (const row of node.children) { requireThat(Array.isArray(row) && row.length === 2 && /^[a-f0-9]$/.test(row[0]) && row[0] > previous); pointer(row[1]); previous = row[0]; } // CHANGE
        } // CHANGE
        return node; // CHANGE
    } // CHANGE
    async function write(node) { // CHANGE
        const key = crypto.randomBytes(32); // CHANGE
        try { const body = await protocol.seal(node, key, context), address = await archive.storeKeyNode({ version: 1, body }); return { address, key: key.toString('base64') }; } finally { key.fill(0); } // CHANGE
    } // CHANGE
    async function lookup(root, id) { // CHANGE
        requireThat(hash(id)); let reference = root; // CHANGE
        for (let depth = 0; reference && depth <= 64; depth++) { const node = await read(reference, depth, id.slice(0, depth)); if (node.kind === 'key') return node.id === id ? node.key : null; reference = node.children.find(row => row[0] === id[depth])?.[1]; } // CHANGE
        return null; // CHANGE
    } // CHANGE
    async function insert(root, id, key) { // CHANGE
        requireThat(hash(id) && digest(Buffer.from(key, 'base64')) === id); // CHANGE
        async function update(reference, depth) { // CHANGE
            requireThat(depth <= 64); if (!reference) return write({ kind: 'key', id, key }); // CHANGE
            const node = await read(reference, depth, id.slice(0, depth)); // CHANGE
            if (node.kind === 'key') { // CHANGE
                if (node.id === id) { requireThat(node.key === key); return reference; } // CHANGE
                requireThat(depth < 64); const selected = id[depth], prior = node.id[depth]; // CHANGE
                const children = selected === prior ? [[selected, await update(reference, depth + 1)]] : [[prior, reference], [selected, await write({ kind: 'key', id, key })]].sort(([a], [b]) => a.localeCompare(b)); // CHANGE
                return write({ kind: 'branch', depth, children }); // CHANGE
            } // CHANGE
            const children = node.children.map(row => [...row]), found = children.find(row => row[0] === id[depth]), next = await update(found?.[1], depth + 1); // CHANGE
            if (found) { if (canonical(found[1]) === canonical(next)) return reference; found[1] = next; } else children.push([id[depth], next]); // CHANGE
            children.sort(([a], [b]) => a.localeCompare(b)); return write({ kind: 'branch', depth, children }); // CHANGE
        } // CHANGE
        return update(root, 0); // CHANGE
    } // CHANGE
    return { lookup, insert, assertRoot: root => root ? read(root, 0, '') : null }; // CHANGE
} // CHANGE
