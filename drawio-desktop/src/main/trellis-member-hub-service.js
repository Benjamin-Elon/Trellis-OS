import { writeAtomic, writeImmutable } from './trellis-file-persistence.js'; // CHANGE
import { createServiceWork } from './trellis-service-work.js'; // CHANGE
import { readPhoto, storePhoto } from './trellis-message-photos.js'; // NEW
import { createMessageDrafts } from './trellis-member-drafts.js';
import { inquiryInbox, inquiryScope, inquiryOffer } from './trellis-offer-inquiries.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-content-policy.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-identity-protocol.js'; // NEW
import '../../drawio/src/main/webapp/js/trellis-mobile-community.js'; // NEW
const photoWire = globalThis.TrellisMobileCommunity; // NEW
/** Identity-wide inbox orchestration and durable, device-protected delivery of already submitted chat. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import crypto from 'node:crypto'; // NEW
import { EventEmitter } from 'node:events'; // NEW
import { canonical, digest, safeId, verifyRecord, inspectDiagram } from './trellis-share-protocol.js'; // NEW
import { readJson, readBounded, LIMITS } from './trellis-input-policy.js'; // NEW
import { managesCommunityScope } from './trellis-community-access.js'; // NEW
import { createMemberMessageArchive, memberConversationId, memberGroupKey, memberKeys, memberText, memberConversationName, memberEditDeadline, MEMBER_PAGE_SIZE, MEMBER_EDIT_LEASE_MS } from './trellis-member-messages.js'; // CHANGE
import { projectDirectory, memberDirectorySnapshot, filterDirectory } from './trellis-member-directory.js'; // NEW
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Events_Core.js'; // NEW: typed resource references share the renderer's allowlist.

const timestamp = value => Number.isFinite(value) ? value : Date.parse(value) || 0; // NEW
const failure = (message, code = 'MEMBER_MESSAGE_REJECTED') => Object.assign(new Error(message), { code }); // NEW
const jsonText = value => canonical(JSON.parse(JSON.stringify(value))); // NEW: optional fields must never produce non-JSON persisted state.
/** Optional encrypted references preserve plain-text compatibility and never act as access grants. */ // NEW
export function memberResourceReferences(value = []) { // NEW
    if (!Array.isArray(value) || value.length > 8) throw failure('Choose at most eight resource links.'); // NEW
    return value.map(item => { if (!item || Object.keys(item).some(key => !['label', 'reference'].includes(key)) || typeof item.label !== 'string' || !item.label.trim() || item.label.length > 160) throw failure('Invalid resource link.'); return { label: item.label.trim(), reference: globalThis.TrellisEventsCore.reference(item.reference) }; }); // NEW
} // NEW
async function optional(filename) { return readJson(filename, LIMITS.record).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); } // NEW
/** Keep canonical protected JSON and unchanged-content detection while sharing durable publication. */ // CHANGE
async function persistJson(filename, value, beforeCommit) { // CHANGE
    const text = jsonText(value); // CHANGE
    try { if (await readBounded(filename, LIMITS.record) === text) { beforeCommit(); return; } } catch (error) { if (!['ENOENT', 'INPUT_LIMIT'].includes(error.code)) throw error; } // CHANGE
    await writeAtomic(filename, text, { directoryMode: 0o700, beforeCommit }); // CHANGE
} // CHANGE
const rootState = state => ({ ...(state.memberMessagingProtocol ? { memberMessagingProtocol: state.memberMessagingProtocol } : {}), memberMessagesRoot: state.memberMessagesRoot || null, memberConversations: state.memberConversations || [] }); // CHANGE

/** Mirror only newly addressed index nodes. An unchanged root costs no lifetime archive traversal. */ // NEW
async function mirrorArchive(source, destination, root, immutable) { // NEW
    if (!root || source === destination) return;
    async function copy(kind, address, depth = 0) {
        if (depth > 64 || !/^[a-f0-9]{64}$/.test(address)) throw failure('Invalid message archive address.');
        const relative = path.join('archive', kind, address + '.json'), target = path.join(destination, relative);
        try { await fs.access(target); return; } catch (error) { if (error.code !== 'ENOENT') throw error; }
        const raw = await readBounded(path.join(source, relative), LIMITS.record), value = JSON.parse(raw);
        if (digest(raw) !== address || canonical(value) !== raw) throw failure('Message archive verification failed.');
        if (kind === 'index') {
            if (value.kind === 'branch') for (const [, child] of value.children) await copy('index', child, depth + 1);
            else if (value.kind === 'bucket') for (const [, child] of value.entries) await copy('heads', child);
            else throw failure('Invalid message archive index.');
        }
        await immutable(target, raw, { canonicalText: true });
    }
    await copy('index', root);
} // NEW

export function createMemberHubService({ identities, library, communities, exchange, directory: storageDirectory, protect, unprotect, now = Date.now, notify = () => {}, onError = () => {}, onDiagnostic = () => {} }) { // CHANGE: source health diagnostics contain no private source details.
    const events = new EventEmitter(), contexts = new Map(), snapshots = new Map(), cursors = new Map(), discoveries = new Map(), adoptionTickets = new Map(), unavailable = new Set(); // CHANGE
    const directoryProjects = new Map(); // NEW: bounded accepted-revision projections, scoped to the viewing identity.
    const discoveryTasks = new Map(), diagnostics = new Map(), discoveryRetryMs = 30000; let summaryRevision = 0; // CHANGE: failed discovery shares one bounded background retry per identity.
    let local, loading, queue = Promise.resolve(), polling, stopped = false, savedText, alertScope; const alerted = new Map(); // CHANGE
    const file = path.join(storageDirectory, 'outbox.json'); // CHANGE
    const work = createServiceWork('Member messages'); // CHANGE
    const atomic = (filename, value) => persistJson(filename, value, work.assertActive); // CHANGE
    const immutable = (filename, value, options = {}) => writeImmutable(filename, options.canonicalText ? value : canonical(value), { ...options, canonicalText: true, directoryMode: 0o700, beforeCommit: work.assertActive }); // CHANGE
    const run = operation => { const next = work.track(() => queue.then(() => { work.assertActive(); return operation(); })); queue = next.catch(() => {}); return next; }; // CHANGE
    async function load() {
        if (!loading) loading = (async () => {
            const saved = await optional(file); local = saved ? JSON.parse(await unprotect(saved.sealed)) : { version: 1, owners: {} };
            if (local.version !== 1 || !local.owners || typeof local.owners !== 'object') throw failure('Invalid protected messaging state.'); savedText = saved ? jsonText(local) : undefined; // CHANGE
        })();
        await loading;
    }
    const owner = id => local.owners[id] ||= { groups: {}, outbox: {}, read: {}, muted: {}, desktop: false };
    async function persist() { const text = jsonText(local); if (text === savedText) return; const encoded = { version: 1, sealed: await protect(text) }; if (Buffer.byteLength(jsonText(encoded)) > LIMITS.record) throw failure('The submitted message queue is full. Let pending messages finish before sending more.'); await atomic(file, encoded); savedText = text; } // CHANGE
    const terminalFile = (identityId, id) => path.join(storageDirectory, 'operations', digest(identityId), digest(safeId(id)) + '.json'); // CHANGE
    async function terminal(identityId, id) { const saved = await optional(terminalFile(identityId, id)); if (!saved) return null; const value = JSON.parse(await unprotect(saved.sealed)); if (value.identityId !== identityId || value.operationId !== id) throw failure('Invalid protected operation receipt.'); return value; } // NEW
    async function finishCompleted(identityId, data) { // NEW: completed operations leave the active outbox and remain point-addressable.
        for (const job of Object.values(data.outbox).filter(job => ['accepted', 'cancelled'].includes(job.state))) {
            const receipt = { identityId, operationId: job.id, state: job.state, messageId: job.messageId, groupKey: job.groupKey, conversationId: job.conversationId, action: job.action, acceptedAt: job.acceptedAt, authorizationHash: job.authorizationHash || null, editSession: job.editSession, editUntil: job.editUntil }; // CHANGE
            if (!await terminal(identityId, job.id)) await atomic(terminalFile(identityId, job.id), { version: 1, sealed: await protect(jsonText(receipt)) });
            delete data.outbox[job.id];
        }
    } // NEW
    /** Invalidate before notifying renderers, including when an external source changes inside the cache window. */ // CHANGE
    function changed() { if (stopped) return; summaryRevision++; snapshots.clear(); events.emit('status'); } // CHANGE
    /** Deduplicate source transitions locally; private scope keys never enter the diagnostic payload. */ // CHANGE
    function sourceHealth(identityId, source, phase, error, scope = '') { // CHANGE
        if (stopped) return; // CHANGE
        const key = canonical([identityId, source, phase, scope]), previous = diagnostics.get(key); // CHANGE
        const code = error === undefined ? undefined : /^[A-Z][A-Z0-9_]{0,80}$/.test(error?.code || '') ? error.code : 'SOURCE_INCOMPLETE'; // CHANGE
        if (previous === code) return; // CHANGE
        if (code === undefined) diagnostics.delete(key); // CHANGE
        else { if (diagnostics.size >= 64 && !diagnostics.has(key)) diagnostics.delete(diagnostics.keys().next().value); diagnostics.set(key, code); } // CHANGE
        try { onDiagnostic({ source, phase, code: code || 'SOURCE_RECOVERED' }); } catch (_) { /* A logging callback must not affect source availability. */ } // CHANGE
    } // CHANGE
    function cursor(value) { const id = crypto.randomUUID(); if (cursors.size >= 128) cursors.delete(cursors.keys().next().value); cursors.set(id, { ...value, expires: now() + 300000 }); return id; } // NEW
    async function session(input = {}) {
        await identities.requireSession(); const current = identities.session();
        if (!current || input.expectedIdentityId && input.expectedIdentityId !== current.identityId) throw failure('Your identity changed. Reopen Member hub.', 'MEMBER_IDENTITY_CHANGED');
        await load(); return { identityId: current.identityId, generation: current.generation };
    }
    function current(captured) { work.assertActive(); const value = identities.session(); if (value?.identityId !== captured.identityId || value.generation !== captured.generation) throw failure('Your identity changed. Reopen Member hub.', 'MEMBER_IDENTITY_CHANGED'); }
    const cacheKey = (identityId, groupKey) => identityId + ':' + groupKey;
    const mirrorDirectory = (identityId, key) => path.join(identities.metadataRoot(identityId), 'member-messages', safeId(key));

    /** Personal read/mute state and ciphertext archives synchronize only to this identity's approved devices. */ // NEW
    async function personalMetadata(identityId) { // NEW
        if (typeof identities.state !== 'function') return;
        const identity = await identities.state(identityId), native = await identities.transport(identityId), endpoint = await native.communities.endpoint(), data = owner(identityId), base = identities.metadataRoot(identityId);
        await atomic(path.join(base, 'member-device-endpoints', endpoint.payload.deviceId + '.json'), endpoint);
        for (const device of identity.devices || []) {
            if (!device.syncthingId || !device.sharingPublicKey) continue;
            const preferences = await optional(path.join(base, 'member-preferences', safeId(device.syncthingId) + '.json'));
            if (preferences?.payload?.identityId === identityId && preferences.payload.kind === 'member-preferences' && verifyRecord(preferences, device.sharingPublicKey)) {
                const p = preferences.payload; data.preferenceClock = Math.max(data.preferenceClock || 0, p.clock || 0); data.muteVersions ||= {};
                for (const [id, value] of Object.entries(p.read || {})) if (/^[a-f0-9]{64}$/.test(id) && Number.isSafeInteger(value) && value >= 0) data.read[id] = Math.max(data.read[id] || 0, value);
                for (const [id, version] of Object.entries(p.muteVersions || {})) if (/^[a-f0-9]{64}$/.test(id) && Number.isSafeInteger(version.clock) && typeof version.value === 'boolean') {
                    const old = data.muteVersions[id]; if (!old || version.clock > old.clock || version.clock === old.clock && String(version.deviceId) > String(old.deviceId)) { data.muteVersions[id] = version; data.muted[id] = version.value; }
                }
            }
            const received = await optional(path.join(base, 'member-group-index', device.syncthingId + '.json'));
            if (received?.payload?.identityId !== identityId || received.payload.kind !== 'member-group-index' || !verifyRecord(received, device.sharingPublicKey) || !Array.isArray(received.payload.groups)) continue;
            for (const saved of received.payload.groups) {
                if (memberGroupKey(saved.group) !== saved.key) continue;
                const old = data.groups[saved.key];
                if (!old || old.archiveOnly && saved.at > old.at) {
                    const archive = createMemberMessageArchive({ directory: mirrorDirectory(identityId, saved.key), writeImmutable: immutable });
                    try { await archive.assertRoot(saved.state.memberMessagesRoot); data.groups[saved.key] = { ...saved, canSend: false, archiveOnly: true }; } catch (_) { /* Ciphertext dependencies may arrive after the personal index. */ }
                }
            }
        }

        // Paired-device archive requests are separate from project peer folders and cannot broaden another identity's access. // NEW
        for (const device of identity.devices || []) {
            if (!device.syncthingId || !device.sharingPublicKey) continue;
            const request = await optional(path.join(base, 'member-archive-requests', safeId(device.syncthingId) + '.json'));
            if (request?.payload?.identityId !== identityId || request.payload.kind !== 'member-archive-request' || !verifyRecord(request, device.sharingPublicKey)) continue;
            const p = request.payload, saved = data.groups[p.groupKey]; if (!saved || !Array.isArray(p.messageIds) || p.messageIds.length > MEMBER_PAGE_SIZE) continue;
            const target = await optional(path.join(base, 'member-device-endpoints', device.syncthingId + '.json')); if (!target || !verifyRecord(target, device.sharingPublicKey)) continue;
            const mirror = mirrorDirectory(identityId, saved.key), archive = createMemberMessageArchive({ directory: mirror, writeImmutable: immutable });
            const conversation = (await archive.lookup(saved.state.memberMessagesRoot, memberKeys.conversation(p.conversationId))).head;
            if (!conversation || conversation.participants && !conversation.participants.includes(identityId)) continue;
            const source = contexts.get(cacheKey(identityId, saved.key))?.daemon || native, ownEndpoint = await source.communities.endpoint();
            const envelopes = []; // NEW
            for (const id of p.messageIds) { safeId(id); const message = (await archive.lookup(saved.state.memberMessagesRoot, memberKeys.message(id))).head; if (message && !message.deleted && message.conversationId === p.conversationId) envelopes.push(message.envelope); } // CHANGE
            if (p.includeName && conversation.name) envelopes.push(conversation.name.envelope); // NEW: paired devices use the identity's frozen conversation head.
            for (const envelope of envelopes) { // CHANGE
                const message = { envelope }; // CHANGE
                const hash = digest(canonical(message.envelope)), destination = path.join(mirror, 'grants', hash, device.syncthingId + '.json'); if (await optional(destination)) continue;
                const ownGrant = await optional(path.join(mirror, 'grants', hash, ownEndpoint.payload.deviceId + '.json'));
                const grant = await source.communities.memberGrant(message.envelope, target, ownGrant); if (grant) await atomic(destination, grant);
            }
        }
    } // NEW
    /** Publish the refreshed cutoff in this poll, including on devices with no project folders. */ // NEW
    async function publishGroupIndex(identityId) { // NEW
        if (typeof identities.state !== 'function') return;
        const native = await identities.transport(identityId), endpoint = await native.communities.endpoint();
        const index = await native.communities.sign({ kind: 'member-group-index', identityId, groups: Object.values(owner(identityId).groups).filter(group => !group.archiveOnly) });
        await atomic(path.join(identities.metadataRoot(identityId), 'member-group-index', endpoint.payload.deviceId + '.json'), index);
    } // NEW
    async function writePreferences(identityId) { // NEW
        const data = owner(identityId), native = await identities.transport(identityId), endpoint = await native.communities.endpoint();
        const record = await native.communities.sign({ kind: 'member-preferences', identityId, clock: data.preferenceClock || 0, read: data.read, muteVersions: data.muteVersions || {} });
        await atomic(path.join(identities.metadataRoot(identityId), 'member-preferences', endpoint.payload.deviceId + '.json'), record);
    } // NEW

    /** Collect verified contexts while recording source health without exposing private source details. */ // CHANGE
    async function collectDiscovery(identityId) { // CHANGE
        const result = { complete: true, items: [] }; // CHANGE
        let entries = []; // CHANGE
        try { entries = await library.catalog(identityId); sourceHealth(identityId, 'project-discovery', 'catalog'); } // CHANGE
        catch (error) { result.complete = false; sourceHealth(identityId, 'project-discovery', 'catalog', error); } // CHANGE
        for (const entry of entries) { // CHANGE
            if (!entry.shareId) continue;
            try {
                const source = await library.communitySource(identityId, entry.diagramId); if (!source) { sourceHealth(identityId, 'project-discovery', 'context', undefined, entry.diagramId); continue; } // CHANGE
                const ctx = await source.daemon.communities.memberContext({ shareId: entry.shareId });
                result.items.push({ ...ctx, name: entry.name || entry.projectName || entry.diagramId, daemon: source.daemon, route: { kind: 'project', diagramId: entry.diagramId, shareId: entry.shareId }, commit: intent => source.daemon.communities.memberContext({ shareId: entry.shareId, intent }) });
                sourceHealth(identityId, 'project-discovery', 'context', undefined, entry.diagramId); // CHANGE
            } catch (error) { result.complete = false; sourceHealth(identityId, 'project-discovery', 'context', error, entry.diagramId); } // CHANGE
        }
        try { const found = await communities.memberContexts(identityId); if (found.complete === false) result.complete = false; sourceHealth(identityId, 'community-discovery', 'context', found.complete === false ? null : undefined); for (const ctx of found) result.items.push({ ...ctx, route: { kind: 'community', communityId: ctx.group.id } }); } catch (error) { result.complete = false; sourceHealth(identityId, 'community-discovery', 'context', error); } // CHANGE
        for (const parent of [...result.items]) { // NEW: accepted conversations are distinct from the community's shared conversation.
            if (parent.group.kind !== 'community' || !parent.state.offerInquiryProtocol) continue;
            const endpoint = await parent.daemon.communities.endpoint();
            for (const row of inquiryInbox(parent.state, identityId, endpoint)) if (row.status === 'accepted') {
                try { result.items.push(inquiryContext(parent, row.id)); } catch (error) { onError(error); }
            }
        }
        for (const ctx of result.items) { // CHANGE
            const key = memberGroupKey(ctx.group); // CHANGE
            try { await adopt(identityId, ctx); sourceHealth(identityId, 'group-synchronization', 'adopt', undefined, key); } // CHANGE
            catch (error) { result.complete = false; sourceHealth(identityId, 'group-synchronization', 'adopt', error, key); } // CHANGE
        } // CHANGE
        return result; // CHANGE
    } // CHANGE
    /** Share scans and cache incomplete results until the worker retry or an explicit refresh. */ // CHANGE
    async function discover(identityId, force = false) { // CHANGE
        const pending = discoveryTasks.get(identityId); if (pending) return pending.promise; // CHANGE
        const previous = discoveries.get(identityId); if (!force && previous) return previous; // CHANGE
        const attempt = {}; // CHANGE: invalidation fences a scan already awaiting a source.
        attempt.promise = collectDiscovery(identityId).then(result => { // CHANGE
            work.assertActive(); result.at = now(); // CHANGE: retry delay starts at completion.
            if (!attempt.invalidated) { discoveries.set(identityId, result); if (previous && previous.complete !== result.complete) changed(); } // CHANGE
            return result; // CHANGE
        }); // CHANGE
        discoveryTasks.set(identityId, attempt); // CHANGE
        try { return await attempt.promise; } finally { if (discoveryTasks.get(identityId) === attempt) discoveryTasks.delete(identityId); } // CHANGE
    }

    /** Only source-verified current membership advances a personal archive; departure freezes its last root. */ // NEW
    async function adopt(identityId, ctx) {
        const key = memberGroupKey(ctx.group), person = ctx.members.find(member => member.id === identityId), existing = owner(identityId).groups[key];
        const ticketKey = cacheKey(identityId, key), ticket = (adoptionTickets.get(ticketKey) || 0) + 1; adoptionTickets.set(ticketKey, ticket); // NEW
        contexts.set(cacheKey(identityId, key), ctx);
        if (!person) { if (existing && !existing.archived) { existing.archived = true; existing.canSend = false; existing.at = now(); } return; } // CHANGE
        const own = await ctx.daemon.communities.endpoint();
        const canSend = person.devices.some(device => device.deviceId === own.payload.deviceId && device.publicKey === own.payload.publicKey);
        const mirror = mirrorDirectory(identityId, key);
        await atomic(path.join(ctx.directory, 'endpoints', own.payload.deviceId + '.json'), own); // NEW
        if (existing && !existing.archived && existing.state.memberMessagesRoot === (ctx.state.memberMessagesRoot || null) && canonical(existing.members) === canonical(ctx.members) && existing.canSend === canSend) return; // CHANGE
        await mirrorArchive(ctx.directory, mirror, ctx.state.memberMessagesRoot, immutable); // CHANGE
        if (adoptionTickets.get(ticketKey) !== ticket) return; // NEW: a slow old mirror cannot replace a newer source observation.
        const value = { key, group: ctx.group, name: ctx.name || existing?.name || ctx.group.id, members: ctx.members, state: rootState(ctx.state), route: ctx.route, archived: false, canSend, at: now(), deviceId: own.payload.deviceId };
        owner(identityId).groups[key] = value;
        // Paired devices receive ciphertext and signed archive cutoffs, never another person's identity folder. // NEW
        const snapshot = await ctx.daemon.communities.sign({ kind: 'member-archive', identityId, value });
        await atomic(path.join(mirror, 'snapshots', own.payload.deviceId + '.json'), snapshot);
        await atomic(path.join(ctx.directory, 'endpoints', own.payload.deviceId + '.json'), own);
    }

    /** Pin the two approved endpoints, even after the listing leaves public search. */ // NEW
    function inquiryContext(parent, id) {
        const scope = inquiryScope(parent.state, parent.entry.genesisHash, id, parent.directory);
        const row = parent.state.offerInquiries[id];
        const available = inquiryOffer(parent.state, row.offerId, row.publisher)?.revision === row.revision;
        return { ...parent, ...scope, route: { kind: 'offer-inquiry', communityId: parent.entry.id, id },
            name: available ? 'Offer inquiry' : 'Offer inquiry · Offer changed or withdrawn',
            commit: async intent => {
                // The directory coordinator returns the entire accepted community snapshot.
                // Resolve the updated two-party archive before mirroring or issuing grants.
                const accepted = await parent.commit(intent, id);
                return inquiryScope(accepted.state, parent.entry.genesisHash, id, parent.directory);
            } };
    }
    /** Re-resolve a registered group without scanning the user's entire library. */ // NEW
    async function refreshContext(identityId, saved) {
        let ctx;
        if (saved.route.kind === 'project') {
            const source = await library.communitySource(identityId, saved.route.diagramId); if (!source) return null;
            const value = await source.daemon.communities.memberContext({ shareId: saved.route.shareId });
            ctx = { ...value, name: saved.name, daemon: source.daemon, route: saved.route, commit: intent => source.daemon.communities.memberContext({ shareId: saved.route.shareId, intent }) };
        } else {
            const old = contexts.get(cacheKey(identityId, saved.key));
            if (!old?.entry) { const previous = discoveries.get(identityId); await discover(identityId, !previous || previous.complete); return contexts.get(cacheKey(identityId, saved.key)); } // CHANGE: an unresolved community must respect the incomplete-discovery retry delay.
            const value = await old.daemon.communities.current({ entry: old.entry, operation: 'memberContext' });
            ctx = { ...old, ...value }; // CHANGE
            if (saved.route.kind === 'offer-inquiry') {
                const parent = contexts.get(cacheKey(identityId, memberGroupKey(value.group)));
                if (!parent) throw failure('Refresh the inquiry source.', 'MEMBER_OFFLINE');
                ctx = inquiryContext({ ...parent, ...value }, saved.route.id);
            }
        }
        await adopt(identityId, ctx); return ctx;
    }
    async function endpoints(ctx, participants) {
        const selected = ctx.members.filter(person => !participants || participants.includes(person.id)), result = [];
        if (ctx.group.kind === 'offer-inquiry') return selected.flatMap(person => person.devices.map(device => device.endpoint)); // NEW
        for (const person of selected) for (const device of person.devices) {
            const record = await optional(path.join(ctx.directory, 'endpoints', safeId(device.deviceId) + '.json'));
            if (record?.payload?.deviceId === device.deviceId && record.payload.publicKey === device.publicKey && verifyRecord(record, device.publicKey)) result.push(record);
        }
        return result;
    }

    /** One replaceable request/receipt per device avoids enumerating lifetime submitted operations. */ // NEW
    async function acceptRequests(ctx) {
        if (!ctx.owner || !ctx.available) return;
        for (const device of ctx.members.flatMap(person => person.devices)) {
            const filename = path.join(ctx.directory, 'requests', safeId(device.deviceId) + '.json'), intent = await optional(filename);
            if (!intent || intent.payload?.authorDeviceId !== device.deviceId || !verifyRecord(intent, device.publicKey)) continue;
            const receiptFile = path.join(ctx.directory, 'receipts', device.deviceId + '.json'), prior = await optional(receiptFile), requestHash = digest(canonical(intent));
            if (prior?.payload?.requestHash === requestHash && verifyRecord(prior, ctx.coordinator.publicKey)) continue;
            let receipt;
            try {
                if (intent.payload.version === 4 && Array.isArray(intent.payload.attachments)) { // NEW: wait for independent replicated objects before accepting the message.
                    for (const [index, hash] of intent.payload.attachments.slice(0, 6).entries()) await readPhoto(ctx.directory, hash, index % 2 === 1);
                }
                work.assertActive(); const value = await ctx.commit(intent); ctx.state = value.state; // CHANGE
                receipt = { kind: 'member-delivery', operationId: intent.payload.operationId, requestHash, state: 'accepted' };
            } catch (error) { // CHANGE: handoff and missing transport dependencies are pending, never terminal rejections.
                if (['COORDINATOR_UNAVAILABLE', 'COORDINATOR_HANDOFF_PENDING', 'MEMBER_OFFLINE', 'ABORT_ERR', 'EXCHANGE_ARCHIVE_PENDING', 'ENOENT'].includes(error.code)) { onError(error); continue; }
                receipt = { kind: 'member-delivery', operationId: intent.payload.operationId, requestHash, state: 'rejected', reason: error.message };
            }
            await atomic(receiptFile, await ctx.daemon.communities.sign(receipt));
        }
    }

    /** A participant, including a locked background device, can rewrap keys for an eligible history reader. */ // NEW
    async function historyKeys(ctx, identityId) {
        const self = ctx.members.find(member => member.id === identityId); if (!self) return;
        const archive = createMemberMessageArchive({ directory: ctx.directory, writeImmutable: immutable });
        for (const device of ctx.members.flatMap(person => person.devices)) {
            const request = await optional(path.join(ctx.directory, 'key-requests', safeId(device.deviceId) + '.json'));
            if (!request || !verifyRecord(request, device.publicKey) || request.payload.kind !== 'member-key-request' || request.payload.deviceId !== device.deviceId) continue;
            const p = request.payload, target = ctx.members.find(person => person.devices.some(item => item.deviceId === device.deviceId)), endpoint = await optional(path.join(ctx.directory, 'endpoints', device.deviceId + '.json'));
            if (!target || !endpoint || !verifyRecord(endpoint, device.publicKey) || !Array.isArray(p.messageIds) || p.messageIds.length > MEMBER_PAGE_SIZE) continue;
            const conversation = (await archive.lookup(ctx.state.memberMessagesRoot || null, memberKeys.conversation(p.conversationId))).head;
            if (!conversation || conversation.participants && (!conversation.participants.includes(identityId) || !conversation.participants.includes(target.id))) continue;
            const envelopes = []; // NEW
            for (const id of p.messageIds) { safeId(id); const message = (await archive.lookup(ctx.state.memberMessagesRoot, memberKeys.message(id))).head; if (message && !message.deleted && message.conversationId === conversation.id) envelopes.push(message.envelope); } // CHANGE
            if (p.includeName && conversation.name) envelopes.push(conversation.name.envelope); // NEW
            for (const envelope of envelopes) { // CHANGE
                const message = { envelope }; // CHANGE
                const address = digest(canonical(message.envelope)), targetFile = path.join(ctx.directory, 'grants', address, device.deviceId + '.json');
                if (await optional(targetFile)) continue;
                const selfEndpoint = await ctx.daemon.communities.endpoint(), ownGrant = await optional(path.join(ctx.directory, 'grants', address, selfEndpoint.payload.deviceId + '.json')); // NEW
                const grant = await ctx.daemon.communities.memberGrant(message.envelope, endpoint, ownGrant); if (grant) await atomic(targetFile, grant); // CHANGE
            }
        }
    }

    /** The immutable body is retained during uncertainty; fresh envelopes can follow an explicit rejection. */ // NEW
    async function deliver(identityId, job, ctx) {
        if (job.state === 'accepted' || job.state === 'rejected' || job.state === 'cancelled' || !ctx?.available) return;
        const me = ctx.members.find(person => person.id === identityId), endpoint = await ctx.daemon.communities.endpoint();

        const archive = createMemberMessageArchive({ directory: ctx.directory, writeImmutable: immutable });
        const outcome = (await archive.lookup(ctx.state.memberMessagesRoot || null, memberKeys.operation(job.id))).head;
        if (outcome) { job.state = 'accepted'; job.acceptedAt = outcome.acceptedAt; job.editSession = outcome.editSession; job.editUntil = outcome.editUntil; job.text = undefined; job.photos = undefined; job.base = undefined; job.name = undefined; job.nameBase = undefined; return; } // CHANGE
        if (!me?.devices.some(device => device.deviceId === endpoint.payload.deviceId)) { job.state = 'rejected'; job.reason = 'Project/community or device access was removed.'; return; } // CHANGE: an accepted outcome remains accepted even when membership was subsequently removed.
        const receipt = await optional(path.join(ctx.directory, 'receipts', endpoint.payload.deviceId + '.json'));
        if (job.intent && receipt?.payload?.operationId === job.id && receipt.payload.requestHash === digest(canonical(job.intent)) && verifyRecord(receipt, ctx.coordinator.publicKey)) {
            if (receipt.payload.state === 'accepted') { job.receiptAccepted = true; job.acceptedAt = receipt.payload.acceptedAt; return; } // CHANGE: keep a sent placeholder until its accepted history dependencies arrive.
            if (/recipients changed/.test(receipt.payload.reason || '')) job.intent = null;
            else { job.state = 'rejected'; job.reason = receipt.payload.reason; return; }
        }
        if (!job.intent) {
            const recipients = await endpoints(ctx, job.participants); if (!recipients.length) return;
            if (['send', 'edit'].includes(job.action)) { // CHANGE
                if (!job.base) job.base = await ctx.daemon.communities.seal({ text: job.text, ...(job.photos?.length ? { version: 2, photos: job.photos } : {}), ...(job.references?.length ? { references: job.references } : {}) }, [endpoint], 'member-chat-' + job.conversationId); // CHANGE
                job.envelope = await ctx.daemon.communities.memberRecipients(job.base, recipients);
            }
            if (job.name !== undefined) { // NEW
                if (!job.nameBase) job.nameBase = await ctx.daemon.communities.seal({ name: job.name }, [endpoint], 'member-name-' + job.conversationId); // NEW
                job.nameEnvelope = await ctx.daemon.communities.memberRecipients(job.nameBase, recipients); // NEW
            } // NEW
            job.intent = await ctx.daemon.communities.sign({ kind: 'member-message-intent', version: job.protocol || 1, ...(job.photos?.length ? { attachments: job.photos.flatMap(photo => [photo.dataUrl.hash, photo.thumbnail.hash]) } : {}), operationId: job.id, groupKey: job.groupKey, conversationId: job.conversationId, participants: job.participants, identityId, authorDeviceId: endpoint.payload.deviceId, membershipEpoch: job.membershipEpoch || 0, deviceMembershipEpoch: job.deviceMembershipEpoch || 0, messageId: job.messageId, action: job.action, expectedVersion: job.expectedVersion ?? null, ...(job.protocol === 2 ? { sessionId: job.sessionId, windowId: job.windowId } : {}), ...(job.nameEnvelope ? { nameEnvelope: job.nameEnvelope, expectedNameVersion: job.expectedNameVersion ?? null } : {}), ...(['send', 'edit'].includes(job.action) ? { envelope: job.envelope } : {}) }); // CHANGE
            job.state = 'sending'; await persist();
        }
        await atomic(path.join(ctx.directory, 'requests', endpoint.payload.deviceId + '.json'), job.intent);
        await acceptRequests(ctx);
    }

    async function tick() {
        await load(); if (stopped) return; const before = jsonText(local), sourceBefore = [...contexts.values()].map(ctx => (ctx.state.headHash || ctx.state.hash || ctx.state.memberMessagesRoot || '') + ':' + (ctx.state.changeReviews?.revision || 0)).join(':'); // CHANGE
        const availabilityBefore = [...unavailable].sort().join(':'); // NEW
        const active = identities.session(); if (active) { owner(active.identityId); const previous = discoveries.get(active.identityId); await discover(active.identityId, !!previous && !previous.complete && now() - previous.at >= discoveryRetryMs); } // CHANGE: only the background worker automatically retries incomplete discovery.
        for (const [identityId, data] of Object.entries(local.owners)) {
            try { await personalMetadata(identityId); unavailable.delete(identityId + ':personal'); sourceHealth(identityId, 'personal-metadata', 'synchronize'); } catch (error) { unavailable.add(identityId + ':personal'); sourceHealth(identityId, 'personal-metadata', 'synchronize', error); } // CHANGE
            for (const saved of Object.values(data.groups)) {
                try {
                    const key = cacheKey(identityId, saved.key), ctx = await refreshContext(identityId, saved); if (!ctx) { if (!saved.archived) unavailable.add(key); sourceHealth(identityId, 'group-synchronization', 'refresh', saved.archived ? undefined : null, saved.key); continue; } // CHANGE
                    if (ctx.available || ctx.availabilityReason === 'sharing-paused') unavailable.delete(key); else if (!saved.archived) unavailable.add(key); // CHANGE: intentional project pauses are excluded checks, not aggregate failures.
                    if (ctx.availabilityReason === 'sharing-paused') { sourceHealth(identityId, 'group-synchronization', 'refresh', { code: 'SOURCE_EXCLUDED' }, saved.key); continue; } // CHANGE: cached chat rows remain readable, but fresh intake and delivery wait for resume.
                    await acceptRequests(ctx); await historyKeys(ctx, identityId);
                    const job = Object.values(data.outbox).find(item => item.groupKey === saved.key && ['queued', 'sending'].includes(item.state));
                    if (job) await deliver(identityId, job, ctx);
                    sourceHealth(identityId, 'group-synchronization', 'refresh', ctx.available || saved.archived ? undefined : null, saved.key); // CHANGE
                } catch (error) { // CHANGE
                    sourceHealth(identityId, 'group-synchronization', 'refresh', error.code === 'MEMBER_ACCESS_REMOVED' || saved.archived ? undefined : error, saved.key); if (error.code === 'MEMBER_ACCESS_REMOVED') unavailable.delete(cacheKey(identityId, saved.key)); else if (!saved.archived) unavailable.add(cacheKey(identityId, saved.key)); // CHANGE
                    if (error.code === 'MEMBER_ACCESS_REMOVED') {
                        if (!saved.archived) saved.at = now(); saved.archived = true; saved.canSend = false; // CHANGE
                        for (const job of Object.values(data.outbox).filter(job => job.groupKey === saved.key)) { if (job.state === 'queued') { job.state = 'rejected'; job.reason = 'Access was removed before delivery.'; } else if (job.state === 'sending') job.reason = 'Access changed before delivery could be confirmed.'; } // CHANGE
                    }
                }
            }
            await finishCompleted(identityId, data); // NEW
            await publishGroupIndex(identityId); // NEW
        }
        if (active && owner(active.identityId).desktop) { // NEW: a fresh opt-in/session establishes a baseline instead of announcing backlog.
            const scope = active.identityId + ':' + active.generation, arrivals = [];
            for (const saved of Object.values(owner(active.identityId).groups)) for (const row of await chatRows(active, saved)) {
                const version = row.incomingVersion || 0, prior = alerted.get(row.id); // CHANGE: own echoes do not announce incoming chat.
                if (scope === alertScope && version > (prior || 0) && row.unread && !row.muted && !row.archived) arrivals.push(row);
                alerted.set(row.id, version);
            }
            for (const saved of Object.values(owner(active.identityId).groups)) for (const row of changeReviewRows(active, saved)) { const version = row.incomingVersion, prior = alerted.get(row.id); if (scope === alertScope && prior === undefined && row.unread) arrivals.push(row); alerted.set(row.id, version); } // CHANGE: one desktop alert per editor/batch, including partial batches whose summary later grows.
            alertScope = scope; if (arrivals.length) notify({ identityId: active.identityId, generation: active.generation, groupKey: arrivals[0].groupKey, ...(arrivals[0].kind === 'change-rejection' ? { workflow: arrivals[0] } : { conversationId: arrivals[0].id }) }); // CHANGE
        } else { alertScope = null; alerted.clear(); }
        const sourceAfter = [...contexts.values()].map(ctx => (ctx.state.headHash || ctx.state.hash || ctx.state.memberMessagesRoot || '') + ':' + (ctx.state.changeReviews?.revision || 0)).join(':'); // NEW
        if (jsonText(local) !== before || sourceAfter !== sourceBefore || [...unavailable].sort().join(':') !== availabilityBefore) { await persist(); snapshots.clear(); changed(); } // CHANGE
    }
    function poll() { if (!polling && !stopped) polling = run(tick).catch(onError).finally(() => { polling = null; }); return polling; }

    async function groupFor(captured, key) {
        safeId(key); await discover(captured.identityId); current(captured);
        const saved = owner(captured.identityId).groups[key]; if (!saved) throw failure('This project or community is unavailable.'); return saved;
    }
    /** Resolve fresh authority before exposing directory information or selecting recipients. */ // NEW
    async function currentGroup(captured, key) { // NEW
        try { // NEW
            const saved = await groupFor(captured, key), ctx = await refreshContext(captured.identityId, saved); current(captured); // NEW
            if (!ctx || owner(captured.identityId).groups[key].archived || !ctx.members.some(person => person.id === captured.identityId)) throw failure('Current project or community membership is required.', 'MEMBER_ACCESS_REMOVED'); // NEW
            return { saved: owner(captured.identityId).groups[key], ctx }; // NEW
        } catch (error) { if (error.code === 'MEMBER_ACCESS_REMOVED') for (const cache of directoryProjects.keys()) if (cache.startsWith(captured.identityId + ':')) directoryProjects.delete(cache); throw error; } // NEW
    } // NEW
    /** Cache parsed document facts by accepted revision; never fetch an unjoined project. */ // NEW
    function directoryProject(captured, ctx) { // NEW
        const key = cacheKey(captured.identityId, memberGroupKey(ctx.group)), revision = jsonText([ctx.state.memberDirectoryMemberships || {}, ctx.members]); // CHANGE
        const old = directoryProjects.get(key); if (old?.revision === revision && old.xml === ctx.state.xml) return old.value; // CHANGE: unrelated messages do not invalidate document statistics.
        const value = projectDirectory(ctx.state, { id: ctx.group.id, name: ctx.name || ctx.group.id }, now()); // NEW
        if (directoryProjects.size >= 128) directoryProjects.delete(directoryProjects.keys().next().value); directoryProjects.set(key, { revision, xml: ctx.state.xml, value }); return value; // CHANGE
    } // NEW
    async function directorySnapshot(captured, key) { // NEW
        const { saved, ctx } = await currentGroup(captured, key), projects = new Map(); // NEW
        if (ctx.group.kind === 'project') projects.set(ctx.group.id, directoryProject(captured, ctx)); // NEW
        else { // NEW
            const state = ctx.state.state || ctx.state; // NEW
            for (const garden of state.gardens) { // NEW
                const proof = state.evidence.get(garden.anchor.shareId)?.payload; // NEW
                if (!proof?.members.some(member => member.identityId === captured.identityId)) continue; // NEW
                const project = Object.values(owner(captured.identityId).groups).find(item => item.group.kind === 'project' && item.group.id === garden.anchor.diagramId && !item.archived); // NEW
                if (!project) continue; // NEW
                try { const fresh = await currentGroup(captured, project.key); projects.set(garden.anchor.diagramId, directoryProject(captured, fresh.ctx)); } catch (error) { current(captured); onError(error); } // NEW
            } // NEW
        } // NEW
        current(captured); return memberDirectorySnapshot({ ...ctx, key: saved.key, name: saved.name }, projects, captured.identityId); // NEW
    } // NEW
    async function directory(input = {}) { // NEW
        const captured = await session(input), value = await directorySnapshot(captured, input.groupKey), rows = filterDirectory(value, input); // NEW
        const filter = jsonText([input.query || '', input.projectId || '', input.sort || 'name', input.direction || 'asc']); let offset = 0; // NEW
        if (input.after) { const position = cursors.get(input.after); if (!position || position.expires < now() || position.identityId !== captured.identityId || position.generation !== captured.generation || position.groupKey !== input.groupKey || position.kind !== 'directory' || position.filter !== filter || position.revision !== value.revision) throw failure('The member directory changed. Refresh to continue.', 'MEMBER_INVALID_CURSOR'); offset = position.offset; } // NEW
        const selectedRows = rows.slice(offset, offset + MEMBER_PAGE_SIZE).map(({ profile, profileRevision, ownership, ...row }) => ({ ...row, avatar: profile?.avatar || null })); // NEW
        const next = offset + selectedRows.length < rows.length ? cursor({ ...captured, kind: 'directory', groupKey: input.groupKey, revision: value.revision, filter, offset: offset + selectedRows.length }) : null; // NEW
        current(captured); return { ...value, identityId: captured.identityId, memberIds: value.rows.map(row => row.id), rows: selectedRows, total: value.rows.length, filteredTotal: rows.length, next }; // NEW
    } // NEW
    async function memberDetails(input) { // NEW
        const captured = await session(input), value = await directorySnapshot(captured, input.groupKey), member = value.rows.find(row => row.id === input.memberId); // NEW
        if (!member) throw failure('This person is no longer a current member.'); current(captured); return { identityId: captured.identityId, groupKey: value.groupKey, member, coverage: value.coverage }; // NEW
    } // NEW
    /** Decryption follows the existing frozen root and grant paths; names never enter plaintext metadata. */ // NEW
    async function conversationName(captured, saved, head) { // NEW
        if (!head?.name) return { name: '', nameVersion: 0, namePending: false }; // NEW
        if (!head.participants?.includes(captured.identityId)) throw failure('Private conversation access is required.'); // NEW
        const ctx = contexts.get(cacheKey(captured.identityId, saved.key)), daemon = ctx?.daemon || await identities.transport(captured.identityId), endpoint = await daemon.communities.endpoint(); // NEW
        const hash = digest(canonical(head.name.envelope)), mirror = mirrorDirectory(captured.identityId, saved.key), filename = path.join(mirror, 'grants', hash, endpoint.payload.deviceId + '.json'); // NEW
        const grant = await optional(filename) || (ctx && await optional(path.join(ctx.directory, 'grants', hash, endpoint.payload.deviceId + '.json'))); // NEW
        if (grant) await atomic(filename, grant); // NEW
        let name = '', namePending = false; // NEW
        try { const body = await daemon.communities.memberOpen(head.name.envelope, grant); current(captured); if (body) name = memberConversationName(body.name); else namePending = true; } catch (error) { current(captured); onError(error); namePending = true; } // NEW
        return { name, nameVersion: head.name.version, namePending, renamedBy: saved.members.find(person => person.id === head.name.author)?.name || head.name.author, renamedAt: head.name.at }; // NEW
    } // NEW
    async function chatRows(captured, saved) {
        const archive = createMemberMessageArchive({ directory: mirrorDirectory(captured.identityId, saved.key), writeImmutable: immutable }), rows = [];
        for (const id of saved.state.memberConversations || []) {
            const head = (await archive.lookup(saved.state.memberMessagesRoot, memberKeys.conversation(id))).head; if (!head || head.participants && !head.participants.includes(captured.identityId)) continue;
            const incomingVersion = Math.max(head.incoming[captured.identityId] || 0, ...Object.entries(head.activity || {}).filter(([author]) => author !== captured.identityId).map(([, version]) => version)), unread = incomingVersion > (owner(captured.identityId).read[id] || 0), muted = !!owner(captured.identityId).muted[id]; // CHANGE
            const names = (head.participants || []).filter(id => id !== captured.identityId).map(id => saved.members.find(member => member.id === id)?.name || id);
            const named = await conversationName(captured, saved, head); // NEW
            rows.push({ id, kind: 'conversation', groupKey: saved.key, label: named.name || (head.participants ? names.join(', ') : 'Shared conversation'), participantLabel: names.join(', '), ...named, participants: head.participants, at: head.at, incomingVersion, unread, muted, needsAction: false, archived: saved.archived }); // CHANGE
        }
        if (saved.group.kind === 'offer-inquiry') { // NEW: no shared channel or new participants in this scope.
            const participants = saved.members.map(member => member.id).sort();
            if (!rows.length && !saved.archived) rows.push({ id: memberConversationId(saved.group, participants), kind: 'conversation',
                groupKey: saved.key, label: saved.name, participants, unread: false, at: saved.at });
            for (const row of rows) row.label = saved.name;
            return rows;
        }
        const shared = memberConversationId(saved.group); if (!saved.archived && !rows.some(row => row.id === shared)) rows.unshift({ id: shared, kind: 'conversation', groupKey: saved.key, label: 'Shared conversation', participants: null, unread: false, at: 0 });
        const ctx = contexts.get(cacheKey(captured.identityId, saved.key)); // NEW
        if (ctx?.state.offerInquiryProtocol && !saved.archived) {
            const endpoint = await ctx.daemon.communities.endpoint();
            for (const row of inquiryInbox(ctx.state, captured.identityId, endpoint)) {
                if (row.status !== 'pending' || row.publisher !== captured.identityId) continue;
                const text = await introductionText(ctx, row);
                current(captured);
                rows.push({ id: row.id, requestId: row.requestId, kind: 'offer-inquiry', groupKey: saved.key,
                    label: 'Offer inquiry', detail: text || 'Introduction unavailable.', readable: !!text,
                    available: row.available, needsAction: true, at: saved.at });
            }
        }
        return rows;
    }
    // An unreadable introduction must still be dismissible and blockable.
    async function introductionText(ctx, row) {
        try {
            const body = await ctx.daemon.communities.open(row.introduction, row.introduction.payload.channelId);
            if (typeof body?.text === 'string' && body.text.trim() && body.text.length <= 1000) return body.text;
        } catch { return null; }
        return null;
    }
    /** Sign on the addressed publisher device. Peers deliver the decision to the active coordinator. */ // NEW
    async function answerInquiry(input) {
        const captured = await session(input), { ctx } = await currentGroup(captured, input.groupKey);
        if (ctx.group.kind !== 'community' || !['accept','decline','block'].includes(input.action)) throw failure('Invalid inquiry decision.');
        const endpoint = await ctx.daemon.communities.endpoint();
        const row = inquiryInbox(ctx.state, captured.identityId, endpoint).find(item => item.id === input.id);
        if (!row || row.publisher !== captured.identityId || row.status !== 'pending' || row.requestId !== input.requestId ||
            input.action === 'accept' && (!row.available || !await introductionText(ctx, row))) throw failure('This inquiry changed. Refresh Messages.');
        current(captured);
        const decision = await ctx.daemon.communities.sign({ version: 1, kind: 'offer-inquiry', action: input.action, id: crypto.randomUUID(),
            requestId: row.requestId, communityId: ctx.entry.id, anchor: ctx.entry.genesisHash, publisher: row.publisher,
            requester: row.requester, offerId: row.offerId, endpoint });
        current(captured);
        let state = 'queued';
        if (ctx.owner) state = (await ctx.inquire(decision)).status;
        else await atomic(path.join(ctx.directory, 'inquiry-decisions', row.id + '.json'), decision);
        current(captured); changed();
        return { state };
    }

    /** Accepted review notices are visible only to their original, currently authorized editor. */ // NEW
    function changeReviewRows(captured, saved) { // NEW
        const ctx = contexts.get(cacheKey(captured.identityId, saved.key)); if (saved.archived || saved.group.kind !== 'project' || !ctx?.state?.xml) return []; // NEW
        const user = inspectDiagram(ctx.state.xml).store.users?.find(item => item.portableIdentityId === captured.identityId && !item.disabled); if (!user) return []; // NEW
        return (ctx.state.changeReviews?.notifications || []).filter(item => item.userId === user.id).map(item => { const [pageId, scopeCellId] = JSON.parse(item.items[0]?.key || '["",""]'); return { id: 'change-rejection:' + saved.key + ':' + item.id + ':' + user.id, kind: 'change-rejection', groupKey: saved.key, label: 'Changes rejected', detail: item.reviewerName + ': ' + (item.reason || 'No reason provided'), unread: !item.readAt, needsAction: false, incomingVersion: item.decisionIds.length, at: item.at, route: { diagramId: saved.group.id, notificationId: item.id, pageId, scopeCellId } }; }); // NEW
    } // NEW

    /** Existing domain services retain authority; this adapter supplies stable routing and attention metadata. */ // NEW
    async function workflowRows(captured) {
        const rows = [], data = owner(captured.identityId); let complete = true;
        for (const saved of Object.values(data.groups)) {
            rows.push(...changeReviewRows(captured, saved)); // NEW
            const ctx = contexts.get(cacheKey(captured.identityId, saved.key)); if (saved.archived || !ctx || saved.group.kind !== 'project') continue;
            const document = inspectDiagram(ctx.state.xml), pageId = cell => document.document.pages.find(page => page.doc === cell?.node.ownerDocument)?.container?.getAttribute('id') || '', user = document.store.users.find(user => user.portableIdentityId === captured.identityId && !user.disabled);
            if (!user) continue;
            const scopes = document.cells.filter(cell => ['garden_module', 'team_module', 'task_module', 'garden_bed', 'gardenBed', 'is_garden_bed'].some(name => cell.node.getAttribute(name) === '1') || ['KANBAN_BOARD', 'MAIN_KANBAN_BOARD'].includes(cell.node.getAttribute('board_key')) || cell.node.getAttribute('roadmap_type') === 'board' || /(?:^|;)module=1(?:;|$)/.test(cell.node.getElementsByTagName('mxCell')[0]?.getAttribute('style') || '')).filter(cell => managesCommunityScope(document, user, cell)); // NEW
            saved.canManageAccess = scopes.length > 0 || !!user.admin; saved.manageableScopes = scopes.map(cell => ({ id: cell.id, pageId: document.document.pages.find(page => page.doc === cell.node.ownerDocument)?.container?.getAttribute('id') || '', label: cell.node.getAttribute('label') || cell.node.getAttribute('garden_name') || cell.id })); // CHANGE
            for (const request of Object.values(ctx.state.coordination?.requests || {})) { // NEW
                const requester = document.store.users.find(item => item.id === request.userId && !item.disabled); // NEW
                const member = requester && ctx.members.some(person => person.id === requester.portableIdentityId && person.devices.some(device => device.deviceId === request.deviceId)); // NEW
                if (user.admin && request.status === 'pending' && member) rows.push({ id: 'coordination:' + saved.key + ':' + request.id, kind: 'coordination', groupKey: saved.key, label: 'Backup eligibility request', detail: (requester.name || 'A member') + ' requests coordination for their computer.', needsAction: true, unread: false, at: request.at, route: { diagramId: saved.group.id, itemId: request.id } }); // NEW
            } // NEW
            for (const request of document.store.accessRequests || []) {
                const cell = document.cells.find(cell => cell.id === request.scopeCellId);
                if (request.status === 'pending' && cell && managesCommunityScope(document, user, cell)) rows.push({ id: 'access:' + saved.key + ':' + request.id, kind: 'access', groupKey: saved.key, label: 'Access request', detail: (request.requesterName || document.store.users.find(person => person.id === request.requesterUserId)?.name || 'A member') + ' requested access to ' + (request.scopeLabel || 'this project'), needsAction: true, unread: false, at: request.createdAt, route: { diagramId: saved.group.id, itemId: request.id, scopeCellId: request.scopeCellId, pageId: pageId(cell) } });
            }
            for (const message of document.store.accessMessages || []) if (message.requesterUserId === user.id && !message.dismissedAt) rows.push({ id: 'response:' + saved.key + ':' + message.id, kind: 'access', groupKey: saved.key, label: 'Access ' + message.decision, detail: message.scopeLabel || '', unread: !message.readAt, needsAction: false, at: message.createdAt, route: { diagramId: saved.group.id, itemId: message.id, scopeCellId: message.scopeCellId, pageId: pageId(document.cells.find(cell => cell.id === message.scopeCellId)) } });
            for (const cell of document.cells.filter(cell => (document.store.projectOwnership === 1 ? user.admin : cell.node.getAttribute('trellis_owner_user_id') === user.id) && cell.node.hasAttribute('trellis_reference_proposals_json'))) { // NEW
                const log = JSON.parse(cell.node.getAttribute('trellis_reference_proposals_json'));
                for (const proposal of log.requests || []) {
                    const decided = new Set((log.decisions || []).filter(decision => decision.proposalId === proposal.id).flatMap(decision => (decision.items || [])));
                    if ((proposal.changes || []).some(change => !decided.has(change.entityId))) rows.push({ id: 'reference:' + saved.key + ':' + proposal.id, kind: 'reference', groupKey: saved.key, label: 'Reference proposal', detail: proposal.note || 'Planting defaults need review.', needsAction: true, at: proposal.at || 0, route: { diagramId: saved.group.id, scopeCellId: cell.id, itemId: proposal.id, pageId: pageId(cell) } });
                }
            } // NEW
        }
        try {
            const page = await exchange.inbox({ expectedIdentityId: captured.identityId }); current(captured); let exchangeComplete = page.complete === true; // CHANGE
            let next = page; const known = new Set();
            for (let count = 0; count < 100 && next; count++) {
                exchangeComplete &&= next.complete === true; // CHANGE: every page contributes to source completeness.
                for (const item of next.rows || []) {
                    if (known.has(item.id)) continue; known.add(item.id);
                    const group = Object.values(data.groups).find(group => item.communityId && group.group.kind === 'community' && group.group.id === item.communityId) || Object.values(data.groups).find(group => item.diagramId && group.group.kind === 'project' && group.group.id === item.diagramId); // CHANGE: names never select a project or community.
                    rows.push({ id: 'exchange:' + item.id, kind: 'exchange', groupKey: group?.key || 'exchange', label: item.type === 'enrollment' ? 'CSA enrollment' : 'Seed agreement', detail: item.status || item.update || '', unread: item.unread > 0, needsAction: !!item.action, at: item.at, route: { agreementId: item.id } });
                }
                if (!next.next) break; next = await exchange.inbox({ after: next.next, expectedIdentityId: captured.identityId }); current(captured);
                if (count === 99 && next) exchangeComplete = false; // CHANGE: a capped aggregate cannot claim a complete attention count.
            }
            complete &&= exchangeComplete; sourceHealth(captured.identityId, 'exchange-activity', 'inbox', exchangeComplete ? undefined : null); // CHANGE
        } catch (error) { current(captured); complete = false; sourceHealth(captured.identityId, 'exchange-activity', 'inbox', error); } // CHANGE
        try {
            const result = await communities.listRequests(); current(captured);
            if (result.complete === false) complete = false; sourceHealth(captured.identityId, 'community-requests', 'list', result.complete === false ? null : undefined); // CHANGE
            for (const item of result.requests || []) {
                const group = Object.values(data.groups).find(group => group.group.id === item.communityId);
                rows.push({ id: 'community-request:' + item.id, kind: 'community', groupKey: group?.key || 'communities', label: 'Community access request', detail: item.gardenName + ' · ' + item.status, needsAction: !!item.canDecide, unread: false, at: item.createdAt, route: { requestId: item.id } });
            }
        } catch (error) { current(captured); complete = false; sourceHealth(captured.identityId, 'community-requests', 'list', error); } // CHANGE
        return { rows, complete };
    }

    async function snapshot(captured, refresh = false) {
        const key = cacheKey(captured.identityId, String(captured.generation)), cached = snapshots.get(key); if (cached && !refresh && now() - cached.at < 3000) return cached;
        const revision = summaryRevision; // CHANGE: an invalidation during collection fences this cache write.
        const discovery = await discover(captured.identityId, refresh), data = owner(captured.identityId), items = [];
        for (const group of Object.values(data.groups)) items.push(...await chatRows(captured, group));
        const workflows = await workflowRows(captured); items.push(...workflows.rows); current(captured);
        const needs = row => !row.archived && (row.needsAction || row.unread && !row.muted), groups = Object.values(data.groups).map(group => ({ key: group.key, ...group.group, name: group.name, archived: group.archived, canSend: group.canSend, canManageAccess: !group.archived && !!group.canManageAccess, manageableScopes: group.manageableScopes || [], count: items.filter(item => item.groupKey === group.key && needs(item)).length })); // CHANGE
        for (const key of new Set(items.map(item => item.groupKey))) if (!groups.some(group => group.key === key)) groups.push({ key, name: key === 'exchange' ? 'Exchange & CSA' : 'Community requests', kind: 'community', count: items.filter(item => item.groupKey === key && needs(item)).length });
        const value = { at: now(), identityId: captured.identityId, groups, items: items.sort((a, b) => Number(!!b.needsAction) - Number(!!a.needsAction) || timestamp(b.at) - timestamp(a.at)), count: items.filter(needs).length, complete: discovery.complete && workflows.complete && ![...unavailable].some(key => key.startsWith(captured.identityId + ':')), canManageAccess: groups.some(group => group.canManageAccess) }; value.revision = digest(jsonText({ groups: value.groups, items: value.items, complete: value.complete })); // CHANGE
        if (revision === summaryRevision) snapshots.set(key, value); return value; // CHANGE
    }

    async function summary(input = {}) { const captured = await session(input), value = await snapshot(captured, !!input.refresh); current(captured); return { ...value, items: undefined }; } // NEW
    async function inbox(input = {}) { // NEW
        const captured = await session(input), value = await snapshot(captured, !!input.refresh); current(captured);
        let offset = 0;
        if (input.after) { const position = cursors.get(input.after); if (!position || position.expires < now() || position.identityId !== captured.identityId || position.generation !== captured.generation || position.groupKey !== input.groupKey || position.archived !== !!input.archived || position.revision !== value.revision) throw failure('The inbox changed. Refresh to continue.', 'MEMBER_INVALID_CURSOR'); offset = position.offset; } // CHANGE
        const selected = value.items.filter(item => (!input.groupKey || item.groupKey === input.groupKey) && !!item.archived === !!input.archived), rows = selected.slice(offset, offset + 30);
        let next = null; if (offset + rows.length < selected.length) next = cursor({ ...captured, groupKey: input.groupKey, archived: !!input.archived, revision: value.revision, offset: offset + rows.length }); // CHANGE
        return { ...value, items: undefined, rows, next };
    }
    async function members(input) { const captured = await session(input), saved = await groupFor(captured, input.groupKey); return saved.archived ? [] : saved.members.map(person => ({ id: person.id, name: person.name })); } // NEW
    async function startConversation(input) { // NEW
        const captured = await session(input), { saved } = await currentGroup(captured, input.groupKey); // CHANGE
        const participants = [...new Set([captured.identityId, ...(input.participants || [])])].sort();
        if (saved.archived || participants.some(id => !saved.members.some(person => person.id === id))) throw failure('Choose current members.');
        return { id: memberConversationId(saved.group, participants), participants };
    }

    /** A renderer can request a photo position only. Resolve the key and address from the current signed archive. */ // NEW
    async function conversationPhoto(captured, input) {
        const { ctx } = await currentGroup(captured, input.groupKey);
        const { id, index, thumbnail } = input.photo;
        if (!Number.isInteger(index) || index < 0 || index >= 3) throw failure('Invalid photo selection.');
        const archive = createMemberMessageArchive({ directory: ctx.directory, writeImmutable: immutable });
        const root = ctx.state.memberMessagesRoot;
        const { head: thread } = await archive.lookup(root, memberKeys.conversation(input.conversationId));
        const { head: message } = await archive.lookup(root, memberKeys.message(safeId(id)));
        if (!thread || thread.participants && !thread.participants.includes(captured.identityId) ||
            !message || message.deleted || message.conversationId !== input.conversationId) throw failure('Photo unavailable.');
        const daemon = ctx.daemon, endpoint = await daemon.communities.endpoint();
        const grantPath = path.join('grants', digest(canonical(message.envelope)), safeId(endpoint.payload.deviceId) + '.json');
        const grant = await optional(path.join(ctx.directory, grantPath)) || await optional(path.join(mirrorDirectory(captured.identityId, input.groupKey), grantPath));
        const body = await daemon.communities.memberOpen(message.envelope, grant);
        const reference = body?.photos?.[index]?.[thumbnail ? 'thumbnail' : 'dataUrl'];
        if (!reference || message.attachments?.[index * 2 + (thumbnail ? 1 : 0)] !== reference.hash) throw failure('Photo unavailable.');
        const object = await readPhoto(ctx.directory, reference.hash, !!thumbnail);
        const dataUrl = await photoWire.openPhoto(reference, object, !!thumbnail);
        const fresh = await currentGroup(captured, input.groupKey);
        if (fresh.ctx.state.memberMessagesRoot !== root) throw failure('The conversation changed. Retry the photo.');
        current(captured); return { dataUrl };
    }
    /** The archive root and opaque cursor bind paging to the identity and membership snapshot. */ // NEW
    const draft = createMessageDrafts({ directory: storageDirectory, protect, unprotect, wire: photoWire,
        submitted: (id, revision) => owner(id).outbox[revision] || terminal(id, revision) });
    async function messageDraft(input) {
        const captured = await session(input);
        return run(async () => {
            const saved = await groupFor(captured, input.groupKey);
            const audience = input.participants ?? null;
            if (saved.archived || !saved.canSend || input.conversationId !== memberConversationId(saved.group, audience) ||
                audience && !audience.includes(captured.identityId)) throw failure('Draft access requires a writable conversation.');
            const result = await draft(captured.identityId, saved.key, input.conversationId, input.change, () => current(captured));
            current(captured);
            return result;
        });
    }
    async function conversation(input) { // NEW
        const captured = await session(input), saved = await groupFor(captured, input.groupKey), archive = createMemberMessageArchive({ directory: mirrorDirectory(captured.identityId, saved.key), writeImmutable: immutable });
        safeId(input.conversationId); let before;
        if (input.photo) return conversationPhoto(captured, input); // NEW
        if (input.after) { const position = cursors.get(input.after); if (!position || position.expires < now() || position.identityId !== captured.identityId || position.generation !== captured.generation || position.conversationId !== input.conversationId) throw failure('The conversation changed. Reopen its latest page.', 'MEMBER_INVALID_CURSOR'); before = position.before; } // CHANGE: immutable ordinals remain pageable while unrelated conversations receive messages.
        const page = await archive.page(saved.state.memberMessagesRoot, input.conversationId, before);
        const participants = page.head?.participants ?? input.participants ?? null;
        if (input.conversationId !== memberConversationId(saved.group, participants) || participants && !participants.includes(captured.identityId)) throw failure('Private conversation access is required.');
        const named = await conversationName(captured, saved, page.head); // NEW
        const ctx = contexts.get(cacheKey(captured.identityId, saved.key)), daemon = ctx?.daemon || await identities.transport(captured.identityId), endpoint = await daemon.communities.endpoint(), rows = [], missing = [], known = new Set(page.messages.map(message => message.id)), updates = []; // CHANGE
        if (Number.isSafeInteger(input.sinceVersion) && input.sinceVersion >= 0) for (const change of page.head?.recentChanges || []) if (change.version > input.sinceVersion && !known.has(change.id)) { const message = (await archive.lookup(saved.state.memberMessagesRoot, memberKeys.message(change.id))).head; if (message && !updates.some(item => item.id === message.id)) updates.push(message); } // NEW
        for (const message of [...page.messages, ...updates]) { // CHANGE
            let text = '', references = [], photoCount = 0; // CHANGE
            if (!message.deleted) {
                const hash = digest(canonical(message.envelope)), mirror = mirrorDirectory(captured.identityId, saved.key), grant = await optional(path.join(mirror, 'grants', hash, endpoint.payload.deviceId + '.json')) || (ctx && await optional(path.join(ctx.directory, 'grants', hash, endpoint.payload.deviceId + '.json'))); // CHANGE
                if (grant) await atomic(path.join(mirror, 'grants', hash, endpoint.payload.deviceId + '.json'), grant); // NEW
                try { // CHANGE
                    const body = await daemon.communities.memberOpen(message.envelope, grant); current(captured);
                    if (body) {
                        if (message.attachments?.length) photoCount = photoWire.messageBody(body).photos.length;
                        text = photoCount && body.text === '' ? '' : memberText(body.text);
                        try { references = memberResourceReferences(body.references); } catch (_) { references = []; }
                    } else missing.push(message.id);
                } catch (error) { current(captured); onError(error); missing.push(message.id); }
            }
            rows.push({ id: message.id, ordinal: message.ordinal, author: message.author, authorName: saved.members.find(member => member.id === message.author)?.name || message.author, text, ...(references.length ? { references } : {}), ...(photoCount ? { photoCount } : {}), pendingHistory: missing.includes(message.id), acceptedAt: message.acceptedAt, editUntil: memberEditDeadline(message), editSession: message.editSession || null, version: message.version, deleted: message.deleted, edited: message.edited }); // CHANGE
        }
        if ((missing.length || named.namePending) && ctx && !saved.archived) await atomic(path.join(ctx.directory, 'key-requests', endpoint.payload.deviceId + '.json'), await daemon.communities.sign({ kind: 'member-key-request', deviceId: endpoint.payload.deviceId, conversationId: input.conversationId, messageIds: missing.slice(0, MEMBER_PAGE_SIZE), includeName: named.namePending })); // CHANGE
        if (missing.length || named.namePending) { // CHANGE: another paired device supplies only this identity's frozen received history and name.
            const personal = await identities.transport(captured.identityId), ownEndpoint = await personal.communities.endpoint();
            await atomic(path.join(identities.metadataRoot(captured.identityId), 'member-archive-requests', ownEndpoint.payload.deviceId + '.json'), await personal.communities.sign({ kind: 'member-archive-request', identityId: captured.identityId, groupKey: saved.key, conversationId: input.conversationId, messageIds: missing.slice(0, MEMBER_PAGE_SIZE), includeName: named.namePending })); // CHANGE
        } // NEW
        let next = null; if (page.next !== null) next = cursor({ ...captured, conversationId: input.conversationId, before: page.next }); // CHANGE
        const outbox = Object.values(owner(captured.identityId).outbox).filter(job => job.conversationId === input.conversationId && ['send', 'edit', 'delete'].includes(job.action) && !['accepted', 'cancelled'].includes(job.state)).map(job => ({ id: job.id, messageId: job.messageId, action: job.action, state: job.receiptAccepted ? 'accepted-pending' : job.state, text: job.text || '', reason: job.reason })); // CHANGE
        current(captured); // NEW: no decrypted page may cross a lock or identity change during history-key publication.
        const label = participants ? participants.filter(id => id !== captured.identityId).map(id => saved.members.find(member => member.id === id)?.name || id).join(', ') : 'Shared conversation'; // NEW
        return { identityId: captured.identityId, groupKey: saved.key, groupName: saved.name, label: named.name || label, participantLabel: label, ...named, conversationId: input.conversationId, participants, messages: rows.filter(message => known.has(message.id)), updates: rows.filter(message => !known.has(message.id)), latestOrdinal: page.head?.count || 0, historyReset: input.sinceVersion > 0 && input.sinceVersion < (page.head?.recentChanges?.[0]?.version || 0) - 1, next, version: page.head?.version || 0, readThrough: owner(captured.identityId).read[input.conversationId] || 0, archived: saved.archived, canSend: saved.canSend && !saved.archived, muted: !!owner(captured.identityId).muted[input.conversationId], outbox }; // CHANGE
    }

    async function submit(input, action, windowId) { // CHANGE
        const captured = await session(input);
        return run(async () => {
            current(captured); const saved = await groupFor(captured, input.groupKey);
            if (saved.archived || !saved.canSend) throw failure('Current membership and an approved device are required.');
            const participants = input.participants ?? null, conversationId = memberConversationId(saved.group, participants);
            if (conversationId !== input.conversationId || participants && !participants.includes(captured.identityId)) throw failure('Invalid conversation audience.');
            const name = input.name === undefined ? undefined : memberConversationName(input.name); // NEW
            if (name !== undefined && (!participants || !['send', 'rename'].includes(action)) || action === 'rename' && name === undefined) throw failure('Only private conversations can have a shared name.'); // NEW
            const hasPhotos = !!input.photos?.length; // NEW
            if (hasPhotos && (action !== 'send' || !Array.isArray(input.photos) || input.photos.length > 3)) throw failure('Send up to three photos in a new message.');
            const isSession = ['begin-edit', 'renew-edit', 'end-edit'].includes(action), protocol = hasPhotos ? 4 : action === 'rename' || name !== undefined ? 3 : isSession || action === 'edit' ? 2 : 1; // CHANGE
            const text = hasPhotos && input.text === '' ? '' : ['send', 'edit'].includes(action) ? memberText(input.text) : undefined, id = input.operationId || crypto.randomUUID(); safeId(id); // CHANGE
            const sessionId = action === 'begin-edit' ? id : input.sessionId; // CHANGE
            if (protocol === 2) { safeId(windowId); safeId(sessionId); } // CHANGE: window identity is injected by native IPC, never trusted from renderer payloads.
            const data = owner(captured.identityId), prior = data.outbox[id] || await terminal(captured.identityId, id), messageId = input.messageId || prior?.messageId || (['send', 'rename'].includes(action) ? crypto.randomUUID() : null); safeId(messageId); // CHANGE
            let references = memberResourceReferences(input.references === undefined && prior ? prior.references : input.references); // NEW
            let photos = prior?.photos; // NEW
            if (action === 'edit' && !prior) { // CHANGE: preserve the original attachment keys through text edits.
                const fresh = await currentGroup(captured, input.groupKey), mirror = mirrorDirectory(captured.identityId, saved.key), archive = createMemberMessageArchive({ directory: mirror, writeImmutable: immutable }), original = (await archive.lookup(fresh.saved.state.memberMessagesRoot, memberKeys.message(messageId))).head; // NEW
                if (!original || original.author !== captured.identityId) throw failure('Only the author can edit this message.'); // NEW
                const endpoint = await fresh.ctx.daemon.communities.endpoint(), hash = digest(canonical(original.envelope)), grant = await optional(path.join(mirror, 'grants', hash, endpoint.payload.deviceId + '.json')) || await optional(path.join(fresh.ctx.directory, 'grants', hash, endpoint.payload.deviceId + '.json')); // NEW
                const body = await fresh.ctx.daemon.communities.memberOpen(original.envelope, grant); current(captured); if (!body) throw failure('Wait for the original message history before editing.'); // CHANGE
                if (input.references === undefined) references = memberResourceReferences(body.references);
                if (original.attachments) photos = photoWire.messageBody(body).photos;
            } // NEW
            if (references.length && !['send', 'edit'].includes(action)) throw failure('Resource links belong to message text.'); // NEW
            const authorizationHash = digest(jsonText({ groupKey: saved.key, conversationId, messageId, participants, action, text: text ?? null, expectedVersion: input.expectedVersion ?? null, ...(references.length ? { references } : {}), ...(hasPhotos ? { photoHash: digest(jsonText(input.photos)) } : {}), ...(protocol >= 3 ? { name, expectedNameVersion: input.expectedNameVersion ?? null } : {}), ...(protocol === 2 ? { sessionId, windowId } : {}) })); // CHANGE
            if (prior) { if (prior.authorizationHash !== authorizationHash) throw failure('Operation ID was reused with different contents.'); await persist(); return { operationId: id, messageId, state: prior.state }; } // CHANGE
            if (hasPhotos) { // NEW: files must be durable before the outbox can reference their digests.
                const fresh = await currentGroup(captured, input.groupKey);
                const prepared = await photoWire.photoAssets(input.photos, conversationId);
                for (const [index, asset] of prepared.assets.entries()) {
                    current(captured); await storePhoto(fresh.ctx.directory, asset.hash, asset.value, index % 2 === 1);
                }
                photos = prepared.manifests;
            }
            if (action === 'rename') { // NEW
                const fresh = await currentGroup(captured, input.groupKey), archive = createMemberMessageArchive({ directory: fresh.ctx.directory, writeImmutable: immutable }), head = (await archive.lookup(fresh.ctx.state.memberMessagesRoot, memberKeys.conversation(conversationId))).head; // NEW
                if (!head?.participants?.includes(captured.identityId) || input.expectedNameVersion !== (head.name?.version || 0)) throw failure('The conversation name changed. Refresh before renaming.'); // NEW
            } else if (action !== 'send') { // CHANGE
                const archive = createMemberMessageArchive({ directory: mirrorDirectory(captured.identityId, saved.key), writeImmutable: immutable }), original = (await archive.lookup(saved.state.memberMessagesRoot, memberKeys.message(messageId))).head;
                if (!original || original.author !== captured.identityId || original.conversationId !== conversationId || original.deleted) throw failure('Only the author can change this message.');
                if (protocol === 2 && input.expectedVersion !== original.version) throw failure('The message changed. Open a fresh editor.'); // CHANGE
                if (action === 'begin-edit' && now() >= memberEditDeadline(original)) throw failure('The five-minute editing window expired.'); // CHANGE
            }
            const author = saved.members.find(person => person.id === captured.identityId), ctx = contexts.get(cacheKey(captured.identityId, saved.key)), endpoint = await (ctx?.daemon || await identities.transport(captured.identityId)).communities.endpoint(), device = author.devices.find(device => device.deviceId === endpoint.payload.deviceId); // NEW
            if (protocol === 2 && !contexts.get(cacheKey(captured.identityId, saved.key))?.available) throw failure('Reconnect to the coordinator before editing.', 'MEMBER_OFFLINE'); // CHANGE
            data.outbox[id] = { id, groupKey: saved.key, conversationId, messageId, participants, action, text, ...(photos?.length ? { photos } : {}), ...(references.length ? { references } : {}), name, expectedNameVersion: input.expectedNameVersion, authorizationHash, protocol, sessionId, windowId, expectedVersion: input.expectedVersion, membershipEpoch: saved.group.kind === 'community' ? author.membershipEpoch || 0 : device?.membershipEpoch || 0, deviceMembershipEpoch: device?.membershipEpoch || 0, state: 'queued', createdAt: now() }; // CHANGE
            current(captured); try { await persist(); } catch (error) { delete data.outbox[id]; throw error; } changed(); queueMicrotask(() => void poll()); // CHANGE: Send succeeds only after the submitted operation is durable.
            if (action === 'send' && input.draftRevision === id) {
                // A failed cleanup must never turn a committed send into a new submission.
                await draft(captured.identityId, saved.key, conversationId, 'sweep', work.assertActive).catch(onError);
            }
            return { operationId: id, messageId, state: 'queued' };
        });
    }
    /** Wait outside the serialization queue so delivery can advance and immutable retries remain safe. */ // CHANGE
    async function confirmedEdit(input, action, windowId) { // CHANGE
        const captured = await session(input), submitted = await submit(input, action, windowId), started = performance.now();
        while (!stopped && performance.now() - started < MEMBER_EDIT_LEASE_MS) {
            current(captured); await poll(); current(captured);
            const job = owner(captured.identityId).outbox[submitted.operationId] || await terminal(captured.identityId, submitted.operationId);
            if (job?.state === 'accepted') {
                const saved = owner(captured.identityId).groups[input.groupKey];
                if (saved && !saved.archived) await refreshContext(captured.identityId, saved);
                current(captured);
                return { ...submitted, state: 'accepted', sessionId: job.editSession?.id, remainingMs: job.editSession?.remainingMs, expiresAt: job.editSession?.expiresAt, acceptedAt: job.acceptedAt };
            }
            if (job?.state === 'rejected' || job?.state === 'cancelled') throw failure(action === 'begin-edit' && /Invalid message intent/.test(job.reason || '') ? 'Update Trellis on the coordinator to enable paused message editing, then retry Edit.' : job.reason || 'The edit was cancelled.'); // CHANGE
            await new Promise(resolve => setTimeout(resolve, 100));
        }
        throw failure('Confirmation unavailable. Reconnect and retry the original edit.', 'MEMBER_OUTCOME_UNCERTAIN');
    } // CHANGE
    async function markRead(input) { // NEW
        const captured = await session(input), saved = await groupFor(captured, input.groupKey), archive = createMemberMessageArchive({ directory: mirrorDirectory(captured.identityId, saved.key), writeImmutable: immutable });
        const head = (await archive.lookup(saved.state.memberMessagesRoot, memberKeys.conversation(input.conversationId))).head;
        if (!head || head.participants && !head.participants.includes(captured.identityId) || !Number.isSafeInteger(input.through) || input.through < 0 || input.through > head.version) throw failure('Invalid conversation read position.');
        return run(async () => { current(captured); const data = owner(captured.identityId); if ((data.read[head.id] || 0) >= input.through) return { ok: true }; data.read[head.id] = input.through; await persist(); await writePreferences(captured.identityId); snapshots.clear(); changed(); return { ok: true }; }); // CHANGE
    }
    async function setMuted(input) { const captured = await session(input); await groupFor(captured, input.groupKey); safeId(input.conversationId); if (typeof input.muted !== 'boolean') throw failure('Invalid mute preference.'); return run(async () => { current(captured); const data = owner(captured.identityId), native = await identities.transport(captured.identityId), endpoint = await native.communities.endpoint(); data.preferenceClock = (data.preferenceClock || 0) + 1; data.muteVersions ||= {}; data.muteVersions[input.conversationId] = { value: input.muted, clock: data.preferenceClock, deviceId: endpoint.payload.deviceId }; data.muted[input.conversationId] = input.muted; await persist(); await writePreferences(captured.identityId); snapshots.clear(); changed(); return { muted: input.muted }; }); } // CHANGE
    async function cancelQueued(input) { const captured = await session(input); return run(async () => { current(captured); const data = owner(captured.identityId), job = data.outbox[input.operationId]; if (!job || !(job.state === 'rejected' || job.state === 'queued' && !job.intent)) throw failure('Check the original send outcome before changing this message.'); job.state = 'cancelled'; job.text = undefined; await finishCompleted(captured.identityId, data); await persist(); changed(); return { state: 'cancelled' }; }); } // CHANGE
    async function operationStatus(input) { const captured = await session(input), job = owner(captured.identityId).outbox[input.operationId]; if (!job) return await terminal(captured.identityId, input.operationId) || { state: 'unknown' }; return { state: job.receiptAccepted ? 'accepted' : job.state, reason: job.reason, messageId: job.messageId, acceptedAt: job.acceptedAt }; } // CHANGE
    async function notificationPreferences(input = {}) { const captured = await session(input); if (input.desktop !== undefined && typeof input.desktop !== 'boolean') throw failure('Invalid notification preference.'); return run(async () => { current(captured); const data = owner(captured.identityId); if (input.desktop !== undefined) data.desktop = input.desktop; await persist(); return { desktop: data.desktop }; }); } // NEW
    /** Membership/identity changes invalidate discovery too; Exchange updates use sourceChanged instead. */ // CHANGE
    function invalidate(identityId) { // CHANGE
        summaryRevision++; snapshots.clear(); // CHANGE
        if (identityId) discoveries.delete(identityId); else discoveries.clear(); // CHANGE
        for (const [id, attempt] of discoveryTasks) if (!identityId || id === identityId) attempt.invalidated = true; // CHANGE
        for (const key of directoryProjects.keys()) if (!identityId || key.startsWith(identityId + ':')) directoryProjects.delete(key); // CHANGE
    } // CHANGE
    /** Foreground Retry refreshes Exchange activity rather than only rereading its verified index. */ // CHANGE
    async function refresh(input) { // CHANGE
        const captured = await session(input); await run(tick); current(captured); // CHANGE
        let exchangeError; // CHANGE: an unavailable Exchange must not prevent the requested discovery attempt.
        if (exchange.refreshActivity) { // CHANGE
            try { const result = await exchange.refreshActivity(); current(captured); sourceHealth(captured.identityId, 'exchange-activity', 'refresh', result?.complete === false ? null : undefined); } // CHANGE
            catch (error) { current(captured); sourceHealth(captured.identityId, 'exchange-activity', 'refresh', error); exchangeError = error; } // CHANGE
        } // CHANGE
        const value = await summary({ expectedIdentityId: captured.identityId, refresh: true }); if (exchangeError) throw exchangeError; return value; // CHANGE
    } // CHANGE
    const api = { summary, inbox, members, directory, memberDetails, answerInquiry, renameConversation: input => submit(input, 'rename'), startConversation, conversation, send: input => submit(input, 'send'), edit: (input, windowId) => confirmedEdit(input, 'edit', windowId), beginEdit: (input, windowId) => confirmedEdit(input, 'begin-edit', windowId), renewEdit: (input, windowId) => confirmedEdit(input, 'renew-edit', windowId), endEdit: (input, windowId) => confirmedEdit(input, 'end-edit', windowId), remove: input => submit(input, 'delete'), markRead, setMuted, cancelQueued, operationStatus, notificationPreferences, poll, invalidate, sourceChanged: changed, refresh, onStatus: listener => { events.on('status', listener); return () => events.off('status', listener); }, stop: options => { stopped = true; return work.stop(options); } }; // CHANGE
    api.messageDraft = messageDraft;
    for (const name of Object.keys(api)) if (!['onStatus', 'invalidate', 'sourceChanged', 'stop'].includes(name)) { const action = api[name]; api[name] = (...args) => work.track(() => action(...args)); } // CHANGE: exported reads can also publish keys, endpoints and archives.
    return api; // CHANGE
} // NEW
