/** Content-addressed point index for encrypted history. Its root is accepted by the existing garden owner. */ // NEW
import path from 'node:path'; // NEW
import { canonical, digest } from './trellis-share-protocol.js'; // NEW
import { readBounded, LIMITS } from './trellis-input-policy.js'; // NEW

const BUCKET_SIZE = 32, MAX_DEPTH = 64, MAX_NODE_BYTES = 16384; // NEW
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value); // NEW
const compare = (left, right) => left < right ? -1 : left > right ? 1 : 0; // NEW
const requireThat = (condition, message = 'Invalid encrypted Exchange archive index.') => { if (!condition) throw new Error(message); }; // NEW
function keyRoute(key) { // NEW
    requireThat(typeof key === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(key) && !['__proto__', 'constructor', 'prototype'].includes(key)); // NEW
    return digest(key); // NEW
} // NEW
function rootHash(value) { requireThat(value === null || hash(value)); return value; } // NEW

/** Each visited bucket proves all of its keys belong to this path, including a proof of absence. */ // NEW
function validateNode(node, depth, prefix) { // NEW
    requireThat(node?.version === 1 && ['bucket', 'branch'].includes(node.kind)); // NEW
    if (node.kind === 'bucket') { // NEW
        requireThat(Object.keys(node).every(name => ['version', 'kind', 'entries'].includes(name)) && Array.isArray(node.entries) && node.entries.length > 0 && node.entries.length <= BUCKET_SIZE); // NEW
        let previous = ''; // NEW
        for (const entry of node.entries) { requireThat(Array.isArray(entry) && entry.length === 2 && hash(entry[1]) && keyRoute(entry[0]).startsWith(prefix) && compare(previous, entry[0]) < 0); previous = entry[0]; } // NEW
    } else { // NEW
        requireThat(Object.keys(node).every(name => ['version', 'kind', 'depth', 'children'].includes(name)) && node.depth === depth && depth < MAX_DEPTH && Array.isArray(node.children) && node.children.length > 0 && node.children.length <= 16); // NEW
        let previous = ''; // NEW
        for (const entry of node.children) { requireThat(Array.isArray(entry) && entry.length === 2 && typeof entry[0] === 'string' && /^[a-f0-9]$/.test(entry[0]) && hash(entry[1]) && compare(previous, entry[0]) < 0); previous = entry[0]; } // NEW
    } // NEW
} // NEW

/** A proof visits at most one node per SHA-256 nibble; no archive listing or replay is involved. */ // NEW
export function verifyExchangeArchiveProof(root, key, proof) { // NEW
    let expected = rootHash(root), depth = 0; const route = keyRoute(key); // NEW
    requireThat(Array.isArray(proof) && proof.length <= MAX_DEPTH + 1); // NEW
    if (expected === null) { requireThat(proof.length === 0); return null; } // NEW
    for (let index = 0; index < proof.length; index++) { // NEW
        const node = proof[index]; requireThat(digest(canonical(node)) === expected); validateNode(node, depth, route.slice(0, depth)); // NEW
        if (node.kind === 'bucket') { requireThat(index === proof.length - 1); return node.entries.find(entry => entry[0] === key)?.[1] || null; } // NEW
        expected = node.children.find(entry => entry[0] === route[depth])?.[1] || null; depth++; // NEW
        if (expected === null) { requireThat(index === proof.length - 1); return null; } // NEW
    } // NEW
    throw new Error('Encrypted Exchange archive proof is incomplete.'); // NEW
} // NEW

/** Deterministically update one proven key. New immutable nodes are written before their root is accepted. */ // NEW
export function changeExchangeArchiveProof(root, key, value, proof) { // NEW
    requireThat(value === null || hash(value)); const previous = verifyExchangeArchiveProof(root, key, proof), nodes = new Map(), route = keyRoute(key); // NEW
    if (previous === value) return { root, previous, nodes: [] }; // NEW
    const remember = node => { const address = digest(canonical(node)); nodes.set(address, node); return address; }; // NEW
    function bucket(entries, depth) { // NEW
        if (!entries.length) return null; // NEW
        if (entries.length <= BUCKET_SIZE) return remember({ version: 1, kind: 'bucket', entries }); // NEW
        requireThat(depth < MAX_DEPTH, 'Exchange archive key hashes cannot be distinguished.'); // NEW
        const groups = new Map(); for (const entry of entries) { const nibble = keyRoute(entry[0])[depth], group = groups.get(nibble) || []; group.push(entry); groups.set(nibble, group); } // NEW
        return remember({ version: 1, kind: 'branch', depth, children: [...groups].sort(([left], [right]) => compare(left, right)).map(([nibble, entries]) => [nibble, bucket(entries, depth + 1)]) }); // NEW
    } // NEW
    function update(index, depth) { // NEW
        const node = proof[index]; // NEW
        if (!node || node.kind === 'bucket') { // NEW
            const entries = (node?.entries || []).filter(entry => entry[0] !== key).map(entry => [...entry]); if (value !== null) entries.push([key, value]); entries.sort(([left], [right]) => compare(left, right)); // NEW
            return bucket(entries, depth); // NEW
        } // NEW
        const children = node.children.map(entry => [...entry]), nibble = route[depth], position = children.findIndex(entry => entry[0] === nibble); // NEW
        const next = position < 0 ? value === null ? null : bucket([[key, value]], depth + 1) : update(index + 1, depth + 1); // NEW
        if (position < 0 && next) children.push([nibble, next]); else if (position >= 0) { if (next) children[position][1] = next; else children.splice(position, 1); } // NEW
        if (!children.length) return null; children.sort(([left], [right]) => compare(left, right)); // NEW
        return remember({ version: 1, kind: 'branch', depth, children }); // NEW
    } // NEW
    return { root: update(0, 0), previous, nodes: [...nodes].map(([address, node]) => ({ address, node })) }; // NEW
} // NEW

/** Read only the bounded path selected by the accepted root; callers supply immutable node storage. */ // NEW
export async function readExchangeArchiveIndex(root, key, loadNode) { // NEW
    let address = rootHash(root), depth = 0; const route = keyRoute(key), proof = []; // NEW
    while (address) { // NEW
        requireThat(depth <= MAX_DEPTH); const node = await loadNode(address); requireThat(digest(canonical(node)) === address); validateNode(node, depth, route.slice(0, depth)); proof.push(node); // NEW
        if (node.kind === 'bucket') break; address = node.children.find(entry => entry[0] === route[depth])?.[1] || null; depth++; // NEW
    } // NEW
    return { value: verifyExchangeArchiveProof(root, key, proof), proof }; // NEW
} // NEW

/** Authenticated, route-ordered page. Skip earlier subtrees and read one lookahead entry. */ // NEW
export async function readExchangeArchivePage(root, { after = null, limit = 30 } = {}, loadNode) { // NEW
    rootHash(root); requireThat(Number.isInteger(limit) && limit > 0 && limit <= 100); // NEW
    if (after !== null) keyRoute(after); // NEW
    const route = after === null ? null : keyRoute(after), entries = [], nodes = new Map(); // NEW
    async function visit(address, depth, prefix) { // NEW
        if (!address || entries.length > limit || route !== null && prefix < route.slice(0, prefix.length)) return; // NEW
        requireThat(depth <= MAX_DEPTH); const node = await loadNode(address); // NEW
        requireThat(digest(canonical(node)) === address); validateNode(node, depth, prefix); nodes.set(address, node); // NEW
        if (node.kind === 'bucket') { // NEW
            for (const entry of [...node.entries].sort((a, b) => compare(keyRoute(a[0]), keyRoute(b[0])) || compare(a[0], b[0]))) { // NEW
                if (route !== null && (keyRoute(entry[0]) < route || keyRoute(entry[0]) === route && entry[0] <= after)) continue; // NEW
                entries.push(entry); if (entries.length > limit) break; // NEW
            } // NEW
        } else for (const [nibble, child] of node.children) { await visit(child, depth + 1, prefix + nibble); if (entries.length > limit) break; } // NEW
    } // NEW
    await visit(root, 0, ''); const more = entries.length > limit; // NEW
    return { entries: entries.slice(0, limit), next: more ? entries[limit - 1][0] : null, nodes: [...nodes.values()] }; // NEW
} // NEW

/** Storage has no mutable head or transaction queue: the source garden's accepted root selects every read. */ // NEW
export function createExchangeArchive({ directory, writeImmutable }) { // NEW
    const location = (kind, address) => { requireThat(hash(address)); return path.join(directory, kind, address + '.json'); }; // NEW
    async function load(kind, address, maximum) { // NEW
        let raw; // NEW
        try { raw = await readBounded(location(kind, address), maximum); } // NEW
        catch (error) { if (error.code === 'ENOENT') throw Object.assign(new Error('Encrypted Exchange archive files are still arriving or unavailable.'), { code: 'EXCHANGE_ARCHIVE_PENDING' }); throw error; } // NEW
        const value = JSON.parse(raw); requireThat(canonical(value) === raw && digest(raw) === address, 'Encrypted Exchange archive content failed verification.'); return value; // NEW
    } // NEW
    async function store(kind, value) { // NEW
        const text = canonical(value), address = digest(text); await writeImmutable(location(kind, address), text, { canonicalText: true }); return address; // NEW
    } // NEW
    const lookup = (root, key) => readExchangeArchiveIndex(root, key, address => load('index', address, MAX_NODE_BYTES)); // NEW
    async function prepare(root, key, value) { // NEW
        const { proof } = await lookup(root, key), change = changeExchangeArchiveProof(root, key, value, proof); // NEW
        for (const { address, node } of change.nodes) requireThat(await store('index', node) === address); // NEW
        return { beforeRoot: root, afterRoot: change.root, proof }; // NEW
    } // NEW
    async function storeHead(head) { // NEW
        requireThat(head?.envelope?.payload?.kind === 'private-community-message' && head.envelope.payload.body?.data && !Object.hasOwn(head, 'archiveChange'), 'Archive only the encrypted accepted head.'); // NEW
        requireThat(Buffer.byteLength(canonical(head)) <= LIMITS.record, 'Encrypted Exchange head exceeds its archive limit.'); return store('heads', head); // NEW
    } // NEW
    async function storePage(page) { // NEW
        requireThat(page?.version === 1 && page.kind === 'encrypted-exchange-history' && hash(page.stream) && Number.isSafeInteger(page.first) && page.first > 0 && Number.isSafeInteger(page.count) && page.count > 0 && page.count <= 30 && (page.previous === null || hash(page.previous)) && page.envelope?.payload?.kind === 'private-community-message' && page.envelope.payload.body?.data && (page.vaultKeyId === undefined || hash(page.vaultKeyId)) && Object.keys(page).every(name => ['version', 'kind', 'stream', 'first', 'count', 'previous', 'envelope', 'vaultKeyId'].includes(name)), 'Archive only an encrypted bounded history page.'); // CHANGE
        requireThat(Buffer.byteLength(canonical(page)) <= LIMITS.record, 'Encrypted Exchange history page exceeds its archive limit.'); return store('pages', page); // NEW
    } // NEW
    async function storeKeyNode(node) { // CHANGE: encrypted persistent key nodes share immutable archive publication and verified reads.
        requireThat(node?.version === 1 && Object.keys(node).length === 2 && typeof node.body?.iv === 'string' && typeof node.body?.data === 'string' && Buffer.byteLength(canonical(node)) <= MAX_NODE_BYTES); return store('keys', node); // CHANGE
    } // CHANGE
    return { assertRoot: address => address ? load('index', address, MAX_NODE_BYTES).then(() => undefined) : Promise.resolve(), lookup, prepare, storeHead, storePage, storeKeyNode, readKeyNode: address => load('keys', address, MAX_NODE_BYTES), readHead: address => load('heads', address, LIMITS.record), readPage: address => load('pages', address, LIMITS.record) }; // CHANGE
} // NEW
