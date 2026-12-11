/** Coordinator adapter for phone participants. The public carrier never decides domain permissions. */ // NEW
import fs from 'node:fs/promises';
import path from 'node:path';
import { canonical, digest, safeId, verifyRecord } from './trellis-share-protocol.js';
import { writeAtomic, writeImmutable } from './trellis-file-persistence.js';
import { verifyCommunityIdentity } from './trellis-community-membership.js';
import { createMemberMessageArchive, memberConversationId, memberKeys } from './trellis-member-messages.js';
import { exportPublicProof } from './trellis-public-proof.js';

const read = filename => fs.readFile(filename, 'utf8').then(JSON.parse).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
const reject = message => { throw Error(message); };

/** A fixed HTTPS origin and device-protected coordinator capabilities are required in production. */ // NEW
export function createMobileGateway({ identities, communities, directory, baseUrl, protect, unprotect, fetch: fetcher = globalThis.fetch, allowLoopback = false, onError = () => {} }) {
    const origin = new URL(baseUrl);
    if (origin.username || origin.password || origin.search || origin.hash || origin.pathname !== '/' || origin.protocol !== 'https:' && !(allowLoopback && origin.protocol === 'http:' && ['127.0.0.1', '[::1]'].includes(origin.hostname))) throw Error('An HTTPS community service origin is required.');
    let running = null, closed = false;
    async function http(relative, method = 'GET', value, capability) {
        const response = await fetcher(new URL(relative, origin), { method, redirect: 'error', signal: AbortSignal.timeout(20000), headers: { ...(value ? { 'Content-Type': 'application/json' } : {}), ...(capability ? { Authorization: 'Bearer ' + capability } : {}) }, ...(value ? { body: canonical(value) } : {}) });
        const text = await response.text(); if (text.length > 24 * 1024 * 1024) throw Error('Community response exceeds its limit.');
        const body = JSON.parse(text); if (!response.ok) throw Error(body.error || 'Community service unavailable.'); return body;
    }
    const retained = (identityId, id) => path.join(directory, digest(identityId), digest(id) + '.json');
    async function saved(identityId, id) { const value = await read(retained(identityId, id)); return value ? JSON.parse(await unprotect(value.sealed)) : null; }
    async function save(identityId, id, value) { const file = retained(identityId, id); await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 }); await writeAtomic(file, canonical({ sealed: await protect(canonical(value)) })); }

    /** Publish accepted consent and only its scoped verification dependencies. */ // NEW
    async function publish(identityId, ctx, publication, endpoint) {
        const old = await saved(identityId, publication.id), position = [ctx.state.clock, digest(canonical(endpoint))]; // CHANGE
        if (old && canonical(old.position) === canonical(position)) return old;
        const selection = { publicationIds: [publication.id], ...(publication.offerId ? { listingIds: [publication.offerId], identityIds: [publication.publisherIdentityId] } : {}) };
        const proof = await ctx.daemon.communities.current({ entry: ctx.entry, operation: 'proof', selection }), repository = await ctx.daemon.communities.proofRepositoryFor(ctx.entry);
        const bundle = await exportPublicProof(proof, ctx.entry, repository);
        const result = await http('/v1/catalog', 'POST', { publicationId: publication.id, entry: ctx.entry, route: endpoint, ...bundle, ...(old?.capability ? { capability: old.capability } : {}) });
        const next = { capability: result.capability, position }; await save(identityId, publication.id, next); return next;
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
        if (!approved || !person?.devices.some(device => device.deviceId === approved.deviceId && device.publicKey === approved.publicKey) || pinned && pinned.genesisHash !== binding.genesisHash || !verifyRecord(request, approved.publicKey)) reject('Current community membership and device approval are required.');
        const source = binding.records.map(record => record.payload.device).find(device => device?.syncthingId === approved.deviceId && device.sharingPublicKey === approved.publicKey);
        if (source?.kind === 'android' && canonical(source.fieldExchangeKey) !== canonical(endpoint.payload.exchangeKey)) reject('The phone encryption key differs from its identity approval.');
        return person;
    }
    async function dispatch(identityId, ctx, request, body) {
        if (body.version !== 1 || body.requestId !== request.payload.id || body.communityId !== ctx.entry.id || body.anchor !== ctx.entry.genesisHash) reject('This request belongs to another community.');
        const input = body.input || {};
        if (body.operation === 'join') {
            const proof = verifyCommunityIdentity(input.request?.payload?.identityProof), device = proof.devices.find(device => device.deviceId === request.payload.deviceId);
            if (!device || device.publicKey !== request.payload.replyEndpoint.payload.publicKey || !verifyRecord(request, device.publicKey) || !verifyRecord(input.request, device.publicKey) || input.request.payload.communityId !== ctx.entry.id || input.request.payload.communityAnchor !== ctx.entry.genesisHash) reject('Invalid community membership request.');
            const result = await communities.deliverMembershipRequest({ communityId: ctx.entry.id, request: input.request, at: input.request.payload.at || 0 }); // CHANGE: retries retain the same accepted operation data.
            return { state: result.state, ...(result.state === 'admitted' ? { entry: result.entry } : {}) };
        }
        const person = member(ctx, body.identityProof, request);
        await fs.mkdir(path.join(ctx.directory, 'endpoints'), { recursive: true, mode: 0o700 });
        await writeAtomic(path.join(ctx.directory, 'endpoints', safeId(request.payload.deviceId) + '.json'), canonical(request.payload.replyEndpoint));
        const archive = createMemberMessageArchive({ directory: ctx.directory, writeImmutable }), root = ctx.state.memberMessagesRoot;
        const audience = head => { if (head?.participants && !head.participants.includes(person.id)) reject('This conversation is private.'); };
        if (body.operation === 'context') return { member: true, group: ctx.group, name: ctx.name, members: await endpoints(ctx, ctx.members), protocol: ctx.state.memberMessagingProtocol || 1 };
        if (body.operation === 'inbox') {
            const rows = [];
            for (const id of (ctx.state.memberConversations || []).slice(-1024)) {
                const { head } = await archive.lookup(root, memberKeys.conversation(id));
                if (head && (!head.participants || head.participants.includes(person.id))) rows.push(head);
            }
            const shared = memberConversationId(ctx.group);
            if (!rows.some(row => row.id === shared || row.conversationId === shared)) rows.unshift({ id: shared, conversationId: shared, participants: null, count: 0, version: 0 });
            return { group: ctx.group, rows };
        }
        if (body.operation === 'conversation') {
            safeId(input.conversationId); const page = await archive.page(root, input.conversationId, input.before); audience(page.head);
            if (!page.head && (input.conversationId !== memberConversationId(ctx.group, input.participants || null) || input.participants && (!input.participants.includes(person.id) || input.participants.some(id => !ctx.members.some(member => member.id === id))))) reject('This conversation is unavailable.'); // CHANGE
            const messages = [];
            for (const message of page.messages) {
                const hash = digest(canonical(message.envelope)), ownGrant = await read(path.join(ctx.directory, 'grants', hash, safeId(ctx.coordinator.deviceId) + '.json'));
                const grant = await ctx.daemon.communities.memberGrant(message.envelope, request.payload.replyEndpoint, ownGrant);
                messages.push({ ...message, ...(grant ? { grant } : {}) });
            }
            return { ...page, conversationId: input.conversationId, messages };
        }
        if (body.operation === 'message') {
            if (input.intent?.payload?.identityId !== person.id || input.intent.payload.authorDeviceId !== request.payload.deviceId) reject('Message author differs from this request.');
            await ctx.commit(input.intent); return { state: 'accepted', operationId: input.intent.payload.operationId };
        }
        if (body.operation === 'exchange') {
            const previews = Object.values(ctx.state.publications || {}).filter(row => row.type !== 'community' && row.listed && ctx.state.exchangeListings?.[row.offerId]);
            return { rows: previews };
        }
        reject('Upgrade Trellis to use this community operation.');
    }
    /** Immutable encrypted responses are retained before transport so retries never create different ciphertext. */ // NEW
    async function respond(identityId, ctx, publicationId, capability, request) {
        const p = request?.payload, endpoint = p?.replyEndpoint;
        if (p?.kind !== 'mobile-community-request' || p.scopeId !== publicationId || !endpoint?.payload || p.deviceId !== endpoint.payload.deviceId || !verifyRecord(endpoint, endpoint.payload.publicKey) || !verifyRecord(request, endpoint.payload.publicKey)) reject('Invalid mobile carrier request.');
        safeId(p.id); const key = 'reply-' + digest(canonical([publicationId, p.id])), old = await saved(identityId, key);
        if (old && old.requestHash !== digest(canonical(request))) reject('The request identifier was reused.');
        let reply = old?.reply;
        if (!reply) {
            let result, error;
            try { const body = await ctx.daemon.communities.open(p.envelope, 'mobile-request-' + p.id); if (!body) reject('The request cannot be opened by this coordinator.'); result = await dispatch(identityId, ctx, request, body); }
            catch (failure) { if (['MEMBER_OFFLINE', 'PROOF_PENDING', 'COMMUNITY_PENDING'].includes(failure.code)) throw failure; error = failure.message; }
            reply = await ctx.daemon.communities.seal({ version: 1, requestId: p.id, communityId: ctx.entry.id, anchor: ctx.entry.genesisHash, ...(error ? { error } : { result }) }, [endpoint], 'mobile-reply-' + p.id);
            await save(identityId, key, { requestHash: digest(canonical(request)), reply });
        }
        await http('/v1/catalog/' + publicationId + '/requests/' + p.id, 'POST', reply, capability);
    }
    async function work() {
        const session = identities.session(); if (closed || !session) return;
        const contexts = await communities.memberContexts(session.identityId);
        for (const ctx of contexts.filter(ctx => ctx.owner && ctx.available)) {
            const endpoint = await ctx.daemon.communities.endpoint();
            for (const publication of Object.values(ctx.state.publications || {})) {
                if (closed || identities.session()?.identityId !== session.identityId) return;
                try {
                    const saved = await publish(session.identityId, ctx, publication, endpoint);
                    const pending = await http('/v1/catalog/' + publication.id + '/requests', 'GET', null, saved.capability);
                    for (const request of pending.rows) await respond(session.identityId, ctx, publication.id, saved.capability, request);
                } catch (error) { onError(error); }
            }
        }
    }
    return { poll() { if (!running && !closed) running = work().finally(() => { running = null; }); return running || Promise.resolve(); }, async stop() { closed = true; await running; }, drain: () => running || Promise.resolve() }; // CHANGE
} // NEW
