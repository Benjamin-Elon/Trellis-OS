/** Coordinator adapter for phone participants. The public carrier never decides domain permissions. */ // NEW
import fs from 'node:fs/promises';
import path from 'node:path';
import { canonical, digest, safeId, verifyRecord } from './trellis-share-protocol.js';
import { writeAtomic, writeImmutable } from './trellis-file-persistence.js';
import { verifyCommunityIdentity } from './trellis-community-membership.js';
import { createMemberMessageArchive, memberConversationId, memberKeys } from './trellis-member-messages.js';
import { deliveryId, exportPublicProof, publicationClaim } from './trellis-public-proof.js'; // CHANGE
import { randomBytes } from 'node:crypto'; // NEW
import { readPhoto, storePhoto } from './trellis-message-photos.js'; // NEW
import '../../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_Exchange_Core.js';
import { inquiryActor, inquiryInbox, inquiryOffer, inquiryScope } from './trellis-offer-inquiries.js'; // CHANGE

const read = filename => fs.readFile(filename, 'utf8').then(JSON.parse).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
const reject = message => { throw Error(message); };

/** A conversation head also contains the latest message envelope. Never include that in an index. */ // NEW
function header(head) {
    if (!head) return null;
    const { envelope, ...summary } = head;
    return summary;
}
const position = ctx => digest(canonical([ctx.state.clock, ctx.state.heads || [], ctx.state.memberMessagesRoot || null]));

/** Only project display fields from accepted member-visible advertisements. */ // NEW
export function mobileOffers(state) {
    const types = { offer: 'seed', want: 'wanted', program: 'csa' };
    return Object.values(state.exchangeListings || {}).filter(row => Object.hasOwn(types, row.type) && row.visible !== false).map(row => { // CHANGE
        const preview = state.publications?.[digest(canonical([state.community.id, row.id]))];
        const text = preview?.listed && preview.publisherIdentityId === (row.owner || row.operator) ? preview : null;
        return { id: row.id, offerId: row.id, communityId: state.community.id, type: types[row.type],
            title: row.title || row.name || text?.title || row.cropRef || row.id,
            description: row.description || text?.description || '', city: state.community.homeLocation?.name || row.area || '',
            cityId: state.community.homeLocation?.cityId || '', area: row.area || '', // NEW: use a catalog city for location ordering, never infer coordinates from a pickup address.
            ...(row.seeds != null ? { seeds: row.seeds } : {}), ...(row.terms?.kind ? { terms: globalThis.TrellisExchangeCore.seedTermsLabel(row.terms) } : {}) };
    });
}

/** A fixed HTTPS origin and device-protected coordinator capabilities are required in production. */ // NEW
export function createMobileGateway({ identities, communities, directory, baseUrl, protect, unprotect, fetch: fetcher = globalThis.fetch, allowLoopback = false, onError = () => {} }) {
    const origin = new URL(baseUrl);
    if (origin.username || origin.password || origin.search || origin.hash || origin.pathname !== '/' || origin.protocol !== 'https:' && !(allowLoopback && origin.protocol === 'http:' && ['127.0.0.1', '[::1]'].includes(origin.hostname))) throw Error('An HTTPS community service origin is required.');
    let running = null, closed = false, resumeAt = 0; // CHANGE
    const legacyPolls = new Map(); // NEW: keep pre-upgrade inboxes available without doubling routine traffic.
    async function http(relative, method = 'GET', value, capability) {
        if (performance.now() < resumeAt) throw Object.assign(Error('Waiting for community service capacity.'), { status: 429 }); // NEW
        const response = await fetcher(new URL(relative, origin), { method, redirect: 'error', signal: AbortSignal.timeout(20000), headers: { ...(value ? { 'Content-Type': 'application/json' } : {}), ...(capability ? { Authorization: 'Bearer ' + capability } : {}) }, ...(value ? { body: canonical(value) } : {}) });
        const text = await response.text(); if (text.length > 24 * 1024 * 1024) throw Error('Community response exceeds its limit.');
        const body = JSON.parse(text);
        if (response.status === 429 && Number.isInteger(body.retryAfter)) resumeAt = performance.now() + 1000 * Math.min(60, Math.max(1, body.retryAfter)); // NEW
        if (!response.ok) throw Object.assign(Error(body.error || 'Community service unavailable.'), { status: response.status });
        return body;
    }
    const retained = (identityId, id, area = '.') => path.join(directory, digest(identityId), area, digest(id) + '.json'); // CHANGE: a community name cannot move credentials into the expiring response cache.
    let cleanedIdentity, cleanedAt = 0;
    /** Failed POSTs can outlive their broker requests. Bound only recoverable reply caches, never source archives or tokens. */ // NEW
    async function cleanResponses(identityId) {
        if (identityId === cleanedIdentity && Date.now() - cleanedAt < 3600000) return;
        const root = path.join(directory, digest(identityId), 'responses');
        const files = await fs.readdir(root).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
        const rows = [];
        for (const name of files) {
            if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
            const file = path.join(root, name), { mtimeMs, size } = await fs.stat(file);
            rows.push({ file, mtimeMs, size });
        }
        let bytes = 0;
        for (const row of rows.sort((a, b) => b.mtimeMs - a.mtimeMs)) {
            bytes += row.size;
            if (Date.now() - row.mtimeMs >= 7 * 86400000 || bytes > 64 * 1024 * 1024) await fs.unlink(row.file);
        }
        cleanedAt = Date.now(); cleanedIdentity = identityId;
    }
    async function saved(identityId, id, area) { const value = await read(retained(identityId, id, area)); return value ? JSON.parse(await unprotect(value.sealed)) : null; } // CHANGE
    async function save(identityId, id, value, area) { const file = retained(identityId, id, area); await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 }); await writeAtomic(file, canonical({ sealed: await protect(canonical(value)) })); } // CHANGE

    /** Publish accepted consent and only its scoped verification dependencies. */ // NEW
    async function publish(identityId, ctx, publication, endpoint, renew = false) {
        const old = await saved(identityId, publication.id), position = [ctx.state.clock, digest(canonical(endpoint))]; // CHANGE
        if (!renew && old?.ownerNonce && canonical(old.position) === canonical(position) && Date.now() - old.at < 3600000) return old; // CHANGE: periodically renew proof freshness.
        const selection = publication.delivery ? {} : { publicationIds: [publication.id], ...(publication.offerId ? { listingIds: [publication.offerId], identityIds: [publication.publisherIdentityId] } : {}) }; // NEW
        const proof = await ctx.daemon.communities.current({ entry: ctx.entry, operation: 'proof', selection }), repository = await ctx.daemon.communities.proofRepositoryFor(ctx.entry);
        const { id, genesis, genesisHash, anchor } = ctx.entry; // NEW: local registration and invitation metadata never enter catalog proofs.
        const entry = { id, genesis, genesisHash, ...(anchor ? { anchor } : {}) };
        const bundle = await exportPublicProof(proof, entry, repository);
        const { challenge } = await http('/v1/catalog', 'POST', { kind: 'mobile-publication-challenge', publicationId: publication.id }); // NEW
        if (!challenge?.nonce) throw Error('Upgrade the community service to authenticate publication ownership.');
        const capability = !renew && old?.ownerNonce && old.position[1] === position[1] ? old.capability : randomBytes(32).toString('base64url');
        const request = { publicationId: publication.id, delivery: publication.delivery === true, entry, route: endpoint, ...bundle, challenge, capabilityHash: digest(capability) }; // CHANGE
        const ownership = await ctx.daemon.communities.sign(publicationClaim(request));
        const result = await http('/v1/catalog', 'POST', { ...request, ownership });
        if (result.ownerNonce !== challenge.nonce) throw Error('The community service did not confirm publication ownership.');
        const next = { capability, position, ownerNonce: result.ownerNonce, at: Date.now() }; await save(identityId, publication.id, next); return next; // CHANGE
    }
    async function endpoints(ctx, people) {
        const rows = [];
        for (const person of people) {
            const devices = [];
            for (const device of person.devices) {
                const endpoint = await read(path.join(ctx.directory, 'endpoints', safeId(device.deviceId) + '.json'));
                if (endpoint?.payload?.kind === 'community-endpoint' && endpoint.payload.deviceId === device.deviceId && endpoint.payload.publicKey === device.publicKey && verifyRecord(endpoint, device.publicKey)) devices.push({ ...device, endpoint });
            }
            rows.push({ id: person.id, name: person.name, membershipEpoch: person.membershipEpoch || 0, devices });
        }
        return rows;
    }
    function member(ctx, proof, request) {
        const binding = verifyCommunityIdentity(proof), person = ctx.members.find(person => person.id === binding.identityId), endpoint = request.payload.replyEndpoint;
        const approved = binding.devices.find(device => device.deviceId === endpoint.payload.deviceId && device.publicKey === endpoint.payload.publicKey);
        const pinned = ctx.state.explicitMembers?.[binding.identityId];
        if (!approved || !person?.devices.some(device => device.deviceId === approved.deviceId && device.publicKey === approved.publicKey) || pinned && pinned.genesisHash !== binding.genesisHash || !verifyRecord(request, approved.publicKey)) throw Object.assign(Error('Current community membership and device approval are required.'), { code: 'MEMBERSHIP_REMOVED' }); // CHANGE
        const source = binding.records.map(record => record.payload.device).find(device => device?.syncthingId === approved.deviceId && device.sharingPublicKey === approved.publicKey);
        if (source?.kind === 'android' && canonical(source.fieldExchangeKey) !== canonical(endpoint.payload.exchangeKey)) reject('The phone encryption key differs from its identity approval.');
        return person;
    }
    async function dispatch(identityId, ctx, request, body, capability) { // CHANGE
        if (body.version !== 1 || body.requestId !== request.payload.id || body.communityId !== ctx.entry.id || body.anchor !== ctx.entry.genesisHash) reject('This request belongs to another community.');
        const input = body.input || {};
        if (['inquiry', 'inquiry-inbox', 'inquiry-target'].includes(body.operation)) { // NEW: a public inquiry never calls membership admission.
            const endpoint = request.payload.replyEndpoint;
            const actor = inquiryActor(body.identityProof, endpoint);
            if (body.operation === 'inquiry-target') {
                const offer = inquiryOffer(ctx.state, input.offerId, input.publisher);
                const person = ctx.members.find(member => member.id === input.publisher);
                if (!offer || !person || person.id === actor.identityId) reject('Public offer unavailable.');
                const [publisher] = await endpoints(ctx, [person]);
                if (!publisher.devices.length) reject('Wait for the publisher to connect.');
                return { revision: offer.revision, endpoint: publisher.devices[0].endpoint };
            }
            if (body.operation === 'inquiry-inbox') { // CHANGE: derive unread positions from the authorized two-party archive.
                const rows = inquiryInbox(ctx.state, actor.identityId, endpoint);
                for (const row of rows) if (row.status === 'accepted') {
                    const scope = inquiryScope(ctx.state, ctx.entry.genesisHash, row.id, ctx.directory);
                    const archive = createMemberMessageArchive({ directory: scope.directory, writeImmutable });
                    const id = memberConversationId(scope.group, scope.participants);
                    const { head } = await archive.lookup(scope.state.memberMessagesRoot, memberKeys.conversation(id));
                    if (head) row.head = header(head);
                }
                return { rows };
            }
            const intent = input.intent?.payload;
            if (!ctx.inquire || !intent || intent.id !== body.requestId || canonical(intent.endpoint) !== canonical(endpoint) ||
                actor.identityId !== (intent.action === 'introduce' ? intent.requester : intent.publisher)) reject('Invalid inquiry signer.');
            return ctx.inquire(input.intent);
        }
        if (body.operation === 'leave') { // NEW: only a receipt is returned, including when a departure already took effect.
            const r = input.request?.payload;
            if (!ctx.admit || r?.kind !== 'community-departure' || r.id !== body.requestId || r.communityId !== ctx.entry.id ||
                r.communityAnchor !== ctx.entry.genesisHash || r.authorDeviceId !== request.payload.deviceId ||
                !verifyRecord(input.request, request.payload.replyEndpoint.payload.publicKey)) reject('Invalid community departure.');
            return { state: (await ctx.admit(input.request)).state };
        }
        if (body.operation === 'join' || body.operation === 'refresh-device') { // CHANGE
            if (input.request?.payload?.kind !== 'community-member-request') reject('Invalid community membership request.'); // NEW
            const refresh = body.operation === 'refresh-device';
            if (refresh !== (input.request?.payload?.purpose === 'device-refresh')) reject('Invalid device authorization operation.');
            const proof = verifyCommunityIdentity(input.request?.payload?.identityProof), device = proof.devices.find(device => device.deviceId === request.payload.deviceId);
            if (!device || device.publicKey !== request.payload.replyEndpoint.payload.publicKey || !verifyRecord(request, device.publicKey) || !verifyRecord(input.request, device.publicKey) || input.request.payload.communityId !== ctx.entry.id || input.request.payload.communityAnchor !== ctx.entry.genesisHash) reject('Invalid community membership request.');
            if (refresh) { // NEW: no garden or membership grant. A signed device addition can arrive ahead of desktop synchronization.
                if (!ctx.state.members.has(proof.identityId)) throw Object.assign(Error('Current community membership is required.'), { code: 'MEMBERSHIP_REMOVED' });
                const existing = ctx.state.explicitMembers?.[proof.identityId];
                if (existing?.genesisHash === proof.genesisHash && canonical(existing.records) === canonical(proof.records)) {
                    member(ctx, body.identityProof, request);
                    return { state: 'admitted' };
                }
                if (!ctx.admit) reject('Upgrade the coordinator to update paired phones.');
            }
            const result = ctx.admit ? await ctx.admit(input.request) : await communities.deliverMembershipRequest({ communityId: ctx.entry.id, request: input.request, at: input.request.payload.at || 0 }); // CHANGE
            return { state: result.state }; // CHANGE: never send the directory genesis or garden evidence in an admission acknowledgment.
        }
        function authorize(current) { // NEW: never use an inquiry credential to authorize a community operation.
            if (!input.inquiryId) return { person: member(current, body.identityProof, request), scope: current };
            if (!['message','conversation','photo-upload','photo-download'].includes(body.operation)) reject('Unauthorized inquiry operation.');
            const scope = inquiryScope(current.state, current.entry.genesisHash, input.inquiryId, current.directory);
            const row = current.state.offerInquiries[input.inquiryId], endpoint = request.payload.replyEndpoint;
            const actor = inquiryActor(body.identityProof, endpoint, body.identityProof.identityId === row.requester ? row.binding : undefined);
            const person = scope.members.find(item => item.id === actor.identityId && canonical(item.devices[0].endpoint) === canonical(endpoint));
            if (!person) reject('This inquiry is private.');
            if (['conversation','photo-download'].includes(body.operation) && input.conversationId !== memberConversationId(scope.group, scope.participants))
                reject('The inquiry audience is fixed.');
            return { person, scope };
        }
        const { person, scope } = authorize(ctx); // CHANGE
        // Share registration material only inside a verified, current desktop member's encrypted reply.
        if (body.operation === 'desktop-registration') {
            const binding = ctx.state.explicitMembers?.[person.id];
            const device = binding?.devices.find(row => row.deviceId === request.payload.deviceId);
            if (!ctx.available || !device || device.mobile || binding.genesisHash !== body.identityProof.genesisHash ||
                device.publicKey !== request.payload.replyEndpoint.payload.publicKey) reject('Desktop membership required.');
            const { id, genesisHash, genesis, anchor, initialEvidence, directoryDevices = [] } = ctx.entry;
            return { entry: { id, genesisHash, genesis, ...(anchor ? { anchor } : {}),
                ...(initialEvidence ? { initialEvidence } : {}),
                directoryDevices: [...new Set([ctx.coordinator.deviceId, ...directoryDevices])] } };
        }
        if (!input.inquiryId) { // NEW
            await fs.mkdir(path.join(ctx.directory, 'endpoints'), { recursive: true, mode: 0o700 });
            await writeAtomic(path.join(ctx.directory, 'endpoints', safeId(request.payload.deviceId) + '.json'), canonical(request.payload.replyEndpoint));
        }
        const archive = createMemberMessageArchive({ directory: scope.directory, writeImmutable }), root = scope.state.memberMessagesRoot; // CHANGE
        const audience = head => { if (head?.participants && !head.participants.includes(person.id)) reject('This conversation is private.'); };
        if (body.operation === 'context') return { member: true, membershipEpoch: ctx.state.memberMessageMemberships?.[person.id] || 0, group: ctx.group, name: ctx.name, members: await endpoints(ctx, ctx.members), protocol: ctx.state.memberMessagingProtocol || 1 }; // CHANGE
        if (body.operation === 'inbox') {
            const rows = [];
            for (const id of (ctx.state.memberConversations || []).slice(-1024)) {
                const { head } = await archive.lookup(root, memberKeys.conversation(id));
                if (head && (!head.participants || head.participants.includes(person.id))) rows.push(header(head)); // CHANGE
            }
            const shared = memberConversationId(ctx.group);
            if (!rows.some(row => row.id === shared || row.conversationId === shared)) rows.unshift({ id: shared, conversationId: shared, participants: null, count: 0, version: 0 });
            const previews = []; // NEW: a conversation head can retain a deleted or edited envelope. Resolve the current last ordinal instead.
            if (input.previews === 1) {
                let remaining = 256 * 1024;
                for (const row of rows.filter(row => row.count).sort((a, b) => b.at - a.at).slice(0, 16)) {
                    const { head: last } = await archive.lookup(root, memberKeys.ordinal(row.id, row.count));
                    if (!last || last.conversationId !== row.id) continue;
                    const item = { id: last.id, conversationId: row.id, version: last.version };
                    if (last.deleted) previews.push({ ...item, deleted: true });
                    else if (last.envelope?.payload.envelopes.some(wrap => wrap.deviceId === request.payload.deviceId)) {
                        const bytes = Buffer.byteLength(canonical(last.envelope));
                        if (bytes > remaining) continue;
                        remaining -= bytes;
                        previews.push({ ...item, envelope: last.envelope });
                    }
                }
            }
            return { group: ctx.group, rows, ...(previews.length ? { previews } : {}) };
        }
        if (body.operation === 'conversation') {
            safeId(input.conversationId); const page = await archive.page(root, input.conversationId, input.before); audience(page.head);
            if (!page.head && (input.conversationId !== memberConversationId(scope.group, input.participants || null) || input.participants && (!input.participants.includes(person.id) || input.participants.some(id => !scope.members.some(member => member.id === id))))) reject('This conversation is unavailable.'); // CHANGE
            const messages = [];
            for (const message of page.messages) {
                if (message.deleted) { // NEW: deletion tombstones must never carry envelopes or grants.
                    const { id, author, ordinal, acceptedAt, version } = message;
                    messages.push({ id, author, ordinal, acceptedAt, version, deleted: true });
                    continue;
                }
                const hash = digest(canonical(message.envelope)), ownGrant = await read(path.join(ctx.directory, 'grants', hash, safeId(ctx.coordinator.deviceId) + '.json'));
                const fresh = await currentContext(identityId, ctx); // NEW: never grant from an obsolete archive root or device list.
                if (position(fresh) !== position(ctx)) throw Object.assign(Error('History changed during delivery.'), { code: 'COMMUNITY_PENDING' });
                authorize(fresh); // CHANGE
                const grant = await ctx.daemon.communities.memberGrant(message.envelope, request.payload.replyEndpoint, ownGrant);
                messages.push({ ...message, ...(grant ? { grant } : {}) });
            }
            return { ...page, head: header(page.head), conversationId: input.conversationId, messages }; // CHANGE
        }
        const photoPath = hash => { // NEW
            if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) reject('Invalid photo address.'); // NEW
            return '/v1/catalog/' + request.payload.scopeId + '/blobs/' + hash; // NEW
        }; // NEW
        if (body.operation === 'photo-upload') { // NEW
            const hashes = input.hashes; // NEW
            if (!Array.isArray(hashes) || ![2,4,6].includes(hashes.length) || new Set(hashes).size !== hashes.length) reject('Choose up to three photos.'); // NEW
            const transfers = []; // NEW
            for (const hash of hashes) transfers.push(await http(photoPath(hash), 'POST', { authorize: 'upload' }, capability)); // NEW
            return { transfers }; // NEW
        } // NEW
        if (body.operation === 'photo-download') { // NEW
            const { head: message } = await archive.lookup(root, memberKeys.message(safeId(input.messageId))); // NEW
            const index = message?.attachments?.indexOf(input.hash) ?? -1; // NEW
            if (!message || message.deleted || index < 0 || message.conversationId !== input.conversationId) reject('Photo unavailable.'); // NEW
            const { head } = await archive.lookup(root, memberKeys.conversation(message.conversationId)); // NEW
            if (!head) reject('Photo unavailable.'); // NEW
            audience(head); // NEW
            const value = await readPhoto(scope.directory, input.hash, index % 2 === 1); // CHANGE
            await http(photoPath(input.hash), 'POST', value, capability); // NEW
            return http(photoPath(input.hash), 'POST', { authorize: 'download' }, capability); // NEW
        } // NEW
        if (body.operation === 'message') {
            if (input.intent?.payload?.identityId !== person.id || input.intent.payload.authorDeviceId !== request.payload.deviceId) reject('Message author differs from this request.');
            const intent = input.intent.payload; // NEW
            if (intent.version === 4) { // NEW
                if (!verifyRecord(input.intent, request.payload.replyEndpoint.payload.publicKey) || !Array.isArray(intent.attachments) || ![2,4,6].includes(intent.attachments.length)) reject('Invalid signed photos.'); // NEW
                for (const [index, hash] of intent.attachments.entries()) { // NEW
                    try { await readPhoto(scope.directory, hash, index % 2 === 1); } catch (error) { // CHANGE
                        if (error.code !== 'ENOENT') throw error; // NEW
                        const value = await http(photoPath(hash), 'GET', null, capability); // NEW
                        await storePhoto(scope.directory, hash, value, index % 2 === 1); // CHANGE
                    } // NEW
                } // NEW
            } // NEW
            const fresh = await currentContext(identityId, ctx); // NEW
            authorize(fresh); // CHANGE
            await fresh.commit(input.intent, input.inquiryId); return { state: 'accepted', operationId: input.intent.payload.operationId }; // CHANGE
        }
        if (body.operation === 'exchange') {
            return { rows: mobileOffers(ctx.state) }; // CHANGE
        }
        reject('Upgrade Trellis to use this community operation.');
    }
    /** Recheck the accepted state after network and archive I/O, including retries of cached reads. */ // NEW
    async function currentContext(identityId, ctx) {
        const fresh = ctx.refresh ? await ctx.refresh() : (await communities.memberContexts(identityId)).find(row => row.entry.id === ctx.entry.id);
        if (closed || identities.session()?.identityId !== identityId || !fresh?.owner || !fresh.available ||
            fresh.entry.genesisHash !== ctx.entry.genesisHash || fresh.coordinator.publicKey !== ctx.coordinator.publicKey)
            throw Object.assign(Error('Waiting for current coordinator authority.'), { code: 'COMMUNITY_PENDING' });
        return fresh;
    }
    /** Immutable encrypted responses are retained before transport so retries never create different ciphertext. */ // NEW
    async function respond(identityId, ctx, publicationId, capability, request) {
        const p = request?.payload, endpoint = p?.replyEndpoint;
        if (p?.kind !== 'mobile-community-request' || p.scopeId !== publicationId || !endpoint?.payload || p.deviceId !== endpoint.payload.deviceId || !verifyRecord(endpoint, endpoint.payload.publicKey) || !verifyRecord(request, endpoint.payload.publicKey)) reject('Invalid mobile carrier request.');
        safeId(p.id); const key = 'reply-' + digest(canonical([publicationId, p.id])), old = await saved(identityId, key, 'responses'); // CHANGE
        const requestHash = digest(canonical(request)); // CHANGE
        if (old && old.requestHash !== requestHash && (!p.operationHash || old.operationHash !== p.operationHash || old.key !== endpoint.payload.publicKey)) reject('The request identifier was reused.');
        ctx = await currentContext(identityId, ctx); // CHANGE
        const stamp = position(ctx);
        let reply = old?.requestHash === requestHash && (!old.protectedRead || old.stamp === stamp) && old.reply?.payload?.sender?.payload?.publicKey === ctx.coordinator.publicKey ? old.reply : null; // CHANGE
        let protectedRead = old?.protectedRead || false;
        if (!reply) {
            let result, error, code;
            try {
                const body = await ctx.daemon.communities.open(p.envelope, 'mobile-request-' + p.id);
                if (!body) reject('The request cannot be opened by this coordinator.');
                if (p.operationHash && digest(canonical(body)) !== p.operationHash) reject('The original signed operation changed.'); // NEW
                protectedRead = !['join', 'leave', 'message'].includes(body.operation); // CHANGE
                result = await dispatch(identityId, ctx, request, body, capability); // CHANGE
            } catch (failure) {
                if (failure.status === 429 || failure.status >= 500 || ['MEMBER_OFFLINE', 'PROOF_PENDING', 'COMMUNITY_PENDING', 'COORDINATOR_HANDOFF_PENDING', 'COORDINATOR_UNAVAILABLE', 'ABORT_ERR', 'EIO', 'ENOSPC', 'ENOENT'].includes(failure.code)) throw failure; // CHANGE: infrastructure errors never become permanent denials.
                error = failure.message;
                code = failure.code === 'MEMBERSHIP_REMOVED' ? failure.code : 'REJECTED';
            }
            reply = await ctx.daemon.communities.seal({ version: 1, requestId: p.id, communityId: ctx.entry.id, anchor: ctx.entry.genesisHash, ...(error ? { error, code } : { result }) }, [endpoint], 'mobile-reply-' + p.id);
            await save(identityId, key, { requestHash, ...(p.operationHash ? { operationHash: p.operationHash, key: endpoint.payload.publicKey } : {}), reply, protectedRead, stamp }, 'responses'); // CHANGE
        }
        const fresh = await currentContext(identityId, ctx); // CHANGE: ownership can change during a write too.
        if (protectedRead && stamp !== position(fresh)) return;
        await http('/v1/catalog/' + publicationId + '/requests/' + p.id, 'POST', reply, capability);
        await fs.unlink(retained(identityId, key, 'responses')).catch(error => { if (error.code !== 'ENOENT') throw error; }); // CHANGE: broker has durably retained this response.
    }
    /** Relay signed decisions and messages from a publisher desktop which does not own coordination. */ // NEW
    async function desktopInquiries(identityId, ctx) {
        for (const row of Object.values(ctx.state.offerInquiries || {})) {
            if (closed || identities.session()?.identityId !== identityId) return;
            try {
                if (row.status === 'pending') {
                    const decision = await read(path.join(ctx.directory, 'inquiry-decisions', safeId(row.id) + '.json'));
                    if (decision?.payload?.requestId === row.requestId && decision.payload.publisher === row.publisher &&
                        decision.payload.requester === row.requester && decision.payload.offerId === row.offerId) {
                        const fresh = await currentContext(identityId, ctx);
                        await fresh.inquire(decision);
                    }
                    continue;
                }
                if (row.status !== 'accepted') continue;
                const scope = inquiryScope(ctx.state, ctx.entry.genesisHash, row.id, ctx.directory);
                const archive = createMemberMessageArchive({ directory: scope.directory, writeImmutable });
                for (const person of scope.members) {
                    const [device] = person.devices;
                    const intent = await read(path.join(scope.directory, 'requests', safeId(device.deviceId) + '.json'));
                    if (!intent || intent.payload?.identityId !== person.id || !verifyRecord(intent, device.publicKey)) continue;
                    if ((await archive.lookup(scope.state.memberMessagesRoot, memberKeys.operation(safeId(intent.payload.operationId)))).head) continue;
                    if (intent.payload.version === 4) {
                        if (!Array.isArray(intent.payload.attachments) || intent.payload.attachments.length > 6) continue;
                        for (const [index, hash] of intent.payload.attachments.entries()) await readPhoto(scope.directory, hash, index % 2 === 1);
                    }
                    const fresh = await currentContext(identityId, ctx);
                    await fresh.commit(intent, row.id);
                }
            } catch (error) { onError(error); }
        }
    }
    async function work() {
        if (performance.now() < resumeAt) return; // NEW: avoid proof work during a broker-wide rate limit.
        const session = identities.session(); if (closed || !session) return;
        await cleanResponses(session.identityId); // NEW
        const contexts = await communities.memberContexts(session.identityId);
        for (const ctx of contexts.filter(ctx => ctx.owner && (ctx.available || ctx.state.archived))) { // CHANGE
            if (ctx.available && ctx.state.offerInquiryProtocol) await desktopInquiries(session.identityId, ctx); // NEW
            let endpoint;
            try { endpoint = await ctx.daemon.communities.endpoint(); }
            catch (error) { onError(error); continue; } // NEW: a failed scope cannot prevent delivery to other communities.
            const mailbox = { id: deliveryId(ctx.entry.id, ctx.entry.genesisHash), delivery: true }; // NEW
            for (const publication of [mailbox, ...Object.values(ctx.state.publications || {})]) {
                if (closed || identities.session()?.identityId !== session.identityId) return;
                try {
                    let saved = await publish(session.identityId, ctx, publication, endpoint);
                    if (!ctx.available || publication.offerId) continue; // CHANGE: also drain pre-upgrade community queues.
                    if (!publication.delivery) {
                        if (Date.now() - (legacyPolls.get(publication.id) || 0) < 60000) continue;
                        legacyPolls.set(publication.id, Date.now());
                    }
                    const pending = await http('/v1/catalog/' + publication.id + '/requests', 'GET', null, saved.capability).catch(async error => {
                        if (error.status !== 403) throw error;
                        saved = await publish(session.identityId, await currentContext(session.identityId, ctx), publication, endpoint, true);
                        return http('/v1/catalog/' + publication.id + '/requests', 'GET', null, saved.capability);
                    });
                    for (const request of pending.rows) { // CHANGE
                        try { await respond(session.identityId, ctx, publication.id, saved.capability, request); }
                        catch (error) { onError(error); }
                    }
                } catch (error) { onError(error); }
            }
        }
    }
    return { poll() { if (!running && !closed) running = work().finally(() => { running = null; }); return running || Promise.resolve(); }, async stop() { closed = true; await running; }, drain: () => running || Promise.resolve() }; // CHANGE
} // NEW
