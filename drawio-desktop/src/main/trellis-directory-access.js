/** Public links are identifiers only. All network traffic uses the configured broker. */
import { randomUUID } from 'node:crypto';
import { canonical, digest, safeId, verifyRecord } from './trellis-share-protocol.js';
import { deliveryId } from './trellis-public-proof.js';

export function communityLinkId(link) {
    if (typeof link !== 'string') return null;
    const match = /^(?:trellis:\/\/community\/|https:\/\/mysterylawns\.org\/communities\/)([A-Za-z0-9_-]{1,160})\/?$/.exec(link.trim());
    return match && safeId(match[1]);
}

export function createDirectoryAccess({ client, communities, identities, fetch: request = globalThis.fetch, now, save, load, check, view }) {
    const stop = new AbortController();
    async function http(path, data, token, method = data ? 'POST' : 'GET') {
        if (!client) throw Error('Community discovery is not configured on this computer.');
        const response = await request(client.baseUrl + '/v1/catalog/' + path, {
            method, redirect: 'error', cache: 'no-store',
            signal: AbortSignal.any([stop.signal, AbortSignal.timeout(8000)]),
            headers: data ? { 'Content-Type': 'application/json' } : token ? { Authorization: 'Bearer ' + token } : {},
            body: data ? canonical(data) : undefined
        });
        if (!response.ok) throw Object.assign(Error(response.status === 404 ? 'This community is unavailable.' : 'Unable to reach the community. Try again later.'), { status: response.status });
        const text = await response.text();
        if (text.length > 12 * 1024 * 1024) throw Error('Community response too large.');
        return JSON.parse(text);
    }

    async function preview(link, session) {
        const id = communityLinkId(link);
        if (!id) throw Error('Paste a Mystery Lawn community profile link.');
        const { entry, anchor } = await http(id);
        check(session);
        if (entry?.type !== 'community' || entry.listed !== true || entry.id !== id || entry.communityId !== id ||
            !/^[a-f0-9]{64}$/.test(anchor) || !['open', 'request', 'approval', 'invitation'].includes(entry.admission) ||
            typeof entry.title !== 'string' || typeof entry.city !== 'string' || typeof entry.description !== 'string')
            throw Error('Invalid community listing.');
        const key = 'directory-' + digest(canonical([session.identityId, id, anchor]));
        let prior;
        try { prior = await load(key); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        const joined = await communities.directoryMembership({ id, anchor, identityId: session.identityId });
        check(session);
        const phase = joined ? 'joined' : prior?.phase === 'joined' ? undefined : prior?.phase;
        return { kind: 'community-directory', id: key, label: entry.title, city: entry.city, description: entry.description,
            admission: entry.admission, anchor, communityId: id, phase, username: session.username,
            identityId: session.identityId, generation: session.generation };
    }

    async function accept(input, session) {
        const current = await preview(input.link, session);
        if (current.identityId !== input.identityId || current.generation !== input.generation ||
            current.anchor !== input.anchor || current.admission !== input.admission || current.label !== input.label)
            throw Error('The community or identity changed. Open the link again to review it.');
        if (current.phase && !['denied','rejected','unavailable'].includes(current.phase)) return current;
        if (!['request','open'].includes(current.admission)) throw Error('A private invitation is required.');
        const invitation = { entry: { id: current.communityId, genesisHash: current.anchor } };
        const signed = await communities.createMembershipRequest({ invitation });
        check(session);
        if (signed.payload.identityProof.identityId !== session.identityId) throw Error('Your identity changed.');
        const value = { id: current.id, identityId: session.identityId, role: 'recipient', kind: current.kind,
            invitation, label: current.label, phase: 'queued', expiresAt: Number.MAX_SAFE_INTEGER, signed };
        await save(value);
        return view(value);
    }

    /** Bind the current coordinator encryption endpoint to the pinned directory. */
    async function routeFor(entry) {
        const scopeId = deliveryId(entry.id, entry.genesisHash);
        const { route, ownership } = await http(scopeId + '/route');
        const claim = ownership?.payload, endpoint = route?.payload;
        const routeHash = digest(canonical(route));
        if (claim?.kind !== 'mobile-delivery-owner' || claim.version !== 1 || claim.publicationId !== scopeId ||
            endpoint?.kind !== 'community-endpoint' || claim.authorDeviceId !== endpoint.deviceId || claim.routeHash !== routeHash ||
            !verifyRecord(route, endpoint.publicKey) || !verifyRecord(ownership, endpoint.publicKey))
            throw Error('Unable to verify the community coordinator.');
        return { scopeId, route, routeHash };
    }

    /** Replay identical ciphertext until a receipt arrives. On handoff rewrap only the carrier. */
    async function deliver(value, session, transport) {
        const entry = value.invitation.entry;
        const { scopeId, route, routeHash } = await routeFor(entry);
        check(session);
        const registration = value.phase === 'admitted';
        const id = value.record?.payload.id || randomUUID();
        if (value.record?.payload.routeHash !== routeHash) {
            const body = { version: 1, requestId: id, communityId: entry.id, anchor: entry.genesisHash,
                identityProof: value.signed.payload.identityProof, operation: registration ? 'desktop-registration' : 'join',
                input: registration ? {} : { request: value.signed } };
            const replyEndpoint = await transport.endpoint();
            const envelope = await transport.seal(body, [route], 'mobile-request-' + id);
            value.record = await transport.sign({ version: 2, kind: 'mobile-community-request', id, scopeId,
                deviceId: replyEndpoint.payload.deviceId, replyEndpoint, envelope, operationHash: digest(canonical(body)), routeHash });
            delete value.reply;
            check(session);
            await save(value);
        }
        const path = scopeId + '/requests';
        if (!value.reply) {
            check(session);
            const receipt = await http(path, value.record);
            if (receipt.requestId !== id || !/^[A-Za-z0-9_-]{43}$/.test(receipt.reply)) throw Error('Invalid community receipt.');
            value.reply = receipt.reply;
            await save(value);
        }
        const { response } = await http(path + '/' + id, null, value.reply);
        check(session);
        if (!response) return;
        if (!verifyRecord(response, route.payload.publicKey)) throw Error('Invalid coordinator reply.');
        const result = await transport.open(response, 'mobile-reply-' + id);
        if (result?.version !== 1 || result.requestId !== id || result.communityId !== entry.id || result.anchor !== entry.genesisHash)
            throw Error('This response belongs to a different community.');
        if (result.error) value.phase = registration ? 'unavailable' : 'rejected';
        else if (registration) {
            const grant = result.result?.entry;
            if (grant?.id !== entry.id || grant.genesisHash !== entry.genesisHash || digest(canonical(grant.genesis)) !== entry.genesisHash)
                throw Error('The community registration changed its trust anchor.');
            value.invitation.entry = grant;
        } else {
            const state = result.result?.state;
            if (!['pending', 'admitted', 'denied', 'waiting'].includes(state)) throw Error('Invalid community admission.');
            value.phase = state;
        }
        const capability = value.reply;
        delete value.record;
        delete value.reply;
        value.nextPoll = now() + (value.phase === 'pending' ? 30000 : 0);
        check(session);
        await save(value);
        // Release broker capacity only after the verified result is durable.
        // The broker expires orphaned replies if the acknowledgement is lost.
        await http(path + '/' + id, null, capability, 'DELETE').catch(() => {});
    }

    async function poll(value, session) {
        if (['joined','denied','rejected','unavailable'].includes(value.phase) || value.nextPoll > now()) return view(value);
        check(session);
        try {
            if (value.phase === 'admitted' && value.invitation.entry.genesis) {
                const result = await communities.installMembership({ entry: value.invitation.entry, expectedIdentityId: session.identityId });
                if (result.state === 'joined') value.phase = 'joined';
            } else {
                const daemon = await identities.transport(session.identityId);
                await deliver(value, session, daemon.communities);
            }
        } catch (error) {
            check(session);
            if (error.status === 410) {
                delete value.record;
                delete value.reply;
            } else if (error.status === 404) value.phase = 'unavailable';
            else if (!['COMMUNITY_PENDING','PROOF_PENDING','PEER_DEPENDENCY_PENDING'].includes(error.code)) {
                value.nextPoll = now() + 15000;
                await save(value);
                throw error;
            }
        }
        check(session);
        value.nextPoll = Math.max(value.nextPoll || 0, now() + 3000);
        await save(value);
        return view(value);
    }
    return { preview, accept, poll, stop: () => stop.abort() };
}
