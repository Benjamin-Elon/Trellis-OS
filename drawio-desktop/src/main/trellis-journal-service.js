import { writeAtomic, writeImmutable } from './trellis-file-persistence.js'; // CHANGE
import { createServiceWork } from './trellis-service-work.js'; // CHANGE
import { createJournalReadStore, journalPostUnread, journalReadRanges, journalRangesUnread } from './trellis-journal-read-state.js'; // NEW
/** Native journal orchestration: authority, encrypted drafts, media, and durable coordinator delivery. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { canonical, digest, safeId, verifyRecord } from './trellis-share-protocol.js'; // NEW
import { readJson, readBounded, LIMITS, policy, parseJson } from './trellis-input-policy.js'; // NEW
import { createJournalArchive, acceptJournalRequests, JOURNAL_PENDING_CODES, JOURNAL_REQUEST_BYTES, isJournalRejection, journalScopeKey, journalState, journalContent, journalError, JOURNAL_PAGE_SIZE } from './trellis-journal.js'; // NEW

async function optional(filename) { return readJson(filename, JOURNAL_REQUEST_BYTES).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); } // CHANGE
/** Canonical JSON and no-op detection remain domain-owned; publication is shared and flushed. */ // CHANGE
async function atomicJson(filename, value, beforeCommit = () => {}) { // CHANGE
    const raw = canonical(value); parseJson(raw, JOURNAL_REQUEST_BYTES); // CHANGE
    try { if (await readBounded(filename, JOURNAL_REQUEST_BYTES) === raw) { beforeCommit(); return; } } catch (error) { if (!['ENOENT', 'INPUT_LIMIT'].includes(error.code)) throw error; } // CHANGE
    await writeAtomic(filename, raw, { beforeCommit }); // CHANGE
} // CHANGE
const archiveFor = ctx => createJournalArchive({ directory: ctx.directory, options: ctx.journalOptions, writeImmutable: (filename, value, options = {}) => writeImmutable(filename, value, { ...options, beforeCommit: ctx.assertActive }) }); // CHANGE: optional domain projections retain the same archive and persistence guarantees.

/** Resolve both members' journals and published project replicas without accepting renderer paths or roles. */ // NEW
export function createJournalSources({ identities, library, communities, domain, journalOptions }) { // CHANGE
    async function communityContexts(identityId) { // CHANGE
        const contexts = await communities.journalContexts(identityId); // NEW
        return domain === 'events' ? Object.assign(contexts.map(ctx => ({ ...ctx, directory: path.join(path.dirname(ctx.directory), 'events') })), { complete: contexts.complete }) : contexts; // NEW
    } // NEW
    async function project(identityId, entry, catalog, probeOnly = false) { // NEW
        const source = await library.communitySource(identityId, entry.diagramId, catalog); // NEW
        if (!source) throw journalError('This project journal is unavailable.', 'JOURNAL_ACCESS_REMOVED'); // NEW
        const value = await source.daemon.communities.journalContext({ shareId: entry.shareId, probeOnly, ...(domain ? { domain } : {}) }); if (!value) return null; // CHANGE
        return { ...value, journalOptions, name: entry.name || entry.projectName || entry.diagramId, daemon: source.daemon, commit: intent => source.daemon.communities.journalContext({ shareId: entry.shareId, intent, ...(domain ? { domain } : {}) }) }; // CHANGE
    } // NEW
    async function resolve(identityId, owner) { // NEW
        if (!['project', 'community'].includes(owner?.kind)) throw journalError('Choose a project or community journal.'); safeId(owner.id); // NEW
        if (owner.kind === 'project') { // NEW
            const catalog = await library.catalog(identityId), entry = catalog.find(entry => entry.diagramId === owner.id); // NEW
            if (entry) { try { return await project(identityId, entry, catalog); } catch (error) { if (error.code !== 'JOURNAL_ACCESS_REMOVED') throw error; } } // CHANGE: an active community may still expose a departed project's published journal. // NEW
        } // NEW
        const contexts = await communityContexts(identityId); // NEW
        for (const ctx of contexts) { // NEW
            if (!ctx.members.some(person => person.id === identityId) || ctx.state.archived) continue; // NEW
            if (owner.kind === 'community' && ctx.scope.id === owner.id) return ctx; // NEW
            if (owner.kind === 'project') { // NEW
                const garden = ctx.state.gardens.find(garden => garden.anchor.diagramId === owner.id), proof = garden && ctx.state.evidence.get(garden.anchor.shareId)?.payload; // NEW
                if (garden && proof?.binding?.communityId === ctx.scope.id && proof.binding.generation === garden.bindingGeneration) return { ...ctx, journalOptions, communityScope: ctx.scope, sourceProjectMembers: proof.members, name: proof.name || garden.name, scope: { kind: 'project', id: owner.id, anchor: canonical([garden.anchor.shareId, garden.anchor.genesisCoordinatorPublicKey]), ...(domain ? { domain } : {}) }, directory: path.join(ctx.directory, 'projects', safeId(owner.id)), state: { ...journalState({}), ...(proof[domain === 'events' ? 'events' : 'journal'] || {}), journalRoot: null }, managers: [], publishedOnly: true }; // CHANGE: retain verified source membership for organiser contact without granting canvas access.
            } // NEW
        } // NEW
        if (contexts.complete === false) throw journalError('Journal information is still loading. Try again when synchronization completes.', 'JOURNAL_PENDING'); // NEW
        throw journalError('This journal is no longer available in your library.', 'JOURNAL_ACCESS_REMOVED'); // NEW
    } // NEW
    async function all(identityId) { // NEW
        const communities = await communityContexts(identityId), result = domain === 'events' ? Object.assign([], { complete: communities.complete }) : communities; // CHANGE: courses belong to projects, not community journals.
        const catalog = await library.catalog(identityId); result.errors = []; for (const entry of catalog) { try { const ctx = await project(identityId, entry, catalog, true); if (ctx) result.push(ctx); } catch (error) { if (!['JOURNAL_ACCESS_REMOVED', 'MEMBER_GROUP_UNAVAILABLE'].includes(error.code)) { result.complete = false; result.errors.push(error); } } } // NEW
        return result; // NEW
    } // NEW
    /** Public replicas contain only the accepted public root, not draft indexes or key grants. */ // NEW
    async function mirror(identityId, ctx) { // NEW
        if (ctx.scope.kind !== 'project' || !ctx.state.journalPublishedRoot) return; // NEW
        for (const community of await communityContexts(identityId)) { // NEW
            const garden = community.state.gardens.find(garden => garden.anchor.diagramId === ctx.scope.id); // NEW
            if (!garden || ctx.state.community?.binding?.communityId !== community.scope.id || garden.bindingGeneration !== ctx.state.community.binding.generation) continue; // NEW
            await archiveFor(ctx).mirrorPublic(ctx.state, path.join(community.directory, 'projects', safeId(ctx.scope.id))); // NEW
        } // NEW
    } // NEW
    return { resolve, all, mirror, communityContexts }; // CHANGE: discovery can inspect verified community indexes without opening canvases.
} // NEW

/** UI calls are fenced to an identity generation; background delivery needs no unlocked renderer. */ // NEW
export function createJournalService({ identities, library, communities, sources = createJournalSources({ identities, library, communities }), directory, protect, unprotect, now = Date.now, onError = () => {}, readStore, trackRead = true }) { // CHANGE
    const work = createServiceWork('Journals'), scans = new Map(), diagnostics = new Map(); let queue = Promise.resolve(); // CHANGE
    const reads = readStore || createJournalReadStore({ identities, assertActive: work.assertActive }); // NEW
    const publishedSnapshots = new Map(); // NEW: bounded verified-root cache avoids replaying unchanged journals for every badge/read.
    const run = action => { const next = work.track(() => queue.then(() => { work.assertActive(); return action(); })); queue = next.catch(() => {}); return next; }; // CHANGE
    const atomic = (filename, value) => atomicJson(filename, value, work.assertActive); // CHANGE
    function report(error, key = 'service', phase = 'delivery') { // CHANGE
        const code = /^[A-Z][A-Z0-9_]{0,80}$/.test(error?.code || '') ? error.code : 'JOURNAL_OUTCOME_UNCERTAIN', signature = phase + ':' + code; // CHANGE
        if (diagnostics.get(key) === signature) return; // CHANGE
        if (diagnostics.size >= 64) diagnostics.delete(diagnostics.keys().next().value); diagnostics.set(key, signature); // CHANGE
        const recordId = /^[a-f0-9]{64}\.json$/.test(key) ? key.slice(0, -5) : digest(String(key)); // CHANGE: correlate local files without recording caller-supplied identity or operation text.
        try { onError(Object.assign(new Error('Journal ' + phase + ' failed (' + code + ').'), { code, phase, recordId, retryable: !isJournalRejection(error) })); } catch (_) {} // CHANGE
    } // CHANGE
    const ownerFile = (identityId, kind, id) => path.join(directory, digest(identityId), kind, digest(id) + '.json'); // NEW
    async function session(input = {}) { // NEW
        await identities.requireSession(); const value = identities.session(); // NEW
        if (!value || input.expectedIdentityId && input.expectedIdentityId !== value.identityId || input.expectedGeneration !== undefined && input.expectedGeneration !== value.generation) throw journalError('Your account changed. Reopen the journal.', 'JOURNAL_IDENTITY_CHANGED'); // CHANGE
        return { identityId: value.identityId, generation: value.generation }; // NEW
    } // NEW
    function current(captured) { work.assertActive(); const value = identities.session(); if (value?.identityId !== captured.identityId || value.generation !== captured.generation) throw journalError('Your account changed. Reopen the journal.', 'JOURNAL_IDENTITY_CHANGED'); } // NEW
    /** Manager controls and private reads also require this transport's currently approved device key. */ // NEW
    async function isManager(ctx, identityId) { // NEW
        const person = ctx.managers.find(person => person.id === identityId); if (!person) return false; const endpoint = await ctx.daemon.communities.endpoint(); return person.devices.some(device => device.deviceId === endpoint.payload.deviceId && device.publicKey === endpoint.payload.publicKey); // NEW
    } // NEW
    async function context(captured, owner, manage = false) { // NEW
        const ctx = await sources.resolve(captured.identityId, owner); current(captured); // NEW
        if (!ctx.members.some(person => person.id === captured.identityId)) throw journalError('Journal access was removed.', 'JOURNAL_ACCESS_REMOVED'); // NEW
        if (manage && !await isManager(ctx, captured.identityId)) throw journalError('Only current owners and administrators can manage this journal.', 'JOURNAL_ACCESS_REMOVED'); // NEW
        return ownedContext(ctx); // CHANGE
    } // NEW
    function ownedContext(ctx) { return { ...ctx, assertActive: work.assertActive, commit: intent => { work.assertActive(); return ctx.commit(intent); } }; } // CHANGE
    async function endpoints(ctx) { // NEW
        const own = await ctx.daemon.communities.endpoint(), result = []; // NEW
        await atomic(path.join(ctx.endpointDirectory, safeId(own.payload.deviceId) + '.json'), own); // NEW
        for (const person of ctx.managers) for (const device of person.devices) { // NEW
            const record = await optional(path.join(ctx.endpointDirectory, safeId(device.deviceId) + '.json')); // NEW
            if (record?.payload?.deviceId === device.deviceId && record.payload.publicKey === device.publicKey && verifyRecord(record, device.publicKey)) result.push(record); // NEW
        } // NEW
        return result; // NEW
    } // NEW
    const grantFile = (ctx, envelope, deviceId) => path.join(ctx.directory, 'grants', digest(canonical(envelope)), safeId(deviceId) + '.json'); // NEW
    async function open(ctx, envelope) { // NEW
        const device = await ctx.daemon.communities.endpoint(), grant = await optional(grantFile(ctx, envelope, device.payload.deviceId)); // NEW
        return ctx.daemon.communities.memberOpen(envelope, grant); // NEW
    } // NEW
    async function requestKeys(ctx, entryId) { // NEW
        const endpoint = await ctx.daemon.communities.endpoint(), old = await optional(path.join(ctx.directory, 'key-requests', endpoint.payload.deviceId + '.json')); // NEW
        const ids = [...new Set([entryId, ...(old?.payload?.entryIds || [])])].slice(0, JOURNAL_PAGE_SIZE); // NEW
        await atomic(path.join(ctx.directory, 'key-requests', endpoint.payload.deviceId + '.json'), await ctx.daemon.communities.sign({ kind: 'journal-key-request', scopeKey: journalScopeKey(ctx.scope), entryIds: ids })); // NEW
    } // NEW
    async function content(ctx, entry, draft) { // NEW
        if (!entry || entry.deleted) return null; // NEW
        if (!draft) return entry.published || null; // NEW
        const envelope = entry.draft || entry.editingDraft; if (!envelope) return entry.published || null; // NEW
        const value = await open(ctx, envelope); // NEW
        if (!value) { await requestKeys(ctx, entry.id); throw journalError('Waiting for an authorized manager device to share this draft.', 'JOURNAL_KEYS_PENDING'); } // NEW
        return journalContent(value, ctx.journalOptions); // CHANGE
    } // NEW
    async function projectEntry(ctx, entry, drafts = false) { // NEW
        if (!entry || entry.deleted) return null; // NEW
        const value = await content(ctx, entry, drafts); // NEW
        return value ? { id: entry.id, revision: entry.revision, publishedOrdinal: entry.publishedOrdinal, publishedAt: entry.publishedAt, updatedAt: entry.updatedAt, editor: entry.editor, hasDraft: !!entry.draft, content: value } : null; // CHANGE
    } // NEW
    /** Snapshot enumeration follows accepted immutable roots, including gaps left by withdrawn posts. */ // NEW
    async function publishedRanges(ctx) { // NEW
        const archive = archiveFor(ctx), state = { ...ctx.state }, key = journalScopeKey(ctx.scope), cached = publishedSnapshots.get(key); // NEW
        if (cached && cached.root === state.journalPublishedRoot && cached.count === (state.journalPublishedCount || 0)) return cached.ranges; // CHANGE
        let before, ranges = []; // NEW
        do { const page = await archive.page(state, { before, limit: JOURNAL_PAGE_SIZE }); ranges = journalReadRanges([...ranges, ...page.entries.map(entry => [entry.publishedOrdinal, entry.publishedOrdinal])]); before = page.before; work.assertActive(); } while (before !== null); // NEW
        if (publishedSnapshots.size >= 100) publishedSnapshots.delete(publishedSnapshots.keys().next().value); // NEW
        publishedSnapshots.set(key, { root: state.journalPublishedRoot, count: state.journalPublishedCount || 0, ranges }); return ranges; // NEW
    } // NEW
    async function progress(captured, ctx, published) { // NEW
        if (!trackRead) return null; // NEW: event records do not participate in journal unread tracking.
        if (ctx.publishedOnly || ctx.state.archived) return null; // NEW: browsing another garden never subscribes to it.
        const own = await optional(ownerFile(captured.identityId, 'published-read', journalScopeKey(ctx.scope))); // NEW
        current(captured); // NEW
        const saved = await reads.update(captured, ctx.scope, { ranges: own || [] }); if (saved) return saved; // NEW
        if (!published) await publishedRanges(ctx); // NEW: incomplete archives must never establish a baseline.
        return reads.update(captured, ctx.scope, { baseline: ctx.state.journalPublishedCount || 0, ranges: own || [] }); // NEW
    } // NEW
    async function journalStatus(captured, ctx) { // NEW
        if (!trackRead) return { tracking: false, unread: false, complete: true }; // NEW
        const published = await publishedRanges(ctx), saved = await progress(captured, ctx, published); current(captured); // NEW
        return { tracking: !!saved, unread: journalRangesUnread(saved, published), complete: true }; // NEW
    } // NEW
    /** Private metadata availability must not prevent reading already verified published content. */ // NEW
    async function readableProgress(captured, ctx) { // NEW
        try { return { saved: await progress(captured, ctx) }; } // NEW
        catch (error) { current(captured); report(error, ctx.scope.id, 'read-progress'); return { saved: null, readError: 'Journal read progress is unavailable. Reopen the journal to retry.' }; } // NEW
    } // NEW
    /** Batch failures preserve independent journals and expose uncertainty instead of clearing their dots. */ // NEW
    async function summary(input) { // NEW
        const captured = await session(input); if (!Array.isArray(input.owners) || input.owners.length > 100) throw journalError('Choose at most 100 journals.'); // NEW
        const journals = []; // NEW
        for (const owner of input.owners) { // NEW
            try { const ctx = await context(captured, owner); journals.push({ owner, ...await journalStatus(captured, ctx) }); } // NEW
            catch (error) { current(captured); journals.push({ owner, tracking: false, complete: false, code: error.code || 'JOURNAL_PENDING' }); } // NEW
        } // NEW
        current(captured); return { identityId: captured.identityId, journals }; // NEW
    } // NEW
    async function markRead(input) { return run(async () => { // NEW
        const captured = await session(input), ctx = await context(captured, input.owner), entry = await archiveFor(ctx).lookup(ctx.state.journalPublishedRoot || null, safeId(input.entryId)); // NEW
        if (!entry?.published || !entry.publishedOrdinal || entry.deleted) throw journalError('This post is no longer published.'); // NEW
        const saved = await progress(captured, ctx); // NEW
        if (saved) await reads.update(captured, ctx.scope, { ordinals: [entry.publishedOrdinal] }); // NEW
        return { ok: true, ...await journalStatus(captured, ctx) }; // NEW
    }); } // NEW
    async function markAllRead(input) { return run(async () => { // NEW
        const captured = await session(input), resolved = await context(captured, input.owner), ctx = { ...resolved, state: { ...resolved.state } }; // NEW
        const published = await publishedRanges(ctx), saved = await progress(captured, ctx, published); // NEW
        if (saved) await reads.update(captured, ctx.scope, { ranges: published }); // NEW
        current(captured); return { ok: true, tracking: !!saved, unread: false, complete: true }; // NEW
    }); } // NEW
    async function read(input) { // NEW
        const captured = await session(input), ctx = await context(captured, input.owner), archive = archiveFor(ctx); // NEW
        const canManage = await isManager(ctx, captured.identityId), root = canManage ? ctx.state.journalRoot : ctx.state.journalPublishedRoot; // NEW
        if (canManage) await endpoints(ctx); // NEW
        const introduction = await archive.lookup(root || null, 'introduction'), cover = await archive.lookup(root || null, 'cover'); // NEW
        let attention; try { attention = await journalStatus(captured, ctx); } catch (error) { current(captured); report(error, ctx.scope.id, 'read-progress'); attention = { tracking: false, complete: false, readError: 'Journal read progress is unavailable. Reopen the journal to retry.' }; } // NEW
        const result = { ok: true, name: ctx.name, canManage, introduction: await projectEntry(ctx, introduction), cover: await projectEntry(ctx, cover), identityId: captured.identityId, ...attention }; // CHANGE
        current(captured); return result; // NEW
    } // NEW
    async function list(input) { // NEW
        const captured = await session(input), ctx = await context(captured, input.owner, !!input.drafts); // NEW
        const page = await archiveFor(ctx).page(ctx.state, { drafts: !!input.drafts, before: input.before, limit: JOURNAL_PAGE_SIZE }), entries = [], { saved, readError } = input.drafts ? { saved: null } : await readableProgress(captured, ctx); // CHANGE
        for (const entry of page.entries) { // NEW
            try { const item = await projectEntry(ctx, entry, !!input.drafts); if (item) entries.push({ ...item, unread: journalPostUnread(saved, entry.publishedOrdinal) }); } // CHANGE
            catch (error) { if (error.code !== 'JOURNAL_KEYS_PENDING') throw error; entries.push({ id: entry.id, revision: entry.revision, unavailable: true, reason: error.message }); } // NEW
        } // NEW
        current(captured); return { ok: true, entries, before: page.before, ...(readError ? { readError, complete: false } : {}) }; // CHANGE
    } // NEW
    async function entry(input) { // NEW
        const captured = await session(input), ctx = await context(captured, input.owner, !!input.draft), root = input.draft ? ctx.state.journalRoot : ctx.state.journalPublishedRoot; // NEW
        const value = await archiveFor(ctx).lookup(root || null, safeId(input.entryId)), result = await projectEntry(ctx, value, !!input.draft); // NEW
        current(captured); return { ok: true, entry: result }; // NEW
    } // NEW
    function bitmap(dataUrl, thumbnail, source = false) { // NEW
        if (typeof dataUrl !== 'string' || dataUrl.length > 3 * 1024 * 1024 || !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(dataUrl)) throw journalError('Choose a supported photo.'); // NEW
        const raw = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'), info = policy.rasterInfo(raw); // NEW
        if (raw.length > 2 * 1024 * 1024 || Math.max(info.width, info.height) > (source ? 1024 : thumbnail ? 480 : 2048) || !['image/png', 'image/jpeg', 'image/webp'].includes(info.mime)) throw journalError('This photo exceeds the journal image limit.'); // NEW
        return { dataUrl }; // NEW
    } // NEW
    async function upload(input) { // NEW
        const captured = await session(input), ctx = await context(captured, input.owner, true), recipients = await endpoints(ctx), archive = archiveFor(ctx), result = {}; // NEW
        for (const key of (input.source ? ['asset', 'thumbnail', 'source'] : ['asset', 'thumbnail'])) { // CHANGE
            const value = bitmap(input[key], key === 'thumbnail', key === 'source'), envelope = await ctx.daemon.communities.seal(value, recipients, 'journal-' + journalScopeKey(ctx.scope)); // NEW
            current(captured); result[key] = await archive.store('media', { envelope }); // NEW
        } // NEW
        await context(captured, input.owner, true); return { ok: true, ...result }; // NEW
    } // NEW
    async function media(input) { // NEW
        const captured = await session(input), ctx = await context(captured, input.owner, !!input.draft), archive = archiveFor(ctx); // NEW
        const value = await archive.lookup((input.draft ? ctx.state.journalRoot : ctx.state.journalPublishedRoot) || null, safeId(input.entryId)), body = await content(ctx, value, !!input.draft); // NEW
        if (!Number.isSafeInteger(input.index) || input.index < 0 || !body?.photos[input.index]) throw journalError('This journal photo is unavailable.'); // NEW
        const selectedPhoto = input.photoAsset ? body.photos.find(photo => photo.asset === input.photoAsset) : body.photos[input.index]; if (!selectedPhoto) throw journalError('This journal photo is unavailable.'); // NEW
        if (input.source && !input.draft) throw journalError('Editing sources are restricted to managers.'); // NEW
        const address = input.source ? selectedPhoto.editing?.source : selectedPhoto[input.thumbnail ? 'thumbnail' : 'asset'], record = await archive.load('media', address); // NEW
        const image = record.envelope ? await open(ctx, record.envelope) : record; // NEW
        if (!image) { await requestKeys(ctx, input.entryId); throw journalError('Waiting for this photo to synchronize.', 'JOURNAL_KEYS_PENDING'); } // NEW
        current(captured); return { ok: true, ...bitmap(image.dataUrl, !!input.thumbnail, !!input.source) }; // NEW
    } // NEW
    async function saveDraft(input) { // NEW
        return run(async () => { // NEW
            const captured = await session(input), ctx = await context(captured, input.owner, true), value = journalContent(input.content, ctx.journalOptions), archive = archiveFor(ctx); // CHANGE
            for (const photo of value.photos) for (const [address, thumbnail, source] of [[photo.asset,false,false], [photo.thumbnail,true,false], ...(photo.editing ? [[photo.editing.source,false,true]] : [])]) { const media = await archive.load('media', address), decoded = media.envelope && await open(ctx, media.envelope); if (!decoded) throw journalError('Re-upload this draft photo before saving.'); bitmap(decoded.dataUrl, thumbnail, source); } // NEW
            const draft = await ctx.daemon.communities.seal(value, await endpoints(ctx), 'journal-' + journalScopeKey(ctx.scope)); // NEW
            const assets = value.photos.flatMap(photo => [photo.asset, photo.thumbnail, ...(photo.editing ? [photo.editing.source] : [])]); // NEW
            if (input.publicContent) { // NEW: a roster and its non-identifying public count are accepted atomically.
                if (ctx.scope.domain !== 'events') throw journalError('Atomic publication is restricted to the events namespace.'); // NEW
                const content = await publicationContent(ctx, journalContent(input.publicContent, ctx.journalOptions)); current(captured); // NEW
                return submit(captured, input, ctx, 'save-publish', { draft, assets, content }); // NEW
            } // NEW
            if (input.publishCover) { if (input.entryId !== 'cover') throw journalError('Choose the community cover.'); const content = await publicationContent(ctx, value); current(captured); return submit(captured, input, ctx, 'cover', { draft, assets, content }); } // NEW
            current(captured); return submit(captured, input, ctx, 'save', { draft, assets }); // CHANGE // NEW
        }); // NEW
    } // NEW
    /** Export only normalized visible media; originals and crop settings stay encrypted for managers. */ // NEW
    async function publicationContent(ctx, value) { // NEW
        const archive = archiveFor(ctx), body = structuredClone(value); // NEW
        for (const photo of body.photos) { // NEW
            delete photo.editing; // NEW
            for (const key of ['asset', 'thumbnail']) { const record = await archive.load('media', photo[key]), decoded = record.envelope ? await open(ctx, record.envelope) : record; if (!decoded) throw journalError('Wait for every photo before publishing.', 'JOURNAL_KEYS_PENDING'); photo[key] = await archive.store('media', bitmap(decoded.dataUrl, key === 'thumbnail')); } // NEW
        } // NEW
        return body; // NEW
    } // NEW
    async function publish(input) { // NEW
        return run(async () => { // NEW
            const captured = await session(input), ctx = await context(captured, input.owner, true); // CHANGE
            if (input.operationId) { const existing = await operationJob(captured.identityId, safeId(input.operationId)); if (existing) return submit(captured, input, ctx, 'publish', {}); } // NEW
            const archive = archiveFor(ctx), value = await archive.lookup(ctx.state.journalRoot || null, safeId(input.entryId)); // NEW // NEW
            if (!value?.draft) throw journalError('Save a draft before publishing.'); // NEW
            const body = await publicationContent(ctx, await content(ctx, value, true)); // CHANGE
            current(captured); return submit(captured, input, ctx, 'publish', { draftHash: digest(canonical(value.draft)), content: body }); // NEW
        }); // NEW
    } // NEW
    async function change(input, action) { return run(async () => { const captured = await session(input), ctx = await context(captured, input.owner, true); return submit(captured, input, ctx, action, {}); }); } // NEW
    /** Terminal outcomes are point-addressed; background work scans only the active outbox. */ // NEW
    async function operationJob(identityId, id) { return await optional(ownerFile(identityId, 'receipts', id)) || await optional(ownerFile(identityId, 'operations', id)); } // NEW
    async function persistJob(identityId, job, filename) { // NEW
        if (job.state === 'pending') await atomic(filename, job); // NEW
        else { await atomic(ownerFile(identityId, 'receipts', job.operationId), job); work.assertActive(); await fs.rm(filename, { force: true }); } // CHANGE
    } // NEW
    /** Record own publication before retiring its outbox job; locked identities sign it on next journal access. */ // NEW
    async function acknowledgePublication(identityId, ctx, job) { // NEW
        if (!trackRead) return; // NEW
        if (job.state !== 'accepted' || job.intent.payload.action !== 'publish') return; // NEW
        const entry = await archiveFor(ctx).lookup(ctx.state.journalRoot, job.intent.payload.entryId); if (!entry?.publishedOrdinal) return; // NEW
        const filename = ownerFile(identityId, 'published-read', journalScopeKey(ctx.scope)), previous = await optional(filename) || []; // NEW
        await atomic(filename, journalReadRanges([...previous, [entry.publishedOrdinal, entry.publishedOrdinal]])); // NEW
        const active = identities.session(); // NEW
        if (active?.identityId === identityId) { try { await progress({ identityId, generation: active.generation }, ctx); } catch (error) { work.assertActive(); report(error, job.operationId, 'read-progress'); } } // NEW
    } // NEW
    async function submit(captured, input, ctx, action, fields) { // NEW
        safeId(input.entryId); const operationId = input.operationId || crypto.randomUUID(); safeId(operationId); // NEW
        if (input.requestKey && !/^[a-f0-9]{64}$/.test(input.requestKey)) throw journalError('Invalid domain operation fingerprint.'); // NEW
        const requestDigest = digest(canonical({ owner: input.owner, entryId: input.entryId, action, expectedRevision: input.expectedRevision, content: input.content || null, ...(input.publicContent ? { publicContent: input.publicContent } : {}), ...(input.requestKey ? { requestKey: input.requestKey } : {}) })); // CHANGE
        const filename = ownerFile(captured.identityId, 'operations', operationId), existing = await operationJob(captured.identityId, operationId); // NEW
        if (existing) { // NEW
            if (existing.requestDigest !== requestDigest || canonical(existing.owner) !== canonical(input.owner) || existing.intent.payload.entryId !== input.entryId || existing.intent.payload.action !== action || existing.intent.payload.expectedRevision !== input.expectedRevision) throw journalError('Operation ID was reused with different content.'); // NEW
            return deliver(captured.identityId, ctx, existing, filename); // NEW
        } // NEW
        const intent = await ctx.daemon.communities.sign({ version: 1, kind: 'journal-intent', operationId, scope: ctx.scope, actorIdentityId: captured.identityId, entryId: input.entryId, action, expectedRevision: input.expectedRevision, at: now(), ...(input.requestKey ? { requestKey: input.requestKey } : {}), ...fields }); // CHANGE: domain retries can be recovered from accepted signed evidence on another device.
        await context(captured, input.owner, true); // NEW
        const job = { owner: input.owner, requestDigest, ...(input.requestKey ? { requestKey: input.requestKey } : {}), intent, state: 'pending', operationId, at: now() }; // CHANGE: retain only a hash, never plaintext domain or participant data.
        await atomic(filename, job); const result = await deliver(captured.identityId, ctx, job, filename); current(captured); return result; // NEW
    } // NEW
    const pendingCodes = JOURNAL_PENDING_CODES; // NEW
    /** Accepted evidence is authoritative; uncertain storage outcomes retain the exact signed intent. */ // CHANGE
    async function deliver(identityId, ctx, job, filename) { // CHANGE
        try { // CHANGE
            work.assertActive(); // CHANGE
            const known = ctx.state.journalRoot && await archiveFor(ctx).operation(ctx.state.journalRoot, job.operationId); // CHANGE
            if (known === digest(canonical(job.intent))) { // CHANGE
                job.state = 'accepted'; job.code = ''; job.reason = ''; await acknowledgePublication(identityId, ctx, job); await persistJob(identityId, job, filename); diagnostics.delete(job.operationId); return outcome(job); // CHANGE
            } // CHANGE
            if (job.state !== 'pending') return outcome(job); // CHANGE
            if (!await isManager(ctx, identityId)) { job.state = 'rejected'; job.reason = 'Manager access was removed.'; job.code = 'JOURNAL_ACCESS_REMOVED'; } // CHANGE
            else if (ctx.owner && ctx.available) { // CHANGE
                work.assertActive(); const result = await ctx.commit(job.intent); ctx.state = result.state; // CHANGE
                if (await archiveFor(ctx).operation(ctx.state.journalRoot, job.operationId) !== digest(canonical(job.intent))) throw journalError('Waiting for journal acceptance.', 'JOURNAL_PENDING'); // CHANGE
                job.state = 'accepted'; job.code = ''; job.reason = ''; // CHANGE
                try { await sources.mirror(identityId, ctx); } catch (error) { report(error, job.operationId, 'mirror'); } // CHANGE
            } else { // CHANGE
                const own = await ctx.daemon.communities.endpoint(), receipt = await optional(path.join(ctx.directory, 'receipts', own.payload.deviceId + '.json')), requestHash = digest(canonical(job.intent)); // CHANGE
                if (receipt?.payload?.operationId === job.operationId && receipt.payload.requestHash === requestHash && verifyRecord(receipt, ctx.coordinator.publicKey)) { // CHANGE
                    if (receipt.payload.state === 'rejected') { job.state = 'rejected'; job.reason = receipt.payload.reason || ''; job.code = receipt.payload.code || ''; } // CHANGE
                } else { // CHANGE
                    const target = path.join(ctx.directory, 'requests', own.payload.deviceId + '.json'), previous = await optional(target); // CHANGE
                    if (!previous || previous.payload.operationId === job.operationId || (await optional(path.join(ctx.directory, 'receipts', own.payload.deviceId + '.json')))?.payload?.requestHash === digest(canonical(previous))) await atomic(target, job.intent); // CHANGE
                } // CHANGE
            } // CHANGE
        } catch (error) { // CHANGE
            work.assertActive(); // CHANGE: shutdown leaves the already durable pending job untouched.
            if (isJournalRejection(error)) { job.state = 'rejected'; job.reason = error.message; job.code = error.code || 'JOURNAL_REJECTED'; } // CHANGE
            else { job.state = 'pending'; job.reason = 'Could not confirm this change yet. Trellis will retry the original change in the background.'; job.code = 'JOURNAL_OUTCOME_UNCERTAIN'; report(error, job.operationId); } // CHANGE
        } // CHANGE
        if (job.state === 'accepted') { try { await acknowledgePublication(identityId, ctx, job); } catch (error) { job.state = 'pending'; job.code = 'JOURNAL_OUTCOME_UNCERTAIN'; job.reason = 'Publication accepted; saving your read progress will retry.'; report(error, job.operationId, 'read-progress'); } } // NEW
        await persistJob(identityId, job, filename); if (job.state !== 'pending') diagnostics.delete(job.operationId); return outcome(job); // CHANGE
    } // CHANGE
    function outcome(job) { return { ok: job.state !== 'rejected', state: job.state, operationId: job.operationId, entryId: job.intent.payload.entryId, revision: job.intent.payload.expectedRevision + 1, reason: job.reason || '', code: job.code || '' }; } // NEW
    /** Grant ciphertext keys only to freshly verified current manager endpoints. */ // NEW
    async function shareKeys(ctx) { // NEW
        const recipients = await endpoints(ctx), archive = archiveFor(ctx), own = await ctx.daemon.communities.endpoint(); // NEW
        for (const recipient of recipients) { // NEW
            const request = await optional(path.join(ctx.directory, 'key-requests', recipient.payload.deviceId + '.json')); // NEW
            if (request?.payload?.kind !== 'journal-key-request' || request.payload.scopeKey !== journalScopeKey(ctx.scope) || !verifyRecord(request, recipient.payload.publicKey) || !Array.isArray(request.payload.entryIds) || request.payload.entryIds.length > JOURNAL_PAGE_SIZE) continue; // NEW
            for (const id of request.payload.entryIds) { // NEW
                const entry = await archive.lookup(ctx.state.journalRoot || null, safeId(id)); if ((!entry?.draft && !entry?.editingDraft) || entry.deleted) continue; // NEW
                const envelopes = [entry.draft || entry.editingDraft]; for (const address of (entry.draft ? entry.assets : entry.editingAssets || [])) { const asset = await archive.load('media', address); if (asset.envelope) envelopes.push(asset.envelope); } // NEW
                for (const envelope of envelopes) { // NEW
                    const target = grantFile(ctx, envelope, recipient.payload.deviceId); if (await optional(target)) continue; // NEW
                    const grant = await ctx.daemon.communities.memberGrant(envelope, recipient, await optional(grantFile(ctx, envelope, own.payload.deviceId))); // NEW
                    if (grant) await atomic(target, grant); // NEW
                } // NEW
            } // NEW
        } // NEW
    } // NEW
    async function acceptRequests(ctx) { if (ctx.owner && ctx.available) ctx.state = await acceptJournalRequests({ ...ctx, options: ctx.journalOptions, available: () => !work.stopped && ctx.owner && ctx.available, sign: value => ctx.daemon.communities.sign(value), write: atomic }); } // CHANGE
    /** Each iterator owns its resume position; corrupt entries never restart or poison the whole scan. */ // CHANGE
    async function closeScan(identityId) { // CHANGE
        const scan = scans.get(identityId); scans.delete(identityId); if (!scan) return; // CHANGE
        try { await scan.directory.close(); } catch (error) { if (error.code !== 'ERR_DIR_CLOSED') throw error; } // CHANGE
    } // CHANGE
    function validateJob(job, name, identityId) { // CHANGE
        const p = job?.intent?.payload; // CHANGE
        if (!job || !p || !['pending', 'accepted', 'rejected'].includes(job.state) || !/^[a-f0-9]{64}$/.test(job.requestDigest || '') || typeof job.operationId !== 'string' || name !== digest(job.operationId) + '.json' || p.operationId !== job.operationId || p.actorIdentityId !== identityId || !['project', 'community'].includes(job.owner?.kind) || job.owner.kind !== p.scope?.kind || job.owner.id !== p.scope.id || typeof p.entryId !== 'string') throw journalError('Invalid journal outbox record.', 'INVALID_SCHEMA'); // CHANGE
        safeId(job.operationId); safeId(job.owner.id); safeId(p.entryId); // CHANGE
    } // CHANGE
    async function scanOutbox(identityId, contexts) { // CHANGE
        let scan = scans.get(identityId); // CHANGE
        if (!scan) { // CHANGE
            const folder = path.join(directory, digest(identityId), 'operations'); // CHANGE
            const handle = await fs.opendir(folder).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); if (!handle) return; // CHANGE
            if (work.stopped) { await handle.close(); work.assertActive(); } // CHANGE
            scan = { directory: handle, folder, pending: null }; scans.set(identityId, scan); // CHANGE
        } // CHANGE
        const budget = { maximum: LIMITS.metadata, used: 0 }; // CHANGE
        for (let count = 0; count < 32; count++) { // CHANGE
            work.assertActive(); const entry = scan.pending || await scan.directory.read(); scan.pending = null; // CHANGE
            if (!entry) { await closeScan(identityId); return; } // CHANGE
            if (!entry.isFile() || !/^[a-f0-9]{64}\.json$/.test(entry.name)) continue; // CHANGE
            if (budget.used + JOURNAL_REQUEST_BYTES + 1 > budget.maximum) { scan.pending = entry; return; } // CHANGE: reserve the bounded reader's overflow-detection byte even if a record grows after stat.
            const filename = path.join(scan.folder, entry.name); // CHANGE
            try { // CHANGE
                const job = await readJson(filename, JOURNAL_REQUEST_BYTES, budget); validateJob(job, entry.name, identityId); // CHANGE
                if (job.state !== 'pending') continue; // CHANGE
                const ctx = contexts.find(ctx => ctx.scope.kind === job.owner.kind && ctx.scope.id === job.owner.id); // CHANGE
                if (ctx) { // CHANGE
                    const person = ctx.managers.find(person => person.id === identityId), device = person?.devices.find(device => device.deviceId === job.intent.payload.authorDeviceId); // CHANGE
                    if (device && !verifyRecord(job.intent, device.publicKey)) throw journalError('Invalid journal outbox signature.', 'INVALID_SCHEMA'); // CHANGE
                    await deliver(identityId, ctx, job, filename); // CHANGE
                } // CHANGE
                diagnostics.delete(entry.name); // CHANGE
            } catch (error) { work.assertActive(); if (error.code !== 'ENOENT') report(error, entry.name, 'outbox'); } // CHANGE
        } // CHANGE
    } // CHANGE
    async function refresh(identityId) { // CHANGE
        if (work.stopped) return; // CHANGE
        return run(async () => { // CHANGE
            const loaded = await sources.all(identityId), contexts = loaded.map(ownedContext); // CHANGE
            for (const error of loaded.errors || []) report(error, 'contexts', 'discovery'); // CHANGE
            for (const ctx of contexts) { // CHANGE
                work.assertActive(); if (!ctx.members.some(person => person.id === identityId)) continue; // CHANGE
                try { await acceptRequests(ctx); if (await isManager(ctx, identityId)) await shareKeys(ctx); await sources.mirror(identityId, ctx); } // CHANGE
                catch (error) { work.assertActive(); if (!pendingCodes.has(error.code)) report(error, ctx.scope.id, 'refresh'); } // CHANGE
            } // CHANGE
            await scanOutbox(identityId, contexts); // CHANGE
        }); // CHANGE
    } // CHANGE
    async function operationStatus(input) { // NEW
        const captured = await session(input); safeId(input.operationId); // NEW
        const job = await operationJob(captured.identityId, input.operationId); if (!job) return { state: 'unknown' }; // NEW
        if (input.requestKey && input.requestKey !== job.requestKey) throw journalError('Operation ID was reused with different content.'); // NEW
        if (job.state === 'pending' || job.state === 'rejected') { const ctx = await context(captured, job.owner); await run(() => deliver(captured.identityId, ctx, job, ownerFile(captured.identityId, 'operations', input.operationId))); } // NEW
        current(captured); return outcome(job); // NEW
    } // NEW
    /** Bounded manager-only inspection exposes delivery metadata, never plaintext queued content. */ // NEW
    async function pendingOperations(input) { // NEW
        const captured = await session(input); await context(captured, input.owner, true); // NEW
        const folder = path.dirname(ownerFile(captured.identityId, 'operations', 'pending')), rows = []; let stream; // NEW
        try { stream = await fs.opendir(folder); } catch (error) { if (error.code === 'ENOENT') return { rows, complete: true }; throw error; } // NEW
        let visited = 0, complete = true; // NEW
        try { for await (const item of stream) { // CHANGE: one damaged local receipt cannot hide other queued work.
            if (++visited > 128) { complete = false; break; }
            if (!item.isFile() || !/^[a-f0-9]{64}\.json$/.test(item.name)) continue;
            try { const job = await optional(path.join(folder, item.name)); if (!job) continue; validateJob(job, item.name, captured.identityId); if (job.state === 'pending' && canonical(job.owner) === canonical(input.owner)) rows.push({ operationId: job.operationId, entryId: job.intent.payload.entryId, state: job.state, at: job.at }); } // CHANGE
            catch (error) { current(captured); complete = false; report(error, item.name, 'pending'); }
        } } finally { try { await stream.close(); } catch (error) { if (error.code !== 'ERR_DIR_CLOSED') throw error; } } // CHANGE
        current(captured); return { rows, complete }; // NEW
    } // NEW
    /** Recovery is protected by the operating system and remains separate from shared saved drafts. */ // NEW
    async function recovery(input) { return run(async () => { // NEW
        const captured = await session(input), ctx = await context(captured, input.owner, true); safeId(input.entryId); // CHANGE
        const filename = ownerFile(captured.identityId, 'recovery', canonical([input.owner, input.entryId])); // NEW
        if (input.clear) await fs.rm(filename, { force: true }); // NEW
        else if (input.content) { const body = journalContent(input.content, ctx.journalOptions); await atomic(filename, { sealed: await protect(canonical({ content: body, expectedRevision: input.expectedRevision })) }); } // CHANGE
        const saved = await optional(filename), value = saved ? JSON.parse(await unprotect(saved.sealed)) : null; // CHANGE
        if (value && !input.content) { const ctx = await context(captured, input.owner, true), archive = archiveFor(ctx); value.previews = []; for (const photo of value.content.photos) { try { const media = await archive.load('media', photo.thumbnail), decoded = media.envelope ? await open(ctx, media.envelope) : media; value.previews.push(decoded?.dataUrl || null); } catch (_) { value.previews.push(null); } } } // NEW
        current(captured); return { ok: true, recovery: value }; // NEW // NEW
    }); } // CHANGE
    /** Freeze the drain boundary before a rejected late submission can replace the live queue reference. */ // CHANGE
    function stop(options) { // CHANGE
        const draining = queue; // CHANGE
        return work.stop(options, async () => { await draining; await Promise.all([...scans.keys()].map(closeScan)); }); // CHANGE
    } // CHANGE
    return { summary: input => work.track(() => summary(input)), markRead, markAllRead, read: input => work.track(() => read(input)), list: input => work.track(() => list(input)), entry: input => work.track(() => entry(input)), upload: input => work.track(() => upload(input)), media: input => work.track(() => media(input)), saveDraft, publish, unpublish: input => change(input, 'unpublish'), remove: input => change(input, 'delete'), operationStatus: input => work.track(() => operationStatus(input)), pending: input => work.track(() => pendingOperations(input)), recovery, refresh, stop }; // CHANGE
} // NEW

