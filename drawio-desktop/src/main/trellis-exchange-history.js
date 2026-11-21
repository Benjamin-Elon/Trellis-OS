/** Immutable encrypted thread/inbox pages. Only an accepted encrypted head supplies the current pointer. */ // NEW
import { canonical, safeId } from './trellis-share-protocol.js'; // NEW
import { validateJson, textLimit, LIMITS } from './trellis-input-policy.js'; // CHANGE

const PAGE_SIZE = 30; // NEW
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value); // NEW
const requireThat = (condition, message = 'Invalid encrypted Exchange history.') => { if (!condition) throw new Error(message); }; // NEW
const channel = stream => 'exchange-history-' + stream; // NEW
function validatePointer(pointer) { // NEW
    requireThat(pointer?.version === 1 && hash(pointer.stream) && Number.isSafeInteger(pointer.count) && pointer.count >= 0 && (pointer.count === 0 ? pointer.head === null : hash(pointer.head)) && Object.keys(pointer).every(name => ['version', 'stream', 'head', 'count'].includes(name))); // NEW
} // NEW
function validatePage(page, stream, expectedLast) { // NEW
    requireThat(page?.version === 1 && page.kind === 'encrypted-exchange-history' && page.stream === stream && Number.isSafeInteger(page.first) && page.first > 0 && Number.isSafeInteger(page.count) && page.count > 0 && page.count <= PAGE_SIZE && page.first + page.count - 1 === expectedLast && (page.previous === null ? page.first === 1 : hash(page.previous) && page.first > 1)); // NEW
} // NEW
function validateContents(contents, page) { // NEW
    requireThat(contents?.version === 1 && contents.stream === page.stream && contents.first === page.first && contents.previous === page.previous && Array.isArray(contents.entries) && contents.entries.length === page.count); // NEW
    contents.entries.forEach((entry, index) => { requireThat(entry && typeof entry === 'object' && !Array.isArray(entry) && entry.sequence === page.first + index); safeId(entry.id); }); // NEW
} // NEW

/** Encryption, signatures, and current authorization come from the existing trusted transport/coordinator. */ // NEW
export function createExchangeHistory({ archive, seal, open, sign, verify, authorize }) { // NEW
    async function entitled(scope) { requireThat(await authorize(scope) === true, 'Current private Exchange history access is required.'); } // NEW
    async function contents(page, address) { const result = await open(page.envelope, channel(page.stream), { page, address }); validateContents(result, page); return result; } // CHANGE
    async function append(pointer, entries) { // NEW
        validatePointer(pointer); requireThat(Array.isArray(entries) && entries.length > 0 && entries.length <= 100, 'Append from one to one hundred history entries.'); // NEW
        validateJson(entries); textLimit(canonical(entries), LIMITS.record); const incoming = structuredClone(entries); // CHANGE
        for (const entry of incoming) { requireThat(entry && typeof entry === 'object' && !Array.isArray(entry) && !Object.hasOwn(entry, 'sequence')); safeId(entry.id); } // NEW
        let count = pointer.count, previous = pointer.head, buffer = []; // NEW
        if (previous) { // NEW: replacing only the newest partial page retains every previously accepted snapshot.
            const page = await archive.readPage(previous); validatePage(page, pointer.stream, pointer.count); // NEW
            if (page.count < PAGE_SIZE) { buffer = (await contents(page, previous)).entries; previous = page.previous; } // CHANGE
        } // NEW
        let head = pointer.head; // NEW
        while (incoming.length) { // NEW
            const chunk = incoming.splice(0, PAGE_SIZE - buffer.length); // NEW
            for (const entry of chunk) { requireThat(Number.isSafeInteger(count + 1), 'Exchange history sequence limit reached.'); buffer.push({ ...entry, sequence: ++count }); } // NEW
            const first = count - buffer.length + 1, value = { version: 1, stream: pointer.stream, first, previous, entries: buffer }; // NEW
            const sealed = await seal(value, channel(pointer.stream)), envelope = sealed.envelope || sealed; // CHANGE
            head = await archive.storePage({ version: 1, kind: 'encrypted-exchange-history', stream: pointer.stream, first, count: buffer.length, previous, envelope, ...(sealed.vaultKeyId ? { vaultKeyId: sealed.vaultKeyId } : {}) }); // NEW
            previous = head; buffer = []; // NEW
        } // NEW
        return { version: 1, stream: pointer.stream, head, count }; // NEW: the caller accepts this pointer with the ordinary garden record transaction.
    } // NEW
    async function encode(payload) { // NEW
        const text = Buffer.from(canonical(await sign(payload))).toString('base64url'); requireThat(text.length <= 1000, 'Exchange cursor exceeds its size limit.'); return text; // NEW
    } // NEW
    async function decode(token, scope, kind) { // NEW
        const invalid = message => Object.assign(new Error(message), { code: 'EXCHANGE_INVALID_CURSOR' }); // NEW
        if (!(typeof token === 'string' && token.length > 0 && token.length <= 1000 && /^[A-Za-z0-9_-]+$/.test(token))) throw invalid('Invalid Exchange cursor.'); // CHANGE
        let record; try { record = JSON.parse(Buffer.from(token, 'base64url').toString('utf8')); validateJson(record); } catch (_) { throw invalid('Invalid Exchange cursor.'); } // CHANGE: malformed caller tokens cannot block later signed deliveries; storage and decryption failures keep their separate retryable errors.
        const p = record?.payload; if (!(await verify(record) === true && p?.version === 1 && p.kind === kind && p.stream === scope.stream && p.identityId === scope.identityId && p.epoch === scope.epoch)) throw invalid('This Exchange cursor belongs to another identity, stream, or coordinator epoch.'); // CHANGE
        return p; // NEW
    } // NEW
    async function read(pointer, { identityId, epoch, after, limit = PAGE_SIZE } = {}) { // NEW
        validatePointer(pointer); safeId(identityId); safeId(epoch); requireThat(Number.isInteger(limit) && limit >= 1 && limit <= 100, 'Choose an Exchange history page size from one to one hundred.'); // NEW
        const scope = { identityId, epoch, stream: pointer.stream }; await entitled(scope); // NEW
        let cursor = after ? await decode(after, scope, 'exchange-history-cursor') : { page: pointer.head, offset: null, expectedLast: pointer.count, total: pointer.count }; // NEW
        requireThat(hash(cursor.page) || pointer.count === 0 && cursor.page === null); // NEW
        requireThat(Number.isSafeInteger(cursor.total) && cursor.total >= 0 && cursor.total <= pointer.count && Number.isSafeInteger(cursor.expectedLast) && cursor.expectedLast >= 0 && cursor.expectedLast <= cursor.total && (cursor.offset === null || Number.isInteger(cursor.offset) && cursor.offset >= 0 && cursor.offset < PAGE_SIZE)); // NEW
        const entries = []; let visited = 0; // NEW
        while (cursor.page && entries.length < limit) { // NEW
            await entitled(scope); requireThat(++visited <= Math.ceil(limit / PAGE_SIZE) + 1, 'Exchange history page traversal exceeded its bound.'); // NEW
            const page = await archive.readPage(cursor.page); validatePage(page, pointer.stream, cursor.expectedLast); // NEW
            const value = await contents(page, cursor.page); await entitled(scope); // CHANGE
            let offset = cursor.offset === null ? value.entries.length - 1 : cursor.offset; requireThat(offset < value.entries.length); // NEW
            while (offset >= 0 && entries.length < limit) entries.push(structuredClone(value.entries[offset--])); // NEW
            cursor = offset >= 0 ? { ...cursor, offset } : { ...cursor, page: page.previous, offset: null, expectedLast: page.first - 1 }; // NEW
        } // NEW
        const next = cursor.page ? await encode({ version: 1, kind: 'exchange-history-cursor', ...scope, ...cursor }) : null; // NEW
        const through = entries.length ? await encode({ version: 1, kind: 'exchange-read-position', ...scope, sequence: entries[0].sequence }) : null; // NEW
        await entitled(scope); return { entries, next, through }; // NEW
    } // NEW
    /** Monotonic read progress is accepted elsewhere; renderer-authored identity/sequence values are never trusted. */ // NEW
    async function readPosition(pointer, { identityId, epoch, through }) { // NEW
        validatePointer(pointer); safeId(identityId); safeId(epoch); const scope = { identityId, epoch, stream: pointer.stream }; await entitled(scope); // NEW
        const result = await decode(through, scope, 'exchange-read-position'); requireThat(Number.isSafeInteger(result.sequence) && result.sequence > 0 && result.sequence <= pointer.count); // NEW
        await entitled(scope); return result.sequence; // NEW
    } // NEW
    return { append, read, readPosition }; // NEW
} // NEW
