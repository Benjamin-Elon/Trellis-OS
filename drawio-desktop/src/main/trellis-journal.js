/** Journals use immutable content and proven indexes selected by existing project/community decisions. */ // NEW
import path from 'node:path'; // NEW
import { canonical, digest, safeId, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { readBounded, readJson } from './trellis-input-policy.js'; // NEW
import { createExchangeArchive, changeExchangeArchiveProof, verifyExchangeArchiveProof } from './trellis-exchange-archive.js'; // NEW
import { memberPrincipals, memberProjectGroup } from './trellis-member-messages.js'; // NEW
/** Native coordinators accept signed manager work even when no personal account is unlocked. */ // NEW
export const JOURNAL_REQUEST_BYTES = 512 * 1024; // CHANGE
/** Only validation owners before durable acceptance may attach this marker. */ // CHANGE
export const journalRejection = error => Object.assign(error, { journalRejectedBeforeAcceptance: true }); // CHANGE
export const isJournalRejection = error => error?.journalRejectedBeforeAcceptance === true; // CHANGE
export const journalUncertain = error => Object.assign(new Error('Journal acceptance could not be confirmed. The original operation remains pending.', { cause: error }), { code: 'JOURNAL_OUTCOME_UNCERTAIN' }); // CHANGE
export const JOURNAL_PENDING_CODES = new Set(['JOURNAL_OFFLINE', 'JOURNAL_PENDING', 'COORDINATOR_UNAVAILABLE', 'COORDINATOR_HANDOFF_PENDING', 'PEER_PENDING', 'EXCHANGE_ARCHIVE_PENDING', 'ENOENT', 'ABORT_ERR']); // NEW
export async function acceptJournalRequests({ directory, scope, state, managers, coordinator, available = () => true, commit, sign, write, options = {} }) { // CHANGE
    const archive = createJournalArchive({ directory, options, writeImmutable: async () => { throw journalError('Request inspection cannot write archive data.'); } }); // CHANGE
    let current = state; // NEW
    for (const person of managers) for (const device of person.devices) { // NEW
        if (!available()) return current; // NEW
        let request; // NEW
        try { request = await readJson(path.join(directory, 'requests', safeId(device.deviceId) + '.json'), JOURNAL_REQUEST_BYTES); } // NEW
        catch (error) { if (error.code === 'ENOENT') continue; if (['INPUT_LIMIT', 'INVALID_JSON'].includes(error.code) || error instanceof SyntaxError) continue; throw error; } // NEW
        if (request?.payload?.authorDeviceId !== device.deviceId || typeof request.payload.operationId !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(request.payload.operationId) || !verifyRecord(request, device.publicKey)) continue; // NEW
        const target = path.join(directory, 'receipts', device.deviceId + '.json'), requestHash = digest(canonical(request)); // NEW
        const prior = await readJson(target, 65536).catch(error => { if (['ENOENT', 'INPUT_LIMIT', 'INVALID_JSON', 'DEPTH_LIMIT'].includes(error.code) || error instanceof SyntaxError) return null; throw error; }); // NEW
        const priorMatches = prior?.payload?.requestHash === requestHash && verifyRecord(prior, coordinator.publicKey); // CHANGE
        let result; // NEW
        try { // NEW
            try { verifyJournalIntent(request, scope, managers, options); } catch (error) { throw journalRejection(error); } // CHANGE
            const known = await archive.operation(current.journalRoot, request.payload.operationId); // NEW
            if (known && known !== requestHash) throw journalRejection(journalError('Operation ID was reused with different content.')); // CHANGE
            if (known === requestHash && priorMatches && prior.payload.state === 'accepted') continue; // CHANGE
            if (!known && priorMatches && prior.payload.state === 'rejected') continue; // CHANGE
            if (known !== requestHash) { // CHANGE
                const accepted = await commit(request); current = accepted.state; // NEW
                if (await archive.operation(current.journalRoot, request.payload.operationId) !== requestHash) throw journalError('Waiting for journal acceptance.', 'JOURNAL_PENDING'); // NEW
            } // NEW
            result = { state: 'accepted' }; // NEW
        } catch (error) { // NEW
            if (!isJournalRejection(error)) throw error; // CHANGE: no signed rejection may represent storage failure or uncertain acceptance.
            result = { state: 'rejected', reason: error.message, code: error.code || 'JOURNAL_REJECTED' }; // NEW
        } // NEW
        if (!available()) return current; // NEW
        await write(target, await sign({ kind: 'journal-receipt', operationId: request.payload.operationId, requestHash, ...result })); // NEW
    } // NEW
    return current; // NEW
} // NEW

export const projectJournalScope = canvas => memberProjectGroup(canvas); // NEW
export const projectJournalManagers = (state, canvas) => memberPrincipals(state, canvas, 'project').filter(person => person.admin); // NEW
export const communityJournalManagers = state => memberPrincipals(state, null, 'community').filter(person => state.administrators.includes(person.id)); // NEW

export const JOURNAL_PAGE_SIZE = 20, JOURNAL_MAX_PHOTOS = 10; // NEW
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value); // NEW
export const journalError = (message, code = 'JOURNAL_REJECTED') => Object.assign(new Error(message), { code }); // NEW
const requireThat = (condition, message) => { if (!condition) throw journalError(message); }; // NEW
export const journalScopeKey = scope => { requireThat(['project', 'community'].includes(scope?.kind) && typeof scope.anchor === 'string' && scope.anchor, 'Invalid journal scope.'); safeId(scope.id); return digest(canonical(scope)); }; // NEW
const entryKey = id => 'entry-' + digest(safeId(id)); // NEW
const ordinalKey = n => 'ordinal-' + String(n).padStart(12, '0'); // NEW

/** Missing fields mean an empty legacy journal; unknown protocols cannot be edited or replayed. */ // NEW
export function validateJournalState(state) { // NEW
    if (state?.journalProtocol === undefined) return; // NEW
    requireThat(state.journalProtocol === 1 && [state.journalRoot, state.journalPublishedRoot].every(value => value === null || hash(value)) && Number.isSafeInteger(state.journalCount) && state.journalCount >= 0 && Number.isSafeInteger(state.journalPublishedCount) && state.journalPublishedCount >= 0, 'Unsupported or invalid journal state.'); // NEW
} // NEW
export const journalState = state => ({ journalProtocol: 1, journalRoot: state.journalRoot || null, journalPublishedRoot: state.journalPublishedRoot || null, journalCount: state.journalCount || 0, journalPublishedCount: state.journalPublishedCount || 0 }); // NEW

/** Validate display content before accepting it; HTML is sanitized again at every renderer insertion. */ // NEW
export function journalContent(value, { maxPhotos = JOURNAL_MAX_PHOTOS, maxBody = 32768 } = {}) { // CHANGE: domain namespaces share validation with explicit bounded content budgets.
    requireThat(value && typeof value === 'object' && Object.keys(value).every(key => ['title', 'body', 'photos'].includes(key)), 'Invalid journal content.'); // NEW
    const text = (value, maximum, label) => { requireThat(typeof value === 'string' && value.length <= maximum, 'Invalid ' + label + '.'); return value; }; // NEW
    const title = text(value.title, 120, 'post title'), body = text(value.body, maxBody, 'post text'); // CHANGE
    requireThat(Array.isArray(value.photos) && value.photos.length <= maxPhotos, maxPhotos === JOURNAL_MAX_PHOTOS ? 'Choose at most ten photos.' : 'Choose at most ' + maxPhotos + ' photos.'); // CHANGE: preserve existing journal wording and behaviour.
    const photos = value.photos.map(photo => { // NEW
        requireThat(photo && Object.keys(photo).every(key => ['asset', 'thumbnail', 'caption', 'alt', 'shape', 'editing'].includes(key)) && hash(photo.asset) && hash(photo.thumbnail), 'Invalid journal photo.'); // NEW
        const result = { asset: photo.asset, thumbnail: photo.thumbnail, caption: text(photo.caption || '', 500, 'photo caption'), alt: text(photo.alt || '', 500, 'image description') }; // NEW
        if (photo.shape !== undefined) { requireThat(['landscape', 'circle', 'rounded', 'square', 'hexagon'].includes(photo.shape), 'Invalid photo shape.'); result.shape = photo.shape; } // NEW
        if (photo.editing !== undefined) { const e = photo.editing; requireThat(e && hash(e.source) && [e.centerX, e.centerY, e.zoom].every(Number.isFinite) && e.centerX >= 0 && e.centerX <= 1 && e.centerY >= 0 && e.centerY <= 1 && e.zoom >= 1 && e.zoom <= 4, 'Invalid photo crop.'); result.editing = { source: e.source, centerX: e.centerX, centerY: e.centerY, zoom: e.zoom }; } // NEW
        return result; // NEW // NEW
    }); // NEW
    requireThat(title.trim() || body.replace(/<[^>]*>/g, '').trim() || photos.length, 'Add text or a photo before saving.'); // NEW
    return { title, body, photos }; // NEW
} // NEW

/** Author signatures and current manager devices authorize every operation, including stale queued work. */ // NEW
export function verifyJournalIntent(intent, scope, managers, options = {}) { // CHANGE
    const p = intent?.payload, person = managers.find(person => person.id === p?.actorIdentityId), device = person?.devices.find(device => device.deviceId === p?.authorDeviceId); // NEW
    requireThat(p?.kind === 'journal-intent' && p.version === 1 && journalScopeKey(p.scope) === journalScopeKey(scope) && device && verifyRecord(intent, device.publicKey), 'Current manager authority on an approved device is required.'); // NEW
    safeId(p.operationId); safeId(p.entryId); // NEW
    requireThat(['save', 'publish', 'unpublish', 'delete', 'cover', ...(scope.domain === 'events' ? ['save-publish'] : [])].includes(p.action) && Number.isSafeInteger(p.expectedRevision) && p.expectedRevision >= 0 && Number.isFinite(p.at) && p.at > 0 && p.at <= 8640000000000000, 'Invalid journal operation.'); // CHANGE: atomic private-roster/public-count writes are restricted to events.
    if (p.action === 'save' || p.action === 'cover' || p.action === 'save-publish') { // CHANGE
        const envelope = p.draft?.payload, recipientIds = new Set(managers.flatMap(person => person.devices.map(device => device.deviceId))); // NEW
        requireThat(envelope?.kind === 'private-community-message' && envelope.channelId === 'journal-' + journalScopeKey(scope) && envelope.sender?.payload?.deviceId === device.deviceId && verifyRecord(intent.payload.draft, device.publicKey) && Array.isArray(envelope.envelopes) && envelope.envelopes.length > 0 && envelope.envelopes.some(recipient => recipient.deviceId === device.deviceId) && envelope.envelopes.every(recipient => recipientIds.has(recipient.deviceId)) && typeof envelope.body?.data === 'string', 'Drafts must be encrypted only to current manager devices.'); // NEW
        requireThat(Array.isArray(p.assets) && p.assets.length <= (options.maxPhotos || JOURNAL_MAX_PHOTOS) * 3 && p.assets.every(hash), 'Invalid draft media.'); // CHANGE
    } // NEW
    if (['publish', 'cover', 'save-publish'].includes(p.action)) { const content = journalContent(p.content, options); requireThat(content.photos.every(photo => !photo.editing), 'Published photos cannot expose editing sources.'); if (p.action === 'cover') requireThat(p.entryId === 'cover' && content.photos.length >= 1 && content.photos.length <= 2, 'Choose one cover and an optional thumbnail.'); } // CHANGE
    return p; // NEW
} // NEW

/** A deterministic record transition is reused for live acceptance, restart, and portable verification. */ // NEW
function nextEntry(previous, intent, state, options = {}) { // CHANGE
    const p = intent.payload; // NEW
    if ((previous?.revision || 0) !== p.expectedRevision) throw journalError('This entry changed. Your work is preserved; review the latest revision before saving.', 'JOURNAL_CONFLICT'); // NEW
    requireThat(!previous?.deleted || p.action === 'delete', 'This journal entry was deleted.'); // NEW
    const value = previous ? structuredClone(previous) : { id: p.entryId, ordinal: ['introduction', 'cover'].includes(p.entryId) ? 0 : state.journalCount + 1, revision: 0, published: null, draft: null, assets: [], publishedAt: null, publishedOrdinal: null }; // NEW
    requireThat(previous || ['save', 'cover', 'save-publish'].includes(p.action), 'Save a draft before publishing.'); // CHANGE
    value.revision++; value.updatedAt = p.at; value.editor = p.actorIdentityId; // NEW
    if (['save', 'cover', 'save-publish'].includes(p.action)) { value.draft = p.draft; value.assets = p.assets; } // CHANGE
    if (['publish', 'cover', 'save-publish'].includes(p.action)) { // CHANGE
        requireThat(value.draft && (['cover', 'save-publish'].includes(p.action) || p.draftHash === digest(canonical(value.draft))), 'Refresh the saved draft before publishing.'); // CHANGE
        value.published = journalContent(p.content, options); value.publishedAt ||= p.at; value.publishedOrdinal ||= value.ordinal ? state.journalPublishedCount + 1 : 0; value.publishedRevision = value.revision; value.publishedUpdatedAt = p.at; value.publisher = p.actorIdentityId; value.editingDraft = value.draft; value.editingAssets = value.assets; value.draft = null; value.assets = []; // CHANGE
    } // NEW
    if (p.action === 'unpublish') { requireThat(value.published, 'This entry is not published.'); value.published = null; value.draft ||= value.editingDraft; if (!value.assets.length) value.assets = value.editingAssets || []; } // NEW
    if (p.action === 'delete') { value.published = null; value.draft = null; value.assets = []; value.editingDraft = null; value.editingAssets = []; value.deleted = true; } // NEW
    return value; // NEW
} // NEW
const publicEntry = value => ({ id: value.id, ordinal: value.ordinal, revision: value.publishedRevision, publishedOrdinal: value.publishedOrdinal, published: value.published, publishedAt: value.publishedAt, updatedAt: value.publishedUpdatedAt, editor: value.publisher }); // NEW
const changesFor = (previous, next, intent, options = {}) => { // CHANGE
    const changes = [{ target: 'journalRoot', key: entryKey(next.id), value: digest(canonical(next)) }]; // NEW
    if (next.ordinal) changes.push({ target: 'journalRoot', key: ordinalKey(next.ordinal), value: digest(canonical(next)) }); // NEW
    const published = next.published && !next.deleted ? digest(canonical(publicEntry(next))) : null; // NEW
    changes.push({ target: 'journalPublishedRoot', key: entryKey(next.id), value: published }); // NEW
    if (next.publishedOrdinal) changes.push({ target: 'journalPublishedRoot', key: ordinalKey(next.publishedOrdinal), value: published && options.publicSummary ? digest(canonical(options.publicSummary(publicEntry(next)))) : published }); // CHANGE: browse summaries and full detail share one atomic signed root.
    changes.push({ target: 'journalRoot', key: 'operation-' + digest(intent.payload.operationId), value: digest(canonical(intent)) }); return changes; // NEW
}; // NEW

/** Verify each index mutation rather than trusting a coordinator-supplied replacement root. */ // NEW
export function applyJournalRecord(previous, prepared, scope, managers, options = {}) { // CHANGE
    validateJournalState(previous); // NEW
    const intent = verifyJournalIntent(prepared.intent, scope, managers, options), state = journalState(previous); // CHANGE
    const before = prepared.before || null, next = nextEntry(before, prepared.intent, state, options); // CHANGE
    requireThat(next.id === intent.entryId && canonical(next) === canonical(prepared.next), 'Journal record does not match its signed intent.'); // NEW
    requireThat(Array.isArray(prepared.changes) && prepared.changes.length === changesFor(before, next, prepared.intent, options).length, 'Invalid journal index change.'); // CHANGE
    const expected = changesFor(before, next, prepared.intent, options); // CHANGE
    for (let index = 0; index < expected.length; index++) { // NEW
        const change = prepared.changes[index], spec = expected[index]; // NEW
        requireThat(change.target === spec.target && change.key === spec.key, 'Journal index target changed.'); // NEW
        const root = state[spec.target]; // NEW
        if (index === 0) requireThat(verifyExchangeArchiveProof(root, spec.key, change.proof) === (before ? digest(canonical(before)) : null), 'Journal predecessor is not accepted.'); // NEW
        if (spec.key.startsWith('operation-')) requireThat(verifyExchangeArchiveProof(root, spec.key, change.proof) === null, 'This journal operation was already accepted.'); // NEW
        state[spec.target] = changeExchangeArchiveProof(root, spec.key, spec.value, change.proof).root; // NEW
    } // NEW
    state.journalCount = Math.max(state.journalCount, next.ordinal); state.journalPublishedCount = Math.max(state.journalPublishedCount, next.publishedOrdinal || 0); // NEW
    return { ...previous, ...state }; // NEW
} // NEW

/** Bounded, content-addressed journal records/media share the proven immutable index implementation. */ // NEW
export function createJournalArchive({ directory, writeImmutable, options = {} }) { // CHANGE
    const index = createExchangeArchive({ directory, writeImmutable }); // NEW
    const file = (kind, address) => { requireThat(hash(address) && ['heads', 'media', 'index'].includes(kind), 'Invalid journal address.'); return path.join(directory, kind, address + '.json'); }; // NEW
    async function store(kind, value) { // NEW
        const raw = canonical(value); requireThat(Buffer.byteLength(raw) <= (kind === 'media' ? 4 * 1024 * 1024 : 512 * 1024), 'Journal content exceeds the record limit.'); // NEW
        const address = digest(raw); await writeImmutable(file(kind, address), raw, { canonicalText: true }); return address; // NEW
    } // NEW
    async function load(kind, address) { // NEW
        let raw; // NEW
        try { raw = await readBounded(file(kind, address), kind === 'media' ? 4 * 1024 * 1024 : 512 * 1024); } catch (error) { if (error.code === 'ENOENT') throw journalError('Journal content is still arriving. Try again when synchronization completes.', 'JOURNAL_PENDING'); throw error; } // NEW
        requireThat(digest(raw) === address, 'Journal content failed verification.'); const value = JSON.parse(raw); requireThat(canonical(value) === raw, 'Invalid journal content encoding.'); return value; // NEW
    } // NEW
    async function readIndex(root, key) { try { return await index.lookup(root, key); } catch (error) { if (error.code === 'EXCHANGE_ARCHIVE_PENDING') throw journalError('Journal content is still arriving. Try again when synchronization completes.', 'JOURNAL_PENDING'); throw error; } } // NEW
    async function lookup(root, id) { const result = await readIndex(root, entryKey(id)); return result.value ? load('heads', result.value) : null; } // NEW
    async function prepare(previous, intent, scope, managers) { // NEW
        try { verifyJournalIntent(intent, scope, managers, options); } catch (error) { throw journalRejection(error); } // CHANGE
        const state = journalState(previous); // CHANGE: corrupt accepted state is an availability failure, not a rejected intent.
        const operation = await readIndex(state.journalRoot, 'operation-' + digest(intent.payload.operationId)); // NEW
        if (operation.value) { if (operation.value !== digest(canonical(intent))) throw journalRejection(journalError('Operation ID was reused with different content.')); return { duplicate: true }; } // CHANGE
        const before = await lookup(state.journalRoot, intent.payload.entryId); let next; // CHANGE
        try { next = nextEntry(before, intent, state, options); if (next.published && options.publicSummary) options.publicSummary(publicEntry(next)); } catch (error) { throw journalRejection(error); } // CHANGE
        await store('heads', next); await store('heads', intent); if (next.published) { await store('heads', publicEntry(next)); if (options.publicSummary) await store('heads', options.publicSummary(publicEntry(next))); } // CHANGE
        const changes = []; // NEW
        for (const spec of changesFor(before, next, intent, options)) { // CHANGE
            const change = await index.prepare(state[spec.target], spec.key, spec.value); state[spec.target] = change.afterRoot; // NEW
            changes.push({ target: spec.target, key: spec.key, proof: change.proof }); // NEW
        } // NEW
        const prepared = { intent, before, next, changes }; applyJournalRecord(previous, prepared, scope, managers, options); return prepared; // CHANGE
    } // NEW
    /** Gaps after withdrawal are bounded per request; callers continue through the returned cursor. */ // NEW
    async function page(state, { drafts = false, before, limit = JOURNAL_PAGE_SIZE } = {}) { // NEW
        validateJournalState(state); requireThat(Number.isSafeInteger(limit) && limit > 0 && limit <= JOURNAL_PAGE_SIZE, 'Invalid journal page size.'); // NEW
        const root = drafts ? state.journalRoot : state.journalPublishedRoot, count = (drafts ? state.journalCount : state.journalPublishedCount) || 0; // NEW
        let ordinal = before === undefined ? count : before; // NEW
        requireThat(Number.isSafeInteger(ordinal) && ordinal >= 0 && ordinal <= count, 'Invalid journal page position.'); // NEW
        const entries = []; let visited = 0; // NEW
        while (ordinal > 0 && entries.length < limit && visited++ < 200) { // NEW
            const item = await readIndex(root || null, ordinalKey(ordinal--)); // NEW
            if (!item.value) continue; const value = await load('heads', item.value); // NEW
            if (!value.deleted && (drafts ? !!value.draft : !!value.published)) entries.push(value); // NEW
        } // NEW
        return { entries, before: ordinal > 0 ? ordinal : null }; // NEW
    } // NEW
    /** Copy only reachable published records and their media into a community's public journal replica. */ // NEW
    async function mirrorPublic(state, destination) { // NEW
        const seen = new Set(); // NEW
        async function copy(kind, address) { // NEW
            if (!address || seen.has(kind + address)) return; seen.add(kind + address); // NEW
            const target = path.join(destination, kind, address + '.json'); // NEW
            try { if (digest(await readBounded(target, kind === 'media' ? 4 * 1024 * 1024 : 512 * 1024)) === address) return; } catch (error) { if (error.code !== 'ENOENT') throw error; } // NEW
            const value = await load(kind, address); // NEW
            if (kind === 'index') { // NEW
                if (value.kind === 'branch') for (const [, child] of value.children) await copy('index', child); // NEW
                else for (const [, child] of value.entries) await copy('heads', child); // NEW
            } else if (kind === 'heads') for (const photo of value.published?.photos || []) { await copy('media', photo.asset); await copy('media', photo.thumbnail); } // NEW
            await writeImmutable(path.join(destination, kind, address + '.json'), canonical(value), { canonicalText: true }); // NEW
        } // NEW
        await copy('index', state.journalPublishedRoot); // NEW
    } // NEW
    return { operation: async (root, id) => (await readIndex(root || null, 'operation-' + digest(safeId(id)))).value, store, load, lookup, prepare, page, mirrorPublic, assertRoot: index.assertRoot }; // NEW
} // NEW

